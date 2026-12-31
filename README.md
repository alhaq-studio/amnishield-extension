<div align="center">

<img src="public/icon/128.png" width="88" height="88" alt="Amn Shield">

# AmniShield Browser Extention

**Break the doomscroll.**

A browser extension that shows where your time actually goes online. It blocks the sites and feeds that keep pulling you back, and when you hit one it puts a calm breathing screen in the way instead of a hard wall. There is also a [AmniShield app for Android](https://AmniShield.com) if you want the same thing on your phone.

[![Chromium](https://img.shields.io/badge/Chromium-MV3-444?logo=googlechrome&logoColor=white)](#for-chrome-brave-and-other-chromium-browsers)
[![Firefox](https://img.shields.io/badge/Firefox-MV2-444?logo=firefoxbrowser&logoColor=white)](#for-firefox)
[![WXT](https://img.shields.io/badge/built%20with-WXT-444)](https://wxt.dev)
[![React](https://img.shields.io/badge/React-19-444?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-444?logo=typescript&logoColor=white)](https://www.typescriptlang.org)

[Discord](https://discord.com/invite/Vs9mwUtuCN) · [Donate](https://AmniShield.com) · [Android app](https://AmniShield.com) · [Website](https://alhaq.uk)

</div>

---

## Features

### Usage Stats

See where your time actually goes. AmniShield only counts a tab while you are looking at it, so something left open in the background never inflates your numbers. You get today's total at the top, a weekly bar graph you can scroll back through, and a list of sites sorted by time spent. Open any site and it breaks down by path, so `youtube.com` splits into the videos and the `/shorts` that quietly ate your afternoon.

### Website Blocker

Put websites into groups and pause each group one of three ways:

- **Usage Based.** The site blocks once you go over a daily time limit you set.
- **Time Based.** The site blocks during the hours you pick, like work time or late at night.
- **On each open.** AmniShield stops you for a quick check in every time you open it.

### Keyword Blocker

Block by URL pattern instead of a whole domain, so you can kill the feed and keep the tool. A group can hold keywords like:

- `youtube.com/shorts` for one section of a site
- `/reels` for a path on any site
- `*.reddit.com` for every subdomain
- `r:shorts|reels` for a raw regex when you need it

### Warning Screen

This is what you hit when you try to get past a block. Instead of a flat wall there is a breathing overlay that asks you to slow down for a second. You decide how hard it pushes back:

- **Never unlock.** The block holds and there is no way through.
- **Require effort.** Type out a sentence or write down why you want in.
- **Wait to unlock.** A timer runs before the page will open.

You can add your own message and cap how many times you are allowed through, so it stays a pause and not a punishment.

### Cross-Device Cloud Sync (PolicyPayload v2)

Seamlessly synchronise blocking rules, custom domain lists, keyword patterns, and focus schedules across Android, Desktop Guardian, and optional Cloud Sync (Web Admin Console is Coming Soon / Beta):

- **PolicyPayload v2:** Unified structured payload architecture supporting categorized blocking (Adult, Harmful, SafeSearch, Short-form reels).
- **Dual Sync Strategies:** Automatic bidirectional `MERGE` and authoritative `FORCE_REPLACE` with automatic local pre-sync backup snapshots.
- **Zero-Knowledge Privacy:** Cryptographic token authentication with strictly on-device rule evaluation.


## Installation

### From the Web Store (Recommended)

- **Chrome / Chromium Browsers:** Install the official extension directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/llbdoeiphjhnjlohogddiignodbmlomo?utm_source=item-share-cb).

### Manual Installation (Build from Source)

If you prefer to build the extension from source, it takes about two minutes:

```bash
npm install        # grab dependencies
npm run build      # Chromium  →  .output/chrome-mv3
npm run build:firefox  # Firefox  →  .output/firefox-mv2
```

### For Chrome, Brave, and other Chromium browsers

1. Run `npm install` then `npm run build`.
2. Open your extensions page (for example `chrome://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the `.output/chrome-mv3` folder.

### For Firefox (MV2)

1. Run `npm install` then rebuild the Firefox MV2 bundle with `npm run build:firefox` (outputs to `.output/firefox-mv2`, or package a zip with `npm run zip:firefox` into `dist/`).
2. Open `about:debugging` and click **This Firefox**.
3. Click **Load Temporary Add-on** and pick `manifest.json` inside `.output/firefox-mv2`.

> Temporary add-ons in Firefox are removed when you restart the browser.

## Contributing & Help Wanted (Web Admin Console — Coming Soon / Beta)

Web Admin Console (`app.amnishield.com`) links and Portal-Guarded enforcement are **Coming Soon (developer-gated Beta)** under **Path B (Offline + E2EE Cloud Rule Sync Only)** ([`FEATURE_GATES.md`](FEATURE_GATES.md)). Local on-device blocking, Desktop Guardian sync, and self-managed E2EE Cloud Rule Sync remain active.

Contributors are welcome to help build Pass 2 Portal Guard parity & 3-Axis Governance!

- **Canonical Plan (`amnishield-site`):** [`docs/ADMIN_CONSOLE_PLAN.md`](docs/ADMIN_CONSOLE_PLAN.md)
- **Active Feature Gates:** [`FEATURE_GATES.md`](FEATURE_GATES.md)
- **Extension Architecture:** [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Roadmap:** [`ROADMAP.md`](ROADMAP.md)
- **Extension Contributor Issue Draft:** [`.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md`](.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md)

Issues, ideas, and pull requests are all welcome. See **[CONTRIBUTING.md](CONTRIBUTING.md)** to get set up.

<div align="center">

Made by [Al-Haq Studio](https://github.com/alhaq-studio) · Take your time back.

</div>

Built by Al-Haq Studio, the builder wing of Al-Haq, as part of the Amni family. Al-Haq Initiative is the mission behind the work. Website: https://alhaq.uk Product website: https://amnishield.com
