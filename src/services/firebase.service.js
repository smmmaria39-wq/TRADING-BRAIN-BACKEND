// ===============================================
// File: src/services/firebase.service.js
// Purpose: Provide higher-level, validated Firebase RTDB operations shared by backend services.
// ===============================================

import { databaseService } from '../database/database.service.js';

export class FirebaseService {
  constructor({ database = databaseService } = {}) { this.database=database; }
  get(path) { return this.database.get(path); }
  set(path,value) { return this.database.set(path,value); }
  update(path,value) { return this.database.update(path,value); }
  remove(path) { return this.database.remove(path); }
  push(path,value) { return this.database.push(path,value); }
  transaction(path,updater) { return this.database.transaction(path,updater); }
}
export const firebaseService = new FirebaseService();
export default firebaseService;
