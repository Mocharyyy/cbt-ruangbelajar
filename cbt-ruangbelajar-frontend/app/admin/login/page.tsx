'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin } from '../../lib/adminApi';

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage('');
    const error = await loginAdmin(password);
    if (error) {
      setErrorMessage(error);
      setLoading(false);
      return;
    }
    router.replace('/admin');
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 font-sans text-slate-800">
      <form
        onSubmit={handleSubmit}
        className="bg-white w-full max-w-sm rounded-2xl border border-slate-200 shadow-sm p-8"
      >
        <h1 className="text-2xl font-black text-slate-900">Login Admin</h1>
        <p className="text-sm text-slate-500 mt-1 mb-6">CBT Ruang Belajar</p>

        <label htmlFor="password" className="block text-sm font-bold mb-1">
          Password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full px-4 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
        />

        {errorMessage && (
          <p role="alert" className="mt-3 text-sm font-semibold text-red-600">
            {errorMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-6 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl disabled:opacity-50 cursor-pointer"
        >
          {loading ? 'Memeriksa...' : 'Masuk'}
        </button>
      </form>
    </div>
  );
}
