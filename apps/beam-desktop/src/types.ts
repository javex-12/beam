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
