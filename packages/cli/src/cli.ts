import { readFile, writeFile } from 'node:fs/promises';
import { chromium, type Browser } from 'playwright-core';
import { auditUrl, type AuditOptions, type AuditResult } from './audit.js';
import { c, renderBox, renderOneLine } from './render.js';
import { anonymize, summarize, toJson, toMarkdown } from './report.js';

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : '0.0.0-dev';

const HELP = `
${c.bold('beforesubmit')} ${VERSION}
Finds forms that send what you type to third parties before you click Submit.

${c.bold('Usage')}
  beforesubmit audit <url> [url...] [options]
  beforesubmit audit --urls sites.txt --out report.json --md report.md

${c.bold('Options')}
  --urls <file>        One URL per line (# comments allowed)
  --out <file>         Write the full JSON report
  --md <file>          Write a Markdown report with summary tables
  --ci                 Exit 1 if any third-party pre-submit leak is found
  --json               Print the JSON report to stdout instead of the box
  --anonymize          Replace site names with site-001, site-002, ... in reports
  --wait <ms>          Minimum wait after filling (default 3000)
  --max-wait <ms>      Keep waiting while third-party traffic continues, up to this (default 12000)
  --timeout <ms>       Navigation timeout (default 30000)
  --concurrency <n>    Sites in parallel in batch mode (default 2)
  --observe            Let leaking requests through instead of aborting them
  --headed             Show the browser
  --ua-suffix <text>   Appended to the User-Agent (default "beforesubmit-audit/${VERSION}")
  -h, --help           Show help
  -v, --version        Show version

Submit is never clicked and Enter is never pressed. Fields get obviously
synthetic values (test-audit@example.invalid, SSN 900-01-0001, 202-555-0143).
`;

interface Args {
  command?: string;
  urls: string[];
  urlsFile?: string;
  out?: string;
  md?: string;
  ci: boolean;
  json: boolean;
  anonymize: boolean;
  headed: boolean;
  observe: boolean;
  wait: number;
  maxWait: number;
  timeout: number;
  concurrency: number;
  uaSuffix: string;
  help: boolean;
  version: boolean;
}

export function parseArgs(argv: string[]): Args {
  const a: Args = {
    urls: [], ci: false, json: false, anonymize: false, headed: false, observe: false,
    wait: 3000, maxWait: 12_000, timeout: 30_000, concurrency: 2, uaSuffix: `beforesubmit-audit/${VERSION}`, help: false, version: false,
  };
  const num = (v: string | undefined, flag: string) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${flag} needs a number`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      return v;
    };
    switch (arg) {
      case '-h': case '--help': a.help = true; break;
      case '-v': case '--version': a.version = true; break;
      case '--urls': a.urlsFile = next(); break;
      case '--out': a.out = next(); break;
      case '--md': a.md = next(); break;
      case '--ci': a.ci = true; break;
      case '--json': a.json = true; break;
      case '--anonymize': a.anonymize = true; break;
      case '--headed': a.headed = true; break;
      case '--observe': a.observe = true; break;
      case '--wait': a.wait = num(next(), arg); break;
      case '--max-wait': a.maxWait = num(next(), arg); break;
      case '--timeout': a.timeout = num(next(), arg); break;
      case '--concurrency': a.concurrency = Math.max(1, Math.floor(num(next(), arg))); break;
      case '--ua-suffix': a.uaSuffix = next(); break;
      default:
        if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}`);
        if (!a.command) a.command = arg;
        else a.urls.push(arg);
    }
  }
  return a;
}

export function normalizeUrl(u: string): string {
  const t = u.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

async function launch(headed: boolean): Promise<Browser> {
  const attempts: Array<Parameters<typeof chromium.launch>[0]> = [
    { headless: !headed },
    { headless: !headed, channel: 'chrome' },
    { headless: !headed, channel: 'msedge' },
  ];
  for (const opts of attempts) {
    try {
      return await chromium.launch(opts);
    } catch {
      /* try the next browser */
    }
  }
  throw new Error('No Chromium found. Run:  npx playwright install chromium');
}

async function pool<T, R>(items: T[], n: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!, i);
      }
    }),
  );
  return out;
}

export async function main(argv: string[]): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    console.error(`${c.red('error')} ${(e as Error).message}\n${HELP}`);
    return 2;
  }
  if (args.version) {
    console.log(VERSION);
    return 0;
  }
  if (args.help || args.command !== 'audit') {
    console.log(HELP);
    return args.help ? 0 : 2;
  }

  const urls = [...args.urls];
  if (args.urlsFile) {
    const text = await readFile(args.urlsFile, 'utf8');
    urls.push(...text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean));
  }
  if (!urls.length) {
    console.error(`${c.red('error')} give at least one URL\n${HELP}`);
    return 2;
  }

  const opts: AuditOptions = { waitMs: args.wait, maxWaitMs: Math.max(args.wait, args.maxWait), fieldWaitMs: 5000, timeoutMs: args.timeout, block: !args.observe, userAgentSuffix: args.uaSuffix };
  const batch = urls.length > 1;
  let browser: Browser;
  try {
    browser = await launch(args.headed);
  } catch (e) {
    console.error(`${c.red('error')} ${(e as Error).message}`);
    return 2;
  }

  let results: AuditResult[];
  try {
    results = await pool(urls.map(normalizeUrl), batch ? args.concurrency : 1, async (url, i) => {
      const r = await auditUrl(browser, url, opts);
      if (!args.json) {
        if (batch) console.log(`${c.dim(`[${String(i + 1).padStart(String(urls.length).length)}/${urls.length}]`)} ${renderOneLine(r)}`);
        else console.log(renderBox(r));
      }
      return r;
    });
  } finally {
    await browser.close().catch(() => undefined);
  }

  const meta = { version: VERSION, generatedAt: new Date().toISOString(), anonymized: args.anonymize };
  const reported = args.anonymize ? anonymize(results) : results;
  if (args.out) await writeFile(args.out, toJson(reported, meta));
  if (args.md) await writeFile(args.md, toMarkdown(reported, meta));
  if (args.json) console.log(toJson(reported, meta));

  if (batch && !args.json) {
    const s = summarize(results);
    console.log(
      `\n${c.bold(`${s.sitesLeaking} of ${s.sitesWithFields}`)} sites with PII fields sent typed data to a third party before Submit ${c.dim(`(${s.sitesLoaded}/${s.sitesTotal} loaded)`)}`,
    );
  }
  if (!args.json && (args.out || args.md)) console.log(c.dim(`Reports: ${[args.out, args.md].filter(Boolean).join(', ')}`));

  const leaked = results.some((r) => r.leaks.some((l) => l.transport !== 'title' && l.transport !== 'url'));
  if (args.ci && leaked) return 1;
  if (results.every((r) => !r.ok)) return 2;
  return 0;
}
