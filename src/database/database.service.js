// Shared Firebase RTDB wrapper with validated paths, consistent errors and atomic operations.
import { getDatabase } from './firebase.js';
const validatePath=path=>{if(typeof path!=='string'||!path.trim()||path.startsWith('/')||path.endsWith('/')||path.split('/').some(part=>!part||/[.#$\[\]]/.test(part)))throw new TypeError('A valid relative Firebase database path is required.');return path;};
const wrap=async(operation,action)=>{try{return await action();}catch(error){const wrapped=new Error(`Database ${operation} failed: ${error?.message||'Unknown Firebase error.'}`);wrapped.cause=error;wrapped.code=error?.code||'DATABASE_ERROR';throw wrapped;}};
export const databaseService=Object.freeze({
 async get(path){return wrap('read',async()=>(await getDatabase().ref(validatePath(path)).get()).val());},
 async set(path,value){if(value===undefined)throw new TypeError('Database value cannot be undefined.');return wrap('write',async()=>{await getDatabase().ref(validatePath(path)).set(value);return value;});},
 async update(path,value){if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Database update must be an object.');return wrap('update',async()=>{await getDatabase().ref(validatePath(path)).update(value);return value;});},
 async remove(path){return wrap('delete',async()=>{await getDatabase().ref(validatePath(path)).remove();return true;});},
 async push(path,value){if(value===undefined)throw new TypeError('Database value cannot be undefined.');return wrap('push',async()=>{const ref=getDatabase().ref(validatePath(path)).push();await ref.set(value);return {key:ref.key,value};});},
 async transaction(path,updater){if(typeof updater!=='function')throw new TypeError('Transaction updater must be a function.');return wrap('transaction',async()=>{const result=await getDatabase().ref(validatePath(path)).transaction(current=>updater(current),undefined,false);return {committed:result.committed,value:result.snapshot.val()};});},
 async setIfAbsent(path,value){if(value===undefined)throw new TypeError('Database value cannot be undefined.');return wrap('conditional write',async()=>{const result=await getDatabase().ref(validatePath(path)).transaction(current=>current===null?value:undefined,undefined,false);return {created:result.committed,value:result.snapshot.val()};});},
 async healthCheck(){return wrap('health check',async()=>{await getDatabase().ref('.info/connected').get();return {connected:true,checkedAt:new Date().toISOString()};});},
 ref(path){return getDatabase().ref(validatePath(path));}
});
export default databaseService;
