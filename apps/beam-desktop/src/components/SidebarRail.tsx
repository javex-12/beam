import { motion } from "framer-motion";
import { Disc3, Radio, SlidersHorizontal, Smartphone } from "lucide-react";
import type { IdentityInfo, NavSection, PeerView } from "../types";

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

export function SidebarRail({
  identity,
  peers,
  selectedPeerId,
  onSelectPeer,
  activeNav,
  onSelectNav,
}: SidebarRailProps) {
  return (
    <aside className="w-[244px] shrink-0 h-full rounded-2xl spatial-island flex flex-col justify-between select-none overflow-hidden">
      <div className="p-4 space-y-5">
        {/* Brand Capsule */}
        <div className="flex items-center justify-between px-1.5 pt-1">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-xl bg-[#00E599]/15 border border-[#00E599]/35 flex items-center justify-center shadow-[0_0_20px_rgba(0,229,153,0.2)]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00E599]" />
            </div>
            <div>
              <div className="text-[14px] font-bold tracking-[0.14em] text-[#F5F5F7]">
                BEAM
              </div>
              <div className="text-[10px] font-mono-tabular text-[#8E8E93]">
                QUIC :{identity?.quic_port ?? 49152}
              </div>
            </div>
          </div>
        </div>

        {/* Segmented Pill Nav */}
        <nav className="p-1 rounded-xl bg-[#09090C] border border-white/[0.06] grid grid-cols-3 gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeNav === id;
            return (
              <button
                key={id}
                onClick={() => onSelectNav(id)}
                className={`relative py-2 rounded-lg text-[11.5px] font-medium flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? "text-[#F5F5F7]" : "text-[#8E8E93] hover:text-[#F5F5F7]"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="beam-nav-pill"
                    transition={{ type: "spring", stiffness: 440, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[#1C1C24] border border-white/[0.09] shadow-sm"
                  />
                )}
                <Icon className={`relative z-10 w-3.5 h-3.5 ${active ? "text-[#00E599]" : ""}`} />
                <span className="relative z-10">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Trusted Hardware Dock */}
        <div className="space-y-2.5">
          <div className="px-1.5 flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#52525A]">
              Devices
            </span>
            <span className="text-[10.5px] font-mono-tabular px-2 py-0.5 rounded-full bg-[#17171D] text-[#8E8E93] border border-white/[0.06]">
              {peers.filter((p) => p.connected).length} live
            </span>
          </div>

          {peers.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-[#09090C] border border-white/[0.06] text-[11.5px] text-[#8E8E93] leading-relaxed">
              No devices paired. Click <span className="text-[#F5F5F7] font-medium">Pair Device</span> to link.
            </div>
          ) : (
            <div className="space-y-1.5">
              {peers.map((peer) => {
                const selected = peer.device_id === selectedPeerId;
                return (
                  <button
                    key={peer.device_id}
                    onClick={() => {
                      onSelectPeer(peer.device_id);
                      onSelectNav("runway");
                    }}
                    className={`w-full group flex items-center justify-between p-2.5 rounded-xl text-left transition-all cursor-pointer ${
                      selected
                        ? "bg-[#1B1B22] border border-[#00E599]/35 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                        : "bg-[#121217] hover:bg-[#17171D] border border-white/[0.05]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative w-8 h-8 rounded-lg bg-[#09090C] border border-white/[0.08] flex items-center justify-center shrink-0">
                        <Smartphone className={`w-4 h-4 ${selected ? "text-[#F5F5F7]" : "text-[#8E8E93]"}`} />
                        <span
                          className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#121217] ${
                            peer.connected ? "bg-[#00E599] shadow-[0_0_8px_#00E599]" : "bg-[#52525A]"
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[#F5F5F7] truncate">
                          {peer.device_name}
                        </div>
                        <div className="text-[10.5px] font-mono-tabular text-[#8E8E93] truncate">
                          {peer.connected ? `${peer.path_kind}` : `${peer.last_ip}`}
                        </div>
                      </div>
                    </div>

                    {peer.connected && (
                      <span className="text-[10.5px] font-mono-tabular px-2 py-0.5 rounded-full bg-[#00E599]/12 text-[#00E599] border border-[#00E599]/25 shrink-0">
                        {peer.latency_ms}ms
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Station Identity Footer */}
      <div className="m-3 p-3 rounded-xl bg-[#09090C] border border-white/[0.06]">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] uppercase tracking-[0.12em] text-[#52525A]">
            This Station
          </span>
          <span className="text-[10px] font-mono-tabular text-[#00E599]">Ed25519</span>
        </div>
        <div className="text-[12.5px] font-semibold text-[#F5F5F7] truncate">
          {identity?.device_name ?? "Loading..."}
        </div>
        <div className="text-[10.5px] font-mono-tabular text-[#52525A] truncate">
          {identity?.device_id.slice(0, 16) ?? "----------------"}
        </div>
      </div>
    </aside>
  );
}
