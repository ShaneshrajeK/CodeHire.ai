import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Server-side Firebase Admin verifier initialized strictly with `projectId`.
 *
 * `adminAuth.verifyIdToken()` verifies JWT signatures against Google's public
 * certificates over HTTPS and requires zero IAM permissions, making it safe
 * on Google-hosted Starter Tier projects.
 *
 * Do NOT use IAM-dependent Admin SDK calls (user management, custom claims,
 * token revocation checks, or Admin Firestore access) on Starter Tier projects.
 */
const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);
export const firebaseProjectId = firebaseConfig.projectId;
