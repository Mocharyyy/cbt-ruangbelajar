'use client';

import { useEffect, useMemo, useRef, useState, Suspense, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { getShuffledGroups } from '../lib/questionGroups';

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'https://139.190.107.150.sslip.io'
).replace(/\/+$/, '');

function resolveAssetUrl(url: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** Opsi/pernyataan yang benar-benar diisi admin (teks atau gambar). */
function isOptionFilled(q: any, label: string): boolean {
  const opt = label.trim().toLowerCase();
  return [q[`opsi_${opt}`], q[`opsi_${opt}_img`]].some(
    (v) => v && String(v).trim() !== ''
  );
}

function ExamContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const examId =
    searchParams.get('exam_id') || searchParams.get('examId') || 'sd_bindo';
  const [showDiscussionModal, setShowDiscussionModal] = useState(false);

  const [currentUserId, setCurrentUserId] = useState<string>('guest');
  const [studentExamId, setStudentExamId] = useState<string>('');
  const [startError, setStartError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [completedScore, setCompletedScore] = useState<number | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  const [isExamStarted, setIsExamStarted] = useState(false);
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const hasAutoSubmitted = useRef(false);
  const [loading, setLoading] = useState(true);

  const [isExamFinished, setIsExamFinished] = useState(false);

  // Soal sesuai urutan dari API; `questionGroups` sudah diacak per kelompok.
  const [rawQuestions, setRawQuestions] = useState<any[]>([]);
  const [questionGroups, setQuestionGroups] = useState<any[][]>([]);
  const questions = useMemo(() => questionGroups.flat(), [questionGroups]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<{ [key: number]: any }>({});
  const [timeLeft, setTimeLeft] = useState(90 * 60);

  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isResultModalOpen, setIsResultModalOpen] = useState(false);
  const [examResultData, setExamResultData] = useState<{
    score: number;
    status: string;
    hasCalculated: boolean;
  }>({
    score: 0,
    status: 'Rendah',
    hasCalculated: false,
  });

  const callExamLifecycleApi = async (
    action: 'start' | 'answer' | 'finish',
    payload: Record<string, any>
  ) => {
    const endpointMap = {
      start: `${API_BASE_URL}/api/student/start-exam`,
      answer: `${API_BASE_URL}/api/student/answer`,
      finish: `${API_BASE_URL}/api/exam/finish`,
    };

    const res = await fetch(endpointMap[action], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });

    const rawText = await res.text();
    try {
      return rawText ? JSON.parse(rawText) : {};
    } catch {
      return { success: false, message: 'Respons server tidak valid' };
    }
  };

  useEffect(() => {
    try {
      const savedUser =
        localStorage.getItem('studentUser') || localStorage.getItem('user');
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        const uid = String(parsed.id || parsed.user_id || 'guest');
        setCurrentUserId(uid);
      } else {
        const fallbackId = localStorage.getItem('user_id') || 'guest';
        setCurrentUserId(fallbackId);
        // Ujian hanya bisa diakses setelah masuk dengan token.
        if (fallbackId === 'guest') router.replace('/');
      }
    } catch {
      router.replace('/');
    }
  }, [router]);

  useEffect(() => {
    setIsExamFinished(false);
    setIsResultModalOpen(false);
    setAnswers({});
    setExamResultData({
      score: 0,
      status: 'Rendah',
      hasCalculated: false,
    });

    if (currentUserId === 'guest') return;

    callExamLifecycleApi('start', {
      user_id: Number(currentUserId) || currentUserId,
      exam_id: examId,
    })
      .then((data) => {
        if (data.is_completed) {
          setCompletedScore(Number(data.final_score) || 0);
        } else if (data.student_exam_id) {
          setStudentExamId(String(data.student_exam_id));
        } else {
          setStartError(data.message || 'Sesi ujian tidak dapat dibuat.');
        }
      })
      .catch((err) => {
        console.error('Gagal memulai sesi ujian:', err);
        setStartError('Tidak dapat terhubung ke server.');
      })
      .finally(() => {
        setIsInitializing(false);
      });
  }, [currentUserId, examId]);

  const activeSessionId = studentExamId || 'pending';
  const timerKey = `cbt_timer_${currentUserId}_${examId}_${activeSessionId}`;
  const orderKey = `cbt_order_${currentUserId}_${examId}_${activeSessionId}`;
  const answersKey = `cbt_answers_${currentUserId}_${examId}_${activeSessionId}`;
  const scoreKey = `cbt_score_${currentUserId}_${examId}_${activeSessionId}`;

  useEffect(() => {
    if (isInitializing || !studentExamId || isExamFinished) return;

    if (typeof window !== 'undefined') {
      const savedTime = localStorage.getItem(timerKey);
      if (
        savedTime !== null &&
        !Number.isNaN(Number(savedTime)) &&
        Number(savedTime) > 0
      ) {
        setTimeLeft(Number(savedTime));
      }
    }
  }, [isInitializing, studentExamId, isExamFinished, timerKey]);

  useEffect(() => {
    if (!examId) return;

    setLoading(true);
    fetch(
      `${API_BASE_URL}/api/questions?exam_id=${encodeURIComponent(examId)}`,
      { cache: 'no-store' }
    )
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.data)) {
          setRawQuestions(data.data);
        } else if (data.success && Array.isArray(data.questions)) {
          setRawQuestions(data.questions);
        } else if (Array.isArray(data)) {
          setRawQuestions(data);
        } else {
          setRawQuestions([]);
        }
      })
      .catch((err) => {
        console.error('Error fetching exam questions:', err);
        setRawQuestions([]);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [examId]);

  // ID sesi dari server belum diterima.
  const isSessionPending = !studentExamId;

  useEffect(() => {
    if (isInitializing || isSessionPending) return;
    setQuestionGroups(getShuffledGroups(rawQuestions, orderKey));
  }, [rawQuestions, isInitializing, isSessionPending, orderKey]);

  // Pulihkan jawaban setelah refresh supaya tetap ikut dinilai.
  useEffect(() => {
    if (isInitializing || isSessionPending || currentUserId === 'guest') return;
    try {
      const saved = JSON.parse(localStorage.getItem(answersKey) || '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        setAnswers(saved);
      }
    } catch {}
  }, [isInitializing, isSessionPending, currentUserId, answersKey]);

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600)
      .toString()
      .padStart(2, '0');
    const m = Math.floor((seconds % 3600) / 60)
      .toString()
      .padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  const updateAnswer = (questionId: number, answerValue: any) => {
    if (isExamFinished || isSubmitting || timeLeft <= 0) return;
    const updatedAnswers = { ...answers, [questionId]: answerValue };
    setAnswers(updatedAnswers);
    if (currentUserId !== 'guest') {
      try {
        localStorage.setItem(answersKey, JSON.stringify(updatedAnswers));
      } catch {}
    }
    saveAnswerToDB(questionId, answerValue);
  };

  const saveAnswerToDB = async (questionId: number, answerValue: any) => {
    if (isExamFinished || currentUserId === 'guest') return;
    const numericSessionId = Number(studentExamId);
    if (!numericSessionId) return;

    try {
      await callExamLifecycleApi('answer', {
        student_exam_id: numericSessionId,
        question_id: questionId,
        jawaban: answerValue,
      });
    } catch (err) {
      console.error('Gagal menyimpan jawaban ke DB:', err);
    }
  };

  const getQuestionScoreRatio = useCallback((q: any, userAns: any) => {
    if (userAns === undefined || userAns === null) return 0;
    let key = q.kunci_jawaban;
    if (key === undefined || key === null) return 0;

    const tipe = (q.tipe_soal || 'single').toLowerCase();

    if (
      tipe === 'single' ||
      tipe === 'single_choice' ||
      tipe === 'pilihan_ganda'
    ) {
      if (typeof key === 'string') {
        try {
          const parsed = JSON.parse(key);
          if (typeof parsed === 'string') key = parsed;
        } catch {}
      }
      return String(userAns).trim().toUpperCase() ===
        String(key).trim().toUpperCase()
        ? 1
        : 0;
    }

    if (tipe === 'multiple' || tipe === 'multiple_choice') {
      let keyArr: string[] = [];
      if (Array.isArray(key)) {
        keyArr = key.map((k: any) => String(k).trim().toUpperCase());
      } else if (typeof key === 'string') {
        try {
          const parsed = JSON.parse(key);
          keyArr = Array.isArray(parsed)
            ? parsed.map((k: any) => String(k).trim().toUpperCase())
            : key.split(',').map((k: any) => k.trim().toUpperCase());
        } catch {
          keyArr = key.split(',').map((k: any) => k.trim().toUpperCase());
        }
      }

      const userArr = Array.isArray(userAns)
        ? userAns.map((u: any) => String(u).trim().toUpperCase())
        : [];

      if (keyArr.length === 0) return 0;

      let correctMatches = 0;
      let falseSelections = 0;

      userArr.forEach((u) => {
        if (keyArr.includes(u)) correctMatches++;
        else falseSelections++;
      });

      const score = (correctMatches - falseSelections) / keyArr.length;
      return score > 0 ? score : 0;
    }

    if (tipe === 'true_false' || tipe === 'tf' || tipe === 'kategori') {
      const keyObj: { [key: string]: boolean } = {};
      if (typeof key === 'object' && key !== null && !Array.isArray(key)) {
        Object.keys(key).forEach((k) => {
          const val = key[k];
          keyObj[k.trim().toUpperCase()] =
            typeof val === 'boolean'
              ? val
              : String(val).toUpperCase() === 'B' ||
                String(val).toUpperCase() === 'BENAR' ||
                String(val) === 'true';
        });
      } else if (typeof key === 'string') {
        try {
          const parsed = JSON.parse(key);
          if (typeof parsed === 'object' && parsed !== null) {
            Object.keys(parsed).forEach((k) => {
              const val = parsed[k];
              keyObj[k.trim().toUpperCase()] =
                typeof val === 'boolean'
                  ? val
                  : String(val).toUpperCase() === 'B' ||
                    String(val).toUpperCase() === 'BENAR' ||
                    String(val) === 'true';
            });
          }
        } catch {
          const parts = key.split(',').map((v) => v.trim().toUpperCase());
          parts.forEach((p, idx) => {
            const labelChar = String.fromCharCode(65 + idx);
            keyObj[labelChar] = p === 'B' || p === 'BENAR' || p === 'TRUE';
          });
        }
      }

      const userObj =
        typeof userAns === 'object' &&
        userAns !== null &&
        !Array.isArray(userAns)
          ? userAns
          : {};
      // Form admin selalu menyimpan 4 kunci; baris yang pernyataannya kosong
      // tidak tampil ke siswa, jadi tidak ikut dinilai.
      const keyKeys = Object.keys(keyObj).filter((k) => isOptionFilled(q, k));

      if (keyKeys.length === 0) return 0;

      let correctRows = 0;
      for (const k of keyKeys) {
        let matchedUserVal: boolean | undefined = undefined;
        for (const uk of Object.keys(userObj)) {
          if (uk.trim().toUpperCase() === k) {
            matchedUserVal = Boolean(userObj[uk]);
            break;
          }
        }
        if (matchedUserVal !== undefined && matchedUserVal === keyObj[k]) {
          correctRows++;
        }
      }

      return correctRows / keyKeys.length;
    }

    return String(userAns).trim().toUpperCase() ===
      String(key).trim().toUpperCase()
      ? 1
      : 0;
  }, []);

  const computeTotalScoreFromAnswers = useCallback(
    (ansMap: { [key: number]: any }) => {
      if (questions.length === 0) return 0;
      let totalEarnedScore = 0;
      questions.forEach((q: any) => {
        const userAns = ansMap[q.id];
        totalEarnedScore += getQuestionScoreRatio(q, userAns);
      });
      return Math.round((totalEarnedScore / questions.length) * 100);
    },
    [questions, getQuestionScoreRatio]
  );

  const checkIsCorrect = (q: any, userAns: any) => {
    return getQuestionScoreRatio(q, userAns) >= 0.99;
  };

  const getCorrectKeyString = (q: any) => {
    const key = q.kunci_jawaban;
    if (key === undefined || key === null) return '-';
    if (typeof key === 'string') {
      try {
        const parsed = JSON.parse(key);
        if (typeof parsed === 'string') return parsed;
        if (Array.isArray(parsed)) return parsed.join(', ');
        if (typeof parsed === 'object' && parsed !== null) {
          return Object.entries(parsed)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ');
        }
      } catch {}
      const tipe = (q.tipe_soal || '').toLowerCase();
      if (tipe === 'true_false' || tipe === 'tf' || tipe === 'kategori') {
        return key
          .split(',')
          .map((v: string, idx: number) => ({
            label: String.fromCharCode(65 + idx),
            isTrue: ['B', 'BENAR', 'TRUE'].includes(v.trim().toUpperCase()),
          }))
          .filter(({ label }: { label: string }) => isOptionFilled(q, label))
          .map(
            ({ label, isTrue }: { label: string; isTrue: boolean }) =>
              `${label}: ${isTrue ? 'Benar' : 'Salah'}`
          )
          .join(', ');
      }
      return key;
    }
    if (Array.isArray(key)) return key.join(', ');
    if (typeof key === 'object' && key !== null) {
      return Object.entries(key)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
    }
    return String(key);
  };

  const handleOpenResultModal = () => {
    if (!isExamFinished) return;
    if (examResultData.hasCalculated) {
      setIsResultModalOpen(true);
      return;
    }
    const computed = computeTotalScoreFromAnswers(answers);
    localStorage.setItem(scoreKey, String(computed));
    setExamResultData({
      score: computed,
      status: computed >= 80 ? 'Tinggi' : computed >= 60 ? 'Sedang' : 'Rendah',
      hasCalculated: true,
    });
    setIsResultModalOpen(true);
  };

  const handleFinishExam = async () => {
    if (isSubmitting || isExamFinished) return;
    setIsSubmitting(true);
    setSubmitError('');

    try {
      const calculatedScore = computeTotalScoreFromAnswers(answers);
      const totalTimeSpent = 90 * 60 - timeLeft;

      const data = await callExamLifecycleApi('finish', {
        student_exam_id: Number(studentExamId),
        final_score: calculatedScore,
        duration: totalTimeSpent > 0 ? totalTimeSpent : 0,
        answers: answers,
      });

      // Kunci jawaban baru ditampilkan setelah nilai benar-benar tersimpan.
      if (!data.success && !data.is_completed) {
        throw new Error(data.message || 'Respons server tidak valid');
      }

      // Jika ujian sudah pernah selesai, nilai pertama di server yang berlaku.
      const finalScore = data.is_completed
        ? Number(data.final_score) || 0
        : calculatedScore;

      setIsExamFinished(true);
      localStorage.setItem(scoreKey, String(finalScore));
      setExamResultData({
        score: finalScore,
        status:
          finalScore >= 80 ? 'Tinggi' : finalScore >= 60 ? 'Sedang' : 'Rendah',
        hasCalculated: true,
      });
      setIsResultModalOpen(true);
    } catch (error) {
      console.error('Error saat menyelesaikan ujian:', error);
      setSubmitError(
        'Hasil ujian belum tersimpan. Periksa koneksi internet, lalu kirim ulang. Jawaban Anda masih aman di perangkat ini.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (
      !isExamStarted ||
      isExamFinished ||
      isResultModalOpen ||
      isInitializing
    )
      return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        const nextTime = prev - 1;
        localStorage.setItem(timerKey, String(nextTime));
        return nextTime;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [
    isExamStarted,
    isExamFinished,
    isResultModalOpen,
    isInitializing,
    timerKey,
  ]);

  // Waktu habis: kumpulkan otomatis. Dipisah dari interval di atas supaya
  // handleFinishExam memakai jawaban terbaru, bukan jawaban saat ujian dimulai.
  useEffect(() => {
    if (
      !isExamStarted ||
      isExamFinished ||
      timeLeft > 0 ||
      questions.length === 0 ||
      hasAutoSubmitted.current
    )
      return;
    hasAutoSubmitted.current = true;
    setIsConfirmModalOpen(false);
    handleFinishExam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExamStarted, isExamFinished, timeLeft, questions]);

  if (completedScore !== null || startError) {
    return (
      <div className="min-h-screen bg-[#eaf7f7] flex flex-col items-center justify-center p-6 text-center font-sans">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
          <h1 className="text-xl font-extrabold text-[#2a3038] mb-2">
            {startError ? 'Ujian Belum Bisa Dibuka' : 'Ujian Sudah Selesai'}
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            {startError ||
              'Setiap ujian hanya dapat dikerjakan 1 kali. Nilai Anda sudah tersimpan dan tidak dapat diubah.'}
          </p>
          {completedScore !== null && (
            <p className="text-5xl font-extrabold text-[#327ca6] mb-6">
              {completedScore}
            </p>
          )}
          <div className="flex gap-3">
            {startError && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 py-3 bg-[#40b159] text-white font-bold rounded-full cursor-pointer"
              >
                Coba Lagi
              </button>
            )}
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="flex-1 py-3 text-[#40b159] border-2 border-[#40b159] font-bold rounded-full cursor-pointer"
            >
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading || isInitializing || isSessionPending) {
    return (
      <div className="min-h-screen bg-[#eaf7f7] flex items-center justify-center">
        <p className="font-bold text-[#40b159] animate-pulse text-lg">
          Memuat Sesi Ujian...
        </p>
      </div>
    );
  }

  if (!isExamStarted) {
    return (
      <div className="min-h-screen bg-[#eaf7f7] flex flex-col items-center justify-center p-4 font-sans">
        <h1 className="text-2xl md:text-3xl font-extrabold text-[#2a3038] mb-6 text-center tracking-wide">
          PETUNJUK PENGERJAAN SOAL CBT
        </h1>

        <div className="max-w-3xl w-full bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 md:p-8 text-slate-700 leading-relaxed text-sm md:text-base mb-8">
          <ol className="list-decimal list-inside space-y-3">
            <li>
              Setiap paket soal terdiri atas <b>{questions.length} soal</b> yang
              wajib dikerjakan dengan cermat.
            </li>
            <li>Bacalah soal dengan saksama sebelum menjawab.</li>
            <li>
              Klik tombol <b>Berikutnya</b> atau <b>Sebelumnya</b> untuk navigasi
              soal.
            </li>
            <li>
              Kunci jawaban dan pembahasan muncul setelah Anda mengakhiri ujian.
            </li>
            <li>
              Ujian hanya dapat dikerjakan <b>1 kali</b>. Setelah selesai, nilai
              tidak dapat diubah.
            </li>
          </ol>
        </div>

        <div className="flex items-center justify-center gap-4 w-full max-w-xl">
          <button
            onClick={() => setIsExamStarted(true)}
            className="flex-1 py-3.5 px-6 bg-[#40b159] hover:bg-[#369a4c] text-white font-bold rounded-full transition shadow-md text-center cursor-pointer"
          >
            Mulai Mengerjakan
          </button>
          <button
            onClick={() => router.push('/dashboard')}
            className="flex-1 py-3.5 px-6 bg-white hover:bg-slate-50 text-[#40b159] border-2 border-[#40b159] font-bold rounded-full transition shadow-sm text-center cursor-pointer"
          >
            Kembali
          </button>
        </div>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div className="min-h-screen bg-[#eaf7f7] flex flex-col items-center justify-center p-6 text-center">
        <h2 className="text-xl font-bold text-red-600 mb-2">Belum Ada Soal</h2>
        <p className="text-sm text-slate-500 mb-4">
          Soal untuk paket ({examId}) belum diinput oleh Admin.
        </p>
        <button
          onClick={() => router.push('/dashboard')}
          className="px-6 py-2.5 bg-[#40b159] text-white font-bold rounded-full text-sm cursor-pointer"
        >
          Kembali ke Dashboard
        </button>
      </div>
    );
  }

  const currentQ = questions[currentIndex];
  const currentAns = answers[currentQ.id];

  const currentGroup =
    questionGroups.find((group) => group.includes(currentQ)) || [];
  const groupStartIndex = questions.indexOf(currentGroup[0]);

  const tipeSoal = (currentQ.tipe_soal || 'single').toLowerCase();
  const questionText = currentQ.soal || '';

  const optionsList = [
    { label: 'A', text: currentQ.opsi_a, img: currentQ.opsi_a_img },
    { label: 'B', text: currentQ.opsi_b, img: currentQ.opsi_b_img },
    { label: 'C', text: currentQ.opsi_c, img: currentQ.opsi_c_img },
    { label: 'D', text: currentQ.opsi_d, img: currentQ.opsi_d_img },
    { label: 'E', text: currentQ.opsi_e, img: currentQ.opsi_e_img },
  ].filter(
    (opt) =>
      (opt.text && String(opt.text).trim() !== '') ||
      (opt.img && String(opt.img).trim() !== '')
  );

  const handleSingleChoice = (label: string) => {
    if (isExamFinished) return;
    updateAnswer(currentQ.id, label);
  };

  const handleMultipleChoice = (label: string) => {
    if (isExamFinished) return;
    const normalizedLabel = String(label).trim().toUpperCase();
    const list = Array.isArray(currentAns)
      ? currentAns.map((a: any) => String(a).trim().toUpperCase())
      : [];
    const isChecked = list.includes(normalizedLabel);
    const next = isChecked
      ? list.filter((a: string) => a !== normalizedLabel)
      : [...list, normalizedLabel];
    updateAnswer(currentQ.id, next);
  };

  const handleTrueFalse = (optLabel: string, isTrue: boolean) => {
    if (isExamFinished) return;
    const prevObj =
      typeof currentAns === 'object' &&
      currentAns !== null &&
      !Array.isArray(currentAns)
        ? (currentAns as { [key: string]: boolean })
        : {};
    const nextObj = { ...prevObj, [optLabel]: isTrue };
    updateAnswer(currentQ.id, nextObj);
  };

  const currentQuestionCorrect =
    isExamFinished && checkIsCorrect(currentQ, currentAns);

  return (
    <div className="min-h-screen bg-[#eaf7f7] flex flex-col font-sans">
      <header className="pt-6 pb-2 px-4 flex flex-col items-center justify-center">
        <h1 className="text-lg md:text-xl font-bold text-[#327ca6] mb-1 text-center">
          Paket Ujian CBT - Ruang Belajar
        </h1>
        <div
          className={`font-extrabold text-lg md:text-xl mb-4 tracking-wider ${
            isExamFinished ? 'text-gray-400' : 'text-red-500'
          }`}
        >
          {isExamFinished
            ? 'Ujian Telah Selesai (Waktu Berhenti)'
            : formatTime(timeLeft)}
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowQuestionModal(true)}
            className="flex items-center gap-2 bg-[#52b765] hover:bg-[#439e54] text-white font-bold px-6 py-2.5 rounded-full text-sm shadow-sm transition cursor-pointer"
          >
            Daftar Soal
          </button>

          {!isExamFinished ? (
            <button
              type="button"
              onClick={() => setIsConfirmModalOpen(true)}
              className="bg-white border-2 border-rose-500 text-rose-500 hover:bg-rose-50 font-bold px-6 py-2.5 rounded-full text-sm transition cursor-pointer"
            >
              Akhiri Ujian
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenResultModal}
              className="bg-white border-2 border-sky-500 text-sky-500 hover:bg-sky-50 font-bold px-6 py-2.5 rounded-full text-sm transition cursor-pointer"
            >
              Lihat Hasil &amp; Pembahasan
            </button>
          )}
        </div>
      </header>

      {submitError && (
        <div className="w-full max-w-5xl mx-auto px-4 mt-3">
          <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl text-sm text-rose-700 font-semibold flex flex-wrap items-center justify-between gap-3">
            <span>{submitError}</span>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleFinishExam}
              className="bg-rose-600 text-white px-4 py-2 rounded-full font-bold disabled:opacity-50 cursor-pointer"
            >
              Kirim Ulang
            </button>
          </div>
        </div>
      )}

      <div className="w-full max-w-5xl mx-auto px-4 my-3">
        <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden flex">
          <div
            className="bg-[#52b765] transition-all duration-300"
            style={{
              width: `${((currentIndex + 1) / questions.length) * 100}%`,
            }}
          />
        </div>
      </div>

      <main className="flex-1 max-w-5xl w-full mx-auto p-4 md:p-6 mb-20">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 md:p-8 min-h-[420px] flex flex-col justify-between">
          <div>
            {isExamFinished && (
              <div className="mb-4 p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm flex flex-wrap justify-between items-center gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-700">
                    Status Jawaban:
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      currentQuestionCorrect
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {currentQuestionCorrect
                      ? 'Betul (Sesuai Kunci)'
                      : 'Salah (Belum Sesuai Kunci)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenResultModal}
                  className="bg-sky-600 text-white px-3.5 py-1 rounded-lg text-xs font-bold hover:bg-sky-700 cursor-pointer"
                >
                  Lihat Hasil &amp; Pembahasan
                </button>
              </div>
            )}

            {currentGroup.length > 1 && (
              <div className="mb-4 px-4 py-2.5 bg-sky-50 border border-sky-200 rounded-xl text-sm text-sky-800 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Bacaan untuk soal nomor {groupStartIndex + 1}–
                  {groupStartIndex + currentGroup.length}
                </span>
                {currentIndex !== groupStartIndex && (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex(groupStartIndex)}
                    className="font-bold underline cursor-pointer"
                  >
                    Lihat bacaan (soal nomor {groupStartIndex + 1})
                  </button>
                )}
              </div>
            )}

            <div className="text-base md:text-lg text-slate-800 font-medium mb-4 leading-relaxed flex items-start whitespace-pre-wrap">
              <span className="font-bold mr-2 flex-shrink-0">
                {currentIndex + 1}.
              </span>
              <div className="flex-1">
                {currentQ.soal || questionText || ''}
              </div>
            </div>

            {currentQ.image_url && String(currentQ.image_url).trim() !== '' && (
              <div className="mb-4 pl-6">
                <img
                  src={resolveAssetUrl(currentQ.image_url)}
                  alt="Gambar Soal"
                  className="max-h-72 object-contain rounded-lg border"
                />
              </div>
            )}

            {(currentQ.teks_sesudah_gambar || currentQ.teks_lanjutan) && (
              <div className="text-sm md:text-base text-slate-700 mb-6 pl-6 whitespace-pre-wrap leading-relaxed">
                {currentQ.teks_sesudah_gambar || currentQ.teks_lanjutan}
              </div>
            )}

            {(tipeSoal === 'single' ||
              tipeSoal === 'single_choice' ||
              tipeSoal === 'pilihan_ganda') && (
              <div className="space-y-3 pl-2">
                {optionsList.map((opt) => {
                  const isSelected =
                    !isExamFinished &&
                    currentAns !== undefined &&
                    String(currentAns).trim().toUpperCase() ===
                      String(opt.label).trim().toUpperCase();
                  const isCorrectKey =
                    isExamFinished &&
                    String(opt.label).trim().toUpperCase() ===
                      String(currentQ.kunci_jawaban || '')
                        .trim()
                        .toUpperCase();
                  const isWrongUserPick =
                    isExamFinished &&
                    currentAns !== undefined &&
                    String(currentAns).trim().toUpperCase() ===
                      String(opt.label).trim().toUpperCase() &&
                    !isCorrectKey;

                  let optionStyle = 'border-slate-300 bg-white';
                  let textStyle = 'text-slate-700';

                  if (isExamFinished) {
                    if (isCorrectKey) {
                      optionStyle = 'border-emerald-500 bg-emerald-100';
                      textStyle = 'text-emerald-900 font-bold';
                    } else if (isWrongUserPick) {
                      optionStyle = 'border-rose-500 bg-rose-100';
                      textStyle = 'text-rose-900 font-bold';
                    }
                  } else if (isSelected) {
                    optionStyle = 'border-slate-500 bg-slate-100';
                    textStyle = 'text-slate-900 font-semibold';
                  }

                  return (
                    <div
                      key={opt.label}
                      onClick={() => handleSingleChoice(opt.label)}
                      className={`flex items-start gap-3 cursor-pointer py-2 px-3 rounded-xl border transition-all ${optionStyle}`}
                    >
                      <div
                        className={`mt-0.5 w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all ${
                          isSelected
                            ? 'border-slate-700'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && (
                          <div className="w-2.5 h-2.5 rounded-full bg-slate-700" />
                        )}
                      </div>
                      <div
                        className={`text-sm md:text-base leading-snug ${textStyle}`}
                      >
                        <span className="font-bold mr-1.5">{opt.label}.</span>
                        {opt.text}
                        {opt.img && String(opt.img).trim() !== '' && (
                          <img
                            src={resolveAssetUrl(opt.img)}
                            alt={`Opsi ${opt.label}`}
                            className="h-16 mt-2 rounded border object-contain bg-white"
                          />
                        )}
                        {isExamFinished && isCorrectKey && (
                          <span className="ml-2 text-xs bg-emerald-600 text-white px-2 py-0.5 rounded-full">
                            Kunci Benar
                          </span>
                        )}
                        {isExamFinished && isWrongUserPick && (
                          <span className="ml-2 text-xs bg-rose-600 text-white px-2 py-0.5 rounded-full">
                            Jawaban Anda (Salah)
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(tipeSoal === 'multiple' || tipeSoal === 'multiple_choice') &&
              (() => {
                let keyArr: string[] = [];
                const rawKey = currentQ.kunci_jawaban;
                if (Array.isArray(rawKey)) {
                  keyArr = rawKey.map((k: any) =>
                    String(k).trim().toUpperCase()
                  );
                } else if (typeof rawKey === 'string') {
                  try {
                    const parsed = JSON.parse(rawKey);
                    keyArr = Array.isArray(parsed)
                      ? parsed.map((k: any) => String(k).trim().toUpperCase())
                      : rawKey
                          .split(',')
                          .map((k: any) => k.trim().toUpperCase());
                  } catch {
                    keyArr = rawKey
                      .split(',')
                      .map((k: any) => k.trim().toUpperCase());
                  }
                }

                const userList = Array.isArray(currentAns)
                  ? currentAns.map((u: any) => String(u).trim().toUpperCase())
                  : [];

                return (
                  <div className="space-y-3 pl-2">
                    {optionsList.map((opt) => {
                      const optLabel = String(opt.label).trim().toUpperCase();
                      const isChecked = userList.includes(optLabel);
                      const isCorrectOpt =
                        isExamFinished && keyArr.includes(optLabel);
                      const isWrongUserPick =
                        isExamFinished && isChecked && !isCorrectOpt;

                      let optionStyle = 'border-slate-300 bg-white';
                      let textStyle = 'text-slate-700';

                      if (isExamFinished) {
                        if (isCorrectOpt) {
                          optionStyle = 'border-emerald-500 bg-emerald-100';
                          textStyle = 'text-emerald-900 font-bold';
                        } else if (isWrongUserPick) {
                          optionStyle = 'border-rose-500 bg-rose-100';
                          textStyle = 'text-rose-900 font-bold';
                        }
                      } else if (isChecked) {
                        optionStyle = 'border-slate-500 bg-slate-100';
                        textStyle = 'text-slate-900 font-semibold';
                      }

                      return (
                        <div
                          key={opt.label}
                          onClick={() => handleMultipleChoice(opt.label)}
                          className={`flex items-start gap-3 cursor-pointer py-2.5 px-3.5 rounded-xl border transition-all ${optionStyle}`}
                        >
                          <div
                            className={`mt-0.5 w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center transition-all ${
                              isChecked
                                ? 'border-slate-700 bg-slate-700 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isChecked && (
                              <svg
                                className="w-3.5 h-3.5 text-white"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth="3"
                                  d="M5 13l4 4L19 7"
                                />
                              </svg>
                            )}
                          </div>
                          <div
                            className={`text-sm md:text-base leading-snug flex-1 ${textStyle}`}
                          >
                            <span className="font-bold mr-1.5">
                              {opt.label}.
                            </span>
                            {opt.text}
                            {opt.img && String(opt.img).trim() !== '' && (
                              <img
                                src={resolveAssetUrl(opt.img)}
                                alt={`Opsi ${opt.label}`}
                                className="h-16 mt-2 rounded border object-contain bg-white"
                              />
                            )}
                            {isExamFinished && isCorrectOpt && (
                              <span className="ml-2 text-xs bg-emerald-600 text-white px-2 py-0.5 rounded-full font-semibold">
                                Kunci Benar
                              </span>
                            )}
                            {isExamFinished && isWrongUserPick && (
                              <span className="ml-2 text-xs bg-rose-600 text-white px-2 py-0.5 rounded-full font-semibold">
                                Jawaban Anda (Salah)
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

            {(tipeSoal === 'true_false' ||
              tipeSoal === 'tf' ||
              tipeSoal === 'kategori') &&
              (() => {
                let keyObj: { [key: string]: any } = {};
                const rawKey = currentQ.kunci_jawaban;
                if (
                  typeof rawKey === 'object' &&
                  rawKey !== null &&
                  !Array.isArray(rawKey)
                ) {
                  keyObj = rawKey;
                } else if (typeof rawKey === 'string') {
                  try {
                    const parsed = JSON.parse(rawKey);
                    if (typeof parsed === 'object' && parsed !== null)
                      keyObj = parsed;
                  } catch {
                    const parts = rawKey
                      .split(',')
                      .map((v) => v.trim().toUpperCase());
                    parts.forEach((p, idx) => {
                      const labelChar = String.fromCharCode(65 + idx);
                      keyObj[labelChar] =
                        p === 'B' || p === 'BENAR' || p === 'TRUE';
                    });
                  }
                }

                const userObj =
                  typeof currentAns === 'object' &&
                  currentAns !== null &&
                  !Array.isArray(currentAns)
                    ? currentAns
                    : {};

                return (
                  <div className="overflow-x-auto my-4">
                    <table className="w-full border-collapse border border-slate-200 rounded-xl overflow-hidden">
                      <thead>
                        <tr className="bg-slate-50 text-slate-700 text-sm border-b">
                          <th className="p-3 border-r text-left font-bold">
                            Pernyataan
                          </th>
                          <th className="p-3 w-28 text-center font-bold">
                            Benar
                          </th>
                          <th className="p-3 w-28 text-center font-bold">
                            Salah
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {optionsList.map((opt) => {
                          const optLabel = String(opt.label)
                            .trim()
                            .toUpperCase();

                          let correctVal: boolean | undefined = undefined;
                          for (const k of Object.keys(keyObj)) {
                            if (k.trim().toUpperCase() === optLabel) {
                              let val = keyObj[k];
                              if (typeof val === 'string') {
                                val =
                                  val.toUpperCase() === 'B' ||
                                  val.toUpperCase() === 'BENAR' ||
                                  val === 'true';
                              }
                              correctVal = Boolean(val);
                              break;
                            }
                          }

                          let userVal: boolean | undefined = undefined;
                          for (const uk of Object.keys(userObj)) {
                            if (uk.trim().toUpperCase() === optLabel) {
                              userVal = Boolean(userObj[uk]);
                              break;
                            }
                          }

                          const isRowCorrect =
                            userVal !== undefined && userVal === correctVal;

                          return (
                            <tr
                              key={opt.label}
                              className="border-b hover:bg-slate-50/50"
                            >
                              <td className="p-3 border-r text-sm text-slate-700">
                                <span className="font-bold mr-1.5">
                                  {opt.label}.
                                </span>
                                {opt.text}
                                {isExamFinished && (
                                  <div className="text-xs mt-1">
                                    <span className="text-emerald-700 font-semibold">
                                      Kunci:{' '}
                                      {correctVal === true ? 'Benar' : 'Salah'}
                                    </span>
                                    {userVal !== undefined && (
                                      <span
                                        className={`ml-2 px-1.5 py-0.5 rounded font-bold ${
                                          isRowCorrect
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-rose-100 text-rose-800'
                                        }`}
                                      >
                                        {isRowCorrect
                                          ? '✓ Sesuai (Benar)'
                                          : '✗ Tidak Sesuai (Salah)'}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td
                                className={`p-3 text-center ${
                                  isExamFinished && correctVal === true
                                    ? 'bg-emerald-50'
                                    : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleTrueFalse(opt.label, true)}
                                  className={`w-6 h-6 rounded-full border-2 mx-auto flex items-center justify-center transition cursor-pointer ${
                                    userVal === true
                                      ? isExamFinished
                                        ? correctVal === true
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-rose-600 bg-rose-600 text-white'
                                        : 'border-slate-700 bg-slate-700'
                                      : isExamFinished && correctVal === true
                                        ? 'border-emerald-500 bg-emerald-100'
                                        : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {userVal === true && (
                                    <div className="w-2.5 h-2.5 rounded-full bg-white" />
                                  )}
                                </button>
                              </td>
                              <td
                                className={`p-3 text-center ${
                                  isExamFinished && correctVal === false
                                    ? 'bg-emerald-50'
                                    : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTrueFalse(opt.label, false)
                                  }
                                  className={`w-6 h-6 rounded-full border-2 mx-auto flex items-center justify-center transition cursor-pointer ${
                                    userVal === false
                                      ? isExamFinished
                                        ? correctVal === false
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-rose-600 bg-rose-600 text-white'
                                        : 'border-slate-700 bg-slate-700'
                                      : isExamFinished && correctVal === false
                                        ? 'border-emerald-500 bg-emerald-100'
                                        : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {userVal === false && (
                                    <div className="w-2.5 h-2.5 rounded-full bg-white" />
                                  )}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}

            {isExamFinished && (
              <div className="mt-6 p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm">
                <p className="font-bold text-slate-700 mb-1">
                  Kunci Jawaban Sistem:
                </p>
                <p className="text-emerald-700 font-semibold">
                  {getCorrectKeyString(currentQ)}
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur border-t border-slate-200 py-3 px-6">
        <div className="max-w-5xl mx-auto flex justify-between items-center gap-4">
          <button
            disabled={currentIndex === 0}
            onClick={() => setCurrentIndex(currentIndex - 1)}
            className="px-6 py-2.5 bg-[#29aae1] hover:bg-[#1f96c9] text-white font-bold rounded-full text-sm disabled:opacity-30 transition shadow-sm cursor-pointer"
          >
            Sebelumnya
          </button>

          <button
            disabled={currentIndex === questions.length - 1}
            onClick={() => setCurrentIndex(currentIndex + 1)}
            className="px-6 py-2.5 bg-[#52b765] hover:bg-[#439e54] text-white font-bold rounded-full text-sm disabled:opacity-30 transition shadow-sm ml-auto cursor-pointer"
          >
            Berikutnya
          </button>
        </div>
      </footer>

      {showQuestionModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border">
            <h3 className="font-bold text-slate-800 text-lg mb-4">
              Daftar Nomor Soal
            </h3>
            <div className="grid grid-cols-5 sm:grid-cols-8 gap-2.5 max-h-72 overflow-y-auto p-1">
              {questions.map((q, idx) => (
                <button
                  key={q.id || idx}
                  onClick={() => {
                    setCurrentIndex(idx);
                    setShowQuestionModal(false);
                  }}
                  className={`h-10 rounded-xl font-bold text-sm transition flex items-center justify-center border cursor-pointer ${
                    idx === currentIndex
                      ? 'bg-[#327ca6] text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
            <button
              onClick={() => setShowQuestionModal(false)}
              className="mt-4 px-5 py-2 bg-slate-100 rounded-full text-sm"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {isConfirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl p-6 text-center max-w-md w-full">
            <h3 className="text-xl font-medium mb-4">Peringatan</h3>
            <p className="text-gray-500 mb-6">
              Apakah Anda ingin mengakhiri Ujian ini? Ujian tidak dapat
              dikerjakan lagi setelah diakhiri.
            </p>
            <button
              onClick={() => {
                setIsConfirmModalOpen(false);
                handleFinishExam();
              }}
              className="bg-rose-500 text-white px-8 py-2 rounded-full font-bold cursor-pointer"
            >
              Selesaikan
            </button>
          </div>
        </div>
      )}

      {isResultModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl p-6 md:p-8 border border-gray-100 animate-in fade-in zoom-in duration-200">
            <div className="text-center mb-6">
              <h1 className="text-xl md:text-2xl font-bold text-gray-700 tracking-wide mb-1">
                Paket Ujian CBT - Ruang Belajar
              </h1>
              <div className="flex justify-between items-center text-xs md:text-sm text-sky-500 font-medium px-2 mt-2">
                <span>Paket Ujian CBT</span>
                <span className="text-gray-400 font-normal">Selesai</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div className="bg-[#60a5fa] rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between border border-blue-300">
                <div className="bg-[#3b82f6]/30 py-3 text-center">
                  <h2 className="text-white font-bold text-base md:text-lg tracking-wider">
                    TOTAL SKOR
                  </h2>
                </div>
                <div className="py-10 text-center">
                  <span className="text-white font-extrabold text-5xl md:text-6xl tracking-tight">
                    {Number(examResultData.score).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="bg-[#f3f4f6] rounded-2xl overflow-hidden shadow-sm border border-gray-200 flex flex-col justify-between">
                <div className="bg-gray-300 py-3 text-center">
                  <h2 className="text-gray-700 font-bold text-base md:text-lg tracking-wider">
                    INDIKATOR NILAI
                  </h2>
                </div>
                <div className="p-4 md:p-6 text-center space-y-2.5 font-semibold text-sm md:text-base flex flex-col justify-center h-full">
                  <div
                    className={`p-2 rounded-xl transition-all ${
                      examResultData.score >= 80
                        ? 'bg-emerald-100 ring-2 ring-emerald-500 font-bold'
                        : 'opacity-50'
                    }`}
                  >
                    <span className="text-emerald-600">80 - 100 = Tinggi</span>
                  </div>
                  <div
                    className={`p-2 rounded-xl transition-all ${
                      examResultData.score >= 60 && examResultData.score < 80
                        ? 'bg-amber-100 ring-2 ring-amber-500 font-bold'
                        : 'opacity-50'
                    }`}
                  >
                    <span className="text-amber-600">60 - 79 = Sedang</span>
                  </div>
                  <div
                    className={`p-2 rounded-xl transition-all ${
                      examResultData.score < 60
                        ? 'bg-rose-100 ring-2 ring-rose-500 font-bold'
                        : 'opacity-50'
                    }`}
                  >
                    <span className="text-rose-600">0 - 59 = Rendah</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-4 border-t border-gray-100">
              <button
                type="button"
                onClick={() => {
                  setIsResultModalOpen(false);
                  setShowDiscussionModal(true);
                }}
                className="w-full sm:w-auto bg-[#4ad076] hover:bg-[#3fb867] text-white font-semibold px-6 py-2.5 rounded-full shadow-xs transition cursor-pointer text-sm"
              >
                Pembahasan
              </button>

              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="w-full sm:w-auto border-2 border-[#38bdf8] text-[#38bdf8] hover:bg-sky-50 font-semibold px-8 py-2.5 rounded-full transition cursor-pointer text-sm"
              >
                Kembali
              </button>
            </div>
          </div>
        </div>
      )}

      {showDiscussionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="relative bg-white w-full max-w-lg rounded-2xl shadow-2xl p-6 md:p-8 text-center animate-in fade-in zoom-in duration-200">
            <button
              type="button"
              onClick={() => setShowDiscussionModal(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>

            <h3 className="text-gray-700 font-bold text-lg mb-1">
              Pembahasan Daftar Nomor Soal
            </h3>
            <p className="text-xs text-gray-500 mb-4">
              Klik nomor merah atau hijau untuk melihat detail soal &amp; kunci
              jawaban
            </p>

            <div className="grid grid-cols-5 gap-3 max-h-64 overflow-y-auto p-2 mb-6">
              {questions.map((q, idx) => {
                const userAns = answers[q.id];
                const isCorrect = checkIsCorrect(q, userAns);
                const badgeColor = isCorrect
                  ? 'border-emerald-500 text-emerald-600 bg-emerald-50 font-bold'
                  : 'border-rose-500 text-rose-600 bg-rose-50 font-bold';

                return (
                  <button
                    key={q.id || idx}
                    type="button"
                    onClick={() => {
                      setCurrentIndex(idx);
                      setShowDiscussionModal(false);
                    }}
                    className={`w-11 h-11 mx-auto rounded-full border-2 flex items-center justify-center text-base transition-all hover:scale-105 cursor-pointer ${badgeColor}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-center items-center gap-6 text-xs text-gray-500 font-medium mb-4">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span>
                <span>Benar</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-rose-500 inline-block"></span>
                <span>Salah</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowDiscussionModal(false)}
              className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-full text-sm cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ExamPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center font-bold text-[#52b765]">
          Memuat Ujian...
        </div>
      }
    >
      <ExamContent />
    </Suspense>
  );
}