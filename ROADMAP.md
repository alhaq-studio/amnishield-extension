# AmniShield Browser Extension - Roadmap & Technical Milestones

## Technical Baseline (v0.3.0)

AmniShield Browser Extension delivers private, zero-telemetry web filtering, short-form feed blocking, and cross-device cloud policy synchronization via Manifest V3 and declarativeNetRequest.

---

## Strategic Architectural Principles

- **Zero-Knowledge Privacy:** 100% of URL analysis, keyword matching, and feed detection runs locally on-device. Zero telemetry, browsing histories, or user metrics are transmitted externally.
- **Manifest V3 declarativeNetRequest Engine:** High-performance, low-latency declarative network blocking with dynamic rule registration for blocked domains.
- **Unified PolicyPayload v2 Synchronization:** Seamless bi-directional synchronization with the AmniShield ecosystem (Android, Windows, Web Console) using standardized domain, keyword, and schedule representations.
- **Mindful Pause Over Hard Blocks:** Full-screen mindfulness break screens with breathing exercises and reflection quotes rather than jarring technical error walls.

---

## Milestone Tracker

### Milestone 0.1.0 - Foundation & DeclarativeNetRequest Engine [COMPLETED]
- [x] Initial Manifest V3 architecture with background service worker and content script injection.
- [x] High-speed URL matching and domain normalization engine.
- [x] Dynamic declarativeNetRequest rule registration for blocked hostnames.
- [x] Full-screen mindful breathing pause overlay for blocked destinations.

### Milestone 0.2.0 - Short-Form Feed & Keyword Suppression [COMPLETED]
- [x] DOM mutation observers for YouTube Shorts, Instagram Reels, and TikTok feeds.
- [x] Regex-based keyword query interception in leading search engines.
- [x] Options and popup management interface built with React and Tailwind CSS.
- [x] Dual-browser support: Chromium (Chrome, Brave, Edge MV3) and Firefox (AMO MV2).

### Milestone 0.3.0 - Cloud Policy Sync & PolicyPayload v2 Alignment [COMPLETED]
- [x] **PolicyPayload v2 Integration:** Structured payload support separating `blocked_domains`, `blocked_keywords`, and multi-blocker schedule matrices.
- [x] **Pre-Sync Snapshot & Recovery:** Automated snapshot backups prior to applying cloud policies to guarantee non-destructive sync rollback.
- [x] **Dual Conflict Resolution Strategies:** Support for both non-destructive `MERGE` and authoritative `FORCE_REPLACE` policy application modes.
- [x] **Data Collection Privacy Compliance:** Explicit Firefox `data_collection_permissions: { required: ["none"] }` configuration verifying strict zero telemetry.
- [x] **Automated CWS Packaging:** Standardized store zip distribution script generating `AmniShield-Browser-Extension-CWS.zip`.

### Milestone 0.4.0 - First-Class Standalone Gate, Symmetric QR/PIN Pairing & Master PIN Resolution [IN PROGRESS - STEP 2 COMPLETE]
- [x] **First-Class Onboarding Choice:** Explicit onboarding choice in Step 5 between "Continue without an Account (Complete Offline Mode)" [RECOMMENDED - LOCAL ONLY] and "Enable Ecosystem Cloud Sync & Pairing" [OPTIONAL MULTI-DEVICE].
- [x] **Strict Standalone Network Gate:** In `accountMode: "standalone"` without an active pairing PIN or session, all cloud sync routines (`pullAndApplyCloudPolicy`, `pushLocalPolicyToCloud`, `pollDualSync`) short-circuit with zero outbound network requests.
- [x] **On-Demand Mode Switching:** In-app control under Protection & Sync allowing instantaneous switching between Offline Standalone Mode and Cloud Sync Mode at any time.
- [x] **Ephemeral 6-Digit PIN & Symmetric Local QR Quick-Pairing:** Popup header `"Pair"` link to Dashboard `#pair`, 2-way QR/PIN handshake (`claimConsolePairingPin` & `generateExtensionPairingSession`), strict 5-device quota gate (`MAX_PAIRED_DEVICES = 5`), instant rule/Master PIN conflict resolution modal, and `v3$` PBKDF2 hashing parity.
- [ ] **Air-Gapped Offline PolicyPayload v2 JSON File Export/Import:** Standalone cryptographic JSON file import and export allowing air-gapped distribution of rules, schedules, and filters without external connectivity.

### Milestone 0.5.0 - Portal Guard Parity & 3-Axis Governance [HELP WANTED - PASS 2 & DEVELOPER GATED]
See canonical specification ([docs/ADMIN_CONSOLE_PLAN.md](docs/ADMIN_CONSOLE_PLAN.md)), active gate ledger ([FEATURE_GATES.md](FEATURE_GATES.md)), and [`.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md`](.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md):
- [x] **Developer-Only Admin Portal Gate (Path B):** Added `src/lib/featureGates.ts` (`ADMIN_PORTAL_PUBLIC_ENABLED = false`, `CLOUD_RULE_SYNC_ENABLED = true`) and `profiles.is_developer_admin` hydration in `cloudSync.ts` while preserving E2EE Cloud Rule Sync and local blocking.
- [ ] **One-Way Portal Guard & 3-Axis Parity (Pass 2):** Support granular `PolicyPayload v2.1` Portal flags (`allow_local_strengthening`, `allow_local_security_edits`, `allow_local_emergency_reset`, `strict_portal_only`), prohibit client-side `is_supervised` downgrades, and keep Realtime foreground-only (`id=eq.<deviceId>`).
