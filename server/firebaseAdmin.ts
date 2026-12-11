import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface FirebaseAppletConfig {
  projectId: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  oAuthClientId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function loadFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('firebase-applet-config.json not found in workspace root.');
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  if (!parsed.projectId || parsed.projectId === 'remixed-project-id') {
    throw new Error('Firebase project is not provisioned in firebase-applet-config.json.');
  }
  cachedConfig = parsed;
  return parsed;
}

export function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }
  const config = loadFirebaseConfig();
  return initializeApp({
    projectId: config.projectId,
  });
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminFirestore(): Firestore {
  const config = loadFirebaseConfig();
  const app = getAdminApp();
  if (config.firestoreDatabaseId && config.firestoreDatabaseId !== '(default)') {
    return getFirestore(app, config.firestoreDatabaseId);
  }
  return getFirestore(app);
}

let cachedRuntimeSaEmail: string | null | undefined = undefined;

export async function getRuntimeServiceAccountEmail(): Promise<string | null> {
  if (cachedRuntimeSaEmail !== undefined) {
    return cachedRuntimeSaEmail;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 400);
  try {
    const res = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      cachedRuntimeSaEmail = null;
      return null;
    }
    const email = (await res.text()).trim();
    cachedRuntimeSaEmail = email || null;
    return cachedRuntimeSaEmail;
  } catch {
    cachedRuntimeSaEmail = null;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

