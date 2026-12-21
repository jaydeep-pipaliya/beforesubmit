# Security policy

beforesubmit handles what people type into forms, so bugs that could expose that data matter most.

**Report privately** through [GitHub security advisories](https://github.com/jaydeep-pipaliya/beforesubmit/security/advisories/new). Please don't open a public issue.

In scope:

- Any path where typed values, their hashes or request bodies get persisted, exported, or sent anywhere by the extension or CLI
- A page reading the extension's in-memory index or hijacking the MAIN/ISOLATED message channel
- A page silently switching the extension from Block to Observe mode
- The CLI submitting a form, pressing Enter, or sending non-synthetic data

Out of scope: a site deliberately evading detection (see "Honest limitations" in the README), and server-side data sharing.

Expect a reply within 72 hours.
