/**
 * Penilaian ujian. Skor selalu dihitung di sini dari kunci di bank soal,
 * tidak pernah diambil dari browser siswa.
 */

const upper = (value) => String(value ?? '').trim().toUpperCase();
const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseJson(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

const isTrue = (value) =>
  typeof value === 'boolean' ? value : ['B', 'BENAR', 'TRUE'].includes(upper(value));

/** Opsi/pernyataan yang benar-benar diisi admin (teks atau gambar). */
function isOptionFilled(question, label) {
  const opt = label.toLowerCase();
  return [question[`opsi_${opt}`], question[`opsi_${opt}_img`]].some(
    (value) => String(value ?? '').trim() !== ''
  );
}

function toKeyList(rawKey) {
  const key = parseJson(rawKey);
  const list = Array.isArray(key) ? key : String(rawKey).split(',');
  return [...new Set(list.map(upper).filter(Boolean))];
}

function toTrueFalseKey(rawKey) {
  const key = parseJson(rawKey);
  const entries = isPlainObject(key)
    ? Object.entries(key)
    : String(rawKey).split(',').map((value, idx) => [String.fromCharCode(65 + idx), value]);
  return new Map(entries.map(([label, value]) => [upper(label), isTrue(value)]));
}

/** Nilai satu soal, 0 sampai 1. */
function scoreQuestion(question, answer) {
  const rawKey = question.kunci_jawaban;
  if (answer === undefined || answer === null || rawKey === undefined || rawKey === null) return 0;

  const type = String(question.tipe_soal || 'single').toLowerCase();

  if (type === 'multiple' || type === 'multiple_choice') {
    const keys = toKeyList(rawKey);
    if (keys.length === 0 || !Array.isArray(answer)) return 0;
    const picked = [...new Set(answer.map(upper))];
    const correct = picked.filter((label) => keys.includes(label)).length;
    return Math.max(0, (correct - (picked.length - correct)) / keys.length);
  }

  if (type === 'true_false' || type === 'tf' || type === 'kategori') {
    if (!isPlainObject(answer)) return 0;
    // Form admin selalu menyimpan 4 kunci; pernyataan kosong tidak dinilai.
    const keys = [...toTrueFalseKey(rawKey)].filter(([label]) => isOptionFilled(question, label));
    if (keys.length === 0) return 0;
    const picked = new Map(Object.entries(answer).map(([label, value]) => [upper(label), Boolean(value)]));
    return keys.filter(([label, value]) => picked.get(label) === value).length / keys.length;
  }

  const key = parseJson(rawKey);
  return upper(answer) !== '' && upper(answer) === upper(typeof key === 'string' ? key : rawKey) ? 1 : 0;
}

/**
 * @param questions baris tabel questions untuk satu ujian
 * @param answers   { [question_id]: jawaban }
 * @returns skor 0-100 dan pembahasan per soal. Soal kosong bernilai 0.
 */
function scoreExam(questions, answers) {
  const review = {};
  let total = 0;
  for (const question of questions) {
    const ratio = scoreQuestion(question, answers[question.id]);
    total += ratio;
    review[question.id] = { kunci_jawaban: question.kunci_jawaban, ratio };
  }
  return {
    score: questions.length > 0 ? Math.round((total / questions.length) * 100) : 0,
    review
  };
}

/** Mengubah baris student_answers menjadi { [question_id]: jawaban }. */
function answersFromRows(rows) {
  return Object.fromEntries(
    rows.map(({ question_id, jawaban_terpilih: value }) => [
      question_id,
      /^\s*[[{]/.test(value ?? '') ? parseJson(value) : value
    ])
  );
}

module.exports = { answersFromRows, isPlainObject, scoreExam, scoreQuestion };
