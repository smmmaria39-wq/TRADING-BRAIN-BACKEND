// ===============================================
// File: src/jobs/health-monitor.job.js
// Purpose: Run periodic readiness checks with singleton scheduling and overlap protection.
// ===============================================

const instances=new Map();
export function startHealthMonitorJob({healthMonitor,intervalMs,logger=console,setIntervalFn=setInterval,clearIntervalFn=clearInterval}={}){if(!healthMonitor?.checkReadiness)throw new TypeError('healthMonitor.checkReadiness is required.');if(!Number.isInteger(intervalMs)||intervalMs<1000)throw new RangeError('intervalMs must be explicitly configured and at least 1000.');const key='health-monitor';if(instances.has(key))return instances.get(key).handle;let running=false;const handle=setIntervalFn(async()=>{if(running)return;running=true;try{await healthMonitor.checkReadiness();}catch(error){logger.error?.('Health monitor job failed',{message:error.message});}finally{running=false;}},intervalMs);handle?.unref?.();const stop=()=>{clearIntervalFn(handle);instances.delete(key);};instances.set(key,{handle,stop});return handle;}
export function stopHealthMonitorJob(clearIntervalFn=clearInterval){const item=instances.get('health-monitor');if(!item)return false;item.stop();return true;}
export default startHealthMonitorJob;
