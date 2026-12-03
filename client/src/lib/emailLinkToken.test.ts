import { afterEach, expect, it } from 'vitest';
import { takeTokenFromUrl } from './emailLinkToken';

const TOKEN = 'abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234';
afterEach(() => window.history.replaceState(null, '', '/'));

it('reads the token from the URL fragment and removes it from the address bar', () => {
  window.history.replaceState(null, '', `/reset-password?x=1#token=${TOKEN}`);
  expect(takeTokenFromUrl()).toBe(TOKEN);
  expect(window.location.hash).toBe('');
  expect(window.location.pathname + window.location.search).toBe('/reset-password?x=1');
  expect(takeTokenFromUrl()).toBeNull();
});

it('ignores a missing, query-string or malformed token', () => {
  window.history.replaceState(null, '', '/verify-email');
  expect(takeTokenFromUrl()).toBeNull();
  window.history.replaceState(null, '', `/verify-email?token=${TOKEN}`);
  expect(takeTokenFromUrl()).toBeNull();
  window.history.replaceState(null, '', '/verify-email#token=short');
  expect(takeTokenFromUrl()).toBeNull();
  window.history.replaceState(null, '', '/verify-email#token=<script>alert(1)</script>');
  expect(takeTokenFromUrl()).toBeNull();
});
