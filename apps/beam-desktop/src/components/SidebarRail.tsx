import { motion } from "framer-motion";
import { Disc3, Radio, SlidersHorizontal } from "lucide-react";
import type { IdentityInfo, NavSection, PeerView } from "../types";
import { phaseText, shortDeviceId } from "../lib/format";
import { useCountdown } from "../lib/hooks";
import { StatusDot } from "./ui";

interface SidebarRailProps {
  identity: IdentityInfo | null;
  peers: PeerView[];
  selectedPeerId: string | null;
  onSelectPeer: (id: string) => void;
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Radio }> = [
  { id: "runway", label: "Bridge", icon: Radio },
  { id: "media", label: "Media", icon: Disc3 },
  { id: "settings", label: "System", icon: SlidersHorizontal },
];

const SPRING = { type: "spring" as const, stiffness: 420, damping: 34, mass: 0.7 };

function DeviceRow({
  peer,
  selected,
  onSelect,
}: {
  peer: PeerView;
  selected: boolean;
  onSelect: () => void;
}) {
  const retryMs = useCountdown(peer.link.retry_in_ms);
  const online = peer.link.phase === "online";

  return (
    <button
      onClick={onSelect}
      className={`group relative w-full rounded-[10px] border px-3 py-2.5 text-left transition-colors ${
        selected
          ? "border-white/[0.09] bg-white/[0.05]"
          : "border-transparent hover:border-white/[0.05] hover:bg-white/[0.025]"
      }`}
    >
      {selected && (
        <motion.span
          layoutId="device-marker"
          transition={SPRING}
          className="absolute top-2.5 bottom-2.5 -left-px w-[2px] rounded-full bg-signal"
        />
      )}
      <div className="flex items-center gap-2.5">
        <StatusDot phase={peer.link.phase} />
        <span className="truncate text-[12.5px] font-medium text-bone">{peer.device_name}</span>
        {online && (
          <span className="ml-auto shrink-0 tabular text-[10px] text-faint">
            {peer.link.latency_ms}ms
          </span>
        )}
      </div>
      <div className="mt-1 flex items-center gap-2 pl-[16px]">
        <span
          className={`truncate tabular text-[10.5px] ${
            online ? "text-ash" : peer.link.phase === "dialing" ? "text-signal/90" : "text-faint"
          }`}
        >
          {phaseText(peer.link, retryMs)}
        </span>
        {peer.link.attempt > 0 && peer.link.phase !== "online" && (
          <span className="ml-auto shrink-0 label text-[9px]">#{peer.link.attempt}</span>
        )}
      </div>
    </button>
  );
}

export function SidebarRail({
  identity,
  peers,
  selectedPeerId,
  onSelectPeer,
  activeNav,
  onSelectNav,
}: SidebarRailProps) {
  const live = peers.filter((p) => p.link.phase === "online").length;

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r hairline bg-ink-soft/60">
      <div className="px-5 pt-5 pb-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-signal/30 bg-signal/15">
            <span className="flex flex-col gap-[3px]">
              <span className="block h-[2px] w-3 rounded-full bg-signal" />
              <span className="block h-[2px] w-2 rounded-full bg-signal/70" />
              <span className="block h-[2px] w-1 rounded-full bg-signal/40" />
            </span>
          </div>
          <div>
            <div className="display text-[19px] leading-none text-bone">Beam</div>
            <div className="label mt-1 text-[9px]">local bridge</div>
          </div>
        </div>
      </div>

      <nav className="space-y-0.5 px-3">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeNav === id;
          return (
            <button
              key={id}
              onClick={() => onSelectNav(id)}
              className="relative flex h-9 w-full items-center gap-3 rounded-[9px] px-3 text-[12.5px]"
            >
              {active && (
                <motion.span
                  layoutId="nav-active"
                  transition={SPRING}
                  className="absolute inset-0 rounded-[9px] border border-white/[0.07] bg-white/[0.045]"
                />
              )}
              <Icon
                className={`relative z-10 h-[15px] w-[15px] transition-colors ${
                  active ? "text-signal" : "text-faint group-hover:text-ash"
                }`}
                strokeWidth={1.7}
              />
              <span
                className={`relative z-10 transition-colors ${active ? "text-bone" : "text-ash"}`}
              >
                {label}
              </span>
              {active && (
                <motion.span
                  layoutId="nav-dot"
                  transition={SPRING}
                  className="relative z-10 ml-auto h-1 w-1 rounded-full bg-signal"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-7 flex items-baseline justify-between px-5">
        <span className="label">Devices</span>
        <span className="tabular text-[10px] text-faint">
          {live}/{peers.length}
        </span>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto px-3 py-2.5">
        {peers.length === 0 ? (
          <p className="px-2 py-3 text-[11.5px] leading-relaxed text-faint">
            No devices paired yet. Pairing takes one scan and is remembered permanently.
          </p>
        ) : (
          peers.map((peer) => (
            <DeviceRow
              key={peer.device_id}
              peer={peer}
              selected={peer.device_id === selectedPeerId}
              onSelect={() => {
                onSelectPeer(peer.device_id);
                onSelectNav("runway");
              }}
            />
          ))
        )}
      </div>

      <footer className="border-t hairline px-5 py-4">
        <div className="flex items-baseline justify-between">
          <span className="label">This station</span>
          <span className="tabular text-[10px] text-signal">
            :{identity?.quic_port ?? "—"}
          </span>
        </div>
        <div className="mt-1.5 truncate text-[12.5px] font-medium text-bone">
          {identity?.device_name ?? "Starting engine…"}
        </div>
        <div className="truncate tabular text-[10px] text-faint">
          {shortDeviceId(identity?.device_id)}
        </div>
      </footer>
    </aside>
  );
}
