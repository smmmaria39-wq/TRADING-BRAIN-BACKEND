
// ===============================================
// File: src/risk/risk.engine.js
// Purpose: Central mode-aware risk approval gate; non-PAPER requires verified broker state.
// ===============================================

export class RiskEngine {
  constructor({
    mode = 'PAPER',
    safetyGuard,
    lotSizeManager,
    drawdownManager,
    positionLimits,
    stopLossManager,
    exposureManager,
    maxAggregateRisk,
    maxInstrumentRisk,
    maxTotalMargin,
    maxInstrumentMargin,
    dataQualityCheck
  } = {}) {
    mode = String(mode || '').trim().toUpperCase();
    if (!['PAPER', 'DEMO', 'LIVE'].includes(mode)) throw new Error('Unsupported RiskEngine mode.');
    // PAPER may use its explicit simulation defaults. DEMO/LIVE must supply
    // their own approved caps; they never inherit PAPER risk settings.
    if (mode === 'PAPER') { maxAggregateRisk ??= 0.015; maxInstrumentRisk ??= 0.005; maxTotalMargin ??= 0.20; maxInstrumentMargin ??= 0.10; }
    if (![maxAggregateRisk, maxInstrumentRisk, maxTotalMargin, maxInstrumentMargin].every(value => Number.isFinite(value) && value > 0 && value < 1)) throw new Error(`${mode} risk and margin caps must be explicitly configured as positive fractions below 1; PAPER caps are not inherited.`);
    this.mode = mode;
    if (!exposureManager) throw new TypeError(`${mode} requires an explicitly configured ExposureManager; exposure cannot be skipped.`);

    for (const [name, value] of Object.entries({
      safetyGuard,
      lotSizeManager,
      drawdownManager,
      positionLimits,
      stopLossManager
    })) {
      if (!value) {
        throw new TypeError(`${name} is required.`);
      }
    }

    for (const [name, value] of Object.entries({
      maxAggregateRisk,
      maxInstrumentRisk,
      maxTotalMargin,
      maxInstrumentMargin
    })) {
      if (
        !Number.isFinite(value) ||
        value <= 0 ||
        value >= 1
      ) {
        throw new Error(
          `${name} must be a positive fraction.`
        );
      }
    }

    this.guard = safetyGuard;
    this.sizer = lotSizeManager;
    this.drawdown = drawdownManager;
    this.limits = positionLimits;
    this.stops = stopLossManager;
    this.exposure = exposureManager;
    this.dataQualityCheck = typeof dataQualityCheck === 'function' ? dataQualityCheck : null;

    this.caps = {
      maxAggregateRisk,
      maxInstrumentRisk,
      maxTotalMargin,
      maxInstrumentMargin
    };
  }

