import { get, set, type CloudAuthSession } from "./storage";
import { verifyPassword } from "./password";
import {
  defaultFocusModePolicy,
  defaultReelBlocker,
  type LegacyScheduleObject,
  type PinScopeType,
  type PolicyPayloadV2,
  type PolicyScheduleRule,
  type PolicyScopeType,
  type PreSyncRuleSnapshot,
  type Settings,
  type UserProfileConfig,
  MAX_PAIRED_DEVICES,
  MAX_PAIRED_DEVICES_PRO,
  ERR_DEVICE_LIMIT_REACHED,
} from "./types";
import { normalizeScheduleDays } from "../core/blocker";
import { activateLicenseKey } from "./license";
import {
  DEFAULT_KDF_ITERATIONS,
  decodeBase64,
  decryptRecord,
  deriveKek,
  encodeBase64,
  encryptRecord,
  generateDek,
  generateSalt,
  isEncryptedEnvelope,
  unwrapDek,
  wrapDek,
} from "./syncCrypto";
import QRCode from "qrcode";

export { MAX_PAIRED_DEVICES, MAX_PAIRED_DEVICES_PRO, ERR_DEVICE_LIMIT_REACHED };

export function getMaxDevicesForPlan(isPremium?: boolean): number {
  return isPremium ? MAX_PAIRED_DEVICES_PRO : MAX_PAIRED_DEVICES;
}

function getExtensionAppVersion(): string {
  try {
    const manifest = (globalThis as any)?.chrome?.runtime?.getManifest?.() ?? (globalThis as any)?.browser?.runtime?.getManifest?.();
    if (manifest?.version) return String(manifest.version);
  } catch {}
  return "2026.8.22";
}

function buildAppliedSummary(payload: PolicyPayloadV2, hasPin: boolean): Record<string, unknown> {
  return {
    domains: Array.isArray(payload.blocked_domains) ? payload.blocked_domains.length : 0,
    keywords: Array.isArray(payload.blocked_keywords) ? payload.blocked_keywords.length : 0,
    categories: Array.isArray(payload.blocked_categories) ? payload.blocked_categories.length : 0,
    schedules: Array.isArray(payload.schedules) ? payload.schedules.length : 0,
    strict_mode: (payload.focus_mode?.strictness ?? 0) > 0 || payload.focus_mode?.allow_early_stop === false,
    pin_active: hasPin,
  };
}

export const SUPABASE_URL = "https://jrgpmcomvibgklmvnxud.supabase.co";
export const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpyZ3BtY29tdmliZ2tsbXZueHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM4NzE0MjQsImV4cCI6MjA5OTQ0NzQyNH0.JvPyt8ye2OCBsLXMBUoIOXUz1E5UHDHOY55oDH6Ce10";

export type ApplyMode = "MERGE" | "FORCE_REPLACE";

export type CloudPolicyPayload = PolicyPayloadV2;

export interface SyncSummary {
  success: boolean;
  mode: ApplyMode;
  source: "device" | "account" | "cache" | "none";
  domainsCount: number;
  keywordsCount: number;
  categoriesCount: number;
  schedulesCount: number;
  appsCount: number;
  launchLimitsCount: number;
  strictMode: boolean;
  reelBlockerEnabled: boolean;
  timestamp: number;
  message: string;
}

export interface CloudSyncStatus {
  mode: "standalone" | "personal_cloud" | "console_managed";
  isLoggedIn: boolean;
  isPairedWithConsole: boolean;
  isConsoleManaged: boolean;
  policyScope: PolicyScopeType;
  profileId?: string;
  profileName?: string;
  pinScope: PinScopeType;
  appliedPolicyVersion?: number;
  maxDevices: number;
  isDeveloperAdmin?: boolean;
  vaultUnlocked: boolean;
  userEmail?: string;
  userId?: string;
  ownerId?: string;
  deviceId?: string;
  deviceName?: string;
  lastSyncedAt?: number;
  syncError?: string;
  hasPreSyncSnapshot: boolean;
  preSyncSnapshotTimestamp?: number;
}

export interface PairingResult {
  success: boolean;
  deviceId?: string;
  ownerId?: string;
  deviceName?: string;
  isManaged: boolean;
  policyPayload?: PolicyPayloadV2 | null;
  errorCode?: string;
  requiresResolution?: boolean;
  activeCount?: number;
  message: string;
}

export interface ExtensionPairingSession {
  pin: string;
  qrSvg: string;
  qrDataUrl: string;
  qrUrl: string;
  deviceId: string;
  expiresAt: number;
}

function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function cleanDomainEntry(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, "")
    .trim();
}

function parseClockMinutes(clock: string | undefined, fallback: number): number {
  if (!clock || typeof clock !== "string") return fallback;
  const parts = clock.trim().split(":");
  const h = Number(parts[0]);
  const m = Number(parts[1] ?? 0);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return Math.max(0, Math.min(1439, h * 60 + m));
}

/**
 * Converts JS 0-based weekday array (0=Sun..6=Sat) or mixed input into canonical PolicyPayload v2 1-based days (1=Sun..7=Sat).
 */
export function toCanonicalOneBasedDays(
  rawDays?: Array<number | string>,
  indexing: "one-based" | "zero-based" = "one-based",
): number[] {
  if (!Array.isArray(rawDays) || rawDays.length === 0) {
    return [1, 2, 3, 4, 5, 6, 7];
  }
  const jsDays = normalizeScheduleDays(rawDays, indexing);
  return Array.from(new Set(jsDays.map((d) => d + 1))).sort((a, b) => a - b);
}

/**
 * Parses `schedules` from PolicyPayload v2 (array of rules) or legacy v1 object (`{ enabled, start, end, days }`).
 */
export function parsePolicySchedules(rawSchedules: PolicyPayloadV2["schedules"]): {
  rules: PolicyScheduleRule[];
  isV1Disabled: boolean;
} {
  if (!rawSchedules) {
    return { rules: [], isV1Disabled: false };
  }

  // PolicyPayload v2 array format
  if (Array.isArray(rawSchedules)) {
    const rules: PolicyScheduleRule[] = rawSchedules
      .filter((item): item is PolicyScheduleRule => Boolean(item && typeof item === "object"))
      .map((item, idx) => {
        const blockerTypeRaw = String(item.blockerType || "WEBSITE").toUpperCase();
        const validBlockerTypes = ["APP", "WEBSITE", "KEYWORD", "REELS", "FOCUS_MODE"] as const;
        const blockerType = (validBlockerTypes as readonly string[]).includes(blockerTypeRaw)
          ? (blockerTypeRaw as PolicyScheduleRule["blockerType"])
          : "WEBSITE";

        const typeRaw = String(item.type || "BLOCK").toUpperCase();
        const type: "BLOCK" | "CHEAT" = typeRaw === "CHEAT" ? "CHEAT" : "BLOCK";

        const recurrenceRaw = String(item.recurrence || "WEEKLY").toUpperCase();
        const recurrence: "DAILY" | "WEEKLY" = recurrenceRaw === "DAILY" ? "DAILY" : "WEEKLY";

        const targets = Array.isArray(item.targets) ? item.targets.map(String) : [];
        const targetWebsites = Array.isArray(item.targetWebsites) ? item.targetWebsites.map(String) : [];
        const targetKeywords = Array.isArray(item.targetKeywords) ? item.targetKeywords.map(String) : [];

        return {
          id: String(item.id || `cloud-schedule-${idx + 1}`),
          groupId: item.groupId ? String(item.groupId) : "cloud-policy",
          title: String(item.title || `Cloud Schedule ${idx + 1}`),
          packageName: item.packageName ? String(item.packageName) : "all",
          blockerType,
          targets,
          targetWebsites,
          targetKeywords,
          type,
          recurrence,
          startMinute: typeof item.startMinute === "number" ? item.startMinute : 540,
          endMinute: typeof item.endMinute === "number" ? item.endMinute : 1020,
          selectedDays: toCanonicalOneBasedDays(item.selectedDays),
          isEnabled: item.isEnabled !== false,
        };
      });
    return { rules, isV1Disabled: false };
  }

  // Legacy PolicyPayload v1 object format: { enabled, start, end, days }
  if (typeof rawSchedules === "object") {
    const legacy = rawSchedules as LegacyScheduleObject;
    if (legacy.enabled === false) {
      return { rules: [], isV1Disabled: true };
    }
    if (legacy.enabled === true) {
      const startMinute = parseClockMinutes(legacy.start, 9 * 60);
      const endMinute = parseClockMinutes(legacy.end, 17 * 60);
      const selectedDays = Array.isArray(legacy.days) && legacy.days.length > 0
        ? toCanonicalOneBasedDays(legacy.days)
        : [2, 3, 4, 5, 6];

      return {
        rules: [
          {
            id: "cloud_sync_schedule",
            groupId: "cloud_sync_schedule",
            title: "Cloud Sync Schedule",
            packageName: "all",
            blockerType: "WEBSITE",
            targets: ["all"],
            targetWebsites: ["all"],
            targetKeywords: [],
            type: "BLOCK",
            recurrence: "WEEKLY",
            startMinute,
            endMinute,
            selectedDays,
            isEnabled: true,
          },
        ],
        isV1Disabled: false,
      };
    }
  }

  return { rules: [], isV1Disabled: false };
}

/**
 * Saves a local recovery snapshot of current rules and settings before a Force Apply overwrite.
 */
export async function savePreSyncRuleSnapshot(): Promise<PreSyncRuleSnapshot> {
  const [settings, blockedDomains, guardianCustomDomains, adultPackActive, socialPackActive] = await Promise.all([
    get("settings"),
    get("blockedDomains"),
    get("guardianCustomDomains"),
    get("adultPackActive"),
    get("socialPackActive"),
  ]);

  const snapshot: PreSyncRuleSnapshot = {
    timestamp: Date.now(),
    settings: JSON.parse(JSON.stringify(settings)),
    blockedDomains: [...(blockedDomains ?? [])],
    guardianCustomDomains: [...(guardianCustomDomains ?? [])],
    adultPackActive: Boolean(adultPackActive),
    socialPackActive: Boolean(socialPackActive),
  };

  await set("preSyncSnapshot", snapshot);
  return snapshot;
}

