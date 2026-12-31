# Privacy Policy - AmniShield Browser Extension

**Developer:** Al-Haq Studio  
**Last Updated:** December 26, 2026  
**Effective Date:** July 16, 2026

## Introduction

AmniShield ("we," "our," or "us") is developed by **Al-Haq Studio**, an independent Islamic software studio committed to protecting your privacy while providing faith-aligned digital wellbeing tools. This Privacy Policy explains how the AmniShield Browser Extension handles your data.

## About Al-Haq Studio

**Al-Haq Studio** builds privacy-first, local-first software that protects attention and guards values.

**Developer Information:**
- **Developer Name**: Al-Haq Studio  
- **Website**: https://alhaq.uk
- **Product Website**: https://amnishield.com
- **Contact Email**: info@alhaq.uk
- **Support**: support@alhaq.uk | support@amnishield.com

## Information We Handle

### 1. Data Stored Locally (Default Mode)
By default, AmniShield operates in **Local / Private (Offline Standalone) mode** with **zero external network calls**. All core data is stored locally on your device using the browser's `storage.local` API:
- **Settings and Preferences**: Your blocking preferences (harmful content packs, social media filters, custom domains, custom keywords, focus schedules, and reel-blocking settings).
- **Local Lock Password**: Hashed locally on-device for the extension lock feature; never stored in plaintext.
- **Offline License Key**: Verified locally using NIST P-256 ECDSA public-key cryptography without network calls.

### 2. Optional Local Companion Sync (`127.0.0.1:48192`, `guardianSync.ts`)
If you install **AmniShield Desktop** on the same computer and keep local rule sync enabled, the extension communicates with the local Guardian HTTP API on `http://127.0.0.1:48192` to synchronise your desktop blocklists and enforcement status:
- Traffic is restricted strictly to loopback (`127.0.0.1`) and never leaves your computer.
- Requests omit browser cookies and referrer headers (`credentials: "omit"`, `referrerPolicy: "no-referrer"`).
- You can disable local companion sync in extension settings at any time.

### 3. Optional Cloud Sync (`cloudSync.ts`)
Cloud sync is **strictly optional** and disabled by default in Local / Private mode. If you explicitly sign in with your account or pair the extension with `app.amnishield.com` using a 6-digit pairing PIN:
- The extension communicates with our Supabase backend (`jrgpmcomvibgklmvnxud.supabase.co`) to synchronise your blocking policies (`PolicyPayload v2.1`), device metadata (`device_name`, `platform`, `last_heartbeat`), and account status.
- Personal cloud sync records are encrypted client-side using WebCrypto Zero-Knowledge End-to-End Encryption (AES-GCM) before upload so our servers cannot read your rule contents.
- You may switch back to Local / Private mode, unlink your device, or delete your cloud account at any time.

### Data We Do NOT Collect
- [NO] Browsing history or visited website content
- [NO] Advertising trackers, behavioural profiling, or third-party analytics SDKs
- [NO] Background telemetry or automatic crash uploads
- [NO] Sale of user data to third parties

## How We Use Information

- **Local Blocking**: Settings, domains, keywords, and schedules are evaluated locally in real time to enforce your chosen blocking rules.
- **Local Authentication**: Your lock password is used solely for local access control.
- **Optional Sync**: When explicitly enabled by you, local companion sync or cloud sync keeps your own devices' blocking rules consistent.

## Data Security

- All local settings are stored using browser-standard extension storage APIs.
- Passwords are hashed locally and never stored in plaintext.
- Optional cloud sync uses HTTPS/TLS in transit and client-side Zero-Knowledge E2EE for synced rule records.

## Data Sharing

**Al-Haq Studio does not sell, rent, or trade your data.** When you remain in default Local / Private mode, no data leaves your device. When you opt into optional Cloud Sync, encrypted sync data and authentication sessions are processed solely by our infrastructure provider (Supabase) to deliver the sync feature you requested.

## Browser Permissions

### Required Permissions
- **storage**: To save your preferences and local caches on-device.
- **tabs**: To inspect active tab URLs for domain, keyword, and usage rule evaluation.
- **declarativeNetRequest**: To block matched domains efficiently at the network level.
- **webNavigation**: To evaluate navigation events for domain, path, and keyword rules.
- **alarms**: To run scheduled block timers and optional periodic sync checks without background polling loops.
- **Host permissions (`<all_urls>`)**: To apply content blocking overlays and keyword rules across websites you visit.

### Why These Permissions Are Needed
These permissions are required strictly for the extension's user-configured content blocking functionality and are never used for tracking or advertising.

## Your Rights

- **Full Local Control**: Modify or clear your local settings at any time; uninstalling the extension removes all local browser storage.
- **Optional Cloud Deletion**: If you opted into Cloud Sync, you can unlink your device or delete your cloud account and synced records directly from your account settings or by emailing `support@alhaq.uk`.
- **Transparency**: Source code is open and auditable.

## Updates to This Policy

We may update this Privacy Policy to reflect changes in our practices or applicable law. Updates will be posted with a new "Last Updated" date.

## Contact Information

For privacy or support inquiries:
- **Email**: support@alhaq.uk | support@amnishield.com
- **Website**: https://alhaq.uk | https://amnishield.com
- **GitHub**: https://github.com/alhaq-studio

## Applicable Standards

This extension and privacy policy are designed to align with:
- Chrome Web Store Developer Program Policies
- Firefox Add-on Policies
- UK GDPR / EU GDPR (General Data Protection Regulation)
- Islamic principles of trust (*Amanah*) and privacy protection

---

**Developed by Al-Haq Studio**
