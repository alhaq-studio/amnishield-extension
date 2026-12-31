import { get, set } from "./storage";
import { pullCloudPolicy, pushCloudDomains } from "./cloudSync";

export interface GuardianStatus {
  status: "online" | "cloud_synced";
  service_mode?: string;
  extension_enforced?: boolean;
  is_premium?: boolean;
  web_filter_enabled?: boolean;
  focus_mode_active?: boolean;
  adult_pack_active?: boolean;
  social_pack_active?: boolean;
  custom_domains?: string[];
  banned_apps_count?: number;
  banned_domains_count?: number;
  banned_domains?: string[];
  sync_source?: "local_daemon" | "cloud_account";
}

const GUARDIAN_ORIGIN = "http://127.0.0.1:48192";
const GUARDIAN_API_URL = `${GUARDIAN_ORIGIN}/status`;
const GUARDIAN_UPDATE_DOMAINS_URL = `${GUARDIAN_ORIGIN}/update-domains`;
const GUARDIAN_ENFORCEMENT_URL = `${GUARDIAN_ORIGIN}/enforcement`;
const SYNC_TIMEOUT_MS = 2000;
const ENFORCEMENT_TIMEOUT_MS = 3000;

function isTrustedGuardianEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === GUARDIAN_ORIGIN;
  } catch {
    return false;
  }
}

function isTrustedExtensionContext(): boolean {
  const origin = typeof globalThis.location?.origin === "string" ? globalThis.location.origin : "";
  if (!origin) return true; // Non-DOM test or worker runtime
  const lower = origin.toLowerCase();
  return lower.startsWith("chrome-extension://") || lower.startsWith("moz-extension://");
}

function guardianFetch(url: string, init: RequestInit): Promise<Response> {
  if (!isTrustedGuardianEndpoint(url)) {
    throw new Error("Blocked non-loopback Guardian API request.");
  }
  if (!isTrustedExtensionContext()) {
    throw new Error("Blocked Guardian API request from untrusted origin.");
  }
  return fetch(url, {
    ...init,
    mode: "cors",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
}

export async function clearGuardianCache(): Promise<void> {
  await Promise.all([
    set("guardianDomains", []),
    set("guardianCustomDomains", []),
    set("socialPackActive", false),
  ]);
}

/**
 * Silently polls the local AmniShield Windows Guardian HTTP API.
 * Returns GuardianStatus if online, or null if Guardian is offline / not installed.
 */
export async function pollGuardianStatus(): Promise<GuardianStatus | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);

  try {
    const res = await guardianFetch(GUARDIAN_API_URL, {
      method: "GET",
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = (await res.json()) as GuardianStatus;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;

    if (data.status === "online") {
      data.sync_source = "local_daemon";
      const updates: Promise<void>[] = [
        set("socialPackActive", Boolean(data.social_pack_active)),
        set("guardianCustomDomains", Array.isArray(data.custom_domains) ? data.custom_domains : []),
        set("guardianDomains", Array.isArray(data.banned_domains) ? data.banned_domains : []),
      ];

      if (typeof data.extension_enforced === "boolean") {
        updates.push(set("guardianExtensionEnforced", data.extension_enforced));
      }
      if (typeof data.is_premium === "boolean") {
        updates.push(set("guardianIsPremium", data.is_premium));
      }
      if (typeof data.adult_pack_active === "boolean") {
        updates.push(set("adultPackActive", data.adult_pack_active));
      }

      await Promise.all(updates);
    }

    return data;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Dual-Sync router: Checks local Windows Guardian daemon first.
 * If daemon is offline, automatically falls back to AmniShield Cloud Sync.
 */
export async function pollDualSync(): Promise<GuardianStatus | null> {
  const settings = await get("settings");
  const [session, isPaired] = await Promise.all([
    get("cloudAuthSession"),
    get("isPairedWithConsole"),
  ]);

  const isStandalone = (settings.accountMode ?? "standalone") === "standalone";

  // 1. Primary: Local Windows Guardian daemon (only if local sync enabled)
  if (settings.syncRulesEnabled !== false) {
    const localStatus = await pollGuardianStatus();
    if (localStatus) {
      return localStatus;
    }
  } else if (isStandalone) {
    await clearGuardianCache();
  }

  // In standalone mode, perform zero remote network calls
  if (isStandalone) {
    return null;
  }

  // 2. Secondary: Cloud Sync Fallback
  const cloudPolicy = await pullCloudPolicy();
  if (cloudPolicy) {
    const categories = Array.isArray(cloudPolicy.blocked_categories)
      ? cloudPolicy.blocked_categories.map((c) => String(c).trim().toLowerCase())
      : [];
    const hasAdultPack =
      categories.some((c) => c === "adult" || c === "porn" || c === "nsfw") ||
      cloudPolicy.allow_unblur === false;
    return {
      status: "cloud_synced",
      sync_source: "cloud_account",
      custom_domains: cloudPolicy.blocked_domains || [],
      banned_domains: cloudPolicy.blocked_domains || [],
      adult_pack_active: hasAdultPack,
      web_filter_enabled: true,
    };
  }

  return null;
}

/**
 * Posts updated custom domain rules back to AmniShield (Local Guardian or Cloud).
 */
export async function postUpdateDomainsToGuardian(domains: string[]): Promise<boolean> {
  // Try local daemon first
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
  try {
    const res = await guardianFetch(GUARDIAN_UPDATE_DOMAINS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blocked_domains: domains }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) return true;
  } catch {
    clearTimeout(timer);
    // Daemon offline, try cloud sync
  }

  return await pushCloudDomains(domains);
}

/**
 * Enables or disables Windows Guardian browser extension uninstall prevention
 * via the local 127.0.0.1:48192 Guardian HTTP API.
 */
export async function postExtensionEnforcement(
  enabled: boolean,
): Promise<{ success: boolean; extension_enforced?: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ENFORCEMENT_TIMEOUT_MS);

  try {
    const res = await guardianFetch(GUARDIAN_ENFORCEMENT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const text = await res.text();
    let data: { success?: boolean; extension_enforced?: boolean; error?: string } = {};
    try {
      data = JSON.parse(text);
    } catch {
      // Non-JSON response
    }

    if (!res.ok || !data.success) {
      return {
        success: false,
        error:
          data.error ||
          `Guardian returned HTTP ${res.status}. Ensure AmnShield Windows Guardian is updated and running.`,
      };
    }

    const enforced = Boolean(data.extension_enforced ?? enabled);
    await set("guardianExtensionEnforced", enforced);
    return { success: true, extension_enforced: enforced };
  } catch (err) {
    clearTimeout(timer);
    return {
      success: false,
      error:
        err instanceof Error && err.name === "AbortError"
          ? "Timed out contacting AmnShield Windows Guardian on 127.0.0.1:48192."
          : "Could not reach AmnShield Windows Guardian on 127.0.0.1:48192.",
    };
  }
}
