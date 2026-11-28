import { useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, ClipboardPaste, Laptop, Plus, Smartphone } from "lucide-react";
import type { IdentityInfo, PeerView, TransferRecord } from "../types";

interface DropRunwayProps {
  identity: IdentityInfo | null;
  selectedPeer: PeerView | null;
  transfers: TransferRecord[];
  onDropFiles: (paths: string[]) => void;
  onPasteClipboard: () => void;
}

export function DropRunway({
  identity,
  selectedPeer,
  transfers,
  onDropFiles,
  onPasteClipboard,
}: DropRunwayProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const activeTransfer = useMemo(
    () => transfers.find((t) => t.status === "active") ?? transfers[0] ?? null,
    [transfers]
  );

  const liveSpeed = activeTransfer ? activeTransfer.speed_mbps : 0;
  const isConnected = Boolean(selectedPeer?.connected);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const paths = files
      .map((f) => (f as File & { path?: string }).path || f.name)
      .filter(Boolean);
    if (paths.length > 0) {
      onDropFiles(paths);
    }
    e.target.value = "";
  };

  return (
    <section className="relative rounded-2xl tonal-card bg-radar-mesh overflow-hidden">
      {/* Ambient Emerald Mesh Glow */}
      <div
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[560px] h-[280px] rounded-full blur-[90px] transition-opacity duration-500"
        style={{
          background:
            "radial-gradient(circle, rgba(0,229,153,0.16) 0%, rgba(0,229,153,0.02) 60%, transparent 100%)",
          opacity: isConnected ? 1 : 0.35,
        }}
      />

      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInput}
      />

      <div className="relative z-10 p-6 flex flex-col gap-6">
        {/* Living Uber-Style Spatial Bridge Map */}
        <div className="relative h-40 rounded-xl bg-[#09090C]/85 border border-white/[0.07] px-6 flex items-center justify-between overflow-hidden">
          {/* Concentric Radar Rings */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="w-56 h-56 rounded-full border border-white/[0.04]" />
            <div className="absolute w-96 h-96 rounded-full border border-white/[0.03]" />
            {isConnected && (
              <motion.div
                animate={{ scale: [0.7, 1.35], opacity: [0.35, 0] }}
                transition={{ repeat: Infinity, duration: 2.6, ease: "easeOut" }}
                className="absolute w-48 h-48 rounded-full border border-[#00E599]/40"
              />
            )}
          </div>

          {/* Left Node: Local Station */}
          <div className="relative z-10 flex items-center gap-3 uber-pill rounded-2xl px-4 py-3">
            <div className="w-9 h-9 rounded-xl bg-[#17171D] border border-white/[0.09] flex items-center justify-center">
              <Laptop className="w-4 h-4 text-[#F5F5F7]" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.12em] text-[#8E8E93]">
                Local Node
              </div>
              <div className="text-[13px] font-semibold text-[#F5F5F7]">
                {identity?.device_name ?? "This PC"}
              </div>
            </div>
          </div>

          {/* Center Animated Beam Arc & Live Speed */}
          <div className="relative z-10 flex-1 mx-4 flex flex-col items-center justify-center">
            <div className="text-[40px] leading-none font-bold heading-tight font-mono-tabular text-[#F5F5F7]">
              {liveSpeed > 0 ? liveSpeed.toFixed(1) : "0.0"}
              <span className="text-[14px] font-medium text-[#8E8E93] ml-1.5">MB/s</span>
            </div>

            <div className="w-full max-w-[260px] h-6 flex items-center justify-center relative mt-1">
              <div className="w-full h-[2px] bg-white/[0.08] rounded-full overflow-hidden">
                {isConnected && (
                  <motion.div
                    animate={{ x: ["-100%", "100%"] }}
                    transition={{
                      repeat: Infinity,
                      duration: activeTransfer?.status === "active" ? 0.85 : 2.2,
                      ease: "linear",
                    }}
                    className="w-1/2 h-full bg-gradient-to-r from-transparent via-[#00E599] to-transparent"
                  />
                )}
              </div>
            </div>

            <div className="text-[10.5px] font-mono-tabular text-[#00E599]">
              {activeTransfer?.status === "active"
                ? "MULTI-STREAM QUIC ACTIVE"
                : isConnected
                ? `ZERO-LATENCY TUNNEL • ${selectedPeer?.latency_ms}ms`
                : "PAIR A DEVICE TO ACTIVATE TUNNEL"}
            </div>
          </div>

          {/* Right Node: Target Device */}
          <div className="relative z-10 flex items-center gap-3 uber-pill rounded-2xl px-4 py-3">
            <div className="w-9 h-9 rounded-xl bg-[#17171D] border border-white/[0.09] flex items-center justify-center relative">
              <Smartphone className="w-4 h-4 text-[#F5F5F7]" />
              <span
                className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border-2 border-[#0C0C10] ${
                  isConnected ? "bg-[#00E599] shadow-[0_0_8px_#00E599]" : "bg-[#52525A]"
                }`}
              />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.12em] text-[#8E8E93]">
                Target
              </div>
              <div className="text-[13px] font-semibold text-[#F5F5F7]">
                {selectedPeer ? selectedPeer.device_name : "Unlinked"}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Runway Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-[12.5px] text-[#8E8E93]">
            Drop files anywhere on this window, or press{" "}
            <kbd className="px-2 py-0.5 rounded-md bg-[#09090C] border border-white/[0.1] font-mono-tabular text-[11px] text-[#F5F5F7]">
              Ctrl + V
            </kbd>{" "}
            to beam clipboard instantly.
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={onPasteClipboard}
              disabled={!selectedPeer}
              className="h-10 px-4 rounded-full bg-[#09090C] hover:bg-[#1E1E26] disabled:opacity-35 border border-white/[0.1] text-[12.5px] font-medium text-[#F5F5F7] flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[#00E599]" />
              <span>Beam Clipboard</span>
            </button>

            <button
              onClick={() => inputRef.current?.click()}
              disabled={!selectedPeer}
              className="h-10 px-5 rounded-full bg-[#00E599] hover:bg-[#00cf89] disabled:opacity-35 text-[#040406] text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors shadow-[0_8px_28px_rgba(0,229,153,0.28)] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Send Files</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
