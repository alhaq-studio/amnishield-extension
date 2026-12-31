import assert from "assert";
import { evaluate, isPolicyScheduleActive, normalizeScheduleDays } from "../src/core/blocker";
import { parseLocation } from "../src/lib/url";
import { getSafeSearchRedirect } from "../src/lib/safeSearch";
import { defaultReelBlocker, newGroup, type PolicyScheduleRule, type Settings } from "../src/lib/types";

// Helper to create empty settings
const createBaseSettings = (custom: Partial<Settings> = {}): Settings => ({
  groups: [],
  focusGroups: [],
  harmfulContentEnabled: false,
  adultContentEnabled: false,
  safeSearchEnabled: false,
  ...custom,
});

// Helper for standard test inputs
const baseEvalInput = (url: string, settings: Settings, overrides: Record<string, any> = {}) => {
  const loc = parseLocation(url);
  if (!loc) throw new Error(`Invalid test URL: ${url}`);
  return {
    location: loc,
    settings,
    focus: null,
    todayUsage: {},
    weekday: 1, // Monday in JS (0=Sun, 1=Mon)
    nowMinutes: 600, // 10:00 AM
    now: Date.now(),
    grants: {},
    proceeds: {},
    ...overrides,
  };
};

console.log("Bismillah - Running Content Blocker & PolicyPayload v2 Tests...");

// -------------------------------------------------------------
// 1. ADULT CONTENT BLOCKER TESTS
// -------------------------------------------------------------
console.log("Testing Adult/NSFW Content Blocker...");
{
  const settingsEnabled = createBaseSettings({ adultContentEnabled: true });
  const settingsDisabled = createBaseSettings({ adultContentEnabled: false });

  // Domain checks
  const p1 = evaluate(baseEvalInput("https://pornhub.com", settingsEnabled));
  assert.strictEqual(p1.blocked, true, "pornhub.com should be blocked");
  assert.strictEqual(p1.groupId, "adult-content", "Blocked group should be adult-content");
  assert.strictEqual(p1.canProceed, false, "Should not be able to bypass adult block");

  const p2 = evaluate(baseEvalInput("https://pornhub.com", settingsDisabled));
  assert.strictEqual(p2.blocked, false, "pornhub.com should pass if adult blocker is disabled");

  // Newly expanded domain checks
  assert.strictEqual(
    evaluate(baseEvalInput("https://stripchat.com", settingsEnabled)).blocked,
    true,
    "stripchat.com should be blocked",
  );
  assert.strictEqual(
    evaluate(baseEvalInput("https://nhentai.net", settingsEnabled)).blocked,
    true,
    "nhentai.net should be blocked",
  );
  assert.strictEqual(
    evaluate(baseEvalInput("https://fansly.com", settingsEnabled)).blocked,
    true,
    "fansly.com should be blocked",
  );

  // Keyword checks (e.g. "xxx" or "porn" in path/subdomain)
  const p3 = evaluate(baseEvalInput("https://some-clean-domain.com/nude-photos", settingsEnabled));
  assert.strictEqual(p3.blocked, true, "URL with adult keyword in path should be blocked");

  const p4 = evaluate(baseEvalInput("https://clean-site.com", settingsEnabled));
  assert.strictEqual(p4.blocked, false, "Clean site should not be blocked");
}

// -------------------------------------------------------------
// 2. HARMFUL CONTENT BLOCKER TESTS
// -------------------------------------------------------------
console.log("Testing Harmful Content Blocker...");
{
  const settingsEnabled = createBaseSettings({ harmfulContentEnabled: true });
  const settingsDisabled = createBaseSettings({ harmfulContentEnabled: false });

  // Harmful keyword checks (gambling, interest/riba, liquor, paganism)
  const h1 = evaluate(baseEvalInput("https://casino-online.com", settingsEnabled));
  assert.strictEqual(h1.blocked, true, "casino-online.com should be blocked");
  assert.strictEqual(h1.groupId, "harmful-content", "Blocked group should be harmful-content");
  assert.strictEqual(h1.canProceed, false, "Should not be able to bypass harmful content");

  const h2 = evaluate(baseEvalInput("https://casino-online.com", settingsDisabled));
  assert.strictEqual(h2.blocked, false, "casino should pass if harmful blocker is disabled");

  const h3 = evaluate(baseEvalInput("https://some-interest-bank.com/riba", settingsEnabled));
  assert.strictEqual(h3.blocked, true, "riba keyword in path should be blocked");

  const h4 = evaluate(baseEvalInput("https://horoscopes-weekly.com", settingsEnabled));
  assert.strictEqual(h4.blocked, true, "horoscope should be blocked");

  const h5 = evaluate(baseEvalInput("https://halal-investing-guide.com", settingsEnabled));
  assert.strictEqual(h5.blocked, false, "Clean halal investing site should pass");
}

// -------------------------------------------------------------
// 3. STRICT SAFE SEARCH TESTS
// -------------------------------------------------------------
console.log("Testing Strict Safe Search Redirects...");
{
  // Google
  const g1 = getSafeSearchRedirect("https://www.google.com/search?q=islam", true);
  assert.ok(g1?.includes("safe=active"), "Google search should append safe=active");
  assert.ok(g1?.includes("ssui=on"), "Google search should append ssui=on");

  // Google already safe
  const g2 = getSafeSearchRedirect("https://www.google.com/search?q=islam&safe=active&ssui=on", true);
  assert.strictEqual(g2, null, "Google search should not redirect if already safe");

  // Bing
  const b1 = getSafeSearchRedirect("https://www.bing.com/search?q=quran", true);
  assert.ok(b1?.includes("adlt=strict"), "Bing search should append adlt=strict");

  // DuckDuckGo
  const d1 = getSafeSearchRedirect("https://duckduckgo.com/?q=hadith", true);
  assert.ok(d1?.includes("kp=1"), "DuckDuckGo search should append kp=1");

  // Yahoo
  const y1 = getSafeSearchRedirect("https://search.yahoo.com/search?p=prayer", true);
  assert.ok(y1?.includes("vm=r"), "Yahoo search should append vm=r");

  // Safe search disabled
  const disabled = getSafeSearchRedirect("https://www.google.com/search?q=islam", false);
  assert.strictEqual(disabled, null, "Should not redirect if safe search is disabled");
}

