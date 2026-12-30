# Launch playbook

Internal notes for shipping beforesubmit and the launch study. Nothing here is user-facing.

## 1. Record the hero GIF (6 seconds)

Automated, reproducible, identical every time:

```bash
pnpm install
pnpm demo:record        # builds the extension, records, writes assets/demo.webm + assets/demo.gif
HEADED=1 pnpm demo:record   # same, with a visible window
```

The script ([scripts/record-demo.mjs](../scripts/record-demo.mjs)) runs this storyboard at 1280×720:

| Time | What happens |
| --- | --- |
| 0.0s | Clean bank form, nothing else on screen |
| 0.5s | Types `jane.doe@example.com` into Email |
| ~1.6s | Clicks Phone. Banner drops: `BLOCKED · ads.tracker.localhost tried to read your email (SHA-256)...` |
| ~2.3s | Types the phone number, clicks SSN. Banner switches to phone |
| ~3.6s | Types `900-01-0001`, clicks away. Banner switches to **SSN (SHA-256)** |
| 3.8s to 6.8s | Hold on the final frame so people can read it |

Manual recording (for a narrated clip or a different crop):

1. `pnpm build && pnpm demo`
2. Load `packages/extension/dist/chrome` unpacked in a fresh Chrome profile, window at 1280×720, zoom 100%, bookmarks bar hidden.
3. Record the window with Kap, CleanShot or OBS. Type at a natural pace and tab between fields.
4. Convert:
   ```bash
   ffmpeg -i clip.mov -vf "fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" assets/demo.gif
   ```
5. Keep it under 3 MB so it autoplays on GitHub mobile.

Terminal screenshot for social:

```bash
pnpm demo &
FORCE_COLOR=1 node packages/cli/dist/cli.js audit http://bank.localhost:4173/ --wait 1500
```

Use a dark theme, 15 to 16 pt font, an 80-column window, and crop tight to the box.

## 2. Running the 50 to 100 site study

### Before

- [ ] Write the list first and freeze it in `study/sites.txt`. Pick by a rule you can state in one sentence ("the 50 largest US banks by deposits, their public checking-account application page"). Don't cherry-pick known offenders.
- [ ] Only public pages that need no login. Skip anything behind a CAPTCHA or bot wall; record it as "not testable".
- [ ] Note the date, tool version (`npx beforesubmit-cli --version`), Chromium version and your network location.
- [ ] Read the Responsible use section in the README out loud to yourself. Really.

### Run

```bash
npx beforesubmit-cli audit --urls study/sites.txt \
  --out study/raw.json --md study/report.md --concurrency 2
npx beforesubmit-cli audit --urls study/sites.txt \
  --out study/public.json --md study/public.md --anonymize --concurrency 2
```

- [ ] Run the whole list twice on different days. Report a site as leaking only if both runs agree, or say clearly that you used single runs.
- [ ] For every LEAK, re-run that single URL with `--headed` and confirm it by eye in DevTools. Keep the redacted JSON from the extension's **Export Evidence** as your record.
- [ ] Spot-check 5 PASS results the same way to make sure nothing is being missed.
- [ ] Keep `raw.json` private until disclosure is done. Publish `public.json` / `public.md`.

### What the post can claim

