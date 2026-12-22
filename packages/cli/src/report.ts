import { FIELD_LABELS, MATCH_LABELS, TRANSPORT_LABELS } from '@beforesubmit/core';
import type { AuditResult } from './audit.js';

export const METHODOLOGY = [
  'Each URL is loaded once in a fresh, cookie-less Chromium context with service workers disabled.',
  'Visible form fields are classified from their attributes and labels and filled with obviously synthetic values (test-audit@example.invalid, 202-555-0143, SSN 900-01-0001, card 4242 4242 4242 4242).',
  'input, change and blur events fire as if a person typed and tabbed away. Submit is never clicked, Enter is never pressed, and form.submit()/requestSubmit() are disabled.',
  'Every request is checked against the synthetic values in plain text, URL-encoded, Base64, SHA-256, SHA-1 and MD5 (hex and Base64), with the normalizations ad pixels use.',
  'Only requests leaving the page\'s registrable domain (eTLD+1) count as leaks. Same-site subdomains are first-party.',
  'Leaking requests are aborted by default, so synthetic data does not reach the vendor.',
  'Sites that refuse automated browsers (HTTP 403/429 or a bot-challenge page) are reported as not testable. The audit never tries to get around bot protection.',
  'Out of scope: server-side forwarding (e.g. Conversions API), multi-step forms behind a Continue button, fields inside cross-origin iframes, and anything after submission.',
];

export interface Summary {
  sitesTotal: number;
  sitesBlocked: number;
  sitesLoaded: number;
  sitesWithFields: number;
  sitesLeaking: number;
  leakRate: number;
  byVendor: Record<string, number>;
  byField: Record<string, number>;
  byEncoding: Record<string, number>;
  byTransport: Record<string, number>;
}

function countSites(results: AuditResult[], key: (r: AuditResult) => string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of results) for (const k of new Set(key(r))) out[k] = (out[k] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

const requestLeaks = (r: AuditResult) => r.leaks.filter((l) => l.transport !== 'title' && l.transport !== 'url');

export function summarize(results: AuditResult[]): Summary {
  const loaded = results.filter((r) => r.ok);
  const withFields = loaded.filter((r) => r.fieldsTested.length > 0);
  const leaking = withFields.filter((r) => requestLeaks(r).length > 0);
  return {
    sitesTotal: results.length,
    sitesBlocked: results.filter((r) => r.blockedBy).length,
    sitesLoaded: loaded.length,
    sitesWithFields: withFields.length,
    sitesLeaking: leaking.length,
    leakRate: withFields.length ? leaking.length / withFields.length : 0,
    byVendor: countSites(leaking, (r) => requestLeaks(r).map((l) => l.vendorName ?? 'Unlabeled third party')),
    byField: countSites(leaking, (r) => requestLeaks(r).map((l) => FIELD_LABELS[l.fieldType])),
    byEncoding: countSites(leaking, (r) => requestLeaks(r).map((l) => MATCH_LABELS[l.matchKind])),
    byTransport: countSites(leaking, (r) => requestLeaks(r).map((l) => TRANSPORT_LABELS[l.transport])),
  };
}

export function anonymize(results: AuditResult[]): AuditResult[] {
  const width = String(results.length).length;
  return results.map((r, i) => {
    const label = `site-${String(i + 1).padStart(Math.max(3, width), '0')}`;
    const { unrecognizedFields: _drop, ...rest } = r;
    return {
      ...rest,
      url: label,
      finalUrl: label,
      site: label,
      ...(r.error ? { error: r.error.replace(/https?:\/\/\S+/g, '<url>') } : {}),
      leaks: r.leaks.map((l) => (l.transport === 'title' || l.transport === 'url' ? { ...l, targetHost: label } : l)),
    };
  });
}

export function toJson(results: AuditResult[], meta: { version: string; generatedAt: string; anonymized: boolean }): string {
  return JSON.stringify({ tool: 'beforesubmit', ...meta, methodology: METHODOLOGY, summary: summarize(results), results }, null, 2);
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : 'n/a');

function table(title: string, counts: Record<string, number>, denom: number, unit: string): string {
  const rows = Object.entries(counts);
  if (!rows.length) return '';
  return [
    `### ${title}`,
    '',
    `| ${unit} | Sites | Share of leaking sites |`,
    '| --- | ---: | ---: |',
    ...rows.map(([k, v]) => `| ${k} | ${v} | ${pct(v, denom)} |`),
    '',
  ].join('\n');
}

export function toMarkdown(results: AuditResult[], meta: { version: string; generatedAt: string; anonymized: boolean }): string {
  const s = summarize(results);
  const out = [
    '# beforesubmit audit',
    '',
    `Generated ${meta.generatedAt} with beforesubmit ${meta.version}.${meta.anonymized ? ' Site names are anonymized.' : ''}`,
    '',
    '## Summary',
    '',
    '| Metric | Value |',
    '| --- | ---: |',
    `| Sites audited | ${s.sitesTotal} |`,
    `| Refused automated browsers (not testable) | ${s.sitesBlocked} |`,
    `| Loaded successfully | ${s.sitesLoaded} |`,
    `| Had fillable PII fields | ${s.sitesWithFields} |`,
    `| **Sent typed data to a third party before Submit** | **${s.sitesLeaking} (${pct(s.sitesLeaking, s.sitesWithFields)})** |`,
    '',
    table('Who received it', s.byVendor, s.sitesLeaking, 'Recipient'),
    table('What was sent', s.byField, s.sitesLeaking, 'Field'),
    table('How it was encoded', s.byEncoding, s.sitesLeaking, 'Encoding'),
    table('How it left the browser', s.byTransport, s.sitesLeaking, 'Transport'),
    '## Per-site results',
    '',
    '| Site | Fields tested | Result | Recipients | Fields leaked |',
    '| --- | ---: | --- | --- | --- |',
    ...results.map((r) => {
      const leaks = requestLeaks(r);
      const result = r.blockedBy ? 'blocked (bot protection)' : !r.ok ? 'error' : leaks.length ? '**LEAK**' : r.fieldsTested.length ? 'pass' : 'no fields';
      const who = [...new Set(leaks.map((l) => l.vendorName ?? l.targetHost))].join(', ');
      const what = [...new Set(leaks.map((l) => FIELD_LABELS[l.fieldType]))].join(', ');
      return `| ${r.site || r.url} | ${r.fieldsTested.length} | ${result} | ${who} | ${what} |`;
    }),
    '',
    '## Methodology',
    '',
    ...METHODOLOGY.map((m) => `- ${m}`),
    '',
  ];
  return out.join('\n');
}
