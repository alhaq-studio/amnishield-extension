/**
 * Runtime feature gates (Path B: Offline + E2EE Cloud Rule Sync Only).
 *
 * Keeps Local / Offline standalone mode and self-managed E2EE Cloud Rule Sync active
 * while hiding Web Admin Console (`app.amnishield.com`) links and Portal-Managed prompts
 * unless signed in with a developer-preview account (`profiles.is_developer_admin = true`).
 *
 * See `FEATURE_GATES.md` and `docs/ADMIN_CONSOLE_PLAN.md`.
 */
export const ADMIN_PORTAL_PUBLIC_ENABLED = false;
export const CLOUD_RULE_SYNC_ENABLED = true;

export function isAdminPortalEnabled(isDeveloperAdmin?: boolean): boolean {
  return ADMIN_PORTAL_PUBLIC_ENABLED || Boolean(isDeveloperAdmin);
}
