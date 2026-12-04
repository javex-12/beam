import { useState } from "react";
import { FolderOpen, FolderPlus, Trash2 } from "lucide-react";
import type { IdentityInfo, SharedFolder } from "../types";
import { CopyButton } from "./ui";

interface MediaScreenProps {
  identity: IdentityInfo | null;
  folders: SharedFolder[];
  /** Returns false when the folder could not be shared, so the form keeps its values. */
  onAddFolder: (name: string, path: string) => Promise<boolean> | boolean;
  onRemoveFolder: (id: string) => Promise<void> | void;
  onPickFolder: () => Promise<string | null>;
}

function baseName(path: string): string {
  const clean = path.replace(/[\\/]+$/, "");
  return clean.split(/[\\/]/).pop() || clean;
}

export function MediaScreen({
  identity,
  folders,
  onAddFolder,
  onRemoveFolder,
  onPickFolder,
}: MediaScreenProps) {
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [typedPath, setTypedPath] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const streamUrl = `http://0.0.0.0:${identity?.media_port ?? 49252}/api/media/list`;

  const choose = async () => {
    setBusy(true);
    setError(null);
    try {
      const picked = await onPickFolder();
      if (picked) {
        setPath(picked);
        setTypedPath(false);
        if (!name.trim()) setName(baseName(picked));
      } else {
        // No usable path from this platform's picker (Android SAF returns a content
        // tree the media server cannot read), so let the path be typed instead.
        setTypedPath(true);
      }
    } catch (err) {
      // A picker that throws used to leave the form silently unchanged.
      setTypedPath(true);
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const canShare = path.trim().length > 0;

  const share = async () => {
    if (!canShare || sharing) return;
    setSharing(true);
    setError(null);
    try {
      const shared = await onAddFolder(name.trim() || baseName(path), path.trim());
      if (!shared) {
        // Keep what was typed so the folder can be fixed and shared again.
        setError("That folder could not be shared.");
        return;
      }
      setName("");
      setPath("");
      setTypedPath(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="space-y-3">
      <h1 className="headline text-[42px] text-bone">Media</h1>
      <p className="-mt-1 text-[14px] leading-snug text-ash">
        Paired devices play videos and music straight from this computer. Nothing gets copied.
      </p>

      <div className="mt-1 rounded-[28px] bg-cream p-4">
        <div className="rounded-[22px] border border-dashed border-[#c8bca5] px-4 pb-4 pt-6">
          <div className="flex flex-col items-center text-center">
            <button
              type="button"
              onClick={choose}
              aria-label="Choose a folder"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-beam text-[#141414] transition-transform active:scale-95"
            >
              <FolderPlus className="h-6 w-6" strokeWidth={2.1} />
            </button>
            <div className="mt-3 text-[17px] font-extrabold tracking-[-0.02em] text-[#1b1b1b]">
              Choose a folder
            </div>
            <div className="mt-1 text-[13px] text-[#7c7466]">
              Browse and pick it. No typing paths.
            </div>
          </div>

          <div className="mt-5 text-[12px] font-bold text-[#7c7466]">Name</div>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Uses the folder name"
            className="mt-1.5 h-12 w-full rounded-[14px] bg-cream-2 px-4 text-[14px] text-[#1b1b1b] placeholder:text-[#a89e8e] focus:outline-none"
          />

          {typedPath && (
            <input
              value={path}
              onChange={(event) => setPath(event.target.value)}
              placeholder="Folder path, e.g. /storage/emulated/0/Movies"
              className="mt-2 h-12 w-full rounded-[14px] bg-cream-2 px-4 font-mono text-[12.5px] text-[#1b1b1b] placeholder:text-[#a89e8e] focus:outline-none"
            />
          )}

          <button
            type="button"
            onClick={share}
            disabled={!canShare}
            className={`mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-bold transition-colors ${
              canShare
                ? "bg-[#1b1b1b] text-cream"
                : "bg-[#c3b7a3] text-[#efe6d6]/85"
            }`}
          >
            <FolderPlus className="h-4 w-4" strokeWidth={2.1} />
            Share folder
          </button>
          {busy && (
            <div className="mt-2 text-center text-[11.5px] text-[#7c7466]">Opening picker…</div>
          )}
          {error && (
            <div className="mt-2 break-words text-center text-[11.5px] font-semibold leading-snug text-[#a33a2f]">
              {error}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-[22px] bg-card px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold text-faint">Stream address</div>
          <div className="truncate font-mono text-[11.5px] text-beam">{streamUrl}</div>
        </div>
        <CopyButton value={streamUrl} label="Copy stream address" />
      </div>

      {folders.length === 0 ? (
        <div className="flex items-center gap-3 rounded-[22px] bg-card px-4 py-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-lime/15">
            <FolderOpen className="h-5 w-5 text-lime" strokeWidth={1.9} />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-bone">No folders shared</div>
            <div className="mt-0.5 text-[12px] leading-snug text-ash">
              Add one above and it shows on every paired device.
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {folders.map((folder) => (
            <div key={folder.id} className="flex items-center gap-3 rounded-[22px] bg-card px-4 py-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-lime/15">
                <FolderOpen className="h-5 w-5 text-lime" strokeWidth={1.9} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-bold text-bone">{folder.name}</div>
                <div className="truncate font-mono text-[11px] text-faint">{folder.path}</div>
              </div>
              <button
                type="button"
                onClick={() => onRemoveFolder(folder.id)}
                aria-label={`Stop sharing ${folder.name}`}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-card-2 text-ash transition-colors active:text-[#fb6a5f]"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.9} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
