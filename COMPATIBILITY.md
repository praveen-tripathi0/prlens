# Compatibility checks

These are maintainer-run tests on public Git history. Neither project is claimed as a user or endorser. Counts describe inferred impact, not verified defects or measured coverage.

| Repository and comparison | Changed | Dependent modules | Suggested tests |
| --- | ---: | ---: | ---: |
| [Ky](https://github.com/sindresorhus/ky/compare/13c8da559c940c4abd9c741a56ea4603c25a0383...1feef4d0774c3704a5bf1e36f3c9f4e10367b72a) | 51 | 3 | 45 |
| [Zod](https://github.com/colinhacks/zod/compare/4e12d593189e6fcc7f43b2624eeb85e527d9d213...43ef1883df72bf73116cd49c5f9e5be057a6ced1) | 38 | 152 | 136 |

To reproduce with v0.2.0, clone the linked repository with full history. Run the built CLI from that checkout with the two commit hashes in the comparison URL as separate arguments. No target dependencies are installed. Tests include changed tests. Changed files are excluded from dependent modules.

Ky references an external TypeScript preset. PRLens reports a partial configuration and continues with the available options. Both comparisons had zero unresolved relative imports. This does not guarantee that package aliases or runtime imports were resolved.

## v0.3.0 checks across eight repositories

Each comparison uses eight first-parent steps. Click a project to see the exact commit range. These are static-analysis results, not endorsements. The last column counts unresolved relative imports across the head snapshot. Test directories can include helpers or fixtures.

| Repository | Changed | Dependent modules | Suggested tests | Unresolved |
|---|---:|---:|---:|---:|
| [unjs/ofetch](https://github.com/unjs/ofetch/compare/98bda7531f40c817f8f664138bf15802b38b140e...1dbc37fd1ceab832fc7c90cad81b1091c95ba563) | 7 | 3 | 2 | 0 |
| [sindresorhus/p-queue](https://github.com/sindresorhus/p-queue/compare/6fb8337bc7b63021853fa49eed81c61b1bdf4e3f...7f272ab5ff2254c0dc2537b7977e88ede1cd55e8) | 11 | 2 | 9 | 0 |
| [sindresorhus/p-limit](https://github.com/sindresorhus/p-limit/compare/9f52583119f0cb0d85c6fec600c94a21fd89d060...a8a6fbec4e0e866d6d779b10889bb4f5567e70eb) | 7 | 1 | 1 | 0 |
| [date-fns/date-fns](https://github.com/date-fns/date-fns/compare/21006241cf39789e1ac4671b0f225638ca55c698...a9739fb3e5384a810e90d7376446f6d84ecc5029) | 106 | 84 | 37 | 4 |
| [sindresorhus/ky](https://github.com/sindresorhus/ky/compare/a5ed57b1898d5eba75f1b0ffc8752518a75e0f07...1feef4d0774c3704a5bf1e36f3c9f4e10367b72a) | 38 | 7 | 45 | 0 |
| [colinhacks/zod](https://github.com/colinhacks/zod/compare/d941e959d0f537a4a9e650c1eb15b3c771318009...43ef1883df72bf73116cd49c5f9e5be057a6ced1) | 38 | 152 | 136 | 0 |
| [axios/axios](https://github.com/axios/axios/compare/a2405dcd255c06372d94345754db4234dbf581d1...c044b62edc4eca49a19928a12cd480d706054e9f) | 22 | 42 | 99 | 1 |
| [vitest-dev/vitest](https://github.com/vitest-dev/vitest/compare/1ba285067d2efa8e383ef721a2e120013067eb7f...6dcac14e55bd7143081a03f0d3fedf1c67d515e3) | 28 | 243 | 37 | 48 |

On this same date-fns range, recognizing standalone test.ts files raised the number of suggestions from 1 to 37. The p-limit fixture showed why explicit JS runtime imports should resolve to the tracked JS file when a declaration sibling exists.

## Workspace imports

The two-package fixture in `engine.test.cjs` has no tsconfig or installed dependencies. With `"workspaces": ["packages/*"]` at the root, changing `packages/auth/src/index.ts` reaches `packages/checkout/src/cart.ts` through `@shop/auth` on line 2, then `cart.test.ts` through `./cart` on line 1. Removing the entry still reaches the test through the base snapshot.

TypeScript resolution takes priority. For an unresolved package name, PRLens checks the workspace manifests in that snapshot for a unique name and a relative `types` path to a tracked TypeScript file inside the package. Duplicate names and missing files are skipped.

This fallback supports root workspace arrays of directory patterns ending in a single `/*`. It skips other layouts, including object-form workspaces, recursive globs, exclusions and pnpm workspace YAML. It does not interpret package subpaths, export maps or generated files.
