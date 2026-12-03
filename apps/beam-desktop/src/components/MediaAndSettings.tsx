import { useState } from "react";
import { FolderPlus, MousePointerClick, Trash2 } from "lucide-react";
import type { IdentityInfo, SharedFolder } from "../types";

interface MediaPanelProps {
  identity: IdentityInfo | null;
  folders: SharedFolder[];
  onAddFolder: (name: string, path: string) => void;
  onRemoveFolder: (id: string) => void;
}

const FIELD =
  "h-9 rounded-[9px] border border-white/[0.08] bg-white/[0.025] px-3 text-[12px] text-bone placeholder:text-faint focus:border-signal/60 focus:outline-none";

export function MediaPanel({ identity, folders, onAddFolder, onRemoveFolder }: MediaPanelProps) {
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
      <header className="panel-lit px-6 py-5">
        <span className="label">Media</span>
        <h2 className="display mt-2 text-[26px] leading-tight text-bone">
          Stream from disk, not from a cloud
        </h2>
        <p className="mt-2 max-w-[520px] text-[12.5px] leading-relaxed text-ash">
          Paired devices pull video and audio straight out of these folders with HTTP range
          requests, so nothing is copied and no storage is spent on the other end.
        </p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-[8px] border border-white/[0.07] bg-white/[0.02] px-3 py-1.5">
          <span className="label text-[9px]">endpoint</span>
          <span className="tabular text-[11px] text-signal">
            http://0.0.0.0:{identity?.media_port ?? 49252}/api/media/list
          </span>
        </div>
      </header>

      <section className="panel overflow-hidden">
        <div className="flex flex-col gap-2 border-b hairline px-5 py-4 sm:flex-row">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Label"
            className={`${FIELD} sm:w-40`}
          />
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="Folder path"
            className={`${FIELD} flex-1 tabular`}
          />
          <button onClick={handleAdd} className="btn btn-primary shrink-0">
            <FolderPlus className="h-4 w-4" strokeWidth={1.8} />
            Share folder
          </button>
        </div>

        {folders.length === 0 ? (
          <p className="px-5 py-8 text-center text-[12px] text-faint">
            No folders shared yet. Add one above and it appears on every paired device.
          </p>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {folders.map((folder) => (
              <li key={folder.id} className="group flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] text-bone">{folder.name}</div>
                  <div className="truncate tabular text-[10.5px] text-faint">{folder.path}</div>
                </div>
                <button
                  onClick={() => onRemoveFolder(folder.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-alarm"
                  title="Stop sharing"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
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
    <div className="space-y-5">
      <header>
        <span className="label">System</span>
        <h2 className="display mt-2 text-[26px] leading-tight text-bone">
          Local by design
        </h2>
        <p className="mt-2 max-w-[520px] text-[12.5px] leading-relaxed text-ash">
          No account, no relay, no telemetry. Two Ed25519 keys are the entire trust model.
        </p>
      </header>

      {/* Explorer integration is a Windows shell feature — there is nothing to toggle on a phone. */}
      <section className="panel hidden items-center justify-between gap-5 px-5 py-4 md:flex">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.07] bg-white/[0.02]">
            <MousePointerClick className="h-4 w-4 text-signal" strokeWidth={1.7} />
          </div>
          <div className="min-w-0">
            <div className="text-[12.5px] text-bone">Explorer “Send via BEAM”</div>
            <div className="text-[11px] text-faint">
              Registered under HKCU, so it never asks for administrator rights.
            </div>
          </div>
        </div>
        <button
          onClick={() => onToggleContextMenu(!contextMenuEnabled)}
          className={`btn shrink-0 ${contextMenuEnabled ? "btn-signal" : ""}`}
        >
          {contextMenuEnabled ? "Enabled" : "Enable"}
        </button>
      </section>

      <section className="panel px-5 py-4">
        <div className="label">Cryptographic identity</div>
        <div className="mt-2 text-[13px] text-bone">{identity?.device_name ?? "—"}</div>
        <dl className="mt-3 space-y-2 border-t hairline pt-3">
          <div>
            <dt className="label text-[9px]">device id</dt>
            <dd className="break-all tabular text-[11px] text-ash">{identity?.device_id ?? "—"}</dd>
          </div>
          <div>
            <dt className="label text-[9px]">public key · ed25519</dt>
            <dd className="break-all tabular text-[11px] text-ash">
              {identity?.public_key_b64 ?? "—"}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
