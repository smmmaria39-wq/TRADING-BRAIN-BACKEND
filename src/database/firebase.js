
// ===============================================
// File: src/database/firebase.js
// Purpose:
// Initialize Firebase Admin exactly once.
// Validate service-account credentials.
// Expose the trusted Realtime Database instance.
// ===============================================

import admin from 'firebase-admin';
import { createPrivateKey } from 'node:crypto';

import { environment } from '../config/environment.js';

// ===============================================
// FIREBASE APPLICATION INSTANCE
// ===============================================

let app = null;

// ===============================================
// PRIVATE KEY VALIDATION
// ===============================================

function validatePrivateKey(privateKey) {
  if (!privateKey || typeof privateKey !== 'string') {
    throw new Error(
      'Firebase private key is missing or invalid.'
    );
  }

  const normalizedKey = privateKey
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  if (
    !normalizedKey.startsWith(
      '-----BEGIN PRIVATE KEY-----'
    ) ||
    !normalizedKey.endsWith(
      '-----END PRIVATE KEY-----'
    )
  ) {
    throw new Error(
      'Firebase private key has an invalid PEM structure. Check FIREBASE_PRIVATE_KEY in Railway.'
    );
  }

  try {
    // Validate the actual PEM key using Node.js crypto.
    const parsedKey = createPrivateKey({
      key: normalizedKey,
      format: 'pem'
    });

    if (parsedKey.asymmetricKeyType !== 'rsa') {
      throw new Error(
        'Firebase service-account key must be an RSA private key.'
      );
    }

    return normalizedKey;
  } catch (error) {
    if (
      error.message.includes(
        'must be an RSA private key'
      )
    ) {
      throw error;
    }

    throw new Error(
      'Firebase private key could not be decoded. Check the original Firebase service-account private key and its formatting.'
    );
  }
}

// ===============================================
// INITIALIZE FIREBASE ADMIN
// ===============================================

export function initializeFirebase() {
  // Prevent duplicate initialization.
  if (app) {
    return app;
  }

  const {
    projectId,
    databaseURL,
    clientEmail,
    privateKey
  } = environment.firebase;

  // Validate required Firebase configuration.
  if (
    !projectId ||
    !databaseURL ||
    !clientEmail ||
    !privateKey
  ) {
    throw new Error(
      'Firebase Admin configuration is incomplete. Check FIREBASE_PROJECT_ID, FIREBASE_DATABASE_URL, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.'
    );
  }

  // Validate and normalize the private key.
  const validatedPrivateKey = validatePrivateKey(
    privateKey
  );

  try {
    // Reuse an existing default Firebase application.
    const existingApp = admin.apps.find(
      (firebaseApp) =>
        firebaseApp.name === '[DEFAULT]'
    );

    if (existingApp) {
      app = existingApp;
    } else {
      // Initialize Firebase Admin.
      app = admin.initializeApp(
        {
          credential: admin.credential.cert({
            projectId,
            clientEmail,
            privateKey: validatedPrivateKey
          }),

          databaseURL
        }
      );
    }

    console.log(
      '[TRADING_BRAIN] Firebase Admin initialized successfully.'
    );

    console.log(
      `[TRADING_BRAIN] Firebase project: ${projectId}`
    );

    return app;
  } catch (error) {
    // Do not expose credentials or private-key contents.
    app = null;

    throw new Error(
      `Firebase Admin initialization failed: ${error.message}`
    );
  }
}

// ===============================================
// GET REALTIME DATABASE
// ===============================================

export function getDatabase() {
  const firebaseApp = initializeFirebase();

  return admin.database(firebaseApp);
}

// ===============================================
// GET FIREBASE ADMIN
// ===============================================

export function getFirebaseAdmin() {
  initializeFirebase();

  return admin;
}
