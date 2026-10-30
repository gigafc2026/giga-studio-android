# Giga Studio — Android

Versi Android dari [Giga Studio](https://github.com/gigafc2026/giga-studio): editor
foto & video dengan AI yang berjalan di perangkat. Dibungkus dengan
[Capacitor](https://capacitorjs.com) sehingga seluruh UI dan pipeline AI yang sama
dipakai ulang, dengan penyesuaian khusus Android:

- **Ekspor lewat share sheet.** WebView Android mengabaikan unduhan `blob:`, jadi
  hasil foto/video ditulis ke cache aplikasi lalu dikirim ke menu **Simpan /
  Bagikan** (Galeri, Files, WhatsApp, dll).
- **WebCodecs + fallback.** Ekspor MP4 memakai encoder bawaan WebView; bila tidak
  tersedia, aplikasi merekam kanvas ke WebM.
- **AI tetap lokal.** Model dipakai dari cache browser/WebView, tanpa unggahan.
  WebView tidak mendukung *cross-origin isolation*, jadi inferensi berjalan
  single-thread (lebih lambat daripada versi web, tetap berfungsi).

## Kebutuhan

| Perangkat | Versi |
| --- | --- |
| Node.js | 20+ |
| JDK | **21** (wajib untuk Capacitor 8) |
| Android SDK | platform **36**, build-tools **36.0.0** |
| Gradle | diunduh otomatis oleh wrapper (8.14.3) |

`ANDROID_HOME` harus menunjuk ke SDK, dan Gradle harus dijalankan dengan **JDK 21**
(`JAVA_HOME`). Capacitor 8 mengompilasi bytecode Java 21; memakai JDK 17 akan gagal
dengan `invalid source release: 21`. Bila mesin hanya punya JDK lebih lama, plugin
foojay di `android/settings.gradle` bisa mengunduh toolchain 21, tetapi JVM Gradle
sendiri tetap harus 21.

## Build APK

```bash
npm install
npm run android:apk
```

Perintah itu menjalankan typecheck + build Vite, `cap sync android`, lalu
`assembleDebug`. Hasilnya:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

Untuk development di perangkat/emulator:

```bash
npm run dev            # server web
npx cap run android    # build + pasang ke perangkat (butuh adb)
```

Buka proyek native di Android Studio dengan `npm run android:open`.

## Struktur

```
src/                  UI & pipeline (sama dengan versi web)
src/lib/save.ts       jembatan ekspor: share sheet di Android, unduhan di web
capacitor.config.ts   appId com.gigastudio.app, webDir dist
android/              proyek native hasil `cap add android`
```

Proyek web sumber tetap di repo [giga-studio](https://github.com/gigafc2026/giga-studio).
Perubahan fitur sebaiknya dilakukan di sana lalu disalin ke sini (folder
`src/`, `public/`, `index.html`, `vite.config.ts`).

## Rilis Play Store

Build debug sudah ditandatangani dengan debug keystore dan **tidak bisa**
diunggah ke Play Store. Untuk rilis:

```bash
keytool -genkeypair -v -keystore giga-release.jks -alias giga \
  -keyalg RSA -keysize 2048 -validity 10000
```

Lalu tambahkan `signingConfigs` di `android/app/build.gradle`, isi
`android/keystore.properties` (jangan di-commit), dan jalankan
`./gradlew bundleRelease` untuk menghasilkan AAB. Naikkan `versionCode`/
`versionName` di `android/app/build.gradle` setiap rilis.

## Catatan & batasan

- APK dibangun dan diverifikasi secara build di mesin ini; **belum diuji di
  perangkat fisik atau emulator**.
- Ekspor video panjang mengubah blob menjadi base64 sebelum ditulis ke cache,
  sehingga klip sangat besar (ratusan MB) bisa kehabisan memori. Untuk video
  panjang, gunakan versi web.
- Aplikasi butuh internet saat pertama kali memakai AI (unduh model ±22–44 MB);
  setelah itu pemrosesan lokal. UI sendiri sudah ikut di dalam APK.
- Izin yang dipakai hanya `INTERNET`; tidak ada akses kamera/mikrofon karena
  berkas dipilih lewat pemilih sistem.
