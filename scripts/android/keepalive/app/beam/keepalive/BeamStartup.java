package app.beam.keepalive;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;

/**
 * Runs once whenever the BEAM process starts, before any activity is shown.
 *
 * A content provider is the only startup hook that needs no edit to Tauri's generated
 * `MainActivity`, so the native project stays regenerable. It does the two things the
 * app cannot do from Rust or from the web view:
 *
 *  - start {@link BeamKeepAliveService}, so a transfer survives the user switching apps;
 *  - hold a Wi-Fi multicast lock, without which the phone's power saving drops the mDNS
 *    multicast packets that discovery depends on, leaving only pair-by-link.
 */
public class BeamStartup extends ContentProvider {
    /** Held for the life of the process; released by the system when it dies. */
    private static WifiManager.MulticastLock multicastLock;

    @Override
    public boolean onCreate() {
        Context context = getContext();
        if (context == null) {
            return false;
        }
        startKeepAlive(context);
        acquireMulticastLock(context);
        return true;
    }

    private void startKeepAlive(Context context) {
        try {
            Intent intent = new Intent(context, BeamKeepAliveService.class);
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (RuntimeException error) {
            // A background start is refused on newer Android releases; the service is
            // started on the next launch from the launcher instead of crashing here.
        }
    }

    private void acquireMulticastLock(Context context) {
        if (multicastLock != null && multicastLock.isHeld()) {
            return;
        }
        try {
            WifiManager wifi =
                (WifiManager) context.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) {
                return;
            }
            WifiManager.MulticastLock lock =
                wifi.createMulticastLock("beam-discovery");
            // Non-reference-counted: one acquire, held until the process ends.
            lock.setReferenceCounted(false);
            lock.acquire();
            multicastLock = lock;
        } catch (RuntimeException error) {
            // Without the lock discovery falls back to pair-by-link, which still works.
        }
    }

    @Override
    public Cursor query(
        Uri uri,
        String[] projection,
        String selection,
        String[] selectionArgs,
        String sortOrder
    ) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
