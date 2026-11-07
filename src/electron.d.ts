export {};

/**
 * Jembatan desktop yang disuntikkan `electron/preload.cjs` di aplikasi Windows.
 * Di Android properti ini tidak ada, jadi setiap pemakaian harus memeriksa
 * `window.giga` lebih dulu. Repo Windows menimpa berkas ini lewat
 * `overrides/electron.d.ts` saat `npm run sync`.
 */

export type GigaDesktopFile = {
  path: string;
  name: string;
  mime: string;
  bytes: Uint8Array;
};

export type GigaDesktopSaveResult = {
  saved: boolean;
  path?: string;
  error?: string;
};

export type GigaFamilyDevice = {
  id: string;
  name: string;
  platform: string;
  lastSeen: number;
  online: boolean;
};

export type GigaFamilyEvent = {
  seq: number;
  at: number;
  deviceId: string;
  kind: string;
  payload: unknown;
};

export type GigaFamilyState = {
  configured: boolean;
  relayUrl: string;
  hasKey: boolean;
  devices: GigaFamilyDevice[];
  events: GigaFamilyEvent[];
  error: string | null;
};

export type GigaDesktopBridge = {
  saveFile(name: string, mime: string, bytes: Uint8Array): Promise<GigaDesktopSaveResult>;
  revealFile(path: string): Promise<void>;
  readFile(path: string): Promise<GigaDesktopFile | null>;
  appInfo(): Promise<{ version: string; electron: string; chrome: string }>;
  onOpenPath(callback: (path: string) => void): () => void;
  family: {
    snapshot(): Promise<GigaFamilyState>;
    configure(payload: { relayUrl: string; familyKey: string }): Promise<GigaFamilyState>;
    pairCode(): Promise<{ code: string; expiresAt: number }>;
    command(deviceId: string, action: string, args?: unknown): Promise<unknown>;
    onUpdate(callback: (state: GigaFamilyState) => void): () => void;
  };
};

declare global {
  interface Window {
    /** Hanya ada di aplikasi Windows (Electron). */
    giga?: GigaDesktopBridge;
  }
}
