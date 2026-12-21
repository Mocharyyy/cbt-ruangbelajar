import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Menahan siswa di halaman ujian sejauh yang diizinkan browser: layar penuh,
 * tombol kembali ditahan, dan alarm berbunyi jika siswa keluar.
 *
 * Browser tidak mengizinkan website mematikan tombol Home. iPhone juga tidak
 * mendukung layar penuh, jadi di sana hanya alarm dan peringatan yang aktif.
 */
export function useExamLock(active: boolean) {
  const [hasLeft, setHasLeft] = useState(false);
  const audio = useRef<{ context: AudioContext; volume: GainNode } | null>(
    null
  );

  /** Harus dipanggil dari klik siswa; tanpa itu browser menolak semuanya. */
  const enter = useCallback(() => {
    setHasLeft(false);

    try {
      if (!audio.current) audio.current = createSiren();
      audio.current.volume.gain.value = 0;
      audio.current.context.resume().catch(() => {});
    } catch {}

    if (!document.fullscreenElement) {
      document.documentElement
        .requestFullscreen?.({ navigationUI: 'hide' })
        .catch(() => {});
    }

    // Entri riwayat tambahan supaya tombol kembali tidak meninggalkan ujian.
    window.history.pushState(null, '', window.location.href);
  }, []);

  useEffect(() => {
    if (!active) return;

    let wakeLock: WakeLockSentinel | undefined;
    let stopped = false;
    // Layar yang mati sendiri akan terhitung keluar, jadi dijaga tetap menyala.
    const keepScreenOn = async () => {
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (stopped) lock.release();
        else wakeLock = lock;
      } catch {}
    };

    const soundAlarm = () => {
      setHasLeft(true);
      if (!audio.current) return;
      audio.current.volume.gain.value = 0.6;
      audio.current.context.resume().catch(() => {});
    };
    const onVisibility = () => {
      // Saat kembali, alarm dinyalakan lagi: iPhone membisukannya di latar.
      soundAlarm();
      if (!document.hidden) keepScreenOn();
    };
    const onFullscreen = () => {
      if (!document.fullscreenElement) soundAlarm();
    };
    const onBack = () => {
      window.history.pushState(null, '', window.location.href);
      soundAlarm();
    };
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();

    keepScreenOn();
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('popstate', onBack);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('popstate', onBack);
      window.removeEventListener('beforeunload', onUnload);
      wakeLock?.release().catch(() => {});
      audio.current?.context.close().catch(() => {});
      audio.current = null;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      setHasLeft(false);
    };
  }, [active]);

  return { hasLeft, enter };
}

/** Sirene dua nada yang terus berjalan tanpa suara sampai volumenya dinaikkan. */
function createSiren() {
  // Supaya alarm tetap terdengar di iPhone yang sedang mode senyap (iOS 17+).
  const session = (navigator as { audioSession?: { type: string } })
    .audioSession;
  if (session) session.type = 'playback';

  const context = new AudioContext();
  const volume = context.createGain();
  volume.gain.value = 0;
  volume.connect(context.destination);

  const tone = context.createOscillator();
  tone.type = 'square';
  tone.frequency.value = 900;
  tone.connect(volume);

  const sweep = context.createOscillator();
  sweep.type = 'square';
  sweep.frequency.value = 2;
  const depth = context.createGain();
  depth.gain.value = 250;
  sweep.connect(depth).connect(tone.frequency);

  tone.start();
  sweep.start();
  return { context, volume };
}
