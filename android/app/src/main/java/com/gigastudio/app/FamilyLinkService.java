package com.gigastudio.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.admin.DevicePolicyManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.location.Location;
import android.location.LocationManager;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.DisplayMetrics;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Layanan pemantauan keluarga (perangkat anak).
 *
 * Selalu berjalan sebagai foreground service dengan notifikasi tetap, sesuai
 * aturan Android 14 dan supaya siapa pun yang memegang perangkat tahu bahwa
 * pemantauan sedang aktif. Perintah dari orang tua diambil lewat long-poll ke
 * relay; tidak ada koneksi masuk ke perangkat.
 */
public class FamilyLinkService extends Service {
    static final String ACTION_START = "com.gigastudio.app.FAMILY_START";
    static final String ACTION_STOP = "com.gigastudio.app.FAMILY_STOP";
    static final String ACTION_CAPTURE = "com.gigastudio.app.FAMILY_CAPTURE";
    static final String EXTRA_PROJECTION = "projectionData";
    static final String EXTRA_PROJECTION_RESULT = "projectionResult";

    private static final String CHANNEL = "family-monitor";
    private static final String TAG = "FamilyLink";
    private static final int NOTIFICATION_ID = 4107;
    private static final int REQUEST_NOTIFICATION_ID = 4108;

    private FamilyLinkStore store;
    private volatile boolean running = false;
    private Thread worker;
    private MediaProjection projection;
    private ImageReader reader;
    private VirtualDisplay display;

    @Override
    public void onCreate() {
        super.onCreate();
        store = new FamilyLinkStore(this);
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopMonitoring();
            return START_NOT_STICKY;
        }

        startForegroundCompat(ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);

        if (ACTION_CAPTURE.equals(action) && intent != null) {
            Intent data = intent.getParcelableExtra(EXTRA_PROJECTION);
            int resultCode = intent.getIntExtra(EXTRA_PROJECTION_RESULT, 0);
            if (data != null) captureScreen(resultCode, data);
        }

        if (!running && store.linked()) {
            running = true;
            worker = new Thread(this::pollLoop, "family-link");
            worker.start();
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseProjection();
        super.onDestroy();
    }

    /* ------------------------------------------------------------------ */
    /* Polling                                                             */
    /* ------------------------------------------------------------------ */

    private void pollLoop() {
        while (running && store.linked()) {
            try {
                String url =
                    store.relayUrl() +
                    "/api/poll?wait=20&deviceId=" +
                    store.deviceId() +
                    "&token=" +
                    store.token();
                JSONObject page = FamilyRelay.request(url, "GET", null);
                JSONArray commands = page.optJSONArray("commands");
                if (commands != null) {
                    for (int index = 0; index < commands.length(); index += 1) {
                        handleCommand(commands.getJSONObject(index));
                    }
                }
            } catch (Exception error) {
                // Relay tidak terjangkau: tetap terlihat sebagai "offline" di master,
                // lalu coba lagi tanpa mengganggu pengguna perangkat.
                Log.w(TAG, "poll gagal: " + error.getMessage());
                sleep(5000);
            }
        }
    }

    private void handleCommand(JSONObject command) {
        String action = command.optString("action");
        try {
            switch (action) {
                case "location":
                    sendLocation();
                    break;
                case "usage":
                    sendUsage();
                    break;
                case "lock":
                    lockScreen();
                    break;
                case "unlock":
                    acknowledge("Perangkat tidak bisa dibuka paksa dari jarak jauh; buka seperti biasa.");
                    break;
                case "photo":
                    requestChildAction("photo", "Orang tua meminta foto", "Ketuk untuk membuka kamera.");
                    break;
                case "screenshot":
                    requestChildAction(
                        "screenshot",
                        "Orang tua meminta tangkapan layar",
                        "Android akan menampilkan dialog izin berbagi layar."
                    );
                    break;
                default:
                    acknowledge("Perintah \"" + action + "\" tidak dikenal.");
            }
        } catch (Exception error) {
            reportError(action, error.getMessage());
        }
    }

    /* ------------------------------------------------------------------ */
    /* Perintah                                                            */
    /* ------------------------------------------------------------------ */

    private void sendLocation() throws Exception {
        if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
            && checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            throw new IllegalStateException("Izin lokasi belum diberikan di perangkat anak.");
        }

        LocationManager manager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        Location best = null;
        if (manager != null) {
            for (String provider : manager.getProviders(true)) {
                Location candidate = manager.getLastKnownLocation(provider);
                if (candidate != null && (best == null || candidate.getTime() > best.getTime())) {
                    best = candidate;
                }
            }
        }
        if (best == null) throw new IllegalStateException("Belum ada lokasi tersimpan dari perangkat.");

