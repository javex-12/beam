import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, Link2, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { beamApi } from "../lib/beamApi";
import type { PairingQrInfo } from "../types";

interface PairingModalProps {
  open: boolean;
  onClose: () => void;
  onPaired: () => void;
}

export function PairingModal({ open, onClose, onPaired }: PairingModalProps) {
  const [qrInfo, setQrInfo] = useState<PairingQrInfo | null>(null);
  const [pasteInput, setPasteInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    setError(false);
    beamApi.getPairingQr().then(setQrInfo).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleCopyUri = async () => {
    if (!qrInfo) return;
    await navigator.clipboard.writeText(qrInfo.uri);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handlePair = async () => {
    if (!pasteInput.trim()) return;
    setLoading(true);
    setStatus(null);
    setError(false);
    try {
      const peer = await beamApi.pairWithPayload(pasteInput.trim());
      setStatus(`Paired with ${peer.device_name}`);
      setPasteInput("");
      onPaired();
      window.setTimeout(onClose, 800);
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
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-[3px]"
        >
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ type: "spring", stiffness: 340, damping: 30 }}
            onClick={(event) => event.stopPropagation()}
            className="panel-lit w-full max-w-[420px] p-6"
          >
            <div className="flex items-start justify-between">
              <div>
                <span className="label">Pairing</span>
                <h2 className="display mt-1.5 text-[23px] leading-tight text-bone">
                  Trust once, forever
                </h2>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-ash">
                  Scan the code on the other device, or paste its pairing link here.
                </p>
              </div>
              <button
                onClick={onClose}
                className="-mr-1 -mt-1 flex h-7 w-7 items-center justify-center rounded-[8px] text-faint hover:bg-white/[0.05] hover:text-bone"
                aria-label="Close"
              >
                <X className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </div>

            {qrInfo && (
              <div className="mt-5 flex flex-col items-center rounded-[12px] border border-white/[0.07] bg-white/[0.02] py-5">
                <div className="rounded-[6px] bg-bone p-2.5">
                  <QRCodeSVG
                    value={qrInfo.uri}
                    size={148}
                    bgColor="#f1ece3"
                    fgColor="#101013"
                    level="M"
                  />
                </div>
                <button
                  onClick={handleCopyUri}
                  className="mt-3.5 flex items-center gap-1.5 tabular text-[10.5px] text-signal hover:underline"
                >
                  {copied ? (
                    <Check className="h-3 w-3" strokeWidth={2.4} />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.9} />
                  )}
                  {copied ? "Copied pairing link" : "Copy pairing link"}
                </button>
              </div>
            )}

            <div className="mt-5">
              <label className="label" htmlFor="pairing-input">
                Or paste a link
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="pairing-input"
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handlePair();
                  }}
                  placeholder="beam://pair?data=…"
                  className="h-9 flex-1 rounded-[9px] border border-white/[0.08] bg-white/[0.025] px-3 tabular text-[11.5px] text-bone placeholder:text-faint focus:border-signal/60 focus:outline-none"
                />
                <button
                  onClick={handlePair}
                  disabled={loading || !pasteInput.trim()}
                  className="btn btn-primary shrink-0"
                >
                  <Link2 className="h-3.5 w-3.5" strokeWidth={1.9} />
                  {loading ? "Linking" : "Link"}
                </button>
              </div>
              <AnimatePresence>
                {status && (
                  <motion.div
                    initial={{ opacity: 0, y: -3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className={`mt-2 tabular text-[10.5px] ${error ? "text-alarm" : "text-live"}`}
                  >
                    {status}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
