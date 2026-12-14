export type DateKey = string;

export interface ProceedRecord {
  count: number;
  windowStart: number;
}

export interface DomainUsage {
  ms: number;
  paths: Record<string, number>;
}

export type DayUsage = Record<string, DomainUsage>;

export type UsageHistory = Record<DateKey, DayUsage>;

// Blocking modes mirror the Android App Pause / Keyword group modes.
export type BlockingMode = "usage" | "time" | "on-open";

export interface TimeRange {
  start: number; // minutes from midnight
  end: number;
}

export interface DayConfig {
  active: boolean;
  limitMinutes: number; // usage mode: daily limit for this day
  ranges: TimeRange[]; // time mode: windows the site is allowed
}

export interface DaySchedule {
  uniform: boolean; // same setting every day
  days: DayConfig[]; // length 7, index 0 = Sunday (JS getDay)
}

// Warning Screen mirrors the Android Unlock Challenges configuration.
export type UnlockChallenge = "never" | "effort" | "wait";
export type WaitType = "fixed" | "dynamic";

export interface WarningScreen {
  challenge: UnlockChallenge;
  sentence: string; // effort: the sentence to type
  waitType: WaitType; // fixed: unlock duration preset here; dynamic: chosen on the warning screen
  unlockMinutes: number; // how long an unlock lasts before the warning returns
  delaySeconds: number; // brief pause before I can unlock
  customMessage: string;
  proceedLimit: number; // 0 = unlimited
  proceedWindowMinutes: number;
}

export interface BlockGroup {
  id: string;
  name: string;
  enabled: boolean;
  matchers: string[]; // plain domains or keyword patterns
  mode: BlockingMode;
  schedule: DaySchedule;
  warning: WarningScreen;
}

// Focus Mode mirrors the Android Focus tab.
export type FocusMode = "only-these" | "all-except";

export interface FocusGroup {
  id: string;
  name: string;
  domains: string[];
  mode: FocusMode;
  exitable: boolean; // "Let me quit mid sessions"
}

export interface FocusSession {
  groupId: string;
  name: string;
  domains: string[];
  mode: FocusMode;
  startedAt: number;
  endsAt: number;
  exitable: boolean;
  plannedMs: number;
}

export interface FocusLogEntry {
  at: number;
  day: DateKey;
  groupId: string;
  name: string;
  plannedMs: number;
  actualMs: number;
  completed: boolean;
}

export type PolicyBlockerType = "APP" | "WEBSITE" | "KEYWORD" | "REELS" | "FOCUS_MODE";

export interface PolicyScheduleRule {
  id: string;
  groupId?: string;
  title: string;
  packageName?: string;
  blockerType: PolicyBlockerType;
  targets: string[];
  targetWebsites: string[];
  targetKeywords: string[];
  type: "BLOCK" | "CHEAT";
  recurrence: "DAILY" | "WEEKLY";
  startMinute: number;
  endMinute: number;
  selectedDays: number[]; // 1=Sun..7=Sat
  isEnabled: boolean;
}

export interface ReelBlockerConfig {
  enabled: boolean;
  mode: number; // 0 = immediate block, 1 = daily time limit
  daily_limit_minutes: number;
  youtube: boolean;
  instagram: boolean;
  tiktok: boolean;
  browser: boolean;
}

export interface FocusModePolicyConfig {
  strictness: number;
  allow_early_stop: boolean;
  always_whitelisted_apps: string[];
}

export interface LaunchLimitRule {
  id?: string;
  packageName: string;
  maxLaunches: number;
  timePeriod: "HOURLY" | "DAILY" | "WEEKLY";
  dayOfWeek: number | null;
  isEnabled?: boolean;
}

export interface LegacyScheduleObject {
  enabled?: boolean;
  start?: string;
  end?: string;
  days?: Array<number | string>;
}

export const MAX_PAIRED_DEVICES = 2;
export const MAX_PAIRED_DEVICES_PRO = 10;
export const ERR_DEVICE_LIMIT_REACHED = "ERR_DEVICE_LIMIT_REACHED";

export type PolicyScopeType = "global" | "profile" | "custom";
export type PinScopeType = "none" | "shared" | "device";

export interface UnifiedWebRuleSchedule {
  id: string;
  daysOfWeek: number[]; // 1=Sun..7=Sat
  startTimeMinutes: number;
  endTimeMinutes: number;
}

export interface UnifiedWebRule {
  id: string;
  name: string;
  enabled: boolean;
  blocked_domains: string[];
  blocked_keywords: string[];
  weekly_schedules: UnifiedWebRuleSchedule[];
}

export interface ExtensionWebPackage {
  always_on_domains?: string[];
  always_on_keywords?: string[];
  schedules?: PolicyScheduleRule[];
  unified_web_rules?: UnifiedWebRule[];
}

