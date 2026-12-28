// ===============================================
// File: src/constants/system-status.js
// Purpose: Canonical service, connector and control states.
// ===============================================
export const SERVICE_STATUS = Object.freeze({ STARTING: 'STARTING', READY: 'READY', DEGRADED: 'DEGRADED', UNAVAILABLE: 'UNAVAILABLE', STOPPING: 'STOPPING' });
export const CONNECTOR_STATUS = Object.freeze({ CONNECTED: 'CONNECTED', RECONNECTING: 'RECONNECTING', UNAUTHORIZED: 'UNAUTHORIZED', UNAVAILABLE: 'UNAVAILABLE' });
export const CONTROL_STATUS = Object.freeze({ ENABLED: 'ENABLED', DISABLED: 'DISABLED', PAUSED: 'PAUSED', EMERGENCY_STOP: 'EMERGENCY_STOP' });
