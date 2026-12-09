import assert from "assert";
import { testHooks } from "./mock-imports";
import { DEFAULT_SETTINGS, get, set } from "../src/lib/storage";
import "../src/entrypoints/background";

async function flushMicrotasks(ms = 30): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function runBackgroundAdversarialTests(): Promise<void> {
  console.log("Bismillah - Running Background & DNR Adversarial Tests...");

  const unhandledRejections: unknown[] = [];
  const onUnhandled = (err: unknown) => {
    unhandledRejections.push(err);
  };
  process.on("unhandledRejection", onUnhandled);

  const originalFetch = globalThis.fetch;
  try {
    testHooks.resetMocks();
    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "standalone",
      syncRulesEnabled: false,
      safeSearchEnabled: true,
      adultContentEnabled: false,
    });

    // Boot background listeners cleanly
    testHooks.bootBackground();
    await flushMicrotasks();

    // 1. onInstalled: install creates tour tab, update does not, rejected tabs.create does not throw
    testHooks.emitInstalled("update");
    assert.strictEqual(testHooks.createdTabs.length, 0);
    testHooks.emitInstalled("install");
    assert.strictEqual(testHooks.createdTabs.length, 1);
    assert.ok(testHooks.createdTabs[0]!.url.includes("/options.html#tour"));

    testHooks.tabsCreateBehavior = async () => {
      throw new Error("Navigation rejected.");
    };
    testHooks.emitInstalled("install");
    await flushMicrotasks();
    testHooks.tabsCreateBehavior = null;

    // 2. Safe Search navigation rejection (Error: Navigation rejected.) in evaluateTab / tabs.update
    testHooks.setTabs([{ id: 101, url: "https://www.google.com/search?q=islam", active: true, windowId: 1 }]);
    testHooks.tabsUpdateBehavior = async () => {
      throw new Error("Navigation rejected.");
    };
    testHooks.emitTabUpdated(
      101,
      { url: "https://www.google.com/search?q=islam" },
      { id: 101, url: "https://www.google.com/search?q=islam", active: true, windowId: 1 },
    );
    await testHooks.emitBeforeNavigate({
      frameId: 0,
      tabId: 101,
      url: "https://www.google.com/search?q=islam",
    });
    await flushMicrotasks();
    testHooks.tabsUpdateBehavior = null;

    // 3. Closed tab races across tabs.get, tabs.sendMessage, tabs.query, alarms, windows, and runtime.onMessage
    testHooks.emitTabActivated(9999); // missing tab -> tabs.get rejects
    testHooks.emitWindowFocusChanged(777); // empty query result
    testHooks.tabsQueryBehavior = async () => {
      throw new Error("Window closed mid-query");
    };
    testHooks.emitWindowFocusChanged(778);
    testHooks.emitAlarm("focus-end");
    testHooks.emitAlarm("grant-end");
    testHooks.emitAlarm("tick");
    await flushMicrotasks();
    testHooks.tabsQueryBehavior = null;

    // Closed tab during sendMessage when evaluating a blocked URL
    testHooks.setTabs([{ id: 202, url: "https://example.com", active: true, windowId: 1 }]);
    await set("blockedDomains", ["blocked-race.example"]);
    testHooks.tabsSendMessageBehavior = async () => {
      throw new Error("Could not establish connection. Receiving end does not exist.");
    };
    testHooks.emitTabUpdated(
      202,
      { status: "complete" },
      { id: 202, url: "https://blocked-race.example/feed", active: true, windowId: 1 },
    );
    await flushMicrotasks();
    testHooks.tabsSendMessageBehavior = null;

    // Closed tab during runtime.onMessage "proceed" must still invoke sendResponse(true)
    let proceedAck: unknown = null;
    const isAsync = testHooks.emitRuntimeMessage(
      { type: "proceed", groupId: "grp-1", domain: "example.com", minutes: 5 },
      { tab: { id: 404, url: "https://example.com" } },
      (res) => {
        proceedAck = res;
      },
    );
    assert.strictEqual(isAsync, true);
    await flushMicrotasks();
    assert.strictEqual(proceedAck, true);

    // 4. DNR 5,000-rule limit & malformed/corrupt domain sanitization
    testHooks.setDynamicRules([
      { id: 9001, priority: 100, action: {}, condition: {} },
      { id: 9002, priority: 100, action: {}, condition: {} },
    ]);
    testHooks.updateDynamicRulesCalls = [];

    const massiveAndDirtyDomains: any[] = [
      "https://www.sanitized.example:8443/path?x=1#frag",
      "bad space.example",
      "evil..example",
      ".leading.example",
      "trailing.example.",
      "localhost",
      "javascript:alert(1)",
      "",
      null,
      123,
      ...Array.from({ length: 5200 }, (_, i) => `dnr-${i}.example`),
    ];
    await set("lastRemoteApplyTimestamp", Date.now());
    await set("blockedDomains", massiveAndDirtyDomains);
    await flushMicrotasks(60);

    const lastDnrCall = testHooks.updateDynamicRulesCalls[testHooks.updateDynamicRulesCalls.length - 1];
    assert.ok(lastDnrCall, "syncDeclarativeNetRequestRules must invoke updateDynamicRules");
    assert.deepStrictEqual(lastDnrCall.removeRuleIds, [9001, 9002]);
    assert.strictEqual(lastDnrCall.addRules?.length, 5000, "DNR dynamic rules must be capped at 5,000");
    assert.strictEqual(lastDnrCall.addRules?.[0]?.id, 1);
    assert.strictEqual(lastDnrCall.addRules?.[4999]?.id, 5000);

    const addedDomains = new Set(
      (lastDnrCall.addRules ?? []).flatMap((r) => (r.condition?.requestDomains as string[]) ?? []),
    );
    assert.strictEqual(addedDomains.has("sanitized.example"), true, "Valid URL with port/path/query must sanitize");
    for (const invalid of ["bad space.example", "evil..example", ".leading.example", "trailing.example.", "localhost", "javascript:alert(1)"]) {
      assert.strictEqual(addedDomains.has(invalid), false, `Malformed domain must be rejected: ${invalid}`);
    }

    // 5. Remote-apply echo guard vs local domain push
    let guardianPostCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      if (String(input).includes("127.0.0.1:48192/update-domains")) {
        guardianPostCount++;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    }) as typeof fetch;

    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "standalone",
      syncRulesEnabled: true,
    });
    // Within 4s of lastRemoteApplyTimestamp -> MUST suppress echo back to Guardian/Cloud
    await set("lastRemoteApplyTimestamp", Date.now());
    await set("blockedDomains", ["echo-suppressed.example"]);
    await flushMicrotasks(50);
    assert.strictEqual(guardianPostCount, 0, "Recent remote-apply must suppress storage-watch push echo");

    // Older than 4s -> MUST push local domain change
    await set("lastRemoteApplyTimestamp", Date.now() - 10_000);
    await set("blockedDomains", ["local-user-added.example"]);
    await flushMicrotasks(50);
    assert.strictEqual(guardianPostCount, 1, "Local domain edit outside echo window must sync to Guardian");

    // 6. Guardian social pack & custom domain removal must cleanly purge DNR rules and storage cache
    let mockGuardianPayload = {
      status: "online",
      focus_mode_active: true,
      adult_pack_active: false,
      social_pack_active: true,
      custom_domains: ["custom-temp.example"],
      banned_domains: ["facebook.com", "instagram.com", "custom-temp.example"],
    };
    globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      if (String(input).includes("127.0.0.1:48192/status")) {
        return new Response(JSON.stringify(mockGuardianPayload), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as typeof fetch;

    await set("blockedDomains", []);
    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "standalone",
      syncRulesEnabled: true,
    });
    testHooks.updateDynamicRulesCalls = [];
    testHooks.emitAlarm("tick");
    await flushMicrotasks(60);

    let dnrCall = testHooks.updateDynamicRulesCalls[testHooks.updateDynamicRulesCalls.length - 1];
    assert.ok(dnrCall, "Tick must sync DNR rules");
    let dnrDomains = new Set((dnrCall.addRules ?? []).flatMap((r) => (r.condition?.requestDomains as string[]) ?? []));
    assert.strictEqual(dnrDomains.has("facebook.com"), true);
    assert.strictEqual(dnrDomains.has("custom-temp.example"), true);

    // Now disable social pack and remove custom domain in Guardian
    mockGuardianPayload = {
      status: "online",
      focus_mode_active: true,
      adult_pack_active: false,
      social_pack_active: false,
      custom_domains: [],
      banned_domains: [],
    };
    testHooks.setDynamicRules(dnrCall.addRules ?? []);
    testHooks.updateDynamicRulesCalls = [];
    testHooks.emitAlarm("tick");
    await flushMicrotasks(60);

    dnrCall = testHooks.updateDynamicRulesCalls[testHooks.updateDynamicRulesCalls.length - 1];
    assert.ok(dnrCall, "Tick after pack/domain removal must update DNR rules");
    assert.strictEqual(testHooks.getDynamicRules().length, 0, "Zero DNR rules must remain after cleanup");
    const removedAny = testHooks.updateDynamicRulesCalls.some((c) => (c.removeRuleIds ?? []).length === 3);
    assert.strictEqual(removedAny, true, "All 3 old DNR rules must be removed");
    assert.strictEqual(await get("socialPackActive"), false);
    assert.deepStrictEqual(await get("guardianCustomDomains"), []);
    assert.deepStrictEqual(await get("guardianDomains"), []);

    assert.strictEqual(
      unhandledRejections.length,
      0,
      `Expected 0 unhandled rejections, got: ${unhandledRejections.map(String).join("; ")}`,
    );
  } finally {
    process.off("unhandledRejection", onUnhandled);
    globalThis.fetch = originalFetch;
  }

  console.log("Alhamdulillah - All Background & DNR Adversarial tests passed successfully!");
}

runBackgroundAdversarialTests().catch((err) => {
  console.error("[FAIL] Background & DNR Adversarial tests failed:", err);
  process.exit(1);
});