export async function getPreSyncRuleSnapshot(): Promise<PreSyncRuleSnapshot | null> {
  return await get("preSyncSnapshot");
}

/**
 * Restores local settings and rules from the pre-sync backup snapshot.
 */
export async function restorePreSyncRuleSnapshot(): Promise<boolean> {
  const snapshot = await get("preSyncSnapshot");
  if (!snapshot || !snapshot.settings) return false;

  await Promise.all([
    set("settings", snapshot.settings),
    set("blockedDomains", snapshot.blockedDomains ?? []),
    set("guardianCustomDomains", snapshot.guardianCustomDomains ?? []),
    set("adultPackActive", Boolean(snapshot.adultPackActive)),
    set("socialPackActive", Boolean(snapshot.socialPackActive)),
  ]);
  return true;
}

/**
 * Applies a PolicyPayload v2 object to local extension storage using either MERGE or FORCE_REPLACE mode.
 */
export async function applyPolicyPayload(
  payload: PolicyPayloadV2,
  mode: ApplyMode = "MERGE",
  source: SyncSummary["source"] = "device",
): Promise<SyncSummary> {
  await savePreSyncRuleSnapshot();

  const [currentSettings, currentBlockedDomains, currentGuardianCustom, currentSocialPack] = await Promise.all([
    get("settings"),
    get("blockedDomains"),
    get("guardianCustomDomains"),
    get("socialPackActive"),
  ]);

  const nextSettings: Settings = JSON.parse(JSON.stringify(currentSettings));

  const extPkg = payload.extension_web_package && typeof payload.extension_web_package === "object"
    ? payload.extension_web_package
    : undefined;
  const extPkgDomains = Array.isArray(extPkg?.always_on_domains) ? extPkg!.always_on_domains : [];
  const extPkgKeywords = Array.isArray(extPkg?.always_on_keywords) ? extPkg!.always_on_keywords : [];

  // 1. Blocked Domains (strictly separate from blocked_keywords)
  const remoteDomains = [
    ...(Array.isArray(payload.blocked_domains) ? payload.blocked_domains : []),
    ...extPkgDomains,
  ].map(cleanDomainEntry).filter(Boolean);

  const safeCurrentDomains = Array.isArray(currentBlockedDomains) ? currentBlockedDomains : [];
  const safeCurrentGuardianCustom = Array.isArray(currentGuardianCustom) ? currentGuardianCustom : [];
  let finalDomains: string[];
  let finalGuardianCustom: string[];
  if (mode === "FORCE_REPLACE") {
    finalDomains = Array.from(new Set(remoteDomains));
    finalGuardianCustom = Array.from(new Set(remoteDomains));
  } else {
    finalDomains = Array.from(new Set([...safeCurrentDomains, ...remoteDomains]));
    finalGuardianCustom = Array.from(new Set([...safeCurrentGuardianCustom, ...remoteDomains]));
  }

  // 2. Blocked Keywords (strictly separate from blocked_domains)
  const remoteKeywords = [
    ...(Array.isArray(payload.blocked_keywords) ? payload.blocked_keywords : []),
    ...extPkgKeywords,
  ]
    .map((k) => String(k).trim().toLowerCase())
    .filter(Boolean);

  if (mode === "FORCE_REPLACE") {
    nextSettings.blockedKeywords = Array.from(new Set(remoteKeywords));
  } else {
    nextSettings.blockedKeywords = Array.from(
      new Set([...(nextSettings.blockedKeywords ?? []), ...remoteKeywords]),
    );
  }

  // 3. Blocked Categories
  const remoteCategories = Array.isArray(payload.blocked_categories)
    ? payload.blocked_categories.map((c) => String(c).trim().toLowerCase()).filter(Boolean)
    : [];

  if (mode === "FORCE_REPLACE") {
    if (Array.isArray(payload.blocked_categories)) {
      nextSettings.blockedCategories = Array.from(new Set(remoteCategories));
    }
  } else if (remoteCategories.length > 0) {
    nextSettings.blockedCategories = Array.from(
      new Set([...(nextSettings.blockedCategories ?? []), ...remoteCategories]),
    );
  }

  const activeCats = new Set(nextSettings.blockedCategories ?? []);
  const hasAdultCat = activeCats.has("adult") || activeCats.has("porn") || activeCats.has("nsfw");
  const hasHarmfulCat = activeCats.has("harmful") || activeCats.has("gambling");
  const hasSocialCat = activeCats.has("social");

  if (mode === "FORCE_REPLACE") {
    if (Array.isArray(payload.blocked_categories)) {
      nextSettings.adultContentEnabled = hasAdultCat || payload.allow_unblur === false;
      nextSettings.harmfulContentEnabled = hasHarmfulCat;
    } else if (typeof payload.allow_unblur === "boolean") {
      nextSettings.adultContentEnabled = !payload.allow_unblur;
    }
  } else {
    if (hasAdultCat || payload.allow_unblur === false) {
      nextSettings.adultContentEnabled = true;
    }
    if (hasHarmfulCat) {
      nextSettings.harmfulContentEnabled = true;
    }
  }

  const nextSocialPack = mode === "FORCE_REPLACE" ? hasSocialCat : Boolean(currentSocialPack || hasSocialCat);

  // 4. Focus Session Lock (explicit focus_mode takes precedence; legacy strict_mode is fallback ONLY when focus_mode omits it)
  const baseFocusPolicy = nextSettings.focusModePolicy ?? defaultFocusModePolicy();
  const hasExplicitFocus = Boolean(payload.focus_mode && typeof payload.focus_mode === "object");
  const legacyStrict = typeof payload.strict_mode === "boolean" ? payload.strict_mode : false;

  if (hasExplicitFocus) {
    nextSettings.focusModePolicy = {
      strictness:
        typeof payload.focus_mode!.strictness === "number"
          ? payload.focus_mode!.strictness
          : typeof payload.strict_mode === "boolean"
          ? (payload.strict_mode ? 1 : 0)
          : baseFocusPolicy.strictness,
      allow_early_stop:
        typeof payload.focus_mode!.allow_early_stop === "boolean"
          ? payload.focus_mode!.allow_early_stop
          : typeof payload.strict_mode === "boolean"
          ? !payload.strict_mode
          : baseFocusPolicy.allow_early_stop,
      always_whitelisted_apps: Array.isArray(payload.focus_mode!.always_whitelisted_apps)
        ? payload.focus_mode!.always_whitelisted_apps.map(String)
        : mode === "FORCE_REPLACE"
        ? []
        : baseFocusPolicy.always_whitelisted_apps,
    };
  } else if (typeof payload.strict_mode === "boolean") {
    nextSettings.focusModePolicy = {
      ...baseFocusPolicy,
      strictness: legacyStrict ? 1 : 0,
      allow_early_stop: !legacyStrict,
    };
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.focusModePolicy = defaultFocusModePolicy();
  }

  nextSettings.strictMode = (nextSettings.focusModePolicy?.strictness ?? 0) > 0;
  nextSettings.allowUnblur = nextSettings.focusModePolicy?.allow_early_stop !== false;

  // 5. Reel / Short-Form Video Blocker (`reel_blocker`)
  const baseReel = nextSettings.reelBlocker ?? defaultReelBlocker();
  if (payload.reel_blocker && typeof payload.reel_blocker === "object") {
    nextSettings.reelBlocker = {
      enabled:
        typeof payload.reel_blocker.enabled === "boolean" ? payload.reel_blocker.enabled : baseReel.enabled,
      mode: typeof payload.reel_blocker.mode === "number" ? payload.reel_blocker.mode : baseReel.mode,
      daily_limit_minutes:
        typeof payload.reel_blocker.daily_limit_minutes === "number"
          ? payload.reel_blocker.daily_limit_minutes
          : baseReel.daily_limit_minutes,
      youtube:
        typeof payload.reel_blocker.youtube === "boolean" ? payload.reel_blocker.youtube : baseReel.youtube,
      instagram:
        typeof payload.reel_blocker.instagram === "boolean"
          ? payload.reel_blocker.instagram
          : baseReel.instagram,
      tiktok: typeof payload.reel_blocker.tiktok === "boolean" ? payload.reel_blocker.tiktok : baseReel.tiktok,
      browser:
        typeof payload.reel_blocker.browser === "boolean" ? payload.reel_blocker.browser : baseReel.browser,
    };
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.reelBlocker = defaultReelBlocker();
  }

  // 6. Schedules (PolicyPayload v2 array + extension_web_package.schedules + legacy v1 object support)
  const hasTopSchedules = "schedules" in payload && payload.schedules !== undefined;
  const hasExtSchedules = Array.isArray(extPkg?.schedules) && extPkg!.schedules!.length > 0;
  if (hasTopSchedules || hasExtSchedules) {
    const parsedTop = hasTopSchedules ? parsePolicySchedules(payload.schedules) : { rules: [], isV1Disabled: false };
    const parsedExt = hasExtSchedules ? parsePolicySchedules(extPkg!.schedules) : { rules: [], isV1Disabled: false };
    const isV1Disabled = parsedTop.isV1Disabled;
    const remoteById = new Map<string, PolicyScheduleRule>();
    for (const r of [...parsedTop.rules, ...parsedExt.rules]) {
      if (String(r.blockerType || "").toUpperCase() === "APP") continue;
      remoteById.set(r.id, r);
    }
    const remoteSchedules = Array.from(remoteById.values());
    if (mode === "FORCE_REPLACE") {
      nextSettings.policySchedules = remoteSchedules;
    } else {
      const existing = [...(nextSettings.policySchedules ?? [])];
      const byId = new Map<string, PolicyScheduleRule>();
      for (const r of existing) {
        if (isV1Disabled && r.id === "cloud_sync_schedule") continue;
        byId.set(r.id, r);
      }
      for (const r of remoteSchedules) {
        byId.set(r.id, r);
      }
      nextSettings.policySchedules = Array.from(byId.values());
    }
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.policySchedules = [];
  }

  // 7. Cross-platform Android fields preserved for round-trip fidelity
  if (Array.isArray(payload.blocked_apps)) {
    nextSettings.blockedApps =
      mode === "FORCE_REPLACE"
        ? payload.blocked_apps.map(String)
        : Array.from(new Set([...(nextSettings.blockedApps ?? []), ...payload.blocked_apps.map(String)]));
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.blockedApps = [];
  }

  if (payload.named_block_lists && typeof payload.named_block_lists === "object") {
    nextSettings.namedBlockLists =
      mode === "FORCE_REPLACE"
        ? { ...payload.named_block_lists }
        : { ...(nextSettings.namedBlockLists ?? {}), ...payload.named_block_lists };
  }

  if (Array.isArray(payload.launch_limits)) {
    nextSettings.launchLimits =
      mode === "FORCE_REPLACE"
        ? payload.launch_limits
        : [
            ...(nextSettings.launchLimits ?? []).filter(
              (l) => !payload.launch_limits!.some((r) => r.packageName === l.packageName),
            ),
            ...payload.launch_limits,
          ];
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.launchLimits = [];
  }

  // 7b. Cross-platform PolicyPayload v2.1 Android fields preserved on round-trip
  if (Array.isArray(payload.unified_rules)) {
    nextSettings.unifiedRules = payload.unified_rules;
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.unifiedRules = [];
  }

  if (extPkg) {
    nextSettings.extensionWebPackage = extPkg;
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.extensionWebPackage = undefined;
  }

  if (payload.always_on_shields && typeof payload.always_on_shields === "object") {
    nextSettings.alwaysOnShields = payload.always_on_shields;
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.alwaysOnShields = undefined;
  }

  if (Array.isArray(payload.screen_time_limits)) {
    nextSettings.screenTimeLimits = payload.screen_time_limits;
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.screenTimeLimits = [];
  }

  if (Array.isArray(payload.blocked_desktop_apps)) {
    nextSettings.blockedDesktopApps = payload.blocked_desktop_apps.map(String);
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.blockedDesktopApps = [];
  }

  if (typeof payload.global_daily_limit_minutes === "number") {
    nextSettings.globalDailyLimitMinutes = payload.global_daily_limit_minutes;
  } else if (mode === "FORCE_REPLACE") {
    nextSettings.globalDailyLimitMinutes = undefined;
  }

  // 8. Master PIN / Security Lock Configuration
  const remotePinEnabled = payload.masterPinEnabled ?? payload.master_pin_enabled;
  const remotePinHash = payload.masterPinHash ?? payload.master_pin_hash;
  if (remotePinEnabled !== undefined) {
    if (
      remotePinEnabled &&
      typeof remotePinHash === "string" &&
      (remotePinHash.startsWith("v2$") || remotePinHash.startsWith("v3$"))
    ) {
      nextSettings.password = remotePinHash;
    } else if (remotePinEnabled === false && mode === "FORCE_REPLACE") {
      nextSettings.password = "";
    }
  }

  const nowTs = Date.now();
  // Write remote-apply suppression timestamp FIRST so background.ts storage watcher does not echo domains back to cloud
  await set("lastRemoteApplyTimestamp", nowTs);
  await Promise.all([
    set("settings", nextSettings),
    set("blockedDomains", finalDomains),
    set("guardianCustomDomains", finalGuardianCustom),
    set("adultPackActive", Boolean(nextSettings.adultContentEnabled)),
    set("socialPackActive", nextSocialPack),
    set("cachedPolicyPayload", payload),
    set("lastPolicySyncTimestamp", nowTs),
    set("lastSyncError", ""),
    set("pendingRemotePolicyConflict", null),
  ]);

  const domainsCount = finalDomains.length;
  const keywordsCount = (nextSettings.blockedKeywords ?? []).length;
  const categoriesCount = (nextSettings.blockedCategories ?? []).length;
  const schedulesCount = (nextSettings.policySchedules ?? []).length;
  const appsCount = (nextSettings.blockedApps ?? []).length;
  const launchLimitsCount = (nextSettings.launchLimits ?? []).length;

  return {
    success: true,
    mode,
    source,
    domainsCount,
    keywordsCount,
    categoriesCount,
    schedulesCount,
    appsCount,
    launchLimitsCount,
    strictMode: Boolean(nextSettings.strictMode),
    reelBlockerEnabled: Boolean(nextSettings.reelBlocker?.enabled),
    timestamp: nowTs,
    message:
      mode === "FORCE_REPLACE"
        ? `Force-applied remote policy (${domainsCount} domains, ${keywordsCount} keywords, ${schedulesCount} schedules). Pre-sync backup saved.`
        : `Merged remote policy (${domainsCount} domains, ${keywordsCount} keywords, ${schedulesCount} schedules).`,
  };
}

