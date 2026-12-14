import assert from "assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { browser } from "#imports";
import {
  clampKdfIterations,
  decodeBase64,
  decryptRecord,
  deriveKek,
  encodeBase64,
  encryptRecord,
  generateDek,
  generateSalt,
  isEncryptedEnvelope,
  MAX_KDF_ITERATIONS,
  MIN_KDF_ITERATIONS,
  unwrapDek,
  wrapDek,
} from "../src/lib/syncCrypto";
import {
  hashPassword,
  hashSecurityAnswer,
  timingSafeEqual,
  verifyPassword,
  verifySecurityAnswer,
} from "../src/lib/password";
import { activateLicenseKey, isPremium, verifyLicense, type LicensePayload } from "../src/lib/license";
import {
  evaluate,
  isPolicyScheduleActive,
  isShortFormVideoLocation,
  normalizeScheduleDays,
} from "../src/core/blocker";
import { isSafeUserRegex, matchKeyword } from "../src/lib/match";
import { parseLocation } from "../src/lib/url";
import { getSafeSearchRedirect } from "../src/lib/safeSearch";
import { DEFAULT_SETTINGS, get, set } from "../src/lib/storage";
import {
  applyPolicyPayload,
  checkDeviceQuota,
  claimConsolePairingPin,
  deleteCloudAccount,
  ERR_DEVICE_LIMIT_REACHED,
  exportLocalPolicyPayload,
  fetchRemotePolicyPayload,
  getMaxDevicesForPlan,
  getValidAuthSession,
  initializeOrUnlockVault,
  lockSyncVault,
  pullAndApplyCloudPolicy,
  pullCloudPolicy,
  pushLocalPolicyToCloud,
  restorePreSyncRuleSnapshot,
  sendCloudEmailOtp,
  signInCloudAccount,
  signOutCloudAccount,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  verifyCloudEmailOtp,
} from "../src/lib/cloudSync";
import {
  pollDualSync,
  pollGuardianStatus,
  postExtensionEnforcement,
  postUpdateDomainsToGuardian,
} from "../src/lib/guardianSync";
import type { PolicyPayloadV2, PolicyScheduleRule, Settings } from "../src/lib/types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXT_ROOT = path.resolve(__dirname, "..");

const GENUINE_TEST_PRIV_PKCS8_B64 =
  "MEECAQAwEwYHKoZIzj0CAQYIKoZIzj0DAQcEJzAlAgEBBCADPX9tuEQ27m1lup+nj/tar6XV7sqbp3IHCWE/7Yh1qQ==";

async function signGenuineWebCryptoLicense(payload: LicensePayload): Promise<string> {
  const der = decodeBase64(GENUINE_TEST_PRIV_PKCS8_B64);
  const privKey = await crypto.subtle.importKey(
    "pkcs8",
    der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength) as ArrayBuffer,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const json = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(json);
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    privKey,
    payloadBytes,
  );
  return `${btoa(json)}.${encodeBase64(new Uint8Array(sig))}`;
}

