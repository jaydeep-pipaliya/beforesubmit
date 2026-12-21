import { describe, expect, it } from 'vitest';
import { classifyField, classifyValue, isLuhnValid } from '../src/index.js';

describe('classifyField', () => {
  const cases: Array<[Parameters<typeof classifyField>[0], string | null]> = [
    [{ type: 'password', name: 'pw' }, 'password'],
    [{ type: 'email' }, 'email'],
    [{ name: 'userEmail' }, 'email'],
    [{ autocomplete: 'section-1 email' }, 'email'],
    [{ type: 'tel' }, 'phone'],
    [{ name: 'mobileNumber' }, 'phone'],
    [{ label: 'Social Security Number' }, 'ssn'],
    [{ name: 'ssn' }, 'ssn'],
    [{ id: 'applicant_ssn4' }, 'ssn'],
    [{ placeholder: 'Taxpayer ID (TIN)' }, 'tax_id'],
    [{ name: 'ein' }, 'tax_id'],
    [{ label: "Driver's License Number" }, 'drivers_license'],
    [{ name: 'dlNumber' }, 'drivers_license'],
    [{ autocomplete: 'cc-number' }, 'card_number'],
    [{ name: 'cardNumber' }, 'card_number'],
    [{ label: 'Routing number' }, 'routing_or_account'],
    [{ name: 'accountNumber' }, 'routing_or_account'],
    [{ name: 'passport_no' }, 'passport'],
    [{ name: 'dob', type: 'date' }, 'dob'],
    [{ label: 'Date of birth' }, 'dob'],
    [{ autocomplete: 'given-name' }, 'full_name'],
    [{ name: 'firstName' }, 'full_name'],
    [{ label: 'Full name' }, 'full_name'],
    [{ name: 'username' }, null],
    [{ name: 'companyName' }, null],
    [{ type: 'hidden', name: 'ssn' }, null],
    [{ type: 'checkbox', name: 'email_opt_in' }, null],
    [{ name: 'promo' }, null],
  ];
  for (const [d, expected] of cases) {
    it(`${JSON.stringify(d)} -> ${expected}`, () => expect(classifyField(d)).toBe(expected));
  }
  it('falls back to value formats', () => {
    expect(classifyField({ name: 'q' }, 'a@b.co')).toBe('email');
    expect(classifyField({ name: 'q' }, '900-01-0001')).toBe('ssn');
  });
});

describe('format checks', () => {
  it('Luhn', () => {
    expect(isLuhnValid('4242424242424242')).toBe(true);
    expect(isLuhnValid('4242424242424241')).toBe(false);
  });
  it('classifyValue', () => {
    expect(classifyValue('4242 4242 4242 4242')).toBe('card_number');
    expect(classifyValue('+1 (202) 555-0143')).toBe('phone');
    expect(classifyValue('hello')).toBeNull();
  });
});
