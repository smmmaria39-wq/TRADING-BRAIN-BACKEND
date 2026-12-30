// ===============================================
// File: src/database/decisions.repository.js
// Purpose: Persist idempotent PAPER decisions and connector delivery acknowledgements.
// ===============================================
import {databaseService} from './database.service.js';
import {paths} from './database.schema.js';

const validPlan=plan=>plan&&['entryPrice','stopLoss','takeProfit'].every(k=>Number.isFinite(Number(plan[k]))&&Number(plan[k])>0);
function createDecisionRecord(symbol,decisionId,decision) {
  if(!symbol||!decisionId||!decision||typeof decision!=='object')throw new Error('Symbol, decision ID and decision data are required.');
  const status=decision.status;if(!['CANDIDATE','NO_CANDIDATE','REJECTED','NO_TRADE','ANALYSIS_ONLY'].includes(status))throw new Error('Invalid decision status.');
  if(status==='CANDIDATE'){
    if(!['BUY','SELL'].includes(decision.direction)||!validPlan(decision.tradePlan)||decision.executionMode!=='PAPER'||!decision.confidence||!decision.configVersion)throw new Error('Candidate is missing direction, trade plan, confidence or PAPER configuration metadata.');
    const risk=Math.abs(Number(decision.tradePlan.entryPrice)-Number(decision.tradePlan.stopLoss)),reward=Math.abs(Number(decision.tradePlan.takeProfit)-Number(decision.tradePlan.entryPrice));if(risk<=0||reward/risk<1.5)throw new Error('Candidate reward-to-risk ratio is below 1.5:1.');
  }
  return {...decision,symbol,decisionId,status,active:status==='CANDIDATE',recordedAt:decision.recordedAt||decision.createdAt||new Date().toISOString()};
}
async function writeCandidateAtomically(record) {
  const result=await databaseService.transaction(paths.decisions(record.symbol),current=>{
    const decisions=current&&typeof current==='object'?current:{};
    const existing=Object.values(decisions).find(item=>item?.status==='CANDIDATE'&&item.active===true&&item.decisionId!==record.decisionId);
    if(existing)return undefined;if(decisions[record.decisionId])return decisions;return {...decisions,[record.decisionId]:record};
  });
  if(!result.committed){const existing=Object.values(result.value||{}).find(item=>item?.status==='CANDIDATE'&&item.active===true&&item.decisionId!==record.decisionId);return {reserved:false,existing:existing||null};}
  return {reserved:true,decisionId:record.decisionId};
}
export const decisionsRepository=Object.freeze({
  async saveDecision(symbolOrDecision,decisionId,decision) {
    const input=typeof symbolOrDecision==='object'&&decisionId===undefined?symbolOrDecision:null;
    const record=input?createDecisionRecord(input.symbol,input.decisionId,input):createDecisionRecord(symbolOrDecision,decisionId,decision);
    const prior=await databaseService.get(paths.decision(record.symbol,record.decisionId));if(prior)return prior;
    if(record.status==='CANDIDATE'){const result=await writeCandidateAtomically(record);if(!result.reserved){const e=new Error('An active candidate already exists for this symbol.');e.code='ACTIVE_CANDIDATE_EXISTS';e.existingCandidate=result.existing;throw e;}return record;}
    await databaseService.set(paths.decision(record.symbol,record.decisionId),record);return record;
  },
  getDecision(symbol,id){return databaseService.get(paths.decision(symbol,id));},
  async listDecisions(symbol,limit=100){if(!Number.isInteger(limit)||limit<1||limit>5000)throw new Error('Decision limit must be between 1 and 5000.');const value=await databaseService.get(paths.decisions(symbol));return Object.values(value||{}).filter(x=>x&&typeof x==='object').sort((a,b)=>String(b.recordedAt||'').localeCompare(String(a.recordedAt||''))).slice(0,limit);},
  async getActiveCandidate(symbol){return (await this.listDecisions(symbol,5000)).find(x=>x.status==='CANDIDATE'&&x.active===true)||null;},
  async reserveActiveCandidate(symbol,id,decision){const record=createDecisionRecord(symbol,id,{...decision,status:'CANDIDATE'});return writeCandidateAtomically(record);},
  async releaseActiveCandidate(symbol,id){const result=await databaseService.transaction(paths.decisions(symbol),current=>{if(!current?.[id]||current[id].status!=='CANDIDATE'||current[id].active!==true)return current;return {...current,[id]:{...current[id],active:false,releasedAt:new Date().toISOString()}};});return Boolean(result.committed&&result.value?.[id]?.active===false);},
  async listPendingDecisions({symbols,connectorId,limit=50}={}) {
    if(!Array.isArray(symbols)||!symbols.length||!connectorId)throw new Error('Connector ID and supported symbols are required.');if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error('Pending decision limit must be between 1 and 100.');
    const ackKey=Buffer.from(String(connectorId)).toString('base64url');const all=[];
    for(const symbol of symbols){const rows=await this.listDecisions(symbol,5000);for(const row of rows){if(row.status!=='CANDIDATE'||row.active!==true||!['BUY','SELL'].includes(row.direction)||!validPlan(row.tradePlan))continue;const ack=await databaseService.get(`decision_delivery_acks/${ackKey}/${symbol}/${row.decisionId}`);if(ack&&['RECEIVED','REJECTED'].includes(ack.status))continue;all.push(row);}}
    return all.sort((a,b)=>String(a.recordedAt||'').localeCompare(String(b.recordedAt||''))).slice(0,limit);
  },
  async acknowledgeDecision({symbol,decisionId,connectorId,status}={}) {
    if(!symbol||!decisionId||!connectorId||!['RECEIVED','REJECTED'].includes(status))throw new Error('Valid acknowledgement fields are required.');const candidate=await this.getDecision(symbol,decisionId);if(!candidate||candidate.status!=='CANDIDATE'||candidate.active!==true)return false;const key=Buffer.from(String(connectorId)).toString('base64url');await databaseService.set(`decision_delivery_acks/${key}/${symbol}/${decisionId}`,{connectorId,status,acknowledgedAt:new Date().toISOString(),mode:'PAPER'});if(status==='REJECTED')await this.releaseActiveCandidate(symbol,decisionId);return true;
  },
  async rejectCandidate(symbol,decisionId,reason='CANDIDATE_REJECTED'){const current=await this.getDecision(symbol,decisionId);if(!current||current.status!=='CANDIDATE')return false;await databaseService.set(paths.decision(symbol,decisionId),{...current,status:'REJECTED',active:false,rejectionReasons:[...(current.rejectionReasons||[]),reason],rejectedAt:new Date().toISOString()});return true;}
});
export default decisionsRepository;
