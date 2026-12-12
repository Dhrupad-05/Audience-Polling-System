import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Gavel,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { GoogleSignInGate } from '../components/GoogleSignInGate';
import { SharedCountdown } from '../components/SharedCountdown';
import { useAuth } from '../contexts/AuthContext';
import {
  ApiClientError,
  fetchJudgeRoster,
  getEstimatedServerNowMs,
  invalidateSessionCaches,
  submitJudgeScore,
} from '../lib/apiClient';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatScoreTwoDecimals } from '../shared/scoring';
import { isSessionActive } from '../shared/session';
import type { JudgeRosterParticipant, JudgeRosterResponse } from '../shared/types';

const ITEMS_PER_PAGE = 10;

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

export function JudgePage() {
  const { authReady, firebaseUser, me, refreshMe, signOut } = useAuth();
  const [roster, setRoster] = useState<JudgeRosterResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(
    null,
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedUid, setCopiedUid] = useState(false);

  // Score modal state
  const [scoringTarget, setScoringTarget] = useState<JudgeRosterParticipant | null>(null);
  const [selectedMark, setSelectedMark] = useState<number>(8);
  const [savingScore, setSavingScore] = useState(false);

  const isApprovedJudge =
    me?.registered && me.profile?.role === 'JUDGE' && me.profile.judgeVerified === true;
  const isPendingJudge =
    me?.registered && me.profile?.role === 'JUDGE' && me.profile.judgeVerified !== true;

  const loadRoster = useCallback(
    async (bypassCache = false) => {
      if (!isApprovedJudge) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const data = await fetchJudgeRoster(bypassCache);
        setRoster(data);
        setScoringTarget((curr) => {
          if (!curr) return null;
          const updated = data.participants.find((p) => p.performanceId === curr.performanceId);
          if (updated?.status === 'COMPLETED') {
            setToast({
              type: 'info',
              text: `Scores for ${updated.name} (${updated.rollNumber}) were locked and published.`,
            });
            return null;
          }
          return updated ?? curr;
        });
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorMsg(err.message);
          if (err.code === 'JUDGE_PENDING_APPROVAL') {
            void refreshMe(true);
          }
        } else {
          setErrorMsg('Unable to load participant roster. Please retry.');
        }
      } finally {
        setLoading(false);
      }
    },
    [isApprovedJudge, refreshMe],
  );

  useEffect(() => {
    if (isApprovedJudge) {
      void loadRoster(false);
    }
  }, [isApprovedJudge, loadRoster]);

  const handleCountdownExpire = useCallback(() => {
    invalidateSessionCaches();
    void loadRoster(true);
  }, [loadRoster]);

  // Real-time listener on own users/{uid} document to unlock/revoke Judge access live
  useEffect(() => {
    if (!authReady || !firebaseUser || me?.profile?.role !== 'JUDGE') return;
    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);
    const unsub = onSnapshot(
      userRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const remoteVerified = data.judgeVerified === true;
        if (remoteVerified !== (me.profile?.judgeVerified === true)) {
          invalidateSessionCaches();
          void refreshMe(true);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      },
    );
    return unsub;
  }, [authReady, firebaseUser, me?.profile?.role, me?.profile?.judgeVerified, refreshMe]);

  // Real-time listener on eventState/current so Judges see live voting & Admin locks automatically
  useEffect(() => {
    if (!authReady || !firebaseUser || !isApprovedJudge) return;
    const stateRef = doc(db, 'eventState', 'current');
    let firstSnapshot = true;
    const unsub = onSnapshot(
      stateRef,
      () => {
        if (firstSnapshot) {
          firstSnapshot = false;
          return;
        }
        invalidateSessionCaches();
        void loadRoster(true);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'eventState/current');
      },
    );
    return unsub;
  }, [authReady, firebaseUser, isApprovedJudge, loadRoster]);

  const filteredParticipants = useMemo(() => {
    const list = roster?.participants ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.rollNumber.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
    );
  }, [roster?.participants, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredParticipants.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedParticipants = useMemo(
    () =>
      filteredParticipants.slice(
        (safePage - 1) * ITEMS_PER_PAGE,
        safePage * ITEMS_PER_PAGE,
      ),
    [filteredParticipants, safePage],
  );

  const showToast = (type: 'success' | 'info' | 'error', text: string) => {
    setToast({ type, text });
  };

  if (!me?.registered || me.profile?.role !== 'JUDGE') {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <GoogleSignInGate
          targetRole="JUDGE"
          title="Judge Panel"
          subtitle="Sign in with your Google account to register as an event Judge. New judge accounts remain pending until verified by the NSS SCSE organizer."
          domainNote="Any valid Google email format (such as Gmail or faculty @kiit.ac.in) is accepted for Judges—no roll-number email check applies."
        />
      </main>
    );
  }

  if (isPendingJudge) {
    const uid = me.uid;
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <div className="size-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
              <ShieldAlert className="size-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-amber-700">Awaiting Verification</p>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#1D1D1F]">
                Judge Approval Pending
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#6E6E73] leading-relaxed mb-6">
            Your Google account (<span className="font-medium text-[#1D1D1F]">{me.email}</span>) is
            registered as a Judge and awaiting organizer verification. Once the organizer approves
            your account, this dashboard will unlock automatically.
          </p>

          <div className="rounded-xl bg-[#F5F5F7] border border-slate-200/80 p-4 mb-6">
            <p className="text-xs font-medium text-[#6E6E73] mb-1.5">
              Your Firebase UID (share with organizer)
            </p>
            <div className="flex items-center justify-between gap-3">
              <code className="font-mono-tabular text-xs sm:text-sm text-[#1D1D1F] break-all">
                {uid}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(uid);
                  setCopiedUid(true);
                  window.setTimeout(() => setCopiedUid(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-[#1D1D1F] hover:bg-slate-50 shrink-0 cursor-pointer"
              >
                {copiedUid ? <Check className="size-3.5 text-[#15803D]" /> : <Copy className="size-3.5" />}
                {copiedUid ? 'Copied' : 'Copy UID'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void refreshMe(true)}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#282D78] hover:bg-[#1E2460] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="size-4" />
              Check Verification Status
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[44px] inline-flex items-center px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-[#F5F5F7] text-sm font-medium text-[#1D1D1F] cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </main>
    );
  }

  const handleOpenScoreModal = (row: JudgeRosterParticipant) => {
    if (row.status === 'COMPLETED') {
      showToast(
        'info',
        `Scoring is already finalized and locked for ${row.name} (${row.rollNumber}).`,
      );
      return;
    }
    setScoringTarget(row);
    setSelectedMark(row.myScore ?? 8);
  };

  const handleSaveScore = async () => {
    if (!scoringTarget) return;
    setSavingScore(true);
    try {
      await submitJudgeScore(scoringTarget.performanceId, selectedMark);
      showToast(
        'success',
        `Saved mark ${selectedMark}/10 for ${scoringTarget.name} (${scoringTarget.rollNumber}).`,
      );
      setScoringTarget(null);
      await loadRoster(true);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to save score. Please try again.';
      showToast('error', msg);
    } finally {
      setSavingScore(false);
    }
  };

  const activeSession = roster?.activeSession;
  const activeSessionLive =
    activeSession?.activeSessionId &&
    isSessionActive(activeSession.endsAtMs, getEstimatedServerNowMs());

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73] mb-1">
            <Gavel className="size-3.5 text-[#282D78]" />
            <span>Verified Judge</span>
            <span aria-hidden="true">·</span>
            <span>{me.displayName}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
            Judge Scoring Dashboard
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void loadRoster(true)}
          disabled={loading}
          className="self-start sm:self-auto min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#1D1D1F] transition-colors cursor-pointer"
        >
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Roster
        </button>
      </div>

      {/* Live Voting Banner (read-only status for Judges) */}
      {activeSessionLive && activeSession && activeSession.endsAtMs && (
        <div className="bg-white border border-[#D92B2B]/30 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#D92B2B] mb-0.5">
              Live 3-Minute Audience Voting Active
            </p>
            <p className="text-base font-bold text-[#1D1D1F]">
              {activeSession.participantName}{' '}
              <span className="font-mono-tabular text-sm font-medium text-[#6E6E73]">
                ({activeSession.rollNumber})
              </span>
            </p>
          </div>
          <div className="sm:w-64">
            <SharedCountdown
              endsAtMs={activeSession.endsAtMs}
              onExpire={handleCountdownExpire}
            />
          </div>
        </div>
      )}

      {/* Feedback Toast Banner */}
      {toast && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : toast.type === 'error'
                ? 'bg-red-50 border-red-200 text-[#B91C1C]'
                : 'bg-slate-100 border-slate-300 text-[#1D1D1F]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toast.type === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0" />
            ) : (
              <AlertCircle className="size-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-[#B91C1C] flex items-center gap-2.5"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Datatable Card */}
      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        {/* Search Toolbar */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="size-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="judge-roster-search" className="sr-only">
              Search by Roll No or Name
            </label>
            <input
              id="judge-roster-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Roll No or Name..."
              className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#F5F5F7] border border-slate-200 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#282D78]/30 focus:border-[#282D78] focus:bg-white transition-colors"
            />
          </div>

          <div className="text-xs sm:text-sm text-[#6E6E73] flex items-center gap-2 tabular-nums">
            <span>
              {filteredParticipants.length}{' '}
              {filteredParticipants.length === 1 ? 'participant' : 'participants'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Enter 1–10 marks; organizer finalizes results</span>
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading && !roster ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : pagedParticipants.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-[#1D1D1F] mb-1">
              {searchQuery ? 'No matching participants' : 'No participants registered yet'}
            </p>
            <p className="text-xs text-[#6E6E73]">
              {searchQuery
                ? 'Try searching a different Roll No or Name.'
                : 'Registered @kiit.ac.in participants will appear here automatically.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8F9FB] border-b border-slate-200 text-xs font-semibold text-[#6E6E73]">
                    <th className="py-3.5 px-5">Roll No</th>
                    <th className="py-3.5 px-5">Name</th>
                    <th className="py-3.5 px-5">Give Score</th>
                    <th className="py-3.5 px-5 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pagedParticipants.map((row) => {
                    const isDone = row.status === 'COMPLETED';
                    return (
                      <tr key={row.performanceId} className="hover:bg-[#FAFAFC] transition-colors">
                        <td className="py-3.5 px-5 font-mono-tabular font-semibold text-[#1D1D1F] whitespace-nowrap">
                          {row.rollNumber}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <span className="size-9 rounded-full bg-[#282D78]/10 text-[#282D78] font-semibold text-xs flex items-center justify-center shrink-0">
                              {getInitials(row.name)}
                            </span>
                            <div>
                              <p className="font-semibold text-[#1D1D1F]">{row.name}</p>
                              <p className="text-xs text-[#6E6E73]">
                                {isDone
                                  ? 'Completed · Locked'
                                  : row.status === 'IN_PROGRESS'
                                    ? 'Judging in progress'
                                    : 'Registered'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <button
                            type="button"
                            disabled={isDone}
                            onClick={() => handleOpenScoreModal(row)}
                            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                              isDone
                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                : row.myScore !== null
                                  ? 'bg-[#282D78]/10 border-[#282D78]/25 text-[#282D78] hover:bg-[#282D78]/15 cursor-pointer'
                                  : 'bg-[#282D78] border-[#282D78] text-white hover:bg-[#1E2460] cursor-pointer'
                            }`}
                          >
                            {isDone
                              ? row.myScore !== null
                                ? `Locked: ${row.myScore}/10`
                                : 'Score Locked'
                              : row.myScore !== null
                                ? `My Mark: ${row.myScore}/10`
                                : 'Give Score'}
                          </button>
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2.5">
                            <span className="font-mono-tabular font-bold text-[#1D1D1F]">
                              {isDone
                                ? `${formatScoreTwoDecimals(row.finalScore)} / 10`
                                : '0.00'}
                            </span>
                            {isDone && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                                <CheckCircle2 className="size-3.5" />
                                Published
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (390px phone responsive) */}
            <div className="md:hidden divide-y divide-slate-200">
              {pagedParticipants.map((row) => {
                const isDone = row.status === 'COMPLETED';
                return (
                  <div key={row.performanceId} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono-tabular text-xs font-semibold text-[#282D78]">
                          {row.rollNumber}
                        </p>
                        <p className="font-semibold text-base text-[#1D1D1F]">{row.name}</p>
                        <p className="text-xs text-[#6E6E73]">
                          {isDone
                            ? 'Completed · Locked'
                            : row.status === 'IN_PROGRESS'
                              ? 'Judging in progress'
                              : 'Registered'}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-[#6E6E73]">Score</p>
                        <p className="font-mono-tabular text-base font-bold text-[#1D1D1F]">
                          {isDone
                            ? `${formatScoreTwoDecimals(row.finalScore)} / 10`
                            : '0.00'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isDone}
                      onClick={() => handleOpenScoreModal(row)}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        isDone
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          : row.myScore !== null
                            ? 'bg-[#282D78]/10 border-[#282D78]/25 text-[#282D78]'
                            : 'bg-[#282D78] border-[#282D78] text-white'
                      }`}
                    >
                      {isDone
                        ? row.myScore !== null
                          ? `Locked: ${row.myScore}/10`
                          : 'Score Locked'
                        : row.myScore !== null
                          ? `Update Mark (${row.myScore}/10)`
                          : 'Give Score'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            {totalPages > 1 && (
              <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-4 text-xs sm:text-sm text-[#6E6E73]">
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
          </>
        )}
      </section>

      {/* Give Score Modal (1–10 Integer Selector) */}
      {scoringTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="score-modal-title"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="font-mono-tabular text-xs font-semibold text-[#282D78]">
                  {scoringTarget.rollNumber}
                </p>
                <h2
                  id="score-modal-title"
                  className="font-display text-lg font-bold text-[#1D1D1F]"
                >
                  Give Marks — {scoringTarget.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setScoringTarget(null)}
                aria-label="Close score dialog"
                className="p-2 rounded-lg text-[#6E6E73] hover:bg-[#F5F5F7] cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <p className="text-xs text-[#6E6E73] mb-4">
              Select an integer mark from 1 to 10. You can update your mark until the organizer
              completes and locks this performance.
            </p>

            <div className="grid grid-cols-5 gap-2 mb-6">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                const active = selectedMark === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSelectedMark(val)}
                    className={`min-h-[46px] rounded-xl font-mono-tabular text-base font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#282D78] border-[#282D78] text-white'
                        : 'bg-[#F5F5F7] border-slate-200 text-[#1D1D1F] hover:border-[#282D78]/40'
                    }`}
                  >
                    {val}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setScoringTarget(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingScore}
                onClick={() => void handleSaveScore()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#282D78] hover:bg-[#1E2460] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {savingScore ? 'Saving...' : `Save Mark (${selectedMark}/10)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
