import { MATCH_LABELS, SHORT_FIELD_LABELS, TRANSPORT_LABELS, type FieldType } from '@beforesubmit/core';
import type { AuditResult, Leak } from './audit.js';

const env = process.env;
export const color = !env.NO_COLOR && (env.FORCE_COLOR ? env.FORCE_COLOR !== '0' : !!process.stdout.isTTY);

const sgr = (open: string, close = '0') => (s: string) => (color ? `\x1b[${open}m${s}\x1b[${close}m` : s);
export const c = {
  bold: sgr('1', '22'),
  dim: sgr('2', '22'),
  red: sgr('31', '39'),
  green: sgr('32', '39'),
  gray: sgr('90', '39'),
  leak: sgr('1;97;41'),
  pass: sgr('1;30;42'),
  error: sgr('1;97;45'),
  skip: sgr('1;30;47'),
};

const ANSI = /\x1b\[[0-9;]*m/g;
export const visible = (s: string) => s.replace(ANSI, '').length;
const fit = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n));

interface Row {
  who: string;
  field: FieldType;
  encodings: string[];
  transports: string[];
}

export function groupLeaks(leaks: Leak[]): Row[] {
  const rows = new Map<string, Row>();
  for (const l of leaks) {
    const who = l.transport === 'title' || l.transport === 'url' ? `page ${TRANSPORT_LABELS[l.transport]}` : l.vendorName ?? l.targetHost;
    const key = `${who}|${l.fieldType}`;
    const row = rows.get(key) ?? { who, field: l.fieldType, encodings: [], transports: [] };
    const enc = MATCH_LABELS[l.matchKind];
    const tr = TRANSPORT_LABELS[l.transport];
    if (!row.encodings.includes(enc)) row.encodings.push(enc);
    if (!row.transports.includes(tr)) row.transports.push(tr);
    rows.set(key, row);
  }
  const severity: FieldType[] = ['ssn', 'card_number', 'tax_id', 'routing_or_account', 'passport', 'drivers_license', 'password', 'dob', 'phone', 'email', 'full_name'];
  return [...rows.values()].sort((a, b) => severity.indexOf(a.field) - severity.indexOf(b.field) || a.who.localeCompare(b.who));
}

const MAX_ROWS = 5;

/** The 8–12 line box people screenshot. Keep it tight and stable. */
export function renderBox(r: AuditResult, width = Math.min(process.stdout.columns || 80, 78)): string {
  const inner = Math.max(56, width - 4);
  const lines: string[] = [];
  const line = (s = '') => lines.push(`${c.gray('│')} ${s}${' '.repeat(Math.max(0, inner - visible(s)))} ${c.gray('│')}`);
  const title = ` ${c.bold('beforesubmit')} ${c.gray('audit')} `;
  lines.push(c.gray('╭─') + title + c.gray(`${'─'.repeat(Math.max(0, inner - visible(title)))}─╮`));

  line(`${c.dim('URL    ')} ${fit(r.finalUrl || r.url, inner - 8)}`);
  const uniq = [...new Set(r.fieldsTested)];
  line(`${c.dim('Fields ')} ${fit(`${r.fieldsTested.length} tested${uniq.length ? ` · ${uniq.map((f) => SHORT_FIELD_LABELS[f]).join(', ')}` : ''}`, inner - 8)}`);
  line();

  const leaks = r.leaks.filter((l) => l.transport !== 'title' && l.transport !== 'url');
  const rows = groupLeaks(r.leaks);
  if (r.blockedBy) {
    line(fit(`The site refused automated browsers (${r.blockedBy}).`, inner));
    line(c.dim(fit("We don't get around bot protection. Test it in a normal browser with the extension.", inner)));
  } else if (!r.ok) {
    line(c.red(fit(`Could not finish: ${r.error ?? 'unknown error'}`, inner)));
  } else if (r.fieldsTested.length === 0) {
    line(c.dim(fit('No visible PII fields to test on this page. Point it at the form URL.', inner)));
  } else if (rows.length === 0) {
    line(c.green(fit(`✓ No typed data reached any of ${r.thirdPartyHosts.length} third-party hosts`, inner)));
  } else {
    const w = { who: 22, field: 8, enc: 14 };
    const trW = inner - 2 - w.who - w.field - w.enc - 3;
    for (const row of rows.slice(0, MAX_ROWS)) {
      line(
        `${c.red('✗')} ${c.bold(fit(row.who, w.who))} ${fit(SHORT_FIELD_LABELS[row.field], w.field)} ${fit(row.encodings.join(', '), w.enc)} ${c.dim(fit(row.transports.join(', '), trW))}`,
      );
    }
    if (rows.length > MAX_ROWS) line(c.dim(`  +${rows.length - MAX_ROWS} more (use --out report.json)`));
  }
  line();

  const hosts = new Set(leaks.map((l) => l.targetHost)).size;
  const verdict = r.blockedBy
    ? `${c.skip(' BLOCKED ')} ${c.dim('not testable here · Submit never clicked')}`
    : !r.ok
    ? `${c.error(' ERROR ')} ${c.dim('audit did not complete')}`
    : r.fieldsTested.length === 0
      ? `${c.skip(' NO FIELDS ')} ${c.dim('nothing to test · Submit never clicked')}`
      : rows.length
      ? `${c.leak(' LEAK ')} ${c.bold(`${leaks.length} pre-submit leak${leaks.length === 1 ? '' : 's'}`)}${hosts ? ` to ${hosts} third part${hosts === 1 ? 'y' : 'ies'}` : ''} ${c.dim('· Submit never clicked')}`
      : `${c.pass(' PASS ')} ${c.bold('0 pre-submit leaks')} ${c.dim(`· ${r.requests} requests checked · Submit never clicked`)}`;
  line(verdict);
  lines.push(c.gray(`╰${'─'.repeat(inner + 2)}╯`));
  return lines.join('\n');
}

export function renderOneLine(r: AuditResult): string {
  if (r.blockedBy) return `${c.skip(' BLKD ')} ${r.site} ${c.dim('bot protection, not testable')}`;
  if (!r.ok) return `${c.error(' ERR  ')} ${r.url} ${c.dim(r.error ?? '')}`;
  const rows = groupLeaks(r.leaks);
  if (!r.fieldsTested.length && !rows.length) return `${c.skip(' SKIP ')} ${r.site} ${c.dim('no PII fields found')}`;
  if (!rows.length) return `${c.pass(' PASS ')} ${r.site} ${c.dim(`${r.fieldsTested.length} field${r.fieldsTested.length === 1 ? "" : "s"}`)}`;
  const top = rows.slice(0, 2).map((row) => `${row.who}: ${SHORT_FIELD_LABELS[row.field]} ${row.encodings[0]}`).join('; ');
  return `${c.leak(' LEAK ')} ${r.site} ${c.dim(`${r.fieldsTested.length} field${r.fieldsTested.length === 1 ? "" : "s"}`)} ${top}${rows.length > 2 ? c.dim(` +${rows.length - 2}`) : ''}`;
}
