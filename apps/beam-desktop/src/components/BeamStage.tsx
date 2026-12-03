import { useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, ClipboardPaste, Laptop, Plus, Smartphone } from "lucide-react";
import type { IdentityInfo, PeerView, TransferRecord } from "../types";
import { beamApi } from "../lib/beamApi";
import { formatBytes } from "../lib/format";
import { useCountdown } from "../lib/hooks";
import { AnimatedNumber, PhaseChip } from "./ui";

interface BeamStageProps {
  identity: IdentityInfo | null;
  selectedPeer: PeerView | null;
  transfers: TransferRecord[];
  onDropFiles: (paths: string[]) => void;
  onPickFiles: () => void;
  onPasteClipboard: () => void;
  onOpenPairing: () => void;
}

function NodeCard({
  role,
  name,
  icon: Icon,
}: {
  role: string;
  name: string;
  icon: typeof Laptop;
}) {
  return (
    <div className="w-full min-w-0 rounded-[12px] border border-white/[0.07] bg-white/[0.02] px-3.5 py-3 sm:w-[164px] sm:shrink-0">
      <div className="flex items-center gap-2">
        <Icon className="h-3.5 w-3.5 text-faint" strokeWidth={1.6} />
        <span className="label">{role}</span>
      </div>
      <div className="mt-1.5 truncate text-[12.5px] font-medium text-bone">{name}</div>
    </div>
  );
}

