'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

interface ExamResult {
  id: number;
  exam_id: string;
  status: string;
  status_bayes?: string | null;
  finished_at?: string | null;
  score: number;
  duration: number;
  nama?: string | null;
  asal_sekolah?: string | null;
  kelas?: string | null;
  judul_ujian?: string | null;
}

const COLUMNS = [
  'Nama',
  'Sekolah',
  'Kelas',
  'Ujian',
  'Nilai',
  'Klasifikasi',
  'Durasi',
  'Waktu Selesai',
  'Status',
];

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'https://139.190.107.150.sslip.io'
).replace(/\/+$/, '');

function formatDateTime(value?: string | null): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminResultsPage() {
  const [results, setResults] = useState<ExamResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [search, setSearch] = useState('');
  const [examFilter, setExamFilter] = useState('');

  const fetchResults = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/results`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setResults(data.results);
      setErrorMessage('');
    } catch (err) {
      console.error('Gagal memuat hasil ujian:', err);
      setErrorMessage('Gagal memuat hasil ujian dari server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const exams = new Map(
    results.map((r) => [r.exam_id, r.judul_ujian || r.exam_id])
  );
  const keyword = search.trim().toLowerCase();
  const visible = results.filter(
    (r) =>
      (!examFilter || r.exam_id === examFilter) &&
      `${r.nama ?? ''} ${r.asal_sekolah ?? ''}`.toLowerCase().includes(keyword)
  );

  return (
    <div className="min-h-screen bg-slate-100 p-6 md:p-10 font-sans text-slate-800">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-black text-slate-900">Hasil Ujian</h1>
            <p className="text-sm text-slate-500 mt-1">
              Nilai tersimpan otomatis saat siswa selesai atau waktu habis.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchResults}
              className="bg-white hover:bg-slate-50 border border-slate-300 px-4 py-2 rounded-xl text-sm font-bold cursor-pointer"
            >
              ↻ Refresh
            </button>
            <Link
              href="/admin"
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-bold"
            >
              ← Kembali ke Admin
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 mb-6">
          <input
            type="search"
            aria-label="Cari nama atau sekolah"
            placeholder="Cari nama atau sekolah..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-56 px-4 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
          />
          <select
            aria-label="Filter ujian"
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            className="px-4 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
          >
            <option value="">Semua ujian</option>
            {Array.from(exams).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </div>

        {errorMessage && (
          <div className="mb-6 p-4 bg-red-100 border border-red-300 text-red-700 rounded-xl text-sm font-medium">
            {errorMessage}
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-600 uppercase text-xs border-b border-slate-200">
                {COLUMNS.map((title) => (
                  <th key={title} className="py-3.5 px-4">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((r) => {
                const done = r.status === 'completed';
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4 font-bold">
                      {r.nama || '(siswa dihapus)'}
                    </td>
                    <td className="py-3.5 px-4">{r.asal_sekolah || '-'}</td>
                    <td className="py-3.5 px-4">{r.kelas || '-'}</td>
                    <td className="py-3.5 px-4">{r.judul_ujian || r.exam_id}</td>
                    <td className="py-3.5 px-4 text-lg font-black text-emerald-700">
                      {done ? r.score : '-'}
                    </td>
                    <td className="py-3.5 px-4">
                      {(done && r.status_bayes) || '-'}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {done
                        ? `${Math.floor(r.duration / 60)}m ${r.duration % 60}d`
                        : '-'}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {formatDateTime(r.finished_at)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                          done
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {done ? 'Selesai' : 'Belum selesai'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && (
            <p className="p-10 text-center text-slate-500">
              {loading ? 'Memuat hasil ujian...' : 'Belum ada hasil ujian.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
