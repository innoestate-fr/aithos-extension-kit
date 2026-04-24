// Promise-based wrapper around `chrome.identity.getAuthToken`.
//
// Chrome's identity API is callback-based. This wrapper turns it into a
// Promise and normalizes the two token shapes (string vs
// GetAuthTokenResult) that different @types/chrome versions expose.
//
// This is deliberately generic — it doesn't assume Google OAuth, Gmail,
// or any specific scope. Callers pass `{ interactive }`; scopes and
// client_id come from the extension's manifest.json `oauth2` block.

export interface GetAuthTokenOptions {
  /**
   * Whether to show the consent dialog if no cached token is available.
   * Defaults to false — callers should request `interactive: true` only
   * on explicit user action (button click), never automatically.
   */
  readonly interactive?: boolean;
  /**
   * Optional scopes override. If omitted, Chrome uses the ones declared
   * in manifest.json's `oauth2.scopes`.
   */
  readonly scopes?: readonly string[];
}

/**
 * Acquire an OAuth token via `chrome.identity`. Returns the raw bearer
 * token as a string. Throws `ChromeIdentityError` if the user denies, if
 * the extension isn't configured correctly (bad client_id, unauthorized
 * domain), or if the runtime surfaces a `chrome.runtime.lastError`.
 */
export function getAuthToken(
  opts: GetAuthTokenOptions = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const details: chrome.identity.TokenDetails = {
      interactive: opts.interactive ?? false,
    };
    if (opts.scopes && opts.scopes.length > 0) {
      details.scopes = [...opts.scopes];
    }
    chrome.identity.getAuthToken(details, (token) => {
      if (chrome.runtime.lastError) {
        reject(
          new ChromeIdentityError(
            chrome.runtime.lastError.message ?? "chrome.identity error",
          ),
        );
        return;
      }
      if (!token) {
        reject(new ChromeIdentityError("no token returned"));
        return;
      }
      // Newer @types/chrome returns { token, grantedScopes }; older
      // returns just the string. Narrow at runtime.
      resolve(typeof token === "string" ? token : (token as { token: string }).token);
    });
  });
}

/**
 * Invalidate a cached token (e.g. after a 401 from the provider) so the
 * next call forces a fresh exchange.
 */
export function removeCachedAuthToken(token: string): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.identity.removeCachedAuthToken({ token }, () => {
      if (chrome.runtime.lastError) {
        reject(
          new ChromeIdentityError(
            chrome.runtime.lastError.message ?? "removeCachedAuthToken error",
          ),
        );
        return;
      }
      resolve();
    });
  });
}

export class ChromeIdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChromeIdentityError";
  }
}
