import React, { useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { signInAdminWithGoogle, signOutAdmin } from '../../lib/firebase.ts';
import { apiFetch, setAdminToken } from '../../lib/api.ts';
import type { AppSettings } from '../../types/domain.ts';
import { useToast } from '../../components/Toast.tsx';

interface AdminLoginViewProps {
  settings: AppSettings;
  adminAuthStatus: { envConfigured: boolean; claimed: boolean };
  onAuthenticated: (info: { email: string; displayName: string; mode: 'firebase' | 'passcode' }) => void;
  onBackToParent: () => void;
}

export function AdminLoginView({
  settings,
  adminAuthStatus,
  onAuthenticated,
  onBackToParent,
}: AdminLoginViewProps) {
  const { showToast } = useToast();
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [loading, setLoading] = useState(false);

  const needsFirstClaim = !adminAuthStatus.envConfigured && !adminAuthStatus.claimed;

  async function handleGoogleLogin() {
    setLoading(true);
    try {
      const cred = await signInAdminWithGoogle();
      const idToken = await cred.user.getIdToken();
      const verified = await apiFetch<{ email: string; displayName: string }>(
        '/api/admin/login-firebase',
        {
          method: 'POST',
          body: JSON.stringify({ idToken }),
        },
      );
      setAdminToken(null); // use live Firebase ID token via authFetch
      showToast(`Selamat datang, ${verified.displayName}`);
      onAuthenticated({ email: verified.email, displayName: verified.displayName, mode: 'firebase' });
    } catch (err) {
      await signOutAdmin().catch(() => {});
      showToast(err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (needsFirstClaim) {
      if (passcode.trim().length < 6) {
        showToast('Passcode admin minimal 6 karakter.', 'error');
        return;
      }
      if (passcode !== confirmPasscode) {
        showToast('Konfirmasi passcode tidak sama.', 'error');
        return;
      }
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; email: string; displayName: string }>(
          '/api/admin/claim-passcode',
          {
            method: 'POST',
            body: JSON.stringify({ passcode: passcode.trim() }),
          },
        );
        setAdminToken(res.token);
        showToast('Passcode admin berhasil dibuat dan diaktifkan.');
        onAuthenticated({ email: res.email, displayName: res.displayName, mode: 'passcode' });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal menyimpan passcode.', 'error');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!passcode.trim()) {
      showToast('Masukkan passcode admin.', 'error');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; email: string; displayName: string }>(
        '/api/admin/login-passcode',
        {
          method: 'POST',
          body: JSON.stringify({ passcode: passcode.trim() }),
        },
      );
      setAdminToken(res.token);
      showToast('Berhasil masuk ke Portal Admin.');
      onAuthenticated({ email: res.email, displayName: res.displayName, mode: 'passcode' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Passcode admin salah.', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#0B1F3A]/10 p-6 sm:p-8 shadow-sm space-y-6">
        <button
          type="button"
          onClick={onBackToParent}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#163B64] hover:text-[#0B1F3A] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Halaman Orang Tua</span>
        </button>

        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#0B1F3A] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#0B1F3A]">Portal Admin</h1>
            <p className="text-xs text-[#163B64]/75">{settings.appName}</p>
          </div>
        </div>

        {/* Google Sign-In for Verified Admins */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full min-h-[48px] rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] disabled:opacity-60 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Masuk dengan Akun Google Admin</span>
          </button>
          <p className="text-[11px] text-[#163B64]/70 text-center">
            Gunakan akun Google resmi pengelola Ma&apos;had An-Nama&apos;.
          </p>
        </div>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-[#0B1F3A]/10" />
          <span className="shrink mx-3 text-xs text-[#163B64]/60">atau gunakan passcode</span>
          <div className="flex-grow border-t border-[#0B1F3A]/10" />
        </div>

        {/* First-Run Admin Claim or Passcode Verification */}
        <form onSubmit={handlePasscodeSubmit} className="space-y-4">
          {needsFirstClaim ? (
            <div className="rounded-xl bg-[#F4F7FB] p-3.5 text-xs text-[#163B64] leading-relaxed">
              <strong className="text-[#0B1F3A] block mb-0.5">Pengaturan Passcode Pertama Kali</strong>
              Belum ada passcode admin yang tersimpan. Silakan buat passcode admin baru (minimal 6 karakter) untuk mengunci akses Portal Admin.
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              {needsFirstClaim ? 'Buat Passcode Admin Baru' : 'Passcode Admin'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#163B64]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 pl-10 pr-3.5 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
              />
            </div>
          </div>

          {needsFirstClaim && (
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                Konfirmasi Passcode Admin
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#163B64]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Ulangi passcode"
                  className="w-full h-11 rounded-xl border border-[#0B1F3A]/20 pl-10 pr-3.5 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[46px] rounded-xl border border-[#0B1F3A]/20 bg-white text-[#0B1F3A] text-sm font-semibold hover:bg-[#F4F7FB] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading
              ? 'Memverifikasi...'
              : needsFirstClaim
                ? 'Simpan & Masuk Portal Admin'
                : 'Masuk dengan Passcode'}
          </button>
        </form>
      </div>
    </div>
  );
}
