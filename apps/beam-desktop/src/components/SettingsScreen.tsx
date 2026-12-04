import { Check, SlidersHorizontal } from "lucide-react";
import type { IdentityInfo } from "../types";
import { CopyButton, Switch } from "./ui";

interface SettingsScreenProps {
  identity: IdentityInfo | null;
  clipboardSync: boolean;
  onToggleClipboard: (next: boolean) => void;
  autoAccept: boolean;
  onToggleAutoAccept: (next: boolean) => void;
  downloadsDir: string;
  onChangeDownloads: () => void;
  onRename: () => void;
  onShowQr: () => void;
}

const BADGES = ["No account", "No cloud", "No tracking"];

export function SettingsScreen({
  identity,
  clipboardSync,
  onToggleClipboard,
  autoAccept,
  onToggleAutoAccept,
  downloadsDir,
  onChangeDownloads,
  onRename,
  onShowQr,
}: SettingsScreenProps) {
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-[26px] bg-beam p-5">
        <div className="pointer-events-none absolute -right-14 -top-16 h-48 w-48 rounded-full bg-black/[0.08]" />
        <div className="pointer-events-none absolute -right-1 -top-4 h-24 w-24 rounded-full bg-black/[0.06]" />

        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#141414]/60">
              This device
            </div>
            <div className="mt-1.5 max-w-[210px] truncate text-[31px] font-extrabold leading-none tracking-[-0.045em] text-[#141414]">
              {identity?.device_name ?? "BEAM"}
            </div>
          </div>
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px] bg-[#141414]/[0.13]">
            <SlidersHorizontal className="h-6 w-6 text-[#141414]" strokeWidth={2} />
          </div>
        </div>

        <div className="relative mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRename}
            className="h-10 rounded-full bg-[#141414] px-5 text-[13.5px] font-bold text-cream"
          >
            Rename
          </button>
          <button
            type="button"
            onClick={onShowQr}
            className="h-10 rounded-full bg-[#f4eee2] px-5 text-[13.5px] font-bold text-[#141414]"
          >
            Show pairing QR
          </button>
        </div>
      </div>

      <div className="rounded-[26px] bg-lime p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[21px] font-extrabold leading-tight tracking-[-0.03em] text-[#141414]">
              Clipboard sync
            </div>
            <div className="mt-1 max-w-[190px] text-[13.5px] leading-snug text-[#141414]/65">
              Copy on one device, paste on another.
            </div>
          </div>
          <Switch
            checked={clipboardSync}
            onChange={onToggleClipboard}
            tone="lime"
            label="Clipboard sync"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-[24px] bg-card px-5 py-4">
        <div className="min-w-0">
          <div className="text-[15.5px] font-bold text-bone">Auto-accept files</div>
          <div className="mt-0.5 text-[12.5px] text-ash">From paired devices only</div>
        </div>
        <Switch
          checked={autoAccept}
          onChange={onToggleAutoAccept}
          label="Auto-accept files"
        />
      </div>

      <div className="flex items-center justify-between gap-3 rounded-[24px] bg-card px-5 py-4">
        <div className="min-w-0">
          <div className="text-[15.5px] font-bold text-bone">Save received files to</div>
          <div className="mt-0.5 truncate font-mono text-[11.5px] text-ash">
            {downloadsDir || "Downloads"}
          </div>
        </div>
        <button
          type="button"
          onClick={onChangeDownloads}
          className="h-10 shrink-0 rounded-full bg-card-2 px-4 text-[12.5px] font-semibold text-bone"
        >
          Change
        </button>
      </div>

      <div className="rounded-[24px] bg-card px-5 py-5">
        <div className="text-[19px] font-extrabold tracking-[-0.03em] text-bone">Identity</div>
        <div className="mt-1 text-[12.5px] text-ash">
          Share these only with devices you trust.
        </div>

        <div className="mt-4 text-[11px] font-bold text-faint">Device ID</div>
        <div className="mt-1.5 flex items-center gap-3">
          <div className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-bone">
            {identity?.device_id ?? "—"}
          </div>
          <CopyButton value={identity?.device_id ?? ""} label="Copy device ID" />
        </div>

        <div className="mt-5 text-[11px] font-bold text-faint">Public key</div>
        <div className="mt-1.5 flex items-center gap-3">
          <div className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-bone">
            {identity?.public_key_b64 ?? "—"}
          </div>
          <CopyButton value={identity?.public_key_b64 ?? ""} label="Copy public key" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pb-1">
        {BADGES.map((badge) => (
          <span
            key={badge}
            className="flex items-center gap-1.5 rounded-full bg-card px-3.5 py-2 text-[12.5px] font-semibold text-bone"
          >
            <Check className="h-3.5 w-3.5 text-lime" strokeWidth={3} />
            {badge}
          </span>
        ))}
      </div>
    </div>
  );
}
