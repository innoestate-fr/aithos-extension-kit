// Web-page → Aithos extension bridge.
//
// Called from a HOST web page (typically `app.aithos.be/connect`) AFTER
// it has signed a mandate, to deliver the resulting bundle to the
// extension that initiated the handshake.
//
// The transport is `chrome.runtime.sendMessage`, which a web page can
// invoke as long as the extension's manifest lists the page's origin in
// `externally_connectable.matches`. The message shape is fixed: any
// Aithos-aware extension that follows the protocol implements the same
// `onMessageExternal` listener.
//
// Note: even though this function ships in `@aithos/extension-kit`, it
// runs in the host web page, NOT inside an extension. That's fine — the
// kit groups everything related to talking to or building Chrome
// extensions, regardless of which side initiates.

import type { SignedMandate } from "@aithos/protocol-client";

const DELEGATE_BUNDLE_VERSION = "0.1.0";

/**
 * Placeholder seed substituted on the wire. The extension re-splices its
 * own (locally-generated, never-sent) seed before persisting. Sending the
 * real seed across `sendMessage` would defeat the whole point — only the
 * extension ever holds it.
 */
const PLACEHOLDER_SEED_HEX = "0".repeat(64);

export class SendBundleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "SendBundleError";
  }
}

/** What the extension is expected to return on successful intake. */
export interface BundleAck {
  readonly ok: true;
  readonly mandateId: string;
  readonly subjectDid: string;
}

interface ChromeRuntimeShim {
  readonly sendMessage: (
    extensionId: string,
    message: unknown,
  ) => Promise<unknown>;
}

function getChromeRuntime(): ChromeRuntimeShim | null {
  const w = globalThis as unknown as { chrome?: { runtime?: ChromeRuntimeShim } };
  const rt = w.chrome?.runtime;
  if (rt && typeof rt.sendMessage === "function") return rt;
  return null;
}

/**
 * Send a freshly-signed mandate to the Aithos extension waiting for it.
 *
 * The mandate is wrapped in the standard
 * `aithos:delegate-bundle` message envelope. The bundle's
 * `delegate_seed_hex` is sent as a placeholder; the extension splices in
 * its own seed before persisting (see the protocol spec for the rationale).
 *
 * Throws `SendBundleError`:
 *   - `"runtime-unavailable"` — chrome.runtime not reachable (extension
 *     not installed, or page origin not in externally_connectable).
 *   - `"no-reply"` — extension didn't return a response (unusual; could
 *     mean the extension's listener crashed).
 *   - `"refused"` — extension responded but rejected the bundle. The
 *     error message includes the extension-side reason.
 */
export async function sendBundleToExtension(
  extensionId: string,
  mandate: SignedMandate,
): Promise<BundleAck> {
  const rt = getChromeRuntime();
  if (!rt) {
    throw new SendBundleError(
      "runtime-unavailable",
      "chrome.runtime.sendMessage is not available — is the extension installed in this browser, and is this page listed in its externally_connectable.matches?",
    );
  }

  const bundle = {
    aithos_delegate_version: DELEGATE_BUNDLE_VERSION,
    mandate,
    delegate_seed_hex: PLACEHOLDER_SEED_HEX,
  };

  const response = (await rt.sendMessage(extensionId, {
    type: "aithos:delegate-bundle",
    version: DELEGATE_BUNDLE_VERSION,
    bundleText: JSON.stringify(bundle),
  })) as
    | { ok: true; mandateId: string; subjectDid: string }
    | { ok: false; error: string; code: string }
    | undefined;

  if (!response) {
    throw new SendBundleError(
      "no-reply",
      "extension didn't reply (is the ID right? is the extension running?)",
    );
  }
  if (!response.ok) {
    throw new SendBundleError(
      "refused",
      `extension refused: ${response.error} (${response.code})`,
    );
  }
  return response;
}
