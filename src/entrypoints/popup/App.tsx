import { useState, useEffect } from "react";
import { browser } from "#imports";
import { useAmniShield } from "../../ui/useStore";
import { UsageView, ErrorBoundary } from "../../ui/components";
import { FocusQuickControl } from "../../ui/focus";
import { pollGuardianStatus, type GuardianStatus } from "../../lib/guardianSync";
import { getCloudSyncStatus, type CloudSyncStatus } from "../../lib/cloudSync";
import { isAdminPortalEnabled } from "../../lib/featureGates";

async function openOptions(hash = ""): Promise<void> {
  const targetBase = browser.runtime.getURL("/options.html");
  const url = `${targetBase}${hash}`;
  const [existing] = await browser.tabs.query({ url: `${targetBase}*` });
  if (existing?.id != null) {
    await browser.tabs.update(existing.id, { url, active: true });
    if (existing.windowId != null) await browser.windows.update(existing.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url });
  }
  window.close();
}

function Header() {
  const [guardianStatus, setGuardianStatus] = useState<GuardianStatus | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus | null>(null);

  useEffect(() => {
    void pollGuardianStatus().then(setGuardianStatus);
    void getCloudSyncStatus().then(setCloudStatus);
    const interval = setInterval(() => {
      void pollGuardianStatus().then(setGuardianStatus);
      void getCloudSyncStatus().then(setCloudStatus);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const isLocalOnline = guardianStatus?.status === "online";
  const adminPortalEnabled = isAdminPortalEnabled(cloudStatus?.isDeveloperAdmin);
  const isConsoleManaged = adminPortalEnabled && cloudStatus?.mode === "console_managed";
  const isCloudLoggedIn = cloudStatus?.mode === "personal_cloud" || (!adminPortalEnabled && cloudStatus?.mode === "console_managed");
  const isSynced = isLocalOnline || isConsoleManaged || isCloudLoggedIn;

  const badgeLabel = isLocalOnline
    ? "SYS SYNCED"
    : isConsoleManaged
    ? "CONSOLE SYNCED"
    : isCloudLoggedIn
    ? "CLOUD SYNCED"
    : "STANDALONE";

  const badgeTitle = isLocalOnline
    ? "Connected to AmniShield Windows Guardian Service"
    : isConsoleManaged
    ? "Paired with AmniShield Web Admin Console (Beta)"
    : isCloudLoggedIn
    ? `Synced with AmniShield Cloud (${cloudStatus?.userEmail ?? ""})`
    : "Standalone Browser Mode";

  return (
    <header className="flex items-center justify-between">
      <div className="flex items-center gap-1.5 flex-wrap">
        <h1 className="font-display text-2xl leading-none tracking-tight">AmniShield</h1>
        <span
          title={badgeTitle}
          className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wider ${
            isSynced
              ? "bg-emerald-500/15 text-emerald-600 border border-emerald-500/30"
              : "bg-amber-500/15 text-amber-600 border border-amber-500/30"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isSynced ? "bg-emerald-500 animate-pulse shadow-[0_0_6px_rgba(16,185,129,0.8)]" : "bg-amber-500"
            }`}
          />
          {badgeLabel}
        </span>
        {adminPortalEnabled && (
          <button
            type="button"
            onClick={() => void openOptions("#pair")}
            title="Open Pairing & Cloud Sync in Dashboard"
            className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium tracking-wide bg-surface border border-line text-muted hover:text-ink hover:border-ink/40 transition-colors cursor-pointer"
          >
            <span>Pair</span>
            <span className="text-[9px] opacity-70">-&gt;</span>
          </button>
        )}
      </div>
      <span className="flex items-center gap-1.5 text-[11px] text-faint">
        <span className="h-1.5 w-1.5 rounded-full bg-ink/40" />
        Today
      </span>
    </header>
  );
}

function Loading() {
  return (
    <div className="relative flex h-[480px] w-[360px] flex-col items-center justify-center overflow-hidden bg-bg">
      <div className="bloom" aria-hidden="true" />
      <span className="label relative">A quiet moment…</span>
    </div>
  );
}

export function App() {
  const { usage, settings, focus, ready } = useAmniShield();

  if (!ready) return <Loading />;

  return (
    <div className="flex min-h-[480px] w-[360px] flex-col gap-6 bg-bg px-5 py-6">
      <Header />
      <ErrorBoundary>
        <UsageView usage={usage} />
        <FocusQuickControl focus={focus} focusGroups={settings.focusGroups} />
      </ErrorBoundary>
      <button
        onClick={() => void openOptions()}
        className="mt-auto flex items-center justify-center gap-1.5 rounded-pill py-2.5 text-xs font-medium text-muted transition-colors hover:bg-state hover:text-ink"
      >
        Manage blocks and focus →
      </button>
    </div>
  );
}
