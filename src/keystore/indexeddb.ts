// IndexedDB-backed Aithos keystore, repackaged as a class so each extension
// (or web app, or any browser-side host) can target its own database name
// without stepping on the others' storage.
//
// Scope (alpha): single-tenant identity (one signed-in owner per dbName),
// multi-slot delegates (keyed by mandateId). Storage is PLAINTEXT in
// IndexedDB — acceptable for a single-user machine, NOT for a shared
// browser. Passphrase + Argon2id wrapping is a follow-on concern that
// lives alongside the recovery-file flow.
//
// This class speaks the shape contracts from @aithos/protocol-client —
// `StoredIdentity` and `StoredDelegate` — so any consumer that manages
// these types (extension, web app, CLI) sees the same records.

import type {
  StoredIdentity,
  StoredDelegate,
} from "@aithos/protocol-client";

export interface IndexedDbKeystoreOptions {
  /**
   * The IndexedDB database name. Each extension / app should pick a
   * stable, distinct name so they don't clobber each other's data.
   * Defaults to `"aithos-keystore"`.
   */
  readonly dbName?: string;
  /**
   * IndexedDB version. Bump when the schema changes. Defaults to 2
   * (the version that introduced the multi-slot delegate store).
   */
  readonly dbVersion?: number;
}

const DEFAULT_DB_NAME = "aithos-keystore";
const DEFAULT_DB_VERSION = 2;

const STORE_NAME = "identity";
const DELEGATE_STORE_NAME = "delegate";
const SINGLE_TENANT_KEY = "current";

/** Legacy key used by the v0 single-slot delegate layout. Migrated on first read. */
const LEGACY_DELEGATE_KEY = "current";
/**
 * Legacy reserved key used in an earlier multi-slot draft to track an
 * "active" bundle. We no longer consume it; removed opportunistically.
 */
const LEGACY_DELEGATE_META_KEY = "__meta__";

/**
 * IndexedDB-backed keystore for Aithos identity and delegate bundles.
 *
 * ```ts
 * const ks = new IndexedDbKeystore({ dbName: "my-extension" });
 * await ks.saveIdentity({ handle, displayName, did, seeds });
 * const identity = await ks.loadIdentity();
 * ```
 */
export class IndexedDbKeystore {
  private readonly dbName: string;
  private readonly dbVersion: number;
  private legacyMigrationAttempted = false;

  constructor(opts: IndexedDbKeystoreOptions = {}) {
    this.dbName = opts.dbName ?? DEFAULT_DB_NAME;
    this.dbVersion = opts.dbVersion ?? DEFAULT_DB_VERSION;
  }

  /* ---------------------------- identity slot ---------------------------- */

  /** Persist the identity. Overwrites any previously-stored one (single-tenant). */
  async saveIdentity(
    id: Omit<StoredIdentity, "version" | "savedAt">,
  ): Promise<void> {
    const record: StoredIdentity = {
      version: "0.1.0",
      savedAt: new Date().toISOString(),
      ...id,
    };
    await this.withStore("readwrite", (s) => s.put(record, SINGLE_TENANT_KEY));
  }

  /** Load the currently-stored identity, or null if not connected. */
  async loadIdentity(): Promise<StoredIdentity | null> {
    const raw = await this.withStore<StoredIdentity | undefined>(
      "readonly",
      (s) => s.get(SINGLE_TENANT_KEY),
    );
    return raw ?? null;
  }

  /** Wipe the stored identity. Used by sign-out flows. */
  async clearIdentity(): Promise<void> {
    await this.withStore("readwrite", (s) => s.delete(SINGLE_TENANT_KEY));
  }

  /* --------------------------- delegate slots --------------------------- */

