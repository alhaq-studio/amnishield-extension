# AmniShield Extension — Package & Architecture Summary

## Overview

The AmniShield Browser Extension is a local-first, cross-browser distraction and website blocker built with WXT, React 19, TypeScript, and Tailwind CSS v4.

## Build Targets

```
.output/chrome-mv3/   (Chromium / Chrome Web Store MV3 build)
.output/firefox-mv2/  (Firefox AMO MV2 build; package via `npm run zip:firefox`)
```

### Engineering Capabilities
- [OK] Cross-browser support (Chrome, Brave, Edge via MV3; Firefox via MV2)
- [OK] Automated URL/keyword matcher tests (`npm run test` / `npx tsx tests/url-matcher.test.ts`)
- [OK] ReDoS-hardened user regex validation in `src/lib/match.ts`
- [OK] Local companion sync (`127.0.0.1:48192`) with strict loopback and extension-origin hygiene
- [OK] Optional client-side Zero-Knowledge E2EE Cloud Sync (`PolicyPayload v2.1`)
- [OK] Offline NIST P-256 ECDSA licence key verification

### Documentation & Compliance
- [OK] Privacy Policy (`PRIVACY_POLICY.md`) aligned with UK GDPR / EU GDPR and Chrome/Firefox store policies
- [OK] Store listing copy (`MARKETING_COPY.md`)
- [OK] Architecture & feature gates documentation (`ARCHITECTURE.md`, `FEATURE_GATES.md`, `README.md`)
