package com.gigastudio.app;

import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;

import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * Saat orang tua meminta foto atau tangkapan layar, notifikasi di perangkat anak
 * membuka aktivitas ini. Keduanya memakai jalur sistem yang terlihat: aplikasi
 * kamera asli, dan dialog izin berbagi layar Android — tidak ada pengambilan
 * gambar diam-diam.
 */
public class MainActivity extends BridgeActivity {
    private static final int REQUEST_PHOTO = 7101;
    private static final int REQUEST_PROJECTION = 7102;

    private Uri photoTarget;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FamilyLinkPlugin.class);
        super.onCreate(savedInstanceState);
        handleFamilyAction(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleFamilyAction(intent);
    }

    private void handleFamilyAction(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("family_action");
        if (action == null) return;
        intent.removeExtra("family_action");

        if ("photo".equals(action)) capturePhoto();
        else if ("screenshot".equals(action)) requestProjection();
    }

    private void capturePhoto() {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, "family-" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            Uri target = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (target == null) return;

            photoTarget = target;
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            camera.putExtra(MediaStore.EXTRA_OUTPUT, target);
            startActivityForResult(camera, REQUEST_PHOTO);
        } catch (Exception error) {
            report("error", "Kamera tidak bisa dibuka: " + error.getMessage());
        }
    }

    private void requestProjection() {
        MediaProjectionManager manager =
            (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        if (manager == null) return;
        startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_PROJECTION);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQUEST_PHOTO) {
            Uri target = photoTarget;
            photoTarget = null;
            if (resultCode == RESULT_OK && target != null) uploadPhoto(target);
            return;
        }

        if (requestCode == REQUEST_PROJECTION) {
            if (resultCode != RESULT_OK || data == null) {
                report("ack", "Anak menolak berbagi layar.");
                return;
            }
            Intent capture = new Intent(this, FamilyLinkService.class);
            capture.setAction(FamilyLinkService.ACTION_CAPTURE);
            capture.putExtra(FamilyLinkService.EXTRA_PROJECTION_RESULT, RESULT_OK);
            capture.putExtra(FamilyLinkService.EXTRA_PROJECTION, data);
            ContextCompat.startForegroundService(this, capture);
        }
    }

    private void uploadPhoto(Uri source) {
        new Thread(
                () -> {
                    try (InputStream stream = getContentResolver().openInputStream(source)) {
                        Bitmap bitmap = BitmapFactory.decodeStream(stream);
                        if (bitmap == null) throw new IllegalStateException("Foto kosong");

                        int max = 1280;
                        float scale = Math.min(1f, max / (float) Math.max(bitmap.getWidth(), bitmap.getHeight()));
                        Bitmap scaled = scale < 1f
                            ? Bitmap.createScaledBitmap(
                                bitmap,
                                Math.round(bitmap.getWidth() * scale),
                                Math.round(bitmap.getHeight() * scale),
                                true
                            )
                            : bitmap;

                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        scaled.compress(Bitmap.CompressFormat.JPEG, 70, out);

                        FamilyLinkStore store = new FamilyLinkStore(this);
                        JSONObject payload = new JSONObject();
                        payload.put("image", FamilyRelay.dataUrl(out.toByteArray()));
                        FamilyRelay.report(store, "photo", payload);
                    } catch (Exception error) {
                        report("error", "Gagal mengirim foto: " + error.getMessage());
                    } finally {
                        try {
                            getContentResolver().delete(source, null, null);
                        } catch (Exception ignored) {
                            // Sudah dihapus atau bukan milik aplikasi ini.
                        }
                    }
                },
                "family-photo"
            )
            .start();
    }

    private void report(String kind, String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("message", message);
            FamilyRelay.report(new FamilyLinkStore(this), kind, payload);
        } catch (Exception ignored) {
            // Laporan gagal bukan alasan untuk menghentikan aplikasi.
        }
    }
}
