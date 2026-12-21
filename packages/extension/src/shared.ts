import type { FieldType, Finding, MatchKind } from '@beforesubmit/core';

export const TAG = '__beforesubmit_v1';

export type Mode = 'block' | 'observe';

export interface Settings {
  mode: Mode;
  allowlist: string[];
}

export const DEFAULT_SETTINGS: Settings = { mode: 'block', allowlist: [] };

/** Page (MAIN) -> content (ISOLATED), over the private MessagePort. */
export type FromPage =
  | { type: 'findings'; findings: Finding[] }
  | { type: 'salted'; salt: string; entries: Array<[string, FieldType, MatchKind]> };

/** Content (ISOLATED) -> page (MAIN). */
export interface ToPage {
  type: 'settings';
  mode: Mode;
  allowlisted: boolean;
  wantSalted: boolean;
}

/** Content/popup -> background. */
export type ToBackground =
  | { type: 'findings'; findings: Finding[] }
  | { type: 'salted'; salt: string; entries: Array<[string, FieldType, MatchKind]> }
  | { type: 'state'; tabId?: number }
  | { type: 'set-mode'; mode: Mode }
  | { type: 'allowlist'; site: string; allowed: boolean }
  | { type: 'clear' };

/** Background -> top-frame content script (findings from cross-origin child frames). */
export interface ToContent {
  type: 'show';
  findings: Finding[];
}

export interface PopupState {
  settings: Settings;
  tabCount: number;
  findings: Finding[];
}

export const SEVERITY: FieldType[] = [
  'ssn', 'card_number', 'tax_id', 'routing_or_account', 'passport', 'drivers_license',
  'password', 'dob', 'phone', 'email', 'full_name',
];

export function mostSevere(findings: Finding[]): Finding | undefined {
  const rank = (f: Finding) => SEVERITY.indexOf(f.fieldType) + (f.transport === 'title' || f.transport === 'url' ? 100 : 0);
  return [...findings].sort((a, b) => rank(a) - rank(b) || b.timestamp - a.timestamp)[0];
}

export const REPORT_LINKS = [
  { label: 'CFPB complaint', href: 'https://www.consumerfinance.gov/complaint/' },
  { label: 'FTC report', href: 'https://reportfraud.ftc.gov/' },
  { label: 'Find your state AG', href: 'https://www.naag.org/find-my-ag/' },
];

export function evidenceFile(findings: Finding[], page: string): string {
  return JSON.stringify(
    {
      tool: 'beforesubmit',
      version: 1,
      exportedAt: new Date().toISOString(),
      page,
      note: 'Redacted evidence. Contains no typed values and no raw hashes. evidenceDigest is salted with a per-page secret that was never stored.',
      findings,
    },
    null,
    2,
  );
}

export function download(json: string, name: string, doc: Document = document, parent: Node = doc.body ?? doc.documentElement): void {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  parent.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
