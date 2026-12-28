// ===============================================
// File: src/analysis/market/spread.analyser.js
// Purpose: Validate bid/ask metadata and enforce a configured maximum spread.
// ===============================================
export function analyseSpread(quote,{maximumSpread}={}) {
 if(!quote||!Number.isFinite(Number(quote.bid))||!Number.isFinite(Number(quote.ask)))throw new TypeError('Bid and ask are required.');const bid=Number(quote.bid),ask=Number(quote.ask),cap=Number(maximumSpread);if(bid<=0||ask<bid)throw new RangeError('Quote is invalid: ask must be greater than or equal to bid and prices positive.');if(!Number.isFinite(cap)||cap<0)throw new Error('maximumSpread must be configured as a non-negative number.');const spread=ask-bid;return {bid,ask,spread,maximumSpread:cap,accepted:spread<=cap,timestamp:quote.timestamp??null,reason:spread<=cap?null:'SPREAD_EXCEEDED'};
}
export default analyseSpread;