/**
 * Exports current local Extension rules, categories, keywords, reels settings, and schedules into a canonical PolicyPayload v2 object.
 */
export async function exportLocalPolicyPayload(): Promise<PolicyPayloadV2> {
  const [settings, blockedDomains, guardianCustomDomains, socialPackActive] = await Promise.all([
    get("settings"),
    get("blockedDomains"),
    get("guardianCustomDomains"),
    get("socialPackActive"),
  ]);

  const domainSet = new Set<string>(
    [...(blockedDomains ?? []), ...(guardianCustomDomains ?? [])].map(cleanDomainEntry).filter(Boolean),
  );
  const keywordSet = new Set<string>(
    (settings.blockedKeywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean),
  );

  for (const g of settings.groups ?? []) {
    if (!g.enabled || g.mode === "time") continue;
    for (const rawMatcher of g.matchers ?? []) {
      const trimmed = String(rawMatcher || "").trim().toLowerCase();
      if (!trimmed) continue;
      const strippedProto = trimmed.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
      const looksLikeDomain =
        strippedProto.includes(".") &&
        !strippedProto.includes("/") &&
        !strippedProto.includes(" ") &&
        !strippedProto.includes("*") &&
        !strippedProto.includes("?") &&
        !strippedProto.startsWith("r:") &&
        !strippedProto.startsWith("regex:");
      if (looksLikeDomain) {
        const cleaned = cleanDomainEntry(strippedProto);
        if (cleaned) domainSet.add(cleaned);
      } else {
        keywordSet.add(trimmed);
      }
    }
  }

  const allDomains = Array.from(domainSet);
  const allKeywords = Array.from(keywordSet);

  const cats = new Set<string>((settings.blockedCategories ?? []).map((c) => c.toLowerCase()));
  if (settings.adultContentEnabled) cats.add("adult");
  if (settings.harmfulContentEnabled) cats.add("harmful");
  if (socialPackActive) cats.add("social");

  const reelBlocker = settings.reelBlocker ?? defaultReelBlocker();
  const focusMode = settings.focusModePolicy ?? {
    strictness: settings.strictMode ? 1 : 0,
    allow_early_stop: !settings.strictMode,
    always_whitelisted_apps: [],
  };

  // Combine policySchedules with any time-based local BlockGroups not yet in policySchedules
  const scheduleMap = new Map<string, PolicyScheduleRule>();
  for (const s of settings.policySchedules ?? []) {
    scheduleMap.set(s.id, s);
  }
  for (const g of settings.groups ?? []) {
    if (g.mode === "time" && !scheduleMap.has(g.id)) {
      const activeJsDays: number[] = [];
      let startMinute = 9 * 60;
      let endMinute = 17 * 60;
      g.schedule.days.forEach((d, idx) => {
        if (d.active) {
          activeJsDays.push(idx + 1); // 1=Sun..7=Sat
          if (d.ranges.length > 0) {
            startMinute = d.ranges[0].start;
            endMinute = d.ranges[0].end;
          }
        }
      });
      scheduleMap.set(g.id, {
        id: g.id,
        groupId: g.id,
        title: g.name,
        packageName: "all",
        blockerType: "WEBSITE",
        targets: g.matchers,
        targetWebsites: g.matchers,
        targetKeywords: [],
        type: "BLOCK",
        recurrence: activeJsDays.length === 7 ? "DAILY" : "WEEKLY",
        startMinute,
        endMinute,
        selectedDays: activeJsDays.length > 0 ? activeJsDays : [1, 2, 3, 4, 5, 6, 7],
        isEnabled: g.enabled,
      });
    }
  }

  return {
    schema_version: 2,
    schema_minor: 1,
    payload_version: "2.1",
    updated_at: new Date().toISOString(),
    blocked_apps: settings.blockedApps ?? [],
    ...(Array.isArray(settings.blockedDesktopApps) ? { blocked_desktop_apps: settings.blockedDesktopApps } : {}),
    named_block_lists: settings.namedBlockLists ?? {},
    blocked_domains: allDomains,
    blocked_keywords: allKeywords,
    blocked_categories: Array.from(cats),
    reel_blocker: reelBlocker,
    focus_mode: focusMode,
    schedules: Array.from(scheduleMap.values()),
    launch_limits: settings.launchLimits ?? [],
    ...(Array.isArray(settings.unifiedRules) ? { unified_rules: settings.unifiedRules } : {}),
    ...(settings.extensionWebPackage ? { extension_web_package: settings.extensionWebPackage } : {}),
    ...(settings.alwaysOnShields ? { always_on_shields: settings.alwaysOnShields } : {}),
    ...(Array.isArray(settings.screenTimeLimits) ? { screen_time_limits: settings.screenTimeLimits } : {}),
    ...(typeof settings.globalDailyLimitMinutes === "number"
      ? { global_daily_limit_minutes: settings.globalDailyLimitMinutes }
      : {}),
    masterPinEnabled: Boolean(settings.password),
    masterPinHash: settings.password || null,
    master_pin_enabled: Boolean(settings.password),
    master_pin_hash: settings.password || null,
  };
}

