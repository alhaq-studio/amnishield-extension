import { browser } from "#imports";
import type {
  FocusLogEntry,
  FocusSession,
  PolicyPayloadV2,
  PreSyncRuleSnapshot,
  ProceedRecord,
  Settings,
  UsageHistory,
} from "./types";
import { defaultFocusModePolicy, defaultReelBlocker } from "./types";

export interface CloudAuthSession {
  accessToken: string;
  refreshToken: string;
  userId: string;
  email?: string;
  expiresAt: number;
}

export interface StoreShape {
  usage: UsageHistory;
  settings: Settings;
  focus: FocusSession | null;
  focusLog: FocusLogEntry[];
  grants: Record<string, number>; // groupId -> granted until (ms)
  proceeds: Record<string, ProceedRecord>; // groupId -> proceed tally
  guardianDomains: string[];
  guardianCustomDomains: string[];
  guardianIsPremium: boolean;
  guardianExtensionEnforced: boolean;
  licenseKey: string;
  licensePayload: any;
  adultPackActive: boolean;
  socialPackActive: boolean;
  blockedDomains: string[];
  // Cloud Sync & Account / Console Pairing state
  cloudAuthSession: CloudAuthSession | null;
  cloudAuthToken: string;
  cloudDeviceId: string;
  cloudDeviceName: string;
  pairedOwnerId: string;
  isPairedWithConsole: boolean;
  isConsoleManaged: boolean;
  cloudPolicyScope: "global" | "profile" | "custom";
  cloudProfileId: string;
  cloudProfileName: string;
  cloudPinScope: "none" | "shared" | "device";
  cloudAppliedPolicyVersion: number;
  cloudMaxDevices: number;
  cloudIsDeveloperAdmin: boolean;
  cachedPolicyPayload: PolicyPayloadV2 | null;
  lastPolicySyncTimestamp: number;
  lastRemoteApplyTimestamp: number;
  lastSyncError: string;
  preSyncSnapshot: PreSyncRuleSnapshot | null;
  syncVaultDekB64: string;
  pendingRemotePolicyConflict: { payload: PolicyPayloadV2; receivedAt: number } | null;
}

export const DEFAULT_SETTINGS: Settings = {
  groups: [],
  focusGroups: [],
  harmfulContentEnabled: false,
  adultContentEnabled: true,
  safeSearchEnabled: true,
  theme: "cosmic",
  accountMode: "standalone",
  syncRulesEnabled: false,
  syncAppUsageEnabled: false,
  syncWebUsageEnabled: false,
  smartRecommendationsEnabled: true,
  strictMode: false,
  allowUnblur: true,
  blockedKeywords: [],
  blockedCategories: ["adult"],
  reelBlocker: defaultReelBlocker(),
  focusModePolicy: defaultFocusModePolicy(),
  policySchedules: [],
  launchLimits: [],
  namedBlockLists: {},
  blockedApps: [],
  personalCloudSyncEnabled: false,
};

const DEFAULTS: StoreShape = {
  usage: {},
  settings: DEFAULT_SETTINGS,
  focus: null,
  focusLog: [],
  grants: {},
  proceeds: {},
  guardianDomains: [],
  guardianCustomDomains: [],
  guardianIsPremium: false,
  guardianExtensionEnforced: false,
  licenseKey: "",
  licensePayload: null,
  adultPackActive: true,
  socialPackActive: false,
  blockedDomains: [],
  cloudAuthSession: null,
  cloudAuthToken: "",
  cloudDeviceId: "",
  cloudDeviceName: "AmniShield Browser Extension",
  pairedOwnerId: "",
  isPairedWithConsole: false,
  isConsoleManaged: false,
  cloudPolicyScope: "global",
  cloudProfileId: "",
  cloudProfileName: "",
  cloudPinScope: "shared",
  cloudAppliedPolicyVersion: 0,
  cloudMaxDevices: 2,
  cloudIsDeveloperAdmin: false,
  cachedPolicyPayload: null,
  lastPolicySyncTimestamp: 0,
  lastRemoteApplyTimestamp: 0,
  lastSyncError: "",
  preSyncSnapshot: null,
  syncVaultDekB64: "",
  pendingRemotePolicyConflict: null,
};

export async function get<K extends keyof StoreShape>(key: K): Promise<StoreShape[K]> {
  try {
    const res = await browser.storage.local.get(key);
    const val = res?.[key];
    if (val === undefined || val === null) return DEFAULTS[key];
    if (Array.isArray(DEFAULTS[key]) && !Array.isArray(val)) return DEFAULTS[key];
    if (key === "settings") {
      if (typeof val !== "object" || Array.isArray(val)) return DEFAULTS[key];
      const obj = val as Partial<Settings>;
      return {
        ...obj,
        groups: Array.isArray(obj.groups) ? obj.groups : [],
        focusGroups: Array.isArray(obj.focusGroups) ? obj.focusGroups : [],
      } as StoreShape[K];
    }
    if (typeof DEFAULTS[key] === "boolean" && typeof val !== "boolean") return DEFAULTS[key];
    if (typeof DEFAULTS[key] === "number" && (typeof val !== "number" || !Number.isFinite(val))) return DEFAULTS[key];
    if (typeof DEFAULTS[key] === "string" && typeof val !== "string") return DEFAULTS[key];
    return val as StoreShape[K];
  } catch {
    return DEFAULTS[key];
  }
}

export async function set<K extends keyof StoreShape>(key: K, value: StoreShape[K]): Promise<void> {
  await browser.storage.local.set({ [key]: value });
}

export async function update<K extends keyof StoreShape>(
  key: K,
  mutate: (current: StoreShape[K]) => StoreShape[K],
): Promise<StoreShape[K]> {
  const next = mutate(await get(key));
  await set(key, next);
  return next;
}

export function watch(listener: (changed: Partial<StoreShape>) => void): () => void {
  const handler = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== "local") return;
    const changed: Partial<StoreShape> = {};
    for (const k of Object.keys(changes)) {
      (changed as Record<string, unknown>)[k] = changes[k].newValue;
    }
    listener(changed);
  };
  browser.storage.onChanged.addListener(handler);
  return () => browser.storage.onChanged.removeListener(handler);
}
