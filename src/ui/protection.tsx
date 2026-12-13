import { useEffect, useState } from "react";
import { Toggle, btnPrimary, btnOutline, btnGhost, inputCls, selectCls } from "./components";
import { hashPassword, hashSecurityAnswer, verifyPassword } from "../lib/password";
import { get } from "../lib/storage";
import {
  defaultFocusModePolicy,
  defaultReelBlocker,
  type ReelBlockerConfig,
  type Settings,
  type UserProfileConfig,
} from "../lib/types";
import {
  getCloudSyncStatus,
  initializeOrUnlockVault,
  lockSyncVault,
  pullAndApplyCloudPolicy,
  pushLocalPolicyToCloud,
  restorePreSyncRuleSnapshot,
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
} from "../lib/cloudSync";
import { PairDeviceModal } from "./PairDeviceModal";
import { SyncConflictResolutionModal } from "./SyncConflictResolutionModal";
import { pollGuardianStatus, postExtensionEnforcement } from "../lib/guardianSync";
import { isAdminPortalEnabled } from "../lib/featureGates";

const AVAILABLE_CATEGORIES: { id: string; label: string }[] = [
  { id: "adult", label: "Adult / NSFW" },
  { id: "harmful", label: "Harmful & Vice" },
  { id: "gambling", label: "Gambling & Betting" },
  { id: "social", label: "Social Media" },
  { id: "dating", label: "Dating" },
  { id: "shorts", label: "Short-Form Videos" },
];

