// Firebase RTDB wrapper with validated relative paths, atomic helpers and server-side timestamps.
import {getDatabase} from './firebase.js';
const validatePath=path=>{if(typeof path!=='string'||!path.trim()||path.startsWith('/')||path.endsWith('/')||path.split('/').some(p=>!p||/[.#$\[\]]/.test(p)))throw new TypeError('A valid relative Firebase path is required.');return path;};
const wrap=async(op,fn)=>{try{return await fn();}catch(error){const e=new Error(`Database ${op} failed: ${error?.message||'Unknown Firebase error.'}`);e.cause=error;e.code=error?.code||'DATABASE_ERROR';throw e;}};
export const databaseService=Object.freeze({
 async get(path){return wrap('read',async()=>(await getDatabase().ref(validatePath(path)).get()).val());},
 async set(path,value){if(value===undefined)throw new TypeError('Database value cannot be undefined.');return wrap('write',async()=>{await getDatabase().ref(validatePath(path)).set(value);return value;});},
 async update(path,value){if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Database update must be an object.');return wrap('update',async()=>{await getDatabase().ref(validatePath(path)).update(value);return value;});},
 async remove(path){return wrap('delete',async()=>{await getDatabase().ref(validatePath(path)).remove();return true;});},
 async push(path,value){if(value===undefined)throw new TypeError('Database value cannot be undefined.');return wrap('push',async()=>{const ref=getDatabase().ref(validatePath(path)).push();await ref.set(value);return {key:ref.key,value};});},
 async transaction(path,updater){if(typeof updater!=='function')throw new TypeError('Transaction updater must be a function.');return wrap('transaction',async()=>{const r=await getDatabase().ref(validatePath(path)).transaction(updater,undefined,false);return {committed:r.committed,value:r.snapshot.val()};});},
 async setIfAbsent(path,value){if(value===undefined)throw new TypeError('Database value cannot be undefined.');const r=await this.transaction(path,current=>current===null?value:undefined);return {created:r.committed,value:r.value};},
 async claimIdempotency(path,requestHash,record){if(typeof requestHash!=='string'||!requestHash||!record||typeof record!=='object')throw new TypeError('Idempotency hash and record are required.');const candidate={...record,requestHash,createdAt:new Date().toISOString()};const r=await this.transaction(path,current=>current===null?candidate:undefined);if(r.committed)return {claimed:true,record:r.value};if(r.value?.requestHash!==requestHash)return {claimed:false,conflict:true,record:r.value};return {claimed:false,conflict:false,record:r.value};},
 async healthCheck(){return wrap('health check',async()=>{await getDatabase().ref('.info/connected').get();return {connected:true,checkedAt:new Date().toISOString()};});},
 serverTimestamp(){return Date.now();},ref(path){return getDatabase().ref(validatePath(path));}
});
export default databaseService;
