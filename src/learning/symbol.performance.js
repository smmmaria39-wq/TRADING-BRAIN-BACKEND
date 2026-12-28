// ===============================================
// File: src/learning/symbol.performance.js
// Purpose: Report completed PAPER simulation outcomes separately for each supported symbol.
// ===============================================

import { INSTRUMENTS } from '../constants/instruments.js';
export function analyseSymbolPerformance(trades=[]){if(!Array.isArray(trades))throw new TypeError('Trades must be an array.');const groups=Object.fromEntries(INSTRUMENTS.map(symbol=>[symbol,{symbol,sampleSize:0,wins:0,losses:0,netPnl:0}]));for(const trade of trades){if(!trade||!['CLOSED','COMPLETED'].includes(trade.status)||!Number.isFinite(Number(trade.realizedPnl)))continue;const symbol=String(trade.symbol||'').toUpperCase();if(!groups[symbol])continue;const g=groups[symbol],pnl=Number(trade.realizedPnl);g.sampleSize+=1;g.netPnl+=pnl;if(pnl>0)g.wins+=1;else if(pnl<0)g.losses+=1;}return {mode:'PAPER',symbols:Object.values(groups).map(g=>({...g,winRate:g.sampleSize?g.wins/g.sampleSize:null})),calculatedAt:new Date().toISOString()};}
export default analyseSymbolPerformance;
