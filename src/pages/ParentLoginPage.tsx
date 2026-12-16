import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpenCheck, Phone, RotateCcw, ShieldCheck, UserCheck } from 'lucide-react';
import { apiFetch, setParentToken } from '../lib/api.ts';
import type { AppSettings, ClassItem, HolidayPeriod, ParentSessionInfo, Student } from '../types/domain.ts';
import { useToast } from '../components/Toast.tsx';

interface ParentLoginPageProps {
  settings: AppSettings;
  classes: ClassItem[];
  students: Student[];
  activePeriod: HolidayPeriod | null;
  onSuccess: (session: ParentSessionInfo) => void;
  onOpenAdmin: () => void;
}

const MANUAL_OPTION_VALUE = '__MANUAL_NAME__';

export function ParentLoginPage({
  settings,
  classes,
  students,
  activePeriod,
  onSuccess,
  onOpenAdmin,
}: ParentLoginPageProps) {
  const { showToast } = useToast();
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [manualName, setManualName] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isManual = selectedStudentId === MANUAL_OPTION_VALUE;

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? null,
    [students, selectedStudentId],
  );

  function handleStudentChange(val: string) {
    setSelectedStudentId(val);
    if (val === MANUAL_OPTION_VALUE) {
      setSelectedClassId('');
    } else {
      const found = students.find((s) => s.id === val);
      setSelectedClassId(found ? found.classId : '');
      setManualName('');
    }
  }

  function handleReset() {
    setSelectedStudentId('');
    setManualName('');
    setSelectedClassId('');
    setPhoneNumber('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStudentId) {
      showToast('Silakan pilih Nama Lengkap Ananda terlebih dahulu.', 'error');
      return;
    }
    if (isManual) {
      if (manualName.trim().length < 2) {
        showToast('Mohon ketik nama lengkap ananda minimal 2 karakter.', 'error');
        return;
      }
      if (!selectedClassId) {
        showToast('Silakan pilih kelas ananda terlebih dahulu.', 'error');
        return;
      }
    }

    const digitsOnly = phoneNumber.replace(/\D/g, '');
    if (digitsOnly.length < 8) {
      showToast('Silakan masukkan Nomor HP orang tua/wali yang valid (minimal 8 digit).', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const payload = isManual
        ? {
            manualName: manualName.trim(),
            classId: selectedClassId,
            phoneNumber: phoneNumber.trim(),
          }
        : {
            studentId: selectedStudentId,
            phoneNumber: phoneNumber.trim(),
          };

      const result = await apiFetch<ParentSessionInfo>('/api/parent/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setParentToken(result.token);
      showToast(`Ahlan wa sahlan, ${result.student.fullName}.`);
      onSuccess(result);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal masuk ke jurnal.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const logoSrc = settings.logoUrl || '/src/assets/images/mahad_logo_emblem_1797348313136.jpg';
  const bannerSrc =
    activePeriod?.bannerUrl || '/src/assets/images/period_banner_ramadhan_1797348313601.jpg';

  return (
    <div className="min-h-screen bg-[#F4F7FB] flex flex-col">
      {/* Clean 3-Zone Top Header */}
      <header className="bg-white border-b border-[#0B1F3A]/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={logoSrc}
              alt={settings.institutionName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover border border-[#0B1F3A]/10 shrink-0"
            />
            <span className="text-sm sm:text-base font-bold text-[#0B1F3A] whitespace-nowrap truncate">
              {settings.appName}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-sm font-medium text-[#163B64]">
            <span className="whitespace-nowrap shrink-0">{settings.institutionName}</span>
          </div>

          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#0B1F3A]/15 text-xs sm:text-sm font-semibold text-[#0B1F3A] hover:bg-[#F4F7FB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#2878B9]" />
            <span>Portal Admin</span>
          </button>
        </div>
      </header>

      {/* Main Content Split */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: Institutional Hero & Period Banner */}
        <section className="lg:col-span-6 bg-[#0B1F3A] text-white rounded-3xl overflow-hidden flex flex-col justify-between shadow-sm">
          <div className="relative h-52 sm:h-64 w-full overflow-hidden bg-[#163B64]">
            <img
              src={bannerSrc}
              alt={activePeriod?.name || "Ma'had An-Nama'"}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1F3A] via-[#0B1F3A]/45 to-transparent" />
            <div className="absolute bottom-4 left-6 right-6">
              <p className="text-xs font-medium text-sky-200">
                {activePeriod ? `${activePeriod.academicYear} · ${activePeriod.startDate} s.d. ${activePeriod.endDate}` : "Program Liburan Santri"}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1 headline-balance">
                {settings.appName}
              </h1>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-white">
                {activePeriod?.name || 'Jurnal Kegiatan Harian Santri'}
              </h2>
              <p className="text-sm text-white/80 leading-relaxed">
                {activePeriod?.description ||
                  "Pantau murojaah Al-Qur'an, hafalan hadits, nazham, dan adab harian ananda selama masa liburan langsung dari smartphone orang tua."}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-5 border-t border-white/15">
              <div>
                <span className="block text-xs text-white/65">Kelas Aktif</span>
                <span className="text-lg font-bold font-mono-num text-white mt-0.5 block">
                  {classes.length}
                </span>
              </div>
              <div>
                <span className="block text-xs text-white/65">Santri Terdaftar</span>
                <span className="text-lg font-bold font-mono-num text-white mt-0.5 block">
                  {students.length}
                </span>
              </div>
              <div>
                <span className="block text-xs text-white/65">Penilaian</span>
                <span className="text-lg font-bold text-sky-300 mt-0.5 block">Otomatis</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Parent Login Form with Phone Verification */}
        <section className="lg:col-span-6 bg-white rounded-3xl border border-[#0B1F3A]/10 p-6 sm:p-8 shadow-sm flex flex-col justify-center">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-[#F4F7FB] text-[#2878B9] flex items-center justify-center shrink-0">
              <BookOpenCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#0B1F3A]">Masuk Jurnal Orang Tua</h2>
              <p className="text-xs sm:text-sm text-[#163B64]/75">
                Pilih nama ananda dan masukkan nomor HP orang tua yang terdaftar
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. Nama Lengkap Ananda */}
            <div>
              <label
                htmlFor="student-select"
                className="block text-sm font-semibold text-[#0B1F3A] mb-1.5"
              >
                1. Nama Lengkap Ananda
              </label>
              <select
                id="student-select"
                value={selectedStudentId}
                onChange={(e) => handleStudentChange(e.target.value)}
                className="w-full h-12 rounded-xl border border-[#0B1F3A]/20 px-3.5 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
              >
                <option value="">-- Pilih Nama Lengkap Ananda --</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.className})
                  </option>
                ))}
                {settings.allowManualName && (
                  <option value={MANUAL_OPTION_VALUE}>Nama Lainnya (Ketik Manual)</option>
                )}
              </select>
            </div>

            {/* Manual Name Input */}
            {isManual && (
              <div>
                <label
                  htmlFor="manual-name-input"
                  className="block text-sm font-semibold text-[#0B1F3A] mb-1.5"
                >
                  Ketik Nama Lengkap Ananda
                </label>
                <input
                  id="manual-name-input"
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Contoh: Muhammad Rayyan"
                  className="w-full h-12 rounded-xl border border-[#0B1F3A]/20 px-3.5 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
                />
              </div>
            )}

            {/* 2. Kelas */}
            <div>
              <label
                htmlFor="class-select"
                className="block text-sm font-semibold text-[#0B1F3A] mb-1.5"
              >
                2. Kelas
              </label>
              {selectedStudent && !isManual ? (
                <div className="h-12 rounded-xl bg-[#F4F7FB] border border-[#0B1F3A]/10 px-3.5 flex items-center justify-between text-sm">
                  <span className="font-semibold text-[#0B1F3A]">{selectedStudent.className}</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#2878B9] font-medium">
                    <UserCheck className="w-4 h-4" />
                    <span>Terisi otomatis</span>
                  </span>
                </div>
              ) : (
                <select
                  id="class-select"
                  value={selectedClassId}
                  disabled={!isManual && Boolean(selectedStudent)}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full h-12 rounded-xl border border-[#0B1F3A]/20 px-3.5 text-sm text-[#0B1F3A] bg-white disabled:bg-[#F4F7FB] focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
                >
                  <option value="">-- Pilih Kelas --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* 3. Nomor HP Orang Tua / Wali */}
            <div>
              <label
                htmlFor="parent-phone-input"
                className="block text-sm font-semibold text-[#0B1F3A] mb-1.5"
              >
                3. Nomor HP Orang Tua / Wali
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#2878B9] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="parent-phone-input"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="w-full h-12 rounded-xl border border-[#0B1F3A]/20 pl-10 pr-3.5 text-sm font-mono-num text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
                />
              </div>
              <p className="text-[11px] text-[#163B64]/70 mt-1.5 leading-relaxed">
                {selectedStudent && !selectedStudent.hasPhoneRegistered
                  ? 'Nomor HP santri ini belum tersimpan. Nomor yang Anda masukkan akan didaftarkan untuk verifikasi login berikutnya.'
                  : "Masukkan salah satu nomor HP Ayah/Ibu/Wali yang terdaftar di ma'had."}
              </p>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row gap-3">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0B1F3A] text-white text-sm font-semibold hover:bg-[#163B64] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <span>{submitting ? 'Memverifikasi...' : 'MASUK KE JURNAL'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#0B1F3A]/15 bg-white text-[#163B64] text-sm font-semibold hover:bg-[#F4F7FB] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>RESET</span>
              </button>
            </div>
          </form>

          <p className="text-xs text-[#163B64]/65 mt-6 pt-5 border-t border-[#0B1F3A]/8 leading-relaxed">
            Akses jurnal dilindungi verifikasi nomor HP orang tua/wali yang terdaftar di ma&apos;had sehingga data, bukti foto, dan rekaman ananda tidak dapat dibuka oleh wali santri lain.
          </p>
        </section>
      </main>
    </div>
  );
}
