# beforesubmit

Find out if a form sends what people type to third parties before they click Submit.

```bash
npx beforesubmit-cli audit https://example.com/signup
```

Fills visible fields with obviously synthetic data, fires `input`/`change`/`blur`, never clicks Submit, never presses Enter, and reports every third party that received a typed value: raw, URL-encoded, Base64, or hashed with SHA-256, SHA-1 or MD5.

```bash
npx beforesubmit-cli audit --urls sites.txt --out report.json --md report.md --anonymize
npx beforesubmit-cli audit http://localhost:3000/signup --ci   # exit 1 on any leak
```

Needs Chromium (`npx playwright install chromium`), or falls back to an installed Chrome or Edge.

Full docs, the browser extension and the methodology: https://github.com/jaydeep-pipaliya/beforesubmit
