import { useState } from "react";
import { Check, Clipboard, Copy } from "lucide-react";
import type { ClipboardItem } from "../types";
import { beamApi } from "../lib/beamApi";

interface WorkspaceBarProps {
  latestClipboard: ClipboardItem | null;
  daemonEnabled: boolean;
  onToggleDaemon: (next: boolean) => void;
}

export function WorkspaceBar({
  latestClipboard,
  daemonEnabled,
  onToggleDaemon,
}: WorkspaceBarProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!latestClipboard) return;
    await beamApi.copyToClipboard(latestClipboard.text, latestClipboard.image_png_b64);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <footer className="h-16 shrink-0 px-5 rounded-2xl spotify-dock flex items-center justify-between gap-6">
      {/* Spotify-style Now-Synced Clipboard Deck */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <div className="w-9 h-9 rounded-xl bg-[#09090C] border border-white/[0.09] flex items-center justify-center shrink-0">
          <Clipboard className="w-4 h-4 text-[#00E599]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.1em] text-[#52525A]">
            <span>Universal Clipboard</span>
            {latestClipboard && (
              <span className="font-mono-tabular text-[#00E599] normal-case tracking-normal">
                • from {latestClipboard.sender_name}
              </span>
            )}
          </div>
          <div className="text-[12.5px] text-[#F5F5F7] truncate font-mono-tabular">
            {latestClipboard
              ? latestClipboard.kind === "image"
                ? "[PNG Image Ready in Buffer]"
                : latestClipboard.text
              : "Copy on your phone or press Ctrl+V here to sync"}
          </div>
        </div>

        {latestClipboard && (
          <button
            onClick={handleCopy}
            className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#00E599] text-[#040406] text-[11.5px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Tactile Daemon Switch */}
      <button
        onClick={() => onToggleDaemon(!daemonEnabled)}
        className="flex items-center gap-2.5 shrink-0 cursor-pointer group"
      >
        <span className="text-[11px] font-mono-tabular text-[#8E8E93] group-hover:text-[#F5F5F7] transition-colors">
          {daemonEnabled ? "DAEMON ON" : "DAEMON OFF"}
        </span>
        <div
          className={`w-10 h-5 rounded-full p-0.5 transition-colors border ${
            daemonEnabled
              ? "bg-[#00E599]/20 border-[#00E599]/50"
              : "bg-[#09090C] border-white/[0.1]"
          }`}
        >
          <div
            className={`w-3.5 h-3.5 rounded-full transition-transform ${
              daemonEnabled
                ? "translate-x-5 bg-[#00E599] shadow-[0_0_8px_#00E599]"
                : "translate-x-0 bg-[#52525A]"
            }`}
          />
        </div>
      </button>
    </footer>
  );
}
