// Tests for the connect handshake helpers — buildConnectUrl is pure,
// sendBundleToExtension we cover via a chrome.runtime shim.

import { test } from "node:test";
import assert from "node:assert/strict";

import { buildConnectUrl, sendBundleToExtension, SendBundleError } from "../src/index.js";
import type { SignedMandate } from "@aithos/protocol-client";

const validExt = "doicbchenmlodboffhkblojhjjcpgonk";
const validPubkey = "z6MkXXXXXXXXXXXXXXXXXXXXXXXX";

const fakeMandate = {
  "aithos-mandate": "0.2.0",
  id: "mandate_test",
  issuer: "did:aithos:owner",
  issued_by_key: "did:aithos:owner#self",
  grantee: { id: "urn:aithos:agent", pubkey: validPubkey },
  actor_sphere: "self",
  scopes: ["ethos.write.self"],
  not_before: "2026-04-24T00:00:00Z",
  not_after: "2026-05-24T00:00:00Z",
  issued_at: "2026-04-24T00:00:00Z",
  nonce: "abcd",
  signature: { alg: "ed25519", key: "did:aithos:owner#self", value: "deadbeef" },
} as unknown as SignedMandate;

/* -------------------------------------------------------------------------- */
/*  buildConnectUrl                                                           */
/* -------------------------------------------------------------------------- */

test("buildConnectUrl — round-trips through URL parsing", () => {
  const url = buildConnectUrl({
    baseUrl: "https://app.aithos.be/connect",
    appSlug: "mail",
    appName: "Aithos Mail",
    extensionId: validExt,
    granteePubkey: validPubkey,
    scopes: ["ethos.write.self", "ethos.read.circle"],
    ttlSeconds: 60 * 60 * 24 * 30,
  });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, "https://app.aithos.be/connect");
  assert.equal(u.searchParams.get("app"), "mail");
  assert.equal(u.searchParams.get("name"), "Aithos Mail");
  assert.equal(u.searchParams.get("ext"), validExt);
  assert.equal(u.searchParams.get("pubkey"), validPubkey);
  assert.equal(
    u.searchParams.get("scopes"),
    "ethos.write.self,ethos.read.circle",
  );
  assert.equal(u.searchParams.get("ttl"), String(60 * 60 * 24 * 30));
});

test("buildConnectUrl — encodes display name with spaces", () => {
  const url = buildConnectUrl({
    baseUrl: "https://app.aithos.be/connect",
    appSlug: "mail",
    appName: "Aithos Mail Pro",
    extensionId: validExt,
    granteePubkey: validPubkey,
    scopes: ["ethos.read.self"],
    ttlSeconds: 3600,
  });
  const u = new URL(url);
  assert.equal(u.searchParams.get("name"), "Aithos Mail Pro");
});

test("buildConnectUrl — rejects empty scopes", () => {
  assert.throws(
    () =>
      buildConnectUrl({
        baseUrl: "https://app.aithos.be/connect",
        appSlug: "mail",
        appName: "Aithos Mail",
        extensionId: validExt,
        granteePubkey: validPubkey,
        scopes: [],
        ttlSeconds: 3600,
      }),
    /scopes must not be empty/,
  );
});

/* -------------------------------------------------------------------------- */
/*  sendBundleToExtension                                                     */
/* -------------------------------------------------------------------------- */

function withChromeShim<T>(
  shim: { sendMessage: (id: string, msg: unknown) => Promise<unknown> } | null,
  fn: () => Promise<T>,
): Promise<T> {
  const g = globalThis as unknown as {
    chrome?: { runtime?: { sendMessage: typeof shim extends null ? never : Function } };
  };
  const before = g.chrome;
  if (shim) {
    g.chrome = { runtime: shim as never };
  } else {
    delete g.chrome;
  }
  return fn().finally(() => {
    if (before) g.chrome = before;
    else delete g.chrome;
  });
}

test("sendBundleToExtension — happy path", async () => {
  const captured: { id?: string; msg?: unknown } = {};
  const shim = {
    sendMessage: async (id: string, msg: unknown) => {
      captured.id = id;
      captured.msg = msg;
      return { ok: true, mandateId: "mandate_test", subjectDid: "did:aithos:owner" };
    },
  };
  const ack = await withChromeShim(shim, () =>
    sendBundleToExtension(validExt, fakeMandate),
  );
  assert.equal(ack.ok, true);
  assert.equal(ack.mandateId, "mandate_test");
  assert.equal(captured.id, validExt);
  const m = captured.msg as { type: string; bundleText: string };
  assert.equal(m.type, "aithos:delegate-bundle");
  const b = JSON.parse(m.bundleText) as {
    delegate_seed_hex: string;
    mandate: SignedMandate;
  };
  // Placeholder seed — never the real one.
  assert.equal(b.delegate_seed_hex, "0".repeat(64));
  assert.equal(b.mandate.id, "mandate_test");
});

test("sendBundleToExtension — throws SendBundleError when chrome.runtime missing", async () => {
  await withChromeShim(null, async () => {
    await assert.rejects(
      () => sendBundleToExtension(validExt, fakeMandate),
      (e: Error) =>
        e instanceof SendBundleError && (e as SendBundleError).code === "runtime-unavailable",
    );
  });
});

test("sendBundleToExtension — refused when extension says no", async () => {
  const shim = {
    sendMessage: async () => ({
      ok: false,
      error: "untrusted origin",
      code: "untrusted-origin",
    }),
  };
  await withChromeShim(shim, async () => {
    await assert.rejects(
      () => sendBundleToExtension(validExt, fakeMandate),
      (e: Error) =>
        e instanceof SendBundleError && (e as SendBundleError).code === "refused",
    );
  });
});

test("sendBundleToExtension — no-reply when extension returns nothing", async () => {
  const shim = {
    sendMessage: async () => undefined,
  };
  await withChromeShim(shim, async () => {
    await assert.rejects(
      () => sendBundleToExtension(validExt, fakeMandate),
      (e: Error) =>
        e instanceof SendBundleError && (e as SendBundleError).code === "no-reply",
    );
  });
});
