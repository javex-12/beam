import type { LinkStatus } from "../types";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 ? 0 : value >= 100 ? 0 : 1)} ${units[index]}`;
}

export function formatSpeed(mbps: number): string {
  if (!Number.isFinite(mbps) || mbps <= 0) return "idle";
  return `${mbps.toFixed(mbps >= 100 ? 0 : 1)} MB/s`;
}

/** Human sentence for a link phase, used in the rail, header and device list. */
export function phaseText(link: LinkStatus | undefined, retryMs: number): string {
  if (!link) return "Not connected";
  switch (link.phase) {
    case "online":
      return `${link.path_kind} · ${link.latency_ms} ms`;
    case "dialing":
      return "Handshaking…";
    case "backoff":
      return retryMs > 0
        ? `Reconnecting in ${(retryMs / 1000).toFixed(retryMs < 10_000 ? 1 : 0)}s`
        : "Reconnecting…";
    case "paused":
      return "Auto-reconnect paused";
    default:
      return link.last_online_at ? "Idle" : "Waiting for device";
  }
}

export function shortDeviceId(id: string | undefined): string {
  if (!id) return "········";
  return id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}
