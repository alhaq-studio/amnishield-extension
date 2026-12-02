import { useEffect, useState } from "react";
import { Toggle, btnPrimary, btnOutline, inputCls, selectCls } from "./components";
import { hashPassword, hashSecurityAnswer } from "../lib/password";
import {
  claimPairingPin,
  getCloudPairingState,
  pullCloudPolicy,
  unpairCloudDevice,
} from "../lib/cloudSync";
import { activateLicenseKey, isPremium } from "../lib/license";
import type { Settings } from "../lib/types";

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

  const [pairingPin, setPairingPin] = useState("");
  const [isCloudPaired, setIsCloudPaired] = useState(false);
  const [pairedDeviceId, setPairedDeviceId] = useState("");
  const [pairingStatus, setPairingStatus] = useState("");
  const [pairingIsError, setPairingIsError] = useState(false);
  const [isPairingBusy, setIsPairingBusy] = useState(false);

  const [licenseInput, setLicenseInput] = useState("");
  const [hasProLicense, setHasProLicense] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState("");
  const [licenseIsError, setLicenseIsError] = useState(false);

  useEffect(() => {
    void getCloudPairingState().then((state) => {
      setIsCloudPaired(state.isPaired);
      setPairedDeviceId(state.deviceId);
    });
    void isPremium().then((prem) => setHasProLicense(prem));
  }, []);

  const handleActivateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = licenseInput.trim();
    if (!key) return;
    const ok = await activateLicenseKey(key);
    if (ok) {
      setHasProLicense(true);
      setLicenseInput("");
      setLicenseIsError(false);
      setLicenseStatus("Pro license activated offline via ECDSA P-256.");
    } else {
      setLicenseIsError(true);
      setLicenseStatus("Invalid or expired license key.");
    }
  };

  const handlePairWithConsole = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pairingPin.replace(/[^0-9]/g, "").trim();
    if (cleanPin.length !== 6) {
      setPairingIsError(true);
      setPairingStatus("Please enter a valid 6-digit PIN.");
      return;
    }

    setIsPairingBusy(true);
    setPairingIsError(false);
    setPairingStatus("Connecting to Web Console...");

    const res = await claimPairingPin(cleanPin);
    setIsPairingBusy(false);
    if (res.success && res.deviceId) {
      setIsCloudPaired(true);
      setPairedDeviceId(res.deviceId);
      setPairingPin("");
      setPairingIsError(false);
      setPairingStatus("Linked to Web Console successfully.");
    } else {
      setPairingIsError(true);
      setPairingStatus(res.message || "Failed to pair.");
    }
  };

  const handleSyncCloudNow = async () => {
    setIsPairingBusy(true);
    setPairingIsError(false);
    setPairingStatus("Syncing cloud policy...");
    const payload = await pullCloudPolicy();
    setIsPairingBusy(false);
    if (payload) {
      setPairingIsError(false);
      setPairingStatus("Cloud policy synced.");
    } else {
      setPairingIsError(false);
      setPairingStatus("Heartbeat sent. No new policy changes.");
    }
  };

  const handleDisconnectCloud = async () => {
    await unpairCloudDevice();
    setIsCloudPaired(false);
    setPairedDeviceId("");
    setPairingIsError(false);
    setPairingStatus("Disconnected from Web Console.");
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
    if (window.confirm("Are you sure you want to remove password protection? This will allow anyone to modify blocking preferences or disable protection.")) {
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

  return (
    <div className="flex flex-col gap-6">
      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">AmniShield Protection</h2>
        <p className="text-sm text-muted">
          Configure baseline faith-protection and screen time controls.
        </p>
      </section>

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

      </section>

      {/* Sync & Cloud Privacy Card */}
      <section className="card p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm">Dual-Sync & Cloud Privacy</h3>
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
              <span>Don't have it yet? Download AmniShield Desktop App</span>
            </a>
          </div>
        )}

        <hr className="border-line" />

        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <p className="font-semibold text-sm">AmniShield Cloud Sync</p>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                    isCloudPaired
                      ? "bg-emerald-500/15 text-emerald-600"
                      : "bg-surface-2 text-muted"
                  }`}
                >
                  {isCloudPaired ? "Connected" : "Not Paired"}
                </span>
              </div>
              <p className="text-xs text-muted mt-1 leading-normal">
                Link this browser extension to your Web Admin Console (app.amnishield.com) with a 6-digit PIN to sync rules and domain filters.
              </p>
            </div>
            <Toggle
              on={settings.syncAppUsageEnabled ?? true}
              onChange={(v) => onChange({ ...settings, syncAppUsageEnabled: v })}
            />
          </div>

          <div className="rounded-xl border border-line/80 bg-surface-2/40 p-4 flex flex-col gap-3">
            {isCloudPaired ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted">
                  <span className="font-semibold text-ink">Linked Device:</span>{" "}
                  <span className="font-mono">
                    {pairedDeviceId.length > 14 ? `${pairedDeviceId.slice(0, 8)}...${pairedDeviceId.slice(-4)}` : pairedDeviceId}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isPairingBusy}
                    onClick={handleSyncCloudNow}
                    className={btnOutline}
                  >
                    Sync Now
                  </button>
                  <button
                    type="button"
                    disabled={isPairingBusy}
                    onClick={handleDisconnectCloud}
                    className={btnOutline}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePairWithConsole} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-Digit Web PIN"
                  value={pairingPin}
                  onChange={(e) => setPairingPin(e.target.value.replace(/[^0-9]/g, ""))}
                  className={`${inputCls} flex-1 min-w-[180px] font-mono tracking-widest`}
                  aria-label="6-Digit Web Console Pairing PIN"
                />
                <button type="submit" disabled={isPairingBusy} className={btnPrimary}>
                  {isPairingBusy ? "Pairing..." : "Pair"}
                </button>
              </form>
            )}
            {pairingStatus && (
              <p className={`text-xs font-medium ${pairingIsError ? "text-accent" : "text-teal-600"}`}>
                {pairingStatus}
              </p>
            )}
          </div>
        </div>

        <hr className="border-line" />

        {/* Offline Pro License Key */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <p className="font-semibold text-sm">Offline Pro License Key</p>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                    hasProLicense ? "bg-emerald-500/15 text-emerald-600" : "bg-surface-2 text-muted"
                  }`}
                >
                  {hasProLicense ? "Pro Active" : "Free Core"}
                </span>
              </div>
              <p className="text-xs text-muted mt-1 leading-normal">
                Activate a Supporter Pass key offline using NIST P-256 ECDSA verification.
              </p>
            </div>
          </div>
          <form onSubmit={handleActivateLicense} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Paste ECDSA license key..."
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              className={`${inputCls} flex-1 min-w-[200px] font-mono text-xs`}
              aria-label="Offline ECDSA Pro License Key"
            />
            <button type="submit" className={btnOutline}>
              Activate
            </button>
          </form>
          {licenseStatus && (
            <p className={`text-xs font-medium ${licenseIsError ? "text-accent" : "text-teal-600"}`}>
              {licenseStatus}
            </p>
          )}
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
              <button
                type="button"
                onClick={handleRemovePassword}
                className={btnOutline}
              >
                Disable Password
              </button>
            </div>

            <hr className="border-line/60" />

            {/* Security Question Setup */}
            {settings.securityQuestion ? (
              <p className="text-xs text-muted">
                Security Question Recovery is configured.
              </p>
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
    </div>
  );
}
export default ProtectionPanel;
