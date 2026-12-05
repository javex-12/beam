package app.beam.keepalive;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps the BEAM process — its QUIC listener, media server and UDP beacon — alive while
 * the phone is in the background or the screen is off.
 *
 * Android freezes and then reaps a cached app process within a couple of minutes of the
 * user switching away, which killed both incoming transfers and discovery. A foreground
 * service is the supported way to keep that process running, and it costs one quiet,
 * non-dismissable notification.
 */
public class BeamKeepAliveService extends Service {
    static final String CHANNEL_ID = "beam-listening";
    static final int NOTIFICATION_ID = 0x8EA4;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (RuntimeException error) {
            // Android 12+ can refuse a foreground start that happens while the app is in
            // the background. Giving up here leaves a plain cached process, which is the
            // behaviour the app had before this service existed.
            stopSelf();
            return START_NOT_STICKY;
        }
        // START_STICKY: if Android does kill the process under memory pressure, it
        // recreates the service so the phone is reachable again without a relaunch.
        return START_STICKY;
    }

    private Notification buildNotification() {
        NotificationManager manager =
            (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && manager != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "BEAM",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps BEAM reachable for transfers");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        return builder
            .setContentTitle("BEAM is ready")
            .setContentText("Waiting for transfers on your network")
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setOngoing(true)
            .build();
    }
}
