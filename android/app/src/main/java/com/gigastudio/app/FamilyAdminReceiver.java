package com.gigastudio.app;

import android.app.admin.DeviceAdminReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;

/**
 * Penerima admin perangkat: satu-satunya kemampuan yang dipakai adalah
 * `lockNow()`, dan pengaktifannya lewat layar sistem yang terlihat.
 */
public class FamilyAdminReceiver extends DeviceAdminReceiver {
    @Override
    public void onEnabled(Context context, Intent intent) {
        Toast.makeText(context, "Admin perangkat aktif: layar bisa dikunci dari aplikasi orang tua.", Toast.LENGTH_SHORT).show();
    }

    @Override
    public void onDisabled(Context context, Intent intent) {
        Toast.makeText(context, "Admin perangkat dimatikan: kunci layar jarak jauh tidak tersedia.", Toast.LENGTH_SHORT).show();
    }
}
