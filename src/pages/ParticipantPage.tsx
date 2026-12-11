import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Award, Clock, RefreshCw, UserCheck } from 'lucide-react';
import { GoogleSignInGate } from '../components/GoogleSignInGate';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError, fetchParticipantResult } from '../lib/apiClient';
import { formatScoreTwoDecimals } from '../shared/scoring';
import type { ParticipantResultResponse } from '../shared/types';

export function ParticipantPage() {
  const { me } = useAuth();
  const [result, setResult] = useState<ParticipantResultResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isParticipant = me?.registered && me.profile?.role === 'PARTICIPANT';

  const loadResult = useCallback(
    async (bypassCache = false) => {
      if (!isParticipant) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const data = await fetchParticipantResult(bypassCache);
        setResult(data);
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to fetch your participant status.';
        setErrorMsg(msg);
      } finally {
        setLoading(false);
      }
    },
    [isParticipant],
  );

  useEffect(() => {
    if (isParticipant) {
      void loadResult(false);
    }
  }, [isParticipant, loadResult]);

  if (!me?.registered || me.profile?.role !== 'PARTICIPANT') {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <GoogleSignInGate
          targetRole="PARTICIPANT"
          title="Participant Panel"
          subtitle="Sign in with your KIIT Google account to register on the performance roster and check your published result."
          domainNote="Your display name and Roll Number are derived automatically from your @kiit.ac.in Google account."
        />
      </main>
    );
  }

  return (
    <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73] mb-1">
            <UserCheck className="size-3.5 text-[#282D78]" />
            <span>Registered Participant</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
            Your Performance Status
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void loadResult(true)}
          disabled={loading}
          className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#1D1D1F] cursor-pointer"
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

      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-6 border-b border-slate-200/80">
          <div>
            <p className="text-xs text-[#6E6E73] mb-0.5">Participant Name</p>
            <p className="text-base font-bold text-[#1D1D1F]">{me.displayName}</p>
          </div>
          <div>
            <p className="text-xs text-[#6E6E73] mb-0.5">Roll Number</p>
            <p className="font-mono-tabular text-base font-bold text-[#282D78]">
              {me.profile.rollNumber}
            </p>
          </div>
        </div>

        {loading && !result ? (
          <div className="h-24 bg-slate-100 rounded-xl animate-pulse" />
        ) : result?.status === 'COMPLETED' ? (
          <div className="rounded-2xl bg-[#F5F5F7] border border-slate-200 p-6 sm:p-8 text-center">
            <Award className="size-8 text-[#282D78] mx-auto mb-3" />
            <p className="text-xs font-medium text-[#6E6E73] mb-1">Published Result</p>
            <p
              data-testid="participant-final-score"
              className="font-mono-tabular text-3xl sm:text-4xl font-extrabold text-[#1D1D1F]"
            >
              Final Score: {formatScoreTwoDecimals(result.finalScore)} / 10
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#F5F5F7] border border-slate-200 p-6 sm:p-8 text-center">
            <Clock className="size-8 text-[#6E6E73] mx-auto mb-3" />
            <p className="font-display text-lg font-bold text-[#1D1D1F]">
              {result?.message ?? "You haven't performed yet."}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