- "X of N sites with PII fields sent typed data to a third party before Submit", with N defined exactly.
- Breakdowns by recipient, field, encoding and transport (they're in the Markdown report).
- The method (link the README's Audit methodology section).

### Claims we deliberately don't make

- Not "26 state laws start Jan 1". Name the specific changes: Oklahoma and Louisiana comprehensive privacy laws, California's ADMT rules and AB 566, New Hampshire's under-13 data sale ban.
- Not that private pixel lawsuits are expanding. California's SB 690 makes pen-register pixel suits AG-only.
- Not that a site "broke the law". We report what left the browser. Legality is for lawyers and regulators.
- Not that beforesubmit sees server-side Conversions API traffic. It can't.
- Not that hashing is anonymization, and not that it's always malicious either. Say what was sent.

## 3. Responsible disclosure template

Send to `security.txt` contacts first, then privacy@ / the DPO, then a support channel. Keep a log of dates.

> **Subject:** Form data sent to third-party ad pixels before submission on {page}
>
> Hi {team},
>
> I'm running an independent audit of public application forms with an open-source tool, beforesubmit (github.com/jaydeep-pipaliya/beforesubmit). On {date} I found that {page} sends data typed into the form to third parties before the user clicks Submit:
>
> - {field, e.g. SSN} sent as {encoding, e.g. SHA-256} to {host} ({vendor}) via {transport}
> - ...
>
> To reproduce: `npx beforesubmit-cli audit {url} --headed`. It fills the form with synthetic data (test-audit@example.invalid, SSN 900-01-0001) and never submits. Redacted evidence is attached.
>
> This often comes from an "automatic advanced matching" or "enhanced conversions" setting in a tag manager rather than from your own code.
>
> I plan to publish aggregate, anonymized results on {date}. Named results will be published no earlier than {date + 30 days}, and I'll note any fix you make before then. Happy to confirm a fix or answer questions.
>
> {name}

## 4. Launch posts

Plain language. No "revolutionary", no "game-changer", no emoji walls. Lead with the thing people can verify themselves.

### Show HN

**Title:** Show HN: beforesubmit, see what forms send to ad pixels before you click Submit

**URL field:** https://github.com/jaydeep-pipaliya/beforesubmit

**Text:**

> Hi HN. After the reports that several US banks were sending hashed SSNs and driver's license numbers from loan and account applications to Reddit and X pixels before anyone clicked Submit, I wanted to know how common this is and to block it on my own machine.
>
> beforesubmit is two things:
>
> 1. A browser extension that remembers what you type (in page memory only) and checks every outgoing fetch/XHR/beacon/pixel against it, including SHA-256/SHA-1/MD5 and Base64 forms. If a third party gets it, the request is dropped and you get a banner.
> 2. A CLI, `npx beforesubmit-cli audit <url>`, that fills a form with fake data, never submits, and tells you what leaked. It has a `--ci` flag so teams can catch this in a PR.
>
> Some details HN might care about: hashing is synchronous pure TypeScript, because `crypto.subtle` is async and a `sendBeacon` is gone before it resolves. First-party is decided by eTLD+1, so `api.bank.com` from `www.bank.com` never alerts. Findings are redacted: no values, no hashes.
>
> Limits: it can't see server-side forwarding (Conversions API), and a site that targets it specifically can evade page hooks.
>
> You can watch it happen without installing anything: https://jaydeep-pipaliya.github.io/beforesubmit/ is a fake bank form with a fake pixel. Type into it and the page lists what the "ad pixel" tried to send. Or run `npx beforesubmit-cli audit https://jaydeep-pipaliya.github.io/beforesubmit/` and the CLI reports the same leaks.
>
> Feedback on false positives is the most useful thing you can give me.

### r/SideProject, r/opensource, r/chrome_extensions

Do **not** post this in r/privacy: its rules 3 (no self-promotion, instant ban) and 13 (app posts on hold, open source included) forbid it. Ask the r/privacy mods first if you want it there. The text below works in the subreddits named in this heading.

**Title for r/opensource:** Some websites send your email and phone number to ad trackers before you even click Submit. I made a free, open-source tool that catches it

**Title for r/chrome_extensions:** I made a free extension that stops websites from sending what you type to ad trackers before you click Submit

**Title for r/SideProject:** I built a free extension that blocks sites from sending what you type to ad pixels before you hit Submit

> You know the investigation where banks were sending hashed SSNs from application forms to Reddit and X pixels before people submitted? I wanted to see it happen on my own screen, so I built beforesubmit.
>
> It watches what you type (only in the page, nothing stored or uploaded) and if a third party tries to send it, even hashed, it blocks the request and shows a red banner saying who, which field, and how it was encoded.
>
> Open source, no account, no server. Chrome/Edge/Brave and Firefox. Try it on a fake bank form, no install needed: https://jaydeep-pipaliya.github.io/beforesubmit/
>
> Code: https://github.com/jaydeep-pipaliya/beforesubmit
>
> It won't catch data a site forwards from its own server after you submit. Nothing in a browser can. But the "before you clicked anything" part is now visible.

### r/webdev

**Title:** Your signup form might be sending emails/phones to ad pixels on blur. Here's a one-line check for CI

> Tag managers make it easy to turn on "automatic advanced matching" or "enhanced conversions" without a code review. Those features hash form fields and send them as the user types, before Submit.
>
> `npx beforesubmit-cli audit https://yoursite.com/signup` fills the form with fake data, never submits, and prints which third party got which field and in what encoding. `--ci` exits non-zero, and there's a copy-paste GitHub Action.
>
> It checks raw, URL-encoded, Base64, SHA-256/SHA-1/MD5 (hex and Base64), US phone numbers in E.164 form, and nested JSON/form/Base64 bodies. Same-site subdomains count as first-party.
>
> Live demo you can audit: https://jaydeep-pipaliya.github.io/beforesubmit/
>
> Repo: https://github.com/jaydeep-pipaliya/beforesubmit. Happy to take PRs for vendor labels or encodings I missed.

### X / LinkedIn

> Typed a fake SSN into a fake bank form. Never clicked Submit. A "pixel" tried to send the SHA-256 of it to an ad server anyway.
>
> beforesubmit caught it and blocked it. Try the fake form yourself: https://jaydeep-pipaliya.github.io/beforesubmit/
>
> Free extension + `npx beforesubmit-cli audit <url>` for your own forms. Open source: https://github.com/jaydeep-pipaliya/beforesubmit

Follow-up post, only after a study is done and affected sites have been notified (see sections 2 and 3):

> I checked {N} {category} sites with the same tool. {X} of them sent something typed into the form to a third party before Submit.
>
> Most common: {field} to {vendor}, as SHA-256.
>
> Method, anonymized data and the tool are all public: {link}

## 5. Launch day checklist

- [x] Replace `OWNER` in README links, CLI help and this file.
- [x] Add links to the original investigation and TechCrunch article in the README.
- [x] Publish `beforesubmit-cli` to npm (0.1.1).
- [x] Create a GitHub Release with `beforesubmit-chrome.zip` and `beforesubmit-firefox.zip` (v0.1.0).
- [ ] (Optional, later) Chrome Web Store and Firefox AMO. Listings are ready in `store/`. Not needed for launch: the Releases zips work.
- [x] Hosted live demo on GitHub Pages.
- [x] Starter issues (#1 to #7) and a PR template.
- [x] Issue templates for false positives and missed leaks (redacted evidence only).
- [x] Repo topics: `privacy`, `tracking`, `pixel`, `pii`, `browser-extension`, `playwright`, `security`.
- [ ] Post Show HN on a weekday morning US Eastern. Be in the thread for the first 3 hours.
