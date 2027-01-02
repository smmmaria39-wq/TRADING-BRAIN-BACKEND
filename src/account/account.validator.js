// Account validation shared by the isolated PAPER ledger and broker snapshots.
const finite = value => typeof value === 'number' && Number.isFinite(value);
const timestamp = value => (typeof value === 'string' || typeof value === 'number') && Number.isFinite(Date.parse(value));
export function validateAccount(account, { mode = account?.mode || 'PAPER', now = Date.now(), maxAgeMs = 120000, expectedAccountId, expectedConnectorId } = {}) {
  const errors = [];
  if (!account || typeof account !== 'object' || Array.isArray(account)) return { valid: false, errors: ['Account must be an object.'] };
  for (const key of ['accountId','currency','balance','equity','createdAt','updatedAt']) if (account[key] === undefined || account[key] === null) errors.push(`Missing required field: ${key}`);
  if (typeof account.accountId !== 'string' || !account.accountId.trim()) errors.push('accountId must be a non-empty string.');
  if (typeof account.currency !== 'string' || !/^[A-Z]{3}$/.test(account.currency)) errors.push('currency must be a three-letter uppercase code.');
  for (const key of ['balance','equity']) if (!finite(account[key]) || account[key] < 0) errors.push(`${key} must be a non-negative finite number.`);
  for (const key of ['realizedPnl','unrealizedPnl']) if (account[key] !== undefined && !finite(account[key])) errors.push(`${key} must be finite when provided.`);
  if (!timestamp(account.createdAt) || !timestamp(account.updatedAt)) errors.push('Account timestamps must be valid ISO-compatible timestamps.');
  const updatedMs = Date.parse(account.updatedAt);
  if (Number.isFinite(updatedMs) && Number.isFinite(now)) { if (updatedMs > now + 5000) errors.push('Account snapshot timestamp is in the future.'); if (Number.isFinite(maxAgeMs) && maxAgeMs > 0 && now - updatedMs > maxAgeMs) errors.push('Account snapshot is stale.'); }
  if (expectedAccountId && String(account.accountId) !== String(expectedAccountId)) errors.push('Account identity does not match the configured account binding.');
  if (mode === 'PAPER') {
    for (const key of ['initialBalance','realizedPnl','unrealizedPnl']) if (!finite(account[key])) errors.push(`${key} must be finite for a PAPER account.`);
    if (finite(account.initialBalance) && finite(account.realizedPnl) && finite(account.balance) && Math.abs(account.balance-account.initialBalance-account.realizedPnl)>1e-6) errors.push('PAPER balance does not reconcile with initial balance and realized P&L.');
    if (finite(account.balance) && finite(account.unrealizedPnl) && finite(account.equity) && Math.abs(account.equity-account.balance-account.unrealizedPnl)>1e-6) errors.push('PAPER equity does not reconcile with balance and unrealized P&L.');
    if (account.accountId !== 'virtual' && account.accountId !== 'paper' && account.virtual !== true) errors.push('PAPER account must be explicitly identified as virtual.');
  } else {
    if (!['DEMO','LIVE'].includes(mode)) errors.push('Unsupported account mode.');
    if (account.accountId === 'virtual' || account.virtual === true) errors.push('Broker account cannot use the virtual account identity.');
    if (!(typeof account.broker === 'string' && account.broker.trim()) && !(account.broker && typeof account.broker === 'object' && !Array.isArray(account.broker) && Object.values(account.broker).some(value => typeof value === 'string' && value.trim()))) errors.push('Broker account snapshot requires broker identity.');
    if (typeof account.accountType !== 'string' || !['DEMO','REAL','UNKNOWN'].includes(account.accountType)) errors.push('Broker accountType must be DEMO, REAL or UNKNOWN.');
    if (account.mode !== mode) errors.push('Broker account mode does not match the requested mode.');
    const expectedAccountType = mode === 'LIVE' ? 'REAL' : 'DEMO';
    if (account.accountType !== expectedAccountType) errors.push('Broker account type does not match the requested mode.');
    if (expectedConnectorId && (!account.connectorId || String(account.connectorId) !== String(expectedConnectorId))) errors.push('Broker connector identity is missing or mismatched.');
    if (expectedConnectorId && account.verified !== true) errors.push('Broker account snapshot is not verified.');
    if (account.margin !== undefined && (!finite(account.margin)||account.margin<0)) errors.push('margin must be non-negative and finite when supplied.');
    if (account.freeMargin !== undefined && (!finite(account.freeMargin)||account.freeMargin<0)) errors.push('freeMargin must be non-negative and finite when supplied.');
    if (account.leverage !== undefined && (!finite(account.leverage)||account.leverage<=0)) errors.push('leverage must be positive and finite when supplied.');
  }
  return { valid: errors.length===0, errors: [...new Set(errors)] };
}
export function assertValidAccount(account, options) { const result=validateAccount(account,options); if(!result.valid){const e=new Error(`Account validation failed: ${result.errors.join('; ')}`);e.code='INVALID_ACCOUNT';e.details=result.errors;throw e;} return account; }
export function validateAccountMetadata(metadata) { const errors=[]; if(!metadata||typeof metadata!=='object'||Array.isArray(metadata)) return {valid:false,errors:['Account metadata is required.']}; if(typeof metadata.accountId!=='string'||!metadata.accountId.trim())errors.push('A valid accountId is required.'); if(typeof metadata.currency!=='string'||!/^[A-Z]{3}$/.test(metadata.currency))errors.push('A valid three-letter currency is required.'); return {valid:errors.length===0,errors}; }
export function validateInstrumentMetadata(metadata) { const errors=[]; if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))return {valid:false,errors:['Instrument metadata is required.']}; for(const k of ['tickSize','tickValuePerLot','contractSize','volumeMin','volumeMax','volumeStep']) if(metadata[k]!==undefined&&(!finite(metadata[k])||metadata[k]<=0))errors.push(`${k} must be positive and finite.`); if((metadata.tickSize===undefined)!==(metadata.tickValuePerLot===undefined))errors.push('tickSize and tickValuePerLot must be supplied together.'); if(metadata.volumeMin!==undefined&&metadata.volumeMax!==undefined&&metadata.volumeMin>metadata.volumeMax)errors.push('volumeMin cannot exceed volumeMax.'); return {valid:errors.length===0,errors}; }
export default {validateAccount,assertValidAccount,validateAccountMetadata,validateInstrumentMetadata};
