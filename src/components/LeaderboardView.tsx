import { useEffect, useState } from 'react';
import { Award, Medal, Search, Trophy, Users } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ClassItem, HolidayPeriod, LeaderboardEntry } from '../types/domain.ts';

interface LeaderboardViewProps {
  classes: ClassItem[];
  defaultPeriodId?: string;
  authRole?: 'parent' | 'admin' | 'public';
  highlightStudentId?: string;
}

export function LeaderboardView({
  classes,
  defaultPeriodId = '',
  authRole = 'public',
  highlightStudentId,
}: LeaderboardViewProps) {
  const [periodId, setPeriodId] = useState(defaultPeriodId);
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [periods, setPeriods] = useState<HolidayPeriod[]>([]);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (periodId) params.set('periodId', periodId);
        if (classId) params.set('classId', classId);
        if (search.trim()) params.set('search', search.trim());

        const data = await apiFetch<{
          enabled: boolean;
          periodId?: string;
          periods: HolidayPeriod[];
          entries: LeaderboardEntry[];
        }>(`/api/leaderboard?${params.toString()}`, { authRole });

        if (!active) return;
        setEnabled(data.enabled);
        setPeriods(data.periods);
        setEntries(data.entries);
        if (!periodId && data.periodId) {
          setPeriodId(data.periodId);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat leaderboard.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [periodId, classId, search, authRole]);

  if (!enabled && authRole !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-8 text-center shadow-xs">
        <Trophy className="w-10 h-10 text-[#163B64]/40 mx-auto mb-3" />
        <h3 className="text-lg font-semibold text-[#0B1F3A]">Leaderboard Sedang Dinonaktifkan</h3>
        <p className="text-sm text-[#163B64]/75 mt-1 max-w-md mx-auto">
          Pengurus Ma&apos;had An-Nama&apos; sedang menonaktifkan tampilan peringkat untuk periode ini.
        </p>
      </div>
    );
  }

  const topThree = entries.slice(0, 3);
  const podiumOrder = [topThree[1], topThree[0], topThree[2]].filter(Boolean) as LeaderboardEntry[];

  return (
    <div className="space-y-6">
      {/* Motivational Notice */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 sm:p-5 flex items-start gap-3.5 shadow-xs">
        <div className="w-10 h-10 rounded-xl bg-[#F4F7FB] text-[#2878B9] flex items-center justify-center shrink-0">
          <Award className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-[#0B1F3A]">Leaderboard Prestasi Santri</h2>
          <p className="text-xs sm:text-sm text-[#163B64]/80 mt-0.5 leading-relaxed">
            Leaderboard merupakan sarana motivasi dan apresiasi untuk menyemangati ananda selama liburan, bukan satu-satunya ukuran keberhasilan santri.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Periode Liburan</label>
          <select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Filter Kelas</label>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 px-3 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
          >
            <option value="">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#163B64] mb-1">Cari Nama Santri</label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#163B64]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ketik nama santri..."
              className="w-full h-11 rounded-xl border border-[#0B1F3A]/15 pl-9 pr-3 text-sm text-[#0B1F3A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2878B9]"
            />
          </div>
        </div>
      </div>

      {error ? (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-2xl p-4 text-sm">
          {error}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-44 rounded-2xl bg-white border border-[#0B1F3A]/8 animate-pulse" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 p-10 text-center">
          <Users className="w-9 h-9 text-[#163B64]/35 mx-auto mb-2" />
          <p className="text-sm font-medium text-[#0B1F3A]">Belum ada data peringkat yang sesuai filter.</p>
        </div>
      ) : (
        <>
          {/* Top 3 Podium */}
          {topThree.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              {podiumOrder.map((entry) => {
                const isFirst = entry.rank === 1;
                const isSecond = entry.rank === 2;
                const isMe = highlightStudentId === entry.studentId;
                return (
                  <div
                    key={entry.studentId}
                    className={`rounded-2xl p-5 border transition-all ${
                      isFirst
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A] shadow-md md:order-2 md:pb-8'
                        : isSecond
                          ? 'bg-white text-[#0B1F3A] border-[#2878B9]/30 shadow-xs md:order-1'
                          : 'bg-white text-[#0B1F3A] border-[#0B1F3A]/10 shadow-xs md:order-3'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold font-mono-num text-sm ${
                            isFirst
                              ? 'bg-[#2878B9] text-white'
                              : isSecond
                                ? 'bg-[#E6EEF7] text-[#0B1F3A]'
                                : 'bg-[#F4F7FB] text-[#163B64]'
                          }`}
                        >
                          #{entry.rank}
                        </div>
                        <span
                          className={`text-xs font-medium ${
                            isFirst ? 'text-white/75' : 'text-[#163B64]/75'
                          }`}
                        >
                          {isFirst ? 'Peringkat Utama' : isSecond ? 'Peringkat Kedua' : 'Peringkat Ketiga'}
                        </span>
                      </div>
                      {isFirst ? (
                        <Trophy className="w-5 h-5 text-amber-300 shrink-0" />
                      ) : (
                        <Medal className="w-5 h-5 text-[#2878B9] shrink-0" />
                      )}
                    </div>

                    <h3 className="text-base font-bold truncate">
                      {entry.displayName} {isMe ? '(Ananda)' : ''}
                    </h3>
                    <p className={`text-xs mt-0.5 ${isFirst ? 'text-white/75' : 'text-[#163B64]/70'}`}>
                      {entry.className}
                    </p>

                    <div
                      className={`mt-4 pt-3 border-t grid grid-cols-3 gap-2 text-center ${
                        isFirst ? 'border-white/15' : 'border-[#0B1F3A]/8'
                      }`}
                    >
                      <div>
                        <span className={`block text-[11px] ${isFirst ? 'text-white/65' : 'text-[#163B64]/65'}`}>
                          Progres
                        </span>
                        <span className="text-sm font-bold font-mono-num">{entry.completionPercent}%</span>
                      </div>
                      <div>
                        <span className={`block text-[11px] ${isFirst ? 'text-white/65' : 'text-[#163B64]/65'}`}>
                          Bonus
                        </span>
                        <span className="text-sm font-bold font-mono-num">+{entry.totalBonus}</span>
                      </div>
                      <div>
                        <span className={`block text-[11px] ${isFirst ? 'text-white/65' : 'text-[#163B64]/65'}`}>
                          Skor
                        </span>
                        <span className="text-sm font-bold font-mono-num">{entry.achievementScore}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Ranking Table */}
          <div className="bg-white rounded-2xl border border-[#0B1F3A]/8 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#0B1F3A]/10 bg-[#F4F7FB] text-xs font-semibold text-[#163B64]">
                    <th className="py-3 px-4 w-16">Peringkat</th>
                    <th className="py-3 px-4">Nama Santri</th>
                    <th className="py-3 px-4">Kelas</th>
                    <th className="py-3 px-4 text-right">Progres Keseluruhan</th>
                    <th className="py-3 px-4 text-right">Total Bonus</th>
                    <th className="py-3 px-4 text-right">Skor Prestasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0B1F3A]/8 text-sm">
                  {entries.map((e) => {
                    const isMe = highlightStudentId === e.studentId;
                    return (
                      <tr
                        key={e.studentId}
                        className={`transition-colors ${
                          isMe ? 'bg-[#E6EEF7]/60' : 'hover:bg-[#F4F7FB]/70'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono-num font-bold text-[#0B1F3A]">#{e.rank}</td>
                        <td className="py-3 px-4 font-medium text-[#0B1F3A]">
                          {e.displayName}
                          {isMe ? (
                            <span className="ml-2 text-xs font-semibold text-[#2878B9]">(Ananda)</span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-[#163B64]">{e.className}</td>
                        <td className="py-3 px-4 text-right font-mono-num text-[#0B1F3A]">
                          {e.completionPercent}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-[#2878B9] font-medium">
                          +{e.totalBonus}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-[#0B1F3A]">
                          {e.achievementScore}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
