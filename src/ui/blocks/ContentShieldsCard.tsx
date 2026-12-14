import { useState } from "react";
import { Toggle, btnOutline, inputCls, selectCls } from "../components";
import { defaultReelBlocker, type ReelBlockerConfig, type Settings } from "../../lib/types";

const AVAILABLE_CATEGORIES: { id: string; label: string }[] = [
  { id: "adult", label: "Adult / NSFW" },
  { id: "harmful", label: "Harmful & Vice" },
  { id: "gambling", label: "Gambling & Betting" },
  { id: "social", label: "Social Media" },
  { id: "dating", label: "Dating" },
  { id: "shorts", label: "Short-Form Videos" },
];

export function ContentShieldsCard({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (next: Settings) => void;
}) {
  const [keywordInput, setKeywordInput] = useState("");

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

  return (
    <div className="flex flex-col gap-6 mt-6">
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
    </div>
  );
}

export default ContentShieldsCard;
