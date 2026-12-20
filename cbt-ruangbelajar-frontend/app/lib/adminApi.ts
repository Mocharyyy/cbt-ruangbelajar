const TOKEN_KEY = 'cbt_admin_token';

export const ADMIN_LOGIN_PATH = '/admin/login';

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'https://139.190.107.150.sslip.io'
).replace(/\/+$/, '');

/** Token admin yang belum kedaluwarsa. Format token: `<kedaluwarsa>.<tanda tangan>`. */
export function getAdminToken(): string | null {
  const token = localStorage.getItem(TOKEN_KEY);
  return token && Number(token.split('.')[0]) > Date.now() ? token : null;
}

export function logoutAdmin() {
  localStorage.removeItem(TOKEN_KEY);
  window.location.replace(ADMIN_LOGIN_PATH);
}

/** Mengembalikan pesan kesalahan, atau null jika berhasil. */
export async function loginAdmin(password: string): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await res.json();
    if (!res.ok || !data.token) return data.message || 'Login gagal.';
    localStorage.setItem(TOKEN_KEY, data.token);
    return null;
  } catch {
    return 'Tidak dapat terhubung ke server.';
  }
}

/** fetch ke backend dengan token admin. */
export async function adminFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${getAdminToken() ?? ''}`);
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });

  if (res.status === 401) {
    // Saat menyimpan, jangan pindah halaman supaya isian form tidak hilang.
    if (!init.method || init.method === 'GET') logoutAdmin();
    throw new Error(
      'Sesi admin habis. Login lagi di tab baru, lalu ulangi dari halaman ini.'
    );
  }
  return res;
}
