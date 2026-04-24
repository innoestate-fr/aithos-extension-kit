// Keystore CRUD tests against fake-indexeddb so we exercise real store
// behaviour in Node without a browser.

import { test, before } from "node:test";
import assert from "node:assert/strict";

// fake-indexeddb/auto installs an indexedDB global mimicking browser
// semantics — good enough for unit tests of our wrappers. Must be
// imported for side effects before any IndexedDbKeystore call.
import "fake-indexeddb/auto";

import {
  IndexedDbKeystore,
  parseRecoveryFile,
  RecoveryParseError,
  parseDelegateBundle,
  DelegateParseError,
} from "../src/index.js";

const seedHex = "a".repeat(64);
const anotherSeedHex = "b".repeat(64);

function fakeIdentity() {
  return {
    handle: "alice",
    displayName: "Alice",
    did: "did:web:alice.example",
    seeds: {
      root: seedHex,
      public: seedHex,
      circle: seedHex,
      self: seedHex,
    },
  };
}

function fakeDelegate(mandateId: string, subjectDid = "did:web:subject.example") {
  return {
    subjectDid,
    mandate: { id: mandateId, issuer: subjectDid, grantee: { id: "urn:aithos:agent:x", pubkey: "z6Mk..." } },
    mandateId,
    granteeId: "urn:aithos:agent:x",
    granteePubkeyMultibase: "z6Mk...",
    delegateSeedHex: seedHex,
  };
}

// Each test uses a fresh database name so state doesn't leak between them.
let counter = 0;
function freshKeystore() {
  counter += 1;
  return new IndexedDbKeystore({ dbName: `test-keystore-${counter}` });
}

before(() => {
  assert.ok(globalThis.indexedDB, "fake-indexeddb should have set a global");
});

test("keystore — save → load → clear identity", async () => {
  const ks = freshKeystore();

  assert.equal(await ks.loadIdentity(), null, "empty by default");

  await ks.saveIdentity(fakeIdentity());
  const loaded = await ks.loadIdentity();
  assert.ok(loaded, "saved identity should load");
  assert.equal(loaded!.handle, "alice");
  assert.equal(loaded!.version, "0.1.0");
  assert.ok(loaded!.savedAt, "savedAt should be stamped");

  await ks.clearIdentity();
  assert.equal(await ks.loadIdentity(), null, "cleared identity is gone");
});

test("keystore — single-tenant: saveIdentity overwrites", async () => {
  const ks = freshKeystore();
  await ks.saveIdentity(fakeIdentity());
  const replacement = { ...fakeIdentity(), handle: "bob", displayName: "Bob" };
  await ks.saveIdentity(replacement);
  const loaded = await ks.loadIdentity();
  assert.equal(loaded!.handle, "bob", "second save replaces the first");
});

test("keystore — multi-slot delegates keyed by mandateId", async () => {
  const ks = freshKeystore();

  assert.deepEqual(await ks.listDelegates(), [], "empty by default");

  const a = await ks.saveDelegate(fakeDelegate("mandate_a"));
  const b = await ks.saveDelegate(fakeDelegate("mandate_b"));
  assert.equal(a.version, "0.1.0");
  assert.ok(a.importedAt);

  const list = await ks.listDelegates();
  assert.equal(list.length, 2);
  // newest-first ordering on importedAt
  assert.equal(list[0]!.mandateId, b.mandateId);

  const loaded = await ks.loadDelegate("mandate_a");
  assert.equal(loaded!.mandateId, "mandate_a");

  await ks.removeDelegate("mandate_a");
  assert.equal(await ks.loadDelegate("mandate_a"), null);
  assert.equal((await ks.listDelegates()).length, 1);

  await ks.clearAllDelegates();
  assert.deepEqual(await ks.listDelegates(), []);
});

test("keystore — reserved mandateIds are rejected", async () => {
  const ks = freshKeystore();
  await assert.rejects(
    () => ks.saveDelegate(fakeDelegate("current")),
    /reserved mandate id/,
  );
  await assert.rejects(
    () => ks.saveDelegate(fakeDelegate("__meta__")),
    /reserved mandate id/,
  );
});

test("keystore — different dbName instances are isolated", async () => {
  const a = new IndexedDbKeystore({ dbName: "iso-a" });
  const b = new IndexedDbKeystore({ dbName: "iso-b" });

  await a.saveIdentity(fakeIdentity());
  assert.ok(await a.loadIdentity(), "a should see its own identity");
  assert.equal(await b.loadIdentity(), null, "b should see nothing");
});

test("parseRecoveryFile — happy path", () => {
  const text = JSON.stringify({
    aithos_recovery_version: "0.1.0",
    handle: "alice",
    display_name: "Alice",
    did: "did:web:alice.example",
    created_at: "2026-04-24T10:00:00Z",
    seeds_hex: {
      root: seedHex,
      public: seedHex,
      circle: seedHex,
      self: seedHex,
    },
  });
  const parsed = parseRecoveryFile(text);
  assert.equal(parsed.handle, "alice");
  assert.equal(parsed.displayName, "Alice");
  assert.equal(parsed.seeds.root, seedHex);
});

test("parseRecoveryFile — rejects malformed JSON", () => {
  assert.throws(() => parseRecoveryFile("not json"), RecoveryParseError);
});

test("parseRecoveryFile — rejects bad seed length", () => {
  const text = JSON.stringify({
    aithos_recovery_version: "0.1.0",
    handle: "alice",
    display_name: "Alice",
    did: "did:web:alice.example",
    created_at: "now",
    seeds_hex: { root: "tooshort", public: seedHex, circle: seedHex, self: seedHex },
  });
  assert.throws(() => parseRecoveryFile(text), /invalid seed for root/);
});

test("parseDelegateBundle — happy path", () => {
  const text = JSON.stringify({
    aithos_delegate_version: "0.1.0",
    mandate: {
      id: "mandate_xyz",
      issuer: "did:web:subject.example",
      grantee: { id: "urn:aithos:agent:x", pubkey: "z6Mk..." },
    },
    delegate_seed_hex: anotherSeedHex,
  });
  const parsed = parseDelegateBundle(text);
  assert.equal(parsed.mandateId, "mandate_xyz");
  assert.equal(parsed.subjectDid, "did:web:subject.example");
  assert.equal(parsed.granteeId, "urn:aithos:agent:x");
  assert.equal(parsed.granteePubkeyMultibase, "z6Mk...");
  assert.equal(parsed.delegateSeedHex, anotherSeedHex);
});

test("parseDelegateBundle — rejects missing grantee.pubkey", () => {
  const text = JSON.stringify({
    aithos_delegate_version: "0.1.0",
    mandate: { id: "m", issuer: "did:web:x", grantee: { id: "urn:x" } },
    delegate_seed_hex: seedHex,
  });
  assert.throws(() => parseDelegateBundle(text), DelegateParseError);
});
