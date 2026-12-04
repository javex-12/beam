import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";

interface RenameSheetProps {
  open: boolean;
  currentName: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void> | void;
}

export function RenameSheet({ open, currentName, onClose, onSave }: RenameSheetProps) {
  const [name, setName] = useState(currentName);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setName(currentName);
  }, [open, currentName]);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onSave(trimmed);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-[3px] sm:items-center sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-[440px] rounded-t-[28px] bg-[#141414] p-5 pb-[max(env(safe-area-inset-bottom),20px)] ring-1 ring-white/[0.07] sm:rounded-[28px] sm:pb-5"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[22px] font-extrabold tracking-[-0.04em] text-bone">
                Rename this device
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card-2 text-ash"
              >
                <X className="h-4 w-4" strokeWidth={2.2} />
              </button>
            </div>
            <p className="mt-1 text-[12.5px] leading-snug text-ash">
              Paired devices see this name. The engine announces it on its next start.
            </p>

            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") save();
              }}
              maxLength={40}
              className="mt-4 h-12 w-full rounded-[14px] bg-card-2 px-4 text-[15px] font-semibold text-bone focus:outline-none"
            />

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-12 flex-1 rounded-full bg-card-2 text-[13.5px] font-bold text-bone"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving || !name.trim()}
                className="h-12 flex-1 rounded-full bg-beam text-[13.5px] font-bold text-[#141414] disabled:opacity-40"
              >
                {saving ? "Saving" : "Save"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
