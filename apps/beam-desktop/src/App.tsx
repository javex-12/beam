import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SidebarRail } from "./components/SidebarRail";
import { TopBar } from "./components/TopBar";
import { BeamStage } from "./components/BeamStage";
import { TransferQueue } from "./components/TransferFeed";
import { WorkspaceBar } from "./components/WorkspaceBar";
import { PairingModal } from "./components/PairingModal";
import { MediaPanel, SettingsPanel } from "./components/MediaAndSettings";
import { MobileDeviceStrip, MobileTabBar } from "./components/MobileChrome";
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

export function App() {
  const [identity, setIdentity] = useState<IdentityInfo | null>(null);
  const [peers, setPeers] = useState<PeerView[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [sharedFolders, setSharedFolders] = useState<SharedFolder[]>([]);
  const [latestClipboard, setLatestClipboard] = useState<ClipboardItem | null>(null);
  const [daemonEnabled, setDaemonEnabled] = useState(true);
  const [contextMenuEnabled, setContextMenuEnabled] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>("runway");
  const [pairingOpen, setPairingOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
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

  useEffect(() => {
    let alive = true;
    (async () => {
      const [id, list, transferList, folders, daemon, ctxMenu] = await Promise.all([
        beamApi.getLocalIdentity(),
        beamApi.listPeers(),
        beamApi.listTransfers(),
        beamApi.getSharedFolders(),
        beamApi.getDaemonEnabled(),
        beamApi.isContextMenuEnabled(),
      ]);
      if (!alive) return;
      setIdentity(id);
      setPeers(list);
      setTransfers(transferList);
      setSharedFolders(folders);
      setDaemonEnabled(daemon);
      setContextMenuEnabled(ctxMenu);
      setSelectedPeerId((prev) => prev ?? list[0]?.device_id ?? null);
    })();
    return () => {
      alive = false;
    };
  }, []);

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
    },
    [pushToast]
  );

  const onClipboard = useCallback(
    (item: ClipboardItem) => {
      setLatestClipboard(item);
      pushToast({
        title: "Clipboard received",
        body: `from ${item.sender_name}`,
        tone: "live",
      });
    },
    [pushToast]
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

  const handleReconnect = useCallback(async () => {
    if (!selectedPeerId) return;
    setPeers((prev) =>
      prev.map((peer) =>
        peer.device_id === selectedPeerId
          ? {
              ...peer,
              link: { ...peer.link, phase: "dialing", retry_in_ms: null, last_error: null },
            }
          : peer
      )
    );
    try {
      await beamApi.reconnectPeer(selectedPeerId);
    } catch (error) {
      pushToast({ title: "Could not reach device", body: String(error), tone: "alarm" });
    } finally {
      refreshPeers();
    }
  }, [selectedPeerId, pushToast, refreshPeers]);

  const handlePasteClipboard = useCallback(async () => {
    if (!selectedPeerId) {
      pushToast({ title: "Pair a device first", tone: "signal" });
      return;
    }
    try {
      const text = await beamApi.sendCurrentClipboard(selectedPeerId);
      pushToast({ title: "Clipboard sent", body: text.slice(0, 80), tone: "signal" });
    } catch (error) {
      pushToast({ title: "Clipboard is empty", body: String(error), tone: "alarm" });
    }
  }, [selectedPeerId, pushToast]);

  const handleDropFiles = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      if (!selectedPeerId) {
        pushToast({ title: "Pair a device first", tone: "signal" });
        return;
      }
      try {
        await beamApi.sendFiles(selectedPeerId, paths);
      } catch (error) {
        pushToast({ title: "Send failed", body: String(error), tone: "alarm" });
      }
    },
    [selectedPeerId, pushToast]
  );

  const handlePickFiles = useCallback(async () => {
    if (!selectedPeerId) {
      pushToast({ title: "Pair a device first", tone: "signal" });
      return;
    }
    try {
      const paths = await beamApi.pickFiles();
      if (paths.length > 0) await beamApi.sendFiles(selectedPeerId, paths);
    } catch (error) {
      pushToast({ title: "Could not open the picker", body: String(error), tone: "alarm" });
    }
  }, [selectedPeerId, pushToast]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v" && !typing) {
        event.preventDefault();
        handlePasteClipboard();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && ["1", "2", "3"].includes(event.key)) {
        event.preventDefault();
        setActiveNav((["runway", "media", "settings"] as NavSection[])[Number(event.key) - 1]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePasteClipboard]);

  return (
    <div
      className="app-field flex h-[100dvh] w-screen flex-col overflow-hidden md:grid md:grid-cols-[248px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)_auto]"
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
      <div className="hidden min-h-0 md:block md:row-span-2">
        <SidebarRail
          identity={identity}
          peers={peers}
          selectedPeerId={selectedPeerId}
          onSelectPeer={setSelectedPeerId}
          activeNav={activeNav}
          onSelectNav={setActiveNav}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <TopBar
          selectedPeer={selectedPeer}
          onOpenPairing={() => setPairingOpen(true)}
          onReconnect={handleReconnect}
        />

        <MobileDeviceStrip
          peers={peers}
          selectedPeerId={selectedPeerId}
          onSelectPeer={setSelectedPeerId}
          onOpenPairing={() => setPairingOpen(true)}
        />

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="mx-auto w-full max-w-[980px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeNav}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 0.8, 0.24, 1] }}
              >
                {activeNav === "runway" && (
                  <div className="space-y-5">
                    <BeamStage
                      identity={identity}
                      selectedPeer={selectedPeer}
                      transfers={transfers}
                      onDropFiles={handleDropFiles}
                      onPickFiles={handlePickFiles}
                      onPasteClipboard={handlePasteClipboard}
                      onOpenPairing={() => setPairingOpen(true)}
                    />
                    <TransferQueue transfers={transfers} />
                  </div>
                )}

                {activeNav === "media" && (
                  <div className="mx-auto max-w-[720px]">
                    <MediaPanel
                      identity={identity}
                      folders={sharedFolders}
                      onAddFolder={async (name, path) => {
                        const updated = await beamApi.addSharedFolder(name, path);
                        setSharedFolders(updated);
                      }}
                      onRemoveFolder={async (id) => {
                        const updated = await beamApi.removeSharedFolder(id);
                        setSharedFolders(updated);
                      }}
                    />
                  </div>
                )}

                {activeNav === "settings" && (
                  <div className="mx-auto max-w-[720px]">
                    <SettingsPanel
                      identity={identity}
                      contextMenuEnabled={contextMenuEnabled}
                      onToggleContextMenu={async (next) => {
                        const result = await beamApi.setContextMenuEnabled(next);
                        setContextMenuEnabled(result);
                      }}
                    />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <WorkspaceBar
        latestClipboard={latestClipboard}
        daemonEnabled={daemonEnabled}
        onToggleDaemon={async (next) => {
          const result = await beamApi.setDaemonEnabled(next);
          setDaemonEnabled(result);
          pushToast({
            title: result ? "Daemon listening" : "Daemon paused",
            body: result ? "background reconnection resumed" : "no background reconnection",
            tone: result ? "live" : "signal",
          });
        }}
      />

      <MobileTabBar activeNav={activeNav} onSelectNav={setActiveNav} />

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-ink/72 backdrop-blur-[2px]"
          >
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 360, damping: 30 }}
              className="rounded-[16px] border border-dashed border-signal/45 bg-ink/85 px-10 py-8 text-center"
            >
              <span className="label">Release</span>
              <div className="display mt-2 text-[26px] leading-tight text-bone">
                {selectedPeer ? `Beam to ${selectedPeer.device_name}` : "Pair a device first"}
              </div>
              <div className="mt-2 tabular text-[10px] text-signal">
                4 mb chunks · sha-256 verified · resumable
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <PairingModal
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        onPaired={refreshPeers}
      />

      <ToastStack toasts={toasts} />
    </div>
  );
}

export default App;
