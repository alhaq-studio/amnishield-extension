# Feature Gates Ledger (`amnishield-extension`)

**[GATE MODE]:** **Path B — Offline + E2EE Cloud Rule Sync Only**
**[STATUS]:** Web Admin Portal (`app.amnishield.com`) links and Console Managed prompts are **developer-gated** (`ADMIN_PORTAL_PUBLIC_ENABLED = false`). Offline standalone mode, Windows Guardian local sync, and self-managed Zero-Knowledge E2EE Cloud Rule Sync remain active. Zero existing sync/vault code has been deleted.

---

## 1. Active Gates in This Repository

| Component | Exact File & Symbol | Purpose |
| :--- | :--- | :--- |
| **Client UI Gate Constants** | `src/lib/featureGates.ts` (`ADMIN_PORTAL_PUBLIC_ENABLED`, `CLOUD_RULE_SYNC_ENABLED`, `isAdminPortalEnabled()`) | Keeps Path B (`CLOUD_RULE_SYNC_ENABLED = true`) active while hiding Web Admin Console (`app.amnishield.com`) links and Portal-Managed copy for public users. |
| **Developer Admin Flag Hydration** | `src/lib/cloudSync.ts` (`CloudSyncStatus.isDeveloperAdmin`) | Reads `profiles.is_developer_admin` (gracefully defaulting to `false` if column absent) so developer preview accounts still see the full Portal links. |
| **Gated UI Surfaces** | `src/ui/protection.tsx`, `src/ui/OnboardingTour.tsx`, `src/entrypoints/options/App.tsx`, `src/entrypoints/popup/App.tsx` | Hides `"Open Web Sync Hub"` (`app.amnishield.com`) in Protection & `"Manage Rules Console"` on `BlockedPage`, and softens Web Console copy to paired-device E2EE sync for non-developer users. |

---

## 2. How to Enable for Developer Testing
Grant `is_developer_admin = true` on your Supabase test profile in SQL Editor (`jrgpmcomvibgklmvnxud`):
```sql
UPDATE public.profiles SET is_developer_admin = true WHERE email = 'your-developer-email@example.com';
```

---

## 3. Related Links
- **Canonical Plan (`amnishield-site`):** [docs/ADMIN_CONSOLE_PLAN.md](docs/ADMIN_CONSOLE_PLAN.md)
- **Extension Contributor Issue Draft:** [`.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md`](.github/ISSUE_DRAFTS/help-wanted-portal-guard-extension.md)