/**
 * Ensures the stored Supabase Auth session is fresh, refreshing it if expired.
 */
export async function getValidAuthSession(): Promise<CloudAuthSession | null> {
  const session = await get("cloudAuthSession");
  if (!session || !session.accessToken) return null;

  if (session.expiresAt && Date.now() < session.expiresAt - 60_000) {
    return session;
  }

  if (!session.refreshToken) {
    if (session.expiresAt && Date.now() >= session.expiresAt - 60_000) {
      await set("cloudAuthSession", null);
      await set("cloudAuthToken", "");
      return null;
    }
    return session;
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    });
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) {
        await set("cloudAuthSession", null);
        await set("cloudAuthToken", "");
        return null;
      }
      return session;
    }
    const data = await res.json();
    if (!data?.access_token) return null;

    const refreshed: CloudAuthSession = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || session.refreshToken,
      userId: data.user?.id || session.userId,
      email: data.user?.email || session.email,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    };
    await set("cloudAuthSession", refreshed);
    await set("cloudAuthToken", refreshed.accessToken);
    return refreshed;
  } catch {
    return session;
  }
}

async function ensureExtensionDeviceForSession(session: CloudAuthSession): Promise<string> {
  let deviceId = await get("cloudDeviceId");
  const deviceName = (await get("cloudDeviceName")) || "AmniShield Browser Extension";

  // Normalize non-UUID legacy local IDs
  if (deviceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deviceId)) {
    deviceId = "";
  }

  try {
    // Prefer this browser's own existing device row if already registered under this user
    if (deviceId) {
      const ownUrl = `${SUPABASE_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}&or=(user_id.eq.${session.userId},owner_id.eq.${session.userId})&select=id&limit=1`;
      const ownRes = await fetch(ownUrl, {
        method: "GET",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.accessToken}`,
        },
      });
      if (ownRes.ok) {
        const rows = await ownRes.json();
        if (Array.isArray(rows) && rows.length > 0 && rows[0].id) {
          return deviceId;
        }
      }
    }
  } catch {
    // ignore and check quota before registering
  }

  if (!deviceId) {
    deviceId = generateUuidV4();
    await set("cloudDeviceId", deviceId);
  }

  // Enforce dynamic tier quota before creating a new extension row on sign-in
  const quota = await checkDeviceQuota(session.userId, deviceId, session.accessToken);
  if (!quota.allowed) {
    await set("lastSyncError", quota.message || `Device limit reached (${quota.maxDevices}/${quota.maxDevices} active devices).`);
    return deviceId;
  }

  try {
    const nowIso = new Date().toISOString();
    await fetch(`${SUPABASE_URL}/rest/v1/devices?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify([
        {
          id: deviceId,
          user_id: session.userId,
          owner_id: session.userId,
          device_name: deviceName,
          label: deviceName,
          platform: "extension",
          policy_scope: "global",
          pin_scope: "shared",
          app_version: getExtensionAppVersion(),
          is_online: true,
          sync_enabled: true,
          last_heartbeat: nowIso,
          last_seen: nowIso,
          policy_payload: {},
        },
      ]),
    });
  } catch {
    // non-fatal
  }

  return deviceId;
}

export async function fetchCloudUserProfile(session: CloudAuthSession): Promise<UserProfileConfig | null> {
  try {
    let res = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${session.userId}&select=id,email,is_premium,role,license_key,workspace_mode,guardian_master_pin_hash,is_developer_admin`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.accessToken}`,
        },
      },
    );
    if (res.status === 400) {
      res = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${session.userId}&select=id,email,is_premium,role,license_key,workspace_mode,guardian_master_pin_hash`,
        {
          method: "GET",
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session.accessToken}`,
          },
        },
      );
    }
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const row = rows[0];

    const settings = await get("settings");
    const existingProfile = settings.userProfile ?? {};
    const isPremium = Boolean(row.is_premium);
    const isDeveloperAdmin = Boolean(row.is_developer_admin);
    const mergedProfile: UserProfileConfig = {
      ...existingProfile,
      id: row.id || session.userId,
      email: row.email || session.email || existingProfile.email,
      isPremium,
      role: row.role || existingProfile.role || "personal",
      workspaceMode: row.workspace_mode === "managed" && isPremium ? "managed" : "unified",
      licenseKey: row.license_key || existingProfile.licenseKey,
    };

    if (row.license_key) {
      await activateLicenseKey(String(row.license_key));
    }
    await set("guardianIsPremium", isPremium);
    await set("cloudMaxDevices", getMaxDevicesForPlan(isPremium));
    await set("cloudIsDeveloperAdmin", isDeveloperAdmin);

    await set("settings", { ...settings, userProfile: mergedProfile });
    return mergedProfile;
  } catch {
    return null;
  }
}

async function enableCloudSyncModeAfterAuth(fallbackEmail?: string): Promise<void> {
  const settings = await get("settings");
  const existingProfile = settings.userProfile ?? {};
  const nextEmail = existingProfile.email || fallbackEmail || "";
  await set("settings", {
    ...settings,
    accountMode: "cloud_sync",
    personalCloudSyncEnabled: true,
    syncRulesEnabled: true,
    userProfile: {
      ...existingProfile,
      ...(nextEmail ? { email: nextEmail } : {}),
    },
  });
}

/**
 * Signs in to AmniShield Cloud using email & password via Supabase Auth.
 */
export async function signInCloudAccount(
  email: string,
  password: string,
): Promise<{ success: boolean; message: string; session?: CloudAuthSession }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { success: false, message: "Please enter both email and password." };
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: cleanEmail, password }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      const errMsg =
        data?.error_description || data?.msg || data?.message || data?.error || `Sign-in failed (${res.status})`;
      return { success: false, message: errMsg };
    }

    const session: CloudAuthSession = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || "",
      userId: data.user?.id || "",
      email: data.user?.email || cleanEmail,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    };

    await set("cloudAuthSession", session);
    await set("cloudAuthToken", session.accessToken);
    await fetchCloudUserProfile(session);
    await enableCloudSyncModeAfterAuth(session.email);
    await ensureExtensionDeviceForSession(session);

    return {
      success: true,
      message: `Signed in as ${session.email}.`,
      session,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Network error while connecting to AmniShield Cloud.",
    };
  }
}

/**
 * Registers a new AmniShield Cloud account with email & password.
 */
export async function signUpCloudAccount(
  email: string,
  password: string,
  displayName?: string,
): Promise<{ success: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || password.length < 6) {
    return { success: false, message: "Provide a valid email and a password of at least 6 characters." };
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        data: displayName ? { full_name: displayName.trim() } : undefined,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        data?.error_description || data?.msg || data?.message || data?.error || `Sign-up failed (${res.status})`;
      return { success: false, message: errMsg };
    }

    if (data?.access_token && data?.user?.id) {
      const session: CloudAuthSession = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || "",
        userId: data.user.id,
        email: data.user.email || cleanEmail,
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      };
      await set("cloudAuthSession", session);
      await set("cloudAuthToken", session.accessToken);
      await fetchCloudUserProfile(session);
      await enableCloudSyncModeAfterAuth(session.email);
      await ensureExtensionDeviceForSession(session);
      return { success: true, message: `Account created and signed in as ${cleanEmail}.` };
    }

    return {
      success: true,
      message: `Verification email sent to ${cleanEmail}. Check your inbox or sign in once confirmed.`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Network error during account registration.",
    };
  }
}

/**
 * Sends a 6 to 8-digit Email OTP code via Supabase Auth (supports Google/OTP accounts with no password).
 */
export async function sendCloudEmailOtp(
  email: string,
): Promise<{ success: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { success: false, message: "Enter a valid email address." };
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: cleanEmail,
        create_user: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        data?.error_description || data?.msg || data?.message || data?.error || `Failed to send code (${res.status})`;
      return { success: false, message: errMsg };
    }
    return {
      success: true,
      message: `Verification code sent to ${cleanEmail}. Enter the 6 to 8-digit code below.`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Network error while sending verification code.",
    };
  }
}

/**
 * Verifies a 6 to 8-digit Email OTP code via Supabase Auth and establishes a live cloud session.
 */
export async function verifyCloudEmailOtp(
  email: string,
  code: string,
): Promise<{ success: boolean; message: string; session?: CloudAuthSession }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.replace(/\s+/g, "").trim();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { success: false, message: "Enter a valid email address." };
  }
  if (!/^\d{6,8}$/.test(cleanCode)) {
    return { success: false, message: "Enter a valid 6 to 8-digit verification code." };
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: cleanEmail,
        token: cleanCode,
        type: "email",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      const errMsg =
        data?.error_description || data?.msg || data?.message || data?.error || `Verification failed (${res.status})`;
      return { success: false, message: errMsg };
    }

    const session: CloudAuthSession = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || "",
      userId: data.user?.id || "",
      email: data.user?.email || cleanEmail,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    };

    await set("cloudAuthSession", session);
    await set("cloudAuthToken", session.accessToken);
    await fetchCloudUserProfile(session);
    await enableCloudSyncModeAfterAuth(session.email);
    await ensureExtensionDeviceForSession(session);

    return {
      success: true,
      message: `Signed in as ${session.email}.`,
      session,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Network error while verifying code.",
    };
  }
}

export async function signOutCloudAccount(): Promise<void> {
  await Promise.all([
    set("cloudAuthSession", null),
    set("cloudAuthToken", ""),
    set("cloudIsDeveloperAdmin", false),
    set("syncVaultDekB64", ""),
    set("pendingRemotePolicyConflict", null),
  ]);
}

