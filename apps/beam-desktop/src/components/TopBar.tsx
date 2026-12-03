import { QrCode, RotateCw, ShieldCheck } from "lucide-react";
import type { PeerView } from "../types";
import { phaseText } from "../lib/format";
import { useCountdown } from "../lib/hooks";
import { PhaseChip } from "./ui";

interface TopBarProps {
  selectedPeer: PeerView | null;
  onOpenPairing: () => void;
  onReconnect: () => void;
}

export function TopBar({ selectedPeer, onOpenPairing, onReconnect }: TopBarProps) {
  const retryMs = useCountdown(selectedPeer?.link.retry_in_ms ?? null);
  const phase = selectedPeer?.link.phase ?? "idle";
  const busy = phase === "dialing";

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b hairline px-6">
      <PhaseChip phase={phase}>
        {phase === "online"
          ? `${selectedPeer?.link.latency_ms ?? 0} ms`
          : phase === "dialing"
            ? "linking"
            : phase === "backoff"
              ? "retrying"
              : phase === "paused"
                ? "paused"
                : "idle"}
      </PhaseChip>

      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-bone">
          {selectedPeer?.device_name ?? "No device selected"}
        </div>
        <div className="truncate tabular text-[10.5px] text-faint">
          {selectedPeer
            ? phaseText(selectedPeer.link, retryMs)
            : "Pair a device to open a tunnel"}
        </div>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <span className="mr-1 hidden items-center gap-1.5 lg:flex">
          <ShieldCheck className="h-3.5 w-3.5 text-live/70" strokeWidth={1.7} />
          <span className="label">ed25519</span>
        </span>

        {selectedPeer && phase !== "online" && (
          <button onClick={onReconnect} className="btn" disabled={busy}>
            <RotateCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} strokeWidth={1.8} />
            {busy ? "Linking" : "Retry now"}
          </button>
        )}

        <button onClick={onOpenPairing} className="btn btn-primary">
          <QrCode className="h-3.5 w-3.5" strokeWidth={1.8} />
          Pair device
        </button>
      </div>
    </header>
  );
}
