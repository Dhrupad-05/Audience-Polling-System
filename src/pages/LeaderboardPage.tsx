import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import { ApiClientError, fetchLeaderboard } from '../lib/apiClient';
import { formatScoreTwoDecimals } from '../shared/scoring';
import type { LeaderboardEntry } from '../shared/types';

const ITEMS_PER_PAGE = 15;

export function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const loadData = useCallback(async (bypassCache = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchLeaderboard(bypassCache);
      setEntries(data.entries);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load the leaderboard right now.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (entry) =>
        entry.rollNumber.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q),
    );
  }, [entries, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedEntries = useMemo(
    () =>
      filteredEntries.slice(
        (safePage - 1) * ITEMS_PER_PAGE,
        safePage * ITEMS_PER_PAGE,
      ),
    [filteredEntries, safePage],
  );

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73] mb-1">
            <Trophy className="size-3.5 text-[#D92B2B]" />
            <span>NSS SCSE KIIT University</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
            Event Leaderboard
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void loadData(true)}
          disabled={loading}
          className="self-start sm:self-auto min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#1D1D1F] transition-colors cursor-pointer"
        >
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-[#B91C1C] flex items-center gap-2.5"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="size-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="leaderboard-search" className="sr-only">
              Search by Roll No or Name
            </label>
            <input
              id="leaderboard-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Roll No or Name..."
              className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#F5F5F7] border border-slate-200 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#282D78]/30 focus:border-[#282D78] focus:bg-white transition-colors"
            />
          </div>

          <span className="text-xs sm:text-sm text-[#6E6E73] tabular-nums">
            {filteredEntries.length} {filteredEntries.length === 1 ? 'participant' : 'participants'}
          </span>
        </div>

        {/* Exact 3-Column Table: Roll No, Name, Score */}
        {loading && entries.length === 0 ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FB] border-b border-slate-200 text-xs font-semibold text-[#6E6E73]">
                  <th className="py-3.5 px-4 sm:px-6">Roll No</th>
                  <th className="py-3.5 px-4 sm:px-6">Name</th>
                  <th className="py-3.5 px-4 sm:px-6 text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pagedEntries.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 px-4 sm:px-6 text-center">
                      <p className="text-sm font-semibold text-[#1D1D1F] mb-1">
                        {searchQuery ? 'No matching participants' : 'No participants listed yet'}
                      </p>
                      <p className="text-xs text-[#6E6E73]">
                        {searchQuery
                          ? 'Try a different Roll No or Name.'
                          : 'Participants registered through the Participant Panel appear here with an initial score of 0.00.'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  pagedEntries.map((entry) => (
                    <tr key={entry.rollNumber} className="hover:bg-[#FAFAFC] transition-colors">
                      <td className="py-3.5 px-4 sm:px-6 font-mono-tabular font-semibold text-[#282D78] whitespace-nowrap">
                        {entry.rollNumber}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 font-medium text-[#1D1D1F]">
                        {entry.name}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-right font-mono-tabular font-bold text-[#1D1D1F] whitespace-nowrap">
                        {formatScoreTwoDecimals(entry.score)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 flex items-center justify-between gap-4 text-xs sm:text-sm text-[#6E6E73]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
              >
                <ChevronLeft className="size-4" />
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
              >
                Next
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
