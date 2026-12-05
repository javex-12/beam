import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { TransferScreen } from "./components/TransferScreen";
import { MediaScreen } from "./components/MediaScreen";
import { SettingsScreen } from "./components/SettingsScreen";
import { BottomNav } from "./components/BottomNav";
import { PairingSheet } from "./components/PairingSheet";
import { RenameSheet } from "./components/RenameSheet";
import { StatusPill } from "./components/ui";
import { ToastStack, type Toast } from "./components/ToastStack";
import { beamApi } from "./lib/beamApi";
import { formatBytes } from "./lib/format";
import { useCoalescedCallback } from "./lib/hooks";
import type {
  ClipboardItem,
  IdentityInfo,
  LinkStatus,
  NavSection,
  PeerView,
  SharedFolder,
  TransferRecord,
} from "./types";

const CLIPBOARD_SYNC_KEY = "beam.clipboardSync";

export function App() {
  const [identity, setIdentity] = useState<IdentityInfo | null>(null);
  const [peers, setPeers] = useState<PeerView[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [sharedFolders, setSharedFolders] = useState<SharedFolder[]>([]);
  const [activeNav, setActiveNav] = useState<NavSection>("runway");
  const [pairingOpen, setPairingOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);

  const [clipboardSync, setClipboardSync] = useState(
    () => typeof window === "undefined" || window.localStorage.getItem(CLIPBOARD_SYNC_KEY) !== "off"
  );
  const [autoAccept, setAutoAccept] = useState(true);
  const [downloadsDir, setDownloadsDir] = useState("");

  const dragDepth = useRef(0);

  const pushToast = useCallback((toast: Omit<Toast, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((prev) => [...prev.slice(-2), { id, ...toast }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const refreshPeers = useCallback(async () => {
    const list = await beamApi.listPeers();
    setPeers(list);
    setSelectedPeerId((prev) =>
      prev && list.some((peer) => peer.device_id === prev)
        ? prev
        : (list[0]?.device_id ?? null)
    );
  }, []);

  /** Everything the shell needs once; also the retry target when the engine is unreachable. */
  const loadInitialState = useCallback(async () => {
    const [id, list, transferList, folders, transferSettings] = await Promise.all([
      beamApi.getLocalIdentity(),
      beamApi.listPeers(),
      beamApi.listTransfers(),
      beamApi.getSharedFolders(),
      beamApi.getTransferSettings(),
    ]);
    setIdentity(id);
    setPeers(list);
    setTransfers(transferList);
    setSharedFolders(folders);
    setAutoAccept(transferSettings.auto_accept);
    setDownloadsDir(transferSettings.downloads_dir);
    setSelectedPeerId((prev) => prev ?? list[0]?.device_id ?? null);
    setBootError(null);
  }, []);

  useEffect(() => {
    let alive = true;
    void beamApi.ensureNotificationPermission();
    (async () => {
      try {
        await loadInitialState();
      } catch (error) {
        // A failed invoke would otherwise leave a blank "no devices" screen forever.
        if (alive) setBootError(String(error));
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadInitialState]);

  /** Link events are authoritative and arrive per transition — no polling, no flicker. */
  const applyLink = useCallback((status: LinkStatus) => {
    setPeers((prev) =>
      prev.map((peer) =>
        peer.device_id === status.device_id
          ? {
              ...peer,
              link: status,
              connected: status.phase === "online",
              latency_ms: status.latency_ms,
              path_kind: status.path_kind,
            }
          : peer
      )
    );
  }, []);

  const onTransfer = useCallback(
    (record: TransferRecord) => {
      setTransfers((prev) => {
        const index = prev.findIndex((item) => item.id === record.id);
        if (index === -1) return [record, ...prev].slice(0, 40);
        const next = [...prev];
        next[index] = record;
        return next;
      });
      if (record.status === "completed" && record.direction === "receive") {
        pushToast({
          title: `Received ${record.file_name}`,
          body: `${formatBytes(record.file_size)} from ${record.peer_name}`,
          tone: "live",
        });
      }
      if (record.status === "failed") {
        pushToast({
          title:
            record.direction === "send"
              ? `${record.file_name} did not arrive`
              : `${record.file_name} did not finish`,
          body:
            record.error ??
            (record.direction === "send"
              ? "The other device declined or dropped"
              : "The sender went away"),
          tone: "alarm",
        });
      }
    },
    [pushToast]
  );

  const onClipboard = useCallback(
    (item: ClipboardItem) => {
      pushToast({
        title: clipboardSync ? "Clipboard applied" : "Clipboard received",
        body: `from ${item.sender_name}`,
        tone: "live",
      });
      // Clipboard sync on: the text lands in this device's clipboard, ready to paste.
      if (clipboardSync) {
        void beamApi
          .copyToClipboard(item.text, item.image_png_b64)
          .catch(() => undefined);
      }
    },
    [clipboardSync, pushToast]
  );

  const onPeerEvent = useCoalescedCallback(refreshPeers, 80);

  useEffect(() => {
    let alive = true;
    const unsubs: Array<() => void> = [];

    (async () => {
      const a = await beamApi.onEvent<LinkStatus>("beam://link-status", applyLink);
      const b = await beamApi.onEvent("beam://peer-event", onPeerEvent);
      const c = await beamApi.onEvent<TransferRecord>("beam://transfer-updated", onTransfer);
      const d = await beamApi.onEvent<ClipboardItem>(
        "beam://clipboard-received",
        onClipboard
      );
      if (!alive) {
        [a, b, c, d].forEach((fn) => fn());
        return;
      }
      unsubs.push(a, b, c, d);
    })();

    return () => {
      alive = false;
      unsubs.forEach((fn) => fn());
    };
  }, [applyLink, onPeerEvent, onTransfer, onClipboard]);

  const selectedPeer = useMemo(
    () => peers.find((peer) => peer.device_id === selectedPeerId) ?? null,
    [peers, selectedPeerId]
  );

  const anyOnline = useMemo(
    () => peers.some((peer) => peer.link.phase === "online"),
    [peers]
  );

  const handleSendFiles = useCallback(async () => {
    if (!selectedPeerId) {
      pushToast({ title: "Pair a device first", tone: "signal" });
      setPairingOpen(true);
      return;
    }
    if (selectedPeer && selectedPeer.link.phase !== "online") {
      pushToast({
        title: `${selectedPeer.device_name} is not connected`,
        body: "BEAM keeps redialling it in the background. Try again in a moment.",
        tone: "alarm",
      });
      return;
    }
    try {
      const paths = await beamApi.pickFiles();
      if (paths.length > 0) await beamApi.sendFiles(selectedPeerId, paths);
          } catch (error) {
        pushToast({ title: "Could not send those files", body: String(error), tone: "alarm" });
      }
  }, [selectedPeer, selectedPeerId, pushToast]);

  const handleDropFiles = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      if (!selectedPeerId) {
        pushToast({ title: "Pair a device first", tone: "signal" });
        return;
      }
      if (selectedPeer && selectedPeer.link.phase !== "online") {
        pushToast({
          title: `${selectedPeer.device_name} is not connected`,
          body: "The drop was held back instead of failing silently.",
          tone: "alarm",
        });
        return;
      }
      try {
        await beamApi.sendFiles(selectedPeerId, paths);
      } catch (error) {
        pushToast({ title: "Send failed", body: String(error), tone: "alarm" });
      }
    },
    [selectedPeer, selectedPeerId, pushToast]
  );

  /** Redial on demand, so a device stuck in backoff is never a dead end. */
  const handleReconnect = useCallback(
    async (peerId: string) => {
      try {
        await beamApi.reconnectPeer(peerId);
        pushToast({ title: "Dialling again", body: "Redialling this device now", tone: "signal" });
      } catch (error) {
        pushToast({ title: "Could not reconnect", body: String(error), tone: "alarm" });
      }
    },
    [pushToast]
  );

  /** Re-send a file that failed, from the path the engine still holds. */
  const handleRetryTransfer = useCallback(
    async (record: TransferRecord) => {
      if (!record.local_path) {
        pushToast({ title: "Nothing to retry", body: "The original file is gone", tone: "alarm" });
        return;
      }
      try {
        await beamApi.sendFiles(record.peer_id, [record.local_path]);
        pushToast({ title: `Sending ${record.file_name} again`, tone: "signal" });
      } catch (error) {
        pushToast({ title: "Retry failed", body: String(error), tone: "alarm" });
      }
    },
    [pushToast]
  );

  const handleClipboard = useCallback(async () => {
    if (!selectedPeerId) {
      pushToast({ title: "Pair a device first", tone: "signal" });
      setPairingOpen(true);
      return;
    }
    try {
      const text = await beamApi.sendCurrentClipboard(selectedPeerId);
      pushToast({ title: "Clipboard beamed", body: text.slice(0, 80), tone: "signal" });
    } catch (error) {
      pushToast({ title: "Clipboard is empty", body: String(error), tone: "alarm" });
    }
  }, [selectedPeerId, pushToast]);

  const handleToggleClipboard = useCallback(
    (next: boolean) => {
      setClipboardSync(next);
      try {
        window.localStorage.setItem(CLIPBOARD_SYNC_KEY, next ? "on" : "off");
      } catch {
        // A webview without storage still keeps the setting for this session.
      }
      pushToast({
        title: next ? "Clipboard sync on" : "Clipboard sync off",
        body: next ? "Received text is copied to this device" : "Received text stays in BEAM",
        tone: next ? "live" : "signal",
      });
    },
    [pushToast]
  );

  const handleToggleAutoAccept = useCallback(
    async (next: boolean) => {
      try {
        const saved = await beamApi.setAutoAccept(next);
        setAutoAccept(saved);
        pushToast({
          title: saved ? "Auto-accept on" : "Auto-accept off",
          body: saved ? "Paired devices can send" : "Incoming files are declined",
          tone: saved ? "live" : "signal",
        });
      } catch (error) {
        pushToast({ title: "Could not save that", body: String(error), tone: "alarm" });
      }
    },
    [pushToast]
  );

  const handlePickFolder = useCallback(async () => {
    try {
      return await beamApi.pickFolder();
    } catch {
      return null;
    }
  }, []);

  const handleChangeDownloads = useCallback(async () => {
    const picked = await handlePickFolder();
    if (!picked) {
      pushToast({
        title: "No folder path from this picker",
        body: "Android's picker hands back a location BEAM cannot write to",
        tone: "alarm",
      });
      return;
    }
    try {
      const dir = await beamApi.setDownloadsDir(picked);
      setDownloadsDir(dir);
      pushToast({ title: "Received files now land in", body: dir, tone: "live" });
    } catch (error) {
      pushToast({ title: "Could not change the folder", body: String(error), tone: "alarm" });
    }
  }, [handlePickFolder, pushToast]);

  const handleRename = useCallback(
    async (name: string) => {
      try {
        const saved = await beamApi.renameDevice(name);
        setIdentity((prev) => (prev ? { ...prev, device_name: saved } : prev));
        pushToast({
          title: `Renamed to ${saved}`,
          body: "Paired devices pick it up on the next launch",
          tone: "live",
        });
      } catch (error) {
        pushToast({ title: "Could not rename", body: String(error), tone: "alarm" });
      }
    },
    [pushToast]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v" && !typing) {
        event.preventDefault();
        handleClipboard();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && ["1", "2", "3"].includes(event.key)) {
        event.preventDefault();
        setActiveNav((["runway", "media", "settings"] as NavSection[])[Number(event.key) - 1]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClipboard]);

  return (
    <div
      className="relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-ink"
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => {
        dragDepth.current -= 1;
        if (dragDepth.current <= 0) {
          dragDepth.current = 0;
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const paths = Array.from(event.dataTransfer.files)
          .map((file) => (file as File & { path?: string }).path || file.name)
          .filter(Boolean);
        handleDropFiles(paths);
      }}
    >
      <div className="relative mx-auto flex min-h-0 w-full max-w-[560px] flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-5">
          <span className="text-[22px] font-extrabold tracking-[-0.05em] text-bone">Beam</span>
          <StatusPill
            online={anyOnline}
            label={anyOnline ? "Connected" : "Not connected"}
          />
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-5 pb-[132px]">
          {bootError && (
            <div className="mb-3 rounded-[22px] bg-card px-5 py-4 ring-1 ring-[#fb6a5f]/30">
              <div className="text-[13.5px] font-bold text-bone">
                The BEAM engine did not answer
              </div>
              <div className="mt-1 break-words text-[11.5px] leading-snug text-ash">
                {bootError}
              </div>
              <button
                type="button"
                onClick={() => {
                  setBootError(null);
                  void loadInitialState().catch((error) => setBootError(String(error)));
                }}
                className="mt-3 h-9 rounded-full bg-beam px-4 text-[12.5px] font-bold text-[#141414]"
              >
                Try again
              </button>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 0.8, 0.24, 1] }}
            >
              {activeNav === "runway" && (
                <TransferScreen
                  identity={identity}
                  peers={peers}
                  selectedPeer={selectedPeer}
                  transfers={transfers}
                  onSelectPeer={setSelectedPeerId}
                  onSendFiles={handleSendFiles}
                  onClipboard={handleClipboard}
                  onOpenFolders={() => setActiveNav("media")}
                  onOpenPairing={() => setPairingOpen(true)}
                  onReconnect={handleReconnect}
                  onRetryTransfer={handleRetryTransfer}
                />
              )}

              {activeNav === "media" && (
                <MediaScreen
                  identity={identity}
                  folders={sharedFolders}
                  onPickFolder={handlePickFolder}
                  onAddFolder={async (name, path) => {
                    try {
                      setSharedFolders(await beamApi.addSharedFolder(name, path));
                      return true;
                    } catch (error) {
                      pushToast({
                        title: "Could not share that folder",
                        body: String(error),
                        tone: "alarm",
                      });
                      return false;
                    }
                  }}
                  onRemoveFolder={async (id) => {
                    try {
                      setSharedFolders(await beamApi.removeSharedFolder(id));
                    } catch (error) {
                      pushToast({
                        title: "Could not stop sharing",
                        body: String(error),
                        tone: "alarm",
                      });
                    }
                  }}
                />
              )}

              {activeNav === "settings" && (
                <SettingsScreen
                  identity={identity}
                  clipboardSync={clipboardSync}
                  onToggleClipboard={handleToggleClipboard}
                  autoAccept={autoAccept}
                  onToggleAutoAccept={handleToggleAutoAccept}
                  downloadsDir={downloadsDir}
                  onChangeDownloads={handleChangeDownloads}
                  onRename={() => setRenaming(true)}
                  onShowQr={() => setPairingOpen(true)}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Inside the column so toasts never drift off a wide window. */}
        <ToastStack toasts={toasts} />
      </div>

      <BottomNav activeNav={activeNav} onSelectNav={setActiveNav} />

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-[2px]"
          >
            <div className="rounded-[26px] border border-dashed border-beam/60 px-8 py-7 text-center">
              <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-beam">
                Drop to send
              </div>
              <div className="mt-2 text-[20px] font-extrabold tracking-[-0.03em] text-bone">
                {selectedPeer ? `Beam to ${selectedPeer.device_name}` : "Pair a device first"}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <PairingSheet
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        onPaired={refreshPeers}
      />

      <RenameSheet
        open={renaming}
        currentName={identity?.device_name ?? ""}
        onClose={() => setRenaming(false)}
        onSave={handleRename}
      />
    </div>
  );
}

export default App;
