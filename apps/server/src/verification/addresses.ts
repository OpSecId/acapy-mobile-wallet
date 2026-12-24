/** What can verify an account. */
export type VerificationKind = 'email' | 'phone';

/** An address or number the user typed that cannot be used. Fit to show the user. */
export class AddressError extends Error {}

const MAX_EMAIL_LENGTH = 254;
// One @, something before it, a dot in the domain, no spaces. The code sent is the real check.
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** An email address as stored and compared: trimmed and lowercased. */
export function normalizeEmail(input: string): string {
  const email = input.trim().toLowerCase();
  if(email.length > MAX_EMAIL_LENGTH || !EMAIL.test(email)) {
    throw new AddressError('Enter an email address such as name@example.org.');
  }
  return email;
}

// E.164: a plus, a country code that does not start with 0, at most 15 digits in all.
const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * A phone number in international form (E.164). Spaces, dashes, dots and
 * brackets are dropped; the country code is required.
 */
export function normalizePhone(input: string): string {
  const phone = input.trim().replace(/[\s\-.()]/g, '');
  if(!E164.test(phone)) {
    throw new AddressError('Enter the number in international form, starting with + and the country code.');
  }
  return phone;
}

export const normalizeAddress = (kind: VerificationKind, input: string) =>
  kind === 'email' ? normalizeEmail(input) : normalizePhone(input);
