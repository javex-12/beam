import { useMemo } from "react";
import {
  ArrowUpRight,
  Clipboard,
  FolderOpen,
  Laptop,
  Monitor,
  Plus,
  ScanLine,
  Send,
  Smartphone,
} from "lucide-react";
import type { IdentityInfo, PeerView, TransferRecord } from "../types";
import { formatBytes, formatSpeed } from "../lib/format";

interface TransferScreenProps {
  identity: IdentityInfo | null;
  peers: PeerView[];
  selectedPeer: PeerView | null;
  transfers: TransferRecord[];
  onSelectPeer: (id: string) => void;
  onSendFiles: () => void;
  onClipboard: () => void;
  onOpenFolders: () => void;
  onOpenPairing: () => void;
  onReconnect: (peerId: string) => void;
  onRetryTransfer: (transfer: TransferRecord) => void;
}

function Tile({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Send;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start gap-3 rounded-[20px] bg-card px-4 py-4 text-left transition-colors active:bg-[#1d1d1d]"
    >
      <Icon className="h-5 w-5 text-bone" strokeWidth={1.9} />
      <span className="text-[12.5px] font-semibold text-bone">{label}</span>
    </button>
  );
}

function statusLine(peer: PeerView | null): string {
  if (!peer) return "Not connected";
  const { link } = peer;
  const attempt = link.attempt > 0 ? ` · try ${link.attempt}` : "";
  switch (link.phase) {
    case "online":
      return `${link.path_kind || "Direct"} · ${link.latency_ms} ms`;
    case "dialing":
      return `Connecting${attempt}`;
    case "backoff": {
      const seconds =
        link.retry_in_ms != null ? Math.max(1, Math.round(link.retry_in_ms / 1000)) : null;
      return seconds != null
        ? `Retrying in ${seconds}s${attempt}`
        : `Retrying${attempt}`;
    }
    case "paused":
      return "Auto-reconnect is off";
    default:
      return "Not connected";
  }
}

/** The idle hero: concentric orbits, this device in the middle, pairing one tap away. */
function OrbitEmpty({
  identity,
  onOpenPairing,
}: {
  identity: IdentityInfo | null;
  onOpenPairing: () => void;
}) {
  return (
    <div className="relative mt-6 h-[292px] w-full">
      <div className="absolute left-1/2 top-1/2 h-[286px] w-[286px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.055]" />
      <div className="absolute left-1/2 top-1/2 h-[212px] w-[212px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/[0.09]" />
      <div className="absolute left-1/2 top-1/2 h-[144px] w-[144px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.045]" />

      <span className="absolute left-[13%] top-[34%] h-2 w-2 rounded-full border border-dashed border-white/20" />
      <span className="absolute right-[22%] top-[20%] h-1.5 w-1.5 rounded-full bg-white/20" />
      <span className="absolute bottom-[24%] left-[26%] h-1.5 w-1.5 rounded-full bg-white/15" />
      <span className="absolute right-[12%] top-[52%] h-2.5 w-2.5 rounded-full bg-white/25" />

      <button
        type="button"
        onClick={onOpenPairing}
        aria-label="Pair a device"
        className="absolute right-[7%] top-[62px] flex h-[70px] w-[70px] items-center justify-center rounded-full border border-dashed border-beam/55 bg-beam/[0.08] text-beam transition-colors active:bg-beam/15"
      >
        <Plus className="h-7 w-7" strokeWidth={2.2} />
      </button>

      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="flex h-[112px] w-[112px] items-center justify-center rounded-[36px] bg-beam shadow-[0_0_0_12px_rgba(255,138,52,0.07)]">
          <Monitor className="h-10 w-10 text-[#141414]" strokeWidth={2} />
        </div>
      </div>

      <div className="absolute inset-x-0 top-[calc(50%+72px)] text-center">
        <div className="text-[15px] font-extrabold tracking-[-0.02em] text-bone">
          {(identity?.device_name ?? "This device").toUpperCase()}
        </div>
        <div className="mt-0.5 text-[12.5px] text-ash">This device</div>
      </div>
    </div>
  );
}

function Progress({ transfer }: { transfer: TransferRecord }) {
  const pct = Math.min(
    100,
    Math.round((transfer.bytes_transferred / Math.max(1, transfer.file_size)) * 100)
  );
  return (
    <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full bg-beam" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function TransferScreen({
  identity,
  peers,
  selectedPeer,
  transfers,
  onSelectPeer,
  onSendFiles,
  onClipboard,
  onOpenFolders,
  onOpenPairing,
  onReconnect,
  onRetryTransfer,
}: TransferScreenProps) {
  const active = useMemo(
    () =>
      transfers.find(
        (t) => t.status === "active" && t.peer_id === selectedPeer?.device_id
      ) ?? null,
    [transfers, selectedPeer?.device_id]
  );

  const recent = useMemo(() => transfers.slice(0, 8), [transfers]);

  if (!selectedPeer) {
    return (
      <div>
        <h1 className="headline whitespace-pre-line text-[42px] text-bone">
          {"No\ndevices\nyet"}
        </h1>
        <p className="mt-3 max-w-[232px] text-[14.5px] leading-snug text-ash">
          Tap the + to pair one. Takes a few seconds.
        </p>

        <OrbitEmpty identity={identity} onOpenPairing={onOpenPairing} />

        <button
          type="button"
          onClick={onOpenPairing}
          className="mt-4 flex h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-beam text-[15.5px] font-bold text-[#141414] transition-transform active:scale-[0.99]"
        >
          <ScanLine className="h-5 w-5" strokeWidth={2.2} />
          Pair a device
        </button>

        <div className="mt-3 grid grid-cols-3 gap-2.5">
          <Tile icon={Send} label="Send files" onClick={onSendFiles} />
          <Tile icon={Clipboard} label="Clipboard" onClick={onClipboard} />
          <Tile icon={FolderOpen} label="Folders" onClick={onOpenFolders} />
        </div>

        {recent.length > 0 && (
        <RecentList transfers={recent} onRetryTransfer={onRetryTransfer} />
      )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-[26px] bg-beam p-5">
        <div className="pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full bg-black/[0.07]" />
        <div className="pointer-events-none absolute -right-2 -top-3 h-24 w-24 rounded-full bg-black/[0.05]" />

        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#141414]/60">
              Destination
            </div>
            <div className="mt-1.5 max-w-[200px] truncate text-[30px] font-extrabold leading-none tracking-[-0.045em] text-[#141414]">
              {selectedPeer.device_name}
            </div>
            <div className="mt-2 text-[13px] font-semibold text-[#141414]/70">
              {statusLine(selectedPeer)}
            </div>
            {selectedPeer.link.phase !== "online" && (
              <button
                type="button"
                onClick={() => onReconnect(selectedPeer.device_id)}
                className="mt-2 text-[12.5px] font-bold text-[#141414] underline decoration-[#141414]/40 underline-offset-2"
              >
                Reconnect now
              </button>
            )}
          </div>
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px] bg-[#141414]/[0.13]">
            <Smartphone className="h-6 w-6 text-[#141414]" strokeWidth={1.9} />
          </div>
        </div>

        <div className="relative mt-4 flex gap-2">
          <button
            type="button"
            onClick={onSendFiles}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#141414] text-[13.5px] font-bold text-cream"
          >
            <Send className="h-4 w-4" strokeWidth={2} />
            Send files
          </button>
          <button
            type="button"
            onClick={onClipboard}
            className="flex h-10 items-center justify-center gap-2 rounded-full bg-[#f4eee2] px-4 text-[13.5px] font-bold text-[#141414]"
          >
            <Clipboard className="h-4 w-4" strokeWidth={2} />
            Clipboard
          </button>
        </div>
      </div>

      {peers.length > 1 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
          {peers.map((peer) => {
            const selected = peer.device_id === selectedPeer.device_id;
            return (
              <button
                key={peer.device_id}
                type="button"
                onClick={() => onSelectPeer(peer.device_id)}
                className={`flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors ${
                  selected ? "bg-bone text-[#141414]" : "bg-card text-ash"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    peer.link.phase === "online" ? "bg-lime" : "bg-[#7a766e]"
                  }`}
                />
                <span className="max-w-[130px] truncate">{peer.device_name}</span>
              </button>
            );
          })}
        </div>
      )}

      {active && (
        <div className="rounded-[22px] bg-card px-5 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0 truncate text-[13.5px] font-semibold text-bone">
              {active.file_name}
            </div>
            <div className="shrink-0 text-[12px] font-semibold text-beam">
              {formatSpeed(active.speed_mbps)}
            </div>
          </div>
          <div className="mt-1 text-[11.5px] text-ash">
            {formatBytes(active.bytes_transferred)} of {formatBytes(active.file_size)}
          </div>
          <Progress transfer={active} />
        </div>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        <Tile icon={Send} label="Send files" onClick={onSendFiles} />
        <Tile icon={Clipboard} label="Clipboard" onClick={onClipboard} />
        <Tile icon={FolderOpen} label="Folders" onClick={onOpenFolders} />
      </div>

      <div className="flex items-start gap-3 rounded-[22px] bg-card px-5 py-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-white/[0.06]">
          <Laptop className="h-4 w-4 text-ash" strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-faint">
            This device
          </div>
          <div className="mt-0.5 truncate text-[14px] font-bold text-bone">
            {identity?.device_name ?? "This device"}
          </div>
          <div className="mt-0.5 text-[12px] text-ash">
            {selectedPeer.link.phase === "online"
              ? "Ready — drop files anywhere or pick them above."
              : "Reconnecting in the background."}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenPairing}
          aria-label="Pair another device"
          className="ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card-2 text-bone"
        >
          <Plus className="h-5 w-5" strokeWidth={2.2} />
        </button>
      </div>

      {recent.length > 0 && (
        <RecentList transfers={recent} onRetryTransfer={onRetryTransfer} />
      )}
    </div>
  );
}

function RecentList({
  transfers,
  onRetryTransfer,
}: {
  transfers: TransferRecord[];
  onRetryTransfer: (transfer: TransferRecord) => void;
}) {
  return (
    <div className="space-y-2 pt-1">
      <div className="micro px-1 text-faint">Recent</div>
      {transfers.map((transfer) => (
        <div key={transfer.id} className="rounded-[20px] bg-card px-5 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-[13.5px] font-semibold text-bone">
                {transfer.file_name}
              </div>
              <div className="mt-0.5 truncate text-[11.5px] text-ash">
                {transfer.direction === "send" ? "Sent to" : "Received from"}{" "}
                {transfer.peer_name} · {formatBytes(transfer.file_size)}
              </div>
            </div>
            <div className="flex shrink-0 items-center">
              {transfer.status === "completed" ? (
                <span className="text-[11.5px] font-semibold text-lime">done</span>
              ) : transfer.status === "failed" ? (
                <span className="text-[11.5px] font-semibold text-[#fb6a5f]">failed</span>
              ) : transfer.status === "active" ? (
                <span className="flex items-center gap-1 text-[11.5px] font-semibold text-beam">
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.4} />
                  live
                </span>
              ) : (
                <span className="text-[11.5px] font-semibold text-faint">queued</span>
              )}
            </div>
          </div>
          {transfer.status === "active" && <Progress transfer={transfer} />}
          {transfer.status === "failed" && (
            <div className="mt-1.5 flex items-start justify-between gap-3">
              <div className="min-w-0 text-[11.5px] leading-snug text-[#fb6a5f]">
                {transfer.error ?? "The transfer did not finish"}
              </div>
              {transfer.direction === "send" && transfer.local_path && (
                <button
                  type="button"
                  onClick={() => onRetryTransfer(transfer)}
                  className="shrink-0 rounded-full bg-card-2 px-3 py-1.5 text-[11.5px] font-bold text-bone"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
