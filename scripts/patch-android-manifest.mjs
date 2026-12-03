#!/usr/bin/env node
/**
 * `tauri android init` regenerates the native project from a template, so the
 * permissions BEAM needs are injected here instead of being hand-edited.
 *
 * Re-running is safe: permissions that are already declared are left alone.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const manifestPath =
  process.argv[2] ??
  "apps/beam-desktop/src-tauri/gen/android/app/src/main/AndroidManifest.xml";

const PERMISSIONS = [
  // LAN sockets for QUIC, the media HTTP server and the UDP beacon.
  "android.permission.INTERNET",
  "android.permission.ACCESS_NETWORK_STATE",
  // Multicast (mDNS) discovery on the local network.
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.CHANGE_WIFI_MULTICAST_STATE",
  "android.permission.NEARBY_WIFI_DEVICES",
  // "Transfer complete" notifications.
  "android.permission.POST_NOTIFICATIONS",
];

if (!existsSync(manifestPath)) {
  console.error(`[patch-android-manifest] manifest not found at ${manifestPath}`);
  process.exit(1);
}

let xml = readFileSync(manifestPath, "utf8");
const missing = PERMISSIONS.filter((permission) => !xml.includes(`"${permission}"`));

if (missing.length > 0) {
  const block = missing
    .map((permission) => `    <uses-permission android:name="${permission}" />`)
    .join("\n");
  xml = xml.replace(/(<manifest\b[^>]*>)/, `$1\n${block}`);
}

// Received files are served to paired devices over plain HTTP on the LAN.
if (!xml.includes('android:usesCleartextTraffic')) {
  xml = xml.replace(/(<application\b)/, '$1\n        android:usesCleartextTraffic="true"');
}

writeFileSync(manifestPath, xml);
console.log(
  missing.length > 0
    ? `[patch-android-manifest] added ${missing.length} permission(s)`
    : "[patch-android-manifest] permissions already present"
);
