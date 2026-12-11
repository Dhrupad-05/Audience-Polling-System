import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ApiClientError,
  claimAdminSecret,
  fetchAdminJudges,
  fetchAdminStatus,
  loginAdminSecret,
  verifyAdminJudge,
} from '../lib/apiClient';
import type { AdminJudgeRecord, AdminStatusResponse } from '../shared/types';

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

  // Unlock / First-run setup form state (strictly held in JS memory)
  const [secretInput, setSecretInput] = useState('');
  const [confirmSecretInput, setConfirmSecretInput] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Judges table state
  const [judges, setJudges] = useState<AdminJudgeRecord[]>([]);
  const [judgesLoading, setJudgesLoading] = useState(false);
  const [judgesError, setJudgesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [verifyingUid, setVerifyingUid] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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

  const loadJudges = useCallback(async (token: string) => {
    setJudgesLoading(true);
    setJudgesError(null);
    try {
      const res = await fetchAdminJudges(token);
      setJudges(res.judges);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setAdminToken(null);
        setAuthError('Admin session expired. Please re-enter the admin secret.');
        return;
      }
      setJudgesError(
        err instanceof ApiClientError ? err.message : 'Unable to load registered judges.',
      );
    } finally {
      setJudgesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminToken) {
      void loadJudges(adminToken);
    }
  }, [adminToken, loadJudges]);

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
        setAdminToken(null);
        setAuthError('Admin session expired. Please enter the admin secret again.');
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

  const handleLockPanel = () => {
    setAdminToken(null);
    setJudges([]);
    setSearchQuery('');
    setToast(null);
    setAuthError(null);
  };

  const filteredJudges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return judges;
    return judges.filter(
      (j) =>
        j.displayName.toLowerCase().includes(q) || j.email.toLowerCase().includes(q),
    );
  }, [judges, searchQuery]);

  const pendingCount = useMemo(
    () => judges.filter((j) => !j.judgeVerified).length,
    [judges],
  );
  const verifiedCount = judges.length - pendingCount;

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
              ? 'Create an organizer admin secret to lock this panel. Once saved, only someone with this secret can verify Judges.'
              : 'Enter the organizer admin secret configured for this server to review and verify registered Judges.'}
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

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73] mb-1">
            <ShieldCheck className="size-3.5 text-[#282D78]" />
            <span>Organizer Admin</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {pendingCount} Pending · {verifiedCount} Verified
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
            Judge Verification Panel
          </h1>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void loadJudges(adminToken)}
            disabled={judgesLoading}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#1D1D1F] transition-colors cursor-pointer"
          >
            <RefreshCw className={`size-4 ${judgesLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleLockPanel}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#1D1D1F] transition-colors cursor-pointer"
          >
            <Lock className="size-4" />
            Lock
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {toast && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-[#B91C1C]'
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

      {judgesError && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-[#B91C1C] flex items-center gap-2.5"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{judgesError}</span>
        </div>
      )}

      {/* Search + Judge Table Card */}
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
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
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
              {searchQuery ? 'No matching judges found' : 'No judges registered yet'}
            </p>
            <p className="text-xs text-[#6E6E73]">
              {searchQuery
                ? 'Try a different name or email address.'
                : 'Judges who sign in on the Judge Panel will appear here for one-click verification.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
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
    </main>
  );
}
