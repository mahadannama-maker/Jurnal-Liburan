import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { apiFetch } from './lib/api.ts';
import { testFirestoreConnection } from './lib/firebase.ts';
import { AdminPortalPage } from './pages/AdminPortalPage.tsx';
import { AdminLoginView } from './pages/admin/AdminLoginView.tsx';
import { ParentLoginPage } from './pages/ParentLoginPage.tsx';
import { ParentPortalPage } from './pages/ParentPortalPage.tsx';
import type {
  AppSettings,
  ClassItem,
  HolidayPeriod,
  ParentSessionInfo,
  Student,
} from './types/domain.ts';

type AppRoute = 'parent_login' | 'parent_portal' | 'admin_login' | 'admin_portal';

interface BootstrapPayload {
  settings: AppSettings;
  classes: ClassItem[];
  students: Student[];
  activePeriod: HolidayPeriod | null;
  periods: HolidayPeriod[];
  adminAuthStatus: { envConfigured: boolean; claimed: boolean };
}

function JurnalAppShell() {
  const [route, setRoute] = useState<AppRoute>('parent_login');
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [parentSession, setParentSession] = useState<ParentSessionInfo | null>(null);
  const [adminUser, setAdminUser] = useState<{
    email: string;
    displayName: string;
    mode: 'firebase' | 'passcode';
  } | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<BootstrapPayload>('/api/public/bootstrap');
      setBootstrap(data);
      document.title = data.settings.appName || "Jurnal Liburan Ma'had An-Nama'";
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal terhubung ke server aplikasi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    testFirestoreConnection();
    loadBootstrap();
  }, [loadBootstrap]);

  if (loading && !bootstrap) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-[#0B1F3A]/10 p-6 text-center space-y-3 shadow-xs">
          <div className="w-10 h-10 rounded-full border-3 border-[#2878B9] border-t-transparent animate-spin mx-auto" />
          <p className="text-sm font-medium text-[#0B1F3A]">Memuat Jurnal Liburan Ma&apos;had An-Nama&apos;...</p>
        </div>
      </div>
    );
  }

  if (error || !bootstrap) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-6 text-center space-y-4">
          <h2 className="text-lg font-bold text-[#0B1F3A]">Koneksi Server Bermasalah</h2>
          <p className="text-sm text-[#163B64]/80">{error || 'Data awal tidak dapat dimuat.'}</p>
          <button
            type="button"
            onClick={loadBootstrap}
            className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      </div>
    );
  }

  if (route === 'parent_portal' && parentSession) {
    return (
      <ParentPortalPage
        session={parentSession}
        classes={bootstrap.classes}
        onSwitchStudent={() => {
          setParentSession(null);
          loadBootstrap();
          setRoute('parent_login');
        }}
      />
    );
  }

  if (route === 'admin_login') {
    return (
      <AdminLoginView
        settings={bootstrap.settings}
        adminAuthStatus={bootstrap.adminAuthStatus}
        onAuthenticated={(info) => {
          setAdminUser(info);
          setRoute('admin_portal');
        }}
        onBackToParent={() => setRoute('parent_login')}
      />
    );
  }

  if (route === 'admin_portal' && adminUser) {
    return (
      <AdminPortalPage
        settings={bootstrap.settings}
        adminUser={adminUser}
        onExitAdmin={() => {
          setAdminUser(null);
          loadBootstrap();
          setRoute('parent_login');
        }}
        onSettingsUpdated={loadBootstrap}
      />
    );
  }

  return (
    <ParentLoginPage
      settings={bootstrap.settings}
      classes={bootstrap.classes}
      students={bootstrap.students}
      activePeriod={bootstrap.activePeriod}
      onSuccess={(sess) => {
        setParentSession(sess);
        setRoute('parent_portal');
      }}
      onOpenAdmin={() => setRoute(adminUser ? 'admin_portal' : 'admin_login')}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <JurnalAppShell />
      </ToastProvider>
    </ErrorBoundary>
  );
}
