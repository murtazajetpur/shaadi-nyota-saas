import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/mobile';

export const defaultGuestCountry: CountryCode = 'IN';
const indianMobilePattern = /^[6-9]\d{9}$/;
const repeatedDigitPattern = /^(\d)\1+$/;
const invalidPhoneMessage = 'Enter a valid mobile number. Indian numbers may omit +91; include + and the country code for other countries.';

export type GuestPhoneValidation = {
  canonicalPhone: string;
  whatsappDigits: string;
  country?: CountryCode;
  error: string;
};

export type GuestPhoneInput = { country: CountryCode; input: string };

const cleanSpreadsheetPrefix = (value: string) => value.trim().replace(/^'+(?=\s*\+?\d)/, '').trim();
export const isInternationalGuestPhone = (value: string) => /^(?:\+|00)/.test(cleanSpreadsheetPrefix(value));

function invalidPhone(error = invalidPhoneMessage): GuestPhoneValidation {
  return { canonicalPhone: '', whatsappDigits: '', error };
}

export function validateGuestPhone(value: string, country?: CountryCode): GuestPhoneValidation {
  const input = cleanSpreadsheetPrefix(value);
  if (!input) return invalidPhone('Phone is required.');
  const formatError = country ? 'Enter a valid mobile number for the selected country.' : invalidPhoneMessage;
  if (!/^\+?[\d\s().-]+$/.test(input)) return invalidPhone(formatError);

  const digits = input.replace(/\D/g, '');
  const international = isInternationalGuestPhone(input);
  if (!digits || repeatedDigitPattern.test(digits)) return invalidPhone(formatError);

  let candidate = digits;
  const region = country ?? defaultGuestCountry;
  if (international) {
    candidate = `+${input.startsWith('00') ? digits.slice(2) : digits}`;
  } else if (!country) {
    // Preserve existing Indian local numbers and accept longer country-coded CSV values.
    if (digits.length === 11 && digits.startsWith('0') && indianMobilePattern.test(digits.slice(1))) {
      candidate = digits.slice(1);
    } else if (digits.length !== 10) {
      candidate = `+${digits}`;
    }
  }

  const parsed = candidate.startsWith('+')
    ? parsePhoneNumberFromString(candidate)
    : parsePhoneNumberFromString(candidate, region);

  if (!parsed?.isValid() || !/^\+[1-9]\d{7,14}$/.test(parsed.number)) return invalidPhone(formatError);

  if (country && !international && parsed.countryCallingCode !== getCountryCallingCode(country)) {
    return invalidPhone(formatError);
  }
  if (parsed.country === 'IN' && !indianMobilePattern.test(parsed.nationalNumber)) {
    return invalidPhone('Indian mobile numbers must contain 10 digits and start with 6, 7, 8, or 9.');
  }

  return { canonicalPhone: parsed.number, whatsappDigits: parsed.number.slice(1), country: parsed.country, error: '' };
}

// Show the national part separately while retaining unrecognized legacy input for correction.
export function getGuestPhoneInput(value: string, fallbackCountry: CountryCode = defaultGuestCountry): GuestPhoneInput {
  const phone = validateGuestPhone(value);
  if (!phone.canonicalPhone) return { country: fallbackCountry, input: value };
  const parsed = parsePhoneNumberFromString(phone.canonicalPhone);
  if (!parsed?.country) return { country: fallbackCountry, input: value };
  return { country: parsed.country, input: parsed.nationalNumber };
}

export const normalizeGuestPhone = (value: string) => validateGuestPhone(value).canonicalPhone;

export const getGuestPhoneIdentity = (value: string) => {
  const normalized = normalizeGuestPhone(value);
  return (normalized || value).replace(/\D/g, '');
};
