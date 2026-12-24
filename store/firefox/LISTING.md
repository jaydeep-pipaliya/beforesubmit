# Firefox Add-ons (AMO) listing

Everything needed to submit beforesubmit to [addons.mozilla.org](https://addons.mozilla.org/developers/), in the order the submission flow asks for it. No fee.

## Before you upload

- **Package:** `beforesubmit-firefox.zip` from the [latest release](https://github.com/jaydeep-pipaliya/beforesubmit/releases/latest), or build it with `pnpm --filter ./packages/extension run package` (writes `packages/extension/dist/`).
- **Source code:** `beforesubmit-source.zip` from the same release (or the same `package` command). AMO requires it because the extension is bundled with esbuild.
- **Already checked:** `web-ext lint` reports 0 errors, 0 warnings, 0 notices. A clean checkout rebuilds the package byte for byte. In Firefox 162 with the extension installed, the demo's tracker received none of the typed values while first-party requests went through.
- Every new upload needs a higher `version` in `packages/extension/static/manifest.firefox.json`.

## Step 1: How to distribute

**On this site** (listed). Firefox only installs signed add-ons, and a listing is how most people will find it.

## Step 2: Upload

Upload `beforesubmit-firefox.zip`. Compatibility: Firefox (desktop) and Firefox for Android; the manifest sets 140 and 142 as minimums.

## Step 3: Source code

**Do you need to submit source code?** Yes. Upload `beforesubmit-source.zip`.

## Step 4: Describe the add-on

**Name:** beforesubmit

**Add-on URL:** `beforesubmit`

**Summary** (85 of 250 characters):

```
Catches and blocks websites sending what you type to ad pixels before you hit Submit.
```

**Description:** paste the description block from [`store/chrome/LISTING.md`](../chrome/LISTING.md#store-listing-tab) unchanged. AMO keeps line breaks.

**Categories:** Privacy & Security

**Tags:** privacy, security, anti-tracker (pick whatever of these the form offers)

**Support email:** your choice (optional). **Support website:** https://github.com/jaydeep-pipaliya/beforesubmit/issues

**Homepage:** https://github.com/jaydeep-pipaliya/beforesubmit

**License:** MIT License

**Does this add-on have a privacy policy?** Yes. Paste:

```
beforesubmit does not collect, transmit, sell or share any of your data. It has no servers. Everything happens in your browser.

What it reads: to recognize your own input inside outgoing requests, the extension reads the values of form fields on the page you are using. Those values, and the hashes computed from them for matching, stay in memory. They are never written to storage, never logged and never sent anywhere.

What it stores, on your device only: your settings (block or observe-only mode, allowlisted sites); redacted findings (time, the site you were on, the host the data was going to, the tracker's name if known, the kind of field, the encoding, the channel, whether it was blocked, and a salted digest that cannot be reversed), capped at the latest 1,000; and a per-tab counter for the toolbar badge. A finding never contains what you typed or a plain hash of it. Click "Clear" in the popup to delete findings, or remove the add-on to delete everything.

What it sends: nothing. The add-on makes no network requests of its own: no analytics, no telemetry, no remote code. "Export evidence" saves a redacted JSON file to your computer only when you click it.

Full policy: https://jaydeep-pipaliya.github.io/beforesubmit/privacy.html
Source code: https://github.com/jaydeep-pipaliya/beforesubmit
```

**Notes to reviewer:**

```
WHAT IT DOES
Blocks pages from sending what the user typed into form fields to third-party sites before the form is submitted, and shows a banner naming the recipient. To see it work: open https://jaydeep-pipaliya.github.io/beforesubmit/ and click "Fill with sample data". The page's fake ad pixel sends hashed values to ads.pixel-demo.invalid (a non-resolving .invalid host). The add-on blocks those requests and shows a red banner; the toolbar popup lists them.

BUILD FROM SOURCE (beforesubmit-source.zip)
Requirements: Node.js 22 or newer, pnpm 11.9.0 (run `corepack enable` and the version pinned in package.json is used).
  pnpm install --frozen-lockfile
  pnpm --filter ./packages/extension run build
Output: packages/extension/dist/firefox (identical to the uploaded package).
The build is esbuild (packages/extension/scripts/build.mjs). Our code lives in packages/core/src and packages/extension/src (TypeScript). The only bundled third-party runtime library is tldts (Public Suffix List lookup, MIT).

WHY IT DOES WHAT IT DOES
- main.js runs as a MAIN-world content script at document_start. It wraps fetch, XMLHttpRequest, navigator.sendBeacon, WebSocket.send and the src setters of img/script/iframe so it can inspect a request before the page sends it, and drop it if it carries what the user typed to a different site (compared by eTLD+1). It also wraps history.pushState/replaceState and the document.title setter, to flag typed values written into the URL or title where every script can read them. Wrapped functions report native toString output, because many sites' bot-detection scripts break or change behavior when built-ins look patched.
- content.js (isolated world) talks to main.js over a private MessageChannel, receives redacted findings and draws the banner in a closed shadow root.
- webRequest + webRequestBlocking (Firefox only) add a network-level check for requests the page hooks cannot see (workers, parser-inserted pixels). The page sends the background only salted digests of typed values, never the values.
- storage keeps settings and capped, redacted findings. activeTab lets the popup show the current site.
- data_collection_permissions is "none": nothing leaves the device and the add-on makes no network requests of its own.
```

## Step 5: Images

AMO takes the icon from the package. Upload the screenshots from `store/chrome/screenshots/` in order: `1-blocked.jpg`, `2-details.jpg`, `3-popup.jpg`, `4-privacy.jpg`, `5-coverage.jpg`.

## Later: automatic updates (optional)

Once the listing exists, new versions can be submitted from CI with `web-ext sign --channel=listed`. That needs an AMO API key and secret (addons.mozilla.org → Tools → Manage API Keys) saved as repository secrets. Say the word and it gets wired into the release workflow.
