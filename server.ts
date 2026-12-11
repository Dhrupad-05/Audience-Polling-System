import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './server/app';
import {
  getAdminAuth,
  getAdminFirestore,
  getRuntimeServiceAccountEmail,
  loadFirebaseConfig,
} from './server/firebaseAdmin';
import { FirestoreDataStore } from './server/firestoreStore';
import { VotingService } from './server/votingService';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const firebaseCfg = loadFirebaseConfig();
  const auth = getAdminAuth();
  const db = getAdminFirestore();
  const store = new FirestoreDataStore(db);
  const votingService = new VotingService(store);

  const apiRouter = createApiRouter({
    votingService,
    getAdminSecret: () => process.env.ADMIN_SECRET,
    resolveServiceAccountEmail: getRuntimeServiceAccountEmail,
    projectId: firebaseCfg.projectId,
    verifyIdToken: async (idToken: string) => {
      const decoded = await auth.verifyIdToken(idToken);
      const email = decoded.email ?? '';
      const rawName = typeof decoded.name === 'string' ? decoded.name.trim() : '';
      const fallbackName = email.includes('@') ? email.split('@')[0] : '';
      return {
        uid: decoded.uid,
        email,
        emailVerified: Boolean(decoded.email_verified),
        displayName: rawName || fallbackName,
        photoURL: decoded.picture ? String(decoded.picture) : undefined,
      };
    },
  });

  app.use('/api', apiRouter);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NSS SCSE KIIT University server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