export async function getCachedDekBytes(): Promise<Uint8Array | null> {
  try {
    const b64 = await get("syncVaultDekB64");
    if (!b64) return null;
    const bytes = decodeBase64(b64);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

/**
 * Initializes or unlocks the user's zero-knowledge E2EE vault (`public.vault`) using
 * PBKDF2-HMAC-SHA256 (600,000 iterations) and AES-256-GCM DEK wrapping.
 */
export async function initializeOrUnlockVault(
  passphrase: string,
): Promise<{ success: boolean; message: string }> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 8) {
    return { success: false, message: "Sync passphrase must be at least 8 characters." };
  }
  const session = await getValidAuthSession();
  if (!session?.accessToken || !session.userId) {
    return { success: false, message: "Sign in to your AmniShield Cloud Account before unlocking the vault." };
  }

  try {
    const getRes = await fetch(
      `${SUPABASE_URL}/rest/v1/vault?user_id=eq.${encodeURIComponent(session.userId)}&select=user_id,kdf_salt,kdf_iterations,wrapped_dek&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.accessToken}`,
        },
      },
    );
    if (!getRes.ok) {
      return { success: false, message: `Unable to fetch E2EE vault (HTTP ${getRes.status}).` };
    }
    const rows = await getRes.json();
    let dek: Uint8Array;
    if (Array.isArray(rows) && rows.length > 0 && rows[0]?.wrapped_dek && rows[0]?.kdf_salt) {
      const salt = decodeBase64(String(rows[0].kdf_salt));
      const iterations = Number(rows[0].kdf_iterations) || DEFAULT_KDF_ITERATIONS;
      const kek = await deriveKek(cleanPass, salt, iterations);
      dek = await unwrapDek(String(rows[0].wrapped_dek), kek, session.userId);
    } else {
      const salt = generateSalt();
      dek = generateDek();
      const kek = await deriveKek(cleanPass, salt, DEFAULT_KDF_ITERATIONS);
      const wrapped = await wrapDek(dek, kek, session.userId);
      const putRes = await fetch(`${SUPABASE_URL}/rest/v1/vault?on_conflict=user_id`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.accessToken}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify([
          {
            user_id: session.userId,
            kdf_salt: encodeBase64(salt),
            kdf_iterations: DEFAULT_KDF_ITERATIONS,
            kdf_params: { alg: "PBKDF2-SHA256", iterations: DEFAULT_KDF_ITERATIONS },
            wrapped_dek: wrapped,
            updated_at: new Date().toISOString(),
          },
        ]),
      });
      if (!putRes.ok) {
        return { success: false, message: `Failed to initialize E2EE vault (HTTP ${putRes.status}).` };
      }
    }

    await set("syncVaultDekB64", encodeBase64(dek));
    return { success: true, message: "Zero-Knowledge E2EE Sync Vault unlocked." };
  } catch (err: any) {
    return { success: false, message: err?.message || "Invalid sync passphrase or vault error." };
  }
}

/**
 * Permanently deletes the signed-in user's cloud account and synchronized data via the
 * `delete-account` Edge Function, then clears all local cloud state.
 */
export async function deleteCloudAccount(): Promise<{ success: boolean; message: string }> {
  const session = await getValidAuthSession();
  if (!session?.accessToken) {
    return { success: false, message: "Sign in to delete your cloud account." };
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-account`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.error || `Account deletion failed (${res.status}).` };
    }
    await signOutCloudAccount();
    await unpairConsoleDevice();
    return { success: true, message: data?.message || "Cloud account permanently deleted." };
  } catch (err: any) {
    return { success: false, message: err?.message || "Network error during account deletion." };
  }
}

export async function lockSyncVault(): Promise<void> {
  await set("syncVaultDekB64", "");
}

/**
 * Dynamic tier quota checker (Core Free = 2, Pro Supporter = 10).
 * Requires an authenticated Supabase JWT.
 */
export async function checkDeviceQuota(
  targetUserId: string,
  currentDeviceId?: string,
  accessToken?: string,
): Promise<{ allowed: boolean; activeCount: number; maxDevices: number; message?: string }> {
  try {
    const resolvedToken = accessToken || (await getValidAuthSession())?.accessToken;
    if (!resolvedToken) {
      return {
        allowed: false,
        activeCount: 0,
        maxDevices: MAX_PAIRED_DEVICES,
        message: "Sign in to your AmniShield Cloud Account to verify device quota.",
      };
    }

    const headers = {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${resolvedToken}`,
    };

    let isPremium = false;
    try {
      const profRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}&select=is_premium&limit=1`,
        { method: "GET", headers },
      );
      if (profRes.ok) {
        const profRows = await profRes.json();
        if (Array.isArray(profRows) && profRows[0]) {
          isPremium = Boolean(profRows[0].is_premium);
        }
      }
    } catch {}
    const maxDevices = getMaxDevicesForPlan(isPremium);
    await set("cloudMaxDevices", maxDevices);

    const url = `${SUPABASE_URL}/rest/v1/devices?or=(user_id.eq.${encodeURIComponent(targetUserId)},owner_id.eq.${encodeURIComponent(targetUserId)})&select=id,device_name,platform,pairing_token`;
    const res = await fetch(url, { method: "GET", headers });

    if (!res.ok) {
      return {
        allowed: false,
        activeCount: 0,
        maxDevices,
        message: `Unable to verify device quota (HTTP ${res.status}).`,
      };
    }

    const rows = await res.json();
    if (!Array.isArray(rows)) {
      return { allowed: false, activeCount: 0, maxDevices, message: "Invalid quota response from server." };
    }

    const activeDevices = rows.filter(
      (r: any) => r && (r.pairing_token === null || (currentDeviceId && r.id === currentDeviceId)),
    );

    const isExistingDevice = Boolean(
      currentDeviceId && activeDevices.some((r: any) => r.id === currentDeviceId),
    );

    if (isExistingDevice) {
      return { allowed: true, activeCount: activeDevices.length, maxDevices };
    }

    if (activeDevices.length >= maxDevices) {
      return {
        allowed: false,
        activeCount: activeDevices.length,
        maxDevices,
        message: `Device limit reached (${activeDevices.length}/${maxDevices} active devices). Remove an existing device or upgrade to Pro for up to 10 devices.`,
      };
    }

    return { allowed: true, activeCount: activeDevices.length, maxDevices };
  } catch (err: any) {
    return {
      allowed: false,
      activeCount: 0,
      maxDevices: MAX_PAIRED_DEVICES,
      message: err?.message || "Network error while checking device quota.",
    };
  }
}

/**
 * Claims a 6-digit Console Pairing PIN via the atomic authenticated `claim_pairing_token` RPC.
 */
export async function claimConsolePairingPin(
  pin: string,
  customDeviceName?: string,
): Promise<PairingResult> {
  const cleanPin = pin.replace(/[^0-9A-Za-z]/g, "").trim();
  if (cleanPin.length < 6) {
    return { success: false, isManaged: false, message: "Invalid pairing PIN format." };
  }

  const session = await getValidAuthSession();
  if (!session?.accessToken) {
    return {
      success: false,
      isManaged: false,
      message: "Sign in to your AmniShield Cloud Account before claiming a pairing PIN.",
    };
  }

  const deviceName = (customDeviceName || (await get("cloudDeviceName")) || "AmniShield Browser Extension").trim();
  const currentLocalDeviceId = (await get("cloudDeviceId")) || generateUuidV4();

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_pairing_token`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_pin: cleanPin,
        p_device_identifier: currentLocalDeviceId,
        p_device_name: deviceName,
        p_platform: "extension",
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const errMsg = String(data?.message || data?.error || `Server error (${res.status}) while claiming PIN.`);
      const isLimit = errMsg.includes(ERR_DEVICE_LIMIT_REACHED);
      return {
        success: false,
        isManaged: false,
        errorCode: isLimit ? ERR_DEVICE_LIMIT_REACHED : undefined,
        message: errMsg,
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || row.success === false || !row.device_id) {
      const rpcErrMsg = String(row?.message || "Pairing RPC returned an empty device record.");
      const isLimit = row?.error_code === ERR_DEVICE_LIMIT_REACHED || rpcErrMsg.includes(ERR_DEVICE_LIMIT_REACHED);
      return {
        success: false,
        isManaged: false,
        errorCode: row?.error_code ? String(row.error_code) : isLimit ? ERR_DEVICE_LIMIT_REACHED : undefined,
        activeCount: typeof row?.active_count === "number" ? row.active_count : undefined,
        message: rpcErrMsg,
      };
    }

    const deviceId = String(row.device_id);
    const ownerId = row.owner_id ? String(row.owner_id) : session.userId;
    const isManaged = Boolean(row.is_managed);
    const policyPayload =
      row.policy_payload && typeof row.policy_payload === "object"
        ? (row.policy_payload as PolicyPayloadV2)
        : null;

    // Do NOT silently overwrite local extension rules or commit final pairing state until conflict resolution completes.
    return {
      success: true,
      deviceId,
      ownerId,
      deviceName,
      isManaged,
      policyPayload,
      requiresResolution: true,
      message: `Paired with Admin Console as "${deviceName}".`,
    };
  } catch (err: any) {
    return {
      success: false,
      isManaged: false,
      message: err?.message || "Connection error while pairing with Console.",
    };
  }
}

/**
 * Mode 2 — Extension Hosts Token for Phone/Console to scan.
 * Generates a server-side CSPRNG 6-digit numeric pairing token (10-minute TTL) via
 * `create_pairing_session` RPC and renders an inline local SVG/DataURL QR code.
 */
