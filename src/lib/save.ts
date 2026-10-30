import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { downloadBlob } from './editor';

export type SaveOutcome = {
  mode: 'download' | 'share';
  location?: string;
};

/**
 * Anchor downloads are ignored by the Android WebView, so on a native build the
 * finished file is written to the app cache and handed to the system share
 * sheet (Save to Files / Gallery / WhatsApp, ...).
 */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Gagal membaca berkas.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveMedia(blob: Blob, filename: string): Promise<SaveOutcome> {
  if (!isNativeApp()) {
    downloadBlob(blob, filename);
    return { mode: 'download' };
  }

  const data = await blobToBase64(blob);
  const written = await Filesystem.writeFile({
    path: `giga-studio/${filename}`,
    data,
    directory: Directory.Cache,
    recursive: true,
  });

  try {
    await Share.share({
      title: filename,
      dialogTitle: 'Simpan atau bagikan',
      files: [written.uri],
    });
  } catch {
    // The sheet can be dismissed; the file is already cached either way.
  }

  return { mode: 'share', location: written.uri };
}
