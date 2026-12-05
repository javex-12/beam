import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ClipboardItem,
  IdentityInfo,
  LinkPhase,
  LinkStatus,
  PairingQrInfo,
  PeerView,
  SharedFolder,
  TransferRecord,
  TransferSettings,
} from "../types";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Browser preview transport.
 *
 * `vite dev` outside Tauri has no engine behind it, so the UI is fed a small simulation of
 * a real link: a transfer that progresses, and a second device that drops, backs off, redials
 * and comes back. It only exists to exercise the reconnect states while designing; the
 * native app never loads it.
 */
const demo = (() => {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let started = false;
  let clock = 0;
  let transferIndex = 0;

  const emit = (event: string, payload: unknown) => {
    listeners.get(event)?.forEach((cb) => cb(payload));
  };

  const link = (
    deviceId: string,
    patch: Partial<LinkStatus>
  ): LinkStatus => ({
    device_id: deviceId,
    phase: "online" as LinkPhase,
    attempt: 0,
    retry_in_ms: null,
    latency_ms: 9,
    path_kind: "Direct LAN",
    last_error: null,
    last_online_at: new Date().toISOString(),
    ...patch,
  });

  const peers: PeerView[] = [
    {
      device_id: "preview-pixel",
      device_name: "Pixel 8 Pro",
      public_key_b64: "preview-key-a",
      last_ip: "192.168.1.42",
      port: 49152,
      media_port: 49252,
      guest_mode: false,
      paired_at: new Date().toISOString(),
      last_seen: new Date().toISOString(),
      connected: true,
      latency_ms: 9,
      path_kind: "Direct LAN",
      link: link("preview-pixel", { latency_ms: 9 }),
    },
    {
      device_id: "preview-mac",
      device_name: "Studio MacBook",
      public_key_b64: "preview-key-b",
      last_ip: "192.168.1.77",
      port: 49152,
      media_port: 49252,
      guest_mode: false,
      paired_at: new Date().toISOString(),
      last_seen: null,
      connected: false,
      latency_ms: 0,
      path_kind: "Offline",
      link: link("preview-mac", {
        phase: "backoff",
        attempt: 2,
        retry_in_ms: 1400,
        latency_ms: 0,
        path_kind: "Offline",
        last_error: "Handshake timed out",
      }),
    },
  ];

  const transfer = (index: number): TransferRecord => {
    const names = ["Aurora_master_4K.mov", "session-notes.pdf", "field-recording.wav"];
    const sizes = [8_400_000_000, 248_000, 84_600_000];
    return {
      id: `preview-transfer-${index}`,
      file_name: names[index % names.length],
      file_size: sizes[index % sizes.length],
      direction: index % 2 === 0 ? "send" : "receive",
      peer_id: "preview-pixel",
      peer_name: "Pixel 8 Pro",
      status: "active",
      bytes_transferred: 0,
      speed_mbps: 0,
      sha256: null,
      local_path: "/Users/you/Beam",
      error: null,
      timestamp: new Date().toISOString(),
    };
  };

  const transfers: TransferRecord[] = [
    {
      ...transfer(1),
      id: "preview-transfer-done",
      status: "completed",
      bytes_transferred: 248_000,
      file_size: 248_000,
      speed_mbps: 96.4,
      sha256: "9f2c1a7d4e0b3c5f8a6d2e1b4c7f0a9d3e6b8c1f2a4d5e7b9c0f1a3d5e7b9c0f",
    },
    { ...transfer(0), bytes_transferred: 402_000_000, speed_mbps: 118.2 },
  ];

  let flap = { phase: "online" as LinkPhase, attempt: 0, until: 7 };

  const setPeerLink = (index: number, next: LinkStatus) => {
    const peer = peers[index];
    peer.link = next;
    peer.connected = next.phase === "online";
    peer.latency_ms = next.latency_ms;
    peer.path_kind = next.path_kind;
    emit("beam://link-status", next);
  };

  const step = () => {
    clock += 0.4;

    const active = transfers.find((t) => t.status === "active");
    if (active) {
      const next = Math.min(active.file_size, active.bytes_transferred + 118.2 * 1024 * 1024 * 0.4);
      active.bytes_transferred = next;
      active.speed_mbps = 118.2 + Math.sin(clock) * 6;
      if (next >= active.file_size) {
        active.status = "completed";
        active.speed_mbps = 121.6;
        active.sha256 = "9f2c1a7d4e0b3c5f8a6d2e1b4c7f0a9d3e6b8c1f2a4d5e7b9c0f1a3d5e7b9c0f";
        window.setTimeout(() => {
          transferIndex += 1;
          transfers.unshift(transfer(transferIndex));
          if (transfers.length > 8) transfers.pop();
          emit("beam://transfer-updated", transfers[0]);
        }, 2600);
      }
      emit("beam://transfer-updated", active);
    }

    if (flap.phase === "online" && clock > flap.until) {
      flap = { phase: "backoff", attempt: 1, until: clock + 1.2 };
    } else if (flap.phase === "backoff" && clock > flap.until) {
      flap = { ...flap, phase: "dialing", until: clock + 0.7 };
    } else if (flap.phase === "dialing" && clock > flap.until) {
      flap =
        flap.attempt < 2
          ? { phase: "backoff", attempt: flap.attempt + 1, until: clock + 1.8 }
          : { phase: "online", attempt: 0, until: clock + 9 };
    }

    const retryIn =
      flap.phase === "backoff" ? Math.max(0, Math.round((flap.until - clock) * 1000)) : null;
    setPeerLink(
      1,
      flap.phase === "online"
        ? link("preview-mac", { latency_ms: 11 + Math.round(Math.sin(clock) * 2) })
        : link("preview-mac", {
            phase: flap.phase,
            attempt: flap.attempt,
            retry_in_ms: retryIn,
            latency_ms: 0,
            path_kind: "Offline",
            last_error: flap.attempt > 0 ? "Handshake timed out" : null,
          })
    );

    setPeerLink(
      0,
      link("preview-pixel", {
        latency_ms: Math.max(4, 9 + Math.round(Math.sin(clock * 0.7) * 3)),
        last_online_at: peers[0].link.last_online_at,
      })
    );
  };

  const start = () => {
    if (started) return;
    started = true;
    window.setInterval(step, 400);
    window.setTimeout(() => {
      const item: ClipboardItem = {
        id: "preview-clip",
        sender_name: "Pixel 8 Pro",
        kind: "text",
        text: "192.168.1.42 — pairing token refreshed",
        image_png_b64: null,
        timestamp: new Date().toISOString(),
      };
      emit("beam://clipboard-received", item);
    }, 2200);
  };

  return {
    start,
    peers,
    transfers,
    subscribe<T>(event: string, cb: (payload: T) => void): UnlistenFn {
      const set = listeners.get(event) ?? new Set();
      set.add(cb as (payload: unknown) => void);
      listeners.set(event, set);
      return () => {
        set.delete(cb as (payload: unknown) => void);
      };
    },
    emit,
  };
})();

