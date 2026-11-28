import { QrCode, ShieldCheck } from "lucide-react";
import type { PeerView } from "../types";

interface TopRadarHeaderProps {
  selectedPeer: PeerView | null;
  onOpenPairing: () => void;
}

export function TopRadarHeader({ selectedPeer, onOpenPairing }: TopRadarHeaderProps) {
  return (
    <header className="h-14 shrink-0 px-5 flex items-center justify-between">
      {/* Floating Uber Telemetry Pill */}
      <div className="flex items-center gap-2.5">
        <div className="uber-pill rounded-full pl-3 pr-4 py-1.5 flex items-center gap-2.5">
          <span className="relative flex h-2 w-2">
            {selectedPeer?.connected && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#00E599] opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                selectedPeer?.connected ? "bg-[#00E599]" : "bg-[#52525A]"
              }`}
            />
          </span>
          <span className="text-[12.5px] font-semibold text-[#F5F5F7]">
            {selectedPeer ? selectedPeer.device_name : "Ready to Link"}
          </span>
          <span className="h-3 w-[1px] bg-white/[0.12]" />
          <span className="text-[11.5px] font-mono-tabular text-[#8E8E93]">
            {selectedPeer?.connected ? (
              <>
                {selectedPeer.path_kind} •{" "}
                <span className="text-[#00E599]">{selectedPeer.latency_ms}ms</span>
              </>
            ) : (
              "Standby"
            )}
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#14141A] border border-white/[0.06] text-[11px] font-mono-tabular text-[#8E8E93]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#00E599]" />
          <span>TLS 1.3</span>
        </div>
      </div>

      {/* Uber High-Contrast Pill CTA */}
      <button
        onClick={onOpenPairing}
        className="px-4 py-2 rounded-full bg-[#F5F5F7] hover:bg-[#00E599] text-[#040406] text-[12px] font-semibold flex items-center gap-2 transition-colors shadow-[0_8px_24px_rgba(0,0,0,0.4)] cursor-pointer"
      >
        <QrCode className="w-3.5 h-3.5" />
        <span>Pair Device</span>
      </button>
    </header>
  );
}
