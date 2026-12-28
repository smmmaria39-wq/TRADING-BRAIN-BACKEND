// ===============================================
// File: src/database/database.service.js
// Purpose: Shared RTDB access wrapper with consistent errors and atomic operations.
// ===============================================
import { getDatabase } from './firebase.js';
const wrap = async (operation, action) => { try { return await action(); } catch (error) { const wrapped = new Error(`Database ${operation} failed: ${error.message}`); wrapped.cause = error; wrapped.code = error.code || 'DATABASE_ERROR'; throw wrapped; } };
export const databaseService = Object.freeze({
  async get(path) { return wrap('read', async () => (await getDatabase().ref(path).get()).val()); },
  async set(path, value) { return wrap('write', async () => { await getDatabase().ref(path).set(value); return value; }); },
  async update(path, value) { return wrap('update', async () => { await getDatabase().ref(path).update(value); return value; }); },
  async remove(path) { return wrap('delete', async () => { await getDatabase().ref(path).remove(); return true; }); },
  async push(path, value) { return wrap('push', async () => { const ref = getDatabase().ref(path).push(); await ref.set(value); return { key: ref.key, value }; }); },
  async transaction(path, updater) { return wrap('transaction', async () => { const result = await getDatabase().ref(path).transaction(updater, undefined, false); return { committed: result.committed, value: result.snapshot.val() }; }); },
  ref(path) { return getDatabase().ref(path); }
});
export default databaseService;
