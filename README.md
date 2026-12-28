<div align="center">

# beforesubmit

**Catches and blocks websites sending what you type to ad pixels before you hit Submit.**

![beforesubmit catching a pre-submit SSN leak](./assets/demo.gif)

<table>
<tr>
<th>Install Extension</th>
<th>Audit Any Site in 10 Seconds</th>
</tr>
<tr>
<td>

[Chrome · Edge · Brave](https://github.com/jaydeep-pipaliya/beforesubmit/releases/latest)<br>
[Firefox](https://github.com/jaydeep-pipaliya/beforesubmit/releases/latest)<br>
<sub>Free. Open source. Stores nothing you type.</sub><br>
<sub>**[Watch a form leak, live](https://jaydeep-pipaliya.github.io/beforesubmit/)**</sub>

</td>
<td>

```bash
npx beforesubmit-cli audit https://example.com/signup
```
<sub>Fills the form with fake data. Never clicks Submit.</sub>

</td>
</tr>
</table>

</div>

---

You type your SSN into a bank application. You haven't clicked anything yet. A pixel on the page hashes it and ships it to an ad network the moment you tab to the next field.

That's not hypothetical. In December 2026, [researchers at Melurna](https://www.melurna.com/research/psa-online-forms-can-collect-your-data-even-if-you-never-hit-submit/) found 8 US banks and credit unions sending hashed applicant data (SSNs, driver's license numbers, emails, phone numbers) to Reddit and X tracking pixels while people were still typing, including on applications that were never submitted. [TechCrunch confirmed one case](https://techcrunch.com/2026/12/03/us-banks-are-sharing-social-security-numbers-with-advertising-giants-reddit-and-x/) by typing a dummy SSN and matching its hash to what was sent to X. Only one bank said it paused the practice.

"Hashed" doesn't mean private. There are only a billion possible SSNs; a laptop can SHA-256 all of them in about a minute. Hashed emails and phone numbers exist so ad platforms can match them to real accounts.

beforesubmit watches for exactly this, live, in your browser. It also ships a one-command audit so site owners can check their own forms first.

## What it looks like in a terminal

```text
$ npx beforesubmit-cli audit http://bank.localhost:4173/

╭─ beforesubmit audit ───────────────────────────────────────────────────────╮
│ URL     http://bank.localhost:4173/                                        │
│ Fields  5 tested · Name, Email, Phone, DOB, SSN                            │
│                                                                            │
│ ✗ ads.tracker.localhost  SSN      SHA-256        image pixel, fetch        │
│ ✗ ads.tracker.localhost  Phone    SHA-256        sendBeacon, image pixel   │
│ ✗ ads.tracker.localhost  Email    SHA-256        XHR, image pixel          │
│                                                                            │
│  LEAK  6 pre-submit leaks to 1 third party · Submit never clicked          │
╰────────────────────────────────────────────────────────────────────────────╯
```

That's the bundled [demo](#try-it-in-30-seconds). Known vendors show by name (`Meta Pixel`, `X / Twitter Pixel`, `Reddit Pixel`, `TikTok Pixel`, `OpenAI Ads Pixel`, ...). Unknown third parties still get flagged by hostname.

It also catches the second-order leak nobody looks for: error trackers like Bugsnag and Sentry log every network request as a "breadcrumb", so the pixel URL with your hashed email inside rides along in the next error report.

## How it works

- **It remembers what you type, only in the page's memory.** Every field gets classified (email, phone, SSN, card, DOB, ...) and expanded into the forms trackers actually send: raw, trimmed, lowercased, digits only, E.164 phone, URL-encoded, Base64, and SHA-256 / SHA-1 / MD5 in hex and Base64.
- **It checks every outgoing request before it leaves.** `fetch`, `XMLHttpRequest`, `sendBeacon`, image pixels, script and iframe `src`, and WebSocket messages are inspected synchronously: query strings, path segments, JSON (nested), form bodies, `FormData`, Base64 blobs. All hashing is pure synchronous TypeScript, because `crypto.subtle` is async and a beacon would be gone before it finished.
- **It only fires on third parties.** Requests to the same registrable domain (`api.yourbank.com` from `www.yourbank.com`) never alert. When something does match, you get the red banner and the request gets dropped.

## beforesubmit vs the tools you already have

| | beforesubmit | Ad / tracker blockers | DevTools Network tab |
| --- | :---: | :---: | :---: |
| Knows what *you* typed and looks for it in requests | **Yes** | No | No |
| Catches hashed values (SHA-256 / SHA-1 / MD5, hex + Base64) | **Yes** | No | Only if you hash by hand |
| Blocks leaking requests while allowing the rest of the pixel | **Yes** | Blocks whole domains | No |
| Works on trackers that aren't on any blocklist | **Yes** | No | Yes, manually |
| Plain-English alert: who, what field, which encoding | **Yes** | No | No |
| Redacted evidence export | **Yes** | No | HAR file (contains your data) |
| CI check for site owners | **Yes** (`--ci`) | No | No |

Use it alongside your blocker, not instead of it. Blockers stop known trackers from loading at all. beforesubmit catches what gets through, including first-party-hosted tag managers and unknown collectors.

## The extension

**Chrome, Edge, Brave:** download `beforesubmit-chrome.zip` from [Releases](https://github.com/jaydeep-pipaliya/beforesubmit/releases/latest), unzip, open `chrome://extensions`, turn on Developer mode, click **Load unpacked**, pick the folder.

**Firefox 140+:** download `beforesubmit-firefox.zip`, open `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on**, pick `manifest.json`. Firefox removes temporary add-ons when it restarts, so you reload it after each restart. To keep it installed, use Firefox Developer Edition, Nightly or ESR: set `xpinstall.signatures.required` to `false` in `about:config`, then rename the zip to `beforesubmit.xpi` and install it from `about:addons` → gear icon → **Install Add-on From File**. Firefox asks you to grant site access in the add-on's settings. The Firefox build adds a network-level layer (`webRequest`, blocking) that also catches requests from workers and parser-inserted pixels.

What you get:

- A red banner the moment a site tries it: `BLOCKED · ads-api.x.com tried to read your SSN (SHA-256) before you clicked Submit.`
- **Details** (who, which field, which encoding, how it left), **Export Evidence (JSON)**, **Allowlist Site**.
- A popup with this tab's count, **Block** or **Observe only** mode, a per-site allowlist, and links to the CFPB, FTC and your state attorney general if you want to report a site yourself. Nothing is filed automatically.

**What it stores:** redacted findings only. `{ id, timestamp, pageOrigin, targetHost, vendorName, fieldType, matchKind, transport, blocked, evidenceDigest }`. No typed values, no hashes of them, no request bodies. `evidenceDigest` is salted with a per-page secret that never leaves page memory, so it can't be reversed or matched across pages. Nothing is sent anywhere. There is no server.

## The CLI

```bash
npx beforesubmit-cli audit https://example.com/signup
```

The CLI opens a clean Chromium, fills every visible field it recognizes with obviously fake data (`test-audit@example.invalid`, `202-555-0143`, SSN `900-01-0001`, card `4242 4242 4242 4242`), fires `input`, `change` and `blur`, waits, and reports what left for a third party. Leaking requests are aborted by default, so even the fake data never reaches the vendor.

**It never clicks Submit and never presses Enter.** That's hard-coded: the audit code contains no click, tap or key calls (a unit test fails the build if one appears), and `form.submit()` / `requestSubmit()` are disabled in the page.

```bash
# Batch mode with reports
npx beforesubmit-cli audit --urls sites.txt --out report.json --md report.md --anonymize

# Fail CI on any leak
npx beforesubmit-cli audit http://localhost:3000/signup --ci
```

| Option | What it does |
| --- | --- |
| `--urls <file>` | One URL per line, `#` comments allowed |
| `--out <file>` / `--md <file>` | Full JSON report / Markdown summary tables |
| `--ci` | Exit 1 if anything leaks |
| `--anonymize` | Replace site names with `site-001`, `site-002`, ... in reports |
| `--observe` | Let leaking requests through (default: abort them) |
| `--wait <ms>` / `--max-wait <ms>` | Minimum wait after filling (default 3000), then keep waiting while third-party traffic continues, up to 12000 |
| `--concurrency <n>` | Sites in parallel (default 2) |
| `--json`, `--headed`, `--timeout`, `--ua-suffix` | See `--help` |

No Chromium installed? It falls back to your system Chrome or Edge. Otherwise run `npx playwright install chromium`.

## Gate your PRs

Drop [`.github/workflows/beforesubmit-example.yml`](./.github/workflows/beforesubmit-example.yml) into your repo:

```yaml
- run: npx --yes playwright install --with-deps chromium
- run: |
    npx --yes beforesubmit-cli audit \
      "$APP_URL/signup" "$APP_URL/checkout" "$APP_URL/quote" \
      --ci --md beforesubmit.md
- if: always()
  run: cat beforesubmit.md >> "$GITHUB_STEP_SUMMARY"
```

A marketing team adds a new "advanced matching" toggle in a tag manager, and the build goes red before it ships.

## Try it in 10 seconds

Open the **[live demo](https://jaydeep-pipaliya.github.io/beforesubmit/)**: a fake bank form with a fake ad pixel. Click "Fill with sample data" and watch your hashed email, phone and SSN get sent while you're still on the form. The fake ad network sits at a `.invalid` address that can never resolve, so nothing reaches anyone.

Install the extension and reload: the requests are blocked and the red banner shows up. Or audit it from your terminal:

```bash
npx beforesubmit-cli audit https://jaydeep-pipaliya.github.io/beforesubmit/
```

To run the full two-site demo locally, including first-party traffic that must not be flagged:

```bash
git clone https://github.com/jaydeep-pipaliya/beforesubmit && cd beforesubmit
pnpm install && pnpm build
pnpm demo
```

That starts a fake bank at `http://bank.localhost:4173` and a fake ad tracker on a separate site. The tracker hashes your SSN, email and phone on blur and tries `fetch`, `XHR`, `sendBeacon` and an image pixel. The bank also autosaves your draft to its own API, which must **not** trigger an alert. Load `packages/extension/dist/chrome` as an unpacked extension and type into the form, or run `node packages/cli/dist/cli.js audit http://bank.localhost:4173/`.

## Honest limitations

- **Server-side sharing is invisible to any browser tool.** If a site posts your form to its own server and forwards it to Meta's Conversions API or similar, beforesubmit can't see that. It only sees what your browser sends.
- **Page hooks can be evaded** by a site that targets beforesubmit specifically, or by requests from Web Workers on Chromium. The Firefox build's network layer closes the worker gap.
- **`Blob` beacons** are read asynchronously. If they're clean they get forwarded a moment later, so a few might be lost on page unload.
- **The CLI only tests what it can see:** one page load, visible fields in the top frame. It doesn't click Continue on multi-step forms, solve CAPTCHAs, or log in.
- **Detection is by exact value.** Values the page transforms in ways we don't model (salted hashes, encryption, partial values) won't match. We prefer missing a leak to crying wolf.
- **Not legal advice.** A finding means data left the browser for a third party before Submit. Whether that's lawful depends on notices, consent and jurisdiction.

## Responsible use of batch audits

If you audit sites you don't own:

1. **Public pages only.** No logins, no paywalls, no bypassing bot protection. If a site blocks the audit, that's the result.
2. **Synthetic data only.** Never put a real person's details into the CLI. It doesn't ask, and that's on purpose.
3. **Be gentle.** One page load per URL, concurrency of 2 by default, an honest `beforesubmit-audit` User-Agent suffix.
4. **Never submit.** The tool won't, and you shouldn't script around it.
5. **Disclose before you name.** Send findings to the site's security or privacy contact and give them time to fix it before you publish named results. Aggregate, anonymized stats (`--anonymize`) are fine to publish right away. A disclosure template lives in [docs/LAUNCH.md](./docs/LAUNCH.md#responsible-disclosure-template).

## Audit methodology

This is the method behind the beforesubmit launch study ([link coming](#)). Anyone can reproduce it with `--urls`.

1. Each URL loads once in a fresh, cookie-less Chromium context with service workers disabled.
2. Visible inputs are classified from `type`, `name`, `id`, `autocomplete`, `placeholder`, `aria-label` and the `<label>` text, with format checks (Luhn, SSN pattern) as a fallback.
3. Recognized fields get synthetic values that are reserved or invalid by design: `.invalid` email domain (RFC 2606), `555-01xx` fictional phone range, never-issued `9xx-01` SSN, a public payment test card.
4. `input`, `change` and `blur` fire per field, then the page gets 3 seconds. Submit is never clicked, Enter is never pressed, programmatic submission is disabled.
5. Every request leaving the page's registrable domain (eTLD+1, public suffix list including private suffixes) is checked for the synthetic values across 9 encodings and the normalizations ad pixels use. Same-site subdomains are first-party and excluded.
6. Sites that refuse automated browsers (HTTP 403/429 or a bot-challenge page) are reported as **not testable**, not as passing, and are left out of the leak rate. The audit never tries to get around bot protection.
7. A site counts as leaking if at least one synthetic value reaches a third party before submission. Reports give per-site results plus counts by recipient, field, encoding and transport.

## Repo layout

| Path | What's in it |
| --- | --- |
| [`packages/core`](./packages/core) | Detection engine: field classifier, synchronous SHA-256/SHA-1/MD5, variant index, payload inspector, eTLD+1 check, vendor map. One dependency (`tldts`). |
| [`packages/extension`](./packages/extension) | Manifest V3 extension. MAIN-world interceptors, closed-shadow-DOM banner, popup, Firefox `webRequest` layer. |
| [`packages/cli`](./packages/cli) | `npx beforesubmit-cli audit`. Playwright-based, batch reports, CI mode. |
| [`demo`](./demo) | Fake bank and fake tracker on two local sites. |
| [`site`](./site) | The hosted live demo on GitHub Pages. |
| [`e2e`](./e2e) | Playwright tests that load the built extension and the CLI against the demo. |

```bash
pnpm install
pnpm build && pnpm typecheck && pnpm test   # unit tests
pnpm e2e                                    # extension + CLI against the demo
pnpm demo:record                            # re-record assets/demo.gif
```

## Contributing

Issues labeled [good first issue](https://github.com/jaydeep-pipaliya/beforesubmit/labels/good%20first%20issue) are small and come with pointers to the exact file and test to change. The most useful contributions are new vendor labels, non-English field labels, and encodings that trackers use and beforesubmit misses. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the ground rules.

Found a site leaking? Use the [missed leak](https://github.com/jaydeep-pipaliya/beforesubmit/issues/new?template=missed-leak.yml) template. Got a warning on a site that wasn't leaking? Use [false positive](https://github.com/jaydeep-pipaliya/beforesubmit/issues/new?template=false-positive.yml). False positives get fixed first.

## Why now

Several state privacy changes land on **January 1, 2027**: Oklahoma's and Louisiana's comprehensive privacy laws take effect, California's rules on automated decision-making technology and AB 566 (browsers must offer an opt-out preference signal) start applying, and New Hampshire's ban on selling data of children under 13 begins. None of that makes a hashed SSN in an ad pixel okay today. It's just a good week to check your forms.

## License

MIT
