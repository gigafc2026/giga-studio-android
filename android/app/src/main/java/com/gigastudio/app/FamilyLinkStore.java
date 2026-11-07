package com.gigastudio.app;

import android.content.Context;
import android.content.SharedPreferences;

/** Penyimpanan pairing: relay, id perangkat, token, dan status pemantauan. */
final class FamilyLinkStore {
    private static final String PREFS = "family_link";
    private final SharedPreferences prefs;

    FamilyLinkStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    String relayUrl() {
        return prefs.getString("relayUrl", "");
    }

    String deviceId() {
        return prefs.getString("deviceId", "");
    }

    String token() {
        return prefs.getString("token", "");
    }

    String deviceName() {
        return prefs.getString("deviceName", "Perangkat anak");
    }

    boolean linked() {
        return !relayUrl().isEmpty() && !deviceId().isEmpty() && !token().isEmpty();
    }

    boolean monitoringEnabled() {
        return prefs.getBoolean("monitoringEnabled", false);
    }

    void save(String relayUrl, String deviceId, String token, String deviceName) {
        prefs
            .edit()
            .putString("relayUrl", relayUrl)
            .putString("deviceId", deviceId)
            .putString("token", token)
            .putString("deviceName", deviceName)
            .apply();
    }

    void setMonitoringEnabled(boolean enabled) {
        prefs.edit().putBoolean("monitoringEnabled", enabled).apply();
    }

    void clear() {
        prefs.edit().clear().apply();
    }
}
