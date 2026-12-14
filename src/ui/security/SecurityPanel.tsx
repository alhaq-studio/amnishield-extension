import { useEffect, useState } from "react";
import { Toggle, btnPrimary, btnOutline, inputCls, selectCls } from "../components";
import { hashPassword, hashSecurityAnswer, verifyPassword } from "../../lib/password";
import { get } from "../../lib/storage";
import type { Settings } from "../../lib/types";
import { pollGuardianStatus, postExtensionEnforcement } from "../../lib/guardianSync";

export function SecurityPanel({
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

  useEffect(() => {
    void refreshGuardianEnforcement();
  }, []);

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

  return (
    <div className="flex flex-col gap-6">
      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">Security &amp; Anti-Bypass</h2>
        <p className="text-sm text-muted">
          Lock extension settings with a password, set recovery questions, and enforce browser uninstall prevention.
        </p>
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
    </div>
  );
}

export default SecurityPanel;
