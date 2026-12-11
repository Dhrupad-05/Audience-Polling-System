import { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError } from '../lib/apiClient';
import type { UserRole } from '../shared/types';
import { NSS_LOGO_SRC } from './TopNav';

interface GoogleSignInGateProps {
  targetRole: UserRole;
  title: string;
  subtitle: string;
  domainNote: string;
}

export function GoogleSignInGate({
  targetRole,
  title,
  subtitle,
  domainNote,
}: GoogleSignInGateProps) {
  const { firebaseUser, authReady, me, meLoading, meError, signInWithGoogle, completeRegistration, signOut } =
    useAuth();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google sign-in could not be completed.';
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await completeRegistration(targetRole);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Registration failed. Please verify your Google account and try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!authReady || meLoading) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="animate-pulse space-y-4">
          <div className="h-6 w-40 bg-slate-200 rounded" />
          <div className="h-4 w-full bg-slate-100 rounded" />
          <div className="h-11 w-full bg-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  const hasRoleConflict = me?.registered && me.profile && me.profile.role !== targetRole;
  const activeError = errorMsg || meError;

  return (
    <div className="max-w-lg mx-auto my-8 sm:my-12 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
      <div className="flex items-center gap-3.5 mb-5">
        <img
          src={NSS_LOGO_SRC}
          alt="NSS SCSE KIIT University"
          referrerPolicy="no-referrer"
          className="size-11 rounded-full border border-slate-200 object-cover shrink-0"
        />
        <div>
          <p className="text-xs font-medium text-[#6E6E73]">NSS SCSE KIIT University</p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#1D1D1F] tracking-tight">
            {title}
          </h1>
        </div>
      </div>

      <p className="text-sm text-[#6E6E73] leading-relaxed mb-4">{subtitle}</p>

      <div className="rounded-xl bg-[#F5F5F7] border border-slate-200/80 p-3.5 mb-6 text-xs text-[#1D1D1F] leading-relaxed flex items-start gap-2.5">
        <ShieldCheck className="size-4 text-[#282D78] shrink-0 mt-0.5" />
        <span>{domainNote}</span>
      </div>

      {activeError && (
        <div
          role="alert"
          className="mb-5 rounded-xl bg-red-50 border border-red-200 p-3.5 text-sm text-[#B91C1C] flex items-start gap-2.5"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <span>{activeError}</span>
        </div>
      )}

      {!firebaseUser ? (
        <button
          type="button"
          onClick={() => void handleSignIn()}
          disabled={busy}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-[#282D78] hover:bg-[#1E2460] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <LogIn className="size-4" />
          {busy ? 'Connecting to Google...' : 'Continue with Google'}
        </button>
      ) : hasRoleConflict ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
            <p className="font-semibold mb-1">Account already locked to another role</p>
            <p className="text-xs leading-relaxed">
              Signed in as <span className="font-medium">{me?.email}</span>, which is already
              registered as <span className="font-semibold">{me?.profile?.role}</span>. One
              Google identity can only hold one role.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-[#F5F5F7] text-sm font-semibold text-[#1D1D1F] transition-colors cursor-pointer"
          >
            Sign out to switch Google account
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 p-4 bg-[#FAFAFC]">
            <div className="flex items-center gap-2 text-xs font-medium text-[#15803D] mb-1">
              <CheckCircle2 className="size-4" />
              Google account verified
            </div>
            <p className="text-sm font-semibold text-[#1D1D1F]">
              {firebaseUser.displayName || 'Google User'}
            </p>
            <p className="text-xs text-[#6E6E73] break-all">{firebaseUser.email}</p>
          </div>

          <button
            type="button"
            onClick={() => void handleRegister()}
            disabled={busy}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#282D78] hover:bg-[#1E2460] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>
              {busy
                ? 'Confirming registration...'
                : `Register & Enter ${targetRole.charAt(0) + targetRole.slice(1).toLowerCase()} Panel`}
            </span>
            <ArrowRight className="size-4" />
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            disabled={busy}
            className="w-full py-2 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F] transition-colors cursor-pointer"
          >
            Use a different Google account
          </button>
        </div>
      )}
    </div>
  );
}
