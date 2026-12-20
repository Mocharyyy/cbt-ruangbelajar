'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ADMIN_LOGIN_PATH, getAdminToken, logoutAdmin } from '../lib/adminApi';

/**
 * Mengarahkan ke login jika belum masuk. Ini hanya untuk kenyamanan tampilan;
 * perlindungan datanya ada di backend (requireAdmin).
 */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === ADMIN_LOGIN_PATH;
  const [isAllowed, setIsAllowed] = useState(false);

  useEffect(() => {
    const hasToken = getAdminToken() !== null;
    setIsAllowed(hasToken);
    if (!hasToken && !isLoginPage) router.replace(ADMIN_LOGIN_PATH);
  }, [pathname, isLoginPage, router]);

  if (isLoginPage) return <>{children}</>;
  if (!isAllowed) {
    return (
      <p className="min-h-screen flex items-center justify-center bg-slate-100 text-sm font-bold text-slate-500">
        Memeriksa akses admin...
      </p>
    );
  }

  return (
    <>
      <div className="bg-slate-900 text-white text-sm px-6 py-2 flex items-center justify-between">
        <span className="font-bold">Admin CBT Ruang Belajar</span>
        <button
          type="button"
          onClick={logoutAdmin}
          className="font-bold px-3 py-1 rounded-lg hover:bg-slate-700 cursor-pointer"
        >
          Keluar
        </button>
      </div>
      {children}
    </>
  );
}
