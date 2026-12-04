import { useState, useEffect, useId } from "react";
import type { PolicyPayloadV2, Settings } from "../lib/types";
import {
  resolvePairingConflictApplyRemote,
  resolvePairingConflictKeepExtension,
  unpairConsoleDevice,
  parsePolicySchedules,
  type PairingCommitMeta,
} from "../lib/cloudSync";
import { verifyPassword } from "../lib/password";
import { btnOutline, btnPrimary, inputCls } from "./components";

interface SyncConflictResolutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onResolved: (choice: "remote" | "local") => void;
  remotePayload: PolicyPayloadV2 | null;
  isManaged: boolean;
  pairingMeta?: PairingCommitMeta;
  localSettings: Settings;
  localBlockedDomains: string[];
}

export function SyncConflictResolutionModal({
  isOpen,
  onClose,
  onResolved,
  remotePayload,
  isManaged,
  pairingMeta,
  localSettings,
  localBlockedDomains,
}: SyncConflictResolutionModalProps) {
  const [selectedChoice, setSelectedChoice] = useState<"remote" | "local">("remote");
  const [pinInput, setPinInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const pinInputId = useId();

  const handleCancel = async () => {
    if (isSubmitting) return;
    await unpairConsoleDevice();
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        void handleCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting]);

  if (!isOpen) return null;

  // Local rule counts
  const localDomainCount = localBlockedDomains.length;
  const localKeywordCount = (localSettings.blockedKeywords ?? []).length;
  const localScheduleCount = (localSettings.policySchedules ?? []).length;
  const hasLocalPin = Boolean(localSettings.password);

  // Remote rule counts
  const remoteDomains = Array.isArray(remotePayload?.blocked_domains)
    ? remotePayload.blocked_domains
    : [];
  const remoteKeywords = Array.isArray(remotePayload?.blocked_keywords)
    ? remotePayload.blocked_keywords
    : [];
  const parsedRemoteSchedules = remotePayload?.schedules
    ? parsePolicySchedules(remotePayload.schedules).rules
    : [];
  const remoteDomainCount = remoteDomains.length;
  const remoteKeywordCount = remoteKeywords.length;
  const remoteScheduleCount = parsedRemoteSchedules.length;
  const remotePinHash = remotePayload?.masterPinHash ?? remotePayload?.master_pin_hash ?? null;
  const hasRemotePin = Boolean(
    remotePayload?.masterPinEnabled || remotePayload?.master_pin_enabled || remotePinHash,
  );

  const requiresPinVerification =
    selectedChoice === "remote"
      ? hasLocalPin
      : Boolean(hasRemotePin && remotePinHash);

  const pinLabel =
    selectedChoice === "remote"
      ? "Enter Local Master PIN to Authorize Overwrite"
      : "Enter Remote Master PIN to Authorize Cloud Overwrite";

  const handleConfirm = async () => {
    setErrorMsg("");
    setIsSubmitting(true);

    try {
      if (selectedChoice === "remote") {
        if (hasLocalPin) {
          const verified = await verifyPassword(pinInput, localSettings.password);
          if (!verified) {
            setErrorMsg("Incorrect local Master PIN. Please try again.");
            setIsSubmitting(false);
            return;
          }
        }

        if (remotePayload) {
          await resolvePairingConflictApplyRemote(remotePayload, isManaged, pairingMeta);
        } else {
          await resolvePairingConflictApplyRemote({ schema_version: 2 }, isManaged, pairingMeta);
        }
        onResolved("remote");
        onClose();
      } else {
        // Keeping local rules and pushing up to cloud
        if (hasRemotePin && remotePinHash) {
          const verified = await verifyPassword(pinInput, remotePinHash);
          if (!verified) {
            setErrorMsg("Incorrect remote Master PIN. Cloud policy is protected.");
            setIsSubmitting(false);
            return;
          }
        }

        const res = await resolvePairingConflictKeepExtension(isManaged, pairingMeta);
        if (!res.success) {
          setErrorMsg(res.message || "Failed to push local rules to cloud.");
          setIsSubmitting(false);
          return;
        }

        onResolved("local");
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "An unexpected error occurred during rule resolution.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-conflict-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-surface border border-line p-6 shadow-2xl flex flex-col gap-5 text-ink animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-start justify-between border-b border-line pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <h2 id="sync-conflict-modal-title" className="text-lg font-bold font-display tracking-tight">
                Pairing Successful: Choose Active Rule Set
              </h2>
            </div>
            <p className="text-xs text-muted mt-1 leading-relaxed">
              Your device is now linked. Choose whether to import your remote rules or synchronize this extension's existing rules across your account.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-600 font-medium">
            [ERROR] {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Choice 1: Remote Rules */}
          <button
            type="button"
            onClick={() => {
              setSelectedChoice("remote");
              setErrorMsg("");
              setPinInput("");
            }}
            className={`p-4 rounded-xl border text-left transition-all flex flex-col justify-between ${
              selectedChoice === "remote"
                ? "border-accent bg-accent/5 ring-2 ring-accent/20"
                : "border-line bg-surface hover:bg-state/50"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                  Choice 1 [Recommended]
                </span>
                <span
                  className={`h-4 w-4 rounded-full border flex items-center justify-center ${
                    selectedChoice === "remote"
                      ? "border-accent bg-accent"
                      : "border-muted/40"
                  }`}
                >
                  {selectedChoice === "remote" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-surface" />
                  )}
                </span>
              </div>
              <h3 className="font-semibold text-sm">Apply Remote Rules</h3>
              <p className="text-[11px] text-muted mt-1 leading-normal">
                Import rules from your phone or admin console. Overwrites local rules with pre-sync recovery backup.
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-line/60 flex flex-col gap-1 text-[11px] text-muted">
              <div className="flex justify-between">
                <span>Blocked Domains:</span>
                <span className="font-mono font-medium text-ink">{remoteDomainCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Blocked Keywords:</span>
                <span className="font-mono font-medium text-ink">{remoteKeywordCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Schedules:</span>
                <span className="font-mono font-medium text-ink">{remoteScheduleCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Master PIN:</span>
                <span className="font-medium text-ink">
                  {hasRemotePin ? "Protected" : "None"}
                </span>
              </div>
            </div>
          </button>

          {/* Choice 2: Local Extension Rules */}
          <button
            type="button"
            onClick={() => {
              setSelectedChoice("local");
              setErrorMsg("");
              setPinInput("");
            }}
            className={`p-4 rounded-xl border text-left transition-all flex flex-col justify-between ${
              selectedChoice === "local"
                ? "border-accent bg-accent/5 ring-2 ring-accent/20"
                : "border-line bg-surface hover:bg-state/50"
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted">
                  Choice 2
                </span>
                <span
                  className={`h-4 w-4 rounded-full border flex items-center justify-center ${
                    selectedChoice === "local"
                      ? "border-accent bg-accent"
                      : "border-muted/40"
                  }`}
                >
                  {selectedChoice === "local" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-surface" />
                  )}
                </span>
              </div>
              <h3 className="font-semibold text-sm">Keep Extension Rules</h3>
              <p className="text-[11px] text-muted mt-1 leading-normal">
                Upload this browser's rules to cloud profile, synchronizing them to your phone and console.
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-line/60 flex flex-col gap-1 text-[11px] text-muted">
              <div className="flex justify-between">
                <span>Blocked Domains:</span>
                <span className="font-mono font-medium text-ink">{localDomainCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Blocked Keywords:</span>
                <span className="font-mono font-medium text-ink">{localKeywordCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Schedules:</span>
                <span className="font-mono font-medium text-ink">{localScheduleCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Master PIN:</span>
                <span className="font-medium text-ink">
                  {hasLocalPin ? "Configured" : "None"}
                </span>
              </div>
            </div>
          </button>
        </div>

        {/* Security Guardrail PIN verification */}
        {requiresPinVerification && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 flex flex-col gap-2">
            <label htmlFor={pinInputId} className="text-xs font-semibold text-amber-600 flex items-center gap-1.5">
              <span>Security Guardrail:</span> {pinLabel}
            </label>
            <input
              id={pinInputId}
              type="password"
              placeholder="Enter PIN to authorize"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              className={`${inputCls} font-mono`}
              maxLength={32}
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-line">
          <button
            type="button"
            onClick={() => void handleCancel()}
            disabled={isSubmitting}
            className={`${btnOutline} text-xs`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={isSubmitting || (requiresPinVerification && !pinInput.trim())}
            className={`${btnPrimary} text-xs`}
          >
            {isSubmitting ? "Applying..." : "Confirm & Synchronize"}
          </button>
        </div>
      </div>
    </div>
  );
}
