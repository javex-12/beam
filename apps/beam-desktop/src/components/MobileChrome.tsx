import { motion } from "framer-motion";
import { Disc3, Radio, SlidersHorizontal } from "lucide-react";
import type { NavSection, PeerView } from "../types";
import { StatusDot } from "./ui";

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Radio }> = [
  { id: "runway", label: "Bridge", icon: Radio },
  { id: "media", label: "Media", icon: Disc3 },
  { id: "settings", label: "System", icon: SlidersHorizontal },
];

const SPRING = { type: "spring" as const, stiffness: 420, damping: 34, mass: 0.7 };

/** Horizontal device switcher — the rail's device list, flattened for a thumb. */
export function MobileDeviceStrip({
  peers,
  selectedPeerId,
  onSelectPeer,
  onOpenPairing,
}: {
  peers: PeerView[];
  selectedPeerId: string | null;
  onSelectPeer: (id: string) => void;
  onOpenPairing: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b hairline px-4 py-2.5 md:hidden">
      {peers.length === 0 && (
        <span className="text-[11.5px] text-faint">No devices paired yet</span>
      )}

      {peers.map((peer) => {
        const selected = peer.device_id === selectedPeerId;
        return (
          <button
            key={peer.device_id}
            onClick={() => onSelectPeer(peer.device_id)}
            className={`flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 transition-colors ${
              selected
                ? "border-white/[0.12] bg-white/[0.06]"
                : "border-white/[0.06] bg-white/[0.02]"
            }`}
          >
            <StatusDot phase={peer.link.phase} size={5} />
            <span
              className={`max-w-[132px] truncate text-[12px] ${
                selected ? "text-bone" : "text-ash"
              }`}
            >
              {peer.device_name}
            </span>
          </button>
        );
      })}

      <button
        onClick={onOpenPairing}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-signal/35 bg-signal/12 px-3 text-[12px] font-medium text-signal"
      >
        Pair
      </button>
    </div>
  );
}

/** Bottom navigation for phones; the rail covers this on desktop. */
export function MobileTabBar({
  activeNav,
  onSelectNav,
}: {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
}) {
  return (
    <nav className="flex shrink-0 items-stretch gap-1 border-t hairline bg-ink-soft/92 px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),8px)] backdrop-blur-xl md:hidden">
      {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
        const active = activeNav === id;
        return (
          <button
            key={id}
            onClick={() => onSelectNav(id)}
            className="relative flex flex-1 flex-col items-center gap-1 rounded-[10px] py-1.5"
          >
            {active && (
              <motion.span
                layoutId="mobile-nav-active"
                transition={SPRING}
                className="absolute inset-0 rounded-[10px] bg-white/[0.05]"
              />
            )}
            <Icon
              className={`relative z-10 h-4 w-4 ${active ? "text-signal" : "text-faint"}`}
              strokeWidth={1.8}
            />
            <span
              className={`relative z-10 text-[10px] ${
                active ? "text-bone" : "text-faint"
              }`}
            >
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
