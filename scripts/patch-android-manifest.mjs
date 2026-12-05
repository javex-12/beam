#!/usr/bin/env node
/**
 * `tauri android init` regenerates the native project from a template, so everything
 * BEAM needs on Android is injected here instead of being hand-edited.
 *
 * Two parts:
 *   1. permissions and components in AndroidManifest.xml;
 *   2. two small Java classes (scripts/android/keepalive) that keep the process alive in
 *      the background and hold the Wi-Fi multicast lock that discovery needs. They are
 *      plain Java under `src/main/java`, which Gradle compiles as-is, so no change to the
 *      generated MainActivity (and no fragile text patch of generated code) is involved.
 *
 * Re-running is safe: existing permissions, components and copies are left alone.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath =
  process.argv[2] ??
  join(projectRoot, "apps/beam-desktop/src-tauri/gen/android/app/src/main/AndroidManifest.xml");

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
  // Keeping the listener alive while the app is in the background.
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
];

// `${applicationId}` is a Gradle manifest placeholder; it is concatenated rather than
// interpolated so it survives into the manifest as written.
const APPLICATION_ID = "${applicationId}";

const COMPONENTS = [
  "    <service",
  '        android:name="app.beam.keepalive.BeamKeepAliveService"',
  '        android:exported="false"',
  '        android:foregroundServiceType="dataSync" />',
  "    <provider",
  '        android:name="app.beam.keepalive.BeamStartup"',
  `        android:authorities="${APPLICATION_ID}.beam-keepalive"`,
  '        android:exported="false" />',
].join("\n");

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
if (!xml.includes("android:usesCleartextTraffic")) {
  xml = xml.replace(/(<application\b)/, '$1\n        android:usesCleartextTraffic="true"');
}

let componentsAdded = false;
if (!xml.includes("app.beam.keepalive.BeamStartup")) {
  if (!xml.includes("</application>")) {
    console.error("[patch-android-manifest] no </application> in the manifest");
    process.exit(1);
  }
  xml = xml.replace("</application>", `${COMPONENTS}\n    </application>`);
  componentsAdded = true;
}

writeFileSync(manifestPath, xml);

// Deliver the keep-alive sources into the generated project's Java source set.
const javaDir = join(dirname(manifestPath), "java", "app", "beam", "keepalive");
const sourceDir = join(projectRoot, "scripts/android/keepalive/app/beam/keepalive");
mkdirSync(javaDir, { recursive: true });

const copied = readdirSync(sourceDir).filter((name) => name.endsWith(".java"));
for (const name of copied) {
  copyFileSync(join(sourceDir, name), join(javaDir, name));
}

console.log(
  [
    missing.length > 0
      ? `[patch-android-manifest] added ${missing.length} permission(s)`
      : "[patch-android-manifest] permissions already present",
    componentsAdded
      ? "[patch-android-manifest] added the keep-alive service and startup provider"
      : "[patch-android-manifest] keep-alive components already present",
    `[patch-android-manifest] wrote ${copied.length} keep-alive source(s) to ${javaDir}`,
  ].join("\n")
);
