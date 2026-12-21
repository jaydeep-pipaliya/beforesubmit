import type { FieldType } from './types.js';

export interface FieldDescriptor {
  tagName?: string;
  type?: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  placeholder?: string;
  ariaLabel?: string;
  label?: string;
  inputMode?: string;
}

const IGNORED_TYPES = new Set([
  'hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'file', 'range', 'color',
]);

const AUTOCOMPLETE: Record<string, FieldType> = {
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'tel-local': 'phone',
  'cc-number': 'card_number',
  bday: 'dob',
  name: 'full_name',
  'given-name': 'full_name',
  'family-name': 'full_name',
  'additional-name': 'full_name',
  'cc-name': 'full_name',
  'current-password': 'password',
  'new-password': 'password',
};

const RULES: Array<[FieldType, RegExp]> = [
  ['ssn', /\b(ssn\d?|social ?security( ?number)?|social ?sec|ss ?(no|num|number))\b/],
  ['tax_id', /\b(tin|itin|ein|fein|tax ?(id|identification)( ?number)?|taxpayer( ?id)?)\b/],
  ['card_number', /\b(card ?(number|num|no)|cc ?(number|num|no)?|ccnum|credit ?card|debit ?card)\b/],
  ['routing_or_account', /\b(routing( ?number)?|aba|iban|acct( ?(no|num|number))?|(bank ?)?account ?(number|num|no))\b/],
  ['drivers_license', /\b(drivers? ?licen[cs]e|driving ?licen[cs]e|dl ?(number|num|no)?|licen[cs]e ?(number|num|no))\b/],
  ['passport', /\bpassport\b/],
  ['dob', /\b(dob|birth ?date|date ?of ?birth|birthday|bday)\b/],
  ['email', /\b(e ?mail( ?address)?)\b/],
  ['phone', /\b(phone|mobile|cell|tel|telephone|sms)( ?(number|no|num))?\b/],
];

const NAME_RULE = /\b(full ?name|first ?name|last ?name|given ?name|family ?name|middle ?name|surname|fname|lname|first|last|name)\b/;
const NOT_A_PERSON = /\b(user ?name|company|business|organi[sz]ation|org|file|domain|product|nick ?name|display ?name|screen ?name|account ?name|pet|street|city|bank ?name)\b/;

export function hintText(d: FieldDescriptor): string {
  return [d.name, d.id, d.placeholder, d.ariaLabel, d.label]
    .filter(Boolean)
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9']+/g, ' ')
    .trim();
}

export function classifyField(d: FieldDescriptor, value?: string): FieldType | null {
  const type = (d.type ?? 'text').toLowerCase();
  if (IGNORED_TYPES.has(type)) return null;
  if (type === 'password') return 'password';

  for (const token of (d.autocomplete ?? '').toLowerCase().split(/\s+/)) {
    const hit = AUTOCOMPLETE[token];
    if (hit) return hit;
  }

  const hint = hintText(d);
  if (hint) {
    for (const [field, re] of RULES) if (re.test(hint)) return field;
    if (NAME_RULE.test(hint) && !NOT_A_PERSON.test(hint)) return 'full_name';
  }
  if (type === 'email') return 'email';
  if (type === 'tel') return 'phone';

  return value ? classifyValue(value) : null;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const SSN_RE = /^\d{3}-\d{2}-\d{4}$/;

export function isLuhnValid(digits: string): boolean {
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export function classifyValue(raw: string): FieldType | null {
  const v = raw.trim();
  if (EMAIL_RE.test(v)) return 'email';
  if (SSN_RE.test(v)) return 'ssn';
  const digits = v.replace(/[\s-]/g, '');
  if (/^\d{13,19}$/.test(digits) && isLuhnValid(digits)) return 'card_number';
  if (/^\+?[\d\s().-]+$/.test(v)) {
    const n = v.replace(/\D/g, '').length;
    if (n >= 10 && n <= 15) return 'phone';
  }
  return null;
}
