import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Jembatan ke plugin native `FamilyLink` (perangkat anak). Semua kemampuan di
 * sini butuh persetujuan yang terlihat: izin lokasi/notifikasi lewat dialog
 * sistem, akses pemakaian lewat Pengaturan Android, dan admin perangkat lewat
 * layar konfirmasi sistem.
 */

export type FamilyStatus = {
  linked: boolean;
  monitoringEnabled: boolean;
  deviceName: string;
  relayUrl: string;
  adminActive: boolean;
  usageAccess: boolean;
  locationPermission: boolean;
};

type FamilyAccess = {
  location: boolean;
  notifications: boolean;
  usageAccess: boolean;
  adminActive: boolean;
};

type FamilyLinkPlugin = {
  status(): Promise<FamilyStatus>;
  disclosure(): Promise<{ items: string[] }>;
  requestAccess(): Promise<FamilyAccess>;
  pair(options: { relayUrl: string; code: string; deviceName: string }): Promise<{
    linked: boolean;
    deviceId: string;
  }>;
  setMonitoring(options: { enabled: boolean }): Promise<{ monitoringEnabled: boolean }>;
  unpair(): Promise<void>;
  openUsageSettings(): Promise<void>;
  openAdminSettings(): Promise<void>;
};

const plugin = registerPlugin<FamilyLinkPlugin>('FamilyLink');

/** Hanya Android yang punya agen pemantauan; Windows memakai jendela master. */
export const familyLinkSupported =
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const familyLink: FamilyLinkPlugin | null = familyLinkSupported ? plugin : null;
