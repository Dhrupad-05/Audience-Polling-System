import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut, type User } from 'firebase/auth';
import type { MeResponse, UserRole } from '../shared/types';
import {
  ApiClientError,
  clearAllClientCaches,
  fetchMe,
  registerRole,
  syncServerTime,
} from '../lib/apiClient';
import { auth, googleProvider } from '../lib/firebase';

interface AuthContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  me: MeResponse | null;
  meLoading: boolean;
  meError: string | null;
  signInWithGoogle: () => Promise<User | null>;
  signOut: () => Promise<void>;
  refreshMe: (bypassCache?: boolean) => Promise<MeResponse | null>;
  completeRegistration: (role: UserRole) => Promise<MeResponse | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState<string | null>(null);

  const loadMe = useCallback(async (user: User | null, bypassCache = false) => {
    if (!user) {
      setMe(null);
      setMeError(null);
      setMeLoading(false);
      return null;
    }

    setMeLoading(true);
    setMeError(null);
    try {
      const data = await fetchMe(bypassCache);
      setMe(data);
      return data;
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to verify your account profile with the server.';
      setMeError(msg);
      return null;
    } finally {
      setMeLoading(false);
    }
  }, []);

  useEffect(() => {
    void syncServerTime().catch(() => undefined);
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        clearAllClientCaches();
        setMe(null);
        setMeError(null);
      } else {
        void loadMe(user, true);
      }
    });
    return unsub;
  }, [loadMe]);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    const result = await signInWithPopup(auth, googleProvider);
    clearAllClientCaches();
    return result.user;
  }, []);

  const signOut = useCallback(async () => {
    clearAllClientCaches();
    await fbSignOut(auth);
    setMe(null);
    setMeError(null);
  }, []);

  const refreshMe = useCallback(
    async (bypassCache = true) => {
      return loadMe(auth.currentUser, bypassCache);
    },
    [loadMe],
  );

  const completeRegistration = useCallback(
    async (role: UserRole): Promise<MeResponse | null> => {
      await registerRole(role);
      return loadMe(auth.currentUser, true);
    },
    [loadMe],
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        me,
        meLoading,
        meError,
        signInWithGoogle,
        signOut,
        refreshMe,
        completeRegistration,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