export interface PolicyPayloadV2 {
  schema_version?: number;
  schema_minor?: number;
  payload_version?: string;
  updated_at?: string;
  apply_mode?: "MERGE" | "FORCE_REPLACE";
  strict_mode?: boolean;
  allow_unblur?: boolean;
  blocked_apps?: string[];
  blocked_desktop_apps?: string[];
  named_block_lists?: Record<string, string[]>;
  blocked_domains?: string[];
  blocked_keywords?: string[];
  blocked_categories?: string[];
  reel_blocker?: Partial<ReelBlockerConfig>;
  focus_mode?: Partial<FocusModePolicyConfig>;
  schedules?: PolicyScheduleRule[] | LegacyScheduleObject;
  launch_limits?: LaunchLimitRule[];
  unified_rules?: unknown[];
  extension_web_package?: ExtensionWebPackage;
  always_on_shields?: Record<string, unknown>;
  screen_time_limits?: unknown[];
  global_daily_limit_minutes?: number;
  daily_limit_minutes?: number;
  masterPinEnabled?: boolean;
  masterPinHash?: string | null;
  master_pin_enabled?: boolean;
  master_pin_hash?: string | null;
}

export interface UserProfileConfig {
  id?: string;
  email?: string;
  displayName?: string;
  bio?: string;
  role?: string;
  workspaceMode?: "unified" | "managed";
  dailyGoalMinutes?: number;
  isPremium?: boolean;
  licenseKey?: string;
}

export interface PreSyncRuleSnapshot {
  timestamp: number;
  settings: Settings;
  blockedDomains: string[];
  guardianCustomDomains: string[];
  adultPackActive: boolean;
  socialPackActive: boolean;
}

export interface Settings {
  groups: BlockGroup[];
  focusGroups: FocusGroup[];
  harmfulContentEnabled: boolean;
  adultContentEnabled: boolean;
  safeSearchEnabled: boolean;
  password?: string;
  securityQuestion?: string;
  securityAnswer?: string;
  theme?: string;
  syncRulesEnabled?: boolean;
  syncAppUsageEnabled?: boolean;
  syncWebUsageEnabled?: boolean;
  smartRecommendationsEnabled?: boolean;
  onboardingCompleted?: boolean;
  strictMode?: boolean;
  allowUnblur?: boolean;
  blockedKeywords?: string[];
  blockedCategories?: string[];
  reelBlocker?: ReelBlockerConfig;
  focusModePolicy?: FocusModePolicyConfig;
  policySchedules?: PolicyScheduleRule[];
  launchLimits?: LaunchLimitRule[];
  namedBlockLists?: Record<string, string[]>;
  blockedApps?: string[];
  blockedDesktopApps?: string[];
  unifiedRules?: unknown[];
  extensionWebPackage?: ExtensionWebPackage;
  alwaysOnShields?: Record<string, unknown>;
  screenTimeLimits?: unknown[];
  globalDailyLimitMinutes?: number;
  userProfile?: UserProfileConfig;
  personalCloudSyncEnabled?: boolean;
  accountMode?: "standalone" | "cloud_sync" | "console_managed";
}

export function defaultReelBlocker(): ReelBlockerConfig {
  return {
    enabled: false,
    mode: 0,
    daily_limit_minutes: 30,
    youtube: true,
    instagram: true,
    tiktok: true,
    browser: true,
  };
}

export function defaultFocusModePolicy(): FocusModePolicyConfig {
  return {
    strictness: 0,
    allow_early_stop: true,
    always_whitelisted_apps: [],
  };
}

export type BlockSource = "group" | "focus";
export type BlockReason = "time" | "usage" | "on-open" | "focus" | "";

export interface BlockDecision {
  blocked: boolean;
  source: BlockSource;
  groupId: string;
  groupName: string;
  reason: BlockReason;
  message: string;
  warning: WarningScreen | null;
  canProceed: boolean;
  focusExitable: boolean;
}

export function defaultWarningScreen(): WarningScreen {
  return {
    challenge: "wait",
    sentence: "",
    waitType: "fixed",
    unlockMinutes: 15,
    delaySeconds: 5,
    customMessage: "",
    proceedLimit: 0,
    proceedWindowMinutes: 60,
  };
}

export function defaultSchedule(): DaySchedule {
  const days: DayConfig[] = Array.from({ length: 7 }, () => ({
    active: true,
    limitMinutes: 0,
    ranges: [{ start: 9 * 60, end: 17 * 60 }],
  }));
  return { uniform: true, days };
}

export function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newGroup(name: string): BlockGroup {
  return {
    id: uid(),
    name,
    enabled: true,
    matchers: [],
    mode: "usage",
    schedule: defaultSchedule(),
    warning: defaultWarningScreen(),
  };
}

export function newFocusGroup(name: string): FocusGroup {
  return {
    id: uid(),
    name,
    domains: [],
    mode: "only-these",
    exitable: true,
  };
}