        JSONObject payload = new JSONObject();
        payload.put("lat", best.getLatitude());
        payload.put("lng", best.getLongitude());
        payload.put("accuracy", Math.round(best.getAccuracy()));
        payload.put("at", best.getTime());
        FamilyRelay.report(store, "location", payload);
    }

    private void sendUsage() throws Exception {
        UsageStatsManager manager = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
        if (manager == null) throw new IllegalStateException("Statistik pemakaian tidak tersedia.");

        long end = System.currentTimeMillis();
        long start = end - 24L * 60L * 60L * 1000L;
        List<UsageStats> stats = manager.queryUsageStats(UsageStatsManager.INTERVAL_BEST, start, end);
        if (stats == null) throw new IllegalStateException("Akses pemakaian belum diizinkan di Pengaturan.");

        Map<String, Long> totals = new HashMap<>();
        for (UsageStats entry : stats) {
            if (entry.getTotalTimeInForeground() <= 0) continue;
            totals.merge(entry.getPackageName(), entry.getTotalTimeInForeground(), Long::sum);
        }

        PackageManager packages = getPackageManager();
        List<Map.Entry<String, Long>> ordered = new ArrayList<>(totals.entrySet());
        ordered.sort(Comparator.<Map.Entry<String, Long>>comparingLong(Map.Entry::getValue).reversed());

        JSONArray apps = new JSONArray();
        for (int index = 0; index < Math.min(ordered.size(), 15); index += 1) {
            Map.Entry<String, Long> entry = ordered.get(index);
            String label = entry.getKey();
            try {
                ApplicationInfo info = packages.getApplicationInfo(entry.getKey(), 0);
                label = String.valueOf(packages.getApplicationLabel(info));
            } catch (Exception ignored) {
                // Paket tanpa label (sudah dihapus) tetap dilaporkan dengan nama paket.
            }
            JSONObject app = new JSONObject();
            app.put("name", label);
            app.put("package", entry.getKey());
            app.put("minutes", Math.max(1, entry.getValue() / 60_000L));
            apps.put(app);
        }

        JSONObject payload = new JSONObject();
        payload.put("apps", apps);
        payload.put("since", start);
        FamilyRelay.report(store, "usage", payload);
    }

    private void lockScreen() throws Exception {
        DevicePolicyManager manager = (DevicePolicyManager) getSystemService(Context.DEVICE_POLICY_SERVICE);
        ComponentName admin = new ComponentName(this, FamilyAdminReceiver.class);
        if (manager == null || !manager.isAdminActive(admin)) {
            throw new IllegalStateException(
                "Izin admin perangkat belum aktif. Buka aplikasi di perangkat anak lalu aktifkan di Tentang → Pemantauan Keluarga."
            );
        }
        manager.lockNow();
        acknowledge("Layar dikunci.");
    }

    private void acknowledge(String message) throws Exception {
        JSONObject payload = new JSONObject();
        payload.put("message", message);
        FamilyRelay.report(store, "ack", payload);
    }

    private void reportError(String action, String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("message", message == null ? "Gagal menjalankan " + action : message);
            payload.put("action", action);
            FamilyRelay.report(store, "error", payload);
        } catch (Exception ignored) {
            Log.w(TAG, "gagal melaporkan error");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Aksi yang harus terlihat di perangkat anak                          */
    /* ------------------------------------------------------------------ */

    private void requestChildAction(String action, String title, String body) {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra("family_action", action);

        PendingIntent pending = PendingIntent.getActivity(
            this,
            action.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new Notification.Builder(this, CHANNEL)
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build();

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(REQUEST_NOTIFICATION_ID, notification);
    }

    private void captureScreen(int resultCode, Intent data) {
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) return;

        // Android 14 mensyaratkan service bertipe mediaProjection sudah foreground
        // sebelum getMediaProjection dipanggil.
        startForegroundCompat(ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);

        releaseProjection();
        projection = manager.getMediaProjection(resultCode, data);
        if (projection == null) return;

        DisplayMetrics metrics = getResources().getDisplayMetrics();
        int width = metrics.widthPixels;
        int height = metrics.heightPixels;

        HandlerThread thread = new HandlerThread("family-capture");
        thread.start();
        Handler handler = new Handler(thread.getLooper());

        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        reader.setOnImageAvailableListener(
            source -> {
                Image image = null;
                try {
                    image = source.acquireLatestImage();
                    if (image == null) return;
                    Bitmap bitmap = toBitmap(image, width, height);
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 70, out);
                    String encoded = FamilyRelay.dataUrl(out.toByteArray());
                    JSONObject payload = new JSONObject();
                    payload.put("image", encoded);
                    FamilyRelay.report(store, "screenshot", payload);
                } catch (Exception error) {
                    reportError("screenshot", error.getMessage());
                } finally {
                    if (image != null) image.close();
                    releaseProjection();
                    thread.quitSafely();
                }
            },
            handler
        );

        display = projection.createVirtualDisplay(
            "family-capture",
            width,
            height,
            metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.getSurface(),
            null,
            handler
        );
    }

    private Bitmap toBitmap(Image image, int width, int height) {
        Image.Plane plane = image.getPlanes()[0];
        ByteBuffer buffer = plane.getBuffer();
        int pixelStride = plane.getPixelStride();
        int rowStride = plane.getRowStride();
        int rowPadding = rowStride - pixelStride * width;

        Bitmap padded = Bitmap.createBitmap(width + rowPadding / pixelStride, height, Bitmap.Config.ARGB_8888);
        padded.copyPixelsFromBuffer(buffer);
        Bitmap cropped = Bitmap.createBitmap(padded, 0, 0, width, height);
        if (cropped != padded) padded.recycle();
        return cropped;
    }

    private void releaseProjection() {
        if (display != null) {
            display.release();
            display = null;
        }
        if (reader != null) {
            reader.close();
            reader = null;
        }
        if (projection != null) {
            projection.stop();
            projection = null;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Notifikasi & lifecycle                                              */
    /* ------------------------------------------------------------------ */

    private void startForegroundCompat(int type) {
        Notification notification = new Notification.Builder(this, CHANNEL)
            .setContentTitle("Pemantauan keluarga aktif")
            .setContentText("Perangkat ini terhubung ke aplikasi orang tua. Ketuk untuk detail.")
            .setSmallIcon(android.R.drawable.ic_menu_info_details)
            .setOngoing(true)
            .setContentIntent(
                PendingIntent.getActivity(
                    this,
                    1,
                    new Intent(this, MainActivity.class),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                )
            )
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, type);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL,
            "Pemantauan keluarga",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Menunjukkan bahwa perangkat terhubung ke aplikasi orang tua.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private void stopMonitoring() {
        running = false;
        releaseProjection();
        stopForeground(true);
        stopSelf();
    }

    private static void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }
}
