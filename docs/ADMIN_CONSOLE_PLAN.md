# AmniShield Admin Console & 3-Axis Governance Plan (Pointer)

> **[STATUS]:** Admin Portal UI links and Portal-Guarded enforcement are currently developer-gated under **Path B (Offline + E2EE Cloud Rule Sync Only)** — see [FEATURE_GATES.md](../FEATURE_GATES.md). Contributors are invited to help build Pass 2!

To avoid drift across repositories, the **single canonical architecture & implementation plan** lives in `alhaq-studio/amnishield-site`:

- **Canonical Plan:** [`docs/ADMIN_CONSOLE_PLAN.md` in `amnishield-site`](https://github.com/alhaq-studio/amnishield-site/blob/main/docs/ADMIN_CONSOLE_PLAN.md)
- **Local Gate Ledger:** [FEATURE_GATES.md](../FEATURE_GATES.md)
- **Extension Contributor Issue Draft (Pass 2):** [`.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md`](../.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md)

## Quick Summary for Extension Contributors (Pass 2)
1. **3-Axis & Scope Parity:** Support `PolicyPayload v2.1` Portal Guard flags (`allow_local_strengthening`, `allow_local_security_edits`, `allow_local_emergency_reset`, `strict_portal_only`) while preserving Android Layer 2 & Desktop Layer 3 fields untouched.
2. **One-Way Portal Guard:** Ensure the extension exposes no toggle to downgrade `is_supervised = true` once enrolled, while keeping Local/Offline and self-managed E2EE Cloud Rule Sync frictionless.
3. **Foreground-Only Realtime:** Tear down Realtime subscriptions on popup/options close so Supabase stays within the 500-connection Pro budget.
