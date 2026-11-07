package com.gigastudio.app;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import android.Manifest;
import android.app.admin.DevicePolicyManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Jembatan JS ↔ native untuk pemantauan keluarga di perangkat anak.
 *
 * Prinsipnya: semuanya terlihat. Status pemantauan ditampilkan di aplikasi,
 * service selalu memakai notifikasi tetap, dan izin diminta lewat dialog sistem.
 * Tidak ada bagian yang mencoba menyembunyikan diri dari pengguna perangkat.
 */
@CapacitorPlugin(
    name = "FamilyLink",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class FamilyLinkPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private FamilyLinkStore store;

    @Override
    public void load() {
        store = new FamilyLinkStore(getContext());
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("linked", store.linked());
        result.put("monitoringEnabled", store.monitoringEnabled());
        result.put("deviceName", store.deviceName());
        result.put("relayUrl", store.relayUrl());
        result.put("adminActive", isAdminActive());
        result.put("usageAccess", hasUsageAccess());
        result.put("locationPermission", getPermissionState("location") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void disclosure(PluginCall call) {
        JSArray items = new JSArray();
        items.put("Lokasi perangkat dibagikan saat orang tua meminta.");
        items.put("Daftar aplikasi dan durasi pemakaian 24 jam terakhir dikirim ke orang tua.");
        items.put("Orang tua dapat meminta foto: kamera terbuka dengan layar kamera biasa dan Anda bisa menolaknya.");
        items.put("Orang tua dapat meminta tangkapan layar: Android menampilkan dialog izin berbagi layar setiap kali.");
        items.put("Orang tua dapat mengunci layar sebentar, misalnya saat waktu bermain habis.");
        items.put("Selama pemantauan aktif, notifikasi tetap \"Pemantauan keluarga aktif\" selalu tampil.");
        items.put("Anda bisa mematikan pemantauan kapan saja dari tab Tentang → Pemantauan Keluarga.");
        JSObject result = new JSObject();
        result.put("items", items);
        call.resolve(result);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "permissionsCallback");
            return;
        }
        if (android.os.Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionsCallback");
            return;
        }
        resolveAccess(call);
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        resolveAccess(call);
    }

    private void resolveAccess(PluginCall call) {
        JSObject result = new JSObject();
        result.put("location", getPermissionState("location") == PermissionState.GRANTED);
        result.put("notifications", getPermissionState("notifications") == PermissionState.GRANTED);
        result.put("usageAccess", hasUsageAccess());
        result.put("adminActive", isAdminActive());
        call.resolve(result);
    }

    @PluginMethod
    public void pair(PluginCall call) {
        String relayUrl = trimTrailingSlash(call.getString("relayUrl", ""));
        String code = call.getString("code", "").trim();
        String deviceName = call.getString("deviceName", "Perangkat anak");

        if (relayUrl.isEmpty() || !relayUrl.startsWith("http")) {
            call.reject("Alamat relay harus diawali http:// atau https://");
            return;
        }
        if (code.length() != 6) {
            call.reject("Kode pairing terdiri dari 6 angka.");
            return;
        }

        final String relay = relayUrl;
        final String pairingCode = code;
        final String name = deviceName;

        executor.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("code", pairingCode);
                body.put("name", name);
                body.put("platform", "android");
                JSONObject response = FamilyRelay.request(relay + "/api/redeem", "POST", body);
                store.save(relay, response.getString("deviceId"), response.getString("token"), name);

                JSObject result = new JSObject();
                result.put("linked", true);
                result.put("deviceId", store.deviceId());
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Gagal pairing" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void setMonitoring(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (enabled && !store.linked()) {
            call.reject("Hubungkan ke relay orang tua dulu.");
            return;
        }

        store.setMonitoringEnabled(enabled);
        Intent intent = new Intent(getContext(), FamilyLinkService.class);
        intent.setAction(enabled ? FamilyLinkService.ACTION_START : FamilyLinkService.ACTION_STOP);
        if (enabled) ContextCompat.startForegroundService(getContext(), intent);
        else getContext().startService(intent);

        JSObject result = new JSObject();
        result.put("monitoringEnabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void unpair(PluginCall call) {
        Intent stop = new Intent(getContext(), FamilyLinkService.class);
        stop.setAction(FamilyLinkService.ACTION_STOP);
        try {
            getContext().startService(stop);
        } catch (Exception ignored) {
            // Layanan memang tidak berjalan.
        }
        store.clear();
        call.resolve();
    }

    @PluginMethod
    public void openUsageSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openAdminSettings(PluginCall call) {
        DevicePolicyManager manager = (DevicePolicyManager) getContext().getSystemService(Context.DEVICE_POLICY_SERVICE);
        if (manager != null && manager.isAdminActive(adminComponent())) {
            call.resolve();
            return;
        }
        Intent intent = new Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN);
        intent.putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, adminComponent());
        intent.putExtra(
            DevicePolicyManager.EXTRA_ADD_EXPLANATION,
            "Dipakai agar orang tua bisa mengunci layar saat waktu bermain habis."
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    private android.content.ComponentName adminComponent() {
        return new android.content.ComponentName(getContext(), FamilyAdminReceiver.class);
    }

    private boolean isAdminActive() {
        DevicePolicyManager manager = (DevicePolicyManager) getContext().getSystemService(Context.DEVICE_POLICY_SERVICE);
        return manager != null && manager.isAdminActive(adminComponent());
    }

    private boolean hasUsageAccess() {
        android.app.AppOpsManager appOps =
            (android.app.AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
        if (appOps == null) return false;
        int mode = appOps.checkOpNoThrow(
            android.app.AppOpsManager.OPSTR_GET_USAGE_STATS,
            android.os.Process.myUid(),
            getContext().getPackageName()
        );
        return mode == android.app.AppOpsManager.MODE_ALLOWED;
    }

    private static String trimTrailingSlash(String value) {
        String trimmed = value.trim();
        while (trimmed.endsWith("/")) trimmed = trimmed.substring(0, trimmed.length() - 1);
        return trimmed;
    }
}
