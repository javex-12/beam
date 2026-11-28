import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SidebarRail } from "./components/SidebarRail";
import { TopRadarHeader } from "./components/TopRadarHeader";
import { DropRunway } from "./components/DropRunway";
import { TransferFeed } from "./components/TransferFeed";
import { WorkspaceBar } from "./components/WorkspaceBar";
import { PairingModal } from "./components/PairingModal";
import { MediaPanel, SettingsPanel } from "./components/MediaAndSettings";
import { beamApi } from "./lib/beamApi";
import type {
  ClipboardItem,
  IdentityInfo,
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
  const [windowDragging, setWindowDragging] = useState(false);

  const refreshState = useCallback(async () => {
    const [id, peerList, transferList, folders, daemon, ctxMenu] = await Promise.all([
      beamApi.getLocalIdentity(),
      beamApi.listPeers(),
      beamApi.listTransfers(),
      beamApi.getSharedFolders(),
      beamApi.getDaemonEnabled(),
      beamApi.isContextMenuEnabled(),
    ]);
    setIdentity(id);
    setPeers(peerList);
    setTransfers(transferList);
    setSharedFolders(folders);
    setDaemonEnabled(daemon);
    setContextMenuEnabled(ctxMenu);
    setSelectedPeerId((prev) => prev ?? peerList[0]?.device_id ?? null);
  }, []);

  useEffect(() => {
    refreshState();

    const unsubs: Array<() => void> = [];
    beamApi.onEvent("beam://peer-event", () => {
      beamApi.listPeers().then((list) => {
        setPeers(list);
        setSelectedPeerId((prev) => prev ?? list[0]?.device_id ?? null);
      });
    }).then((u) => unsubs.push(u));

    beamApi.onEvent<TransferRecord>("beam://transfer-updated", (rec) => {
      setTransfers((prev) => {
        const idx = prev.findIndex((t) => t.id === rec.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = rec;
          return next;
        }
        return [rec, ...prev];
      });
    }).then((u) => unsubs.push(u));

    beamApi.onEvent<ClipboardItem>("beam://clipboard-received", (item) => {
      setLatestClipboard(item);
    }).then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [refreshState]);

  const selectedPeer = useMemo(
    () => peers.find((p) => p.device_id === selectedPeerId) ?? null,
    [peers, selectedPeerId]
  );

  const handlePasteClipboard = useCallback(async () => {
    if (!selectedPeerId) return;
    try {
      await beamApi.sendCurrentClipboard(selectedPeerId);
    } catch {
      // Clipboard may be empty
    }
  }, [selectedPeerId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          handlePasteClipboard();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePasteClipboard]);

  const handleDropFiles = async (paths: string[]) => {
    if (!selectedPeerId || paths.length === 0) return;
    await beamApi.sendFiles(selectedPeerId, paths);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setWindowDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setWindowDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setWindowDragging(false);
        const files = Array.from(e.dataTransfer.files);
        const paths = files
          .map((f) => (f as File & { path?: string }).path || f.name)
          .filter(Boolean);
        handleDropFiles(paths);
      }}
      className="relative h-screen w-screen bg-[#040406] text-[#F5F5F7] p-2.5 flex flex-col gap-2.5 overflow-hidden"
    >
      {/* Top Spatial Workspace: Floating Left Dock + Floating Main Stage */}
      <div className="flex-1 flex gap-2.5 min-h-0">
        <SidebarRail
          identity={identity}
          peers={peers}
          selectedPeerId={selectedPeerId}
          onSelectPeer={setSelectedPeerId}
          activeNav={activeNav}
          onSelectNav={setActiveNav}
        />

        <div className="flex-1 rounded-2xl spatial-island flex flex-col min-w-0 overflow-hidden">
          <TopRadarHeader
            selectedPeer={selectedPeer}
            onOpenPairing={() => setPairingOpen(true)}
          />

          <main className="flex-1 overflow-y-auto px-5 pb-5 space-y-5">
            {activeNav === "runway" && (
              <>
                <DropRunway
                  identity={identity}
                  selectedPeer={selectedPeer}
                  transfers={transfers}
                  onDropFiles={handleDropFiles}
                  onPasteClipboard={handlePasteClipboard}
                />
                <TransferFeed transfers={transfers} />
              </>
            )}

            {activeNav === "media" && (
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
            )}

            {activeNav === "settings" && (
              <SettingsPanel
                identity={identity}
                contextMenuEnabled={contextMenuEnabled}
                onToggleContextMenu={async (next) => {
                  const res = await beamApi.setContextMenuEnabled(next);
                  setContextMenuEnabled(res);
                }}
              />
            )}
          </main>
        </div>
      </div>

      {/* Bottom Floating Spotify Frosted-Glass Deck */}
      <WorkspaceBar
        latestClipboard={latestClipboard}
        daemonEnabled={daemonEnabled}
        onToggleDaemon={async (next) => {
          const res = await beamApi.setDaemonEnabled(next);
          setDaemonEnabled(res);
        }}
      />

      {/* Full-Window Drop Takeover */}
      <AnimatePresence>
        {windowDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-2.5 z-40 rounded-2xl bg-[#040406]/85 backdrop-blur-md border-2 border-[#00E599] flex items-center justify-center"
          >
            <div className="uber-pill px-8 py-5 rounded-2xl text-center">
              <div className="text-[15px] font-semibold text-[#F5F5F7]">
                {selectedPeer
                  ? `Release to Beam → ${selectedPeer.device_name}`
                  : "Pair a device first to beam files"}
              </div>
              <div className="text-[11.5px] font-mono-tabular text-[#00E599] mt-1">
                4 MB Parallel QUIC Streams • SHA-256 Verified
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <PairingModal
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        onPaired={refreshState}
      />
    </div>
  );
}

export default App;
