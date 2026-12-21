# Contributing

```bash
pnpm install
pnpm build && pnpm typecheck && pnpm test
pnpm e2e        # loads the built extension and the CLI against demo/
```

Most wanted:

- **Vendor labels.** Add hosts to `VENDORS` in `packages/core/src/site.ts`, with a source for the mapping in the PR.
- **Encodings and normalizations** trackers use that we miss (`packages/core/src/variants.ts`). Add a test in `packages/core/test/detector.test.ts` with a real-world-shaped payload.
- **Field classifier misses** (`packages/core/src/classify.ts`), with the input's attributes in the test.

Ground rules:

- No raw input, hashes of it, or request bodies may ever be stored, logged, or exported. Findings use the redacted schema only.
- Hashing in the request path stays synchronous.
- The CLI never clicks, taps, presses keys or submits. `packages/cli/test/invariant.test.ts` enforces this. Don't weaken it.
- False positives are worse than misses.
