import { BarChart3 } from 'lucide-react';

interface DailyPoint {
  label: string;
  taskDate: string;
  avgProgress: number;
  completedCount?: number;
}

export function DailyProgressBarChart({
  data,
  title = 'Progres Jurnal Harian',
  subtitle = 'Rata-rata persentase penyelesaian per hari',
}: {
  data: DailyPoint[];
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs">
      <div className="flex items-start justify-between gap-3 mb-5">
        <div>
          <h3 className="text-base font-semibold text-[#0B1F3A]">{title}</h3>
          <p className="text-xs text-[#163B64]/70 mt-0.5">{subtitle}</p>
        </div>
        <BarChart3 className="w-4 h-4 text-[#2878B9] shrink-0 mt-1" />
      </div>

      {data.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-sm text-[#163B64]/60">
          Belum ada data progres harian pada periode ini.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-end gap-2.5 h-44 pt-4 border-b border-[#0B1F3A]/10">
            {data.map((d) => {
              const clamped = Math.max(0, Math.min(100, d.avgProgress));
              return (
                <div key={d.taskDate + d.label} className="flex-1 min-w-[36px] flex flex-col items-center h-full justify-end group">
                  <span className="text-[11px] font-mono-num font-medium text-[#163B64] mb-1.5">
                    {clamped}%
                  </span>
                  <div className="w-full max-w-[44px] bg-[#F4F7FB] rounded-t-lg h-[120px] flex items-end overflow-hidden border border-[#0B1F3A]/5">
                    <div
                      style={{ height: `${Math.max(clamped, 3)}%` }}
                      className="w-full bg-[#2878B9] group-hover:bg-[#163B64] transition-colors rounded-t-md"
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-2.5">
            {data.map((d) => (
              <div key={d.taskDate + '_lbl'} className="flex-1 min-w-[36px] text-center">
                <span className="text-xs font-medium text-[#0B1F3A] block truncate">{d.label}</span>
                <span className="text-[11px] text-[#163B64]/65 font-mono-num block truncate">
                  {d.taskDate.slice(5)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface ClassPoint {
  classId: string;
  className: string;
  studentCount: number;
  avgProgress: number;
  avgScore: number;
}

export function ClassComparisonChart({ data }: { data: ClassPoint[] }) {
  return (
    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs">
      <div className="mb-5">
        <h3 className="text-base font-semibold text-[#0B1F3A]">Progres Berdasarkan Kelas</h3>
        <p className="text-xs text-[#163B64]/70 mt-0.5">
          Perbandingan rata-rata ketuntasan dan skor prestasi tiap kelas
        </p>
      </div>

      {data.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-sm text-[#163B64]/60">
          Belum ada data kelas.
        </div>
      ) : (
        <div className="space-y-3.5">
          {data.map((c) => {
            const pct = Math.max(0, Math.min(100, c.avgProgress));
            return (
              <div key={c.classId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-[#0B1F3A] truncate">{c.className}</span>
                    <span className="text-xs text-[#163B64]/65 font-mono-num shrink-0">
                      {c.studentCount} santri
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-mono-num shrink-0">
                    <span className="text-[#2878B9] font-semibold">{pct}%</span>
                    <span className="text-[#163B64]/45" aria-hidden="true">·</span>
                    <span className="text-[#0B1F3A]">Skor {c.avgScore}</span>
                  </div>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#F4F7FB] overflow-hidden border border-[#0B1F3A]/5">
                  <div
                    style={{ width: `${pct}%` }}
                    className="h-full bg-[#163B64] rounded-full transition-all duration-300"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function TaskCompletionBreakdown({
  completed,
  incomplete,
}: {
  completed: number;
  incomplete: number;
}) {
  const total = completed + incomplete;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs">
      <div className="mb-4">
        <h3 className="text-base font-semibold text-[#0B1F3A]">Perbandingan Penyelesaian Tugas</h3>
        <p className="text-xs text-[#163B64]/70 mt-0.5">
          Rasio tugas yang memenuhi target dibanding belum selesai
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
        <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
          <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120">
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="#E6EEF7"
              strokeWidth="12"
            />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="#2878B9"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xl font-bold font-mono-num text-[#0B1F3A]">{pct}%</span>
            <span className="text-[11px] text-[#163B64]/70">Selesai</span>
          </div>
        </div>

        <div className="flex-1 w-full space-y-3">
          <div className="flex items-center justify-between py-2 border-b border-[#0B1F3A]/8">
            <span className="text-sm text-[#163B64]">Tugas Memenuhi Target</span>
            <span className="text-sm font-semibold font-mono-num text-[#0B1F3A]">{completed}</span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-[#0B1F3A]/8">
            <span className="text-sm text-[#163B64]">Belum Selesai / Menunggu</span>
            <span className="text-sm font-semibold font-mono-num text-[#0B1F3A]">{incomplete}</span>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm font-medium text-[#0B1F3A]">Total Penugasan Santri</span>
            <span className="text-sm font-bold font-mono-num text-[#2878B9]">{total}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PeriodPoint {
  periodId: string;
  periodName: string;
  avgProgress: number;
  avgScore: number;
  startedStudents: number;
}

export function MultiPeriodTrendChart({ data }: { data: PeriodPoint[] }) {
  return (
    <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-5 shadow-xs">
      <div className="mb-5">
        <h3 className="text-base font-semibold text-[#0B1F3A]">Perkembangan Seluruh Periode</h3>
        <p className="text-xs text-[#163B64]/70 mt-0.5">
          Perbandingan progres antar periode liburan yang tersimpan permanen
        </p>
      </div>

      {data.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-sm text-[#163B64]/60">
          Belum ada riwayat periode.
        </div>
      ) : (
        <div className="space-y-4">
          {data.map((p) => (
            <div key={p.periodId} className="space-y-1.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-[#0B1F3A] truncate">{p.periodName}</span>
                <span className="text-xs font-mono-num text-[#163B64] shrink-0">
                  {p.avgProgress}% · Skor rata-rata {p.avgScore} · {p.startedStudents} aktif
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#F4F7FB] overflow-hidden border border-[#0B1F3A]/5">
                <div
                  style={{ width: `${Math.max(2, Math.min(100, p.avgProgress))}%` }}
                  className="h-full bg-[#2878B9] rounded-full"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
