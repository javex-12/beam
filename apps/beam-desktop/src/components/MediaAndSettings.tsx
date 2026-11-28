import { useState } from "react";
import { FolderPlus, MousePointerClick, Trash2 } from "lucide-react";
import type { IdentityInfo, SharedFolder } from "../types";

interface MediaPanelProps {
  identity: IdentityInfo | null;
  folders: SharedFolder[];
  onAddFolder: (name: string, path: string) => void;
  onRemoveFolder: (id: string) => void;
}

export function MediaPanel({
  identity,
  folders,
  onAddFolder,
  onRemoveFolder,
}: MediaPanelProps) {
  const [name, setName] = useState("");
  const [path, setPath] = useState("");

  const handleAdd = () => {
    if (!name.trim() || !path.trim()) return;
    onAddFolder(name.trim(), path.trim());
    setName("");
    setPath("");
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl surface-card p-5">
        <h2 className="text-[15px] font-semibold heading-tight text-[#F5F5F7]">
          Instant Media Streamer (HTTP 206 Range)
        </h2>
        <p className="text-[12px] text-[#8E8E93] mt-1">
          Paired devices stream 4K videos and music directly from these folders with zero phone storage used.
        </p>
        <div className="mt-3 text-[11px] font-mono-tabular text-[#00E599]">
          Stream Endpoint: http://0.0.0.0:{identity?.media_port ?? 49252}/api/media/list
        </div>
      </div>

      <div className="rounded-2xl surface-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Label (e.g. Movies)"
            className="sm:w-44 px-3 py-2 rounded-lg bg-[#0A0A0C] border border-white/[0.07] text-[12px] text-[#F5F5F7] placeholder:text-[#48484A] focus:outline-none focus:border-[#00E599]/60"
          />
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="C:\Users\...\Videos"
            className="flex-1 px-3 py-2 rounded-lg bg-[#0A0A0C] border border-white/[0.07] text-[12px] font-mono-tabular text-[#F5F5F7] placeholder:text-[#48484A] focus:outline-none focus:border-[#00E599]/60"
          />
          <button
            onClick={handleAdd}
            className="px-3.5 py-2 rounded-lg bg-[#00E599] text-[#0A0A0C] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            Share Folder
          </button>
        </div>

        <div className="space-y-2">
          {folders.map((folder) => (
            <div
              key={folder.id}
              className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0A0A0C] border border-white/[0.07]"
            >
              <div>
                <div className="text-[13px] font-medium text-[#F5F5F7]">{folder.name}</div>
                <div className="text-[11px] font-mono-tabular text-[#8E8E93]">{folder.path}</div>
              </div>
              <button
                onClick={() => onRemoveFolder(folder.id)}
                className="p-1.5 rounded-lg text-[#8E8E93] hover:text-red-400 hover:bg-white/[0.05] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface SettingsPanelProps {
  identity: IdentityInfo | null;
  contextMenuEnabled: boolean;
  onToggleContextMenu: (next: boolean) => void;
}

export function SettingsPanel({
  identity,
  contextMenuEnabled,
  onToggleContextMenu,
}: SettingsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl surface-card p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#0A0A0C] border border-white/[0.07] flex items-center justify-center">
            <MousePointerClick className="w-5 h-5 text-[#00E599]" />
          </div>
          <div>
            <div className="text-[14px] font-medium text-[#F5F5F7]">
              Windows Explorer Context Menu ("Send via BEAM")
            </div>
            <div className="text-[12px] text-[#8E8E93]">
              Registers under HKCU so no Administrator prompt is required.
            </div>
          </div>
        </div>
        <button
          onClick={() => onToggleContextMenu(!contextMenuEnabled)}
          className={`px-4 py-1.5 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
            contextMenuEnabled
              ? "bg-[#00E599] text-[#0A0A0C]"
              : "bg-[#0A0A0C] border border-white/[0.07] text-[#F5F5F7]"
          }`}
        >
          {contextMenuEnabled ? "Enabled" : "Enable"}
        </button>
      </div>

      <div className="rounded-2xl surface-card p-5 space-y-2">
        <div className="text-[12px] uppercase tracking-wider text-[#48484A]">
          Cryptographic Identity
        </div>
        <div className="text-[13px] font-medium text-[#F5F5F7]">
          {identity?.device_name}
        </div>
        <div className="text-[11px] font-mono-tabular text-[#8E8E93] break-all">
          Device ID: {identity?.device_id}
        </div>
        <div className="text-[11px] font-mono-tabular text-[#8E8E93] break-all">
          Ed25519 Public Key: {identity?.public_key_b64}
        </div>
      </div>
    </div>
  );
}
