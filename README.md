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
- **Edit audio.** Mode **Audio** menerima **MP3** dan **WAV**, menampilkan
  gelombang suara, dan menyediakan pengaturan **volume 0–200%** (hingga +6 dB),
  **fade in**, serta **fade out** yang bisa didengarkan langsung lewat pratinjau
  Web Audio. Hasil diekspor sebagai **WAV 16-bit lossless**.
- **Audio video ikut diolah.** Panel **Ekspor** di editor video punya bagian
  **Volume & fade** yang sama; nilai itu diterapkan ke audio asli saat ekspor MP4
  (WebCodecs) maupun saat fallback perekaman kanvas, dan ikut terdengar di
  pratinjau.
- **Artifact removal.** Tab **Bercak** membersihkan noda dan bintik dengan
  filter kekuatan 0–100, ukuran bercak Kecil/Sedang/Besar, dan deteksi tepi
  (Sobel) yang menjaga detail tetap tajam. Ada juga **sapuan manual**: kuas
  (0,5–8% sisi pendek) untuk menandai sendiri area bercak, kuas **Hapus** untuk
  membatalkan sebagian sapuan, dan tombol hapus semua. Sapuan mengikuti jari
  di layar sentuh dan tetap berlaku saat ekspor.
  Sama seperti versi web: pemrosesan berjalan di perangkat, tanpa server.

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
src/lib/audio.ts      volume + fade in/out, encode WAV, waveform peaks
src/components/AudioEditor.tsx  mode Audio: gelombang, volume, fade, ekspor WAV
capacitor.config.ts   appId com.gigastudio.app, webDir dist
android/              proyek native hasil `cap add android`
```

Proyek web sumber tetap di repo [giga-studio](https://github.com/gigafc2026/giga-studio).
Perubahan fitur sebaiknya dilakukan di sana lalu disalin ke sini (folder
`src/`, `public/`, `index.html`, `vite.config.ts`).

## Build rilis (signed)

Karena aplikasi ini privat, keystore rilis disimpan bersama repo di direktori
terpisah agar build rilis bisa direproduksi di mesin/agen mana pun:

```
android/signing/giga-release.jks     keystore (alias `giga`, RSA 2048, berlaku ~27 tahun)
android/signing/keystore.properties  storeFile + storePassword + keyAlias + keyPassword
```

```bash
npm run android:release
```

Hasilnya `android/app/build/outputs/apk/release/app-release.apk`. Gradle membaca
`android/signing/keystore.properties`; tanpa berkas itu `assembleRelease` tetap jalan
tetapi APK-nya tidak bertanda tangan. Verifikasi sertifikatnya dengan:

```bash
$ANDROID_HOME/build-tools/36.0.0/apksigner verify --print-certs \
  android/app/build/outputs/apk/release/app-release.apk
```

Folder `android/signing/` **sengaja** dikecualikan dari `.gitignore` (yang mengabaikan
`*.jks` dan `*.keystore`). Konsekuensinya: repo **wajib tetap privat** — siapa pun yang
bisa membaca repo bisa menandatangani pembaruan aplikasi. Simpan juga salinan folder
ini di tempat aman (password manager/vault); kehilangan keystore berarti aplikasi tidak
bisa diperbarui lagi. Bila repo pernah dibuat publik atau keystore bocor, buat keystore
baru, naikkan versi, dan rotasi.

Sertifikat rilis ini berbeda dari build debug maupun APK rilis 1.0–1.2, jadi **hapus**
aplikasi versi lama di perangkat sebelum memasang APK rilis. Untuk Play Store, keystore
ini menjadi kunci upload resmi — aktifkan Play App Signing saat unggah pertama.

Untuk Play Store jalankan `cd android && ./gradlew bundleRelease` (menghasilkan AAB).
Naikkan `versionCode`/`versionName` di `android/app/build.gradle` setiap rilis baru.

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
