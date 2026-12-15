import { useEffect, useState } from 'react';
import { FileWarning, Loader2 } from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { getAdminToken, getParentToken } from '../lib/api.ts';

interface ProtectedMediaProps {
  fileKey: string;
  mimeType: string;
  authRole: 'parent' | 'admin';
  alt?: string;
}

export function ProtectedMedia({ fileKey, mimeType, authRole, alt = 'Bukti pengumpulan' }: ProtectedMediaProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        let token: string | null = null;
        if (authRole === 'parent') {
          token = getParentToken();
        } else {
          token = getAdminToken();
          if (!token) {
            await auth.authStateReady();
            if (auth.currentUser) token = await auth.currentUser.getIdToken();
          }
        }

        const headers = new Headers();
        if (token) headers.set('Authorization', `Bearer ${token}`);

        const res = await fetch(`/api/evidence/${encodeURIComponent(fileKey)}`, { headers });
        if (!res.ok) {
          throw new Error('Tidak dapat memuat berkas bukti.');
        }
        const blob = await res.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setObjectUrl(createdUrl);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Gagal memuat bukti.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    if (fileKey) {
      load();
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [fileKey, authRole]);

  if (!fileKey) return null;

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-[#163B64]/70 py-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Memuat bukti...</span>
      </div>
    );
  }

  if (error || !objectUrl) {
    return (
      <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 rounded-xl px-3 py-2">
        <FileWarning className="w-4 h-4 shrink-0" />
        <span>{error || 'Bukti tidak tersedia'}</span>
      </div>
    );
  }

  if (mimeType.startsWith('audio/')) {
    return (
      <audio controls className="w-full max-w-sm h-10 rounded-lg" src={objectUrl}>
        Browser Anda tidak mendukung pemutar audio.
      </audio>
    );
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      className="w-full max-w-xs max-h-56 object-cover rounded-xl border border-[#0B1F3A]/10"
    />
  );
}
