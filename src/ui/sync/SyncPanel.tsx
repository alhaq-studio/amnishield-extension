import { useEffect, useState } from "react";
import { Toggle, btnPrimary, btnOutline, btnGhost, inputCls, selectCls } from "../components";
import { verifyPassword } from "../../lib/password";
import { get } from "../../lib/storage";
import type { Settings, UserProfileConfig } from "../../lib/types";
import {
  getCloudSyncStatus,
  initializeOrUnlockVault,
  lockSyncVault,
  pullAndApplyCloudPolicy,
  pushLocalPolicyToCloud,
  restorePreSyncRuleSnapshot,
  syncBidirectional,
  sendCloudEmailOtp,
  signInCloudAccount,
  signOutCloudAccount,
  signUpCloudAccount,
  unpairConsoleDevice,
  verifyCloudEmailOtp,
  checkDeviceQuota,
  MAX_PAIRED_DEVICES,
  type ApplyMode,
  type CloudSyncStatus,
  type PairingResult,
} from "../../lib/cloudSync";
import { PairDeviceModal } from "../PairDeviceModal";
import { SyncConflictResolutionModal } from "../SyncConflictResolutionModal";
import { isAdminPortalEnabled } from "../../lib/featureGates";

export function SyncPanel({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (next: Settings) => void;
}) {
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus | null>(null);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authOtpCode, setAuthOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [authMode, setAuthMode] = useState<"otp" | "signin" | "signup">("otp");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncBanner, setSyncBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [showPullModal, setShowPullModal] = useState(false);
  const [showPushChoiceModal, setShowPushChoiceModal] = useState(false);
  const [pushPinInput, setPushPinInput] = useState("");
  const [vaultPassphrase, setVaultPassphrase] = useState("");

  const [showPairModal, setShowPairModal] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [pendingPairingResult, setPendingPairingResult] = useState<PairingResult | null>(null);
  const [activeDeviceCount, setActiveDeviceCount] = useState<number>(0);
  const [maxDevices, setMaxDevices] = useState<number>(MAX_PAIRED_DEVICES);
  const [localBlockedDomains, setLocalBlockedDomains] = useState<string[]>([]);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileDraft, setProfileDraft] = useState<UserProfileConfig>(
    settings.userProfile ?? {
      displayName: "",
      email: "",
      bio: "",
      role: "personal",
      dailyGoalMinutes: 120,
    },
  );

  const refreshSyncStatus = async () => {
    const st = await getCloudSyncStatus();
    setSyncStatus(st);
    setMaxDevices(st.maxDevices || MAX_PAIRED_DEVICES);
    const targetUserId = st.userId || st.ownerId;
    if (targetUserId) {
      const q = await checkDeviceQuota(targetUserId, st.deviceId);
      setActiveDeviceCount(q.activeCount > 0 ? q.activeCount : st.isPairedWithConsole ? 1 : 0);
      if (q.maxDevices) setMaxDevices(q.maxDevices);
    } else {
      setActiveDeviceCount(st.isPairedWithConsole ? 1 : 0);
    }
  };

  useEffect(() => {
    void refreshSyncStatus();
    void get("blockedDomains").then((d) => setLocalBlockedDomains(d ?? []));
    const openPairFromHash = () => {
      if (typeof window !== "undefined" && window.location.hash === "#pair") {
        setShowPairModal(true);
      }
    };
    openPairFromHash();
    window.addEventListener("hashchange", openPairFromHash);
    return () => window.removeEventListener("hashchange", openPairFromHash);
  }, []);

  useEffect(() => {
    if (settings.userProfile) {
      setProfileDraft((prev) => ({ ...prev, ...settings.userProfile }));
    }
  }, [settings.userProfile]);

  useEffect(() => {
    if (!showPushChoiceModal && !showPullModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowPushChoiceModal(false);
        setShowPullModal(false);
        setPushPinInput("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPushChoiceModal, showPullModal]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onChange({
      ...settings,
      userProfile: {
        ...profileDraft,
        displayName: profileDraft.displayName?.trim() || "",
        email: profileDraft.email?.trim() || syncStatus?.userEmail || "",
        bio: profileDraft.bio?.trim() || "",
        role: profileDraft.role || "personal",
        dailyGoalMinutes: Number(profileDraft.dailyGoalMinutes) || 120,
      },
    });
    setSyncBanner({ type: "success", text: "Profile preferences saved." });
    setProfileOpen(false);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      if (authMode === "otp") {
        if (!otpSent) {
          const res = await sendCloudEmailOtp(authEmail);
          setSyncBanner({ type: res.success ? "success" : "error", text: res.message });
          if (res.success) {
            setOtpSent(true);
          }
          return;
        }
        const res = await verifyCloudEmailOtp(authEmail, authOtpCode);
        setSyncBanner({ type: res.success ? "success" : "error", text: res.message });
        if (res.success) {
          setAuthOtpCode("");
          setOtpSent(false);
          const refreshedSettings = await get("settings");
          if (refreshedSettings) {
            onChange(refreshedSettings);
          }
          await refreshSyncStatus();
        }
        return;
      }

      const res =
        authMode === "signin"
          ? await signInCloudAccount(authEmail, authPassword)
          : await signUpCloudAccount(authEmail, authPassword, profileDraft.displayName);
      setSyncBanner({ type: res.success ? "success" : "error", text: res.message });
      if (res.success) {
        setAuthPassword("");
        const refreshedSettings = await get("settings");
        if (refreshedSettings) {
          onChange(refreshedSettings);
        }
        await refreshSyncStatus();
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const verifySettingsPassword = async (actionLabel: string): Promise<boolean> => {
    if (!settings.password) return true;
    const entered = window.prompt(`Enter your Settings Password to ${actionLabel}:`);
    if (!entered || !(await verifyPassword(entered, settings.password))) {
      setSyncBanner({ type: "error", text: `Incorrect Settings Password. ${actionLabel} cancelled.` });
      return false;
    }
    return true;
  };

  const handleSignOut = async () => {
    if (!(await verifySettingsPassword("sign out of AmniShield Cloud"))) return;
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      await signOutCloudAccount();
      await refreshSyncStatus();
      setSyncBanner({ type: "success", text: "Signed out of AmniShield Cloud Account." });
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePairingSuccess = (res: PairingResult) => {
    setPendingPairingResult(res);
    setShowConflictModal(true);
    setSyncBanner({
      type: "success",
      text: res.message || "Pairing handshake connected. Please choose your active rules.",
    });
    void refreshSyncStatus();
  };

  const handleUnpair = async () => {
    if (syncStatus?.isConsoleManaged && settings.password) {
      const entered = window.prompt("Supervised device: enter Master/Device Lock PIN to unpair:");
      if (!entered || !(await verifyPassword(entered, settings.password))) {
        setSyncBanner({ type: "error", text: "Invalid Lock PIN. Unpair cancelled." });
        return;
      }
    }
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      await unpairConsoleDevice();
      await refreshSyncStatus();
      setSyncBanner({ type: "success", text: "Device unpaired from Web Sync Hub." });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleUnlockVaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      const res = await initializeOrUnlockVault(vaultPassphrase);
      setSyncBanner({ type: res.success ? "success" : "error", text: res.message });
      if (res.success) {
        setVaultPassphrase("");
        await refreshSyncStatus();
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const handleLockVault = async () => {
    if (!(await verifySettingsPassword("lock the Sync Vault"))) return;
    setSyncBusy(true);
    try {
      await lockSyncVault();
      await refreshSyncStatus();
      setSyncBanner({ type: "success", text: "Sync Vault locked. Passphrase key cleared from storage." });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleExecutePull = async (mode: ApplyMode) => {
    setShowPullModal(false);
    if (mode === "FORCE_REPLACE" && !(await verifySettingsPassword("force-overwrite local rules"))) return;
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      const summary = await pullAndApplyCloudPolicy(mode);
      setSyncBanner({
        type: summary.success ? "success" : "error",
        text: summary.message,
      });
      await refreshSyncStatus();
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePushTarget = async (target: "shared" | "device") => {
    setShowPushChoiceModal(false);
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      const res = await pushLocalPolicyToCloud(target, pushPinInput || undefined);
      setSyncBanner({
        type: res.success ? "success" : "error",
        text: res.message,
      });
      setPushPinInput("");
      await refreshSyncStatus();
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      const res = await syncBidirectional("shared");
      setSyncBanner({
        type: res.success ? "success" : "error",
        text: res.message,
      });
      await refreshSyncStatus();
    } finally {
      setSyncBusy(false);
    }
  };

  const handleRestoreSnapshot = async () => {
    if (!(await verifySettingsPassword("restore pre-sync backup"))) return;
    setSyncBusy(true);
    setSyncBanner(null);
    try {
      const ok = await restorePreSyncRuleSnapshot();
      setSyncBanner({
        type: ok ? "success" : "error",
        text: ok
          ? "Restored local rules and schedules from pre-sync backup snapshot."
          : "No pre-sync backup snapshot available to restore.",
      });
      await refreshSyncStatus();
    } finally {
      setSyncBusy(false);
    }
  };

  const adminPortalEnabled = isAdminPortalEnabled(syncStatus?.isDeveloperAdmin);
  const statusBadgeLabel = adminPortalEnabled
    ? syncStatus?.mode === "console_managed"
      ? "Console Managed"
      : syncStatus?.mode === "personal_cloud"
      ? "Cloud Sync"
      : "Standalone"
    : syncStatus?.mode === "personal_cloud" || syncStatus?.mode === "console_managed"
    ? "Cloud Sync"
    : "Standalone";

  return (
    <div className="flex flex-col gap-6">
      {/* Explicit Push Target Choice Modal */}
      {showPushChoiceModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="push-choice-modal-title"
        >
          <div className="card w-full max-w-md p-6 flex flex-col gap-4 border border-line shadow-2xl">
            <h3 id="push-choice-modal-title" className="font-semibold text-base text-ink">
              Push Local Browser Rules to Cloud
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              Choose whether to merge your browser rules into the Shared Policy (preserving Android-only &amp; Desktop
              rules untouched) or save a Custom Override for this browser only.
            </p>
            {syncStatus?.isConsoleManaged && settings.password && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="push-pin-input" className="text-xs font-medium text-ink">
                  Supervised Lock PIN Required
                </label>
                <input
                  id="push-pin-input"
                  type="password"
                  placeholder="Enter Lock PIN..."
                  value={pushPinInput}
                  onChange={(e) => setPushPinInput(e.target.value)}
                  className={inputCls}
                />
              </div>
            )}
            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handlePushTarget("shared")}
                className={`${btnPrimary} w-full justify-center`}
              >
                Push to Shared Policy (All Inheriting Devices)
              </button>
              <button
                type="button"
                onClick={() => void handlePushTarget("device")}
                className={`${btnOutline} w-full justify-center`}
              >
                Save as Custom Rules for This Browser Only
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPushChoiceModal(false);
                  setPushPinInput("");
                }}
                className={`${btnGhost} py-1.5 text-center`}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Warning / Confirmation Modal for Pull / Force Apply Remote Rules */}
      {showPullModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pull-policy-modal-title"
        >
          <div className="card w-full max-w-md p-6 flex flex-col gap-4 border border-line shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500 border border-amber-500/30">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                  />
                </svg>
              </div>
              <div>
                <h3 id="pull-policy-modal-title" className="font-semibold text-base text-ink">
                  Pull / Force Apply Remote Rules &amp; Policies
                </h3>
                <p className="text-xs text-muted mt-1 leading-relaxed">
                  {adminPortalEnabled
                    ? "Pulling remote rules fetches the latest schedules, blocked websites, keywords, categories, and short-form video limits from your Cloud Account or Admin Console."
                    : "Pulling remote rules fetches the latest schedules, blocked websites, keywords, categories, and short-form video limits from your Cloud Account."}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-surface-2/80 border border-line p-3.5 text-xs text-muted space-y-1.5">
              <p className="text-ink font-medium">How would you like to apply remote rules?</p>
              <p>
                <strong>Force Apply (Overwrite Local):</strong> Replaces conflicting local domain lists, keywords,
                categories, and policy schedules with the remote policy. An automatic local backup snapshot is saved
                first so you can restore anytime.
              </p>
              <p>
                <strong>Merge with Local Rules:</strong> Combines remote blocked domains, keywords, categories, and
                schedules with your existing local rules without removing local entries.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleExecutePull("FORCE_REPLACE")}
                className={`${btnPrimary} w-full justify-center`}
              >
                Force Apply (Overwrite Local)
              </button>
              <button
                type="button"
                onClick={() => void handleExecutePull("MERGE")}
                className={`${btnOutline} w-full justify-center`}
              >
                Merge with Local Rules
              </button>
              <button
                type="button"
                onClick={() => setShowPullModal(false)}
                className={`${btnGhost} py-1.5 text-center`}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account, Profile & Cloud Sync Hub */}
      <section className="card p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold">
              {adminPortalEnabled ? "Cloud Sync & Pairing" : "Cloud Sync"}
            </h2>
            <p className="text-xs text-muted leading-normal mt-1">
              {adminPortalEnabled
                ? "Pair with the Web Admin Console or sign in to sync rules, schedules, and limits across Android, Windows, and Browser."
                : "Sign in with your AmniShield Cloud Account to sync E2EE encrypted rules, schedules, and limits across Android, Windows, and Browser."}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              adminPortalEnabled && syncStatus?.mode === "console_managed"
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                : syncStatus?.mode === "personal_cloud" || syncStatus?.mode === "console_managed"
                ? "bg-accent/15 text-accent border-accent/30"
                : "bg-surface-2 text-muted border-line"
            }`}
          >
            {statusBadgeLabel}
          </span>
        </div>

        {/* Setup Architecture Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-surface-2/70 border border-line p-3.5">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-ink">Architecture Mode</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  settings.accountMode === "cloud_sync"
                    ? "bg-[#3b82f6]/20 text-[#60a5fa] border-[#3b82f6]/30"
                    : "bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
                }`}
              >
                {settings.accountMode === "cloud_sync" ? "Cloud Sync Active" : "Offline Standalone"}
              </span>
            </div>
            <p className="text-xs text-muted mt-0.5">
              {settings.accountMode === "cloud_sync"
                ? adminPortalEnabled
                  ? "Multi-device cloud synchronization enabled. Rules sync across Android, Windows, and Web Console."
                  : "Multi-device E2EE cloud synchronization enabled. Rules sync across Android, Windows, and Browser."
                : "Complete offline standalone mode. 100% on-device rules, schedules, and license checks with zero network requests."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const nextMode = settings.accountMode === "cloud_sync" ? "standalone" : "cloud_sync";
              const isCloud = nextMode === "cloud_sync";
              onChange({
                ...settings,
                accountMode: nextMode,
                syncRulesEnabled: isCloud,
                personalCloudSyncEnabled: isCloud,
                syncAppUsageEnabled: isCloud,
              });
              setSyncBanner({
                type: "success",
                text: isCloud
                  ? "Switched to Ecosystem Cloud Sync Mode."
                  : "Switched to Complete Offline Standalone Mode. Zero remote network calls.",
              });
              void refreshSyncStatus();
            }}
            className={`${btnOutline} text-xs py-1.5 px-3 shrink-0`}
          >
            {settings.accountMode === "cloud_sync" ? "Switch to Offline Standalone" : "Switch to Cloud Sync Mode"}
          </button>
        </div>

        {/* Unified Sync Status Header */}
        <div className="rounded-xl bg-surface-2/60 border border-line p-3.5 text-xs flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Device Name:</span>
            <span className="font-semibold text-ink truncate max-w-[210px]">{syncStatus?.deviceName || "AmniShield Browser Extension"}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Active Scope:</span>
            <span className="font-semibold text-ink">
              {syncStatus?.policyScope === "custom"
                ? "Custom Device Policy"
                : syncStatus?.policyScope === "profile"
                ? `Profile: ${syncStatus.profileName || "Assigned"}`
                : "Following: Shared Policy"}
            </span>
          </div>
          {adminPortalEnabled && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Supervision &amp; PIN Mode:</span>
              <span className="font-medium text-ink">
                {syncStatus?.isConsoleManaged ? "Supervised" : "Self-Managed"} &bull;{" "}
                {syncStatus?.pinScope === "device"
                  ? "Device PIN"
                  : syncStatus?.pinScope === "none"
                  ? "No PIN"
                  : "Shared PIN"}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Last Applied Version:</span>
            <span className="font-mono text-ink">
              {syncStatus?.appliedPolicyVersion ? `v${syncStatus.appliedPolicyVersion}` : "Pending Sync"}
            </span>
          </div>
          {(syncStatus?.userEmail || settings.userProfile?.email) && (
            <div className="flex items-center justify-between">
              <span className="text-muted">
                {syncStatus?.isLoggedIn ? "Cloud Account:" : "Local profile email (not signed in):"}
              </span>
              <span className="font-mono text-ink">
                {syncStatus?.isLoggedIn ? syncStatus.userEmail : settings.userProfile?.email}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between pt-1 border-t border-line/60">
            <span className="text-muted">
              {syncStatus?.lastSyncedAt ? `Synced ${new Date(syncStatus.lastSyncedAt).toLocaleString()}` : "Never synced"}
            </span>
            {adminPortalEnabled && (
              <a
                href="https://app.amnishield.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-accent hover:underline"
              >
                Open Web Sync Hub
              </a>
            )}
          </div>
        </div>

        {/* E2EE Sync Vault Passphrase Card */}
        <div className="rounded-xl bg-surface-2/60 border border-line p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-xs text-ink">Sync Vault Passphrase (Zero-Knowledge E2EE)</p>
              <p className="text-[11px] text-muted mt-0.5">
                Enter once during setup; do not share with the device user. Distinct from Account Sign-In and Lock PIN.
              </p>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                syncStatus?.vaultUnlocked
                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-500 border-amber-500/30"
              }`}
            >
              {syncStatus?.vaultUnlocked ? "Vault Unlocked" : "Vault Locked"}
            </span>
          </div>
          {syncStatus?.vaultUnlocked ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted">256-bit DEK active for AES-256-GCM policy sync.</span>
              <button type="button" onClick={() => void handleLockVault()} className={`${btnOutline} text-xs py-1 px-3`}>
                Lock Vault
              </button>
            </div>
          ) : (
            <form onSubmit={handleUnlockVaultSubmit} className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                placeholder="Sync Vault Passphrase (min 8 chars)..."
                value={vaultPassphrase}
                onChange={(e) => setVaultPassphrase(e.target.value)}
                className={`${inputCls} flex-1`}
                minLength={8}
                required
              />
              <button type="submit" disabled={syncBusy || !syncStatus?.isLoggedIn} className={`${btnPrimary} text-xs py-1.5 px-3.5 shrink-0`}>
                Unlock Vault
              </button>
            </form>
          )}
        </div>

        {syncBanner && (
          <div
            className={`rounded-xl p-3 text-xs font-medium border ${
              syncBanner.type === "success"
                ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                : "bg-red-500/10 text-red-400 border-red-500/30"
            }`}
          >
            {syncBanner.text}
          </div>
        )}

        {/* Cloud Account Sign-In & Profile Setup */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-sm">AmniShield Cloud Account &amp; Profile</p>
              <p className="text-xs text-muted mt-0.5">
                {adminPortalEnabled
                  ? "Sign in with your personal AmniShield account (Email OTP or Password) to sync rules and pair devices."
                  : "Sign in with your personal AmniShield account (Email OTP or Password) to sync rules across your devices."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="text-xs font-medium text-accent hover:underline cursor-pointer"
            >
              {profileOpen ? "Hide Profile" : "Edit Profile"}
            </button>
          </div>

          {syncStatus?.isLoggedIn ? (
            <div className="flex items-center justify-between rounded-xl bg-surface-2/50 border border-line px-3.5 py-2.5 text-xs">
              <span>
                Signed in as <strong>{syncStatus.userEmail}</strong>
              </span>
              <button type="button" onClick={() => void handleSignOut()} className="text-accent hover:underline">
                Sign Out
              </button>
            </div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("otp");
                    setSyncBanner(null);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    authMode === "otp"
                      ? "bg-accent/15 text-accent border-accent/40"
                      : "bg-surface-2 text-muted border-line hover:text-ink"
                  }`}
                >
                  Email Code (OTP)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signin");
                    setOtpSent(false);
                    setSyncBanner(null);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    authMode === "signin"
                      ? "bg-accent/15 text-accent border-accent/40"
                      : "bg-surface-2 text-muted border-line hover:text-ink"
                  }`}
                >
                  Password Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setOtpSent(false);
                    setSyncBanner(null);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    authMode === "signup"
                      ? "bg-accent/15 text-accent border-accent/40"
                      : "bg-surface-2 text-muted border-line hover:text-ink"
                  }`}
                >
                  Create Account
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  placeholder="Account email..."
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  className={`${inputCls} flex-1`}
                  required
                />
                {authMode === "otp" ? (
                  otpSent && (
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="6 to 8-digit code..."
                      value={authOtpCode}
                      onChange={(e) => setAuthOtpCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
                      className={`${inputCls} flex-1`}
                      required
                    />
                  )
                ) : (
                  <input
                    type="password"
                    placeholder="Password..."
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className={`${inputCls} flex-1`}
                    required
                  />
                )}
              </div>
              <div className="flex items-center gap-3">
                <button type="submit" disabled={syncBusy} className={`${btnPrimary} text-xs`}>
                  {authMode === "otp"
                    ? otpSent
                      ? "Verify & Sign In"
                      : "Send Email Code"
                    : authMode === "signin"
                      ? "Sign In"
                      : "Create Account"}
                </button>
                {authMode === "otp" && otpSent && (
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => {
                      setOtpSent(false);
                      setAuthOtpCode("");
                    }}
                    className="text-xs text-muted hover:text-ink"
                  >
                    Resend / Change email
                  </button>
                )}
              </div>
            </form>
          )}

          {profileOpen && (
            <form
              onSubmit={handleSaveProfile}
              className="mt-2 rounded-2xl bg-surface-2/40 border border-line p-4 flex flex-col gap-3"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Profile Setup</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Display Name"
                  value={profileDraft.displayName ?? ""}
                  onChange={(e) => setProfileDraft({ ...profileDraft, displayName: e.target.value })}
                  className={inputCls}
                />
                <select
                  value={profileDraft.role ?? "personal"}
                  onChange={(e) => setProfileDraft({ ...profileDraft, role: e.target.value })}
                  className={selectCls}
                >
                  <option value="personal">Personal Profile</option>
                  <option value="student">Student / Study</option>
                  <option value="work">Professional / Work</option>
                  <option value="parent">Parent / Family Guardian</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs text-muted flex items-center gap-2">
                  Daily Screen-Time Goal (min):
                  <input
                    type="number"
                    min={15}
                    max={720}
                    value={profileDraft.dailyGoalMinutes ?? 120}
                    onChange={(e) =>
                      setProfileDraft({ ...profileDraft, dailyGoalMinutes: Math.max(15, Number(e.target.value)) })
                    }
                    className={`${inputCls} w-20`}
                  />
                </label>
                <input
                  type="text"
                  placeholder="Bio or Focus Intention"
                  value={profileDraft.bio ?? ""}
                  onChange={(e) => setProfileDraft({ ...profileDraft, bio: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button type="submit" className={`${btnPrimary} text-xs`}>
                  Save Profile
                </button>
                <button type="button" onClick={() => setProfileOpen(false)} className={`${btnGhost} text-xs`}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>

        {adminPortalEnabled && (
          <>
            <hr className="border-line" />

            {/* Device Pairing (QR Code & 6-Digit PIN) */}
            <div id="pair-section" className="flex flex-col gap-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-sm">Device Pairing (QR Code &amp; 6-Digit PIN)</p>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-state border border-line text-muted">
                      Slot usage: {activeDeviceCount} / {maxDevices}
                    </span>
                  </div>
                  <p className="text-xs text-muted mt-0.5">
                    Pair with your Android Phone or Web Admin Console using symmetric QR code scan or 6-digit PIN.
                  </p>
                  {!syncStatus?.isLoggedIn && !syncStatus?.isPairedWithConsole && (
                    <p className="text-[11px] text-amber-400 mt-1">
                      Sign in to your AmniShield Cloud Account above before pairing or syncing with cloud devices.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncBusy || (!syncStatus?.isLoggedIn && !syncStatus?.isPairedWithConsole)}
                    onClick={() => setShowPairModal(true)}
                    className={`${btnPrimary} text-xs py-1.5 px-3.5 disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    Pair Device (QR / PIN)
                  </button>
                  {syncStatus?.isPairedWithConsole && (
                    <button type="button" onClick={() => void handleUnpair()} className={`${btnOutline} text-xs py-1.5 px-3`}>
                      Unpair
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        <hr className="border-line" />

        {/* Primary Action Buttons: Sync Now, Pull / Force Apply, Push to Cloud, Restore Backup */}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={syncBusy || (!syncStatus?.isLoggedIn && !syncStatus?.isPairedWithConsole)}
            onClick={() => void handleSyncNow()}
            className={`${btnPrimary} text-xs disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            Sync Now
          </button>
          <button
            type="button"
            disabled={syncBusy || (!syncStatus?.isLoggedIn && !syncStatus?.isPairedWithConsole)}
            onClick={() => setShowPullModal(true)}
            className={`${btnOutline} text-xs disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            Pull / Force Apply Remote Rules
          </button>
          <button
            type="button"
            disabled={syncBusy || (!syncStatus?.isLoggedIn && !syncStatus?.isPairedWithConsole)}
            onClick={() => setShowPushChoiceModal(true)}
            className={`${btnOutline} text-xs disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            Push Current Rules to Cloud
          </button>
          {syncStatus?.hasPreSyncSnapshot && (
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => void handleRestoreSnapshot()}
              className={`${btnOutline} text-xs`}
              title={
                syncStatus.preSyncSnapshotTimestamp
                  ? `Backup saved ${new Date(syncStatus.preSyncSnapshotTimestamp).toLocaleString()}`
                  : "Restore pre-sync local backup"
              }
            >
              Restore Pre-Sync Local Backup
            </button>
          )}
        </div>
      </section>

      {/* Deduplicated Companion & Sync Preferences Card */}
      <section className="card p-6 flex flex-col gap-5">
        <div>
          <h3 className="font-semibold text-sm">Companion &amp; Sync Preferences</h3>
          <p className="text-xs text-muted leading-normal mt-1">
            Control local Windows desktop companion sync, browsing metrics upload, and smart rule suggestions.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <p className="font-semibold text-sm">Local Windows App Sync</p>
              <span className="px-1.5 py-0.2 rounded text-[10px] bg-emerald-500/10 text-emerald-400 font-medium">
                Auto-Detect
              </span>
            </div>
            <p className="text-xs text-muted mt-1 leading-normal">
              Accept live rule pushes from the local AmniShield Windows desktop daemon when running.
            </p>
          </div>
          <Toggle
            on={settings.syncRulesEnabled ?? true}
            onChange={(v) => onChange({ ...settings, syncRulesEnabled: v })}
          />
        </div>
        {(settings.syncRulesEnabled ?? true) && (
          <div className="ml-12 mt-1">
            <a
              href="https://github.com/alhaq-studio/amnishield-windows/releases/latest"
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1.5 text-[11px] text-primary font-medium hover:underline transition"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-3.5 w-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"
                />
              </svg>
              <span>Don't have it yet? Download AmniShield Windows App</span>
            </a>
          </div>
        )}

        <hr className="border-line" />

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm">Sync Website Browsing Metrics</p>
            <p className="text-xs text-muted mt-1 leading-normal">
              Sync web domain browsing duration to analyze time spent on productivity across devices.
            </p>
          </div>
          <Toggle
            on={settings.syncWebUsageEnabled ?? true}
            onChange={(v) => onChange({ ...settings, syncWebUsageEnabled: v })}
          />
        </div>

        <hr className="border-line" />

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm">Smart AI Recommendations</p>
            <p className="text-xs text-muted mt-1 leading-normal">
              Enable AI assistance for smart blocking suggestions and schedule optimization.
            </p>
          </div>
          <Toggle
            on={settings.smartRecommendationsEnabled ?? true}
            onChange={(v) => onChange({ ...settings, smartRecommendationsEnabled: v })}
          />
        </div>
      </section>

      {adminPortalEnabled && (
        <>
          <PairDeviceModal
            isOpen={showPairModal}
            onClose={() => {
              setShowPairModal(false);
              if (typeof window !== "undefined" && window.location.hash === "#pair") {
                window.history.replaceState(null, "", window.location.pathname + window.location.search);
              }
            }}
            onPairingComplete={handlePairingSuccess}
            activeDeviceCount={activeDeviceCount}
            maxDevices={maxDevices}
          />

          <SyncConflictResolutionModal
            isOpen={showConflictModal}
            onClose={() => {
              setShowConflictModal(false);
              setPendingPairingResult(null);
              void refreshSyncStatus();
            }}
            onResolved={(choice) => {
              setSyncBanner({
                type: "success",
                text:
                  choice === "remote"
                    ? "Remote rules and Master PIN applied successfully."
                    : "Extension rules synchronized and pushed to cloud successfully.",
              });
              setPendingPairingResult(null);
              void refreshSyncStatus();
            }}
            remotePayload={pendingPairingResult?.policyPayload ?? null}
            isManaged={Boolean(pendingPairingResult?.isManaged)}
            pairingMeta={{
              deviceId: pendingPairingResult?.deviceId,
              ownerId: pendingPairingResult?.ownerId,
              deviceName: pendingPairingResult?.deviceName,
            }}
            localSettings={settings}
            localBlockedDomains={localBlockedDomains}
          />
        </>
      )}
    </div>
  );
}

export default SyncPanel;
