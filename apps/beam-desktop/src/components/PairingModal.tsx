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
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setStatus(null);
      beamApi.getPairingQr().then(setQrInfo).catch(() => {});
    }
  }, [open]);

  const handleCopyUri = async () => {
    if (!qrInfo) return;
    await navigator.clipboard.writeText(qrInfo.uri);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handlePair = async () => {
    if (!pasteInput.trim()) return;
    setLoading(true);
    setStatus(null);
    try {
      const peer = await beamApi.pairWithPayload(pasteInput.trim());
      setStatus(`Paired with ${peer.device_name}`);
      setPasteInput("");
      onPaired();
      setTimeout(onClose, 700);
    } catch (err) {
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
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            className="w-full max-w-md rounded-2xl surface-card p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-base font-semibold heading-tight text-[#F5F5F7]">
                  Trust-Once Ed25519 Pairing
                </h2>
                <p className="text-[12px] text-[#8E8E93]">
                  Scan once or paste a BEAM pairing URI to establish permanent trust.
                </p>
              </div>
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[#F5F5F7] hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {qrInfo && (
              <div className="flex flex-col items-center p-4 rounded-xl bg-[#0A0A0C] border border-white/[0.07] mb-5">
                <div className="p-3 bg-white rounded-xl mb-3">
                  <QRCodeSVG value={qrInfo.uri} size={156} />
                </div>
                <button
                  onClick={handleCopyUri}
                  className="flex items-center gap-1.5 text-[12px] font-mono-tabular text-[#00E599] hover:underline cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied Pairing URI" : "Copy Pairing URI (for PC-to-PC test)"}
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              <label className="block text-[11px] uppercase tracking-wider text-[#8E8E93]">
                Pair with Remote Device URI
              </label>
              <div className="flex gap-2">
                <input
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  placeholder="beam://pair?data=..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0A0A0C] border border-white/[0.07] text-[12px] font-mono-tabular text-[#F5F5F7] placeholder:text-[#48484A] focus:outline-none focus:border-[#00E599]/60"
                />
                <button
                  onClick={handlePair}
                  disabled={loading || !pasteInput.trim()}
                  className="px-3.5 py-2 rounded-lg bg-[#00E599] disabled:opacity-40 text-[#0A0A0C] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {loading ? "Linking..." : "Link"}
                </button>
              </div>
              {status && (
                <div className="text-[12px] text-[#00E599] font-mono-tabular pt-1">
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
