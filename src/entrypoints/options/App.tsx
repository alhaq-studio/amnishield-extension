import { useEffect, useState } from "react";
import { useAmniShield } from "../../ui/useStore";
import { UsageView, ErrorBoundary } from "../../ui/components";
import { GroupManager } from "../../ui/blocker";
import { FocusPanel } from "../../ui/focus";
import { AboutPanel } from "../../ui/about";
import { ContentShieldsCard } from "../../ui/blocks/ContentShieldsCard";
import { SyncPanel } from "../../ui/sync/SyncPanel";
import { SecurityPanel } from "../../ui/security/SecurityPanel";
import { PasswordLock } from "../../ui/PasswordLock";
import { OnboardingTour } from "../../ui/OnboardingTour";
import { isAdminPortalEnabled } from "../../lib/featureGates";
import type { Settings } from "../../lib/types";

type Tab = "usage" | "blocks" | "focus" | "sync" | "security" | "about";

const TABS: { value: Tab; label: string }[] = [
  { value: "usage", label: "Usage" },
  { value: "blocks", label: "Blocks" },
  { value: "focus", label: "Focus" },
  { value: "sync", label: "Sync" },
  { value: "security", label: "Security" },
  { value: "about", label: "About" },
];

function BlockedPage({ domain }: { domain: string }) {
  const handleLeave = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = "about:blank";
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-6 py-12 text-slate-100 font-sans">
      <div className="relative flex max-w-lg flex-col items-center text-center gap-6 p-8 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl backdrop-blur-xl">
        <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shadow-inner">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            <span>AmniShield Active Protection</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white mt-1">Access Restricted</h1>
        </div>

        <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 w-full text-center">
          <span className="text-xs font-medium text-slate-400 uppercase tracking-widest block mb-1">Blocked Target</span>
          <span className="font-mono text-base font-bold text-emerald-400 break-all">{domain}</span>
        </div>

        <blockquote className="text-sm italic text-slate-300 border-l-2 border-emerald-500/50 pl-4 my-1 text-left">
          "Take a mindful moment to step back and focus on what truly matters today."
        </blockquote>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full pt-2">
          <button
            onClick={handleLeave}
            className="w-full sm:w-auto flex-1 py-3 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-all shadow-lg hover:shadow-emerald-500/25 cursor-pointer"
          >
            Go Back to Safety
          </button>
          {isAdminPortalEnabled() && (
            <a
              href="https://app.amnishield.com"
              target="_blank"
              rel="noreferrer"
              className="w-full sm:w-auto flex-1 py-3 px-6 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm transition-all border border-slate-700 text-center"
            >
              Manage Rules Console
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

const THEMES: { value: string; label: string; color: string }[] = [
  { value: "emerald", label: "Emerald", color: "#059669" },
  { value: "dark", label: "Dark", color: "#D4AF37" },
  { value: "cosmic", label: "Cosmic", color: "#C8B8FF" },
  { value: "sunset", label: "Sunset", color: "#A45833" },
  { value: "system", label: "Auto", color: "linear-gradient(135deg, #059669 50%, #D4AF37 50%)" },
];

export function App() {
  const { usage, settings, focus, focusLog, ready, saveSettings } = useAmniShield();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [tab, setTab] = useState<Tab>("usage");
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [showTour, setShowTour] = useState<boolean>(false);

  // Check if routed as Blocked Page or Tour Hash
  const hash = window.location.hash;
  const searchParams = new URLSearchParams(window.location.search);
  const blockedDomainParam =
    searchParams.get("domain") || (hash.includes("domain=") ? decodeURIComponent(hash.split("domain=")[1]) : null);

  useEffect(() => {
    if (ready && !draft) {
      setDraft(settings);
      if (settings.password) {
        setIsLocked(true);
      }
      if (!settings.onboardingCompleted || hash === "#tour" || searchParams.get("tour") === "true") {
        setShowTour(true);
      }
      if (hash === "#pair" || searchParams.get("pair") === "true") {
        setTab("sync");
      }
    }
  }, [ready, settings, draft, hash, searchParams]);

  useEffect(() => {
    const syncFromHash = () => {
      if (window.location.hash === "#pair") {
        setTab("sync");
      } else if (window.location.hash === "#tour") {
        setShowTour(true);
      }
    };
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  if (blockedDomainParam) {
    return <BlockedPage domain={blockedDomainParam} />;
  }

  if (!draft) return null;

  const commit = (next: Settings) => {
    setDraft(next);
    void saveSettings(next);
  };

  const handleUpgradePassword = async (newHash: string) => {
    commit({ ...draft, password: newHash });
  };

  const handleEmergencyReset = async () => {
    const nextSettings = { ...draft };
    delete nextSettings.password;
    delete nextSettings.securityQuestion;
    delete nextSettings.securityAnswer;
    commit(nextSettings);
  };

  if (isLocked && draft.password) {
    return (
      <PasswordLock
        storedHash={draft.password}
        storedQuestion={draft.securityQuestion}
        storedAnswerHash={draft.securityAnswer}
        onUnlock={() => setIsLocked(false)}
        onEmergencyReset={handleEmergencyReset}
        onUpgradePassword={handleUpgradePassword}
      />
    );
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-7 px-6 py-14">
      {showTour && (
        <OnboardingTour
          settings={draft}
          onComplete={(updated) => {
            commit(updated);
            setShowTour(false);
          }}
          onClose={() => setShowTour(false)}
        />
      )}

      <header>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-5xl leading-none">AmniShield</h1>
              <span className="mt-1 h-2 w-2 animate-pulse rounded-full bg-ink/40" />
            </div>
            <p className="mt-2 text-sm text-muted">Halal-first browsing protection</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Quick Theme Switcher Pill Group */}
            <div className="flex items-center bg-surface-2/70 border border-line rounded-full p-0.5 gap-0.5 shadow-sm">
              {THEMES.map((th) => {
                const isSelected = (draft.theme || "cosmic") === th.value;
                return (
                  <button
                    key={th.value}
                    type="button"
                    title={`Theme: ${th.label}`}
                    onClick={() => commit({ ...draft, theme: th.value })}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? "bg-surface text-ink shadow-sm border border-line"
                        : "text-muted hover:text-ink border border-transparent"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ background: th.color }}
                    />
                    <span className="hidden sm:inline">{th.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => setShowTour(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-purple-900/40 via-indigo-900/40 to-blue-900/40 border border-purple-500/30 px-3.5 py-1.5 text-xs font-semibold text-[#c8b8ff] hover:opacity-90 transition-all shadow-[0_0_12px_rgba(200,184,255,0.2)] cursor-pointer shrink-0"
            >
              <span>Take Tour</span>
            </button>
          </div>
        </div>
      </header>

      <nav
        role="tablist"
        aria-label="Options sections"
        className="-mt-1 flex overflow-x-auto gap-1 border-b border-line"
      >
        {TABS.map((t, idx) => {
          const isSelected = tab === t.value;
          return (
            <button
              key={t.value}
              type="button"
              id={`tab-${t.value}`}
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={(e) => {
                setTab(t.value);
                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              onKeyDown={(e) => {
                let nextIdx: number | null = null;
                if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
                else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
                else if (e.key === "Home") nextIdx = 0;
                else if (e.key === "End") nextIdx = TABS.length - 1;
                if (nextIdx === null) return;
                e.preventDefault();
                const nextTab = TABS[nextIdx];
                setTab(nextTab.value);
                const buttons = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                const targetBtn = buttons?.[nextIdx];
                targetBtn?.focus();
                targetBtn?.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className={`relative shrink-0 px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-px cursor-pointer ${
                isSelected
                  ? "text-ink border-ink"
                  : "text-muted hover:text-ink border-transparent"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      <ErrorBoundary key={tab}>
        <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="rise">
          {tab === "usage" && <UsageView usage={usage} />}
          {tab === "blocks" && (
            <>
              <GroupManager groups={draft.groups} onChange={(groups) => commit({ ...draft, groups })} />
              <ContentShieldsCard settings={draft} onChange={commit} />
              <KeywordHelp />
            </>
          )}
          {tab === "focus" && (
            <FocusPanel
              focus={focus}
              focusGroups={draft.focusGroups}
              focusLog={focusLog}
              focusModePolicy={draft.focusModePolicy}
              onChangeGroups={(focusGroups) => commit({ ...draft, focusGroups })}
              onChangePolicy={(focusModePolicy) => commit({ ...draft, focusModePolicy })}
            />
          )}
          {tab === "sync" && <SyncPanel settings={draft} onChange={commit} />}
          {tab === "security" && <SecurityPanel settings={draft} onChange={commit} />}
          {tab === "about" && <AboutPanel onStartTour={() => setShowTour(true)} />}
        </div>
      </ErrorBoundary>
    </div>
  );
}

function KeywordHelp() {
  const rows: [string, string][] = [
    ["Block a whole site", "youtube.com"],
    ["Block one section", "youtube.com/shorts"],
    ["Block a path on any site", "/shorts"],
    ["Block all subdomains", "*.youtube.com"],
    ["Block by domain word", "youtube"],
    ["Advanced match", "r:shorts|reels"],
  ];
  return (
    <div className="card mt-6 p-5">
      <p className="label mb-3">How to write keywords</p>
      <div className="flex flex-col gap-2.5">
        {rows.map(([what, type]) => (
          <div key={type} className="flex items-center justify-between gap-3 text-xs">
            <span className="text-muted">{what}</span>
            <span className="rounded-md bg-surface-2 px-2 py-1 font-mono text-ink">{type}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
