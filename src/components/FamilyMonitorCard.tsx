import { useCallback, useEffect, useState } from 'react';
import { Badge, Button } from './ui';
import { familyLink, familyLinkSupported, type FamilyStatus } from '../lib/family';

/**
 * Tab "Tentang" versi singkat: satu-satunya tempat di aplikasi anak yang
 * menjelaskan pemantauan, apa yang dibagikan, dan cara mematikannya.
 *
 * Sengaja tidak menyembunyikan apa pun: pengguna perangkat bisa membaca daftar
 * ini, melihat status, dan memutuskan hubungan ke aplikasi orang tua sendiri.
 */
export default function FamilyMonitorCard() {
  const [status, setStatus] = useState<FamilyStatus | null>(null);
  const [disclosure, setDisclosure] = useState<string[]>([]);
  const [relay, setRelay] = useState('');
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!familyLink) return;
    const [next, info] = await Promise.all([familyLink.status(), familyLink.disclosure()]);
    setStatus(next);
    setDisclosure(info.items);
    setRelay((current) => current || next.relayUrl);
    setDeviceName((current) => current || next.deviceName);
  }, []);

  useEffect(() => {
    if (!familyLinkSupported) return;
    void refresh().catch((error: unknown) => setMessage(String(error)));
  }, [refresh]);

  if (!familyLinkSupported) return null;

  const run = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      setMessage(success);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const linked = status?.linked ?? false;
  const monitoring = status?.monitoringEnabled ?? false;

  return (
    <section className="mx-auto mb-4 w-full max-w-[1520px] px-4">
      <div className="rounded-2xl border border-white/8 bg-white/2 p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-[13px] font-semibold tracking-wide text-slate-100">
            Pemantauan Keluarga
          </h2>
          <Badge tone={monitoring ? 'mint' : 'neutral'}>
            {monitoring ? 'Aktif' : linked ? 'Terhubung, tidak aktif' : 'Belum terhubung'}
          </Badge>
          {status?.usageAccess ? <Badge tone="neutral">Akses pemakaian</Badge> : null}
          {status?.adminActive ? <Badge tone="neutral">Admin perangkat</Badge> : null}
        </div>

        <p className="text-[11.5px] leading-relaxed text-slate-400">
          Perangkat ini bisa dihubungkan ke aplikasi orang tua. Tidak ada yang berjalan diam-diam:
          selama aktif, notifikasi tetap “Pemantauan keluarga aktif” akan selalu tampil, dan Anda
          bisa mematikannya kapan saja di sini.
        </p>

        {disclosure.length > 0 ? (
          <ul className="mt-2 grid gap-1 text-[11.5px] text-slate-400 sm:grid-cols-2">
            {disclosure.map((item) => (
              <li key={item} className="flex gap-1.5">
                <span className="text-brand-300">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {!linked ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_140px_auto]">
            <input
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[12px] text-slate-100 outline-none focus:border-brand-400"
              placeholder="Alamat relay, mis. http://192.168.1.10:8788"
              value={relay}
              onChange={(event) => setRelay(event.target.value)}
              autoComplete="off"
            />
            <input
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[12px] tracking-[0.2em] text-slate-100 outline-none focus:border-brand-400"
              placeholder="Kode 6 angka"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            />
            <input
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[12px] text-slate-100 outline-none focus:border-brand-400"
              placeholder="Nama perangkat"
              value={deviceName}
              onChange={(event) => setDeviceName(event.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={busy || code.length !== 6 || !relay}
              onClick={() =>
                void run(
                  () => familyLink!.pair({ relayUrl: relay, code, deviceName: deviceName || 'Perangkat anak' }),
                  'Terhubung ke aplikasi orang tua.',
                )
              }
            >
              Hubungkan
            </Button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  async () => {
                    await familyLink!.requestAccess();
                    await familyLink!.setMonitoring({ enabled: !monitoring });
                  },
                  monitoring ? 'Pemantauan dimatikan.' : 'Pemantauan aktif — notifikasi tetap tampil.',
                )
              }
            >
              {monitoring ? 'Matikan pemantauan' : 'Aktifkan pemantauan'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => familyLink!.openUsageSettings(), 'Beri izin akses pemakaian di Pengaturan.')}
            >
              Izin akses pemakaian
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => familyLink!.openAdminSettings(), 'Aktifkan admin perangkat di layar sistem.')}
            >
              Izin kunci layar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await familyLink!.setMonitoring({ enabled: false });
                  await familyLink!.unpair();
                }, 'Hubungan ke aplikasi orang tua diputus.')
              }
            >
              Putuskan
            </Button>
          </div>
        )}

        {message ? <p className="mt-2 text-[11.5px] text-slate-300">{message}</p> : null}
      </div>
    </section>
  );
}
