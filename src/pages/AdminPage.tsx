import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { SharedCountdown } from '../components/SharedCountdown';
import {
  ApiClientError,
  claimAdminSecret,
  clearAllClientCaches,
  completeAdminPerformance,
  deleteAllAdminData,
  fetchAdminJudges,
  fetchAdminPerformances,
  fetchAdminStatus,
  getEstimatedServerNowMs,
  loginAdminSecret,
  startAdminAudienceVoting,
  verifyAdminJudge,
} from '../lib/apiClient';
import { formatScoreTwoDecimals } from '../shared/scoring';
import { isSessionActive } from '../shared/session';
import type {
  AdminJudgeRecord,
  AdminPerformanceRow,
  AdminPerformancesResponse,
  AdminStatusResponse,
} from '../shared/types';

type AdminTab = 'judges' | 'audience';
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

export function AdminPage() {
  const [statusLoading, setStatusLoading] = useState(true);
  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('judges');

  // Unlock / First-run setup form state (strictly held in JS memory)
  const [secretInput, setSecretInput] = useState('');
  const [confirmSecretInput, setConfirmSecretInput] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Part 1: Judges table state
  const [judges, setJudges] = useState<AdminJudgeRecord[]>([]);
  const [judgesLoading, setJudgesLoading] = useState(false);
  const [judgesError, setJudgesError] = useState<string | null>(null);
  const [judgeSearchQuery, setJudgeSearchQuery] = useState('');
  const [verifyingUid, setVerifyingUid] = useState<string | null>(null);

  // Part 2: Audience Voting & Completion state
  const [perfData, setPerfData] = useState<AdminPerformancesResponse | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);
  const [perfSearchQuery, setPerfSearchQuery] = useState('');
  const [perfPage, setPerfPage] = useState(1);
  const [submittingActionId, setSubmittingActionId] = useState<string | null>(null);
  const [confirmCompleteTarget, setConfirmCompleteTarget] = useState<AdminPerformanceRow | null>(
    null,
  );
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);
  const [deletingAllData, setDeletingAllData] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(
    null,
  );

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    setAuthError(null);
    try {
      const status = await fetchAdminStatus();
      setAdminStatus(status);
    } catch (err) {
      setAuthError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach admin verification service.',
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSessionExpired = useCallback(() => {
    setAdminToken(null);
    setConfirmCompleteTarget(null);
    setConfirmDeleteAllOpen(false);
    setDeletingAllData(false);
    setAuthError('Admin session expired. Please re-enter the admin secret.');
  }, []);

  const loadJudges = useCallback(
    async (token: string, silent = false) => {
      if (!silent) {
        setJudgesLoading(true);
      }
      setJudgesError(null);
      try {
        const res = await fetchAdminJudges(token);
        setJudges(res.judges);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          handleSessionExpired();
          return;
        }
        setJudgesError(
          err instanceof ApiClientError ? err.message : 'Unable to load registered judges.',
        );
      } finally {
        if (!silent) {
          setJudgesLoading(false);
        }
      }
    },
    [handleSessionExpired],
  );

  const loadPerformances = useCallback(
    async (token: string, silent = false) => {
      if (!silent) {
        setPerfLoading(true);
      }
      setPerfError(null);
      try {
        const res = await fetchAdminPerformances(token);
        setPerfData(res);
        setConfirmCompleteTarget((curr) => {
          if (!curr) return null;
          const updated = res.performances.find((p) => p.performanceId === curr.performanceId);
          if (!updated || updated.status === 'COMPLETED' || !updated.canComplete) {
            return null;
          }
          return updated;
        });
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          handleSessionExpired();
          return;
        }
        setPerfError(
          err instanceof ApiClientError ? err.message : 'Unable to load participant performances.',
        );
      } finally {
        if (!silent) {
          setPerfLoading(false);
        }
      }
    },
    [handleSessionExpired],
  );

  useEffect(() => {
    if (!adminToken) return;
    void loadJudges(adminToken);
    void loadPerformances(adminToken);
  }, [adminToken, loadJudges, loadPerformances]);

  // Background refresh every 5s when viewing Audience Voting & Completion so Judge marks update live
  useEffect(() => {
    if (!adminToken || activeTab !== 'audience') return;
    const timer = window.setInterval(() => {
      void loadPerformances(adminToken, true);
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [adminToken, activeTab, loadPerformances]);

  useEffect(() => {
    if (!confirmDeleteAllOpen || deletingAllData) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmDeleteAllOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteAllOpen, deletingAllData]);

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = secretInput.trim();
    if (!trimmed) {
      setAuthError('Please enter the admin secret.');
      return;
    }

    if (adminStatus?.needsSetup) {
      if (trimmed.length < 6) {
        setAuthError('Admin secret must be at least 6 characters.');
        return;
      }
      if (trimmed !== confirmSecretInput.trim()) {
        setAuthError('Secret entries do not match.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      const res = adminStatus?.needsSetup
        ? await claimAdminSecret(trimmed)
        : await loginAdminSecret(trimmed);
      setSecretInput('');
      setConfirmSecretInput('');
      setAdminToken(res.token);
      if (adminStatus?.needsSetup) {
        setAdminStatus({ envConfigured: false, needsSetup: false });
      }
    } catch (err) {
      setAuthError(
        err instanceof ApiClientError ? err.message : 'Unable to verify admin secret.',
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleVerifyJudge = async (judge: AdminJudgeRecord) => {
    if (!adminToken || judge.judgeVerified) return;
    setVerifyingUid(judge.uid);
    setToast(null);
    try {
      const res = await verifyAdminJudge(adminToken, judge.uid);
      setJudges((prev) =>
        prev.map((row) => (row.uid === judge.uid ? res.judge : row)),
      );
      setToast({
        type: 'success',
        text: `Verified ${res.judge.displayName} (${res.judge.email}). Their Judge dashboard is now unlocked.`,
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setToast({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not verify judge. Please retry.',
      });
    } finally {
      setVerifyingUid(null);
    }
  };

  const handleStartVote = async (row: AdminPerformanceRow) => {
    if (!adminToken) return;
    if (row.status === 'COMPLETED') {
      setToast({
        type: 'info',
        text: `All scoring and voting are already finalized for ${row.name} (${row.rollNumber}).`,
      });
      return;
    }
    if (row.audienceSessionState === 'USED') {
      setToast({
        type: 'info',
        text: `Audience voting has already been completed for ${row.name} (${row.rollNumber}).`,
      });
      return;
    }
    if (row.audienceSessionState === 'ACTIVE') {
      setToast({
        type: 'info',
        text: `Audience voting is currently active for ${row.name}.`,
      });
      return;
    }
    if (perfData && !perfData.eventConfig.audienceVotingEnabled) {
      setToast({
        type: 'info',
        text: 'Audience voting is currently disabled in event settings.',
      });
      return;
    }

    setSubmittingActionId(`vote:${row.performanceId}`);
    setToast(null);
    try {
      const res = await startAdminAudienceVoting(adminToken, row.performanceId);
      setToast({
        type: 'success',
        text: `3-minute audience voting started for ${res.participantName} (${res.rollNumber}).`,
      });
      await loadPerformances(adminToken, true);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setToast({
        type: 'error',
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Could not start audience voting. Please retry.',
      });
    } finally {
      setSubmittingActionId(null);
    }
  };

  const handleOpenCompleteConfirm = (row: AdminPerformanceRow) => {
    if (row.status === 'COMPLETED' || !row.canComplete) return;
    setConfirmCompleteTarget(row);
  };

  const handleConfirmComplete = async () => {
    const row = confirmCompleteTarget;
    if (!adminToken || !row || row.status === 'COMPLETED' || !row.canComplete) return;

    setSubmittingActionId(`complete:${row.performanceId}`);
    setToast(null);
    try {
      const res = await completeAdminPerformance(adminToken, row.performanceId);
      setConfirmCompleteTarget(null);
      setToast({
        type: 'success',
        text: `Result published for ${row.name} (${row.rollNumber}): ${formatScoreTwoDecimals(res.finalScore)} / 10. Scores locked & voting disabled.`,
      });
      await loadPerformances(adminToken, true);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setToast({
        type: 'error',
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Could not finalize performance. Please retry.',
      });
    } finally {
      setSubmittingActionId(null);
    }
  };

  const handleConfirmDeleteAll = async () => {
    if (!adminToken || deletingAllData) return;
    setDeletingAllData(true);
    setToast(null);
    try {
      const res = await deleteAllAdminData(adminToken);
      clearAllClientCaches();
      setConfirmDeleteAllOpen(false);
      setConfirmCompleteTarget(null);
      setJudges([]);
      setPerfData(null);
      setJudgeSearchQuery('');
      setPerfSearchQuery('');
      setPerfPage(1);
      setToast({
        type: 'success',
        text:
          res.deletedDocuments > 0
            ? `All platform data deleted (${res.deletedDocuments} ${res.deletedDocuments === 1 ? 'record' : 'records'} removed across ${res.deletedCollections.length} ${res.deletedCollections.length === 1 ? 'collection' : 'collections'}).`
            : 'All platform data cleared. No records remain in the database.',
      });
      await Promise.all([loadJudges(adminToken, true), loadPerformances(adminToken, true)]);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setConfirmDeleteAllOpen(false);
      setToast({
        type: 'error',
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Could not delete platform data. Please retry.',
      });
    } finally {
      setDeletingAllData(false);
    }
  };

  const handleLockPanel = () => {
    setAdminToken(null);
    setJudges([]);
    setPerfData(null);
    setJudgeSearchQuery('');
    setPerfSearchQuery('');
    setConfirmCompleteTarget(null);
    setConfirmDeleteAllOpen(false);
    setDeletingAllData(false);
    setToast(null);
    setAuthError(null);
  };

  const filteredJudges = useMemo(() => {
    const q = judgeSearchQuery.trim().toLowerCase();
    if (!q) return judges;
    return judges.filter(
      (j) =>
        j.displayName.toLowerCase().includes(q) || j.email.toLowerCase().includes(q),
    );
  }, [judges, judgeSearchQuery]);

  const filteredPerformances = useMemo(() => {
    const list = perfData?.performances ?? [];
    const q = perfSearchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.rollNumber.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
    );
  }, [perfData?.performances, perfSearchQuery]);

  useEffect(() => {
    setPerfPage(1);
  }, [perfSearchQuery]);

  const totalPerfPages = Math.max(1, Math.ceil(filteredPerformances.length / ITEMS_PER_PAGE));
  const safePerfPage = Math.min(perfPage, totalPerfPages);
  const pagedPerformances = useMemo(
    () =>
      filteredPerformances.slice(
        (safePerfPage - 1) * ITEMS_PER_PAGE,
        safePerfPage * ITEMS_PER_PAGE,
      ),
    [filteredPerformances, safePerfPage],
  );

  const pendingCount = useMemo(
    () => judges.filter((j) => !j.judgeVerified).length,
    [judges],
  );
  const verifiedCount = judges.length - pendingCount;
  const completedCount = useMemo(
    () => (perfData?.performances ?? []).filter((p) => p.status === 'COMPLETED').length,
    [perfData?.performances],
  );

  const activeSession = perfData?.activeSession;
  const activeSessionLive =
    activeSession?.activeSessionId &&
    isSessionActive(activeSession.endsAtMs, getEstimatedServerNowMs());

  const handleRefreshActiveTab = () => {
    if (!adminToken) return;
    if (activeTab === 'judges') {
      void loadJudges(adminToken);
    } else {
      void loadPerformances(adminToken);
    }
  };

  if (statusLoading) {
    return (
      <main className="max-w-md mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="h-6 w-40 bg-slate-100 rounded-lg animate-pulse" />
          <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
          <div className="h-11 w-full bg-slate-100 rounded-xl animate-pulse" />
          <div className="h-11 w-full bg-slate-100 rounded-xl animate-pulse" />
        </div>
      </main>
    );
  }

  if (!adminToken) {
    const isSetup = adminStatus?.needsSetup === true;
    return (
      <main className="max-w-md mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <div className="size-11 rounded-xl bg-[#282D78]/10 text-[#282D78] flex items-center justify-center shrink-0">
              <KeyRound className="size-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#282D78]">NSS SCSE Organizer Access</p>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#1D1D1F]">
                {isSetup ? 'Set Admin Secret' : 'Admin Panel Login'}
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#6E6E73] leading-relaxed mb-6">
            {isSetup
              ? 'Create an organizer admin secret to lock this panel. Once saved, only someone with this secret can verify Judges and manage audience voting.'
              : 'Enter the organizer admin secret configured for this server to verify Judges and manage audience voting & completion.'}
          </p>

          {authError && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-red-50 border border-red-200 p-3.5 text-sm text-[#B91C1C] flex items-start gap-2.5"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="admin-secret-input"
                className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
              >
                {isSetup ? 'New Admin Secret' : 'Admin Secret'}
              </label>
              <div className="relative">
                <input
                  id="admin-secret-input"
                  type={showSecret ? 'text' : 'password'}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder={isSetup ? 'Minimum 6 characters' : 'Enter admin secret'}
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 rounded-xl bg-[#F5F5F7] border border-slate-200 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#282D78]/30 focus:border-[#282D78] focus:bg-white transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Hide secret' : 'Show secret'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-slate-200/50 cursor-pointer"
                >
                  {showSecret ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="admin-secret-confirm"
                  className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                >
                  Confirm Admin Secret
                </label>
                <input
                  id="admin-secret-confirm"
                  type={showSecret ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmSecretInput}
                  onChange={(e) => setConfirmSecretInput(e.target.value)}
                  placeholder="Re-enter secret"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] border border-slate-200 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#282D78]/30 focus:border-[#282D78] focus:bg-white transition-colors"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#282D78] hover:bg-[#1E2460] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <ShieldCheck className="size-4" />
              {authSubmitting
                ? 'Verifying...'
                : isSetup
                  ? 'Save Secret & Open Panel'
                  : 'Unlock Admin Panel'}
            </button>
          </form>

          {isSetup && (
            <p className="mt-4 text-xs text-[#6E6E73] leading-relaxed">
              Tip: Setting <code className="font-mono-tabular">ADMIN_SECRET</code> in your server
              environment settings will override this initial secret automatically.
            </p>
          )}
        </div>
      </main>
    );
  }

  const isRefreshing = activeTab === 'judges' ? judgesLoading : perfLoading;

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73] mb-1">
            <ShieldCheck className="size-3.5 text-[#282D78]" />
            <span>Organizer Admin</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {activeTab === 'judges'
                ? `${pendingCount} Pending · ${verifiedCount} Verified Judges`
                : `${completedCount} Completed · ${(perfData?.performances ?? []).length} Participants`}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
            {activeTab === 'judges' ? 'Judge Verification Panel' : 'Audience Voting & Completion'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleRefreshActiveTab}
            disabled={isRefreshing || deletingAllData}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-sm font-medium text-[#1D1D1F] transition-colors cursor-pointer"
          >
            <RefreshCw className={`size-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setConfirmDeleteAllOpen(true)}
            disabled={deletingAllData}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-50/80 border border-red-200 hover:bg-red-100 hover:border-red-300 disabled:opacity-60 text-sm font-semibold text-[#B91C1C] transition-colors cursor-pointer"
          >
            <Trash2 className="size-4" />
            Delete All Data
          </button>
          <button
            type="button"
            onClick={handleLockPanel}
            disabled={deletingAllData}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-sm font-medium text-[#1D1D1F] transition-colors cursor-pointer"
          >
            <Lock className="size-4" />
            Lock
          </button>
        </div>
      </div>

      {/* Two-Part Section Switcher */}
      <div
        role="tablist"
        aria-label="Admin control sections"
        className="inline-flex flex-wrap gap-2 p-1.5 bg-white border border-slate-200 rounded-2xl shadow-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'judges'}
          onClick={() => setActiveTab('judges')}
          className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'judges'
              ? 'bg-[#282D78] text-white'
              : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]'
          }`}
        >
          <UserCheck className="size-4" />
          Judge Verification
          <span
            className={`font-mono-tabular text-xs px-1.5 py-0.5 rounded-md ${
              activeTab === 'judges'
                ? 'bg-white/20 text-white'
                : 'bg-slate-100 text-[#1D1D1F]'
            }`}
          >
            {judges.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audience'}
          onClick={() => setActiveTab('audience')}
          className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'audience'
              ? 'bg-[#282D78] text-white'
              : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]'
          }`}
        >
          <Radio className="size-4" />
          Audience Voting & Completion
          <span
            className={`font-mono-tabular text-xs px-1.5 py-0.5 rounded-md ${
              activeTab === 'audience'
                ? 'bg-white/20 text-white'
                : 'bg-slate-100 text-[#1D1D1F]'
            }`}
          >
            {(perfData?.performances ?? []).length}
          </span>
        </button>
      </div>

      {/* Live 3-Minute Voting Banner */}
      {activeTab === 'audience' && activeSessionLive && activeSession && activeSession.endsAtMs && (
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
              onExpire={() => {
                if (adminToken) {
                  void loadPerformances(adminToken, true);
                }
              }}
            />
          </div>
        </div>
      )}

      {/* Feedback Banner */}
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

      {/* PART 1: JUDGE VERIFICATION */}
      {activeTab === 'judges' ? (
        <>
          {judgesError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-[#B91C1C] flex items-center gap-2.5"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{judgesError}</span>
            </div>
          )}

          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="size-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <label htmlFor="admin-judge-search" className="sr-only">
                  Search Judges by Name or Email
                </label>
                <input
                  id="admin-judge-search"
                  type="search"
                  value={judgeSearchQuery}
                  onChange={(e) => setJudgeSearchQuery(e.target.value)}
                  placeholder="Search by Name or Email..."
                  className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#F5F5F7] border border-slate-200 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#282D78]/30 focus:border-[#282D78] focus:bg-white transition-colors"
                />
              </div>

              <p className="text-xs sm:text-sm text-[#6E6E73] tabular-nums">
                Showing {filteredJudges.length} of {judges.length}{' '}
                {judges.length === 1 ? 'judge' : 'judges'}
              </p>
            </div>

            {judgesLoading && judges.length === 0 ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : filteredJudges.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-[#1D1D1F] mb-1">
                  {judgeSearchQuery ? 'No matching judges found' : 'No judges registered yet'}
                </p>
                <p className="text-xs text-[#6E6E73]">
                  {judgeSearchQuery
                    ? 'Try a different name or email address.'
                    : 'Judges who sign in on the Judge Panel will appear here for one-click verification.'}
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8F9FB] border-b border-slate-200 text-xs font-semibold text-[#6E6E73]">
                        <th className="py-3.5 px-5">Name</th>
                        <th className="py-3.5 px-5">Email</th>
                        <th className="py-3.5 px-5">Status</th>
                        <th className="py-3.5 px-5 text-right">Verify</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredJudges.map((judge) => {
                        const isVerifying = verifyingUid === judge.uid;
                        return (
                          <tr key={judge.uid} className="hover:bg-[#FAFAFC] transition-colors">
                            <td className="py-3.5 px-5">
                              <div className="flex items-center gap-3">
                                <span className="size-9 rounded-full bg-[#282D78]/10 text-[#282D78] font-semibold text-xs flex items-center justify-center shrink-0">
                                  {getInitials(judge.displayName || judge.email)}
                                </span>
                                <span className="font-semibold text-[#1D1D1F]">
                                  {judge.displayName}
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-5 text-[#6E6E73] break-all">{judge.email}</td>
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              {judge.judgeVerified ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                                  <CheckCircle2 className="size-3.5" />
                                  Verified
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                                  Pending Approval
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                disabled={judge.judgeVerified || isVerifying}
                                aria-label={
                                  judge.judgeVerified
                                    ? `${judge.displayName} verified`
                                    : `Verify ${judge.displayName}`
                                }
                                onClick={() => void handleVerifyJudge(judge)}
                                className={`min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                  judge.judgeVerified
                                    ? 'bg-emerald-50 border-emerald-200 text-[#15803D] cursor-default'
                                    : 'bg-[#282D78] border-[#282D78] text-white hover:bg-[#1E2460] disabled:opacity-60 cursor-pointer'
                                }`}
                              >
                                <UserCheck className="size-3.5" />
                                {judge.judgeVerified
                                  ? 'Verified'
                                  : isVerifying
                                    ? 'Verifying...'
                                    : 'Verify'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card List */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredJudges.map((judge) => {
                    const isVerifying = verifyingUid === judge.uid;
                    return (
                      <div key={judge.uid} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-[#1D1D1F] truncate">
                            {judge.displayName}
                          </p>
                          <p className="text-xs text-[#6E6E73] break-all">{judge.email}</p>
                          <p
                            className={`text-xs font-semibold mt-1 ${
                              judge.judgeVerified ? 'text-[#15803D]' : 'text-amber-700'
                            }`}
                          >
                            {judge.judgeVerified ? 'Verified' : 'Pending Approval'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={judge.judgeVerified || isVerifying}
                          aria-label={
                            judge.judgeVerified
                              ? `${judge.displayName} verified`
                              : `Verify ${judge.displayName}`
                          }
                          onClick={() => void handleVerifyJudge(judge)}
                          className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold border shrink-0 transition-colors ${
                            judge.judgeVerified
                              ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                              : 'bg-[#282D78] border-[#282D78] text-white'
                          }`}
                        >
                          {judge.judgeVerified ? 'Verified' : isVerifying ? 'Verifying...' : 'Verify'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      ) : (
        /* PART 2: AUDIENCE VOTING & COMPLETION CONTROL */
        <>
          {perfError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-[#B91C1C] flex items-center gap-2.5"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{perfError}</span>
            </div>
          )}

          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="size-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <label htmlFor="admin-perf-search" className="sr-only">
                  Search Participants by Roll No or Name
                </label>
                <input
                  id="admin-perf-search"
                  type="search"
                  value={perfSearchQuery}
                  onChange={(e) => setPerfSearchQuery(e.target.value)}
                  placeholder="Search by Roll No or Name..."
                  className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#F5F5F7] border border-slate-200 text-sm text-[#1D1D1F] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#282D78]/30 focus:border-[#282D78] focus:bg-white transition-colors"
                />
              </div>

              <div className="text-xs sm:text-sm text-[#6E6E73] flex items-center gap-2 tabular-nums">
                <Users className="size-4 text-[#6E6E73]" />
                <span>
                  {filteredPerformances.length}{' '}
                  {filteredPerformances.length === 1 ? 'participant' : 'participants'}
                </span>
                {perfData && !perfData.eventConfig.audienceVotingEnabled && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 font-medium">Audience voting disabled</span>
                  </>
                )}
              </div>
            </div>

            {perfLoading && !perfData ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : pagedPerformances.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-[#1D1D1F] mb-1">
                  {perfSearchQuery ? 'No matching participants' : 'No participants registered yet'}
                </p>
                <p className="text-xs text-[#6E6E73]">
                  {perfSearchQuery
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
                        <th className="py-3.5 px-5">Start Vote</th>
                        <th className="py-3.5 px-5 text-right">Score / Complete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {pagedPerformances.map((row) => {
                        const isDone = row.status === 'COMPLETED';
                        const voteDisabled =
                          isDone ||
                          row.audienceSessionState !== 'NONE' ||
                          Boolean(perfData && !perfData.eventConfig.audienceVotingEnabled);
                        const completeDisabled = isDone || !row.canComplete;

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
                                      : row.judgeScoreCount > 0
                                        ? `${row.judgeScoreCount} judge ${row.judgeScoreCount === 1 ? 'mark' : 'marks'} submitted`
                                        : 'Awaiting judge marks'}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-5">
                              <button
                                type="button"
                                disabled={voteDisabled || submittingActionId === `vote:${row.performanceId}`}
                                onClick={() => void handleStartVote(row)}
                                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                                  voteDisabled
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                    : 'bg-[#D92B2B] border-[#D92B2B] text-white hover:bg-[#B91C1C] cursor-pointer'
                                }`}
                              >
                                {row.audienceSessionState === 'ACTIVE' && row.audienceSessionEndsAtMs ? (
                                  <SharedCountdown endsAtMs={row.audienceSessionEndsAtMs} compact />
                                ) : isDone ? (
                                  row.audienceSessionState === 'USED' ? (
                                    'Vote Done'
                                  ) : (
                                    'Voting Closed'
                                  )
                                ) : row.audienceSessionState === 'USED' ? (
                                  'Vote Done'
                                ) : submittingActionId === `vote:${row.performanceId}` ? (
                                  'Starting...'
                                ) : (
                                  <>
                                    <Vote className="size-3.5" />
                                    Start Vote
                                  </>
                                )}
                              </button>
                            </td>
                            <td className="py-3.5 px-5 text-right">
                              <div className="inline-flex items-center justify-end gap-3">
                                <span className="font-mono-tabular font-bold text-[#1D1D1F]">
                                  {isDone
                                    ? `${formatScoreTwoDecimals(row.finalScore)} / 10`
                                    : '0.00'}
                                </span>
                                {isDone ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border bg-emerald-50 border-emerald-200 text-emerald-700 cursor-not-allowed opacity-85 whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="size-3.5" />
                                    Published
                                  </button>
                                ) : row.judgeScoreCount > 0 ? (
                                  <button
                                    type="button"
                                    disabled={completeDisabled}
                                    title={
                                      row.audienceSessionState === 'ACTIVE'
                                        ? 'Disabled while 3-minute audience voting is running'
                                        : `Complete & publish final score for ${row.name}`
                                    }
                                    onClick={() => handleOpenCompleteConfirm(row)}
                                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                                      completeDisabled
                                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                        : 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700 cursor-pointer'
                                    }`}
                                  >
                                    {submittingActionId === `complete:${row.performanceId}`
                                      ? 'Publishing...'
                                      : row.audienceSessionState === 'ACTIVE'
                                        ? 'Complete (Voting Live)'
                                        : 'Complete'}
                                  </button>
                                ) : (
                                  <span className="text-xs text-[#6E6E73] whitespace-nowrap">
                                    Enter judge mark first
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
                  {pagedPerformances.map((row) => {
                    const isDone = row.status === 'COMPLETED';
                    const voteDisabled =
                      isDone ||
                      row.audienceSessionState !== 'NONE' ||
                      Boolean(perfData && !perfData.eventConfig.audienceVotingEnabled);
                    const completeDisabled = isDone || !row.canComplete;
                    const showCompleteAction = isDone || row.judgeScoreCount > 0;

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
                                : row.judgeScoreCount > 0
                                  ? `${row.judgeScoreCount} judge ${row.judgeScoreCount === 1 ? 'mark' : 'marks'} submitted`
                                  : 'Awaiting judge marks'}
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

                        <div className={`grid gap-2 ${showCompleteAction ? 'grid-cols-2' : 'grid-cols-1'}`}>
                          <button
                            type="button"
                            disabled={voteDisabled || submittingActionId === `vote:${row.performanceId}`}
                            onClick={() => void handleStartVote(row)}
                            className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                              voteDisabled
                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                : 'bg-[#D92B2B] border-[#D92B2B] text-white'
                            }`}
                          >
                            {row.audienceSessionState === 'ACTIVE'
                              ? 'Voting Live'
                              : isDone
                                ? row.audienceSessionState === 'USED'
                                  ? 'Vote Done'
                                  : 'Voting Closed'
                                : row.audienceSessionState === 'USED'
                                  ? 'Vote Done'
                                  : 'Start Vote'}
                          </button>

                          {showCompleteAction && (
                            <button
                              type="button"
                              disabled={completeDisabled}
                              onClick={() => handleOpenCompleteConfirm(row)}
                              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                                isDone
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 opacity-85 cursor-not-allowed'
                                  : completeDisabled
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                    : 'bg-emerald-600 border-emerald-600 text-white'
                              }`}
                            >
                              {isDone
                                ? 'Published'
                                : row.audienceSessionState === 'ACTIVE'
                                  ? 'Voting Live'
                                  : 'Complete'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination Footer */}
                {totalPerfPages > 1 && (
                  <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-4 text-xs sm:text-sm text-[#6E6E73]">
                    <span className="tabular-nums">
                      Page {safePerfPage} of {totalPerfPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safePerfPage <= 1}
                        onClick={() => setPerfPage((p) => Math.max(1, p - 1))}
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                      >
                        <ChevronLeft className="size-4" />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safePerfPage >= totalPerfPages}
                        onClick={() => setPerfPage((p) => Math.min(totalPerfPages, p + 1))}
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
        </>
      )}

      {/* Complete & Lock Confirmation Modal */}
      {confirmCompleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-complete-confirm-title"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="font-mono-tabular text-xs font-semibold text-emerald-700">
                  {confirmCompleteTarget.rollNumber}
                </p>
                <h2
                  id="admin-complete-confirm-title"
                  className="font-display text-lg font-bold text-[#1D1D1F]"
                >
                  Confirm & Complete Scoring
                </h2>
              </div>
              <button
                type="button"
                disabled={submittingActionId === `complete:${confirmCompleteTarget.performanceId}`}
                onClick={() => setConfirmCompleteTarget(null)}
                aria-label="Close confirmation dialog"
                className="p-2 rounded-lg text-[#6E6E73] hover:bg-[#F5F5F7] cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-[#1D1D1F] mb-6">
              <p className="text-[#6E6E73] leading-relaxed">
                Are you sure you want to finalize and publish the score for{' '}
                <span className="font-semibold text-[#1D1D1F]">
                  {confirmCompleteTarget.name}
                </span>{' '}
                (<span className="font-mono-tabular">{confirmCompleteTarget.rollNumber}</span>)?
              </p>

              <div className="rounded-xl bg-[#F5F5F7] border border-slate-200/80 p-3.5 text-xs space-y-1.5">
                <p>
                  <span className="font-semibold text-[#1D1D1F]">Judge Marks Recorded:</span>{' '}
                  <span className="font-mono-tabular font-semibold">
                    {confirmCompleteTarget.judgeScoreCount} verified{' '}
                    {confirmCompleteTarget.judgeScoreCount === 1 ? 'judge' : 'judges'}
                  </span>{' '}
                  (averaged equally for Judge Score)
                </p>
                <p className="text-[#6E6E73] leading-relaxed">
                  {confirmCompleteTarget.audienceSessionState === 'USED'
                    ? 'Audience voting has finished. Final Score = 80% Judge Mean + 20% Audience Mean.'
                    : 'Audience voting has not been run. Completing now skips the poll, records 0.00 for Audience Score, and disables audience voting.'}
                </p>
              </div>

              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">
                Once confirmed, scores are permanently locked across all judges and cannot be edited
                again.
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={submittingActionId === `complete:${confirmCompleteTarget.performanceId}`}
                onClick={() => setConfirmCompleteTarget(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingActionId === `complete:${confirmCompleteTarget.performanceId}`}
                onClick={() => void handleConfirmComplete()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {submittingActionId === `complete:${confirmCompleteTarget.performanceId}`
                  ? 'Publishing...'
                  : 'Confirm & Complete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Data Confirmation Modal */}
      {confirmDeleteAllOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-all-confirm-title"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="flex items-start gap-3">
                <div className="size-10 rounded-xl bg-red-50 border border-red-200 text-[#D92B2B] flex items-center justify-center shrink-0">
                  <AlertTriangle className="size-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#D92B2B]">Permanent Database Reset</p>
                  <h2
                    id="admin-delete-all-confirm-title"
                    className="font-display text-lg font-bold text-[#1D1D1F]"
                  >
                    Delete All Platform Data?
                  </h2>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingAllData}
                onClick={() => setConfirmDeleteAllOpen(false)}
                aria-label="Close delete all data dialog"
                className="p-2 rounded-lg text-[#6E6E73] hover:bg-[#F5F5F7] disabled:opacity-50 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-[#1D1D1F] mb-6">
              <p className="text-[#6E6E73] leading-relaxed">
                This will permanently erase every record across every database collection so you can
                start a fresh run with zero leftover data:
              </p>

              <div className="rounded-xl bg-[#F5F5F7] border border-slate-200/80 p-3.5 text-xs text-[#1D1D1F] space-y-1.5">
                <p>All registered users (Judges, Participants &amp; Audience) and email role locks</p>
                <p>All performances, judge scores, audience votes &amp; voting sessions</p>
                <p>All leaderboard entries, event state &amp; stored configuration records</p>
              </div>

              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-[#B91C1C] leading-relaxed font-medium">
                This action cannot be undone. Nothing will be kept in Firestore.
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deletingAllData}
                onClick={() => setConfirmDeleteAllOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-[#1D1D1F] hover:bg-[#F5F5F7] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAllData}
                onClick={() => void handleConfirmDeleteAll()}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#D92B2B] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                <Trash2 className="size-4" />
                {deletingAllData ? 'Deleting All Data...' : 'Yes, Delete Everything'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}