async function resetStorage(): Promise<void> {
  await browser.storage.local.clear();
  await set("settings", JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
}

async function assertRejects(fn: () => Promise<unknown>, msg: string): Promise<void> {
  let threw = false;
  try {
    await fn();
  } catch {
    threw = true;
  }
  assert.strictEqual(threw, true, msg);
}

function assertThrowsSync(fn: () => unknown, msg: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  assert.strictEqual(threw, true, msg);
}

async function runComprehensive6PillarSuite(): Promise<void> {
  console.log("[INFO] Starting Browser Extension 6-Pillar Deep Verification Suite...");
  let passedChecks = 0;

  // =========================================================================
  // PILLAR 1: UNIT TESTING (Isolated Component Boundaries & Edge Cases)
  // =========================================================================
  console.log("[PILLAR 1] Unit Testing: Crypto, PasswordHasher, Blocker, and ECDSA License...");
  {
    await resetStorage();

    // 1A. syncCrypto boundaries
    assert.strictEqual(generateSalt().length, 16);
    assert.strictEqual(generateDek().length, 32);
    assert.strictEqual(clampKdfIterations(Number.NaN), 600_000);
    assert.strictEqual(clampKdfIterations(-100), 600_000);
    assert.strictEqual(clampKdfIterations(50), MIN_KDF_ITERATIONS);
    assert.strictEqual(clampKdfIterations(99_999_999), MAX_KDF_ITERATIONS);

    assertThrowsSync(() => decodeBase64("   "), "Empty base64 must throw");
    await assertRejects(() => deriveKek("", generateSalt()), "Empty passphrase must reject");
    await assertRejects(() => deriveKek("valid-passphrase", new Uint8Array(4)), "Short salt must reject");

    const salt = generateSalt();
    const dek = generateDek();
    const kek = await deriveKek("unit-passphrase-123", salt, MIN_KDF_ITERATIONS);
    await assertRejects(() => wrapDek(new Uint8Array(16), kek, "u1"), "16-byte DEK must reject");
    await assertRejects(() => wrapDek(dek, new Uint8Array(16), "u1"), "16-byte KEK must reject");
    await assertRejects(() => wrapDek(dek, kek, "   "), "Blank userId must reject");
    await assertRejects(() => encryptRecord("{}", dek, "", "default"), "Blank userId AAD must reject");
    await assertRejects(() => encryptRecord("{}", dek, "u1", "  "), "Blank recordKey AAD must reject");

    assert.strictEqual(isEncryptedEnvelope(null), false);
    assert.strictEqual(isEncryptedEnvelope("plain:{}"), false);
    assert.strictEqual(isEncryptedEnvelope("v2:aa:bb"), false);
    assert.strictEqual(isEncryptedEnvelope("v1::bb"), false);

    const unicodeJson = JSON.stringify({
      title: "حماية التركيز - AmniShield",
      keywords: ["قمار", "رهان", "ギャンブル"],
    });
    const wrapped = await wrapDek(dek, kek, "unit-user");
    const unwrapped = await unwrapDek(wrapped, kek, "unit-user");
    assert.deepStrictEqual(unwrapped, dek);
    const encRec = await encryptRecord(unicodeJson, unwrapped, "unit-user", "default");
    assert.strictEqual(await decryptRecord(encRec, unwrapped, "unit-user", "default"), unicodeJson);

    // Truncated / corrupt / malformed v1:iv:ct envelopes, wrong DEK & cleartext rejection
    const validParts = encRec.split(":");
    const shortIv = encodeBase64(new Uint8Array(8));
    const longIv = encodeBase64(new Uint8Array(16));
    const shortCt = encodeBase64(new Uint8Array(10));
    for (const badEnv of [
      "",
      "not-an-envelope",
      '{"schema_version":2}',
      "v2:AQIDBAUGBwgJCgsM:AAAAAAAAAAAAAAAAAAAAAA==",
      "v1:onlytwo",
      "v1:a:b:c",
      "v1::AAAA",
      "v1:AQIDBAUGBwgJCgsM:",
      `v1:${shortIv}:${validParts[2]}`,
      `v1:${longIv}:${validParts[2]}`,
      `v1:${validParts[1]}:${shortCt}`,
      "v1:!!!invalid-b64!!!:!!!invalid-b64!!!",
    ]) {
      await assertRejects(
        () => decryptRecord(badEnv, unwrapped, "unit-user", "default"),
        `Malformed envelope must reject: ${badEnv.slice(0, 32)}`,
      );
    }
    const wrongDek = generateDek();
    await assertRejects(() => decryptRecord(encRec, wrongDek, "unit-user", "default"), "Wrong DEK must fail GCM");
    await assertRejects(() => unwrapDek(wrapped, new Uint8Array(32).fill(9), "unit-user"), "Wrong KEK must fail unwrap");
    passedChecks++;

    // 1B. password.ts hashing, constant-time compare, Android standard-Base64 & security answers
    assert.strictEqual(timingSafeEqual("abcdef", "abcdef"), true);
    assert.strictEqual(timingSafeEqual("abcdef", "abcdeg"), false);
    assert.strictEqual(timingSafeEqual("abc", "abcd"), false);

    const v3Hash = await hashPassword("918273");
    assert.ok(v3Hash.startsWith("v3$600000$"));
    assert.strictEqual(await verifyPassword("918273", v3Hash), true);
    assert.strictEqual(await verifyPassword("000000", v3Hash), false);
    assert.strictEqual(await verifyPassword("1234", "1234"), false, "Plaintext stored PIN must never verify");

    const ansHash = await hashSecurityAnswer("  Al-Quds Masjid  ");
    assert.strictEqual(await verifySecurityAnswer("al-quds masjid", ansHash), true);
    assert.strictEqual(await verifySecurityAnswer("wrong answer", ansHash), false);
    passedChecks++;

    // 1C. Schedule & Short-form video unit boundaries
    assert.deepStrictEqual(normalizeScheduleDays([1, 7], "one-based"), [0, 6]);
    assert.deepStrictEqual(normalizeScheduleDays([1, 2, 3, 4, 5], "zero-based"), [1, 2, 3, 4, 5]);
    assert.deepStrictEqual(normalizeScheduleDays(["Fri", "Sun"]).sort(), [0, 5]);
    assert.deepStrictEqual(normalizeScheduleDays([99, -5]), [0, 1, 2, 3, 4, 5, 6]);

    const overnightRule: PolicyScheduleRule = {
      id: "s_overnight",
      title: "Sleep Guard",
      blockerType: "WEBSITE",
      targets: ["reddit.com"],
      targetWebsites: ["reddit.com"],
      targetKeywords: [],
      type: "BLOCK",
      recurrence: "WEEKLY",
      startMinute: 22 * 60,
      endMinute: 6 * 60,
      selectedDays: [2], // Monday (JS weekday 1)
      isEnabled: true,
    };
    assert.strictEqual(isPolicyScheduleActive(overnightRule, 1, 22 * 60), true, "Inclusive startMinute");
    assert.strictEqual(isPolicyScheduleActive(overnightRule, 1, 5 * 60 + 59), true, "Before endMinute");
    assert.strictEqual(isPolicyScheduleActive(overnightRule, 1, 6 * 60), false, "Exclusive endMinute");
    assert.strictEqual(isPolicyScheduleActive(overnightRule, 2, 23 * 60), false, "Inactive weekday");

    assert.strictEqual(
      isShortFormVideoLocation({ domain: "youtube.com", path: "/shorts/abc" }, { youtube: true, browser: false }),
      true,
    );
    assert.strictEqual(
      isShortFormVideoLocation({ domain: "youtube.com", path: "/shorts/abc" }, { youtube: false, browser: false }),
      false,
    );
    assert.strictEqual(
      isShortFormVideoLocation({ domain: "instagram.com", path: "/reel/xyz" }, { instagram: true, browser: false }),
      true,
    );
    passedChecks++;

    // 1D. ECDSA P-256 offline license verification
    const validKey = await signGenuineWebCryptoLicense({
      email: "pro@amnishield.com",
      type: "annual",
      expires: Date.now() + 86_400_000,
      version: 1,
    });
    const verified = await verifyLicense(validKey);
    assert.ok(verified);
    assert.strictEqual(verified?.email, "pro@amnishield.com");
    assert.strictEqual(await activateLicenseKey(validKey), true);
    assert.strictEqual(await isPremium(), true);
    passedChecks++;
  }

  // =========================================================================
  // PILLAR 2: INTEGRATION TESTING (DualSync + Mocked Cloud Vault & SyncRecords)
  // =========================================================================
  console.log("[PILLAR 2] Integration Testing: Guardian DualSync, E2EE Cloud Pipeline & Pairing...");
  const originalFetch = globalThis.fetch;
  try {
    await resetStorage();

    // 2A. Standalone mode must make ZERO network requests
    let networkCalls = 0;
    globalThis.fetch = (async () => {
      networkCalls++;
      throw new Error("Unexpected network call");
    }) as typeof fetch;

    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "standalone",
      syncRulesEnabled: false,
    });
    const standaloneRes = await pollDualSync();
    assert.strictEqual(standaloneRes, null);
    assert.strictEqual(networkCalls, 0, "Standalone mode with local sync off must perform 0 fetches");
    passedChecks++;

    // 2B. Simulated Supabase Cloud Backend + Guardian Offline Fallback + E2EE Vault & SyncRecords
    const mockVaultTable = new Map<string, any>();
    const mockSyncRecords = new Map<string, any>();
    const mockDevices = new Map<string, any>();
    let isPremiumMock = false;
    let guardianOnline = true;
    let activeDeviceCountForQuota = 1;
    const validPins = new Set<string>(["615243"]);

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      const auth = headers.get("Authorization") || "";

      if (url === "http://127.0.0.1:48192/status") {
        if (!guardianOnline) throw new Error("ECONNREFUSED");
        return new Response(
          JSON.stringify({
            status: "online",
            is_premium: true,
            adult_pack_active: true,
            custom_domains: ["daemon-blocked.example"],
            banned_domains: ["daemon-blocked.example"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // Public Supabase Auth endpoints (/auth/v1/*)
      if (url.startsWith(`${SUPABASE_URL}/auth/v1/`)) {
        if (url.includes("/auth/v1/otp")) {
          return new Response(JSON.stringify({}), { status: 200 });
        }
        if (url.includes("/auth/v1/verify")) {
          const body = JSON.parse(String(init?.body || "{}"));
          if (body.token === "654321" && body.type === "email") {
            return new Response(
              JSON.stringify({
                access_token: "jwt-otp-session-1",
                refresh_token: "rt-otp-1",
                expires_in: 3600,
                user: { id: "user-ext-1", email: body.email },
              }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ error_description: "Invalid OTP" }), { status: 400 });
        }
        if (url.includes("/auth/v1/token?grant_type=password")) {
          const body = JSON.parse(String(init?.body || "{}"));
          return new Response(
            JSON.stringify({
              access_token: "jwt-pw-session-1",
              refresh_token: "rt-pw-1",
              expires_in: 3600,
              user: { id: "user-ext-1", email: body.email },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/auth/v1/token?grant_type=refresh_token")) {
          const body = JSON.parse(String(init?.body || "{}"));
          if (body.refresh_token === "rt-expired") {
            return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
          }
          return new Response(
            JSON.stringify({
              access_token: "jwt-refreshed-1",
              refresh_token: "rt-refreshed-1",
              expires_in: 3600,
              user: { id: "user-ext-1", email: "ext@amnishield.com" },
            }),
            { status: 200 },
          );
        }
      }

      // Enforce authenticated JWT on all Supabase private endpoints (never anon key as Bearer!)
      if (url.startsWith(SUPABASE_URL)) {
        assert.notStrictEqual(
          auth,
          `Bearer ${SUPABASE_ANON_KEY}`,
          `Private Supabase call must never use SUPABASE_ANON_KEY as Bearer: ${url}`,
        );
        if (!auth.startsWith("Bearer jwt-")) {
          return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
        }
      }

      if (url.includes("/rest/v1/vault")) {
        if (method === "GET") {
          const uidMatch = /user_id=eq\.([^&]+)/.exec(url);
          const uid = uidMatch ? decodeURIComponent(uidMatch[1]!) : "";
          const row = mockVaultTable.get(uid);
          return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
        }
        if (method === "POST") {
          const rows = JSON.parse(String(init?.body || "[]"));
          for (const r of rows) mockVaultTable.set(r.user_id, r);
          return new Response("", { status: 201 });
        }
      }

      if (url.includes("/rest/v1/profiles")) {
        if (method === "GET") {
          return new Response(
            JSON.stringify([
              {
                id: "user-ext-1",
                is_premium: isPremiumMock,
                workspace_mode: isPremiumMock ? "managed" : "unified",
                guardian_master_pin_hash: null,
              },
            ]),
            { status: 200 },
          );
        }
      }

      if (url.includes("/rest/v1/sync_records")) {
        if (method === "GET") {
          const uidMatch = /user_id=eq\.([^&]+)/.exec(url);
          const uid = uidMatch ? decodeURIComponent(uidMatch[1]!) : "";
          const rkInMatch = /record_key=in\.\(([^)]+)\)/.exec(url);
          const allowedKeys = rkInMatch
            ? new Set(rkInMatch[1]!.split(",").map((k) => decodeURIComponent(k)))
            : null;
          const rows = Array.from(mockSyncRecords.entries())
            .filter(([k, v]) => k.startsWith(`${uid}:`) && (!allowedKeys || allowedKeys.has(v.record_key)))
            .map(([, v]) => v);
          return new Response(JSON.stringify(rows), { status: 200 });
        }
        if (method === "POST") {
          const rows = JSON.parse(String(init?.body || "[]"));
          for (const r of rows) {
            mockSyncRecords.set(`${r.user_id}:${r.namespace}:${r.record_key}`, r);
          }
          return new Response("", { status: 201 });
        }
      }

      if (url.includes("/rest/v1/rpc/claim_pairing_token")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const maxForTier = isPremiumMock ? 10 : 2;
        if (activeDeviceCountForQuota >= maxForTier) {
          return new Response(
            JSON.stringify({
              success: false,
              error_code: ERR_DEVICE_LIMIT_REACHED,
              active_count: activeDeviceCountForQuota,
              message: `Device limit reached (${activeDeviceCountForQuota}/${maxForTier}).`,
            }),
            { status: 200 },
          );
        }
        if (!validPins.has(body.p_pin)) {
          return new Response(
            JSON.stringify({ success: false, error_code: "ERR_INVALID_PIN", message: "Invalid or expired PIN." }),
            { status: 200 },
          );
        }
        validPins.delete(body.p_pin);
        return new Response(
          JSON.stringify({
            success: true,
            device_id: "dev-ext-claimed-1",
            owner_id: "user-ext-1",
            is_managed: true,
            policy_payload: { schema_version: 2, blocked_domains: ["paired-console.example"], strict_mode: true },
          }),
          { status: 200 },
        );
      }

      if (url.includes("/rest/v1/devices")) {
        if (method === "GET") {
          if (url.includes("select=id,device_name,platform,pairing_token")) {
            const fakeRows = Array.from({ length: activeDeviceCountForQuota }, (_, idx) => ({
              id: `dev-${idx + 1}`,
              device_name: `Device ${idx + 1}`,
              platform: "android",
              pairing_token: null,
            }));
            return new Response(JSON.stringify(fakeRows), { status: 200 });
          }
          return new Response(JSON.stringify(Array.from(mockDevices.values())), { status: 200 });
        }
        if (method === "POST" || method === "PATCH") {
          if (init?.body) {
            const parsed = JSON.parse(String(init.body));
            const arr = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of arr) {
              const id = item.id || "dev-ext-1";
              mockDevices.set(id, { ...(mockDevices.get(id) || {}), ...item, id });
            }
          }
          return new Response(null, { status: 204 });
        }
      }

      if (url.includes("/functions/v1/delete-account")) {
        return new Response(JSON.stringify({ success: true, message: "Deleted" }), { status: 200 });
      }

      return new Response("[]", { status: 200 });
    }) as typeof fetch;

    // Seed authenticated session
    await set("cloudAuthSession", {
      accessToken: "jwt-ext-session-1",
      refreshToken: "rt-ext-1",
      userId: "user-ext-1",
      email: "ext@amnishield.com",
      expiresAt: Date.now() + 3_600_000,
    });
    await set("cloudDeviceId", "dev-ext-1");
    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "cloud_sync",
      personalCloudSyncEnabled: true,
      syncRulesEnabled: true,
      adultContentEnabled: false,
      blockedKeywords: ["casino-bonus"],
      blockedCategories: ["gambling"], // Note: NOT adult, while strictMode=true!
      strictMode: true,
      allowUnblur: true,
    });
    await set("blockedDomains", ["poker-room.example", "distract-feed.example"]);

    // Local Guardian online path
    const daemonStatus = await pollDualSync();
    assert.strictEqual(daemonStatus?.status, "online");
    assert.strictEqual(daemonStatus?.sync_source, "local_daemon");
    assert.deepStrictEqual(await get("guardianDomains"), ["daemon-blocked.example"]);

    // Initialize E2EE Vault & Push Encrypted PolicyPayload v2 to sync_records
    const vaultInit = await initializeOrUnlockVault("ExtensionVaultPassphrase!2026");
    assert.strictEqual(vaultInit.success, true);
    const dekB64Device1 = await get("syncVaultDekB64");
    assert.ok(dekB64Device1.length > 20);

    const pushRes = await pushLocalPolicyToCloud("shared");
    assert.strictEqual(pushRes.success, true);
    const syncRow = mockSyncRecords.get("user-ext-1:policy_v2:global");
    assert.ok(syncRow, "sync_records policy_v2:global entry must be written");
    assert.strictEqual(isEncryptedEnvelope(syncRow.ciphertext), true);
    assert.strictEqual(syncRow.ciphertext.includes("poker-room.example"), false, "Ciphertext must not leak domains");
    const syncedDeviceMeta = mockDevices.get("dev-ext-1");
    assert.ok(syncedDeviceMeta?.applied_summary, "Device metadata must include non-sensitive applied_summary");
    assert.ok(typeof syncedDeviceMeta?.applied_policy_version === "number");

    // Simulate second browser profile: clear DEK & local rules, unlock vault with same passphrase, pull E2EE policy
    guardianOnline = false;
    await lockSyncVault();
    assert.strictEqual(await get("syncVaultDekB64"), "", "lockSyncVault must clear cached DEK");
    await set("blockedDomains", ["local-keep-me.example"]);

    const wrongVault = await initializeOrUnlockVault("WrongPassphrase999!");
    assert.strictEqual(wrongVault.success, false);
    const rightVault = await initializeOrUnlockVault("ExtensionVaultPassphrase!2026");
    assert.strictEqual(rightVault.success, true);
    assert.strictEqual(await get("syncVaultDekB64"), dekB64Device1, "Unwrapped DEK must match across profiles");

    const cloudStatus = await pollDualSync();
    assert.strictEqual(cloudStatus?.status, "cloud_synced");
    assert.strictEqual(cloudStatus?.sync_source, "cloud_account");
    assert.strictEqual(
      cloudStatus?.adult_pack_active,
      false,
      "strict_mode=true without adult category or allow_unblur=false must NOT force adult_pack_active",
    );
    const mergedDomains = await get("blockedDomains");
    assert.ok(mergedDomains.includes("local-keep-me.example") && mergedDomains.includes("poker-room.example"));

    // Pairing PIN claim + replay rejection + dynamic Free (2) vs Pro (10) quota enforcement
    const claimOk = await claimConsolePairingPin("615243", "Work Browser");
    assert.strictEqual(claimOk.success, true);
    assert.strictEqual(claimOk.requiresResolution, true, "Claim must require explicit conflict resolution");
    const claimReplay = await claimConsolePairingPin("615243", "Clone Browser");
    assert.strictEqual(claimReplay.success, false);
    assert.strictEqual(claimReplay.errorCode, "ERR_INVALID_PIN");

    assert.strictEqual(getMaxDevicesForPlan(false), 2);
    assert.strictEqual(getMaxDevicesForPlan(true), 10);
    isPremiumMock = false;
    activeDeviceCountForQuota = 2;
    const freeQuotaCheck = await checkDeviceQuota("user-ext-1");
    assert.strictEqual(freeQuotaCheck.allowed, false);
    assert.strictEqual(freeQuotaCheck.maxDevices, 2);
    const quotaClaim = await claimConsolePairingPin("999999");
    assert.strictEqual(quotaClaim.success, false);
    assert.strictEqual(quotaClaim.errorCode, ERR_DEVICE_LIMIT_REACHED);

    isPremiumMock = true;
    const proQuotaCheckAllowed = await checkDeviceQuota("user-ext-1");
    assert.strictEqual(proQuotaCheckAllowed.allowed, true);
    assert.strictEqual(proQuotaCheckAllowed.maxDevices, 10);
    activeDeviceCountForQuota = 10;
    const proQuotaCheckFull = await checkDeviceQuota("user-ext-1");
    assert.strictEqual(proQuotaCheckFull.allowed, false);
    assert.strictEqual(proQuotaCheckFull.maxDevices, 10);

    // Layer 2 / Layer 3 passthrough preservation + strict_mode must NOT clobber explicit focus_mode
    const dekBytes = decodeBase64(dekB64Device1);
    const layeredPayload: PolicyPayloadV2 = {
      schema_version: 2,
      blocked_domains: ["poker-room.example", "distract-feed.example"],
      strict_mode: true,
      focus_mode: { strictness: 0, allow_early_stop: true },
      always_on_shields: { antiUninstall: true },
      blocked_apps: ["com.android.example"],
      blocked_desktop_apps: ["steam.exe"],
    };
    await applyPolicyPayload(layeredPayload, "MERGE", "account");
    assert.strictEqual((await get("settings")).focusModePolicy?.strictness, 0);
    assert.strictEqual((await get("settings")).focusModePolicy?.allow_early_stop, true);
    mockSyncRecords.set("user-ext-1:policy_v2:global", {
      user_id: "user-ext-1",
      namespace: "policy_v2",
      record_key: "global",
      version: 9001,
      ciphertext: await encryptRecord(JSON.stringify(layeredPayload), dekBytes, "user-ext-1", "global"),
    });
    await set("cloudDeviceId", "dev-ext-1");
    mockDevices.set("dev-ext-1", {
      id: "dev-ext-1",
      owner_id: "user-ext-1",
      policy_scope: "global",
      pin_scope: "none",
      is_managed: false,
    });
    const sharedPushPreserved = await pushLocalPolicyToCloud("shared");
    assert.strictEqual(sharedPushPreserved.success, true);
    const updatedGlobalRec = mockSyncRecords.get("user-ext-1:policy_v2:global");
    const decryptedAfterPush = JSON.parse(
      await decryptRecord(updatedGlobalRec.ciphertext, dekBytes, "user-ext-1", "global"),
    );
    assert.deepStrictEqual(decryptedAfterPush.always_on_shields, { antiUninstall: true });
    assert.deepStrictEqual(decryptedAfterPush.blocked_apps, ["com.android.example"]);
    assert.deepStrictEqual(decryptedAfterPush.blocked_desktop_apps, ["steam.exe"]);
    assert.strictEqual(decryptedAfterPush.focus_mode?.strictness, 0);
    assert.strictEqual(decryptedAfterPush.focus_mode?.allow_early_stop, true);

    // Scope isolation check: device assigned to `profile` must pull `profile:<id>`, not `global`
    mockSyncRecords.set("user-ext-1:policy_v2:profile:kid-1", {
      user_id: "user-ext-1",
      namespace: "policy_v2",
      record_key: "profile:kid-1",
      version: 9002,
      ciphertext: await encryptRecord(
        JSON.stringify({ schema_version: 2, blocked_domains: ["kid-profile-only.example"] }),
        dekBytes,
        "user-ext-1",
        "profile:kid-1",
      ),
    });
    const sharedMasterHash = await hashPassword("112233");
    const deviceCustomHash = await hashPassword("445566");
    let mockMasterPinHash: string | null = sharedMasterHash;

    // Override profiles handler briefly via mockDevices + pin_scope checks
    const prevFetchForScopes = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/rest/v1/profiles") && (init?.method || "GET").toUpperCase() === "GET") {
        return new Response(
          JSON.stringify([
            {
              id: "user-ext-1",
              is_premium: isPremiumMock,
              workspace_mode: isPremiumMock ? "managed" : "unified",
              guardian_master_pin_hash: mockMasterPinHash,
            },
          ]),
          { status: 200 },
        );
      }
      return prevFetchForScopes(input, init);
    }) as typeof fetch;

    try {
      // 1) policy_scope='profile' + pin_scope='shared' -> resolves profiles.guardian_master_pin_hash
      mockDevices.set("dev-ext-1", {
        id: "dev-ext-1",
        owner_id: "user-ext-1",
        policy_scope: "profile",
        profile_id: "kid-1",
        pin_scope: "shared",
        guardian_pin_hash: deviceCustomHash,
        is_managed: false,
      });
      const scopedProfileFetch = await fetchRemotePolicyPayload();
      assert.deepStrictEqual(scopedProfileFetch.payload?.blocked_domains, ["kid-profile-only.example"]);
      assert.strictEqual(scopedProfileFetch.payload?.masterPinHash, sharedMasterHash);
      assert.strictEqual(await verifyPassword("112233", scopedProfileFetch.payload?.masterPinHash ?? ""), true);

      // 2) policy_scope='custom' + pin_scope='device' -> pulls `device:<deviceId>` and resolves devices.guardian_pin_hash
      mockSyncRecords.set("user-ext-1:policy_v2:device:dev-ext-1", {
        user_id: "user-ext-1",
        namespace: "policy_v2",
        record_key: "device:dev-ext-1",
        version: 90021,
        ciphertext: await encryptRecord(
          JSON.stringify({ schema_version: 2, blocked_domains: ["custom-device-only.example"] }),
          dekBytes,
          "user-ext-1",
          "device:dev-ext-1",
        ),
      });
      mockDevices.set("dev-ext-1", {
        id: "dev-ext-1",
        owner_id: "user-ext-1",
        policy_scope: "custom",
        profile_id: null,
        pin_scope: "device",
        guardian_pin_hash: deviceCustomHash,
        is_managed: true,
      });
      const scopedCustomFetch = await fetchRemotePolicyPayload();
      assert.strictEqual(scopedCustomFetch.source, "device");
      assert.deepStrictEqual(scopedCustomFetch.payload?.blocked_domains, ["custom-device-only.example"]);
      assert.strictEqual(scopedCustomFetch.payload?.masterPinHash, deviceCustomHash);
      assert.strictEqual(await verifyPassword("445566", scopedCustomFetch.payload?.masterPinHash ?? ""), true);

      // 3) pin_scope='none' -> does NOT inject masterPinHash from profile or device
      mockDevices.set("dev-ext-1", {
        id: "dev-ext-1",
        owner_id: "user-ext-1",
        policy_scope: "custom",
        profile_id: null,
        pin_scope: "none",
        guardian_pin_hash: deviceCustomHash,
        is_managed: false,
      });
      const scopedNonePinFetch = await fetchRemotePolicyPayload();
      assert.strictEqual(scopedNonePinFetch.payload?.masterPinHash, undefined);

      // 4) Plaintext PIN hash from server MUST be rejected regardless of pin_scope
      mockDevices.set("dev-ext-1", {
        id: "dev-ext-1",
        owner_id: "user-ext-1",
        policy_scope: "custom",
        profile_id: null,
        pin_scope: "device",
        guardian_pin_hash: "1234",
        is_managed: false,
      });
      const plaintextPinFetch = await fetchRemotePolicyPayload();
      assert.strictEqual(plaintextPinFetch.payload?.masterPinHash, undefined);

      // 5) pushLocalPolicyToCloud("device") writes encrypted record under `device:<deviceId>` with matching AAD
      const prevDomainsForScopeTest = await get("blockedDomains");
      await set("blockedDomains", ["device-push-only.example"]);
      const devPushRes = await pushLocalPolicyToCloud("device");
      assert.strictEqual(devPushRes.success, true);
      const pushedDevRec = mockSyncRecords.get("user-ext-1:policy_v2:device:dev-ext-1");
      assert.ok(pushedDevRec && isEncryptedEnvelope(pushedDevRec.ciphertext));
      const decDevRec = JSON.parse(
        await decryptRecord(pushedDevRec.ciphertext, dekBytes, "user-ext-1", "device:dev-ext-1"),
      );
      assert.ok(decDevRec.blocked_domains.includes("device-push-only.example"));
      await set("blockedDomains", prevDomainsForScopeTest);
      await set("cloudPolicyScope", "global");

      // 6) Graceful Pro -> Free downgrade: 4 existing devices remain valid for existing device, 5th new device blocked
      isPremiumMock = false;
      activeDeviceCountForQuota = 4;
      const downgradedExisting = await checkDeviceQuota("user-ext-1", "dev-2");
      assert.strictEqual(downgradedExisting.allowed, true, "Existing device must remain allowed after Pro lapse");
      assert.strictEqual(downgradedExisting.maxDevices, 2);
      const downgradedNew = await checkDeviceQuota("user-ext-1", "dev-new-5");
      assert.strictEqual(downgradedNew.allowed, false, "New 5th device must be blocked after Pro lapse");
      activeDeviceCountForQuota = 2;
      isPremiumMock = true;
    } finally {
      globalThis.fetch = prevFetchForScopes;
    }

    mockDevices.set("dev-ext-1", {
      id: "dev-ext-1",
      owner_id: "user-ext-1",
      policy_scope: "global",
      pin_scope: "none",
      is_managed: false,
    });

    // Remote background FORCE_REPLACE stages pendingRemotePolicyConflict + snapshot instead of silent wipe
    const forcePayload: PolicyPayloadV2 = {
      schema_version: 2,
      apply_mode: "FORCE_REPLACE",
      blocked_domains: ["only-remote.example"],
    };
    mockSyncRecords.set("user-ext-1:policy_v2:global", {
      user_id: "user-ext-1",
      namespace: "policy_v2",
      record_key: "global",
      version: 9003,
      ciphertext: await encryptRecord(JSON.stringify(forcePayload), dekBytes, "user-ext-1", "global"),
    });
    await pullCloudPolicy();
    const conflict = await get("pendingRemotePolicyConflict");
    assert.ok(conflict, "Background FORCE_REPLACE must stage pendingRemotePolicyConflict");
    assert.ok(
      (await get("blockedDomains")).includes("local-keep-me.example"),
      "Background FORCE_REPLACE must NOT silently overwrite local domains before user confirmation",
    );

    // Explicit user-confirmed FORCE_REPLACE + 1-click Pre-Sync Snapshot restore
    const explicitForce = await applyPolicyPayload(forcePayload, "FORCE_REPLACE", "account");
    assert.strictEqual(explicitForce.success, true);
    assert.deepStrictEqual(await get("blockedDomains"), ["only-remote.example"]);
    assert.strictEqual(await restorePreSyncRuleSnapshot(), true);
    assert.ok((await get("blockedDomains")).includes("local-keep-me.example"));

    // Account deletion clears session + cached DEK + paired state
    const delRes = await deleteCloudAccount();
    assert.strictEqual(delRes.success, true);
    assert.strictEqual(await get("cloudAuthSession"), null);
    assert.strictEqual(await get("syncVaultDekB64"), "");

    // Auth-to-CloudSync mode transition + Email OTP sign-in + expired session clearing
    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "standalone",
      personalCloudSyncEnabled: false,
      syncRulesEnabled: false,
    });
    const pwRes = await signInCloudAccount("ext@amnishield.com", "pw123456");
    assert.strictEqual(pwRes.success, true);
    assert.strictEqual((await get("settings")).accountMode, "cloud_sync");
    assert.strictEqual((await get("settings")).personalCloudSyncEnabled, true);

    await signOutCloudAccount();
    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "standalone",
      personalCloudSyncEnabled: false,
      syncRulesEnabled: false,
    });
    const sendOtpRes = await sendCloudEmailOtp("otp@amnishield.com");
    assert.strictEqual(sendOtpRes.success, true);
    const verifyOtpRes = await verifyCloudEmailOtp("otp@amnishield.com", "654321");
    assert.strictEqual(verifyOtpRes.success, true);
    assert.strictEqual((await get("settings")).accountMode, "cloud_sync");
    assert.strictEqual((await get("settings")).syncRulesEnabled, true);

    await set("cloudAuthSession", {
      accessToken: "jwt-stale",
      refreshToken: "rt-expired",
      userId: "user-ext-1",
      email: "ext@amnishield.com",
      expiresAt: Date.now() - 120_000,
    });
    await set("cloudAuthToken", "jwt-stale");
    assert.strictEqual(await getValidAuthSession(), null, "Revoked/expired refresh must clear session");
    assert.strictEqual(await get("cloudAuthSession"), null);
    assert.strictEqual(await get("cloudAuthToken"), "");

    // 2C. Simulated HTTP 401/429/500 & 127.0.0.1:48192 Companion Failures (timeout, malformed JSON, invalid origin 403)
    await set("cloudAuthSession", {
      accessToken: "jwt-ext-session-1",
      refreshToken: "rt-ext-1",
      userId: "user-ext-1",
      email: "ext@amnishield.com",
      expiresAt: Date.now() + 3_600_000,
    });
    await set("syncVaultDekB64", dekB64Device1);
    await set("cachedPolicyPayload", { schema_version: 2, blocked_domains: ["cached-fallback.example"] });
    await set("settings", {
      ...DEFAULT_SETTINGS,
      accountMode: "cloud_sync",
      personalCloudSyncEnabled: true,
      syncRulesEnabled: true,
    });

    for (const statusCode of [401, 429, 500]) {
      globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
        const url = String(input);
        if (url.startsWith("http://127.0.0.1:48192")) {
          if (statusCode === 401) {
            return new Response(JSON.stringify({ error: "Forbidden origin" }), { status: 403 });
          }
          if (statusCode === 429) {
            return new Response("not-valid-json{{{", { status: 200 });
          }
          return new Response("Internal Server Error", { status: 500 });
        }
        return new Response(JSON.stringify({ error: `Simulated HTTP ${statusCode}` }), { status: statusCode });
      }) as typeof fetch;

      assert.strictEqual(await pollGuardianStatus(), null, `Companion HTTP/JSON failure (${statusCode}) must return null`);
      const enforceFail = await postExtensionEnforcement(true);
      assert.strictEqual(enforceFail.success, false, `Enforcement failure (${statusCode}) must return success=false`);

      const fallbackFetch = await fetchRemotePolicyPayload();
      assert.strictEqual(fallbackFetch.source, "cache", `HTTP ${statusCode} must fall back to cachedPolicyPayload`);
      assert.deepStrictEqual(fallbackFetch.payload?.blocked_domains, ["cached-fallback.example"]);

      const forceFailClosed = await pullAndApplyCloudPolicy("FORCE_REPLACE");
      assert.strictEqual(forceFailClosed.success, false, `FORCE_REPLACE must fail closed on HTTP ${statusCode} cache fallback`);

      const pushFail = await pushLocalPolicyToCloud("shared");
      assert.strictEqual(pushFail.success, false, `pushLocalPolicyToCloud must fail cleanly on HTTP ${statusCode}`);
    }

    // Companion AbortError timeout + fallback to Cloud Sync on pollDualSync & postUpdateDomainsToGuardian
    globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:48192")) {
        const abortErr = new Error("The operation was aborted");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      if (url.includes("/rest/v1/sync_records") && url.includes("select=")) {
        return new Response(
          JSON.stringify([
            {
              record_key: "global",
              version: 9999,
              ciphertext: await encryptRecord(
                JSON.stringify({ schema_version: 2, blocked_domains: ["cloud-after-timeout.example"] }),
                dekBytes,
                "user-ext-1",
                "global",
              ),
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("/rest/v1/sync_records")) {
        return new Response(null, { status: 201 });
      }
      if (url.includes("/rest/v1/devices")) {
        return new Response(JSON.stringify([{ id: "dev-ext-1", policy_scope: "global", pin_scope: "none" }]), { status: 200 });
      }
      if (url.includes("/rest/v1/profiles")) {
        return new Response(JSON.stringify([{ id: "user-ext-1", is_premium: false }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    }) as typeof fetch;

    const enfTimeout = await postExtensionEnforcement(true);
    assert.strictEqual(enfTimeout.success, false);
    assert.ok(enfTimeout.error?.includes("Timed out"));

    const dualAfterTimeout = await pollDualSync();
    assert.strictEqual(dualAfterTimeout?.status, "cloud_synced");
    assert.ok(dualAfterTimeout?.custom_domains?.includes("cloud-after-timeout.example"));

    const pushedFallback = await postUpdateDomainsToGuardian(["after-daemon-timeout.example"]);
    assert.strictEqual(pushedFallback, true, "postUpdateDomainsToGuardian must fall back to cloud push on daemon timeout");

    // Companion returning HTTP 200 with JSON null/array must not crash pollGuardianStatus
    globalThis.fetch = (async () => new Response("null", { status: 200 })) as typeof fetch;
    assert.strictEqual(await pollGuardianStatus(), null);
    passedChecks++;
  } finally {
    globalThis.fetch = originalFetch;
  }

  // =========================================================================
  // PILLAR 3: SYSTEM TESTING (Cross-Platform Wire Golden Vectors)
  // =========================================================================
  console.log("[PILLAR 3] System Testing: Cross-Platform Wire Golden Vectors (Android <-> Extension <-> Web)...");
  {
    await resetStorage();

    // Exact golden vectors verified on Android JVM (`SyncEndToEndIntegrationAndSystemTest.kt`) & Web Console
    const userId = "550e8400-e29b-41d4-a716-446655440000";
    const passphrase = "AmniShield-CrossPlatform-Vault-Passphrase-2026!";
    const saltB64 = "AQIDBAUGBwgJCgsMDQ4PEA==";
    const expectedDekB64 = "DRQbIikwNz5FTFNaYWhvdn2Ei5KZoKeutbzDytHY3+Y=";
    const goldenWrappedDek =
      "v1:FRYXGBkaGxwdHh8g:wTAfaCqNrKYu4Z+bQyGeBOiG4ZJ2+rNuARMpybhClAvEu7G5TLh1EchUfmVJHdV/";
    const goldenPinHashV3 =
      "v3$600000$CQgHBgUEAwIBAAsMDQ4PEA$F4QiDn6Ok1XxhpZDjMNk5kLQsoPlmxCeUv0y8KKIz_U";
    const goldenEncryptedRecord =
      "v1:KSorLC0uLzAxMjM0:UTUW8WlDfraJn8URWmh55Ot1NPr+2Np0vdILk3gp4SbJ/f3Q2xDtX6nO1kVjw+fGxgn7StOZWiqegnsGSsilY9OYUGKUQe3KirPd6N3RL15t3JSHoNE69vT73nAcye+IZgajHpWs5wXEdqkxvZg5G3PvK5ZtfVJBY+iABnoWleWLirwTwHn09VT85ff6QTHtDpFPwbI6kr0aOLTrj/mN+gXI/yb0oKA6+BAWwlsmhgvUgGJcqZJx+TjEDE5oQLtYkiD6IkL+yEDj+6/q/frGbLne/lrePOhp/EsFkIwMPRJsSU7WkvufGI/XmF/qJN/zkfa35LrBCkdPkZLgz+s9yzbDJsdPI3Vg4nB/X7foxmr2Yo2By48g4GGo2mrTbgsKhV70i6OOF/MOulT6hgVPl0UqCpORpUaTicL6osKlBeYZCWuK9rUTIsCScfYo4RxYuL65aHFpSPJAdRxF8xhqcPYnPAeb0CSX5gvYN/kf6LahjHg9M39n+pgJqbZpifqOQxQGzSodlHJ5XavnjBoMKM1uUZ5ovWp79dAdEX9oY0ZwkGULdjq0cMPgfzVPBEJSJYRoO7QZOKodPhdqP0uUoadlNFl4aDb1SoadsvifYyBay4qrmwNVfx6eELD++IIGNOJLtUdfDaYU+Ene/czpG/PdngXul+7d8m3uX413CvqaBopq6VjRl0neOGubsBsEvSSsp+B2o0+3eDHR7eOcuyFDl/vBeapRvjknXOptV5NR75uib6s+X9kVwtqkuau/YVQBn0NAeRX2XJAbWxF9PrYrRdMVBQDbizhlzQ73MZ1uNO/yCKhRoDE11583TJoUKZ0ivdhGiT92mizKljNo7QEJxZgvKFHZl4KgHjEWRQJLYSEqo/kQm2zuKVjHsw+uZz/o86TR3os0ZnQgKqnLbqQOE+hv/GylyC0dE9EpkkcQiz2rx1YycVOmxhngmKARWw==";

    const kek = await deriveKek(passphrase, decodeBase64(saltB64), 600_000);
    const dek = await unwrapDek(goldenWrappedDek, kek, userId);
    assert.strictEqual(encodeBase64(dek), expectedDekB64, "Extension must unwrap golden DEK byte-for-byte");

    const decryptedJson = await decryptRecord(goldenEncryptedRecord, dek, userId, "default");
    const payload = JSON.parse(decryptedJson) as PolicyPayloadV2;
    assert.strictEqual(payload.schema_version, 2);
    assert.strictEqual((payload as any).payload_version, "2.1");

    const applyRes = await applyPolicyPayload(payload, "FORCE_REPLACE", "account");
    assert.strictEqual(applyRes.success, true);
    assert.deepStrictEqual((await get("blockedDomains")).sort(), ["gambling.example", "tiktok.com"]);
    assert.deepStrictEqual((await get("settings")).blockedKeywords?.sort(), ["casino", "lootbox"]);
    assert.strictEqual(await verifyPassword("739182", goldenPinHashV3), true);
    assert.strictEqual(await verifyPassword("000000", goldenPinHashV3), false);

    // Verify Android standard-Base64 (padded `=` / `+` / `/`) 10k PBKDF2 hash compatibility
    const androidSalt = new Uint8Array(16).fill(7);
    const androidKeyMat = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("482910"),
      { name: "PBKDF2" },
      false,
      ["deriveBits"],
    );
    const androidDerived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: androidSalt, iterations: 10_000, hash: "SHA-256" },
        androidKeyMat,
        256,
      ),
    );
    const androidStdHash = `v3$10000$${encodeBase64(androidSalt)}$${encodeBase64(androidDerived)}`;
    assert.strictEqual(await verifyPassword("482910", androidStdHash), true);
    passedChecks++;
  }

  // =========================================================================
  // PILLAR 4: PERFORMANCE, LOAD & STRESS TESTING
  // =========================================================================
  console.log("[PILLAR 4] Performance Testing: 5,000 Navigations, 5,000-Domain Sync & 200 E2EE Cycles...");
  {
    await resetStorage();

    // 4A. 5,000 URL evaluations against 1,000 guardianDomains + 500 keywords + 50 active schedules
    const perfDomains = Array.from({ length: 1000 }, (_, i) => `blocked-${i}.perf.example`);
    const perfKeywords = Array.from({ length: 500 }, (_, i) => `kwtoken${i}`);
    const perfSchedules: PolicyScheduleRule[] = Array.from({ length: 50 }, (_, i) => ({
      id: `perf_sched_${i}`,
      title: `Perf Schedule ${i}`,
      blockerType: "WEBSITE",
      targets: [`sched-target-${i}.example`],
      targetWebsites: [`sched-target-${i}.example`],
      targetKeywords: [],
      type: "BLOCK",
      recurrence: "WEEKLY",
      startMinute: 480,
      endMinute: 1200,
      selectedDays: [2, 3, 4, 5, 6],
      isEnabled: true,
    }));

    const perfSettings: Settings = {
      ...DEFAULT_SETTINGS,
      adultContentEnabled: true,
      harmfulContentEnabled: true,
      blockedKeywords: perfKeywords,
      policySchedules: perfSchedules,
    };

    const testUrls = [
      parseLocation("https://developer.mozilla.org/en-US/docs/Web")!,
      parseLocation("https://sub.blocked-750.perf.example/feed")!,
      parseLocation("https://news.ycombinator.com/item?id=1")!,
      parseLocation("https://blog.example.org/articles/kwtoken420-review")!,
      parseLocation("https://sched-target-25.example/home")!,
    ];

    const evalStart = performance.now();
    let blockedTotal = 0;
    for (let i = 0; i < 5000; i++) {
      const dec = evaluate({
        location: testUrls[i % testUrls.length]!,
        settings: perfSettings,
        focus: null,
        todayUsage: {},
        weekday: 1,
        nowMinutes: 600,
        now: 1_750_000_000_000,
        grants: {},
        proceeds: {},
        guardianDomains: perfDomains,
      });
      if (dec.blocked) blockedTotal++;
    }
    const evalMs = performance.now() - evalStart;
    assert.strictEqual(blockedTotal, 3000, "3 of 5 sample URLs must be blocked deterministically");
    assert.ok(evalMs < 2000, `5,000 URL evaluations took ${evalMs.toFixed(1)}ms (budget < 2000ms)`);
    console.log(`  [METRIC] 5,000 URL evaluations over 1k domains + 500 keywords + 50 schedules: ${evalMs.toFixed(1)}ms`);

    // 4B. 5,000-domain + 1,000-keyword applyPolicyPayload + exportLocalPolicyPayload stress
    const massivePayload: PolicyPayloadV2 = {
      schema_version: 2,
      blocked_domains: Array.from({ length: 5000 }, (_, i) => `https://www.site-${i}.stress.example/path`),
      blocked_keywords: Array.from({ length: 1000 }, (_, i) => `StressKeyword_${i}`),
      schedules: perfSchedules,
    };
    const syncStart = performance.now();
    const massiveSummary = await applyPolicyPayload(massivePayload, "FORCE_REPLACE", "account");
    const exportedMassive = await exportLocalPolicyPayload();
    const syncMs = performance.now() - syncStart;
    assert.strictEqual(massiveSummary.domainsCount, 5000);
    assert.strictEqual(exportedMassive.blocked_domains?.length, 5000);
    assert.ok(syncMs < 1000, `5k-domain apply + export took ${syncMs.toFixed(1)}ms (budget < 1000ms)`);
    console.log(`  [METRIC] 5,000-domain PolicyPayload v2 apply + export: ${syncMs.toFixed(1)}ms`);

    // 4C. 200 WebCrypto AES-256-GCM E2EE encrypt + decrypt cycles
    const dek = generateDek();
    const sampleJson = JSON.stringify({ schema_version: 2, blocked_domains: ["a.com", "b.com"], strict_mode: true });
    const cryptoStart = performance.now();
    for (let i = 0; i < 200; i++) {
      const ct = await encryptRecord(sampleJson, dek, "perf-user", `rec_${i}`);
      const pt = await decryptRecord(ct, dek, "perf-user", `rec_${i}`);
      assert.strictEqual(pt, sampleJson);
    }
    const cryptoMs = performance.now() - cryptoStart;
    assert.ok(cryptoMs < 2000, `200 WebCrypto E2EE cycles took ${cryptoMs.toFixed(1)}ms (budget < 2000ms)`);
    console.log(`  [METRIC] 200 WebCrypto AES-256-GCM encrypt+decrypt cycles: ${cryptoMs.toFixed(1)}ms`);
    passedChecks++;
  }

  // =========================================================================
  // PILLAR 5: USABILITY & ACCESSIBILITY TESTING (ARIA, Keyboard, Offline UX, Zero-Emoji)
  // =========================================================================
  console.log("[PILLAR 5] Usability & Accessibility Testing: ARIA Modals, Labels, Offline Fail-Closed & Zero-Emoji...");
  {
    const conflictModalSrc = fs.readFileSync(path.join(EXT_ROOT, "src/ui/SyncConflictResolutionModal.tsx"), "utf8");
    const pairModalSrc = fs.readFileSync(path.join(EXT_ROOT, "src/ui/PairDeviceModal.tsx"), "utf8");

    // Modal ARIA & keyboard Escape support
    for (const [name, src] of [
      ["SyncConflictResolutionModal.tsx", conflictModalSrc],
      ["PairDeviceModal.tsx", pairModalSrc],
    ] as const) {
      assert.ok(src.includes('role="dialog"'), `${name} must declare role="dialog"`);
      assert.ok(src.includes('aria-modal="true"'), `${name} must declare aria-modal="true"`);
      assert.ok(src.includes("aria-labelledby="), `${name} must bind aria-labelledby`);
      assert.ok(src.includes('e.key === "Escape"'), `${name} must support Escape key dismissal`);
      assert.ok(src.includes("htmlFor="), `${name} must bind accessible <label htmlFor=...>`);
    }

    // Conflict modal must disclose both Remote Overwrite and Keep Local options + Master PIN guard
    assert.ok(conflictModalSrc.includes("resolvePairingConflictApplyRemote"));
    assert.ok(conflictModalSrc.includes("resolvePairingConflictKeepExtension"));
    assert.ok(conflictModalSrc.includes("verifyPassword"));

    // Offline FORCE_REPLACE must fail closed with clear message and preserve local domains
    await resetStorage();
    globalThis.fetch = (async () => {
      throw new Error("Offline");
    }) as typeof fetch;
    try {
      await set("settings", { ...(await get("settings")), accountMode: "cloud_sync" });
      await set("isPairedWithConsole", true);
      await set("blockedDomains", ["precious-local-rule.org"]);
      await set("cachedPolicyPayload", { schema_version: 2, blocked_domains: [] });

      const offlineForce = await pullAndApplyCloudPolicy("FORCE_REPLACE");
      assert.strictEqual(offlineForce.success, false);
      assert.ok(offlineForce.message.toLowerCase().includes("offline"));
      assert.deepStrictEqual(await get("blockedDomains"), ["precious-local-rule.org"]);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Zero UTF-8 Emoji audit across src/ and tests/
    const emojiRegex = /\p{Extended_Pictographic}/u;
    const walkFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full));
        else if (/\.(ts|tsx|css|html)$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    const allSourceFiles = [...walkFiles(path.join(EXT_ROOT, "src")), ...walkFiles(path.join(EXT_ROOT, "tests"))];
    for (const file of allSourceFiles) {
      const content = fs.readFileSync(file, "utf8");
      assert.strictEqual(
        emojiRegex.test(content),
        false,
        `Zero-Emoji Policy violation detected in ${path.relative(EXT_ROOT, file)}`,
      );
      assert.strictEqual(
        /coming soon/i.test(content) && !file.endsWith("comprehensive-6pillar.test.ts"),
        false,
        `No 'Coming Soon' dead-end UI allowed in ${path.relative(EXT_ROOT, file)}`,
      );
    }
    passedChecks++;
  }

  // =========================================================================
  // PILLAR 6: SECURITY & PENETRATION TESTING (Tamper, Forgery, Downgrade, ReDoS)
  // =========================================================================
  console.log("[PILLAR 6] Security Testing: AES-GCM Fuzzing, ECDSA Forgery, Downgrade & ReDoS Defense...");
  {
    await resetStorage();

    // 6A. AES-256-GCM bit-flip & cross-tenant AAD tamper rejection
    const dek = generateDek();
    const env = await encryptRecord('{"strict_mode":true}', dek, "victim-user", "default");
    const parts = env.split(":");
    const iv = decodeBase64(parts[1]!);
    const ct = decodeBase64(parts[2]!);

    const flippedIv = new Uint8Array(iv);
    flippedIv[0]! ^= 0x01;
    await assertRejects(
      () => decryptRecord(`v1:${encodeBase64(flippedIv)}:${parts[2]}`, dek, "victim-user", "default"),
      "Bit-flipped IV must fail GCM authentication",
    );

    const flippedTag = new Uint8Array(ct);
    flippedTag[flippedTag.length - 1]! ^= 0x01;
    await assertRejects(
      () => decryptRecord(`v1:${parts[1]}:${encodeBase64(flippedTag)}`, dek, "victim-user", "default"),
      "Bit-flipped GCM tag must fail authentication",
    );

    await assertRejects(
      () => decryptRecord(env, dek, "attacker-user", "default"),
      "Swapped userId AAD must fail authentication",
    );
    await assertRejects(
      () => decryptRecord(env, dek, "victim-user", "master"),
      "Swapped recordKey AAD must fail authentication",
    );

    // 6B. Downgrade attack: server returning unencrypted `plain:{...}` in sync_records must be ignored
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/rest/v1/sync_records")) {
        return new Response(
          JSON.stringify([
            { record_key: "default", ciphertext: 'plain:{"schema_version":2,"strict_mode":false}' },
            { record_key: "master", ciphertext: '{"schema_version":2,"strict_mode":false}' },
          ]),
          { status: 200 },
        );
      }
      return new Response("[]", { status: 200 });
    }) as typeof fetch;

    try {
      await set("cloudAuthSession", {
        accessToken: "jwt-sec",
        refreshToken: "rt-sec",
        userId: "victim-user",
        expiresAt: Date.now() + 60_000,
      });
      await set("syncVaultDekB64", encodeBase64(dek));
      const res = await fetchRemotePolicyPayload();
      assert.strictEqual(res.payload, null, "Plaintext sync_records downgrade MUST be rejected");
    } finally {
      globalThis.fetch = originalFetch;
    }

    // 6C. Attacker-generated NIST P-256 ECDSA keypair forgery + payload tampering + expiry
    const attackerKp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const forgedJson = JSON.stringify({
      email: "attacker@evil.example",
      type: "lifetime",
      expires: Date.now() + 999_999_999,
      version: 1,
    });
    const forgedSig = await crypto.subtle.sign(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      attackerKp.privateKey,
      new TextEncoder().encode(forgedJson),
    );
    const attackerLicense = `${btoa(forgedJson)}.${encodeBase64(new Uint8Array(forgedSig))}`;
    assert.strictEqual(await verifyLicense(attackerLicense), null, "Attacker P-256 signature must fail");

    const genuineMonthly = await signGenuineWebCryptoLicense({
      email: "user@ok.com",
      type: "monthly",
      expires: Date.now() + 60_000,
      version: 1,
    });
    const [, genuineSigPart] = genuineMonthly.split(".");
    const tamperedLifetimePayload = btoa(
      JSON.stringify({ email: "user@ok.com", type: "lifetime", expires: Date.now() + 999_999_999, version: 1 }),
    );
    assert.strictEqual(
      await verifyLicense(`${tamperedLifetimePayload}.${genuineSigPart}`),
      null,
      "Tampered payload with genuine signature must fail",
    );

    const expiredKey = await signGenuineWebCryptoLicense({
      email: "user@ok.com",
      type: "annual",
      expires: Date.now() - 5_000,
      version: 1,
    });
    assert.strictEqual(await verifyLicense(expiredKey), null, "Expired genuine license must fail");

    // 6D. Catastrophic ReDoS & regex metacharacter defense + dangerous URL scheme handling
    assert.strictEqual(isSafeUserRegex("(a+)+$"), false);
    assert.strictEqual(isSafeUserRegex("([a-z]+)*$"), false);
    assert.strictEqual(isSafeUserRegex("shorts|reels|video"), true);

    const evilLoc = parseLocation(`https://evil.example/${"a".repeat(45)}!`)!;
    const redosStart = performance.now();
    assert.strictEqual(matchKeyword(evilLoc, "r:(a+)+$"), false);
    const redosEval = evaluate({
      location: evilLoc,
      settings: {
        ...DEFAULT_SETTINGS,
        blockedKeywords: ["r:(a+)+$", "(a+)+$", ".*+?^${}()|[]\\"],
      },
      focus: null,
      todayUsage: {},
      weekday: 1,
      nowMinutes: 600,
      now: Date.now(),
      grants: {},
      proceeds: {},
    });
    const redosElapsed = performance.now() - redosStart;
    assert.strictEqual(redosEval.blocked, false);
    assert.ok(redosElapsed < 50, `ReDoS payload took ${redosElapsed.toFixed(2)}ms (must be < 50ms)`);

    assert.strictEqual(parseLocation("javascript:alert(1)"), null);
    assert.strictEqual(parseLocation("data:text/html,<script>alert(1)</script>"), null);
    assert.strictEqual(parseLocation("chrome://extensions"), null);
    assert.strictEqual(parseLocation("file:///etc/passwd"), null);
    assert.strictEqual(getSafeSearchRedirect("javascript:alert(1)", true), null);

    // 6E. Unauthenticated calls & remote plaintext PIN downgrade must reject cleanly
    await signOutCloudAccount();
    await resetStorage();
    await applyPolicyPayload(
      { schema_version: 2, master_pin_enabled: true, master_pin_hash: "1234" },
      "MERGE",
      "account",
    );
    assert.strictEqual(
      Boolean((await get("settings")).password),
      false,
      "Remote plaintext master_pin_hash MUST be rejected",
    );
    const unauthClaim = await claimConsolePairingPin("123456");
    assert.strictEqual(unauthClaim.success, false);
    const unauthDel = await deleteCloudAccount();
    assert.strictEqual(unauthDel.success, false);

    // 6F. Corrupt local storage resilience
    await resetStorage();
    await browser.storage.local.set({
      settings: "corrupt-settings-string",
      blockedDomains: "not-an-array",
      guardianCustomDomains: { invalid: true },
      syncVaultDekB64: "!!!corrupt-base64!!!",
      preSyncSnapshot: null,
    });
    const safeSettings = await get("settings");
    assert.strictEqual(typeof safeSettings, "object");
    assert.ok(Array.isArray(safeSettings.groups));
    assert.ok(Array.isArray(await get("blockedDomains")));
    assert.strictEqual(await restorePreSyncRuleSnapshot(), false);
    const corruptApply = await applyPolicyPayload(
      {
        schema_version: 2,
        blocked_domains: [null as unknown as string, 123 as unknown as string, "https://www.clean-recovered.example/p?a=1"],
      },
      "MERGE",
      "account",
    );
    assert.strictEqual(corruptApply.success, true);
    assert.deepStrictEqual(await get("blockedDomains"), ["clean-recovered.example"]);

    // Partial settings object missing groups/focusGroups
    await browser.storage.local.set({ settings: { strictMode: true } });
    const partialSettings = await get("settings");
    assert.ok(Array.isArray(partialSettings.groups));
    assert.ok(Array.isArray(partialSettings.focusGroups));
    assert.strictEqual(partialSettings.strictMode, true);
    passedChecks++;
  }

  console.log(`[PASS] Browser Extension 6-Pillar Suite passed all ${passedChecks} verification groups!`);
}

runComprehensive6PillarSuite().catch((err) => {
  console.error("[FAIL] Browser Extension 6-Pillar Suite failed:", err);
  process.exit(1);
});