export async function generateExtensionPairingSession(): Promise<ExtensionPairingSession> {
  const [session, deviceNameRaw] = await Promise.all([
    getValidAuthSession(),
    get("cloudDeviceName"),
  ]);

  if (!session?.accessToken) {
    throw new Error("Sign in to your AmniShield Cloud Account before generating a pairing code.");
  }

  const deviceName = deviceNameRaw || "AmniShield Browser Extension";

  const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/create_pairing_session`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_device_name: deviceName,
      p_platform: "extension",
      p_policy_payload: {},
    }),
  });

  const data = await rpcRes.json().catch(() => null);
  if (!rpcRes.ok) {
    const errMsg = String(data?.message || data?.error || `Unable to create pairing session (HTTP ${rpcRes.status}).`);
    throw new Error(errMsg);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || row.success === false) {
    throw new Error(String(row?.message || "Unable to create pairing session."));
  }
  const pin = String(row?.pairing_token || "").trim();
  const deviceId = String(row?.device_id || "").trim();
  const expiresAt = row?.expires_at ? Date.parse(String(row.expires_at)) : Date.now() + 10 * 60 * 1000;

  if (!pin || !deviceId) {
    throw new Error("Pairing session RPC returned an incomplete token.");
  }

  await set("cloudDeviceId", deviceId);

  const qrUrl = `https://app.amnishield.com/pair?token=${pin}&source=extension`;
  const [qrSvg, qrDataUrl] = await Promise.all([
    QRCode.toString(qrUrl, {
      type: "svg",
      margin: 1,
      width: 220,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    }),
    QRCode.toDataURL(qrUrl, {
      margin: 1,
      width: 220,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    }),
  ]);

  return { pin, qrSvg, qrDataUrl, qrUrl, deviceId, expiresAt };
}

/**
 * Polls for the Android App or Web Console to claim the Extension-hosted pairing token.
 * Requires an authenticated session JWT.
 */
export async function pollExtensionPairingStatus(
  deviceId: string,
  signal?: AbortSignal,
): Promise<PairingResult> {
  const checkUrl = `${SUPABASE_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}&select=id,owner_id,user_id,device_name,is_managed,policy_scope,profile_id,pin_scope,pairing_token,pairing_token_expires_at`;
  const deadline = Date.now() + 10 * 60 * 1000;

  while (!signal?.aborted && Date.now() < deadline) {
    try {
      const session = await getValidAuthSession();
      if (!session?.accessToken) {
        return {
          success: false,
          isManaged: false,
          message: "Authentication session expired while waiting for pairing.",
        };
      }
      const res = await fetch(checkUrl, {
        method: "GET",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.accessToken}`,
        },
        signal,
      });

      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const dev = rows[0];
          if (dev.pairing_token === null) {
            const ownerId = dev.owner_id || dev.user_id ? String(dev.owner_id || dev.user_id) : undefined;
            if (dev.policy_scope) await set("cloudPolicyScope", dev.policy_scope as PolicyScopeType);
            if (dev.profile_id) await set("cloudProfileId", String(dev.profile_id));
            if (dev.pin_scope) await set("cloudPinScope", dev.pin_scope as PinScopeType);
            return {
              success: true,
              deviceId,
              ownerId,
              deviceName: dev.device_name ? String(dev.device_name) : undefined,
              isManaged: Boolean(dev.is_managed),
              policyPayload: null,
              requiresResolution: true,
              message: "Paired successfully with Phone/Console.",
            };
          }

          if (dev.pairing_token_expires_at) {
            const expMs = Date.parse(String(dev.pairing_token_expires_at));
            if (!Number.isNaN(expMs) && Date.now() > expMs) {
              return {
                success: false,
                isManaged: false,
                message: "Pairing session expired. Generate a new PIN.",
              };
            }
          }
        }
      }
    } catch {
      if (signal?.aborted) break;
    }

    await new Promise((resolve) => setTimeout(resolve, 2500));
  }

  return {
    success: false,
    isManaged: false,
    message: Date.now() >= deadline ? "Pairing session timed out." : "Pairing cancelled.",
  };
}

export interface PairingCommitMeta {
  deviceId?: string;
  ownerId?: string;
  deviceName?: string;
}

async function commitPairingMetadata(isManaged: boolean, meta?: PairingCommitMeta): Promise<void> {
  const ops: Promise<unknown>[] = [
    set("isPairedWithConsole", true),
    set("isConsoleManaged", isManaged),
  ];
  if (meta?.deviceId) ops.push(set("cloudDeviceId", meta.deviceId));
  if (meta?.ownerId) ops.push(set("pairedOwnerId", meta.ownerId));
  if (meta?.deviceName) ops.push(set("cloudDeviceName", meta.deviceName));
  await Promise.all(ops);
}

/**
 * Conflict Resolution Choice 1: Apply Remote Rules (From Phone / Console).
 */
export async function resolvePairingConflictApplyRemote(
  payload: PolicyPayloadV2,
  isManaged: boolean = false,
  meta?: PairingCommitMeta,
): Promise<SyncSummary> {
  const settings = await get("settings");
  settings.accountMode = isManaged ? "console_managed" : "cloud_sync";
  settings.personalCloudSyncEnabled = true;
  settings.syncRulesEnabled = true;
  await Promise.all([set("settings", settings), commitPairingMetadata(isManaged, meta)]);
  return await applyPolicyPayload(payload, "FORCE_REPLACE", "device");
}

/**
 * Conflict Resolution Choice 2: Keep Extension Rules & Sync to Cloud.
 */
export async function resolvePairingConflictKeepExtension(
  isManaged: boolean = false,
  meta?: PairingCommitMeta,
): Promise<{ success: boolean; message: string }> {
  const settings = await get("settings");
  settings.accountMode = isManaged ? "console_managed" : "cloud_sync";
  settings.personalCloudSyncEnabled = true;
  settings.syncRulesEnabled = true;
  await Promise.all([set("settings", settings), commitPairingMetadata(isManaged, meta)]);
  return await pushLocalPolicyToCloud();
}

export async function unpairConsoleDevice(): Promise<void> {
  await Promise.all([
    set("isPairedWithConsole", false),
    set("isConsoleManaged", false),
    set("cloudDeviceId", ""),
    set("pairedOwnerId", ""),
  ]);
}

interface DeviceSyncMeta {
  deviceId: string;
  policyScope: PolicyScopeType;
  profileId: string;
  profileName: string;
  pinScope: PinScopeType;
  isManaged: boolean;
  devicePinHash: string | null;
  masterPinHash: string | null;
  isPremium: boolean;
}

async function resolveDeviceAndProfileMeta(
  session: CloudAuthSession,
  knownDeviceId: string,
): Promise<DeviceSyncMeta> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${session.accessToken}`,
  };

  let deviceId = knownDeviceId;
  let policyScope: PolicyScopeType = (await get("cloudPolicyScope")) || "global";
  let profileId = (await get("cloudProfileId")) || "";
  let profileName = (await get("cloudProfileName")) || "";
  let pinScope: PinScopeType = (await get("cloudPinScope")) || "shared";
  let isManaged = Boolean(await get("isConsoleManaged"));
  let devicePinHash: string | null = null;
  let masterPinHash: string | null = null;
  let isPremium = Boolean(await get("guardianIsPremium"));

  if (deviceId) {
    try {
      const devRes = await fetch(
        `${SUPABASE_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}&select=id,owner_id,user_id,device_name,is_managed,policy_scope,profile_id,pin_scope,guardian_pin_hash&limit=1`,
        { method: "GET", headers },
      );
      if (devRes.ok) {
        const rows = await devRes.json();
        const dev = Array.isArray(rows) ? rows[0] : null;
        if (dev) {
          isManaged = Boolean(dev.is_managed);
          policyScope = (["global", "profile", "custom"].includes(dev.policy_scope) ? dev.policy_scope : "global") as PolicyScopeType;
          profileId = dev.profile_id ? String(dev.profile_id) : "";
          pinScope = (["none", "shared", "device"].includes(dev.pin_scope) ? dev.pin_scope : "shared") as PinScopeType;
          devicePinHash = typeof dev.guardian_pin_hash === "string" ? dev.guardian_pin_hash : null;
          if (dev.owner_id || dev.user_id) await set("pairedOwnerId", String(dev.owner_id || dev.user_id));
        }
      }
    } catch {}
  }

  try {
    const profRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(session.userId)}&select=is_premium,guardian_master_pin_hash&limit=1`,
      { method: "GET", headers },
    );
    if (profRes.ok) {
      const pRows = await profRes.json();
      const prof = Array.isArray(pRows) ? pRows[0] : null;
      if (prof) {
        isPremium = Boolean(prof.is_premium);
        masterPinHash = typeof prof.guardian_master_pin_hash === "string" ? prof.guardian_master_pin_hash : null;
      }
    }
  } catch {}

  if (policyScope === "profile" && profileId) {
    try {
      const dpRes = await fetch(
        `${SUPABASE_URL}/rest/v1/device_profiles?id=eq.${encodeURIComponent(profileId)}&select=name&limit=1`,
        { method: "GET", headers },
      );
      if (dpRes.ok) {
        const dpRows = await dpRes.json();
        if (Array.isArray(dpRows) && dpRows[0]?.name) {
          profileName = String(dpRows[0].name);
        }
      }
    } catch {}
  } else {
    profileName = "";
  }

  await Promise.all([
    set("isConsoleManaged", isManaged),
    set("cloudPolicyScope", policyScope),
    set("cloudProfileId", profileId),
    set("cloudProfileName", profileName),
    set("cloudPinScope", pinScope),
    set("guardianIsPremium", isPremium),
    set("cloudMaxDevices", getMaxDevicesForPlan(isPremium)),
  ]);

  return { deviceId, policyScope, profileId, profileName, pinScope, isManaged, devicePinHash, masterPinHash, isPremium };
}

function resolveRecordKeysForMeta(meta: DeviceSyncMeta): string[] {
  if (meta.policyScope === "custom" && meta.deviceId) {
    return [`device:${meta.deviceId}`];
  }
  if (meta.policyScope === "profile" && meta.profileId) {
    return [`profile:${meta.profileId}`];
  }
  return ["global", "default", "master"];
}

/**
 * Fetches the active scoped PolicyPayload v2.1 strictly from E2EE `public.sync_records`.
 * Retires cleartext `devices.policy_payload` sync reads and reports applied state back to `public.devices`.
 */
export async function fetchRemotePolicyPayload(): Promise<{
  payload: PolicyPayloadV2 | null;
  source: SyncSummary["source"];
  error?: string;
}> {
  const [settings, session, deviceId, isPaired] = await Promise.all([
    get("settings"),
    getValidAuthSession(),
    get("cloudDeviceId"),
    get("isPairedWithConsole"),
  ]);

  if ((settings.accountMode ?? "standalone") === "standalone") {
    return {
      payload: null,
      source: "none",
      error: "Device is in Standalone Mode. Cloud sync is disabled.",
    };
  }

  try {
    if (session?.accessToken) {
      const headers: Record<string, string> = {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.accessToken}`,
      };

      const meta = await resolveDeviceAndProfileMeta(session, deviceId);
      const dek = await getCachedDekBytes();

      if (!dek || !session.userId) {
        return {
          payload: null,
          source: "none",
          error: "Sync Vault Passphrase is locked. Unlock it to decrypt cloud rules.",
        };
      }

      const candidateKeys = resolveRecordKeysForMeta(meta);
      const inList = candidateKeys.map((k) => encodeURIComponent(k)).join(",");
      const syncRes = await fetch(
        `${SUPABASE_URL}/rest/v1/sync_records?user_id=eq.${encodeURIComponent(session.userId)}&namespace=eq.policy_v2&record_key=in.(${inList})&deleted=is.false&order=updated_at.desc&limit=5&select=record_key,ciphertext,version`,
        { method: "GET", headers },
      );

      if (syncRes.ok) {
        const syncRows = await syncRes.json();
        if (Array.isArray(syncRows)) {
          for (const targetKey of candidateKeys) {
            const row = syncRows.find(
              (r: any) =>
                r &&
                r.record_key === targetKey &&
                typeof r.ciphertext === "string" &&
                isEncryptedEnvelope(r.ciphertext.trim()),
            );
            if (!row) continue;
            try {
              const decrypted = await decryptRecord(row.ciphertext.trim(), dek, session.userId, targetKey);
              const parsed = JSON.parse(decrypted) as PolicyPayloadV2;
              if (parsed && typeof parsed === "object") {
                const scopedPin =
                  meta.pinScope === "device"
                    ? meta.devicePinHash
                    : meta.pinScope === "shared"
                    ? meta.masterPinHash
                    : null;
                if (scopedPin && (scopedPin.startsWith("v3$") || scopedPin.startsWith("v2$"))) {
                  parsed.masterPinEnabled = true;
                  parsed.masterPinHash = scopedPin;
                  parsed.master_pin_enabled = true;
                  parsed.master_pin_hash = scopedPin;
                }
                const appliedVer = typeof row.version === "number" ? row.version : Date.now();
                await set("cloudAppliedPolicyVersion", appliedVer);
                if (meta.deviceId) {
                  void sendDeviceHeartbeat(
                    meta.deviceId,
                    session.accessToken,
                    appliedVer,
                    buildAppliedSummary(parsed, Boolean(scopedPin || settings.password)),
                  );
                }
                return {
                  payload: parsed,
                  source: meta.policyScope === "custom" ? "device" : "account",
                };
              }
            } catch {
              // Skip unreadable record
            }
          }
        }
      }

      if (meta.deviceId) {
        void sendDeviceHeartbeat(meta.deviceId, session.accessToken);
      }
    }

    if (isPaired || session?.userId) {
      const cached = await get("cachedPolicyPayload");
      if (cached) {
        return { payload: cached, source: "cache" };
      }
      return {
        payload: null,
        source: "none",
        error: "No encrypted policy record found yet for this scope.",
      };
    }

    return {
      payload: null,
      source: "none",
      error: "Sign in to your AmniShield Cloud Account or pair with a Console PIN first.",
    };
  } catch (err: any) {
    const errMsg = err?.message || "Cloud connection failed.";
    await set("lastSyncError", errMsg);
    return { payload: null, source: "none", error: errMsg };
  }
}

