# Issue Draft: `[Help Wanted] Extension Portal Guard Enforcement & 3-Axis Sync Parity (Pass 2)`

**Target Repository:** `alhaq-studio/amnishield-extension`
**Labels:** `help wanted`, `enhancement`, `architecture`, `security`
**Gate Status:** Web Admin Console links are currently developer-gated under **Path B** ([FEATURE_GATES.md](../../FEATURE_GATES.md)).

---

## Summary

The AmniShield Browser Extension currently keeps Offline Standalone mode and self-managed E2EE Cloud Rule Sync active (**Path B**), while Admin Portal (`app.amnishield.com`) links are gated via `src/lib/featureGates.ts`. We are looking for contributors to help complete **Pass 2** Portal Guard enforcement and 3-Axis Sync parity alongside the Web Admin Console & Android Pass 1 work.

- **Canonical Architecture Plan:** [`docs/ADMIN_CONSOLE_PLAN.md` (`amnishield-site`)](https://github.com/alhaq-studio/amnishield-site/blob/main/docs/ADMIN_CONSOLE_PLAN.md)
- **Local Gate Ledger:** [FEATURE_GATES.md](../../FEATURE_GATES.md)

## Pass 2 Deliverables

1. **One-Way Portal Guard UI (`is_supervised`):**
   - Never expose a toggle in the extension UI to set `is_supervised = false` once enrolled; support explicit one-way escalation (`false -> true`) with a confirmation dialog explaining downgrades happen only from `app.amnishield.com`.
2. **Granular Portal Authority Enforcement (`PolicyPayload v2.1`):**
   - Respect `allow_local_strengthening`, `allow_local_security_edits`, `allow_local_emergency_reset`, `enforce_app_lock`, and `strict_portal_only` synced from E2EE `sync_records` while continuing to preserve Android Layer 2 & Desktop Layer 3 fields untouched.
   - Cleanly clear local lock state if remotely unpaired or when `strict_portal_only` is lifted from the Portal.
3. **Foreground-Only Realtime & Clean Un-Gating:**
   - Scope any Realtime subscription strictly to the open Extension options/popup foreground lifecycle (`id=eq.<deviceId>`) and tear down immediately on close/unmount to stay within Supabase's 500-connection Pro budget.
   - Flip `ADMIN_PORTAL_PUBLIC_ENABLED = true` in `src/lib/featureGates.ts` once Pass 1 + Pass 2 are complete.

## Cross-Repo Tracking
- **Pass 1 (Android Core):** `alhaq-studio/amnishield-android`
- **Pass 2 (Web Admin Console & Supabase Trigger/RPC):** `alhaq-studio/amnishield-site`

## Hard Invariants
- Preserve Chrome MV3 (`dist/chrome-mv3`) and Firefox MV2 (`dist/firefox-mv2`) compatibility and ReDoS-guarded keyword matching.
- Zero UTF-8 emojis anywhere (`check_no_emojis.mjs` and `npm run check` must pass).
