
// ===============================================
// File: src/risk/risk.engine.js
// Purpose: Apply approved PAPER risk limits.
// ===============================================

export class RiskEngine {
  constructor({
    mode = 'PAPER',
    safetyGuard,
    lotSizeManager,
    drawdownManager,
    positionLimits,
    stopLossManager,
    maxAggregateRisk = 0.015,
    maxInstrumentRisk = 0.005,
    maxTotalMargin = 0.20,
    maxInstrumentMargin = 0.10
  } = {}) {
    if (mode !== 'PAPER') {
      throw new Error(
        'RiskEngine supports PAPER mode only.'
      );
    }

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

    if (!candidate || !account) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: 'PAPER',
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
        mode: 'PAPER'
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
        stopLoss: stop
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
        peakEquity: Number(account.peakEquity),
        currentEquity: Number(account.equity),
        dailyStartingEquity: Number(
          account.dailyStartingEquity
        ),
        dailyRealizedPnl: Number(
          account.dailyRealizedPnl
        ),
        dailyUnrealizedPnl: Number(
          account.dailyUnrealizedPnl
        )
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
        mode: 'PAPER',
        size: 0,
        stopCheck,
        limitCheck,
        drawdown: dd,
        reasons
      };
    }

    const instrumentData =
      instrument || marketData?.instrument || {};

    const sizing = this.sizer.calculate({
      virtualEquity: Number(account.equity),
      entryPrice: entry,
      stopLoss: stop,
      instrument: instrumentData,
      accountCurrency: account.currency
    });

    if (!sizing.allowed) {
      return {
        allowed: false,
        status: 'NO_TRADE',
        mode: 'PAPER',
        size: 0,
        sizing,
        reasons: [sizing.reason]
      };
    }

    const equity = Number(account.equity);
    const proposedRisk = Number(sizing.estimatedRisk);

    const open = positions.filter(
      position => position?.status === 'OPEN'
    );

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
        mode: 'PAPER',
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
        mode: 'PAPER',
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

    if (proposedRisk > equity * 0.005) {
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
        mode: 'PAPER',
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
      mode: 'PAPER',
      size: reasons.length ? 0 : sizing.size,
      riskAmount: proposedRisk,
      marginUsed: proposedMargin,
      sizing,
      stopCheck,
      limitCheck,
      drawdown: dd,
      reasons
    };
  }
}

export default RiskEngine;
