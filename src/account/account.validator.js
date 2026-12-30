// ===============================================
// File: src/account/account.validator.js
// Purpose: Validates virtual account metadata and state
// ===============================================

const REQUIRED_ACCOUNT_FIELDS = [
 'accountId',
 'currency',
 'initialBalance',
 'balance',
 'equity',
 'realizedPnl',
 'unrealizedPnl',
 'createdAt',
 'updatedAt'
];

const isFiniteNumber = (value) =>
 typeof value === 'number' && Number.isFinite(value);

export function validateAccount(account) {
 const errors = [];
 
 if (!account || typeof account !== 'object' || Array.isArray(account)) {
  return {
   valid: false,
   errors: ['Account must be a valid object.']
  };
 }
 
 for (const field of REQUIRED_ACCOUNT_FIELDS) {
  if (account[field] === undefined || account[field] === null) {
   errors.push(`Missing required field: ${field}`);
  }
 }
 
 if (typeof account.accountId !== 'string' || !account.accountId.trim()) {
  errors.push('Invalid accountId.');
 }
 
 if (typeof account.currency !== 'string' || !/^[A-Z]{3}$/.test(account.currency)) {
  errors.push('Account currency must be a three-letter uppercase currency code.');
 }
 
 const numericFields = [
  'initialBalance',
  'balance',
  'equity',
  'realizedPnl',
  'unrealizedPnl'
 ];
 
 for (const field of numericFields) {
  if (!isFiniteNumber(account[field])) {
   errors.push(`${field} must be a finite number.`);
  }
 }
 
 if (
  isFiniteNumber(account.initialBalance) &&
  account.initialBalance < 0
 ) {
  errors.push('Initial balance cannot be negative.');
 }
 
 if (
  isFiniteNumber(account.balance) &&
  account.balance < 0
 ) {
  errors.push('Virtual cash balance cannot be negative.');
 }
 
 if (
  isFiniteNumber(account.balance) &&
  isFiniteNumber(account.realizedPnl) &&
  isFiniteNumber(account.initialBalance) &&
  Math.abs(
   account.balance -
   (account.initialBalance + account.realizedPnl)
  ) > 0.000001
 ) {
  errors.push('Balance does not reconcile with initial balance and realized P&L.');
 }
 
 if (
  isFiniteNumber(account.equity) &&
  isFiniteNumber(account.balance) &&
  isFiniteNumber(account.unrealizedPnl) &&
  Math.abs(
   account.equity -
   (account.balance + account.unrealizedPnl)
  ) > 0.000001
 ) {
  errors.push('Equity does not reconcile with balance and unrealized P&L.');
 }
 
 if (
  typeof account.createdAt !== 'string' ||
  !Number.isFinite(Date.parse(account.createdAt))
 ) {
  errors.push('Invalid createdAt timestamp.');
 }
 
 if (
  typeof account.updatedAt !== 'string' ||
  !Number.isFinite(Date.parse(account.updatedAt))
 ) {
  errors.push('Invalid updatedAt timestamp.');
 }
 
 return {
  valid: errors.length === 0,
  errors
 };
}

export function validateInstrumentMetadata(metadata) {
 const errors = [];
 if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return { valid: false, errors: ['Instrument metadata is required.'] };
 for (const field of ['tickSize', 'tickValuePerLot']) {
  if (metadata[field] !== undefined && (typeof metadata[field] !== 'number' || !Number.isFinite(metadata[field]) || metadata[field] <= 0)) errors.push(`${field} must be a positive finite number.`);
 }
 if ((metadata.tickSize === undefined) !== (metadata.tickValuePerLot === undefined)) errors.push('tickSize and tickValuePerLot must be supplied together.');
 return { valid: errors.length === 0, errors };
}

export function assertValidAccount(account) {
 const result = validateAccount(account);
 
 if (!result.valid) {
  const error = new Error(
   `Virtual account validation failed: ${result.errors.join('; ')}`
  );
  
  error.code = 'INVALID_VIRTUAL_ACCOUNT';
  error.details = result.errors;
  
  throw error;
 }
 
 return account;
}

export function validateAccountMetadata(metadata) {
 const errors = [];
 
 if (!metadata || typeof metadata !== 'object') {
  return {
   valid: false,
   errors: ['Account metadata is required.']
  };
 }
 
 if (
  typeof metadata.accountId !== 'string' ||
  !metadata.accountId.trim()
 ) {
  errors.push('A valid accountId is required.');
 }
 
 if (
  typeof metadata.currency !== 'string' ||
  !metadata.currency.trim()
 ) {
  errors.push('A valid currency is required.');
 }
 
 return {
  valid: errors.length === 0,
  errors
 };
}

export default {
 validateAccount,
 assertValidAccount,
 validateAccountMetadata,
 validateInstrumentMetadata
};