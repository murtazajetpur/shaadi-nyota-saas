import test from 'node:test';
import assert from 'node:assert/strict';
import { splitInvitationText } from '../src/lib/invitationTextLinks.ts';

function links(text) {
  const parts = splitInvitationText(text);
  assert.equal(parts.map(part => part.text).join(''), text, 'Text is preserved exactly');
  return parts.filter(part => part.href);
}

test('links multiple URLs in wedding information and preserves line breaks and punctuation', () => {
  const text = 'Hotel details: https://example.com/hotels?date=2027-01-31&guests=2.\nDirections: (http://example.org/venue).\nAlso visit www.example.net!';
  assert.deepEqual(links(text), [
    { text: 'https://example.com/hotels?date=2027-01-31&guests=2', href: 'https://example.com/hotels?date=2027-01-31&guests=2' },
    { text: 'http://example.org/venue', href: 'http://example.org/venue' },
    { text: 'www.example.net', href: 'https://www.example.net/' },
  ]);
});

test('detects bare website addresses and keeps balanced brackets and URL casing', () => {
  assert.deepEqual(links('Hotel: example.co.in/Rooms. See https://en.wikipedia.org/wiki/Delhi_(city).'), [
    { text: 'example.co.in/Rooms', href: 'https://example.co.in/Rooms' },
    { text: 'https://en.wikipedia.org/wiki/Delhi_(city)', href: 'https://en.wikipedia.org/wiki/Delhi_(city)' },
  ]);
  assert.equal(links('https://example.com/page(a))')[0].href, 'https://example.com/page(a)');
});

test('leaves ordinary text, email addresses and unsafe or malformed URLs as plain text', () => {
  const text = 'Aisha & Rohan, 12.10.2027 at 7.30 PM. Email: guest@example.com. Mrs.Sharma. javascript:alert(1) ftp://example.com data:text/html,test https://user:pass@example.com http://.';
  assert.deepEqual(links(text), []);
  assert.deepEqual(splitInvitationText('Hello, family!'), [{ text: 'Hello, family!' }]);
  assert.deepEqual(splitInvitationText(''), []);
});