// -------------------------------------------------------------
// 4. POLICY PAYLOAD V2: DOMAIN vs KEYWORD vs CATEGORY SEPARATION
// -------------------------------------------------------------
console.log("Testing PolicyPayload v2 Domain, Keyword & Category separation...");
{
  const kwSettings = createBaseSettings({
    blockedKeywords: ["lootbox", "crypto-bet"],
    blockedCategories: ["gambling", "dating"],
  });

  const kwRes = evaluate(baseEvalInput("https://games.example.com/shop/lootbox-deals", kwSettings));
  assert.strictEqual(kwRes.blocked, true, "blockedKeywords should block matching URL path");
  assert.strictEqual(kwRes.groupId, "policy-keywords", "Should identify policy-keywords group");

  const catGambling = evaluate(baseEvalInput("https://draftkings.com", kwSettings));
  assert.strictEqual(catGambling.blocked, true, "gambling category should block draftkings.com");
  assert.strictEqual(catGambling.groupId, "category-gambling");

  const catDating = evaluate(baseEvalInput("https://tinder.com", kwSettings));
  assert.strictEqual(catDating.blocked, true, "dating category should block tinder.com");
  assert.strictEqual(catDating.groupId, "category-dating");

  const nonDomainGamblingPath = evaluate(baseEvalInput("https://clean-site.com/casino-news", kwSettings));
  assert.strictEqual(
    nonDomainGamblingPath.blocked,
    false,
    "gambling category must not block non-gambling domains via prebuilt keyword packs",
  );

  const nonDomainDatingPath = evaluate(baseEvalInput("https://clean-site.com/hookup-article", kwSettings));
  assert.strictEqual(
    nonDomainDatingPath.blocked,
    false,
    "dating category must not block non-dating domains via prebuilt keyword packs",
  );
}

// -------------------------------------------------------------
// 5. POLICY PAYLOAD V2: SHORT-FORM VIDEO (REEL BLOCKER) & STRICT MODE
// -------------------------------------------------------------
console.log("Testing Short-Form Video (Reel Blocker) & Strict Mode...");
{
  const reelImmediate = createBaseSettings({
    reelBlocker: {
      ...defaultReelBlocker(),
      enabled: true,
      mode: 0,
      browser: true,
    },
  });

  assert.strictEqual(
    evaluate(baseEvalInput("https://www.youtube.com/shorts/abc123", reelImmediate)).blocked,
    true,
    "YouTube Shorts should be blocked when reelBlocker is enabled",
  );
  assert.strictEqual(
    evaluate(baseEvalInput("https://www.youtube.com/watch?v=abc123", reelImmediate)).blocked,
    false,
    "Normal YouTube watch videos should NOT be blocked by reelBlocker",
  );
  assert.strictEqual(
    evaluate(baseEvalInput("https://www.instagram.com/reels/xyz", reelImmediate)).blocked,
    true,
    "Instagram Reels should be blocked when reelBlocker is enabled",
  );
  assert.strictEqual(
    evaluate(baseEvalInput("https://www.tiktok.com/@creator/video/123", reelImmediate)).blocked,
    true,
    "TikTok should be blocked when reelBlocker is enabled",
  );

  // Strict Mode & allowUnblur = false
  const g = newGroup("Distractions");
  g.mode = "on-open";
  g.matchers = ["news.ycombinator.com"];
  const strictSettings = createBaseSettings({
    groups: [g],
    strictMode: true,
    allowUnblur: false,
  });
  const strictDecision = evaluate(baseEvalInput("https://news.ycombinator.com", strictSettings));
  assert.strictEqual(strictDecision.blocked, true);
  assert.strictEqual(strictDecision.canProceed, false, "Strict mode should disallow proceeding past warning screen");
}

// -------------------------------------------------------------
// 6. POLICY PAYLOAD V2: SCHEDULES (1=Sun..7=Sat, 0-based & string fallback, CHEAT vs BLOCK)
// -------------------------------------------------------------
console.log("Testing PolicyPayload v2 Multi-Blocker Schedules...");
{
  // 1=Sun..7=Sat: [2, 3, 4, 5, 6] => Mon..Fri => JS days [1, 2, 3, 4, 5]
  assert.deepStrictEqual(normalizeScheduleDays([2, 3, 4, 5, 6]).sort(), [1, 2, 3, 4, 5]);
  // 0-based fallback when 0 is present: [0, 6] => Sun, Sat => JS days [0, 6]
  assert.deepStrictEqual(normalizeScheduleDays([0, 6]).sort(), [0, 6]);
  // String day names fallback
  assert.deepStrictEqual(normalizeScheduleDays(["MON", "WED", "FRI"]).sort(), [1, 3, 5]);

  const workSchedule: PolicyScheduleRule = {
    id: "sched-work-web",
    groupId: "work",
    title: "Deep Work Website Block",
    blockerType: "WEBSITE",
    targets: [],
    targetWebsites: ["reddit.com", "twitter.com"],
    targetKeywords: [],
    type: "BLOCK",
    recurrence: "WEEKLY",
    startMinute: 9 * 60, // 540 (09:00)
    endMinute: 17 * 60, // 1020 (17:00)
    selectedDays: [2, 3, 4, 5, 6], // Mon..Fri (1=Sun..7=Sat)
    isEnabled: true,
  };

  assert.strictEqual(isPolicyScheduleActive(workSchedule, 1, 600), true, "Active on Monday at 10:00");
  assert.strictEqual(isPolicyScheduleActive(workSchedule, 0, 600), false, "Inactive on Sunday at 10:00");
  assert.strictEqual(isPolicyScheduleActive(workSchedule, 1, 1100), false, "Inactive on Monday at 18:20");

  const schedSettings = createBaseSettings({
    policySchedules: [workSchedule],
  });

  const blockedDuringWork = evaluate(baseEvalInput("https://reddit.com/r/programming", schedSettings, { weekday: 1, nowMinutes: 600 }));
  assert.strictEqual(blockedDuringWork.blocked, true, "reddit.com should be blocked during active schedule");
  assert.strictEqual(blockedDuringWork.groupId, "sched-work-web");

  const allowedOnSunday = evaluate(baseEvalInput("https://reddit.com/r/programming", schedSettings, { weekday: 0, nowMinutes: 600 }));
  assert.strictEqual(allowedOnSunday.blocked, false, "reddit.com should pass on Sunday outside schedule");

  // CHEAT schedule overrides BLOCK schedule during cheat window
  const lunchCheat: PolicyScheduleRule = {
    id: "sched-lunch-cheat",
    title: "Lunch Break",
    blockerType: "WEBSITE",
    targets: ["reddit.com"],
    targetWebsites: ["reddit.com"],
    targetKeywords: [],
    type: "CHEAT",
    recurrence: "WEEKLY",
    startMinute: 12 * 60, // 720 (12:00)
    endMinute: 13 * 60, // 780 (13:00)
    selectedDays: [2, 3, 4, 5, 6],
    isEnabled: true,
  };

  const cheatSettings = createBaseSettings({
    policySchedules: [workSchedule, lunchCheat],
  });
  const allowedDuringLunch = evaluate(baseEvalInput("https://reddit.com/r/programming", cheatSettings, { weekday: 1, nowMinutes: 750 }));
  assert.strictEqual(allowedDuringLunch.blocked, false, "CHEAT schedule should allow reddit.com during lunch window");
}

