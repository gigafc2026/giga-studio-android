package com.gigastudio.app;

import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Transport HTTP ke relay keluarga. Dipakai bersama oleh plugin (pairing) dan
 * service (polling perintah + laporan), jadi sengaja tanpa dependensi tambahan.
 */
final class FamilyRelay {
    private FamilyRelay() {}

    static JSONObject request(String url, String method, JSONObject body) throws IOException, JSONException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(30_000);
        connection.setRequestProperty("content-type", "application/json; charset=utf-8");
        if (body != null) {
            connection.setDoOutput(true);
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(payload);
            }
        }

        int status = connection.getResponseCode();
        InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        if (stream != null) {
            byte[] chunk = new byte[8192];
            int read;
            while ((read = stream.read(chunk)) > 0) buffer.write(chunk, 0, read);
            stream.close();
        }
        connection.disconnect();

        String text = buffer.toString("UTF-8");
        JSONObject json = text.isEmpty() ? new JSONObject() : new JSONObject(text);
        if (status >= 400) {
            throw new IOException(json.optString("error", "Relay menjawab HTTP " + status));
        }
        return json;
    }

    static void report(FamilyLinkStore store, String kind, JSONObject payload) throws IOException, JSONException {
        JSONObject body = new JSONObject();
        body.put("kind", kind);
        body.put("payload", payload);
        request(
            store.relayUrl() + "/api/report?deviceId=" + store.deviceId() + "&token=" + store.token(),
            "POST",
            body
        );
    }

    static String dataUrl(byte[] jpeg) {
        return "data:image/jpeg;base64," + Base64.encodeToString(jpeg, Base64.NO_WRAP);
    }
}
