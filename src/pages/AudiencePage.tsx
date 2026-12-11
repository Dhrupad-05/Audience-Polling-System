import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, Timestamp } from 'firebase/firestore';
import { AlertCircle, Bell, CheckCircle2, Clock, Radio, Vote } from 'lucide-react';
import { GoogleSignInGate } from '../components/GoogleSignInGate';
import { SharedCountdown } from '../components/SharedCountdown';
import { useAuth } from '../contexts/AuthContext';
import {
  ApiClientError,
  fetchAudienceStatus,
  getEstimatedServerNowMs,
  invalidateSessionCaches,
  submitAudienceVote,
} from '../lib/apiClient';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isSessionActive } from '../shared/session';
import type { AudienceStatusResponse, EventStateCurrent } from '../shared/types';

function tsToMs(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Timestamp) return v.toMillis();
  if (typeof v === 'number') return v;
  if (typeof (v as { toMillis?: () => number }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function AudiencePage() {
  const { authReady, firebaseUser, me } = useAuth();
  const [status, setStatus] = useState<AudienceStatusResponse | null>(null);
  const [liveState, setLiveState] = useState<EventStateCurrent | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedScore, setSelectedScore] = useState<number>(8);
  const [submitting, setSubmitting] = useState(false);
  const [votedSessionId, setVotedSessionId] = useState<string | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expiredFlag, setExpiredFlag] = useState(false);

  const lastSeenSessionIdRef = useRef<string | null>(null);

  const isAudience = me?.registered && me.profile?.role === 'AUDIENCE';

  const loadStatus = useCallback(
    async (bypassCache = false) => {
      if (!isAudience) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchAudienceStatus(bypassCache);
        setStatus(res);
        setLiveState(res.activeSession);
        if (res.hasVotedForActiveSession && res.activeSession?.activeSessionId) {
          setVotedSessionId(res.activeSession.activeSessionId);
        }
      } catch (err) {
        const msg =
          err instanceof ApiClientError ? err.message : 'Unable to sync live voting status.';
        setErrorMsg(msg);
      } finally {
        setLoading(false);
      }
    },
    [isAudience],
  );

  useEffect(() => {
    if (isAudience) {
      void loadStatus(true);
    }
  }, [isAudience, loadStatus]);

  // Real-time Firestore onSnapshot listener on eventState/current (no 3s polling)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isAudience) return;
    const stateRef = doc(db, 'eventState', 'current');
    const unsub = onSnapshot(
      stateRef,
      (snap) => {
        if (!snap.exists()) {
          setLiveState(null);
          return;
        }
        const d = snap.data();
        const nextState: EventStateCurrent = {
          eventId: String(d.eventId ?? ''),
          activeSessionId: d.activeSessionId ?? null,
          performanceId: d.performanceId ?? null,
          participantUid: d.participantUid ?? null,
          participantName: d.participantName ?? null,
          rollNumber: d.rollNumber ?? null,
          startedAtMs: tsToMs(d.startedAt),
          endsAtMs: tsToMs(d.endsAt),
          version: Number(d.version ?? 0),
          updatedAtMs: tsToMs(d.updatedAt) ?? Date.now(),
        };

        setLiveState(nextState);
        invalidateSessionCaches();

        if (
          nextState.activeSessionId &&
          isSessionActive(nextState.endsAtMs, getEstimatedServerNowMs())
        ) {
          setExpiredFlag(false);
          if (lastSeenSessionIdRef.current !== nextState.activeSessionId) {
            lastSeenSessionIdRef.current = nextState.activeSessionId;
            setNotification(
              `Voting has started for ${nextState.participantName ?? 'Participant'} (${nextState.rollNumber ?? ''}).`,
            );
            setErrorMsg(null);
            // Check server status to verify if this Audience UID already voted in another tab
            void loadStatus(true);
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'eventState/current');
      },
    );
    return unsub;
  }, [authReady, firebaseUser, isAudience, loadStatus]);

  if (!me?.registered || me.profile?.role !== 'AUDIENCE') {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <GoogleSignInGate
          targetRole="AUDIENCE"
          title="Audience Panel"
          subtitle="Sign in with your institutional KIIT Google account to participate in live 90-second audience voting."
          domainNote="Audience registration requires a verified email ending strictly in @kiit.ac.in."
        />
      </main>
    );
  }

  const activeSessionId = liveState?.activeSessionId ?? null;
  const endsAtMs = liveState?.endsAtMs ?? null;
  const sessionCurrentlyActive =
    Boolean(activeSessionId) &&
    !expiredFlag &&
    isSessionActive(endsAtMs, getEstimatedServerNowMs());
  const alreadyVoted =
    Boolean(activeSessionId) &&
    (votedSessionId === activeSessionId || status?.hasVotedForActiveSession === true);

  const handleSubmitVote = async () => {
    if (!activeSessionId || !sessionCurrentlyActive || alreadyVoted) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await submitAudienceVote(activeSessionId, selectedScore);
      setVotedSessionId(activeSessionId);
      setNotification(null);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Network error while submitting vote. Your selection is preserved—please retry.';
      setErrorMsg(msg);
      if (err instanceof ApiClientError && err.code === 'ALREADY_VOTED') {
        setVotedSessionId(activeSessionId);
      }
      if (err instanceof ApiClientError && err.code === 'VOTING_EXPIRED') {
        setExpiredFlag(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-[#6E6E73] mb-1">
          <Radio className="size-3.5 text-[#D92B2B]" />
          <span>Verified Audience</span>
          <span aria-hidden="true">·</span>
          <span>{me.displayName}</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
          Live Audience Voting
        </h1>
      </div>

      {/* Immediate Real-Time Alert Popup/Banner when Judge starts voting */}
      {notification && sessionCurrentlyActive && (
        <div
          role="status"
          aria-live="assertive"
          className="rounded-2xl bg-[#282D78] text-white p-4 sm:p-5 shadow-md flex items-start gap-3"
        >
          <Bell className="size-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-display font-bold text-sm sm:text-base">{notification}</p>
            <p className="text-xs text-white/80 mt-0.5">
              Submit your 1–10 rating before the shared 90-second timer expires.
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-[#B91C1C] flex items-start gap-2.5"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && !status && !liveState ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 animate-pulse space-y-4">
          <div className="h-6 w-48 bg-slate-200 rounded" />
          <div className="h-24 w-full bg-slate-100 rounded-xl" />
        </div>
      ) : status && !status.eventConfig.audienceVotingEnabled ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm">
          <Clock className="size-8 text-[#6E6E73] mx-auto mb-3" />
          <h2 className="font-display text-lg font-bold text-[#1D1D1F] mb-1">
            Audience Voting Disabled
          </h2>
          <p className="text-sm text-[#6E6E73]">
            Audience polling is currently disabled for this session. Judge evaluation continues on
            stage.
          </p>
        </section>
      ) : !sessionCurrentlyActive || !liveState || !endsAtMs ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center shadow-sm">
          <div className="size-12 rounded-2xl bg-[#F5F5F7] border border-slate-200 flex items-center justify-center mx-auto mb-4">
            <Clock className="size-6 text-[#282D78]" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#1D1D1F] mb-2">
            Waiting for the next performance
          </h2>
          <p className="text-sm text-[#6E6E73] max-w-md mx-auto leading-relaxed">
            Keep this panel open. As soon as a Judge starts voting for a participant, you will
            receive an instant alert and the 90-second rating pad will appear automatically.
          </p>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="pb-5 border-b border-slate-200/80">
            <p className="text-xs font-medium text-[#D92B2B] mb-1">Now Performing</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1D1D1F] tracking-tight">
              {liveState.participantName}
            </h2>
            <p className="font-mono-tabular text-sm font-semibold text-[#6E6E73] mt-1">
              Roll No: {liveState.rollNumber}
            </p>
          </div>

          <SharedCountdown
            endsAtMs={endsAtMs}
            onExpire={() => setExpiredFlag(true)}
          />

          {alreadyVoted ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 text-emerald-900 flex items-start gap-3">
              <CheckCircle2 className="size-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-sm">Vote submitted</p>
                <p className="text-xs text-emerald-800 mt-0.5">
                  Your vote for {liveState.participantName} ({liveState.rollNumber}) has been
                  recorded. Wait for the next performer to begin.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <p className="text-sm font-semibold text-[#1D1D1F] mb-3">
                  Select your rating (1 to 10)
                </p>
                <div className="grid grid-cols-5 gap-2.5">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                    const active = selectedScore === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSelectedScore(val)}
                        disabled={submitting}
                        className={`min-h-[48px] rounded-xl font-mono-tabular text-base font-bold border transition-colors cursor-pointer ${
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
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitVote()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#D92B2B] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Vote className="size-4" />
                {submitting ? 'Submitting Vote...' : `Submit Vote (${selectedScore} / 10)`}
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
