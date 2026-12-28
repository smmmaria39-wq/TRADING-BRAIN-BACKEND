// ===============================================
// File: src/jobs/cleanup.job.js
// Purpose: Apply explicitly configured retention to temporary records while preserving audit history.
// ===============================================

let active=null;
export function startCleanupJob({cleanupService,intervalMs,temporaryRetentionMs,now=()=>Date.now(),logger=console,setIntervalFn=setInterval,clearIntervalFn=clearInterval}={}){if(!cleanupService?.deleteExpiredTemporaryRecords)throw new TypeError('cleanupService.deleteExpiredTemporaryRecords is required.');if(!Number.isInteger(intervalMs)||intervalMs<1000)throw new RangeError('intervalMs must be explicitly configured.');if(!Number.isInteger(temporaryRetentionMs)||temporaryRetentionMs<0)throw new RangeError('temporaryRetentionMs must be explicitly configured as a non-negative integer.');if(active)return active.handle;let running=false;const handle=setIntervalFn(async()=>{if(running)return;running=true;try{await cleanupService.deleteExpiredTemporaryRecords({olderThan:new Date(now()-temporaryRetentionMs).toISOString(),preserveAuditRecords:true,preserveDecisionHistory:true,preserveSimulationLedger:true});}catch(error){logger.error?.('Cleanup job failed',{message:error.message});}finally{running=false;}},intervalMs);handle?.unref?.();active={handle,stop:()=>{clearIntervalFn(handle);active=null;}};return handle;}
export function stopCleanupJob(){if(!active)return false;active.stop();return true;}
export default startCleanupJob;
