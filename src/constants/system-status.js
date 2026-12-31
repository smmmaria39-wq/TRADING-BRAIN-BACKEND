// ===============================================
// File: src/constants/system-status.js
// Purpose: Canonical service, mode, readiness, connector and execution states.
// ===============================================
export const SERVICE_STATUS = Object.freeze({ STARTING: 'STARTING', READY: 'READY', DEGRADED: 'DEGRADED', UNAVAILABLE: 'UNAVAILABLE', STOPPING: 'STOPPING' });
export const RUNTIME_MODE = Object.freeze({ PAPER: 'PAPER', DEMO: 'DEMO', LIVE: 'LIVE' });
export const READINESS_STATUS = Object.freeze({ READY: 'READY', NOT_READY: 'NOT_READY', BLOCKED: 'BLOCKED', LIVE_BLOCKED: 'LIVE_BLOCKED' });
export const BRAIN_STATUS = Object.freeze({ STOPPED: 'STOPPED', STARTING: 'STARTING', RUNNING: 'RUNNING', PAUSED: 'PAUSED', DEGRADED: 'DEGRADED' });
export const CONNECTOR_STATUS = Object.freeze({ CONNECTED: 'CONNECTED', RECONNECTING: 'RECONNECTING', UNAUTHORIZED: 'UNAUTHORIZED', UNAVAILABLE: 'UNAVAILABLE' });
export const BROKER_ACCOUNT_STATUS = Object.freeze({ UNKNOWN: 'UNKNOWN', UNVERIFIED: 'UNVERIFIED', VERIFIED_DEMO: 'VERIFIED_DEMO', VERIFIED_LIVE: 'VERIFIED_LIVE', ACCOUNT_MISMATCH: 'ACCOUNT_MISMATCH' });
export const EXECUTION_STATUS = Object.freeze({ DISABLED: 'DISABLED', UNAVAILABLE: 'UNAVAILABLE', BLOCKED: 'BLOCKED', READY: 'READY', PAPER_SIMULATION: 'PAPER_SIMULATION' });
export const CONTROL_STATUS = Object.freeze({ ENABLED: 'ENABLED', DISABLED: 'DISABLED', PAUSED: 'PAUSED', EMERGENCY_STOP: 'EMERGENCY_STOP' });
