import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, Link2, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { beamApi } from "../lib/beamApi";
import type { PairingQrInfo } from "../types";

interface PairingSheetProps {
  open: boolean;
  onClose: () => void;
  onPaired: () => void;
}

export function PairingSheet({ open, onClose, onPaired }: PairingSheetProps) {
  const [qrInfo, setQrInfo] = useState<PairingQrInfo | null>(null);
  const [pasteInput, setPasteInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const [qrFailed, setQrFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    setError(false);
    setQrFailed(false);
    beamApi
      .getPairingQr()
      .then((info) => {
        setQrInfo(info);
        setQrFailed(false);
      })
      .catch(() => {
        // No code to show is a real state, not a blank space: say so and keep the
        // paste-a-link route working.
        setQrInfo(null);
        setQrFailed(true);
      });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const copyUri = async () => {
    if (!qrInfo) return;
    try {
      await navigator.clipboard.writeText(qrInfo.uri);
    } catch {
      setCopyFailed(true);
      window.setTimeout(() => setCopyFailed(false), 2200);
      return;
    }
    setCopied(true);
    setCopyFailed(false);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const pair = async () => {
    if (!pasteInput.trim()) return;
    setLoading(true);
    setStatus(null);
    setError(false);
    try {
      const peer = await beamApi.pairWithPayload(pasteInput.trim());
      setStatus(`Paired with ${peer.device_name}`);
      setPasteInput("");
      onPaired();
      window.setTimeout(onClose, 900);
    } catch (err) {
      setError(true);
      setStatus(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-[440px] rounded-t-[28px] bg-[#141414] p-5 pb-[max(env(safe-area-inset-bottom),20px)] ring-1 ring-white/[0.07] sm:rounded-[28px] sm:pb-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">
                  Pairing
                </div>
                <h2 className="mt-1 text-[24px] font-extrabold leading-tight tracking-[-0.04em] text-bone">
                  Pair a device
                </h2>
                <p className="mt-1 text-[12.5px] leading-snug text-ash">
                  Scan the code on the other device, or paste its pairing link here.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card-2 text-ash"
              >
                <X className="h-4 w-4" strokeWidth={2.2} />
              </button>
            </div>

            {qrInfo && (
              <div className="mt-4 flex flex-col items-center">
                <div className="rounded-[20px] bg-cream p-3">
                  <QRCodeSVG
                    value={qrInfo.uri}
                    size={150}
                    bgColor="#efe6d6"
                    fgColor="#141414"
                    level="M"
                  />
                </div>
                <button
                  type="button"
                  onClick={copyUri}
                  className="mt-3 flex items-center gap-1.5 text-[12.5px] font-semibold text-beam"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                  {copied ? "Copied pairing link" : copyFailed ? "Could not copy" : "Copy pairing link"}
                </button>
              </div>
            )}

            {!qrInfo && qrFailed && (
              <div className="mt-4 rounded-[16px] bg-card-2 px-4 py-3 text-[12px] leading-snug text-[#fb6a5f]">
                Could not build this device's pairing code. Paste the other device's link below
                instead.
              </div>
            )}

            <div className="mt-4">
              <label
                htmlFor="pairing-input"
                className="text-[12px] font-bold text-faint"
              >
                Or paste a link
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="pairing-input"
                  value={pasteInput}
                  onChange={(event) => setPasteInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") pair();
                  }}
                  placeholder="beam://pair?data=…"
                  className="h-12 min-w-0 flex-1 rounded-[14px] bg-card-2 px-4 font-mono text-[12px] text-bone placeholder:text-faint focus:outline-none"
                />
                <button
                  type="button"
                  onClick={pair}
                  disabled={loading || !pasteInput.trim()}
                  className="flex h-12 shrink-0 items-center gap-2 rounded-[14px] bg-beam px-4 text-[13.5px] font-bold text-[#141414] disabled:opacity-40"
                >
                  <Link2 className="h-4 w-4" strokeWidth={2.2} />
                  {loading ? "Linking" : "Link"}
                </button>
              </div>
              {status && (
                <div
                  className={`mt-2 text-[12px] ${error ? "text-[#fb6a5f]" : "text-lime"}`}
                >
                  {status}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