export function ProtectionPanel({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (next: Settings) => void;
}) {
  const [passwordInput, setPasswordInput] = useState("");
  const [questionInput, setQuestionInput] = useState(settings.securityQuestion || "");
  const [answerInput, setAnswerInput] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [showQuestionForm, setShowQuestionForm] = useState(false);

  // Cloud Sync & Account / Console Pairing State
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

  // Pair & Rule Conflict Resolution Modals
  const [showPairModal, setShowPairModal] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [pendingPairingResult, setPendingPairingResult] = useState<PairingResult | null>(null);
  const [activeDeviceCount, setActiveDeviceCount] = useState<number>(0);
  const [maxDevices, setMaxDevices] = useState<number>(MAX_PAIRED_DEVICES);
  const [localBlockedDomains, setLocalBlockedDomains] = useState<string[]>([]);

  // Profile Setup State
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

  // Keyword Filter input
  const [keywordInput, setKeywordInput] = useState("");

  // Windows Guardian Uninstall Prevention State
  const [guardianOnline, setGuardianOnline] = useState(false);
  const [guardianEnforced, setGuardianEnforced] = useState(false);
  const [guardianChecking, setGuardianChecking] = useState(true);
  const [guardianBusy, setGuardianBusy] = useState(false);
  const [guardianFeedback, setGuardianFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const refreshGuardianEnforcement = async () => {
    setGuardianChecking(true);
    try {
      const localStatus = await pollGuardianStatus();
      if (localStatus && localStatus.status === "online") {
        setGuardianOnline(true);
        if (typeof localStatus.extension_enforced === "boolean") {
          setGuardianEnforced(localStatus.extension_enforced);
        } else {
          const cached = await get("guardianExtensionEnforced");
          setGuardianEnforced(Boolean(cached));
        }
      } else {
        setGuardianOnline(false);
        const cached = await get("guardianExtensionEnforced");
        setGuardianEnforced(Boolean(cached));
      }
    } finally {
      setGuardianChecking(false);
    }
  };

  const handleToggleExtensionEnforcement = async (nextEnabled: boolean) => {
    setGuardianFeedback(null);
    if (!guardianOnline) {
      setGuardianFeedback({
        type: "error",
        text: "AmniShield Windows Guardian is not running on this PC.",
      });
      return;
    }

    if (!nextEnabled && settings.password) {
      const entered = window.prompt("Enter your Settings Password to disable uninstall prevention:");
      if (!entered || !(await verifyPassword(entered, settings.password))) {
        setGuardianFeedback({
          type: "error",
          text: "Incorrect Settings Password. Uninstall prevention remains locked.",
        });
        return;
      }
    }

    setGuardianBusy(true);
    try {
      const res = await postExtensionEnforcement(nextEnabled);
      if (res.success) {
        const applied = Boolean(res.extension_enforced ?? nextEnabled);
        setGuardianEnforced(applied);
        setGuardianFeedback({
          type: "success",
          text: applied
            ? "Uninstall prevention enabled. Chrome & Edge policies locked (restart browser if needed to reflect UI lock)."
            : "Uninstall prevention disabled. Browser extension policies cleared.",
        });
      } else {
        setGuardianFeedback({
          type: "error",
          text: res.error || "Failed to update Windows Guardian uninstall prevention.",
        });
      }
    } finally {
      setGuardianBusy(false);
    }
  };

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
    void refreshGuardianEnforcement();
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

  const reelCfg: ReelBlockerConfig = settings.reelBlocker ?? defaultReelBlocker();
  const updateReelCfg = (patch: Partial<ReelBlockerConfig>) => {
    onChange({
      ...settings,
      reelBlocker: { ...reelCfg, ...patch },
    });
  };

  const toggleCategory = (catId: string) => {
    const current = new Set((settings.blockedCategories ?? []).map((c) => c.toLowerCase()));
    if (current.has(catId)) current.delete(catId);
    else current.add(catId);
    const nextCats = Array.from(current);
    onChange({
      ...settings,
      blockedCategories: nextCats,
      adultContentEnabled: nextCats.includes("adult") ? true : settings.adultContentEnabled,
      harmfulContentEnabled: nextCats.includes("harmful") ? true : settings.harmfulContentEnabled,
    });
  };

  const handleAddKeyword = () => {
    const clean = keywordInput.trim().toLowerCase();
    if (!clean) return;
    const existing = settings.blockedKeywords ?? [];
    if (!existing.includes(clean)) {
      onChange({
        ...settings,
        blockedKeywords: [...existing, clean],
      });
    }
    setKeywordInput("");
  };

  const handleRemoveKeyword = (kw: string) => {
    onChange({
      ...settings,
      blockedKeywords: (settings.blockedKeywords ?? []).filter((k) => k !== kw),
    });
  };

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

  const handleSignOut = async () => {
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

  const handleRestoreSnapshot = async () => {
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

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("");
    setError("");

    if (passwordInput.length < 4) {
      setError("Password must be at least 4 characters long.");
      return;
    }

    const hashed = await hashPassword(passwordInput);
    onChange({ ...settings, password: hashed });
    setStatus("Password configured successfully! Bismillah.");
    setPasswordInput("");
  };

  const handleRemovePassword = () => {
    if (
      window.confirm(
        "Are you sure you want to remove password protection? This will allow anyone to modify blocking preferences or disable protection.",
      )
    ) {
      const next = { ...settings };
      delete next.password;
      delete next.securityQuestion;
      delete next.securityAnswer;
      onChange(next);
      setStatus("Password protection removed.");
    }
  };

  const handleSetSecurityQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("");
    setError("");

    if (!questionInput || !answerInput.trim()) {
      setError("Please select a question and provide an answer.");
      return;
    }

    const hashedAnswer = await hashSecurityAnswer(answerInput);
    onChange({
      ...settings,
      securityQuestion: questionInput,
      securityAnswer: hashedAnswer,
    });
    setStatus("Security question configured successfully! Alhamdulillah.");
    setAnswerInput("");
    setShowQuestionForm(false);
  };

  const statusBadgeLabel =
    syncStatus?.mode === "console_managed"
      ? "Console Managed"
      : syncStatus?.mode === "personal_cloud"
      ? "Personal Cloud Sync"
      : "Standalone";
  const adminPortalEnabled = isAdminPortalEnabled(syncStatus?.isDeveloperAdmin);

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
                <label className="text-xs font-medium text-ink">Supervised Lock PIN Required</label>
                <input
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
                  Pulling remote rules fetches the latest schedules, blocked websites, keywords, categories, and
                  short-form video limits from your Cloud Account or Admin Console.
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

      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">AmniShield Protection</h2>
        <p className="text-sm text-muted">
          Configure baseline faith-protection, short-form video filters, cloud policy sync, and screen time controls.
        </p>
      </section>

      {/* Account, Profile & Cloud Sync Hub */}
      <section className="card p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-sm">Cloud Sync, Account &amp; Remote Policies</h3>
            <p className="text-xs text-muted leading-normal mt-1">
              {adminPortalEnabled
                ? "Pair with the Web Admin Console or sign in to sync rules, schedules, and limits across Android, Windows, and Browser."
                : "Sign in or pair via QR / 6-digit PIN to sync E2EE encrypted rules, schedules, and limits across Android, Windows, and Browser."}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              syncStatus?.mode === "console_managed"
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                : syncStatus?.mode === "personal_cloud"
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
                Sign in with your personal AmniShield account (Email OTP or Password) to sync rules and pair devices.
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
                {adminPortalEnabled
                  ? "Pair with your Android Phone or Web Admin Console using symmetric QR code scan or 6-digit PIN."
                  : "Pair with your Android Phone or other AmniShield devices using symmetric QR code scan or 6-digit PIN."}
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

        <hr className="border-line" />

        {/* Primary Action Buttons: Pull / Force Apply, Push to Cloud, Restore Backup */}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={syncBusy || (!syncStatus?.isLoggedIn && !syncStatus?.isPairedWithConsole)}
            onClick={() => setShowPullModal(true)}
            className={`${btnPrimary} text-xs disabled:opacity-50 disabled:cursor-not-allowed`}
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

      {/* Core Faith & Category Filters */}
      <section className="card p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm">Adult/NSFW Content Blocker</p>
            <p className="text-xs text-muted mt-1 leading-normal">
              Blocks pornography and sexually explicit websites. Works strictly at the network level.
            </p>
          </div>
          <Toggle
            on={settings.adultContentEnabled}
            onChange={(v) => onChange({ ...settings, adultContentEnabled: v })}
          />
        </div>

        <hr className="border-line" />

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm">Harmful Content Blocker</p>
            <p className="text-xs text-muted mt-1 leading-normal">
              Blocks gambling, betting, liquor, astrology, interest/riba, and pagan sites.
            </p>
          </div>
          <Toggle
            on={settings.harmfulContentEnabled}
            onChange={(v) => onChange({ ...settings, harmfulContentEnabled: v })}
          />
        </div>

        <hr className="border-line" />

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm">Strict Safe Search</p>
            <p className="text-xs text-muted mt-1 leading-normal">
              Forces Safe Search mode on Google, Bing, DuckDuckGo, Yahoo, and YouTube.
            </p>
          </div>
          <Toggle
            on={settings.safeSearchEnabled}
            onChange={(v) => onChange({ ...settings, safeSearchEnabled: v })}
          />
        </div>

        <hr className="border-line" />

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-sm">Focus Session Lock</p>
            <p className="text-xs text-muted mt-1 leading-normal">
              Prevents exiting active Focus sessions early and enforces hard lock strictness on block screens.
            </p>
          </div>
          <Toggle
            on={
              (settings.focusModePolicy?.strictness ?? 0) >= 1 ||
              settings.focusModePolicy?.allow_early_stop === false
            }
            onChange={(v) =>
              onChange({
                ...settings,
                focusModePolicy: {
                  ...(settings.focusModePolicy ?? defaultFocusModePolicy()),
                  strictness: v ? 1 : 0,
                  allow_early_stop: !v,
                },
              })
            }
          />
        </div>

        <hr className="border-line" />

        <div>
          <p className="font-semibold text-sm mb-2">Protected Categories</p>
          <div className="flex flex-wrap gap-2">
            {AVAILABLE_CATEGORIES.map((cat) => {
              const active = (settings.blockedCategories ?? []).map((c) => c.toLowerCase()).includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? "bg-accent text-bg border-accent"
                      : "bg-surface-2 text-muted border-line hover:text-ink"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Short-Form Video (Reels / Shorts / TikTok) Blocker */}
      <section className="card p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="font-semibold text-sm">Short-Form Video (Reels &amp; Shorts) Blocker</h3>
            <p className="text-xs text-muted mt-1 leading-normal">
              Block addictive vertical video feeds on YouTube Shorts, Instagram Reels, and TikTok while keeping normal
              pages accessible.
            </p>
          </div>
          <Toggle on={reelCfg.enabled} onChange={(enabled) => updateReelCfg({ enabled })} />
        </div>

        {reelCfg.enabled && (
          <div className="flex flex-col gap-3 pt-2 border-t border-line/70">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["youtube", "YouTube Shorts"],
                  ["instagram", "Instagram Reels"],
                  ["tiktok", "TikTok"],
                  ["browser", "All Browser Short Videos"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => updateReelCfg({ [key]: !reelCfg[key] })}
                  className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    reelCfg[key]
                      ? "bg-accent text-bg border-accent"
                      : "bg-surface-2 text-muted border-line hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <label className="flex items-center gap-2 text-muted">
                Enforcement Mode:
                <select
                  value={reelCfg.mode}
                  onChange={(e) => updateReelCfg({ mode: Number(e.target.value) })}
                  className={`${selectCls} w-auto`}
                >
                  <option value={0}>Block Immediately (24/7)</option>
                  <option value={1}>Daily Time Allowance</option>
                </select>
              </label>

              {reelCfg.mode === 1 && (
                <label className="flex items-center gap-2 text-muted">
                  Daily Limit:
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={reelCfg.daily_limit_minutes}
                    onChange={(e) =>
                      updateReelCfg({ daily_limit_minutes: Math.max(1, Number(e.target.value) || 30) })
                    }
                    className={`${inputCls} w-16`}
                  />
                  min
                </label>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Dedicated Keyword Filter Section (Separate from Blocked Domains) */}
      <section className="card p-6 flex flex-col gap-4">
        <div>
          <h3 className="font-semibold text-sm">Blocked Keywords Policy</h3>
          <p className="text-xs text-muted mt-1 leading-normal">
            Block URLs and paths containing specific keywords (kept separate from whole-domain network blocks).
          </p>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Add keyword or path pattern (e.g. casino, /reels)..."
            value={keywordInput}
            onChange={(e) => setKeywordInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddKeyword()}
            className={`${inputCls} flex-1`}
          />
          <button type="button" onClick={handleAddKeyword} className={`${btnOutline} text-xs`}>
            Add Keyword
          </button>
        </div>

        {(settings.blockedKeywords ?? []).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {(settings.blockedKeywords ?? []).map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-2 border border-line text-xs font-mono text-ink"
              >
                {kw}
                <button
                  type="button"
                  onClick={() => handleRemoveKeyword(kw)}
                  className="text-muted hover:text-ink cursor-pointer"
                  aria-label={`Remove keyword ${kw}`}
                >
                  x
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Sync & Cloud Privacy Card */}
      <section className="card p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm">Dual-Sync &amp; Cloud Privacy</h3>
            <p className="text-xs text-muted leading-normal mt-1">
              Synchronize rules across your Android devices, Windows app, and browser extension.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-semibold">
            Sync Hub Active
          </span>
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
            <div className="flex items-center gap-2">
              <p className="font-semibold text-sm">AmniShield Cloud Sync</p>
              <span className="px-1.5 py-0.2 rounded text-[10px] bg-primary/15 text-primary font-medium">
                Cloud Connected
              </span>
            </div>
            <p className="text-xs text-muted mt-1 leading-normal">
              Synchronize custom blocklists and schedules directly with your AmniShield Cloud account.
            </p>
          </div>
          <Toggle
            on={settings.personalCloudSyncEnabled ?? settings.syncAppUsageEnabled ?? true}
            onChange={(v) =>
              onChange({ ...settings, personalCloudSyncEnabled: v, syncAppUsageEnabled: v })
            }
          />
        </div>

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

      {/* Browser Uninstall Prevention (Windows Guardian) */}
      <section className="card p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary border border-primary/25">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-label="Browser uninstall prevention shield"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 3l7 4v5c0 5-3.5 8.5-7 9.5-3.5-1-7-4.5-7-9.5V7l7-4z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9.5 12.5l1.75 1.75L14.75 10.75"
                />
              </svg>
            </div>
            <div>
              <h3 className="font-semibold text-sm">Browser Uninstall Prevention (Windows Guardian)</h3>
              <p className="text-xs text-muted mt-0.5 leading-normal">
                Uses system-level Chrome &amp; Edge policy (ExtensionSettings) and disables Incognito/InPrivate &amp;
                Guest Mode so AmniShield cannot be removed or bypassed.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                !guardianOnline
                  ? "bg-surface-2 text-muted border-line"
                  : guardianEnforced
                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-500 border-amber-500/30"
              }`}
            >
              {guardianChecking
                ? "Checking..."
                : !guardianOnline
                ? "Guardian Offline"
                : guardianEnforced
                ? "Locked via Windows Policy"
                : "Standard Mode"}
            </span>
            <button
              type="button"
              onClick={() => void refreshGuardianEnforcement()}
              disabled={guardianChecking || guardianBusy}
              className={`${btnOutline} text-xs py-1 px-2.5`}
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl bg-surface-2/60 border border-line p-3.5">
          <div>
            <p className="font-semibold text-sm">Prevent Extension Removal &amp; Incognito Bypass</p>
            <p className="text-xs text-muted mt-0.5">
              {guardianOnline
                ? guardianEnforced
                  ? "Active: Managed by AmniShield Windows Guardian service (LocalSystem)."
                  : "Inactive: Enable to lock AmniShield in Chrome & Edge."
                : "Requires AmniShield Windows Guardian running on this PC (127.0.0.1:48192)."}
            </p>
          </div>
          <Toggle
            on={guardianEnforced}
            disabled={!guardianOnline || guardianBusy || guardianChecking}
            onChange={(next) => void handleToggleExtensionEnforcement(next)}
          />
        </div>

        {!guardianOnline && !guardianChecking && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2/50 border border-line px-3.5 py-2.5 text-xs text-muted">
            <span>Windows Guardian service was not detected on localhost.</span>
            <a
              href="https://github.com/alhaq-studio/amnishield-windows/releases/latest"
              target="_blank"
              rel="noreferrer noopener"
              className="font-semibold text-primary hover:underline"
            >
              Download AmniShield Windows Guardian
            </a>
          </div>
        )}

        {guardianFeedback && (
          <div
            className={`rounded-xl p-3 text-xs font-medium border ${
              guardianFeedback.type === "success"
                ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                : "bg-red-500/10 text-red-400 border-red-500/30"
            }`}
          >
            {guardianFeedback.text}
          </div>
        )}
      </section>

      {/* Password Protection Card */}
      <section className="card p-6 flex flex-col gap-4">
        <h3 className="font-semibold text-sm">Settings Password Protection</h3>
        <p className="text-xs text-muted leading-normal">
          Prevent children or unauthorized users from changing your blocking preferences or disabling protection.
        </p>

        {status && <p className="text-xs font-semibold text-teal-600">{status}</p>}
        {error && <p className="text-xs font-semibold text-accent">{error}</p>}

        {!settings.password ? (
          <form onSubmit={handleSetPassword} className="flex gap-3">
            <input
              type="password"
              placeholder="Set password..."
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className={`${inputCls} flex-1`}
              required
            />
            <button type="submit" className={btnPrimary}>
              Enable
            </button>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-teal-600 font-semibold">Password Protection is Active</span>
              <button type="button" onClick={handleRemovePassword} className={btnOutline}>
                Disable Password
              </button>
            </div>

            <hr className="border-line/60" />

            {/* Security Question Setup */}
            {settings.securityQuestion ? (
              <p className="text-xs text-muted">Security Question Recovery is configured.</p>
            ) : !showQuestionForm ? (
              <button
                type="button"
                onClick={() => setShowQuestionForm(true)}
                className={`${btnOutline} w-fit`}
              >
                Configure Security Question Recovery
              </button>
            ) : (
              <form onSubmit={handleSetSecurityQuestion} className="flex flex-col gap-4 pt-2">
                <p className="text-xs font-medium text-ink">Set Recovery Question</p>
                <select
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  className={selectCls}
                  required
                >
                  <option value="">Choose a security question...</option>
                  <option value="mother">What is your mother's maiden name?</option>
                  <option value="birthplace">What city were you born in?</option>
                  <option value="school">What was the name of your first school?</option>
                  <option value="pet">What was your first pet's name?</option>
                  <option value="book">What is your favorite Islamic book?</option>
                  <option value="masjid">What is the name of your local masjid?</option>
                  <option value="teacher">Who was your favorite teacher?</option>
                </select>
                <input
                  type="text"
                  placeholder="Your answer..."
                  value={answerInput}
                  onChange={(e) => setAnswerInput(e.target.value)}
                  className={inputCls}
                  required
                />
                <div className="flex gap-2">
                  <button type="submit" className={btnPrimary}>
                    Save Question
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowQuestionForm(false)}
                    className={btnOutline}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>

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
    </div>
  );
}
export default ProtectionPanel;
