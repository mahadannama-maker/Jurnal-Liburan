import { auth } from './firebase.ts';

let parentTokenInMemory: string | null = null;
let adminTokenInMemory: string | null = null;

export function setParentToken(token: string | null) {
  parentTokenInMemory = token;
}

export function getParentToken(): string | null {
  return parentTokenInMemory;
}

export function setAdminToken(token: string | null) {
  adminTokenInMemory = token;
}

export function getAdminToken(): string | null {
  return adminTokenInMemory;
}

async function resolveAdminBearer(): Promise<string | null> {
  if (adminTokenInMemory) return adminTokenInMemory;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (user) {
    return user.getIdToken();
  }
  return null;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { authRole?: 'parent' | 'admin' | 'public' } = {},
): Promise<T> {
  const { authRole = 'public', headers: initHeaders, ...rest } = options;
  const headers = new Headers(initHeaders);

  if (typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (authRole === 'parent') {
    if (!parentTokenInMemory) {
      throw new Error('Sesi orang tua tidak aktif. Silakan masuk kembali.');
    }
    headers.set('Authorization', `Bearer ${parentTokenInMemory}`);
  } else if (authRole === 'admin') {
    const token = await resolveAdminBearer();
    if (!token) {
      throw new Error('Sesi admin tidak aktif. Silakan masuk sebagai admin.');
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...rest, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const errBody = (await res.json()) as { error?: string };
      throw new Error(errBody.error || `Permintaan gagal (${res.status})`);
    }
    throw new Error(`Permintaan gagal (${res.status})`);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadProtectedFile(path: string, filename: string, authRole: 'admin' | 'parent' = 'admin') {
  const headers = new Headers();
  if (authRole === 'admin') {
    const token = await resolveAdminBearer();
    if (!token) throw new Error('Autentikasi admin diperlukan.');
    headers.set('Authorization', `Bearer ${token}`);
  } else if (parentTokenInMemory) {
    headers.set('Authorization', `Bearer ${parentTokenInMemory}`);
  }

  const res = await fetch(path, { headers });
  if (!res.ok) {
    throw new Error('Gagal mengunduh file.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
