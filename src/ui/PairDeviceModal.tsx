import { useState, useEffect, useRef, useId } from "react";
import {
  generateExtensionPairingSession,
  pollExtensionPairingStatus,
  claimConsolePairingPin,
  MAX_PAIRED_DEVICES,
  ERR_DEVICE_LIMIT_REACHED,
  type ExtensionPairingSession,
  type PairingResult,
} from "../lib/cloudSync";
import { btnOutline, btnPrimary, inputCls } from "./components";

interface PairDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPairingComplete: (result: PairingResult) => void;
  activeDeviceCount?: number;
  maxDevices?: number;
}

export function PairDeviceModal({
  isOpen,
  onClose,
  onPairingComplete,
  activeDeviceCount = 0,
  maxDevices = MAX_PAIRED_DEVICES,
}: PairDeviceModalProps) {
  const [activeTab, setActiveTab] = useState<"qr" | "pin">("qr");

  // Mode 2 state (Extension hosts token)
  const [session, setSession] = useState<ExtensionPairingSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [timeRemainingSec, setTimeRemainingSec] = useState(600);
  const pollAbortControllerRef = useRef<AbortController | null>(null);

  // Mode 1 state (Extension enters PIN)
  const [pinInput, setPinInput] = useState("");
  const [customDeviceName, setCustomDeviceName] = useState("AmniShield Browser Extension");
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const deviceNameInputId = useId();
  const consolePinInputId = useId();

  // Initialize or regenerate Mode 2 session
  const initHostSession = async () => {
    if (pollAbortControllerRef.current) {
      pollAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    pollAbortControllerRef.current = controller;

    setSessionLoading(true);
    setErrorMessage("");
    try {
      const newSession = await generateExtensionPairingSession();
      setSession(newSession);
      setTimeRemainingSec(600);

      // Start polling for claim
      void pollExtensionPairingStatus(newSession.deviceId, controller.signal).then((result) => {
        if (result.success && !controller.signal.aborted) {
          onPairingComplete(result);
          onClose();
        }
      });
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (/sign in|signed in|authenticated/i.test(msg)) {
        setErrorMessage(
          "Sign in to your AmniShield Cloud Account in Sync & Device Pairing first (using Email Code OTP or Password), then retry pairing.",
        );
      } else {
        setErrorMessage(msg || "Failed to initialize pairing session.");
      }
    } finally {
      setSessionLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen && activeTab === "qr") {
      void initHostSession();
    }
    return () => {
      if (pollAbortControllerRef.current) {
        pollAbortControllerRef.current.abort();
      }
    };
  }, [isOpen, activeTab]);

  // 10-minute countdown timer
  useEffect(() => {
    if (!isOpen || activeTab !== "qr" || !session) return;
    const interval = setInterval(() => {
      setTimeRemainingSec((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen, activeTab, session]);

  if (!isOpen) return null;

  const minutes = Math.floor(timeRemainingSec / 60);
  const seconds = timeRemainingSec % 60;
  const formattedTimer = `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;

  const handleClaimPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim().length < 4) {
      setErrorMessage("Please enter a valid 6-digit PIN.");
      return;
    }

    setErrorMessage("");
    setIsSubmittingPin(true);

    try {
      const result = await claimConsolePairingPin(pinInput, customDeviceName);
      if (!result.success) {
        if (result.errorCode === ERR_DEVICE_LIMIT_REACHED) {
          setErrorMessage(
            result.message ||
              `Device limit reached (${maxDevices}/${maxDevices} active devices). Please remove an existing device before pairing.`,
          );
        } else {
          setErrorMessage(result.message || "Failed to verify pairing PIN.");
        }
        setIsSubmittingPin(false);
        return;
      }

      onPairingComplete(result);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || "Connection error during pairing.");
    } finally {
      setIsSubmittingPin(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pair-device-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-surface border border-line p-6 shadow-2xl flex flex-col gap-5 text-ink animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-start justify-between border-b border-line pb-4">
          <div>
            <h2 id="pair-device-modal-title" className="text-lg font-bold font-display tracking-tight">
              Pair Device with Cloud Sync
            </h2>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-muted">
                Slot usage:
              </span>
              <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-full bg-state border border-line text-ink">
                {activeDeviceCount} / {maxDevices} devices connected
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing modal"
            className="text-muted hover:text-ink text-sm p-1 rounded-lg hover:bg-state transition-colors"
          >
            [Close]
          </button>
        </div>

        {/* Tab switcher */}
        <div role="tablist" aria-label="Pairing method" className="grid grid-cols-2 rounded-xl bg-state/60 p-1 border border-line/60">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "qr"}
            onClick={() => {
              setActiveTab("qr");
              setErrorMessage("");
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === "qr"
                ? "bg-surface text-ink shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            Scan QR with Phone
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "pin"}
            onClick={() => {
              setActiveTab("pin");
              setErrorMessage("");
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === "pin"
                ? "bg-surface text-ink shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            Enter 6-Digit PIN
          </button>
        </div>

        {errorMessage && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-600 font-medium">
            [ERROR] {errorMessage}
          </div>
        )}

        {/* TAB 1: Mode 2 - QR Code & Hosted PIN */}
        {activeTab === "qr" && (
          <div role="tabpanel" className="flex flex-col items-center gap-4 py-2">
            {sessionLoading && (
              <div className="h-56 flex flex-col items-center justify-center text-xs text-muted gap-2">
                <span className="h-6 w-6 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                <span>Generating secure pairing token...</span>
              </div>
            )}

            {!sessionLoading && session && (
              <>
                <div className="bg-white p-3 rounded-xl border border-line shadow-inner max-w-[220px]">
                  <img
                    src={session.qrDataUrl}
                    alt={`Pair QR code for PIN ${session.pin}`}
                    width={196}
                    height={196}
                    className="block rounded-lg"
                  />
                </div>

                <div className="flex flex-col items-center gap-1">
                  <span className="text-[11px] uppercase tracking-wider text-muted font-bold">
                    Or Enter 6-Digit PIN in App
                  </span>
                  <div className="font-mono text-2xl font-bold tracking-widest px-4 py-1.5 rounded-xl bg-state border border-line text-ink select-all">
                    {session.pin}
                  </div>
                </div>

                <div className="flex items-center justify-between w-full text-xs text-muted pt-2 border-t border-line/60">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    Waiting for scan...
                  </span>
                  <span className="font-mono text-[11px]">
                    Expires in: {formattedTimer}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: Mode 1 - Enter 6-Digit PIN */}
        {activeTab === "pin" && (
          <form onSubmit={handleClaimPin} className="flex flex-col gap-4 py-2">
            <p className="text-xs text-muted leading-relaxed">
              Enter the 6-digit numeric pairing PIN generated by your AmniShield Web Admin Console or Android App:
            </p>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={consolePinInputId} className="text-xs font-semibold text-muted">
                6-Digit Pairing PIN
              </label>
              <input
                id={consolePinInputId}
                type="text"
                placeholder="000000"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                className={`${inputCls} text-center font-mono text-xl tracking-widest`}
                maxLength={6}
                autoFocus
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={deviceNameInputId} className="text-xs font-semibold text-muted">
                Device Label
              </label>
              <input
                id={deviceNameInputId}
                type="text"
                value={customDeviceName}
                onChange={(e) => setCustomDeviceName(e.target.value)}
                className={inputCls}
                maxLength={50}
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingPin || pinInput.length < 6}
              className={`${btnPrimary} w-full text-xs mt-2`}
            >
              {isSubmittingPin ? "Verifying PIN & Quota..." : "Connect & Verify"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
