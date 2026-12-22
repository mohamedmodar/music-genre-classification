// Access token lives in memory only (never localStorage), so an XSS payload
// can't lift a long-lived credential. The refresh token is an HttpOnly cookie.
let accessToken: string | null = null;
const expiryListeners = new Set<() => void>();

export const session = {
  get token() {
    return accessToken;
  },
  set(token: string | null) {
    accessToken = token;
  },
  onExpired(fn: () => void) {
    expiryListeners.add(fn);
    return () => {
      expiryListeners.delete(fn);
    };
  },
  expire() {
    accessToken = null;
    expiryListeners.forEach((fn) => fn());
  },
};