async function sendDeviceHeartbeat(
  deviceId: string,
  bearer: string,
  appliedPolicyVersion?: number,
  appliedSummary?: Record<string, unknown>,
): Promise<void> {
  if (!bearer || !deviceId) return;
  try {
    const nowIso = new Date().toISOString();
    await fetch(`${SUPABASE_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}`, {
      method: "PATCH",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${bearer}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        last_heartbeat: nowIso,
        last_seen: nowIso,
        is_online: true,
        platform: "extension",
        app_version: getExtensionAppVersion(),
        ...(typeof appliedPolicyVersion === "number" ? { applied_policy_version: appliedPolicyVersion } : {}),
        ...(appliedSummary ? { applied_summary: appliedSummary } : {}),
      }),
    });
  } catch {
    // non-fatal
  }
}

/**
 * Pulls the latest PolicyPayload v2 from Supabase and applies it with the chosen ApplyMode ("MERGE" or "FORCE_REPLACE").
 * Offline FORCE_REPLACE fails closed so stale cached payloads never overwrite local rules.
 */
export async function pullAndApplyCloudPolicy(mode: ApplyMode = "MERGE"): Promise<SyncSummary> {
  const { payload, source, error } = await fetchRemotePolicyPayload();
  if (!payload || (mode === "FORCE_REPLACE" && source === "cache")) {
    return {
      success: false,
      mode,
      source,
      domainsCount: 0,
      keywordsCount: 0,
      categoriesCount: 0,
      schedulesCount: 0,
      appsCount: 0,
      launchLimitsCount: 0,
      strictMode: false,
      reelBlockerEnabled: false,
      timestamp: Date.now(),
      message:
        mode === "FORCE_REPLACE" && source === "cache"
          ? "Cannot force-apply remote rules while offline or when remote policy is unavailable."
          : error || "Unable to fetch remote policy from AmniShield Cloud.",
    };
  }

  return await applyPolicyPayload(payload, mode, source);
}

/**
 * Background polling sync helper (`guardianSync.ts`).
 * Honors `payload.apply_mode`: if a remote payload requests `FORCE_REPLACE` during automatic
 * background sync, captures a pre-sync snapshot and records `pendingRemotePolicyConflict` for
 * explicit user confirmation rather than silently overwriting local rules.
 */
export async function pullCloudPolicy(mode?: ApplyMode): Promise<PolicyPayloadV2 | null> {
  const [settings, session, isPaired] = await Promise.all([
    get("settings"),
    get("cloudAuthSession"),
    get("isPairedWithConsole"),
  ]);

  if ((settings.accountMode ?? "standalone") === "standalone") {
    return null;
  }

  if (settings.personalCloudSyncEnabled === false && settings.syncAppUsageEnabled === false && !isPaired) {
    return null;
  }

  const { payload, source } = await fetchRemotePolicyPayload();
  if (!payload) return null;

  const requestedRemoteMode = payload.apply_mode;
  if (!mode && requestedRemoteMode === "FORCE_REPLACE" && source !== "cache") {
    await savePreSyncRuleSnapshot();
    await set("pendingRemotePolicyConflict", { payload, receivedAt: Date.now() });
    return payload;
  }

  const effectiveMode: ApplyMode = mode ?? "MERGE";
  if (effectiveMode === "FORCE_REPLACE" && source === "cache") {
    return null;
  }

  await applyPolicyPayload(payload, effectiveMode, source);
  return payload;
}

function mergeExtensionLayer1IntoRemote(
  localPayload: PolicyPayloadV2,
  remoteBase: PolicyPayloadV2 | null,
): PolicyPayloadV2 {
  if (!remoteBase) return localPayload;
  const remoteSchedules = Array.isArray(remoteBase.schedules) ? remoteBase.schedules : [];
  const remoteAppSchedules = remoteSchedules.filter(
    (s) => s && typeof s === "object" && String(s.blockerType || "").toUpperCase() === "APP",
  );
  const localBrowserSchedules = Array.isArray(localPayload.schedules)
    ? localPayload.schedules.filter((s) => String(s.blockerType || "").toUpperCase() !== "APP")
    : [];

  return {
    ...remoteBase,
    schema_version: 2,
    schema_minor: 1,
    payload_version: "2.1",
    updated_at: new Date().toISOString(),
    // Layer 1 fields owned/updated by Extension
    blocked_domains: localPayload.blocked_domains ?? [],
    blocked_keywords: localPayload.blocked_keywords ?? [],
    blocked_categories: localPayload.blocked_categories ?? [],
    reel_blocker: localPayload.reel_blocker,
    focus_mode: {
      strictness: localPayload.focus_mode?.strictness ?? 0,
      allow_early_stop: localPayload.focus_mode?.allow_early_stop ?? true,
      always_whitelisted_apps: Array.isArray(remoteBase.focus_mode?.always_whitelisted_apps)
        ? remoteBase.focus_mode!.always_whitelisted_apps
        : localPayload.focus_mode?.always_whitelisted_apps ?? [],
    },
    schedules: [...remoteAppSchedules, ...localBrowserSchedules],
    // Layer 2 (Android-only) & Layer 3 (Desktop-only) preserved verbatim from remote
    ...(Array.isArray(remoteBase.blocked_apps) ? { blocked_apps: remoteBase.blocked_apps } : {}),
    ...(remoteBase.named_block_lists ? { named_block_lists: remoteBase.named_block_lists } : {}),
    ...(Array.isArray(remoteBase.launch_limits) ? { launch_limits: remoteBase.launch_limits } : {}),
    ...(Array.isArray(remoteBase.unified_rules) ? { unified_rules: remoteBase.unified_rules } : {}),
    ...(remoteBase.extension_web_package ? { extension_web_package: remoteBase.extension_web_package } : {}),
    ...(remoteBase.always_on_shields ? { always_on_shields: remoteBase.always_on_shields } : {}),
    ...(Array.isArray(remoteBase.screen_time_limits) ? { screen_time_limits: remoteBase.screen_time_limits } : {}),
    ...(typeof remoteBase.global_daily_limit_minutes === "number"
      ? { global_daily_limit_minutes: remoteBase.global_daily_limit_minutes }
      : {}),
    ...(Array.isArray(remoteBase.blocked_desktop_apps)
      ? { blocked_desktop_apps: remoteBase.blocked_desktop_apps }
      : {}),
  };
}

