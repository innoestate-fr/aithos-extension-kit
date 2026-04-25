// Build the URL an Aithos extension opens to start the onboarding handshake.
//
// The other half — parsing this URL on the host side — lives in
// `@aithos/protocol-client` as `parseConnectRequest`. Both functions
// agree on the same query parameter names and constraints; if you change
// one, change both.

export interface ConnectUrlOptions {
  /**
   * Where the host's connect endpoint lives. Typically
   * `https://app.aithos.be/connect`. Override for testing or for hosting
   * an alternative connect surface.
   */
  readonly baseUrl: string;
  /** Short slug identifying the extension type, e.g. "mail", "linkedin". */
  readonly appSlug: string;
  /** Display name shown in the host's confirmation UI ("Aithos Mail"). */
  readonly appName: string;
  /** Chrome extension ID — exactly 32 chars, a-p only. */
  readonly extensionId: string;
  /** Multibase-encoded Ed25519 public key (z…) of the grantee. */
  readonly granteePubkey: string;
  /** Scopes the extension needs. Verified against the host's allowlist. */
  readonly scopes: readonly string[];
  /** Mandate validity in seconds. */
  readonly ttlSeconds: number;
}

/**
 * Build the connect URL. The result is safe to hand to
 * `chrome.tabs.create` or `chrome.windows.create` directly.
 */
export function buildConnectUrl(opts: ConnectUrlOptions): string {
  if (opts.scopes.length === 0) {
    throw new Error("buildConnectUrl: scopes must not be empty");
  }
  const params = new URLSearchParams({
    app: opts.appSlug,
    name: opts.appName,
    ext: opts.extensionId,
    pubkey: opts.granteePubkey,
    scopes: opts.scopes.join(","),
    ttl: String(opts.ttlSeconds),
  });
  return `${opts.baseUrl}?${params.toString()}`;
}
