import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownLeft, ArrowUpRight, Check, FolderOpen, TriangleAlert } from "lucide-react";
import type { TransferRecord } from "../types";
import { formatBytes, formatSpeed } from "../lib/format";
import { beamApi } from "../lib/beamApi";

const STATUS_COPY: Record<TransferRecord["status"], string> = {
  queued: "queued",
  active: "active",
  completed: "verified",
  failed: "failed",
};

export function TransferQueue({ transfers }: { transfers: TransferRecord[] }) {
  return (
    <section className="flex min-h-0 flex-col">
      <div className="flex items-baseline justify-between px-1 pb-2.5">
        <span className="label">Recent beams</span>
        <span className="tabular text-[10px] text-faint">
          {String(transfers.length).padStart(2, "0")}
        </span>
      </div>

      <div className="panel min-h-0 overflow-hidden">
        {transfers.length === 0 ? (
          <div className="px-5 py-9 text-center">
            <div className="text-[12.5px] text-ash">Nothing has crossed yet.</div>
            <div className="mt-1 tabular text-[10.5px] text-faint">
              drop a file on the window or beam the clipboard
            </div>
          </div>
        ) : (
          <div className="max-h-[228px] divide-y divide-white/[0.05] overflow-y-auto">
            <AnimatePresence initial={false}>
              {transfers.map((item) => {
                const pct =
                  item.file_size > 0
                    ? Math.min(100, Math.round((item.bytes_transferred / item.file_size) * 100))
                    : 100;
                const active = item.status === "active";
                const failed = item.status === "failed";
                const complete = item.status === "completed";

                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ type: "spring", stiffness: 380, damping: 34 }}
                    className="group px-3.5 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.06] bg-white/[0.02]">
                        {failed ? (
                          <TriangleAlert className="h-3.5 w-3.5 text-alarm" strokeWidth={1.8} />
                        ) : item.direction === "send" ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-signal" strokeWidth={1.8} />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5 text-live" strokeWidth={1.8} />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[12.5px] text-bone">{item.file_name}</span>
                          {complete && (
                            <Check className="h-3 w-3 shrink-0 text-live" strokeWidth={2.4} />
                          )}
                        </div>
                        <div className="truncate tabular text-[10px] text-faint">
                          {item.direction === "send" ? "to" : "from"} {item.peer_name} ·{" "}
                          {formatBytes(item.file_size)}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="tabular text-[11px] text-bone">
                          {active ? formatSpeed(item.speed_mbps) : complete ? `${pct}%` : "—"}
                        </div>
                        <div
                          className={`label text-[9px] ${failed ? "text-alarm" : complete ? "text-live/80" : ""}`}
                        >
                          {STATUS_COPY[item.status]}
                        </div>
                      </div>

                      {complete && (
                        <button
                          onClick={() => beamApi.openInFolder(item.local_path)}
                          title="Reveal in folder"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-transparent text-faint opacity-0 transition-all group-hover:border-white/[0.08] group-hover:opacity-100 hover:text-bone"
                        >
                          <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </button>
                      )}
                    </div>

                    {active && (
                      <div className="mt-2.5 ml-10 h-[2px] overflow-hidden rounded-full bg-white/[0.06]">
                        <motion.div
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.3, ease: "easeOut" }}
                          className="h-full rounded-full bg-signal/80"
                        />
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </section>
  );
}
