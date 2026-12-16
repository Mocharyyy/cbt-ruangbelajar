/**
 * Pengelompokan dan pengacakan soal ujian.
 *
 * Soal yang memakai bacaan yang sama menjadi satu kelompok. Yang diacak adalah
 * urutan kelompoknya; urutan soal di dalam kelompok tetap seperti di bank soal.
 * Objek soal dipindahkan utuh, jadi opsi dan kunci jawaban selalu ikut soalnya.
 */

export interface GroupableQuestion {
  id?: number | string;
  exam_id?: number | string;
  soal?: string | null;
  image_url?: string | null;
  /** Nama kelompok yang diisi admin. Kosong = dikelompokkan otomatis. */
  kelompok_bacaan?: string | null;
}

/** Teks soal sepanjang ini dianggap memuat bacaan baru. */
const MIN_PASSAGE_LENGTH = 300;

const hasText = (value: unknown) => String(value ?? '').trim() !== '';

/**
 * Aturan pengelompokan:
 * 1. Soal dengan nama `kelompok_bacaan` yang sama selalu satu kelompok.
 * 2. Tanpa nama, khusus Bahasa Indonesia: soal yang tidak membawa bacaan
 *    sendiri (gambar atau teks panjang) ikut kelompok soal sebelumnya.
 * 3. Selain itu, soal berdiri sendiri.
 */
export function groupQuestions<T extends GroupableQuestion>(
  questions: readonly T[]
): T[][] {
  const groups: T[][] = [];
  const named = new Map<string, T[]>();
  let previous: T[] | undefined;

  for (const q of questions) {
    const name = String(q.kelompok_bacaan ?? '').trim().toLowerCase();
    let group: T[] | undefined;

    if (name) {
      group = named.get(name);
    } else if (
      String(q.exam_id ?? '').toLowerCase().includes('bindo') &&
      !hasText(q.image_url) &&
      String(q.soal ?? '').trim().length < MIN_PASSAGE_LENGTH
    ) {
      group = previous;
    }

    if (!group) {
      group = [];
      groups.push(group);
      if (name) named.set(name, group);
    }
    group.push(q);
    previous = group;
  }

  return groups;
}

/**
 * Fisher-Yates shuffle (versi Durstenfeld), O(n).
 * Setiap permutasi punya peluang yang sama. Array asli tidak diubah.
 */
export function fisherYatesShuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Mengacak kelompok soal sekali per sesi. Urutan ID disimpan di localStorage
 * supaya nomor soal tidak berubah ketika halaman di-refresh.
 */
export function getShuffledGroups<T extends GroupableQuestion>(
  questions: readonly T[],
  orderKey: string
): T[][] {
  const groups = groupQuestions(questions);
  if (groups.length === 0) return [];

  const toIds = (list: T[][]) => list.flat().map((q) => String(q.id));

  try {
    const parsed = JSON.parse(localStorage.getItem(orderKey) || '[]');
    if (Array.isArray(parsed) && parsed.length === questions.length) {
      const savedIds = parsed.map(String);
      const position = new Map(savedIds.map((id, idx) => [id, idx]));
      const restored = [...groups].sort(
        (a, b) =>
          (position.get(String(a[0].id)) ?? -1) -
          (position.get(String(b[0].id)) ?? -1)
      );
      // Tidak cocok jika soal atau kelompoknya sudah diubah admin.
      if (toIds(restored).join() === savedIds.join()) return restored;
    }
  } catch {}

  const shuffled = fisherYatesShuffle(groups);
  try {
    localStorage.setItem(orderKey, JSON.stringify(toIds(shuffled)));
  } catch {}
  return shuffled;
}