// -------------------------------------------------------------
// 7. CLOUD SYNC: MERGE vs FORCE_REPLACE, SNAPSHOT BACKUP/RESTORE & V1/V2 SCHEDULES
// -------------------------------------------------------------
console.log("Testing CloudSync PolicyPayload v2 MERGE, FORCE_REPLACE & Pre-Sync Snapshot...");
await (async () => {
  const mod = await import("node:module");
  if (typeof mod.registerHooks === "function") {
    const mockBrowserCode = `
      const store = {};
      export const browser = {
        storage: {
          local: {
            async get(key) { return typeof key === "string" ? { [key]: store[key] } : { ...store }; },
            async set(obj) { Object.assign(store, obj); }
          },
          onChanged: { addListener() {}, removeListener() {} }
        }
      };
    `;
    mod.registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === "#imports") {
          return {
            url: "data:text/javascript," + encodeURIComponent(mockBrowserCode),
            shortCircuit: true,
          };
        }
        return nextResolve(specifier, context);
      },
    });
  }

  const {
    applyPolicyPayload,
    exportLocalPolicyPayload,
    getPreSyncRuleSnapshot,
    parsePolicySchedules,
    restorePreSyncRuleSnapshot,
  } = await import("../src/lib/cloudSync");
  const { get, set } = await import("../src/lib/storage");

  // Seed initial local rules
  await set("blockedDomains", ["local-only.com"]);
  const s0 = await get("settings");
  await set("settings", { ...s0, blockedKeywords: ["local-kw"] });

  // Test MERGE mode
  const mergeSummary = await applyPolicyPayload(
    {
      schema_version: 2,
      blocked_domains: ["remote.com"],
      blocked_keywords: ["remote-kw"],
      blocked_categories: ["adult", "gambling"],
      strict_mode: true,
      allow_unblur: false,
      reel_blocker: {
        enabled: true,
        mode: 0,
        daily_limit_minutes: 20,
        youtube: true,
        instagram: true,
        tiktok: true,
        browser: true,
      },
      schedules: [
        {
          id: "s1",
          groupId: "g1",
          title: "Study",
          blockerType: "WEBSITE",
          targets: [],
          targetWebsites: ["reddit.com"],
          targetKeywords: [],
          type: "BLOCK",
          recurrence: "WEEKLY",
          startMinute: 540,
          endMinute: 1020,
          selectedDays: [2, 3, 4, 5, 6],
          isEnabled: true,
        },
      ],
    },
    "MERGE",
  );

  assert.strictEqual(mergeSummary.success, true);
  assert.deepStrictEqual((await get("blockedDomains")).sort(), ["local-only.com", "remote.com"]);
  assert.deepStrictEqual(((await get("settings")).blockedKeywords ?? []).sort(), ["local-kw", "remote-kw"]);
  assert.strictEqual((await get("settings")).strictMode, true);
  assert.strictEqual((await get("settings")).allowUnblur, false);

  // Legacy v1 schedule parsing check
  const v1Enabled = parsePolicySchedules({ enabled: true, start: "08:30", end: "16:00", days: [2, 3, 4, 5, 6] });
  assert.strictEqual(v1Enabled.rules.length, 1);
  assert.strictEqual(v1Enabled.rules[0].id, "cloud_sync_schedule");
  assert.strictEqual(v1Enabled.rules[0].startMinute, 510);

  const v1Disabled = parsePolicySchedules({ enabled: false });
  assert.strictEqual(v1Disabled.isV1Disabled, true);

  // Test FORCE_REPLACE mode (saves snapshot first and replaces local rules)
  const forceSummary = await applyPolicyPayload(
    {
      schema_version: 2,
      blocked_domains: ["forced-only.com"],
      blocked_keywords: ["forced-kw"],
      blocked_categories: ["harmful"],
      strict_mode: false,
      allow_unblur: true,
      schedules: { enabled: false },
    },
    "FORCE_REPLACE",
  );

  assert.strictEqual(forceSummary.success, true);
  assert.deepStrictEqual(await get("blockedDomains"), ["forced-only.com"]);
  assert.deepStrictEqual((await get("settings")).blockedKeywords, ["forced-kw"]);
  const snap = await getPreSyncRuleSnapshot();
  assert.ok(snap && snap.timestamp > 0, "Pre-sync snapshot should be created before FORCE_REPLACE");

  // Restore snapshot
  const restored = await restorePreSyncRuleSnapshot();
  assert.strictEqual(restored, true, "Should restore pre-sync snapshot");
  assert.deepStrictEqual((await get("blockedDomains")).sort(), ["local-only.com", "remote.com"]);

  // Export canonical PolicyPayload v2 with Master PIN
  await set("settings", { ...(await get("settings")), password: "v2$testsalt$testhash" });
  const exported = await exportLocalPolicyPayload();
  assert.strictEqual(exported.schema_version, 2);
  assert.ok(exported.blocked_domains?.includes("remote.com"));
  assert.ok(exported.blocked_keywords?.includes("remote-kw"));
  assert.strictEqual(exported.masterPinEnabled, true);
  assert.strictEqual(exported.masterPinHash, "v2$testsalt$testhash");

  // Enabled on-open / usage / time Extension Local Groups export domains, path/keyword matchers, and schedules cleanly
  const { newGroup } = await import("../src/lib/types");
  const prevGroupsSettings = await get("settings");
  const prevDomains = await get("blockedDomains");
  const prevGuardianDomains = await get("guardianCustomDomains");
  await set("blockedDomains", []);
  await set("guardianCustomDomains", []);

  const alwaysGroup = {
    ...newGroup("Always Block Group"),
    id: "grp_always_1",
    enabled: true,
    mode: "on-open" as const,
    matchers: ["https://www.reddit.com/", "youtube.com/shorts", "lootbox", "r:tiktok\\.com/@.*", "*.clips.tv"],
  };
  const usageGroup = {
    ...newGroup("Daily Streaming Limit"),
    id: "grp_usage_1",
    enabled: true,
    mode: "usage" as const,
    matchers: ["https://www.twitch.tv:443/", "gaming-stream", "twitch.tv/clips"],
  };
  const disabledGroup = {
    ...newGroup("Disabled Group"),
    id: "grp_disabled_1",
    enabled: false,
    mode: "on-open" as const,
    matchers: ["should-not-export.example", "disabled-kw"],
  };
  const timeGroup = {
    ...newGroup("Workday Focus Block"),
    id: "grp_time_1",
    enabled: true,
    mode: "time" as const,
    matchers: ["news.ycombinator.com", "espn.com"],
    schedule: {
      uniform: false,
      days: [
        { active: false, limitMinutes: 0, ranges: [] }, // Sun
        { active: true, limitMinutes: 0, ranges: [{ start: 9 * 60, end: 17 * 60 }] }, // Mon
        { active: true, limitMinutes: 0, ranges: [{ start: 9 * 60, end: 17 * 60 }] }, // Tue
        { active: true, limitMinutes: 0, ranges: [{ start: 9 * 60, end: 17 * 60 }] }, // Wed
        { active: true, limitMinutes: 0, ranges: [{ start: 9 * 60, end: 17 * 60 }] }, // Thu
        { active: true, limitMinutes: 0, ranges: [{ start: 9 * 60, end: 17 * 60 }] }, // Fri
        { active: false, limitMinutes: 0, ranges: [] }, // Sat
      ],
    },
  };

  await set("settings", {
    ...prevGroupsSettings,
    blockedKeywords: ["existing-kw"],
    groups: [alwaysGroup, usageGroup, disabledGroup, timeGroup],
  });
  const exportedWithGroups = await exportLocalPolicyPayload();

  // Domain vs path/keyword classification & strict isolation
  assert.ok(exportedWithGroups.blocked_domains?.includes("reddit.com"), "Enabled on-open domain must export");
  assert.ok(exportedWithGroups.blocked_domains?.includes("twitch.tv"), "Enabled usage URL must normalize to domain");
  assert.strictEqual(exportedWithGroups.blocked_domains?.includes("should-not-export.example"), false, "Disabled group must not export");
  assert.strictEqual(exportedWithGroups.blocked_domains?.includes("news.ycombinator.com"), false, "Time-mode domain must export as schedule, not flat domain");
  assert.strictEqual(exportedWithGroups.blocked_domains?.includes("lootbox"), false, "Keyword must never leak into blocked_domains");
  assert.strictEqual(exportedWithGroups.blocked_domains?.includes("r:tiktok\\.com/@.*"), false, "Regex must never leak into blocked_domains");

  assert.ok(exportedWithGroups.blocked_keywords?.includes("youtube.com/shorts"), "Path matcher must export to keywords");
  assert.ok(exportedWithGroups.blocked_keywords?.includes("lootbox"), "Keyword matcher must export to keywords");
  assert.ok(exportedWithGroups.blocked_keywords?.includes("r:tiktok\\.com/@.*"), "Regex matcher must export to keywords");
  assert.ok(exportedWithGroups.blocked_keywords?.includes("*.clips.tv"), "Wildcard matcher must export to keywords");
  assert.ok(exportedWithGroups.blocked_keywords?.includes("gaming-stream"), "Word matcher must export to keywords");
  assert.ok(exportedWithGroups.blocked_keywords?.includes("twitch.tv/clips"), "Usage path matcher must export to keywords");
  assert.strictEqual(exportedWithGroups.blocked_keywords?.includes("reddit.com"), false, "Domain must never leak into blocked_keywords");
  assert.strictEqual(exportedWithGroups.blocked_keywords?.includes("disabled-kw"), false, "Disabled keyword must not export");

  // Time-mode group exported into PolicyScheduleRule with canonical 1=Sun..7=Sat Mon..Fri [2..6]
  const exportedTimeSched = Array.isArray(exportedWithGroups.schedules)
    ? exportedWithGroups.schedules.find((s) => s.id === "grp_time_1")
    : undefined;
  assert.ok(exportedTimeSched, "Time-mode group must export into schedules");
  assert.deepStrictEqual(exportedTimeSched!.selectedDays, [2, 3, 4, 5, 6]);
  assert.strictEqual(exportedTimeSched!.startMinute, 540);
  assert.strictEqual(exportedTimeSched!.endMinute, 1020);
  assert.strictEqual(exportedTimeSched!.recurrence, "WEEKLY");
  assert.deepStrictEqual(exportedTimeSched!.targetWebsites, ["news.ycombinator.com", "espn.com"]);

  // Full Layer 2 & Layer 3 passthrough preservation across applyPolicyPayload -> exportLocalPolicyPayload
  await set("settings", { ...(await get("settings")), groups: [] });
  const fullLayeredPayload: import("../src/lib/types").PolicyPayloadV2 = {
    schema_version: 2,
    schema_minor: 1,
    payload_version: "2.1",
    blocked_domains: ["isolated-domain.example"],
    blocked_keywords: ["isolated-keyword"],
    blocked_categories: ["gambling"],
    focus_mode: {
      strictness: 2,
      allow_early_stop: false,
      always_whitelisted_apps: ["com.whatsapp", "com.android.dialer"],
    },
    unified_rules: [
      { id: "ur-1", name: "Social Detox", mode: "USAGE", dailyLimitMinutes: 30, targets: ["com.instagram.android"] },
    ],
    always_on_shields: {
      antiUninstall: { enabled: true, lockLevel: "PIN" },
      nsfwShield: { enabled: true },
    },
    blocked_apps: ["com.zhiliaoapp.musically", "com.reddit.frontpage"],
    named_block_lists: {
      "Distracting Apps": ["com.twitter.android", "com.snapchat.android"],
    },
    launch_limits: [
      { id: "ll-1", packageName: "com.reddit.frontpage", maxLaunches: 5, timePeriod: "DAILY", dayOfWeek: null, isEnabled: true },
    ],
    screen_time_limits: [
      { id: "st-1", packageName: "com.youtube.android", limitMinutes: 45 },
    ],
    blocked_desktop_apps: ["steam.exe", "discord.exe"],
  };
  await applyPolicyPayload(fullLayeredPayload, "FORCE_REPLACE", "account");
  const roundTripFull = await exportLocalPolicyPayload();
  assert.deepStrictEqual(roundTripFull.blocked_domains, ["isolated-domain.example"]);
  assert.deepStrictEqual(roundTripFull.blocked_keywords, ["isolated-keyword"]);
  assert.deepStrictEqual(roundTripFull.unified_rules, fullLayeredPayload.unified_rules);
  assert.deepStrictEqual(roundTripFull.always_on_shields, fullLayeredPayload.always_on_shields);
  assert.deepStrictEqual(roundTripFull.blocked_apps, fullLayeredPayload.blocked_apps);
  assert.deepStrictEqual(roundTripFull.named_block_lists, fullLayeredPayload.named_block_lists);
  assert.deepStrictEqual(roundTripFull.launch_limits, fullLayeredPayload.launch_limits);
  assert.deepStrictEqual(roundTripFull.screen_time_limits, fullLayeredPayload.screen_time_limits);
  assert.deepStrictEqual(roundTripFull.focus_mode?.always_whitelisted_apps, ["com.whatsapp", "com.android.dialer"]);
  assert.deepStrictEqual(roundTripFull.blocked_desktop_apps, ["steam.exe", "discord.exe"]);

  // Verify blocked_domains vs blocked_keywords isolation inside evaluate()
  const isolatedSettings = await get("settings");
  const isolatedDomains = await get("blockedDomains");
  assert.strictEqual(
    evaluate(
      baseEvalInput("https://docs.example.org/notes/isolated-domain.example", isolatedSettings, {
        guardianDomains: isolatedDomains,
      }),
    ).blocked,
    false,
    "blocked_domains must NOT match unrelated URL path strings",
  );
  assert.strictEqual(
    evaluate(
      baseEvalInput("https://isolated-domain.example/home", isolatedSettings, {
        guardianDomains: isolatedDomains,
      }),
    ).blocked,
    true,
    "blocked_domains must block matching domain",
  );
  assert.strictEqual(
    evaluate(
      baseEvalInput("https://clean.example.org/articles/isolated-keyword", isolatedSettings, {
        guardianDomains: isolatedDomains,
      }),
    ).blocked,
    true,
    "blocked_keywords must block matching keyword in URL",
  );

  await set("settings", prevGroupsSettings);
  await set("blockedDomains", prevDomains);
  await set("guardianCustomDomains", prevGuardianDomains);

  // Test Standalone Network Gate
  const {
    fetchRemotePolicyPayload,
    pushLocalPolicyToCloud,
    pullCloudPolicy: testPullCloudPolicy,
    getCloudSyncStatus,
    checkDeviceQuota,
    generateExtensionPairingSession,
    resolvePairingConflictApplyRemote,
    resolvePairingConflictKeepExtension,
    MAX_PAIRED_DEVICES,
    ERR_DEVICE_LIMIT_REACHED,
  } = await import("../src/lib/cloudSync");
  const { verifyPassword, hashPassword } = await import("../src/lib/password");

  await set("settings", { ...(await get("settings")), accountMode: "standalone" });
  await set("isPairedWithConsole", false);
  await set("cloudAuthSession", null);

  const standaloneFetch = await fetchRemotePolicyPayload();
  assert.strictEqual(standaloneFetch.payload, null);
  assert.ok(standaloneFetch.error?.includes("Standalone Mode"));

  const standalonePush = await pushLocalPolicyToCloud();
  assert.strictEqual(standalonePush.success, false);
  assert.ok(standalonePush.message?.includes("Standalone Mode"));

  const standalonePull = await testPullCloudPolicy();
  assert.strictEqual(standalonePull, null);

  const status = await getCloudSyncStatus();
  assert.strictEqual(status.mode, "standalone");

  // -------------------------------------------------------------
  // Milestone 0.4.0 Step 2 Tests: Quota Gate, QR Session & Conflict Resolution
  // -------------------------------------------------------------
  console.log("Testing Milestone 0.4.0 Step 2 — 5-Device Quota Gate, QR Session & Conflict Resolution...");

  // 1. Password Verification (v3 PBKDF2 600k OWASP standard, legacy v3/v2 compatibility, and plaintext rejection)
  const hashedPass = await hashPassword("123456");
  assert.ok(hashedPass.startsWith("v3$600000$"), "hashPassword must emit v3$600000$ OWASP PBKDF2 format");
  assert.strictEqual(await verifyPassword("123456", hashedPass), true);
  assert.strictEqual(await verifyPassword("wrong", hashedPass), false);
  assert.strictEqual(await verifyPassword("plaintext123", "plaintext123"), false, "Plaintext stored secrets must be rejected");
  assert.strictEqual(await verifyPassword("123456", "v3$0$AAAA$AAAA"), false, "Zero-iteration v3 hash must be rejected");
  assert.strictEqual(await verifyPassword("123456", "v3$10000$$"), false, "Empty salt/hash must be rejected");
  // Verify legacy v2 hex hash remains supported
  const { hashWithSalt } = await import("../src/lib/password");
  const legacyHash = `v2$legacysalt$${await hashWithSalt("4321", "legacysalt")}`;
  assert.strictEqual(await verifyPassword("4321", legacyHash), true);

  // 1b. normalizeScheduleDays explicit zero-based vs one-based indexing (prevents Mon-Fri / Sun-Thu collision)
  assert.deepStrictEqual(
    normalizeScheduleDays([1, 2, 3, 4, 5], "zero-based").sort(),
    [1, 2, 3, 4, 5],
    "Explicit zero-based Mon-Fri [1..5] must stay JS Mon-Fri [1..5]",
  );
  assert.deepStrictEqual(
    normalizeScheduleDays([1, 2, 3, 4, 5], "one-based").sort(),
    [0, 1, 2, 3, 4],
    "Canonical one-based Sun-Thu [1..5] must map to JS Sun-Thu [0..4]",
  );

  // 1c. ECDSA License Verification must NEVER be bypassed by unauthenticated guardianIsPremium flag
  const { isPremium } = await import("../src/lib/license");
  await set("guardianIsPremium", true);
  await set("licenseKey", "");
  assert.strictEqual(await isPremium(), false, "guardianIsPremium=true without valid ECDSA key must NOT grant Pro");

  // 1d. Cross-platform Zero-Knowledge E2EE Engine (syncCrypto.ts)
  const {
    generateSalt,
    generateDek,
    deriveKek,
    wrapDek,
    unwrapDek,
    encryptRecord,
    decryptRecord,
    isEncryptedEnvelope,
    MIN_KDF_ITERATIONS,
  } = await import("../src/lib/syncCrypto");
  const salt = generateSalt();
  const dek = generateDek();
  const kek = await deriveKek("amni-e2ee-test-passphrase", salt, MIN_KDF_ITERATIONS);
  const wrappedDek = await wrapDek(dek, kek, "user-42");
  assert.strictEqual(isEncryptedEnvelope(wrappedDek), true);
  const unwrappedDek = await unwrapDek(wrappedDek, kek, "user-42");
  assert.deepStrictEqual(Array.from(unwrappedDek), Array.from(dek));

  let wrongAadRejected = false;
  try {
    await unwrapDek(wrappedDek, kek, "user-other");
  } catch {
    wrongAadRejected = true;
  }
  assert.strictEqual(wrongAadRejected, true, "unwrapDek must reject mismatched userId AAD");

  const sampleRecord = JSON.stringify({ schema_version: 2, blocked_domains: ["secret.example"] });
  const encryptedRec = await encryptRecord(sampleRecord, dek, "user-42", "default");
  assert.strictEqual(isEncryptedEnvelope(encryptedRec), true);
  assert.strictEqual(encryptedRec.includes("secret.example"), false, "Ciphertext must not leak plaintext");
  assert.strictEqual(await decryptRecord(encryptedRec, dek, "user-42", "default"), sampleRecord);

  // 2. Conflict Resolution: Apply Remote Rules (Option 1) + remote-apply loop guard + v2.1 round-trip
  const remotePolicyWithPin: import("../src/lib/types").PolicyPayloadV2 = {
    schema_version: 2,
    schema_minor: 1,
    payload_version: "2.1",
    blocked_domains: ["remotedomain.org"],
    blocked_keywords: ["remotekeyword"],
    unified_rules: [{ id: "u1", name: "Android Unified Rule" }],
    always_on_shields: { reels: { enabled: true } },
    screen_time_limits: [{ id: "st1", packageName: "com.example", limitMinutes: 30 }],
    global_daily_limit_minutes: 90,
    reel_blocker: { enabled: true, daily_limit_minutes: 15 },
    masterPinEnabled: true,
    masterPinHash: hashedPass,
  };
  const applyRes = await resolvePairingConflictApplyRemote(remotePolicyWithPin, false, {
    deviceId: "11111111-1111-4111-8111-111111111111",
    ownerId: "user-quota-123",
  });
  assert.strictEqual(applyRes.success, true);
  const updatedSettingsAfterRemote = await get("settings");
  assert.strictEqual(updatedSettingsAfterRemote.password, hashedPass);
  assert.deepStrictEqual(await get("blockedDomains"), ["remotedomain.org"]);
  assert.ok((await get("lastRemoteApplyTimestamp")) > 0, "applyPolicyPayload must record lastRemoteApplyTimestamp");
  const roundTripped = await exportLocalPolicyPayload();
  assert.strictEqual(roundTripped.schema_version, 2);
  assert.strictEqual(roundTripped.payload_version, "2.1");
  assert.strictEqual(roundTripped.global_daily_limit_minutes, 90, "Global daily limit must stay separate from reel limit");
  assert.strictEqual(roundTripped.reel_blocker?.daily_limit_minutes, 15);
  assert.strictEqual(roundTripped.daily_limit_minutes, undefined, "Deprecated conflated daily_limit_minutes must not be emitted");
  assert.strictEqual(roundTripped.unified_rules?.length, 1);

  // 3. Conflict Resolution: Keep Extension Rules (Option 2) + Authenticated Pairing RPCs + 2/10-Device Quota Gate
  assert.strictEqual(MAX_PAIRED_DEVICES, 2);
  assert.strictEqual(ERR_DEVICE_LIMIT_REACHED, "ERR_DEVICE_LIMIT_REACHED");

  // Seed an authenticated session (anon access to devices & RPCs is forbidden)
  await set("cloudAuthSession", {
    accessToken: "mock-jwt-token",
    refreshToken: "mock-refresh-token",
    userId: "user-quota-123",
    email: "tester@amnishield.com",
    expiresAt: Date.now() + 3600_000,
  });

  // Mock fetch to simulate Supabase REST & RPC endpoints cleanly without mutating live DB
  const originalFetch = globalThis.fetch;
  let lastSyncRecordCiphertext = "";
  let returnForceSyncRecord = false;
  const encryptedForceRec = await encryptRecord(
    JSON.stringify({
      schema_version: 2,
      apply_mode: "FORCE_REPLACE",
      blocked_domains: ["forced-by-remote.com"],
    }),
    dek,
    "user-quota-123",
    "global",
  );
  try {
    const mockDevicesList = [
      { id: "dev-1", platform: "android", pairing_token: null },
      { id: "dev-2", platform: "extension", pairing_token: null },
    ];

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr = String(input);
      const method = (init?.method || "GET").toUpperCase();
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization || "";
      if (urlStr.includes("/rest/v1/rpc/create_pairing_session")) {
        assert.strictEqual(authHeader, "Bearer mock-jwt-token", "create_pairing_session must use user JWT");
        return new Response(
          JSON.stringify([
            {
              device_id: "22222222-2222-4222-8222-222222222222",
              pairing_token: "654321",
              expires_at: new Date(Date.now() + 600_000).toISOString(),
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr.includes("/rest/v1/rpc/claim_pairing_token")) {
        assert.strictEqual(authHeader, "Bearer mock-jwt-token", "claim_pairing_token must use user JWT");
        return new Response(
          JSON.stringify([
            {
              device_id: "33333333-3333-4333-8333-333333333333",
              owner_id: "user-quota-123",
              is_managed: false,
              policy_payload: { schema_version: 2, apply_mode: "FORCE_REPLACE", blocked_domains: ["console-enforced.com"] },
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr.includes("/rest/v1/profiles") && method === "GET") {
        return new Response(JSON.stringify([{ id: "user-quota-123", is_premium: false, workspace_mode: "unified" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (urlStr.includes("/rest/v1/sync_records") && method === "GET") {
        const rows = returnForceSyncRecord
          ? [{ record_key: "global", version: 9999, ciphertext: encryptedForceRec }]
          : [];
        return new Response(JSON.stringify(rows), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (urlStr.includes("/rest/v1/sync_records") && method === "POST") {
        const parsed = JSON.parse(String(init?.body || "[]"));
        lastSyncRecordCiphertext = parsed[0]?.ciphertext || "";
        return new Response(null, { status: 201 });
      }
      if (urlStr.includes("/rest/v1/devices")) {
        assert.strictEqual(authHeader, "Bearer mock-jwt-token", "devices queries must never use anon key bearer");
        if (method === "GET") {
          if (urlStr.includes("apply-mode-force-dev")) {
            return new Response(
              JSON.stringify([
                {
                  id: "apply-mode-force-dev",
                  owner_id: "user-quota-123",
                  is_managed: true,
                  policy_payload: {
                    schema_version: 2,
                    apply_mode: "FORCE_REPLACE",
                    blocked_domains: ["forced-by-remote.com"],
                  },
                },
              ]),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (urlStr.includes("user-under-limit")) {
            return new Response(JSON.stringify([mockDevicesList[0]]), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response(JSON.stringify(mockDevicesList), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(null, { status: 204 });
      }
      return originalFetch(input, init);
    };

    // Unlock DEK and verify pushLocalPolicyToCloud writes AES-GCM ciphertext ("v1:...") to sync_records
    const { encodeBase64 } = await import("../src/lib/syncCrypto");
    await set("syncVaultDekB64", encodeBase64(dek));
    const keepRes = await resolvePairingConflictKeepExtension(false, {
      deviceId: "11111111-1111-4111-8111-111111111111",
    });
    assert.strictEqual(keepRes.success, true);
    assert.strictEqual(
      isEncryptedEnvelope(lastSyncRecordCiphertext),
      true,
      "sync_records upload MUST be encrypted v1 AES-256-GCM envelope",
    );

    // Mode 2 pairing session via RPC
    const session = await generateExtensionPairingSession();
    assert.strictEqual(session.pin, "654321");
    assert.strictEqual(session.deviceId, "22222222-2222-4222-8222-222222222222");
    assert.ok(session.qrUrl.includes(`token=${session.pin}`));
    assert.ok(session.qrUrl.includes("source=extension"));
    assert.ok(session.qrSvg.includes("<svg"), "QR code must be an inline local SVG");
    assert.ok(session.qrDataUrl.startsWith("data:image/png;base64,"), "QR DataURL must be local PNG data URL");

    // Mode 1 claim pairing PIN via RPC
    const { claimConsolePairingPin, pullAndApplyCloudPolicy } = await import("../src/lib/cloudSync");
    const claimRes = await claimConsolePairingPin("654321", "My Browser");
    assert.strictEqual(claimRes.success, true);
    assert.strictEqual(claimRes.deviceId, "33333333-3333-4333-8333-333333333333");
    assert.strictEqual(claimRes.requiresResolution, true);

    // Background pullCloudPolicy honors remote apply_mode === "FORCE_REPLACE" by deferring to conflict prompt + snapshot
    returnForceSyncRecord = true;
    await set("cloudDeviceId", "apply-mode-force-dev");
    await set("blockedDomains", ["keep-local-until-confirmed.com"]);
    await set("pendingRemotePolicyConflict", null);
    await testPullCloudPolicy();
    returnForceSyncRecord = false;
    assert.deepStrictEqual(
      await get("blockedDomains"),
      ["keep-local-until-confirmed.com"],
      "Background pull must NOT silently overwrite local domains when remote apply_mode is FORCE_REPLACE",
    );
    const pendingConflict = await get("pendingRemotePolicyConflict");
    assert.ok(pendingConflict && pendingConflict.payload.blocked_domains?.includes("forced-by-remote.com"));

    // Offline FORCE_REPLACE must fail closed without overwriting from cachedPolicyPayload
    await set("cloudAuthSession", null);
    await set("isPairedWithConsole", true);
    await set("cachedPolicyPayload", { schema_version: 2, blocked_domains: [] });
    const offlineForce = await pullAndApplyCloudPolicy("FORCE_REPLACE");
    assert.strictEqual(offlineForce.success, false, "Offline FORCE_REPLACE must fail closed");
    assert.deepStrictEqual(await get("blockedDomains"), ["keep-local-until-confirmed.com"]);

    // Restore auth session for quota checks
    await set("cloudAuthSession", {
      accessToken: "mock-jwt-token",
      refreshToken: "mock-refresh-token",
      userId: "user-quota-123",
      email: "tester@amnishield.com",
      expiresAt: Date.now() + 3600_000,
    });

    // New device attempted pairing when 2/2 Free devices are active -> MUST BE REJECTED
    const quotaNew = await checkDeviceQuota("user-quota-123", "new-device-id", "mock-jwt-token");
    assert.strictEqual(quotaNew.allowed, false, "2/2 active Free devices must reject new device");
    assert.strictEqual(quotaNew.activeCount, 2);
    assert.ok(quotaNew.message?.includes("Device limit reached (2/2 active devices)"));

    // Existing device re-pairing -> MUST BE ALLOWED (Idempotent)
    const quotaExisting = await checkDeviceQuota("user-quota-123", "dev-2", "mock-jwt-token");
    assert.strictEqual(quotaExisting.allowed, true, "Existing device ID must allow re-pairing (idempotency)");
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log("Testing Android extension_web_package, MERGE snapshot & Standalone session lockdown...");
  const {
    applyPolicyPayload: applyExtPkgPayload,
    exportLocalPolicyPayload: exportExtPkgPayload,
    getPreSyncRuleSnapshot: getExtPkgSnapshot,
    fetchRemotePolicyPayload: fetchInStandalone,
    pushLocalPolicyToCloud: pushInStandalone,
    syncBidirectional: syncInStandalone,
  } = await import("../src/lib/cloudSync");
  const { pollDualSync } = await import("../src/lib/guardianSync");

  await set("preSyncSnapshot", null);
  await set("settings", {
    ...(await get("settings")),
    accountMode: "cloud_sync",
    blockedKeywords: [],
    policySchedules: [],
    extensionWebPackage: undefined,
  });
  await set("blockedDomains", ["local-keep.com"]);

  const androidPayload = {
    schema_version: 2,
    schema_minor: 1,
    payload_version: "2.1",
    blocked_apps: ["com.instagram.android"],
    blocked_desktop_apps: ["steam.exe"],
    unified_rules: [{ id: "u1", name: "Study Focus", blockedApps: ["com.instagram.android"] }],
    extension_web_package: {
      always_on_domains: ["always-android.com"],
      always_on_keywords: ["spoiler-kw"],
      schedules: [],
      unified_web_rules: [
        {
          id: "u1",
          name: "Study Focus",
          enabled: true,
          blocked_domains: ["reddit.com"],
          blocked_keywords: ["gaming-stream"],
          weekly_schedules: [
            { id: "ws1", daysOfWeek: [2, 3, 4, 5, 6], startTimeMinutes: 9 * 60, endMinute: 17 * 60 } as any,
          ].map((s) => ({ ...s, endTimeMinutes: 17 * 60 })),
        },
      ],
    },
  };

  const mergeRes = await applyExtPkgPayload(androidPayload, "MERGE", "account");
  assert.strictEqual(mergeRes.success, true);
  assert.ok((await getPreSyncRuleSnapshot()) !== null, "MERGE must save pre-sync snapshot");
  const mergedDomains = await get("blockedDomains");
  assert.ok(mergedDomains.includes("local-keep.com") && mergedDomains.includes("always-android.com"));
  const mergedSettings = await get("settings");
  assert.ok((mergedSettings.blockedKeywords ?? []).includes("spoiler-kw"));
  assert.strictEqual(mergedSettings.extensionWebPackage?.unified_web_rules?.length, 1);

  // Active during Monday (weekday=1) 10:00 (600m), inactive at 20:00 (1200m)
  const duringStudy = evaluate({
    location: { domain: "reddit.com", path: "/" },
    settings: mergedSettings,
    focus: null,
    todayUsage: {},
    weekday: 1,
    nowMinutes: 600,
    now: 0,
    grants: {},
    proceeds: {},
  });
  assert.strictEqual(duringStudy.blocked, true, "unified_web_rules domain must block during active schedule");

  const afterStudy = evaluate({
    location: { domain: "reddit.com", path: "/" },
    settings: mergedSettings,
    focus: null,
    todayUsage: {},
    weekday: 1,
    nowMinutes: 1200,
    now: 0,
    grants: {},
    proceeds: {},
  });
  assert.strictEqual(afterStudy.blocked, false, "unified_web_rules domain must allow outside schedule");

  const exportedBack = await exportExtPkgPayload();
  assert.deepStrictEqual(exportedBack.blocked_apps, ["com.instagram.android"]);
  assert.deepStrictEqual(exportedBack.blocked_desktop_apps, ["steam.exe"]);
  assert.ok(exportedBack.extension_web_package?.unified_web_rules?.length === 1);

  // Standalone mode must block all cloud calls even when a session is still stored
  // (disable local daemon polling so a running desktop Guardian on 127.0.0.1:48192 does not mask cloud lockdown)
  await set("settings", { ...(await get("settings")), accountMode: "standalone", syncRulesEnabled: false });
  await set("isPairedWithConsole", true);
  assert.strictEqual((await fetchInStandalone()).payload, null);
  assert.strictEqual((await pushInStandalone()).success, false);
  assert.strictEqual((await syncInStandalone()).success, false);
  assert.strictEqual(await pollDualSync(), null);
})();

console.log("Alhamdulillah - All Content Blocker, Safe Search & PolicyPayload v2 tests passed successfully!");