export const beamApi = {
  isNative(): boolean {
    return isTauri();
  },

  /**
   * Android 13+ hides notifications until the user grants them, which silently swallowed
   * the "transfer complete" notice. Ask once on boot; declining is not an error.
   */
  async ensureNotificationPermission(): Promise<void> {
    if (!isTauri()) return;
    try {
      const granted = await invoke<boolean>("plugin:notification|is_permission_granted");
      if (granted) return;
      await invoke("plugin:notification|request_permission");
    } catch {
      // Platforms without a runtime notification permission simply report nothing here.
    }
  },

  async getLocalIdentity(): Promise<IdentityInfo> {
    if (!isTauri()) {
      return {
        device_id: "editor-preview",
        device_name: "STUDIO-IMAC",
        public_key_b64: "preview-key",
        quic_port: 49152,
        media_port: 49252,
      };
    }
    return invoke("get_local_identity");
  },

  async getPairingQr(): Promise<PairingQrInfo> {
    if (!isTauri()) {
      return {
        uri: "beam://pair?data=eyJkZXZpY2VfaWQiOiJlZGl0b3ItcHJldmlldyJ9",
        json: JSON.stringify({ device_name: "STUDIO-IMAC", port: 49152 }, null, 2),
      };
    }
    return invoke("get_pairing_qr");
  },

  async pairWithPayload(input: string): Promise<PeerView> {
    return invoke("pair_with_payload", { input });
  },

  async listPeers(): Promise<PeerView[]> {
    if (!isTauri()) {
      demo.start();
      return demo.peers;
    }
    return invoke("list_peers");
  },

  async listLinkStatuses(): Promise<LinkStatus[]> {
    if (!isTauri()) {
      demo.start();
      return demo.peers.map((p) => p.link);
    }
    return invoke("list_link_statuses");
  },

  async reconnectPeer(peerId: string): Promise<void> {
    if (!isTauri()) {
      demo.emit("beam://link-status", {
        ...demo.peers[1].link,
        phase: "dialing",
        retry_in_ms: null,
        last_error: null,
      } satisfies LinkStatus);
      return;
    }
    return invoke("reconnect_peer", { peerId });
  },

  /** Opens the native picker; content URIs on mobile are copied to the cache first. */
  async pickFiles(): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke("pick_files");
  },

  async sendFiles(peerId: string, paths: string[]): Promise<TransferRecord[]> {
    if (!isTauri()) {
      const record: TransferRecord = {
        id: `preview-send-${Date.now()}`,
        file_name: paths[0]?.split(/[\\/]/).pop() || "Untitled.bin",
        file_size: 32_400_000,
        direction: "send",
        peer_id: peerId,
        peer_name: demo.peers.find((p) => p.device_id === peerId)?.device_name ?? "Paired device",
        status: "active",
        bytes_transferred: 0,
        speed_mbps: 108.4,
        sha256: null,
        local_path: paths[0] ?? "",
        error: null,
        timestamp: new Date().toISOString(),
      };
      demo.transfers.unshift(record);
      demo.emit("beam://transfer-updated", record);
      return [record];
    }
    return invoke("send_files", { peerId, paths });
  },

  async sendClipboardText(peerId: string, text: string): Promise<void> {
    if (!isTauri()) {
      demo.emit("beam://clipboard-sent", { peerId, text });
      return;
    }
    return invoke("send_clipboard_text", { peerId, text });
  },

  async sendCurrentClipboard(peerId: string): Promise<string> {
    if (!isTauri()) {
      demo.emit("beam://clipboard-received", {
        id: `preview-clip-${Date.now()}`,
        sender_name: "This station",
        kind: "text",
        text: "Beamed from clipboard",
        image_png_b64: null,
        timestamp: new Date().toISOString(),
      } satisfies ClipboardItem);
      return "Beamed from clipboard";
    }
    return invoke("send_current_clipboard", { peerId });
  },

  async copyToClipboard(text: string | null, imagePngB64: string | null): Promise<void> {
    if (!isTauri()) {
      if (text) await navigator.clipboard.writeText(text);
      return;
    }
    return invoke("copy_to_clipboard", { text, imagePngB64 });
  },

  async listTransfers(): Promise<TransferRecord[]> {
    if (!isTauri()) {
      demo.start();
      return demo.transfers;
    }
    return invoke("list_transfers");
  },

  async openInFolder(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke("open_in_folder", { path });
  },

  async getSharedFolders(): Promise<SharedFolder[]> {
    if (!isTauri()) {
      return [
        { id: "preview-videos", name: "Videos", path: "/Users/you/Movies" },
        { id: "preview-music", name: "Music", path: "/Users/you/Music" },
      ];
    }
    return invoke("get_shared_folders");
  },

  async addSharedFolder(name: string, path: string): Promise<SharedFolder[]> {
    if (!isTauri()) return this.getSharedFolders();
    return invoke("add_shared_folder", { name, path });
  },

  async removeSharedFolder(id: string): Promise<SharedFolder[]> {
    if (!isTauri()) return this.getSharedFolders();
    return invoke("remove_shared_folder", { id });
  },

  /** Native folder picker. `null` means this platform cannot hand back a usable path. */
  async pickFolder(): Promise<string | null> {
    if (!isTauri()) return null;
    return invoke("pick_folder");
  },

  async renameDevice(name: string): Promise<string> {
    if (!isTauri()) return name;
    return invoke("rename_device", { name });
  },

  async getTransferSettings(): Promise<TransferSettings> {
    if (!isTauri()) {
      return { auto_accept: true, downloads_dir: "/Users/you/Downloads" };
    }
    return invoke("get_transfer_settings");
  },

  async setAutoAccept(enabled: boolean): Promise<boolean> {
    if (!isTauri()) return enabled;
    return invoke("set_auto_accept", { enabled });
  },

  async setDownloadsDir(path: string): Promise<string> {
    if (!isTauri()) return path;
    return invoke("set_downloads_dir", { path });
  },

  async getDaemonEnabled(): Promise<boolean> {
    if (!isTauri()) return true;
    return invoke("get_daemon_enabled");
  },

  async setDaemonEnabled(enabled: boolean): Promise<boolean> {
    if (!isTauri()) return enabled;
    return invoke("set_daemon_enabled", { enabled });
  },

  async isContextMenuEnabled(): Promise<boolean> {
    if (!isTauri()) return false;
    return invoke("is_context_menu_enabled");
  },

  async setContextMenuEnabled(enabled: boolean): Promise<boolean> {
    if (!isTauri()) return enabled;
    return invoke("set_context_menu_enabled", { enabled });
  },

  async onEvent<T>(eventName: string, cb: (payload: T) => void): Promise<UnlistenFn> {
    if (!isTauri()) {
      demo.start();
      return demo.subscribe(eventName, cb);
    }
    return listen<T>(eventName, (e) => cb(e.payload));
  },
};