/**
 * Non-destructive bidirectional Sync Now:
 * 1. Pulls & merges remote cloud policy (saving a pre-sync local backup snapshot first).
 * 2. Pushes the converged Layer 1 rules back to cloud while preserving remote Layer 2/3 fields.
 */
export async function syncBidirectional(
  target: "device" | "shared" = "shared",
  pinInput?: string,
): Promise<{ success: boolean; message: string; summary?: SyncSummary }> {
  const settings = await get("settings");
  if ((settings.accountMode ?? "standalone") === "standalone") {
    return {
      success: false,
      message: "Device is in Standalone Mode. Cloud sync is disabled.",
    };
  }

  const pullRes = await fetchRemotePolicyPayload();
  let mergeSummary: SyncSummary | undefined;
  if (pullRes.payload && pullRes.source !== "cache") {
    mergeSummary = await applyPolicyPayload(pullRes.payload, "MERGE", pullRes.source);
  }

  const pushRes = await pushLocalPolicyToCloud(target, pinInput);
  if (!pushRes.success) {
    return {
      success: false,
      message: pushRes.message,
      summary: mergeSummary,
    };
  }

  return {
    success: true,
    message: mergeSummary
      ? `Synced bidirectionally (${pushRes.payload?.blocked_domains?.length ?? 0} domains, ${pushRes.payload?.blocked_keywords?.length ?? 0} keywords).`
      : pushRes.message,
    summary: mergeSummary,
  };
}

/**
 * Pushes local Extension rules strictly as E2EE `v1:` envelopes to `public.sync_records`.
 * Supports `target = 'shared'` (with Layer 2/3 passthrough preservation) or `target = 'device'`.
 */
export async function pushLocalPolicyToCloud(
  target: "device" | "shared" = "shared",
  pinInput?: string,
): Promise<{
  success: boolean;
  message: string;
  payload?: PolicyPayloadV2;
}> {
  const [settings, session, existingDeviceId, deviceName, isPaired, isManaged] = await Promise.all([
    get("settings"),
    getValidAuthSession(),
    get("cloudDeviceId"),
    get("cloudDeviceName"),
    get("isPairedWithConsole"),
    get("isConsoleManaged"),
  ]);

  if ((settings.accountMode ?? "standalone") === "standalone") {
    return {
      success: false,
      message: "Device is in Standalone Mode. Cloud sync is disabled.",
    };
  }

  if (!session?.accessToken || !session.userId) {
    return {
      success: false,
      message: "Sign in to your AmniShield Cloud Account before pushing rules to the cloud.",
    };
  }

  if (isManaged && settings.password) {
    const ok = pinInput ? await verifyPassword(pinInput, settings.password) : false;
    if (!ok) {
      return {
        success: false,
        message: "Supervised device requires valid PIN verification before pushing policy changes.",
      };
    }
  }

  const dek = await getCachedDekBytes();
  if (!dek) {
    return {
      success: false,
      message: "Unlock your Sync Vault Passphrase before pushing encrypted rules.",
    };
  }

  let deviceId = existingDeviceId;
  if (!deviceId) {
    deviceId = await ensureExtensionDeviceForSession(session);
  }

  const meta = await resolveDeviceAndProfileMeta(session, deviceId);
  const localPayload = await exportLocalPolicyPayload();
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${session.accessToken}`,
  };

  let targetKey = "global";
  let nextScope: PolicyScopeType = "global";
  let payloadToUpload = localPayload;

  if (target === "device" && deviceId) {
    targetKey = `device:${deviceId}`;
    nextScope = "custom";
  } else {
    targetKey = meta.policyScope === "profile" && meta.profileId ? `profile:${meta.profileId}` : "global";
    nextScope = meta.policyScope === "profile" && meta.profileId ? "profile" : "global";
    // Fetch & decrypt existing remote record so Android Layer 2 & Desktop Layer 3 fields are preserved untouched
    let existingRemote: PolicyPayloadV2 | null = null;
    const lookupKeys = targetKey === "global" ? ["global", "default", "master"] : [targetKey];
    const inList = lookupKeys.map((k) => encodeURIComponent(k)).join(",");
    try {
      const getRes = await fetch(
        `${SUPABASE_URL}/rest/v1/sync_records?user_id=eq.${encodeURIComponent(session.userId)}&namespace=eq.policy_v2&record_key=in.(${inList})&deleted=is.false&order=updated_at.desc&limit=3&select=record_key,ciphertext`,
        { method: "GET", headers },
      );
      if (getRes.ok) {
        const rows = await getRes.json();
        if (Array.isArray(rows)) {
          for (const lk of lookupKeys) {
            const match = rows.find((r: any) => r?.record_key === lk && isEncryptedEnvelope(String(r?.ciphertext || "")));
            if (match) {
              const dec = await decryptRecord(String(match.ciphertext).trim(), dek, session.userId, lk);
              existingRemote = JSON.parse(dec) as PolicyPayloadV2;
              break;
            }
          }
        }
      }
    } catch {}
    payloadToUpload = mergeExtensionLayer1IntoRemote(localPayload, existingRemote);
  }

  const nowIso = new Date().toISOString();
  const syncVersion = Date.now();

  try {
    const encryptedEnvelope = await encryptRecord(
      JSON.stringify(payloadToUpload),
      dek,
      session.userId,
      targetKey,
    );

    const syncRes = await fetch(`${SUPABASE_URL}/rest/v1/sync_records?on_conflict=user_id,namespace,record_key`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify([
        {
          user_id: session.userId,
          namespace: "policy_v2",
          record_key: targetKey,
          device_id: deviceId || "extension",
          ciphertext: encryptedEnvelope,
          version: syncVersion,
          deleted: false,
          updated_at: nowIso,
        },
      ]),
    });

    if (!syncRes.ok) {
      return { success: false, message: `Failed to push encrypted sync record (${syncRes.status}).` };
    }

    if (deviceId) {
      await fetch(`${SUPABASE_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}`, {
        method: "PATCH",
        headers: {
          ...headers,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          device_name: deviceName || "AmniShield Browser Extension",
          platform: "extension",
          policy_scope: nextScope,
          applied_policy_version: syncVersion,
          applied_summary: buildAppliedSummary(payloadToUpload, Boolean(settings.password)),
          app_version: getExtensionAppVersion(),
          last_heartbeat: nowIso,
          last_seen: nowIso,
          is_online: true,
          sync_enabled: true,
        }),
      });
    }

    await Promise.all([
      set("cloudPolicyScope", nextScope),
      set("cloudAppliedPolicyVersion", syncVersion),
      set("cachedPolicyPayload", payloadToUpload),
      set("lastPolicySyncTimestamp", Date.now()),
      set("lastSyncError", ""),
    ]);

    return {
      success: true,
      payload: payloadToUpload,
      message: `Encrypted & pushed ${payloadToUpload.blocked_domains?.length ?? 0} domains, ${payloadToUpload.blocked_keywords?.length ?? 0} keywords to ${target === "device" ? "Custom Device Policy" : "Shared Policy"}.`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Network error while pushing encrypted policy to Cloud.",
    };
  }
}

/**
 * Pushes custom blocked domains back to Supabase cloud while preserving the rest of `policy_payload`.
 */
export async function pushCloudDomains(domains: string[]): Promise<boolean> {
  await set("blockedDomains", domains);
  const res = await pushLocalPolicyToCloud();
  return res.success;
}

/**
 * Returns the live Cloud Sync & Policy Status for the Extension UI.
 */
export async function getCloudSyncStatus(): Promise<CloudSyncStatus> {
  const [
    settings,
    session,
    deviceId,
    deviceName,
    pairedOwnerId,
    isPaired,
    isManaged,
    policyScope,
    profileId,
    profileName,
    pinScope,
    appliedPolicyVersion,
    maxDevices,
    isDeveloperAdmin,
    dekB64,
    lastSyncedAt,
    syncError,
    preSyncSnapshot,
  ] = await Promise.all([
    get("settings"),
    get("cloudAuthSession"),
    get("cloudDeviceId"),
    get("cloudDeviceName"),
    get("pairedOwnerId"),
    get("isPairedWithConsole"),
    get("isConsoleManaged"),
    get("cloudPolicyScope"),
    get("cloudProfileId"),
    get("cloudProfileName"),
    get("cloudPinScope"),
    get("cloudAppliedPolicyVersion"),
    get("cloudMaxDevices"),
    get("cloudIsDeveloperAdmin"),
    get("syncVaultDekB64"),
    get("lastPolicySyncTimestamp"),
    get("lastSyncError"),
    get("preSyncSnapshot"),
  ]);

  const isLoggedIn = Boolean(session?.accessToken);
  const mode: CloudSyncStatus["mode"] = isPaired || isManaged
    ? "console_managed"
    : ((settings.accountMode === "cloud_sync" || settings.personalCloudSyncEnabled) && isLoggedIn)
    ? "personal_cloud"
    : "standalone";

  const resolvedMax = maxDevices || getMaxDevicesForPlan(settings.userProfile?.isPremium);

  return {
    mode,
    isLoggedIn,
    isPairedWithConsole: Boolean(isPaired),
    isConsoleManaged: Boolean(isManaged),
    policyScope: policyScope || "global",
    profileId: profileId || undefined,
    profileName: profileName || undefined,
    pinScope: pinScope || "shared",
    appliedPolicyVersion: appliedPolicyVersion || undefined,
    maxDevices: resolvedMax,
    isDeveloperAdmin: Boolean(isDeveloperAdmin),
    vaultUnlocked: Boolean(dekB64 && dekB64.length > 10),
    userEmail: session?.email,
    userId: session?.userId,
    ownerId: session?.userId || pairedOwnerId || undefined,
    deviceId: deviceId || undefined,
    deviceName: deviceName || "AmniShield Browser Extension",
    lastSyncedAt: lastSyncedAt || undefined,
    syncError: syncError || undefined,
    hasPreSyncSnapshot: Boolean(preSyncSnapshot && preSyncSnapshot.timestamp),
    preSyncSnapshotTimestamp: preSyncSnapshot?.timestamp,
  };
}
