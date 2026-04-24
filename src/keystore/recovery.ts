// Recovery file ↔ StoredIdentity conversion.
//
// The recovery file is the user's canonical backup. We keep its JSON shape
// stable so a file downloaded today can be re-imported in any future
// Aithos app that speaks this version. No signature verification — the
// file is trusted by construction (the user holds it).

import type { StoredIdentity } from "@aithos/protocol-client";

/**
 * On-disk recovery shape the onboarding flow writes and the sign-in flow
 * reads back.
 */
export interface RecoveryFile {
  readonly aithos_recovery_version: string;
  readonly handle: string;
  readonly display_name: string;
  readonly did: string;
  readonly created_at: string;
  readonly seeds_hex: {
    readonly root: string;
    readonly public: string;
    readonly circle: string;
    readonly self: string;
  };
}

export class RecoveryParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecoveryParseError";
  }
}

/**
 * Parse a recovery file blob (as text) into an identity record ready to
 * hand to `IndexedDbKeystore.saveIdentity`. Validates the structural
 * shape only — seeds are checked for hex form, not for cryptographic
 * correctness against the DID.
 */
export function parseRecoveryFile(
  text: string,
): Omit<StoredIdentity, "version" | "savedAt"> {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new RecoveryParseError(`invalid JSON: ${(e as Error).message}`);
  }
  if (!obj || typeof obj !== "object") {
    throw new RecoveryParseError("recovery file must be a JSON object");
  }
  const r = obj as Partial<RecoveryFile>;
  for (const f of ["handle", "display_name", "did", "aithos_recovery_version"] as const) {
    if (typeof r[f] !== "string" || !(r[f] as string)) {
      throw new RecoveryParseError(`missing or invalid field: ${f}`);
    }
  }
  if (!r.seeds_hex || typeof r.seeds_hex !== "object") {
    throw new RecoveryParseError("missing seeds_hex block");
  }
  for (const role of ["root", "public", "circle", "self"] as const) {
    const s = r.seeds_hex[role];
    if (typeof s !== "string" || !/^[0-9a-f]{64}$/i.test(s)) {
      throw new RecoveryParseError(
        `invalid seed for ${role}: expected 64 hex chars`,
      );
    }
  }
  return {
    handle: r.handle!,
    displayName: r.display_name!,
    did: r.did!,
    seeds: {
      root: r.seeds_hex.root,
      public: r.seeds_hex.public,
      circle: r.seeds_hex.circle,
      self: r.seeds_hex.self,
    },
  };
}