  /** Save (or upsert) a delegate bundle, keyed by mandate id. */
  async saveDelegate(
    d: Omit<StoredDelegate, "version" | "importedAt">,
  ): Promise<StoredDelegate> {
    if (!d.mandateId) throw new Error("saveDelegate: mandateId required");
    if (
      d.mandateId === LEGACY_DELEGATE_KEY ||
      d.mandateId === LEGACY_DELEGATE_META_KEY
    ) {
      throw new Error(`saveDelegate: reserved mandate id ${d.mandateId}`);
    }
    const record: StoredDelegate = {
      version: "0.1.0",
      importedAt: new Date().toISOString(),
      ...d,
    };
    await this.withStore(
      "readwrite",
      (s) => s.put(record, d.mandateId),
      DELEGATE_STORE_NAME,
    );
    return record;
  }

  /** Load a single delegate bundle by mandate id. */
  async loadDelegate(mandateId: string): Promise<StoredDelegate | null> {
    if (mandateId === LEGACY_DELEGATE_META_KEY) return null;
    await this.migrateLegacyDelegate();
    const raw = await this.withStore<StoredDelegate | undefined>(
      "readonly",
      (s) => s.get(mandateId),
      DELEGATE_STORE_NAME,
    );
    return raw ?? null;
  }

  /** List every imported delegate bundle, newest first. */
  async listDelegates(): Promise<readonly StoredDelegate[]> {
    await this.migrateLegacyDelegate();
    const db = await this.openDb();
    try {
      return await new Promise<readonly StoredDelegate[]>((resolve, reject) => {
        const tx = db.transaction(DELEGATE_STORE_NAME, "readonly");
        const store = tx.objectStore(DELEGATE_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = (req.result as unknown[]).filter(
            (r): r is StoredDelegate =>
              !!r &&
              typeof r === "object" &&
              typeof (r as { mandateId?: unknown }).mandateId === "string",
          );
          rows.sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1));
          resolve(rows);
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }

  /** Remove a single imported delegate. */
  async removeDelegate(mandateId: string): Promise<void> {
    await this.withStore(
      "readwrite",
      (s) => s.delete(mandateId),
      DELEGATE_STORE_NAME,
    );
  }

  /** Wipe every delegate bundle. Used by full sign-out. */
  async clearAllDelegates(): Promise<void> {
    await this.withStore("readwrite", (s) => s.clear(), DELEGATE_STORE_NAME);
  }

  /* ----------------------------- internals ------------------------------ */

  private openDb(): Promise<IDBDatabase> {
    const { dbName, dbVersion } = this;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, dbVersion);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(DELEGATE_STORE_NAME)) {
          db.createObjectStore(DELEGATE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private async withStore<T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>,
    storeName: string = STORE_NAME,
  ): Promise<T> {
    const db = await this.openDb();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }

  /**
   * First-read cleanup of legacy rows:
   *   - Single-slot row at key "current" (v0 layout) → re-keyed under its
   *     mandateId.
   *   - Abandoned `__meta__` row from the early multi-slot draft → deleted.
   *
   * Idempotent per instance.
   */
  private async migrateLegacyDelegate(): Promise<void> {
    if (this.legacyMigrationAttempted) return;
    this.legacyMigrationAttempted = true;
    const legacyRow = await this.withStore<StoredDelegate | undefined>(
      "readonly",
      (s) => s.get(LEGACY_DELEGATE_KEY),
      DELEGATE_STORE_NAME,
    );
    if (
      legacyRow &&
      typeof legacyRow.mandateId === "string" &&
      legacyRow.mandateId
    ) {
      await this.withStore(
        "readwrite",
        (s) => s.put(legacyRow, legacyRow.mandateId),
        DELEGATE_STORE_NAME,
      );
      await this.withStore(
        "readwrite",
        (s) => s.delete(LEGACY_DELEGATE_KEY),
        DELEGATE_STORE_NAME,
      );
    }
    await this.withStore(
      "readwrite",
      (s) => s.delete(LEGACY_DELEGATE_META_KEY),
      DELEGATE_STORE_NAME,
    ).catch(() => {
      /* harmless — the key may not exist */
    });
  }
}
