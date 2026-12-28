// ===============================================
// File: src/jobs/reconciliation.job.js
// Purpose: Periodically reconcile virtual simulation ledger totals against stored summaries.
// ===============================================

let active=null;
export function startReconciliationJob({reconciliationService,intervalMs,logger=console,setIntervalFn=setInterval,clearIntervalFn=clearInterval}={}){if(!reconciliationService?.reconcileSimulationLedger)throw new TypeError('reconciliationService.reconcileSimulationLedger is required.');if(!Number.isInteger(intervalMs)||intervalMs<1000)throw new RangeError('intervalMs must be explicitly configured and at least 1000.');if(active)return active.handle;let running=false;const handle=setIntervalFn(async()=>{if(running)return;running=true;try{const result=await reconciliationService.reconcileSimulationLedger({mode:'PAPER'});if(result?.consistent===false)logger.error?.('Simulation reconciliation discrepancy detected',{result});}catch(error){logger.error?.('Reconciliation job failed',{message:error.message});}finally{running=false;}},intervalMs);handle?.unref?.();active={handle,stop:()=>{clearIntervalFn(handle);active=null;}};return handle;}
export function stopReconciliationJob(){if(!active)return false;active.stop();return true;}
export default startReconciliationJob;
