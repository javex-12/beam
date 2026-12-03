import { AnimatePresence, motion } from "framer-motion";

export interface Toast {
  id: string;
  title: string;
  body?: string;
  tone?: "live" | "signal" | "alarm";
}

const TONE: Record<NonNullable<Toast["tone"]>, string> = {
  live: "bg-live",
  signal: "bg-signal",
  alarm: "bg-alarm",
};

export function ToastStack({ toasts }: { toasts: Toast[] }) {
  return (
    // On phones the stack clears the clipboard dock and the tab bar instead of covering them.
    <div className="pointer-events-none fixed inset-x-4 bottom-[120px] z-40 flex flex-col gap-2 sm:inset-x-auto sm:right-6 sm:bottom-[74px] sm:w-[286px]">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="panel pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)]"
          >
            <span
              className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${TONE[toast.tone ?? "signal"]}`}
            />
            <div className="min-w-0">
              <div className="truncate text-[12px] text-bone">{toast.title}</div>
              {toast.body && (
                <div className="truncate tabular text-[10.5px] text-faint">{toast.body}</div>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
