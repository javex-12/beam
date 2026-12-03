import { useState } from "react";
import { motion } from "framer-motion";
import { Check, Clipboard, Copy } from "lucide-react";
import type { ClipboardItem } from "../types";
import { beamApi } from "../lib/beamApi";

interface DockProps {
  latestClipboard: ClipboardItem | null;
  daemonEnabled: boolean;
  onToggleDaemon: (next: boolean) => void;
}

export function WorkspaceBar({ latestClipboard, daemonEnabled, onToggleDaemon }: DockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!latestClipboard) return;
    await beamApi.copyToClipboard(latestClipboard.text, latestClipboard.image_png_b64);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <footer className="dock flex h-[52px] shrink-0 items-center gap-3 px-4 sm:h-[58px] sm:gap-6 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.07] bg-white/[0.03]">
          <Clipboard className="h-3.5 w-3.5 text-signal" strokeWidth={1.7} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="hidden items-center gap-2 sm:flex">
            <span className="label">Universal clipboard</span>
            {latestClipboard && (
              <span className="tabular text-[9.5px] text-live">
                from {latestClipboard.sender_name}
              </span>
            )}
          </div>
          <div className="truncate tabular text-[11.5px] text-bone">
            {latestClipboard
              ? latestClipboard.kind === "image"
                ? "image buffer ready"
                : latestClipboard.text
              : "Copy something on another device, or beam this clipboard"}
          </div>
        </div>

        {latestClipboard && (
          <button onClick={handleCopy} className="btn h-8 shrink-0" aria-label="Copy clipboard">
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-live" strokeWidth={2.2} />
                <span className="hidden sm:inline">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span className="hidden sm:inline">Copy</span>
              </>
            )}
          </button>
        )}
      </div>

      <div className="hidden h-6 w-px shrink-0 bg-white/[0.08] sm:block" />

      <button
        onClick={() => onToggleDaemon(!daemonEnabled)}
        className="flex shrink-0 items-center gap-3"
        aria-pressed={daemonEnabled}
        aria-label={daemonEnabled ? "Pause the daemon" : "Resume the daemon"}
      >
        <div className="hidden text-right sm:block">
          <div className="label">Daemon</div>
          <div className="tabular text-[10px] text-ash">
            {daemonEnabled ? "listening" : "off"}
          </div>
        </div>
        <div
          className={`flex h-[18px] w-[32px] items-center rounded-full border px-0.5 transition-colors ${
            daemonEnabled ? "border-live/40 bg-live/20" : "border-white/10 bg-white/[0.04]"
          }`}
        >
          <motion.div
            animate={{ x: daemonEnabled ? 14 : 0 }}
            transition={{ type: "spring", stiffness: 520, damping: 32 }}
            className={`h-3 w-3 rounded-full ${
              daemonEnabled ? "bg-live shadow-[0_0_8px_rgba(127,224,172,0.6)]" : "bg-faint"
            }`}
          />
        </div>
      </button>
    </footer>
  );
}
