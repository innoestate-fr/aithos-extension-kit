# @aithos/extension-kit

Chrome MV3 extension helpers for apps built on the [Aithos protocol](https://github.com/aithos-protocol).
Ships the pieces every Aithos extension needs — IndexedDB keystore, OAuth
wrapper, typed messaging — so per-platform extensions (Gmail, LinkedIn, X,
Discord, …) can focus on their platform integration instead of rebuilding
the crypto storage layer.

## Status

**Alpha** — API surface likely to shift until 0.1.0 stable. Everything is
tagged `alpha` on npm to keep `latest` reserved for the stable release.

## Install

```sh
npm install @aithos/extension-kit@alpha @aithos/protocol-client@alpha
```

`@aithos/protocol-client` is a runtime dependency — extension-kit speaks the
protocol's shape contracts (`StoredIdentity`, `StoredDelegate`) defined there.

## What's in here

- **`keystore/`** — IndexedDB-backed persistence for identity and delegate
  bundles. Single-tenant for identity (one signed-in owner at a time),
  multi-slot for delegates (keyed by mandate id). Works in any browser but
  primarily designed for MV3 extension contexts where the service worker
  parks and wakes.
- **`oauth/`** — thin, typed promise wrapper around `chrome.identity.getAuthToken`.
- **`messaging/`** — typed message bus between service worker, side panel,
  and content script — declare your message types once, consume with full
  type safety on both sides.

## Intended usage

```ts
import { IndexedDbKeystore, chromeIdentity } from "@aithos/extension-kit";
import { publishPrivateZoneAsDelegate } from "@aithos/protocol-client";

const store = new IndexedDbKeystore({ dbName: "my-extension" });
const delegate = await store.findDelegate({ subjectDid: "did:web:..." });
// use `delegate` with protocol-client writers
```

(Full API docs land when the surface stabilizes around 0.1.0.)

## Related packages

| Package                                                                                  | Scope                                                |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [`@aithos/protocol-core`](https://www.npmjs.com/package/@aithos/protocol-core)           | Wire-format primitives, types, canonicalization.     |
| [`@aithos/protocol-client`](https://www.npmjs.com/package/@aithos/protocol-client)       | Env-agnostic client: signing, building, API access.  |
| **`@aithos/extension-kit`** (this)                                                       | Chrome MV3 helpers on top of protocol-client.        |

## License

[Business Source License 1.1](./LICENSE) with a four-year change date to
Apache License 2.0 (2030-04-24). You may use this package in production for
any purpose except to provide a hosted or managed service that competes
with Aithos's hosted platform. See `LICENSE` for full terms.

For commercial licensing outside the default grant, contact
`licensing@aithos.be`.

## Contributing

Issues and PRs welcome. Public API changes should go through an issue first.
