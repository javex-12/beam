export interface IdentityInfo {
  device_id: string;
  device_name: string;
  public_key_b64: string;
  quic_port: number;
  media_port: number;
}

export interface PairingQrInfo {
  uri: string;
  json: string;
}

export type LinkPhase = "idle" | "dialing" | "online" | "backoff" | "paused";

/** Mirrors `beam_core::link::LinkStatus` — one source of truth for the reconnect UI. */
export interface LinkStatus {
  device_id: string;
  phase: LinkPhase;
  attempt: number;
  retry_in_ms: number | null;
  latency_ms: number;
  path_kind: string;
  last_error: string | null;
  last_online_at: string | null;
}

export interface PeerView {
  device_id: string;
  device_name: string;
  public_key_b64: string;
  last_ip: string;
  port: number;
  media_port: number;
  guest_mode: boolean;
  paired_at: string;
  last_seen: string | null;
  connected: boolean;
  latency_ms: number;
  path_kind: string;
  link: LinkStatus;
}

export interface TransferRecord {
  id: string;
  file_name: string;
  file_size: number;
  direction: "send" | "receive";
  peer_id: string;
  peer_name: string;
  status: "queued" | "active" | "completed" | "failed";
  bytes_transferred: number;
  speed_mbps: number;
  sha256: string | null;
  local_path: string;
  error: string | null;
  timestamp: string;
}

export interface TransferSettings {
  auto_accept: boolean;
  downloads_dir: string;
}

export interface SharedFolder {
  id: string;
  name: string;
  path: string;
}

export interface ClipboardItem {
  id: string;
  sender_name: string;
  kind: "text" | "image";
  text: string | null;
  image_png_b64: string | null;
  timestamp: string;
}

export type NavSection = "runway" | "media" | "settings";
