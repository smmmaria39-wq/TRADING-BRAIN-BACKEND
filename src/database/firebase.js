// ===============================================
// File: src/database/firebase.js
// Purpose: Initialize Firebase Admin once and expose the trusted RTDB instance.
// ===============================================
import admin from 'firebase-admin';
import { environment } from '../config/environment.js';
let app;
export function initializeFirebase() {
  if (app) return app;
  const { projectId, databaseURL, clientEmail, privateKey } = environment.firebase;
  if (!projectId || !databaseURL || !clientEmail || !privateKey) throw new Error('Firebase Admin environment configuration is incomplete.');
  app = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }), databaseURL });
  return app;
}
export function getDatabase() { initializeFirebase(); return admin.database(app); }
export function getFirebaseAdmin() { initializeFirebase(); return admin; }