  async evaluate({
    candidate,
    positions = [],
    activeCandidates = [],
    account,
    marketData,
    controls,
    instrument
  } = {}) {
    const reasons = [];
    if (this.dataQualityCheck) { try { if (!(await this.dataQualityCheck(marketData, candidate))) reasons.push('DATA_QUALITY_FAILED'); } catch { reasons.push('DATA_QUALITY_FAILED'); } }
    if (!Array.isArray(positions) || !Array.isArray(activeCandidates)) return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, reasons: ['INVALID_POSITION_COLLECTION'] };
    if (candidate && (typeof candidate.symbol !== 'string' || !candidate.symbol.trim())) return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, reasons: ['CANDIDATE_SYMBOL_MISSING'] };
    if (account && this.mode !== 'PAPER' && (account.verified !== true || !account.accountId || !account.connectorId || account.mode !== this.mode || account.accountType !== (this.mode === 'LIVE' ? 'REAL' : 'DEMO'))) {
      return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, reasons: ['BROKER_ACCOUNT_BINDING_OR_TYPE_UNVERIFIED'] };
    }

    if (!candidate || !account || typeof account !== 'object' || Array.isArray(account)) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: this.mode,
        size: 0,
        reasons: [
          'CANDIDATE_OR_ACCOUNT_MISSING'
        ]
      };
    }

    try {
      await this.guard.assertAllowed({
        candidate,
        marketData,
        controls,
        account,
        mode: this.mode
      });
    } catch (error) {
      reasons.push(
        ...(error.reasons || [
          'SAFETY_GUARD_BLOCKED'
        ])
      );
    }

    const plan = candidate.tradePlan || candidate;

    const side = ['BUY', 'BULLISH'].includes(
      candidate.direction
    )
      ? 'LONG'
      : ['SELL', 'BEARISH'].includes(
          candidate.direction
        )
        ? 'SHORT'
        : null;

    if (!side) {
      reasons.push('INVALID_DIRECTION');
    }

    const entry = Number(plan.entryPrice);
    const stop = Number(plan.stopLoss);
    const target = Number(plan.takeProfit);

    let stopCheck;

    try {
      stopCheck = this.stops.validate({
        symbol: candidate.symbol,
        direction: side,
        entryPrice: entry,
        stopLoss: stop,
        takeProfit: target,
        instrument: instrument || marketData?.instrument || {},
        orderType: plan.orderType
      });

      if (!stopCheck.valid) {
        reasons.push(...stopCheck.reasons);
      }
    } catch {
      reasons.push('INVALID_STOP_LOSS');
    }

    const stopDistance = Math.abs(entry - stop);
    const rewardDistance = Math.abs(target - entry);

    const rr = rewardDistance / stopDistance;

    if (
      !Number.isFinite(rr) ||
      rr < 1.5
    ) {
      reasons.push('REWARD_RISK_BELOW_1_5');
    }

    const limitCheck = this.limits.evaluate({
      positions,
      symbol: candidate.symbol,
      activeCandidates
    });

    if (!limitCheck.allowed) {
      reasons.push(...limitCheck.reasons);
    }

    let dd;

    try {
      dd = this.drawdown.evaluate({
        peakEquity: Number(account.highWaterMarkEquity ?? account.peakEquity),
        currentEquity: Number(account.equity),
        dailyStartingEquity: Number(
          account.dailyStartingEquity
        ),
        dailyRealizedPnl: Number(
          account.dailyRealizedPnl
        ),
        dailyUnrealizedPnl: Number(
          account.dailyUnrealizedPnl
        ),
        mode: this.mode
      });

      if (dd.breached || dd.dailyLossBreached) {
        reasons.push('DAILY_DRAWDOWN_LIMIT');
      }
    } catch {
      reasons.push(
        'INCOMPLETE_ACCOUNT_EQUITY_OR_DAILY_PNL'
      );
    }

    if (reasons.length) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: this.mode,
        size: 0,
        stopCheck,
        limitCheck,
        drawdown: dd,
        reasons
      };
    }

    const instrumentData = instrument || marketData?.instrument || {};
    if (!instrumentData || typeof instrumentData !== 'object' || Array.isArray(instrumentData)) {
      return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, reasons: ['INSTRUMENT_METADATA_INVALID'] };
    }

    let sizing;
    try { sizing = this.sizer.calculate({
      virtualEquity: this.mode === 'PAPER' ? Number(account.equity) : undefined,
      accountEquity: this.mode === 'PAPER' ? undefined : Number(account.equity),
      mode: this.mode,
      entryPrice: entry,
      stopLoss: stop,
      instrument: instrumentData,
      accountCurrency: account.currency
    }); } catch { return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, reasons: ['POSITION_SIZING_FAILED'] }; }

    if (!sizing?.allowed) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: this.mode,
        size: 0,
        sizing,
        reasons: [sizing.reason]
      };
    }

    const equity = Number(account.equity);
    const proposedRisk = Number(sizing.estimatedRisk);
    if (this.exposure) {
      const exposureAmount = Number(plan.exposureAmount ?? (Number(instrumentData.exposurePerLot) * sizing.size));
      const exposureCheck = this.exposure.evaluate({ positions, symbol: candidate.symbol, proposedExposure: exposureAmount, accountEquity: equity, mode: this.mode });
      if (!exposureCheck.allowed) return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, sizing, exposure: exposureCheck, reasons: exposureCheck.reasons };
    } else {
      return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, sizing, reasons: ['EXPOSURE_POLICY_UNAVAILABLE'] };
    }


    const open = positions.filter(position => position?.status === 'OPEN' && (position.mode || 'PAPER') === this.mode);
    if (positions.some(position => position?.status === 'OPEN' && position.mode && position.mode !== this.mode)) {
      return { allowed: false, status: 'NO_TRADE', mode: this.mode, size: 0, reasons: ['CROSS_MODE_POSITION_PRESENT'] };
    }

    const riskOf = position =>
      Number(position.riskAmount);

    const marginOf = position =>
      Number(position.marginUsed);

    if (
      !Number.isFinite(equity) ||
      equity <= 0 ||
      !Number.isFinite(proposedRisk) ||
      proposedRisk <= 0
    ) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: this.mode,
        size: 0,
        reasons: ['INVALID_ACCOUNT_EQUITY_OR_RISK']
      };
    }

    if (
      open.some(position =>
        !Number.isFinite(riskOf(position)) ||
        !Number.isFinite(marginOf(position))
      )
    ) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: this.mode,
        size: 0,
        reasons: [
          'EXISTING_POSITION_RISK_OR_MARGIN_UNKNOWN'
        ]
      };
    }

    const totalRisk = open.reduce(
      (sum, position) => sum + riskOf(position),
      0
    );

    const sameRisk = open
      .filter(position =>
        position.symbol === candidate.symbol
      )
      .reduce(
        (sum, position) => sum + riskOf(position),
        0
      );

    if (
      totalRisk + proposedRisk >
      equity * this.caps.maxAggregateRisk
    ) {
      reasons.push('AGGREGATE_OPEN_RISK_LIMIT');
    }

    if (
      sameRisk + proposedRisk >
      equity * this.caps.maxInstrumentRisk
    ) {
      reasons.push('INSTRUMENT_OPEN_RISK_LIMIT');
    }

    if (proposedRisk > equity * this.sizer.maxRiskFraction) {
      reasons.push('POSITION_RISK_LIMIT');
    }

    const marginPerLot = Number(
      instrumentData.marginPerLot
    );

    if (
      !Number.isFinite(marginPerLot) ||
      marginPerLot <= 0
    ) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: this.mode,
        size: 0,
        sizing,
        reasons: [
          'MARGIN_SPECIFICATION_UNAVAILABLE'
        ]
      };
    }

    const proposedMargin =
      marginPerLot * sizing.size;

    const totalMargin = open.reduce(
      (sum, position) => sum + marginOf(position),
      0
    );

    const sameMargin = open
      .filter(position =>
        position.symbol === candidate.symbol
      )
      .reduce(
        (sum, position) => sum + marginOf(position),
        0
      );

    if (
      totalMargin + proposedMargin >
      equity * this.caps.maxTotalMargin
    ) {
      reasons.push('TOTAL_MARGIN_LIMIT');
    }

    if (
      sameMargin + proposedMargin >
      equity * this.caps.maxInstrumentMargin
    ) {
      reasons.push('INSTRUMENT_MARGIN_LIMIT');
    }

    return {
      allowed: reasons.length === 0,
      status: reasons.length ? 'NO_TRADE' : 'APPROVED',
      mode: this.mode,
      size: reasons.length ? 0 : sizing.size,
      riskAmount: proposedRisk,
      marginUsed: proposedMargin,
      sizing,
      stopCheck,
      limitCheck,
      drawdown: dd,
      reasons: [...new Set(reasons)]
    };
  }
}

export default RiskEngine;
