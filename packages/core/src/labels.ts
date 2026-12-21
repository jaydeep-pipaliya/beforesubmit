import type { FieldType, Finding, MatchKind, Transport } from './types.js';

export const FIELD_LABELS: Record<FieldType, string> = {
  email: 'email',
  phone: 'phone number',
  ssn: 'SSN',
  tax_id: 'tax ID',
  drivers_license: "driver's license number",
  card_number: 'card number',
  routing_or_account: 'bank account number',
  passport: 'passport number',
  dob: 'date of birth',
  full_name: 'name',
  password: 'password',
};

export const SHORT_FIELD_LABELS: Record<FieldType, string> = {
  email: 'Email',
  phone: 'Phone',
  ssn: 'SSN',
  tax_id: 'Tax ID',
  drivers_license: 'License',
  card_number: 'Card',
  routing_or_account: 'Account',
  passport: 'Passport',
  dob: 'DOB',
  full_name: 'Name',
  password: 'Password',
};

export const MATCH_LABELS: Record<MatchKind, string> = {
  plaintext: 'plain text',
  url_encoded: 'URL-encoded',
  base64: 'Base64',
  sha256_hex: 'SHA-256',
  sha256_b64: 'SHA-256/b64',
  sha1_hex: 'SHA-1',
  sha1_b64: 'SHA-1/b64',
  md5_hex: 'MD5',
  md5_b64: 'MD5/b64',
};

export const TRANSPORT_LABELS: Record<Transport, string> = {
  fetch: 'fetch',
  xhr: 'XHR',
  beacon: 'sendBeacon',
  image: 'image pixel',
  script: 'script src',
  iframe: 'iframe src',
  websocket: 'WebSocket',
  webrequest: 'network',
  request: 'network',
  title: 'page title',
  url: 'page URL',
};

export function headline(f: Finding): string {
  const field = FIELD_LABELS[f.fieldType];
  const how = MATCH_LABELS[f.matchKind];
  if (f.transport === 'title' || f.transport === 'url') {
    return `EXPOSED · Your ${field} was written into the ${TRANSPORT_LABELS[f.transport]} before you clicked Submit. Every script on this page can read it.`;
  }
  return f.blocked
    ? `BLOCKED · ${f.targetHost} tried to read your ${field} (${how}) before you clicked Submit.`
    : `LEAKED · ${f.targetHost} received your ${field} (${how}) before you clicked Submit.`;
}
