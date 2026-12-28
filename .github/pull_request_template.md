## What this changes

<!-- One or two sentences. Link the issue: "Closes #12". -->

## How I tested it

- [ ] `pnpm build && pnpm typecheck && pnpm test`
- [ ] `pnpm e2e` (needed if you touched `packages/extension` or `packages/cli`)
- [ ] Added or updated a test that fails without this change

## Ground rules (from CONTRIBUTING.md)

- [ ] No raw input, hashes of it, or request bodies are stored, logged or exported
- [ ] Hashing in the request path is still synchronous
- [ ] The CLI still never clicks, types into or submits a form
- [ ] For a new vendor label: a public source showing the domain belongs to that vendor
