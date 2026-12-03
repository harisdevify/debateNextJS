const TOKEN_IN_HASH = /[#&]token=([A-Za-z0-9_-]{20,100})(?:&|$)/;

/**
 * Reads the one-time token from the URL fragment (`/page#token=...`) and
 * removes it from the address bar. The fragment is never sent to the server,
 * so the token stays out of server logs and Referer headers.
 */
export function takeTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const match = TOKEN_IN_HASH.exec(window.location.hash);
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return match ? match[1] : null;
}