export function BeamStage({
  identity,
  selectedPeer,
  transfers,
  onDropFiles,
  onPickFiles,
  onPasteClipboard,
  onOpenPairing,
}: BeamStageProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const link = selectedPeer?.link;
  const phase = link?.phase ?? "idle";
  const online = phase === "online";
  const retryMs = useCountdown(link?.retry_in_ms ?? null);

  const active = useMemo(
    () =>
      transfers.find(
        (t) => t.status === "active" && t.peer_id === selectedPeer?.device_id
      ) ?? null,
    [transfers, selectedPeer?.device_id]
  );

  const speed = online && active ? active.speed_mbps : 0;
  const pct = active
    ? Math.min(100, Math.round((active.bytes_transferred / Math.max(1, active.file_size)) * 100))
    : 0;

  // The native picker hands back real paths (content URIs are copied to cache for us);
  // the hidden input is the browser preview's fallback.
  const handlePick = () => {
    if (beamApi.isNative()) {
      onPickFiles();
      return;
    }
    inputRef.current?.click();
  };

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const paths = Array.from(event.target.files ?? [])
      .map((file) => (file as File & { path?: string }).path || file.name)
      .filter(Boolean);
    if (paths.length > 0) onDropFiles(paths);
    event.target.value = "";
  };

  if (!selectedPeer) {
    return (
      <section className="panel-lit flex flex-col items-center justify-center px-8 py-16 text-center">
        <span className="label">No link</span>
        <h2 className="display mt-3 max-w-[420px] text-[34px] leading-[1.1] text-bone">
          Two machines, one gesture.
        </h2>
        <p className="mt-3 max-w-[360px] text-[12.5px] leading-relaxed text-ash">
          Pair this station once. After that, files, clipboard and media move between your
          devices with no account, no cloud and no prompts.
        </p>
        <button onClick={onOpenPairing} className="btn btn-signal mt-6">
          <Plus className="h-4 w-4" strokeWidth={2} />
          Pair a device
        </button>
        <div className="mt-8 flex items-center gap-4">
          <span className="label text-[9px]">quic transport</span>
          <span className="h-3 w-px bg-white/10" />
          <span className="label text-[9px]">sha-256 verified</span>
          <span className="h-3 w-px bg-white/10" />
          <span className="label text-[9px]">resumable</span>
        </div>
      </section>
    );
  }

  const headline = !online
    ? phase === "dialing"
      ? "Handshaking"
      : phase === "backoff"
        ? "Reconnecting"
        : phase === "paused"
          ? "Paused"
          : "Standing by"
    : active
      ? "Streaming"
      : "Tunnel ready";

  const detail = online
    ? `${link?.latency_ms ?? 0} ms round trip`
    : phase === "backoff"
      ? retryMs > 0
        ? `next attempt in ${(retryMs / 1000).toFixed(1)}s · try ${link?.attempt ?? 1}`
        : `attempt ${link?.attempt ?? 1}`
      : phase === "dialing"
        ? "opening quic stream"
        : phase === "paused"
          ? "daemon is off"
          : "no attempt yet";

  return (
    <section className="panel-lit overflow-hidden">
      <div className="flex items-center justify-between border-b hairline px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="label">Tunnel</span>
          <span className="h-3 w-px bg-white/10" />
          <span className="tabular text-[10.5px] text-ash">{link?.path_kind ?? "—"}</span>
        </div>
        <div className="hidden items-center gap-3 sm:flex">
          <span className="label">4 mb chunks</span>
          <span className="h-3 w-px bg-white/10" />
          <span className="label">parallel streams</span>
        </div>
      </div>

      <div className="px-4 pt-6 pb-5 sm:px-6 sm:pt-7 sm:pb-6">
        <div className="flex items-end justify-between gap-6">
          <div>
            <span className="label">Throughput</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="display tabular text-[52px] leading-[0.85] text-bone sm:text-[76px]">
                <AnimatedNumber value={speed} decimals={1} />
              </span>
              <span className="text-[13px] text-ash">MB/s</span>
            </div>
          </div>
          <div className="pb-1 text-right">
            <span className="label">State</span>
            <div className="mt-1.5 text-[13px] font-medium text-bone">{headline}</div>
            <div className="tabular text-[10.5px] text-faint">{detail}</div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:mt-7 sm:flex sm:items-center sm:gap-4">
          <NodeCard
            role="This station"
            name={identity?.device_name ?? "This device"}
            icon={Laptop}
          />

          <div className="relative hidden h-14 flex-1 items-center sm:flex">
            <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.08]" />
            {online ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="beam-sweep absolute top-1/2 h-px w-24 -translate-y-1/2 bg-gradient-to-r from-transparent via-signal to-transparent"
              />
            ) : (
              <div
                className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(90deg, rgba(255,255,255,0.16) 0 3px, transparent 3px 9px)",
                }}
              />
            )}

            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <PhaseChip phase={phase}>
                {online
                  ? "live"
                  : phase === "dialing"
                    ? "handshaking"
                    : phase === "backoff"
                      ? retryMs > 0
                        ? `${(retryMs / 1000).toFixed(1)}s`
                        : "retrying"
                      : phase === "paused"
                        ? "paused"
                        : "standby"}
              </PhaseChip>
            </div>

            {phase === "backoff" && (
              <motion.div
                key={link?.retry_in_ms ?? 0}
                initial={{ opacity: 0.55, scaleX: 0 }}
                animate={{ opacity: 1, scaleX: 1 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                style={{ transformOrigin: "left" }}
                className="absolute left-0 top-1/2 h-[2px] w-1/3 -translate-y-1/2 rounded-full bg-signal/40"
              />
            )}
          </div>

          <NodeCard
            role="Destination"
            name={selectedPeer.device_name}
            icon={Smartphone}
          />
        </div>

        {active && (
          <div className="mt-6">
            <div className="flex items-baseline justify-between gap-4">
              <div className="min-w-0 truncate text-[11.5px] text-ash">
                <span className="text-bone">{active.file_name}</span>
                <span className="px-1.5 text-faint">·</span>
                {formatBytes(active.bytes_transferred)} of {formatBytes(active.file_size)}
              </div>
              <span className="tabular text-[10.5px] text-signal">
                {online ? `${pct}%` : "held"}
              </span>
            </div>
            <div className="mt-2 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.07]">
              <motion.div
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.35, ease: "easeOut" }}
                className="h-full rounded-full bg-signal"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 border-t hairline px-4 py-4 sm:px-6">
        <input ref={inputRef} type="file" multiple className="hidden" onChange={handleFileInput} />
        <button onClick={handlePick} className="btn btn-signal">
          <Plus className="h-4 w-4" strokeWidth={2.2} />
          Send files
          <ArrowUpRight className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
        </button>
        <button onClick={onPasteClipboard} className="btn">
          <ClipboardPaste className="h-3.5 w-3.5 text-signal" strokeWidth={1.8} />
          Beam clipboard
        </button>
        <div className="ml-auto hidden items-center gap-2 sm:flex">
          <span className="text-[11px] text-faint">Drop files anywhere</span>
          <span className="kbd">Ctrl</span>
          <span className="kbd">V</span>
        </div>
      </div>
    </section>
  );
}
