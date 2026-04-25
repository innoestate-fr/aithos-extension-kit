// @aithos/extension-kit — public API surface.
//
// Alpha phase: we re-export the full module surface to let consumers
// iterate fast. Names will be curated / narrowed before 0.1.0 stable.

export const VERSION = "0.1.0-alpha.1";

// --- IndexedDB keystore + recovery / delegate bundle parsing ---
export * from "./keystore/index.js";

// --- chrome.identity promise wrapper ---
export * from "./oauth/index.js";

// --- typed chrome.runtime.sendMessage / onMessage bus ---
export * from "./messaging/index.js";

// --- onboarding handshake (URL builder + bundle sender) ---
export * from "./connect/index.js";
