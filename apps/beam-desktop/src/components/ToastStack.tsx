import { AnimatePresence, motion } from "framer-motion";

export interface Toast {
  id: string;
  title: string;
  body?: string;
  tone?: "live" | "signal" | "alarm";
}

const DOT: Record<NonNullable<Toast["tone"]>, string> = {
  live: "bg-lime",
  signal: "bg-beam",
  alarm: "bg-[#fb6a5f]",
};

export function ToastStack({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[104px] z-40 flex flex-col items-center gap-2 px-5">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-[18px] bg-[#1c1c1c] px-4 py-3 ring-1 ring-white/[0.08]"
          >
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[toast.tone ?? "signal"]}`} />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-bone">{toast.title}</div>
              {toast.body && (
                <div className="truncate text-[11.5px] text-ash">{toast.body}</div>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
