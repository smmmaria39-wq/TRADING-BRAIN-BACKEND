// ===============================================
// File: src/jobs/analytics.job.js
// Purpose: Periodically aggregate PAPER simulation performance through injected analytics services.
// ===============================================

let active=null;
export function startAnalyticsJob({analyticsService,intervalMs,logger=console,setIntervalFn=setInterval,clearIntervalFn=clearInterval}={}){if(!analyticsService?.aggregateSimulationPerformance)throw new TypeError('analyticsService.aggregateSimulationPerformance is required.');if(!Number.isInteger(intervalMs)||intervalMs<1000)throw new RangeError('intervalMs must be explicitly configured and at least 1000.');if(active)return active.handle;let running=false;const handle=setIntervalFn(async()=>{if(running)return;running=true;try{await analyticsService.aggregateSimulationPerformance({mode:'PAPER'});}catch(error){logger.error?.('Analytics job failed',{message:error.message});}finally{running=false;}},intervalMs);handle?.unref?.();active={handle,stop:()=>{clearIntervalFn(handle);active=null;}};return handle;}
export function stopAnalyticsJob(){if(!active)return false;active.stop();return true;}
export default startAnalyticsJob;
