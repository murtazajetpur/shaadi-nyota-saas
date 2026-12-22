import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getCountries, getExampleNumber } from 'libphonenumber-js/mobile';
import { getGuestPhoneInput, getGuestPhoneIdentity, validateGuestPhone } from '../src/lib/guestPhone.ts';

const exampleNumbers = JSON.parse(readFileSync(new URL('../node_modules/libphonenumber-js/examples.mobile.json', import.meta.url), 'utf8'));

test('local and international mobile formats round-trip to the same stored number and WhatsApp destination', () => {
  let tested = 0;
  for (const country of getCountries()) {
    const example = getExampleNumber(country, exampleNumbers);
    if (!example || example.number.length < 9) continue; // The existing database accepts 8–15 digits.
    const variants = [
      [example.number, undefined],
      ['00' + example.number.slice(1), undefined],
      [example.nationalNumber, country],
      [example.formatNational(), country],
    ];
    for (const [input, selected] of variants) {
      const validated = validateGuestPhone(input, selected);
      assert.equal(validated.canonicalPhone, example.number, `${country}: ${input}`);
      assert.equal(validated.whatsappDigits, example.number.slice(1));
    }
    const field = getGuestPhoneInput(example.number);
    assert.equal(validateGuestPhone(field.input, field.country).canonicalPhone, example.number);
    assert.equal(getGuestPhoneIdentity(example.number), example.number.slice(1));
    tested++;
  }
  assert.ok(tested >= 240, `Tested ${tested} countries`);
});

test('Indian defaults and explicit country selection do not reinterpret existing Indian guest numbers', () => {
  assert.equal(validateGuestPhone('8123456789').canonicalPhone, '+918123456789');
  assert.equal(validateGuestPhone('08123456789').canonicalPhone, '+918123456789');
  assert.equal(validateGuestPhone('7400123456').canonicalPhone, '+917400123456');
  assert.equal(validateGuestPhone('7400123456', 'GB').canonicalPhone, '+447400123456');
  assert.equal(validateGuestPhone('0501234567', 'AE').canonicalPhone, '+971501234567');
  assert.equal(validateGuestPhone('6581234567', 'SG').canonicalPhone, '+6581234567');
  assert.equal(validateGuestPhone('201 555 0123', 'US').canonicalPhone, '+12015550123');
  assert.equal(validateGuestPhone("'+971 50 123 4567").canonicalPhone, '+971501234567');
  assert.equal(validateGuestPhone('971501234567').canonicalPhone, '+971501234567');
  assert.equal(validateGuestPhone('+971 050 123 4567', 'IN').canonicalPhone, '+971501234567');
  assert.deepEqual(getGuestPhoneInput('+971501234567'), { country: 'AE', input: '501234567' });
  assert.deepEqual(getGuestPhoneInput('+6581234567'), { country: 'SG', input: '81234567' });
});

test('invalid entries retain their original text for correction and cannot produce a WhatsApp recipient', () => {
  for (const input of ['', '123', '9999999999x', '+9991234567890', '8+123456789', '+9181234567', '+6907290']) {
    const validated = validateGuestPhone(input);
    assert.ok(validated.error, input);
    assert.equal(validated.canonicalPhone, '');
    assert.equal(validated.whatsappDigits, '');
    assert.equal(getGuestPhoneInput(input).input, input);
  }
  assert.ok(validateGuestPhone('0501234567').error);
  assert.ok(validateGuestPhone('6581234567').error); // A bare ten-digit CSV value is India-first; +65 avoids ambiguity.
});
