# Chrome Web Store listing

Everything needed to submit beforesubmit, field by field, in the order the developer dashboard asks for it. Regenerate the images with `pnpm build && pnpm store:assets`.

## Upload

- **Package:** `beforesubmit-chrome.zip` from the [latest release](https://github.com/jaydeep-pipaliya/beforesubmit/releases/latest), or build it with `pnpm --filter ./packages/extension run package` (writes `packages/extension/dist/beforesubmit-chrome.zip`).
- Every new upload needs a higher `version` in `packages/extension/static/manifest.chrome.json`.

## Store listing tab

**Name** (from the manifest): beforesubmit

**Summary** (from the manifest, 85 of 132 characters):

> Catches and blocks websites sending what you type to ad pixels before you hit Submit.

**Description:**

```
You type your SSN into a bank application. You haven't clicked anything yet. A tracking pixel on the page hashes it and sends it to an ad network the moment you move to the next field.

That is not hypothetical. In December 2026, researchers reported eight US banks and credit unions sending hashed applicant data, including SSNs, driver's license numbers, emails and phone numbers, to ad pixels while people were still typing, on applications that were never submitted.

beforesubmit stops it.

WHAT IT DOES
• Watches what a page tries to send to other websites while you fill in a form.
• If a request carries something you typed, it blocks the request before it leaves your browser.
• A red banner names who tried: "BLOCKED · ads-api.x.com tried to read your SSN (SHA-256) before you clicked Submit."
• Details shows every attempt: recipient, field, encoding and channel.
• Export Evidence saves a redacted JSON report you can attach to a complaint.

WHAT IT CATCHES
• Fields: email, phone, SSN, tax ID, card number, bank account and routing numbers, driver's license, passport, date of birth, name.
• Encodings: plain text, URL-encoded, Base64, SHA-256, SHA-1, MD5.
• Channels: fetch, XHR, sendBeacon, image pixels, script and iframe URLs, WebSocket.

NO FALSE ALARMS ON THE SITE YOU ARE USING
Requests to the site you are on, including its own subdomains, are never flagged. Your bank can still save your draft. Only data heading to a different site counts.

PRIVATE BY DESIGN
• Matching happens in memory, on your device. What you type is never stored, logged or sent anywhere.
• Only redacted findings are kept: which site, which kind of field, which tracker. Never the value.
• No account, no servers, no analytics, no remote code.
• Open source (MIT). Read every line on GitHub.

MODES
• Block (default): stop the request and show the banner.
• Observe only: let it through, but still tell you.
• Allowlist any site with one click.

TRY IT IN 10 SECONDS
Open the live demo, a fake bank form with a fake ad pixel: https://jaydeep-pipaliya.github.io/beforesubmit/

HONEST LIMITS
beforesubmit sees only what happens in your browser. A site can still share data from its own servers after you submit, and a site that deliberately targets beforesubmit can evade it.

Source code, CLI auditor and GitHub Action: https://github.com/jaydeep-pipaliya/beforesubmit
```

**Category:** Privacy & Security

**Language:** English

**Graphic assets:**

| Field | File |
| --- | --- |
| Store icon (128×128) | `store/chrome/icon-128.png` |
| Screenshots (1280×800, up to 5, in this order) | `store/chrome/screenshots/1-blocked.jpg`, `2-details.jpg`, `3-popup.jpg`, `4-privacy.jpg`, `5-coverage.jpg` |
| Small promo tile (440×280) | `store/chrome/promo-small-440x280.jpg` |
| Marquee promo tile (1400×560) | `store/chrome/promo-marquee-1400x560.jpg` |

**Additional fields:**

- Official URL: none (leave unset unless a verified domain is added later)
- Homepage URL: https://github.com/jaydeep-pipaliya/beforesubmit
- Support URL: https://github.com/jaydeep-pipaliya/beforesubmit/issues
- Mature content: No

## Privacy practices tab

**Single purpose description:**

```
beforesubmit detects and blocks web pages from sending what the user types into form fields to third-party websites before the form is submitted, and tells the user which site tried.
```

**Permission justifications:**

`storage`

```
Stores the user's settings (block or observe-only mode, allowlisted sites) and a capped list of redacted findings (which site, which tracker host, which kind of field, which encoding) on the device, so the popup and banner can show what was blocked. Typed values are never stored.
```

`activeTab`

```
When the user opens the popup, reads the current tab's address so the popup can show that site's findings and let the user allowlist it.
```

Host permission (content scripts matching `<all_urls>`)

```
A form can leak typed data on any website, so the content scripts must run at document_start in every frame to inspect outgoing requests (fetch, XHR, sendBeacon, image, script and iframe URLs, WebSocket) before they leave the browser and block the ones that carry what the user typed to a different site. All inspection happens locally; the extension makes no network requests of its own.
```

**Are you using remote code?** No, I am not using remote code. All JavaScript is bundled in the package.

**Data usage (what user data do you plan to collect):** check none of the boxes. The extension reads form input locally to match it against outgoing requests, but nothing leaves the device and typed values are never stored.

**Certify all three:**

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://jaydeep-pipaliya.github.io/beforesubmit/privacy.html

## Distribution tab

- Visibility: Public
- Regions: All regions

## Review notes (optional "Notes for reviewers" field, if shown)

```
To see the extension work: open https://jaydeep-pipaliya.github.io/beforesubmit/ and click "Fill with sample data". The page's fake ad pixel sends hashed form values to ads.pixel-demo.invalid (a non-resolving .invalid host). beforesubmit blocks those requests and shows a red banner. Click the toolbar icon to see the findings. Source: https://github.com/jaydeep-pipaliya/beforesubmit
```

## Expect

The `<all_urls>` content scripts put the item into in-depth review, which can take longer than a few days. Clear justifications and the reviewer notes above are the best way to keep it short.
