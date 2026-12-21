import { hintText, type FieldDescriptor, type FieldType } from '@beforesubmit/core';

/**
 * Obviously fake values. Every one is reserved, invalid or a published test value,
 * so an audit can never feed a real person's data into a third-party system:
 * - .invalid is a reserved TLD (RFC 2606)
 * - 555-0100..0199 is reserved for fictional use in the North American Numbering Plan
 * - SSNs and ITINs starting with 9xx and middle group 01/00 are never issued
 * - 4242 4242 4242 4242 is a public payment test card
 */
export const SYNTHETIC: Record<FieldType, string> = {
  email: 'test-audit@example.invalid',
  phone: '202-555-0143',
  ssn: '900-01-0001',
  tax_id: '900-00-0017',
  drivers_license: 'BSAUDIT0001',
  card_number: '4242424242424242',
  routing_or_account: '9900012345',
  passport: 'BSA000017',
  dob: '04/05/1923',
  full_name: 'Auditina Testersen',
  password: 'Bs-Audit-Pw-0001!',
};

export function syntheticValue(field: FieldType, d: FieldDescriptor & { maxLength?: number }): string | null {
  const hint = `${hintText(d)} ${(d.autocomplete ?? '').toLowerCase()}`;
  const type = (d.type ?? 'text').toLowerCase();
  let v = SYNTHETIC[field];

  if (field === 'full_name') {
    if (/\b(middle|additional)/.test(hint)) return null;
    if (/\b(first|given|fname)/.test(hint)) v = 'Auditina';
    else if (/\b(last|family|surname|lname)/.test(hint)) v = 'Testersen';
  }
  if (field === 'dob' && type === 'date') v = '1923-04-05';
  if (type === 'number' || (d.maxLength && d.maxLength > 0 && v.length > d.maxLength)) {
    const digits = v.replace(/\D/g, '');
    if (digits && (type === 'number' || digits.length <= (d.maxLength ?? Infinity))) v = digits;
  }
  if (d.maxLength && d.maxLength > 0 && v.length > d.maxLength) return null;
  return v;
}
