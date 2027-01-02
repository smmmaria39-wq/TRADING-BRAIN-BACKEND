// Canonical RTDB paths. Existing PAPER roots remain unchanged; broker state is namespaced below existing roots.
const segment=value=>{const s=String(value??'').trim();if(!s||/[.#$\[\]/]/.test(s))throw new Error('Invalid Firebase path segment.');return s;};
// Broker account IDs are login@server, and server names may contain characters
// Firebase forbids in keys. IDs without them are stored exactly as before.
const accountSegment=value=>segment(String(value??'').replace(/[.#$\[\]/]/g,c=>'%'+c.charCodeAt(0).toString(16)));
export const DB_SCHEMA_VERSION=2;
export const DB_PATHS=Object.freeze({systemStatus:'system/status',brainSettings:'settings/brain',controls:'controls',virtualAccount:'account/virtual',virtualPositions:'positions/virtual',performanceSummary:'performance/summary',accountSnapshots:'account/broker',brokerPositions:'positions/broker',brokerOrders:'orders/broker',brokerDeals:'deals/broker',reconciliation:'reconciliation',commandRoot:'commands',legacyBrokerCommandRoot:'broker_commands',legacyBrokerAccountRoot:'broker_accounts',legacyBrokerMetadataRoot:'broker_symbol_metadata',legacyBrokerDayRoot:'broker_day',connectorRoot:'connector',decisionRoot:'decisions'});
export const paths=Object.freeze({connector:id=>`connector/${segment(id)}`,connectorAccount:(mode,id)=>`account/broker/${segment(mode)}/${accountSegment(id)}`,candles:(symbol,timeframe,candleId)=>`market_data/${segment(symbol)}/${segment(timeframe)}/${segment(candleId)}`,candleSeries:(symbol,timeframe)=>`market_data/${segment(symbol)}/${segment(timeframe)}`,analysis:(symbol,timeframe,candleId)=>`analysis/${segment(symbol)}/${segment(timeframe)}/${segment(candleId)}`,decisions:symbol=>`decisions/${segment(symbol)}`,decision:(symbol,id)=>`decisions/${segment(symbol)}/${segment(id)}`,commands:id=>`commands/${segment(id)}`,brokerAccount:(mode,accountId)=>`account/broker/${segment(mode)}/${accountSegment(accountId)}`,brokerReconciliation:(mode,accountId)=>`reconciliation/${segment(mode)}/${accountSegment(accountId)}`,brokerMetadata:(connectorId,symbol)=>`broker_symbol_metadata/${segment(connectorId)}/${segment(symbol)}`,virtualPosition:id=>`positions/virtual/${segment(id)}`,virtualPositions:'positions/virtual',tradeHistory:'trades/virtual',brokerPositions:(mode,accountId)=>`positions/broker/${segment(mode)}/${accountSegment(accountId)}`,brokerPosition:(mode,accountId,positionId)=>`positions/broker/${segment(mode)}/${accountSegment(accountId)}/${segment(positionId)}`,brokerOrders:(mode,accountId)=>`orders/broker/${segment(mode)}/${accountSegment(accountId)}`,brokerOrder:(mode,accountId,orderId)=>`orders/broker/${segment(mode)}/${accountSegment(accountId)}/${segment(orderId)}`,brokerDeals:(mode,accountId)=>`deals/broker/${segment(mode)}/${accountSegment(accountId)}`,brokerDeal:(mode,accountId,dealId)=>`deals/broker/${segment(mode)}/${accountSegment(accountId)}/${segment(dealId)}`,reconciliation:(mode,accountId)=>`reconciliation/${segment(mode)}/${accountSegment(accountId)}`,analytics:(period,key)=>`analytics/${segment(period)}/${segment(key)}`,logs:(date,id)=>`logs/${segment(date)}/${segment(id)}`,notification:id=>`notifications/${segment(id)}`});
export const DB_PATH_MAPPING=Object.freeze([
 {legacy:'account/virtual',purpose:'Existing PAPER virtual balance/equity; never store broker values here.'},
 {legacy:'positions/virtual',purpose:'Existing PAPER virtual positions.'},
 {legacy:'trades/virtual',purpose:'Existing PAPER closed-trade history.'},
 {legacy:'connector/{connectorId}',purpose:'Existing connector identity/status plus validated account binding.'},
 {legacy:'broker_accounts/{connectorId}',purpose:'Compatibility mirror for existing connector account snapshots; canonical broker account is account/broker/{mode}/{accountId}.'},
 {legacy:'broker_commands/{connectorId}',purpose:'Legacy broker command records; new broker commands use commands/{connectorId} alongside isolated PAPER commands, distinguished by mode and simulationOnly.'},
 {legacy:'broker_symbol_metadata/{connectorId}/{symbol}',purpose:'Active connector-scoped broker symbol metadata; records are mode/account scoped and consumed by broker execution.'},
 {legacy:'broker_day/{connectorId}',purpose:'Connector-scoped daily starting-equity baseline used by broker risk checks.'},
 {legacy:'decisions/{symbol}/{decisionId}',purpose:'Existing decision history plus schemaVersion, executionMode, risk evidence and command references when available.'},
 {canonical:'commands/{connectorId}',purpose:'Durable PAPER and broker command lifecycle; mode and simulationOnly keep execution domains isolated.'},
 {added:'account/broker/{mode}/{accountId}',purpose:'Timestamped broker account snapshots isolated by mode and account.'},
 {added:'positions/broker/{mode}/{accountId}',purpose:'Broker-reported positions, separate from virtual positions.'},
 {added:'orders/broker/{mode}/{accountId} and deals/broker/{mode}/{accountId}',purpose:'Broker order/deal lifecycle records keyed by broker identifiers.'},
 {added:'reconciliation/{mode}/{accountId}',purpose:'Reconciliation outcomes and drift audit.'}
]);

// Shared command filter used by the API reconciliation endpoint and contract tests.
export function selectBrokerReconciliationCommands(records, { mode, accountId } = {}) {
 const rows = records && typeof records === 'object' && !Array.isArray(records) ? Object.values(records) : [];
 return rows.filter(item => item && item.simulationOnly !== true && item.mode === mode && String(item.accountId) === String(accountId) && ['PENDING','CLAIMED','ACKNOWLEDGED','ACCEPTED','FILLED','PARTIAL','REJECTED','UNKNOWN','EXPIRED'].includes(item.status));
}
