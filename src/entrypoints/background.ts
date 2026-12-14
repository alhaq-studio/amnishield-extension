import { defineBackground, browser } from "#imports";
import { get, watch } from "../lib/storage";
import { todayKey, nowMinutes } from "../lib/time";
import { parseLocation, type SiteLocation } from "../lib/url";
import type { BlockDecision, FocusSession } from "../lib/types";
import type { ContentMessage } from "../lib/messages";
import { sendToTab } from "../lib/messages";
import { evaluate, PASS } from "../core/blocker";
import { activeSession, endSession } from "../core/focus";
import { clearOnOpenGrants, pruneGrants, recordProceed } from "../core/grants";
import { persist, startTracking, stopTracking, setWindowFocused, setPageVisible } from "../core/usage";
import { clearGuardianCache, pollGuardianStatus, pollDualSync } from "../lib/guardianSync";
import { getSafeSearchRedirect } from "../lib/safeSearch";

let focusedTabId: number | null = null;
let dnrSyncInFlight: Promise<void> | null = null;
let dnrSyncPending = false;

async function syncDeclarativeNetRequestRules(): Promise<void> {
  if (!browser.declarativeNetRequest) return;
  if (dnrSyncInFlight) {
    dnrSyncPending = true;
    await dnrSyncInFlight;
    return;
  }

  dnrSyncInFlight = (async () => {
    do {
      dnrSyncPending = false;
      try {
        const [settings, guardianDomains, guardianCustomDomains, blockedDomains] = await Promise.all([
          get("settings"),
          get("guardianDomains"),
          get("guardianCustomDomains"),
          get("blockedDomains"),
        ]);
        const domainsToBlock = new Set<string>();
        const lists =
          settings.syncRulesEnabled !== false
            ? [guardianDomains, guardianCustomDomains, blockedDomains]
            : [blockedDomains];

        for (const list of lists) {
          if (Array.isArray(list) && list.length > 0) {
            for (const d of list) {
              if (typeof d !== "string") continue;
              const clean = d
                .toLowerCase()
                .trim()
                .replace(/^https?:\/\//, "")
                .replace(/^www\./, "")
                .split(/[/?#:\s]/)[0];
              if (
                clean &&
                clean.length <= 253 &&
                clean.includes(".") &&
                /^[a-z0-9.-]+$/.test(clean) &&
                !clean.startsWith(".") &&
                !clean.endsWith(".") &&
                !clean.includes("..")
              ) {
                domainsToBlock.add(clean);
              }
            }
          }
        }

        const existingRules = await browser.declarativeNetRequest.getDynamicRules();
        const removeRuleIds = existingRules.map((r) => r.id);

        const domainsList = Array.from(domainsToBlock).slice(0, 5000);
        const addRules: chrome.declarativeNetRequest.Rule[] = domainsList.map((domain, idx) => ({
          id: idx + 1,
          priority: 100,
          action: {
            type: "redirect" as chrome.declarativeNetRequest.RuleActionType,
            redirect: {
              url: browser.runtime.getURL(`/options.html#/blocked?domain=${encodeURIComponent(domain)}`),
            },
          },
          condition: {
            requestDomains: [domain],
            resourceTypes: ["main_frame" as chrome.declarativeNetRequest.ResourceType],
          },
        }));

        // Sub-page URL-filter rules (e.g. "youtube.com/shorts") from blockedKeywords & enabled on-open groups
        const subPagePatterns = new Set<string>();
        const rawSubCandidates: string[] = [
          ...(settings.blockedKeywords ?? []),
          ...(settings.groups ?? [])
            .filter((g) => g.enabled && g.mode === "on-open")
            .flatMap((g) => g.matchers ?? []),
        ];
        for (const raw of rawSubCandidates) {
          if (typeof raw !== "string") continue;
          const p = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
          if (!p || p.startsWith("/") || p.startsWith("r:") || p.includes("*") || p.includes("?")) continue;
          const slashIdx = p.indexOf("/");
          if (slashIdx <= 0) continue;
          const host = p.slice(0, slashIdx);
          const subPath = p.slice(slashIdx);
          if (
            host.includes(".") &&
            /^[a-z0-9.-]+$/.test(host) &&
            !domainsToBlock.has(host) &&
            subPath.length > 1
          ) {
            subPagePatterns.add(`${host}${subPath}`);
          }
        }

        const remainingSlots = Math.max(0, 5000 - addRules.length);
        let nextRuleId = addRules.length + 1;
        for (const subPat of Array.from(subPagePatterns).slice(0, remainingSlots)) {
          addRules.push({
            id: nextRuleId++,
            priority: 100,
            action: {
              type: "redirect" as chrome.declarativeNetRequest.RuleActionType,
              redirect: {
                url: browser.runtime.getURL(`/options.html#/blocked?domain=${encodeURIComponent(subPat)}`),
              },
            },
            condition: {
              urlFilter: `||${subPat}`,
              resourceTypes: ["main_frame" as chrome.declarativeNetRequest.ResourceType],
            },
          });
        }

        await browser.declarativeNetRequest.updateDynamicRules({
          removeRuleIds,
          addRules,
        });
      } catch (e) {
        console.warn("declarativeNetRequest rule sync error:", e);
      }
    } while (dnrSyncPending);
  })().finally(() => {
    dnrSyncInFlight = null;
  });

  await dnrSyncInFlight;
}

async function decide(location: SiteLocation): Promise<BlockDecision> {
  const [
    settings,
    usage,
    grants,
    proceeds,
    focus,
    guardianDomains,
    guardianCustomDomains,
    blockedDomains,
    socialPackActive,
  ] = await Promise.all([
    get("settings"),
    get("usage"),
    get("grants"),
    get("proceeds"),
    activeSession(),
    get("guardianDomains"),
    get("guardianCustomDomains"),
    get("blockedDomains"),
    get("socialPackActive"),
  ]);
  const now = new Date();
  const useGuardian = settings.syncRulesEnabled !== false;
  const allGuardian = useGuardian
    ? [...(guardianDomains ?? []), ...(guardianCustomDomains ?? []), ...(blockedDomains ?? [])]
    : [...(blockedDomains ?? [])];
  return evaluate({
    location,
    settings,
    focus,
    todayUsage: usage[todayKey()] ?? {},
    weekday: now.getDay(),
    nowMinutes: nowMinutes(now),
    now: now.getTime(),
    grants,
    proceeds,
    guardianDomains: allGuardian,
    socialPackActive: useGuardian ? Boolean(socialPackActive) : false,
  });
}

async function evaluateTab(tabId: number, url: string | undefined, makeActive: boolean): Promise<void> {
  if (!url) {
    if (makeActive) stopTracking();
    sendToTab(tabId, { type: "evaluate", decision: PASS });
    return;
  }

  // Check Safe Search redirect first
  const settings = await get("settings");
  if (settings.safeSearchEnabled) {
    const redirectUrl = getSafeSearchRedirect(url, true);
    if (redirectUrl && redirectUrl !== url) {
      await browser.tabs.update(tabId, { url: redirectUrl }).catch(() => {});
      return;
    }
  }

  const location = parseLocation(url);
  if (!location) {
    if (makeActive) stopTracking();
    sendToTab(tabId, { type: "evaluate", decision: PASS });
    return;
  }
  const decision = await decide(location);

  sendToTab(tabId, { type: "evaluate", decision });

  if (makeActive) {
    if (decision.blocked) stopTracking();
    else startTracking(tabId, location);
  }
}

async function evaluateFocused(): Promise<void> {
  if (focusedTabId == null) {
    try {
      const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab?.id == null) return;
      focusedTabId = tab.id;
    } catch {
      return;
    }
  }
  try {
    const tab = await browser.tabs.get(focusedTabId);
    await evaluateTab(focusedTabId, tab.url, true);
  } catch {
    focusedTabId = null;
  }
}

async function evaluateAllTabs(): Promise<void> {
  try {
    const tabs = await browser.tabs.query({});
    await Promise.all(
      tabs.map((tab) =>
        tab.id != null ? evaluateTab(tab.id, tab.url, tab.id === focusedTabId).catch(() => {}) : Promise.resolve(),
      ),
    );
  } catch {
    // Tab query may fail if window closes concurrently
  }
}

function scheduleFocusEnd(focus: FocusSession | null): void {
  void browser.alarms.clear("focus-end").catch(() => {});
  if (focus) browser.alarms.create("focus-end", { when: focus.endsAt });
}

function scheduleGrantEnd(grants: Record<string, number>): void {
  void browser.alarms.clear("grant-end").catch(() => {});
  const now = Date.now();
  const upcoming = Object.values(grants).filter((until) => until > now);
  if (upcoming.length > 0) browser.alarms.create("grant-end", { when: Math.min(...upcoming) });
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === "install") {
      void browser.tabs.create({ url: browser.runtime.getURL("/options.html#tour") }).catch(() => {});
    }
  });

  browser.alarms.create("tick", { periodInMinutes: 0.5 });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "tick") {
      void persist().catch(() => {});
      void evaluateFocused().catch(() => {});
      void pollDualSync()
        .then(() => syncDeclarativeNetRequestRules())
        .catch(() => {});
    } else if (alarm.name === "focus-end") {
      void activeSession().then(() => evaluateAllTabs()).catch(() => {});
    } else if (alarm.name === "grant-end") {
      void pruneGrants().then(() => evaluateAllTabs()).catch(() => {});
    }
  });

  void activeSession().then(scheduleFocusEnd).catch(() => {});
  void get("grants").then(scheduleGrantEnd).catch(() => {});
  void pollDualSync().then(() => syncDeclarativeNetRequestRules()).catch(() => {});

  watch(async (changed) => {
    if ("focus" in changed) {
      scheduleFocusEnd(changed.focus ?? null);
      void evaluateAllTabs().catch(() => {});
    }
    if ("settings" in changed || "socialPackActive" in changed) {
      if ("settings" in changed && changed.settings?.syncRulesEnabled === false) {
        await clearGuardianCache();
      }
      void evaluateAllTabs().catch(() => {});
      void syncDeclarativeNetRequestRules().catch(() => {});
    }
    if ("guardianDomains" in changed || "guardianCustomDomains" in changed || "blockedDomains" in changed) {
      void evaluateAllTabs().catch(() => {});
      void syncDeclarativeNetRequestRules().catch(() => {});
      if ("blockedDomains" in changed && Array.isArray(changed.blockedDomains)) {
        const domains = changed.blockedDomains;
        const [currentSettings, lastRemoteApplyTs] = await Promise.all([
          get("settings"),
          get("lastRemoteApplyTimestamp"),
        ]);
        // Break remote-apply -> storage-watch -> push feedback loop
        const isEchoFromRemoteApply =
          typeof lastRemoteApplyTs === "number" && Date.now() - lastRemoteApplyTs < 4000;
        if (currentSettings.syncRulesEnabled !== false && !isEchoFromRemoteApply) {
          import("../lib/guardianSync").then(({ postUpdateDomainsToGuardian }) => {
            void postUpdateDomainsToGuardian(domains);
          });
        }
      }
    }
    if ("grants" in changed) scheduleGrantEnd(changed.grants ?? {});
  });

  browser.tabs.onActivated.addListener(({ tabId }) => {
    focusedTabId = tabId;
    void browser.tabs
      .get(tabId)
      .then((tab) => evaluateTab(tabId, tab.url, true))
      .catch(() => {});
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url) {
      const location = parseLocation(changeInfo.url);
      if (location) {
        void clearOnOpenGrants(location)
          .then(() => evaluateTab(tabId, tab.url, tabId === focusedTabId))
          .catch(() => {});
        return;
      }
    }
    if (changeInfo.status === "complete") {
      void evaluateTab(tabId, tab.url, tabId === focusedTabId).catch(() => {});
    }
  });

  browser.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === browser.windows.WINDOW_ID_NONE) {
      setWindowFocused(false);
      return;
    }
    setWindowFocused(true);
    void browser.tabs
      .query({ active: true, windowId })
      .then((tabs) => {
        const tab = tabs[0];
        if (tab?.id != null) {
          focusedTabId = tab.id;
          return evaluateTab(tab.id, tab.url, true);
        }
        return undefined;
      })
      .catch(() => {});
  });

  browser.webNavigation.onBeforeNavigate.addListener(async (details) => {
    if (details.frameId !== 0) return;
    try {
      const settings = await get("settings");
      if (settings.syncRulesEnabled !== false) {
        await pollGuardianStatus();
      }
      await syncDeclarativeNetRequestRules();
      await evaluateTab(details.tabId, details.url, details.tabId === focusedTabId);
    } catch {}
  });

  browser.runtime.onMessage.addListener((message: ContentMessage, sender, sendResponse) => {
    const tabId = sender.tab?.id;
    if (message.type === "visibility") {
      if (tabId != null && tabId === focusedTabId) setPageVisible(message.visible);
      return;
    }
    if (message.type === "navigated") {
      if (tabId != null) {
        const location = parseLocation(message.url);
        const after = location ? clearOnOpenGrants(location) : Promise.resolve();
        void after.then(() => evaluateTab(tabId, message.url, tabId === focusedTabId)).catch(() => {});
      }
      return;
    }
    if (message.type === "endFocus") {
      void endSession().catch(() => {});
      return;
    }
    if (message.type === "proceed") {
      void recordProceed(message.groupId, message.minutes)
        .then(() => {
          if (tabId != null) void evaluateTab(tabId, sender.tab?.url, tabId === focusedTabId).catch(() => {});
          sendResponse(true);
        })
        .catch(() => {
          try {
            sendResponse(false);
          } catch {}
        });
      return true;
    }
  });
});
