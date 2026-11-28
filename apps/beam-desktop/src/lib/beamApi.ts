import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  IdentityInfo,
  PairingQrInfo,
  PeerView,
  SharedFolder,
  TransferRecord,
} from "../types";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const beamApi = {
  async getLocalIdentity(): Promise<IdentityInfo> {
    if (!isTauri()) {
      return {
        device_id: "preview-local-pc",
        device_name: "BEAM-WORKSTATION",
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
        uri: "beam://pair?data=preview",
        json: JSON.stringify({ device_name: "BEAM-WORKSTATION", port: 49152 }, null, 2),
      };
    }
    return invoke("get_pairing_qr");
  },

  async pairWithPayload(input: string): Promise<PeerView> {
    return invoke("pair_with_payload", { input });
  },

  async listPeers(): Promise<PeerView[]> {
    if (!isTauri()) return [];
    return invoke("list_peers");
  },

  async sendFiles(peerId: string, paths: string[]): Promise<TransferRecord[]> {
    return invoke("send_files", { peerId, paths });
  },

  async sendClipboardText(peerId: string, text: string): Promise<void> {
    return invoke("send_clipboard_text", { peerId, text });
  },

  async sendCurrentClipboard(peerId: string): Promise<string> {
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
    if (!isTauri()) return [];
    return invoke("list_transfers");
  },

  async openInFolder(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke("open_in_folder", { path });
  },

  async getSharedFolders(): Promise<SharedFolder[]> {
    if (!isTauri()) return [];
    return invoke("get_shared_folders");
  },

  async addSharedFolder(name: string, path: string): Promise<SharedFolder[]> {
    return invoke("add_shared_folder", { name, path });
  },

  async removeSharedFolder(id: string): Promise<SharedFolder[]> {
    return invoke("remove_shared_folder", { id });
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
    if (!isTauri()) return () => {};
    return listen<T>(eventName, (e) => cb(e.payload));
  },
};
