// ===============================================
// File: src/risk/lot-size.manager.js
// Purpose: PAPER sizing from actual broker-reported contract specifications.
// ===============================================
export class LotSizeManager {
  constructor({riskFraction=0.005,maxRiskFraction=0.005}={}) { if(!Number.isFinite(riskFraction)||riskFraction<=0||riskFraction>0.005||!Number.isFinite(maxRiskFraction)||riskFraction>maxRiskFraction||maxRiskFraction>0.005)throw new Error('Risk fraction must not exceed the approved 0.5% limit.');this.config={riskFraction,maxRiskFraction}; }
  calculate({virtualEquity,entryPrice,stopLoss,instrument={},accountCurrency}={}) {
    const equity=Number(virtualEquity),entry=Number(entryPrice),stop=Number(stopLoss),distance=Math.abs(entry-stop);
    if(![equity,entry,stop].every(Number.isFinite)||equity<=0||entry<=0||stop<=0||distance<=0)return {allowed:false,size:0,reason:'INVALID_SIZING_INPUT'};
    const tickSize=Number(instrument.tickSize),tickValue=Number(instrument.tickValuePerLot),minimum=Number(instrument.minimumLot),maximum=Number(instrument.maximumLot),step=Number(instrument.lotStep);
    if(!instrument.contractSize||!accountCurrency||instrument.accountCurrency!==accountCurrency||![tickSize,tickValue,minimum,maximum,step].every(Number.isFinite)||tickSize<=0||tickValue<=0||minimum<=0||maximum<minimum||step<=0)return {allowed:false,size:0,reason:'MISSING_OR_INVALID_BROKER_CONTRACT_SPECIFICATIONS'};
    const lossPerLot=(distance/tickSize)*tickValue;if(!Number.isFinite(lossPerLot)||lossPerLot<=0)return {allowed:false,size:0,reason:'INVALID_TICK_ECONOMICS'};
    const riskBudget=equity*this.config.riskFraction,raw=riskBudget/lossPerLot,stepped=Math.floor((raw+Number.EPSILON)/step)*step,size=Number(Math.min(maximum,stepped).toFixed(8)),minimumRisk=lossPerLot*minimum;
    if(size<minimum||minimumRisk>riskBudget+1e-10)return {allowed:false,size:0,riskBudget,minimumRisk,reason:'MINIMUM_LOT_EXCEEDS_RISK_BUDGET'};
    return {allowed:true,size,riskBudget,estimatedRisk:lossPerLot*size,riskFraction:this.config.riskFraction,mode:'PAPER',virtualOnly:true,contractSpecifications:{tickSize,tickValuePerLot:tickValue,contractSize:instrument.contractSize}};
  }
}
export default LotSizeManager;
