// ===============================================
// File: src/learning/timeframe.performance.js
// Purpose: Report completed PAPER outcomes grouped by timeframe and M5/M15 agreement condition.
// ===============================================

export function analyseTimeframePerformance(trades=[]){if(!Array.isArray(trades))throw new TypeError('Trades must be an array.');const groups={};for(const trade of trades){if(!trade||!['CLOSED','COMPLETED'].includes(trade.status)||!Number.isFinite(Number(trade.realizedPnl)))continue;const timeframe=String(trade.timeframe||'UNSPECIFIED');const agreement=trade.timeframeAgreement===true?'AGREED':trade.timeframeAgreement===false?'DISAGREED':'UNRECORDED';const key=`${timeframe}:${agreement}`;const g=groups[key]??(groups[key]={timeframe,agreement,sampleSize:0,wins:0,netPnl:0});g.sampleSize+=1;g.netPnl+=Number(trade.realizedPnl);if(Number(trade.realizedPnl)>0)g.wins+=1;}return {mode:'PAPER',groups:Object.values(groups).map(g=>({...g,winRate:g.sampleSize?g.wins/g.sampleSize:null})),calculatedAt:new Date().toISOString()};}
export default analyseTimeframePerformance;
