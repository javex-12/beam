import { motion, AnimatePresence } from "framer-motion";
import { ArrowDownLeft, ArrowUpRight, FolderOpen, ShieldCheck } from "lucide-react";
import type { TransferRecord } from "../types";
import { beamApi } from "../lib/beamApi";

interface TransferFeedProps {
  transfers: TransferRecord[];
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i >= 2 ? 1 : 0)} ${sizes[i]}`;
}

export function TransferFeed({ transfers }: TransferFeedProps) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#52525A]">
          Recent Beams
        </span>
        <span className="text-[11px] font-mono-tabular text-[#52525A]">
          {transfers.length} {transfers.length === 1 ? "ITEM" : "ITEMS"}
        </span>
      </div>

      <div className="rounded-2xl tonal-card overflow-hidden divide-y divide-white/[0.06]">
        {transfers.length === 0 ? (
          <div className="px-6 py-8 flex items-center justify-between">
            <div>
              <div className="text-[13px] font-medium text-[#8E8E93]">
                No transfers yet
              </div>
              <div className="text-[11.5px] text-[#52525A] mt-0.5 font-mono-tabular">
                4 MB parallel QUIC streams • SHA-256 verified • Instant resume
              </div>
            </div>
            <span className="text-[10.5px] font-mono-tabular px-3 py-1 rounded-full bg-[#09090C] text-[#52525A] border border-white/[0.06]">
              STANDBY
            </span>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {transfers.map((item) => {
              const pct =
                item.file_size > 0
                  ? Math.min(100, Math.round((item.bytes_transferred / item.file_size) * 100))
                  : 100;
              const isActive = item.status === "active";
              const isDone = item.status === "completed";

              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  className="px-5 py-3.5 hover:bg-[#1E1E26]/60 transition-colors"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#09090C] border border-white/[0.08] flex items-center justify-center shrink-0">
                        {item.direction === "send" ? (
                          <ArrowUpRight className="w-4 h-4 text-[#00E599]" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4 text-[#00E599]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-semibold text-[#F5F5F7] truncate">
                            {item.file_name}
                          </span>
                          {isDone && item.sha256 && (
                            <span
                              title={`SHA-256: ${item.sha256}`}
                              className="inline-flex items-center gap-1 text-[10px] font-mono-tabular px-2 py-0.5 rounded-full bg-[#00E599]/10 text-[#00E599]"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              Verified
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[#8E8E93] mt-0.5">
                          {item.direction === "send" ? `To ${item.peer_name}` : `From ${item.peer_name}`} •{" "}
                          {formatBytes(item.file_size)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono-tabular">
                        <div className="text-[13px] font-semibold text-[#00E599]">
                          {item.speed_mbps.toFixed(1)} MB/s
                        </div>
                        <div className="text-[10.5px] text-[#8E8E93]">
                          {isDone ? "100%" : `${pct}%`}
                        </div>
                      </div>

                      {isDone && (
                        <button
                          onClick={() => beamApi.openInFolder(item.local_path)}
                          className="px-3 py-1.5 rounded-full bg-[#09090C] hover:bg-[#262630] border border-white/[0.09] text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#8E8E93]" />
                          Reveal
                        </button>
                      )}
                    </div>
                  </div>

                  {isActive && (
                    <div className="mt-2.5 h-1 w-full rounded-full bg-[#09090C] overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ ease: "easeOut", duration: 0.18 }}
                        className="h-full bg-[#00E599] shadow-[0_0_12px_#00E599]"
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </section>
  );
}
