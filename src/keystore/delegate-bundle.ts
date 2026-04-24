// Delegate bundle file parsing.
//
// A delegate bundle is what an issuer hands to a grantee (e.g. a Chrome
// extension) so they can act on the subject's behalf under a signed
// mandate. It carries the full §4.2 mandate alongside the Ed25519 seed
// matching the mandate's grantee key.
//
// This format is app-internal at alpha — the commercial delegate UX will
// likely replace it with a signed capability bundle exchanged over a
// dedicated channel — but the parsing logic is the same.

import type { StoredDelegate } from "@aithos/protocol-client";

/** On-disk shape of a delegate bundle file. */
export interface DelegateBundleFile {
  readonly aithos_delegate_version: string;
  /**
   * Full signed mandate (§4.2). We don't re-verify the signature here —
   * the mandate is re-verified server-side on every envelope used under
   * it, and `@aithos/protocol-core`'s `verifyMandate` can be run
   * client-side too as a best-effort check.
   */
  readonly mandate: Record<string, unknown>;
  /** Hex 64-char Ed25519 seed for the grantee key. */
  readonly delegate_seed_hex: string;
}

export class DelegateParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DelegateParseError";
  }
}

/**
 * Parse a delegate bundle JSON blob. Validates the structural shape —
 * mandate object with required fields, seed hex form, grantee
 * consistency. Returns a record ready to hand to
 * `IndexedDbKeystore.saveDelegate`.
 */
export function parseDelegateBundle(
  text: string,
): Omit<StoredDelegate, "version" | "importedAt"> {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new DelegateParseError(`invalid JSON: ${(e as Error).message}`);
  }
  if (!obj || typeof obj !== "object") {
    throw new DelegateParseError("bundle must be a JSON object");
  }
  const r = obj as Partial<DelegateBundleFile>;
  if (typeof r.aithos_delegate_version !== "string" || !r.aithos_delegate_version) {
    throw new DelegateParseError("missing aithos_delegate_version");
  }
  if (!r.mandate || typeof r.mandate !== "object") {
    throw new DelegateParseError("missing mandate block");
  }
  if (
    typeof r.delegate_seed_hex !== "string" ||
    !/^[0-9a-f]{64}$/i.test(r.delegate_seed_hex)
  ) {
    throw new DelegateParseError(
      "invalid delegate_seed_hex: expected 64 hex chars",
    );
  }
  const m = r.mandate as Record<string, unknown>;
  const mandateId = typeof m["id"] === "string" ? (m["id"] as string) : "";
  const subjectDid =
    typeof m["issuer"] === "string" ? (m["issuer"] as string) : "";
  const grantee = m["grantee"] as Record<string, unknown> | undefined;
  if (!grantee || typeof grantee !== "object") {
    throw new DelegateParseError("mandate.grantee missing or not an object");
  }
  const granteeId = typeof grantee["id"] === "string" ? (grantee["id"] as string) : "";
  const granteePubkey =
    typeof grantee["pubkey"] === "string" ? (grantee["pubkey"] as string) : "";
  if (!mandateId) throw new DelegateParseError("mandate.id missing");
  if (!subjectDid) throw new DelegateParseError("mandate.issuer missing");
  if (!granteeId) throw new DelegateParseError("mandate.grantee.id missing");
  if (!granteePubkey) {
    throw new DelegateParseError(
      "mandate.grantee.pubkey missing — this bundle cannot decrypt sealed zones",
    );
  }
  return {
    subjectDid,
    mandate: m,
    mandateId,
    granteeId,
    granteePubkeyMultibase: granteePubkey,
    delegateSeedHex: r.delegate_seed_hex,
  };
}
