
// ===============================================
// File: src/database/decisions.repository.js
// Purpose: Persist decisions under the canonical Firebase
//          decisions path and enforce one active candidate
//          per symbol using atomic database transactions.
// ===============================================

import { databaseService } from './database.service.js';
import { paths } from './database.schema.js';

/**
 * Creates a normalized decision record.
 */
function createDecisionRecord(symbol, decisionId, decision) {
  if (!symbol || !decisionId || !decision || typeof decision !== 'object') {
    throw new Error('Symbol, decision ID and decision data are required.');
  }

  const status = decision.status;

  if (
    status !== 'CANDIDATE' &&
    status !== 'NO_CANDIDATE'
  ) {
    throw new Error('Invalid decision status.');
  }

  return {
    ...decision,
    symbol,
    decisionId,
    status,
    active: status === 'CANDIDATE',
    recordedAt:
      decision.recordedAt ||
      decision.createdAt ||
      new Date().toISOString()
  };
}

/**
 * Atomically writes a candidate into decisions/{symbol}.
 *
 * The transaction operates on the documented parent path,
 * preventing two different active candidates for one symbol.
 */
async function writeCandidateAtomically(record) {
  const symbolPath = paths.decisions(record.symbol);

  const result = await databaseService.transaction(
    symbolPath,
    current => {
      const decisions =
        current && typeof current === 'object'
          ? current
          : {};

      const existingActive = Object.values(decisions).find(
        item =>
          item &&
          item.status === 'CANDIDATE' &&
          item.active === true &&
          item.decisionId !== record.decisionId
      );

      if (existingActive) {
        return undefined;
      }

      // Preserve idempotency for an already-recorded decision.
      if (decisions[record.decisionId]) {
        return decisions;
      }

      return {
        ...decisions,
        [record.decisionId]: record
      };
    }
  );

  if (!result.committed) {
    const alreadyPresent = result.value?.[record.decisionId];
    if (alreadyPresent) return { reserved: true, decisionId: record.decisionId, existing: true };
    const existing = Object.values(result.value || {}).find(
      item =>
        item &&
        item.status === 'CANDIDATE' &&
        item.active === true &&
        item.decisionId !== record.decisionId
    );

    return {
      reserved: false,
      existing: existing || null
    };
  }

  return {
    reserved: true,
    decisionId: record.decisionId
  };
}

export const decisionsRepository = Object.freeze({

  /**
   * Saves a decision.
   *
   * Supported interfaces:
   * saveDecision(decision)
   * saveDecision(symbol, decisionId, decision)
   */
  async saveDecision(symbolOrDecision, decisionId, decision) {
    let record;

    if (
      symbolOrDecision &&
      typeof symbolOrDecision === 'object' &&
      decisionId === undefined
    ) {
      const input = symbolOrDecision;

      record = createDecisionRecord(
        input.symbol,
        input.decisionId,
        input
      );
    } else {
      record = createDecisionRecord(
        symbolOrDecision,
        decisionId,
        decision
      );
    }

    // Preserve idempotency for an existing decision before reserving a candidate.
    const alreadySaved = await databaseService.get(
      paths.decision(record.symbol, record.decisionId)
    );
    if (alreadySaved) return alreadySaved;

    // Candidate records must pass the atomic uniqueness check.
    if (record.status === 'CANDIDATE') {
      const result = await writeCandidateAtomically(record);

      if (!result.reserved) {
        const error = new Error(
          'An active candidate already exists for this symbol.'
        );

        error.code = 'ACTIVE_CANDIDATE_EXISTS';
        error.existingCandidate = result.existing;

        throw error;
      }

      return record;
    }

    // NO_CANDIDATE records are stored directly under:
    // decisions/{symbol}/{decisionId}
    await databaseService.setIfAbsent(
      paths.decision(record.symbol, record.decisionId),
      record
    );
    return (await databaseService.get(paths.decision(record.symbol, record.decisionId))) || record;
  },

  /**
   * Retrieves one decision.
   */
  getDecision(symbol, decisionId) {
    return databaseService.get(
      paths.decision(symbol, decisionId)
    );
  },

  /**
   * Lists decisions for one symbol.
   */
  async listDecisions(symbol, limit = 100) {
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 5000
    ) {
      throw new Error('Decision limit must be between 1 and 5000.');
    }

    const value = await databaseService.get(
      paths.decisions(symbol)
    );

    return Object.values(value || {})
      .filter(item => item && typeof item === 'object')
      .sort((a, b) =>
        String(b.recordedAt || '').localeCompare(
          String(a.recordedAt || '')
        )
      )
      .slice(0, limit);
  },

  /**
   * Finds the active candidate for a symbol.
   */
  async getActiveCandidate(symbol) {
    const decisions = await this.listDecisions(symbol, 5000);

    return decisions.find(
      item =>
        item.status === 'CANDIDATE' &&
        item.active === true
    ) || null;
  },

  /**
   * Reserves an active candidate using the canonical
   * decisions/{symbol} database path.
   */
  async reserveActiveCandidate(symbol, decisionId, decision) {
    const record = createDecisionRecord(
      symbol,
      decisionId,
      {
        ...decision,
        status: 'CANDIDATE'
      }
    );

    return writeCandidateAtomically(record);
  },



  /**
   * Lists only active, actionable PAPER candidates not yet acknowledged
   * by this connector. A proposal without a complete price plan is never delivered.
   */
  async listPendingDecisions({ symbols = [], connectorId, limit = 50 } = {}) {
    if (typeof connectorId !== 'string' || !connectorId.trim()) throw new Error('connectorId is required.');
    if (!Array.isArray(symbols) || !symbols.length) throw new Error('At least one supported symbol is required.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Pending decision limit must be between 1 and 100.');
    const connectorKey = Buffer.from(connectorId).toString('base64url');
    const rows = await Promise.all(symbols.map(symbol => this.listDecisions(String(symbol).toUpperCase(), 5000)));
    return rows.flat()
      .filter(item => {
        const plan = item?.tradePlan && typeof item.tradePlan === 'object' ? item.tradePlan : item;
        const validPlan = [plan?.entryPrice, plan?.stopLoss, plan?.takeProfit].every(value => Number.isFinite(Number(value)) && Number(value) > 0);
        return item?.status === 'CANDIDATE' && item.active === true &&
          ['BUY', 'SELL'].includes(item.direction) && validPlan &&
          !['RECEIVED', 'REJECTED'].includes(item.deliveryAcks?.[connectorKey]?.status);
      })
      .sort((a, b) => String(a.createdAt || a.recordedAt || '').localeCompare(String(b.createdAt || b.recordedAt || '')))
      .slice(0, limit);
  },

  /** Records an idempotent connector receipt acknowledgement. */
  async acknowledgeDecision({ symbol, decisionId, connectorId, status = 'RECEIVED' } = {}) {
    const normalizedSymbol = String(symbol || '').toUpperCase();
    if (!normalizedSymbol || !decisionId || typeof connectorId !== 'string' || !connectorId.trim()) throw new Error('symbol, decisionId and connectorId are required.');
    if (!['RECEIVED', 'REJECTED'].includes(status)) throw new Error('Acknowledgement status must be RECEIVED or REJECTED.');
    const connectorKey = Buffer.from(connectorId).toString('base64url');
    const path = paths.decision(normalizedSymbol, decisionId);
    const result = await databaseService.transaction(path, current => {
      if (!current || current.status !== 'CANDIDATE' || current.active !== true) return current;
      const acks = current.deliveryAcks && typeof current.deliveryAcks === 'object' ? current.deliveryAcks : {};
      const previous = acks[connectorKey];
      if (previous?.status === 'RECEIVED') return current;
      return {
        ...current,
        deliveryAcks: {
          ...acks,
          [connectorKey]: {
            connectorId,
            status,
            acknowledgedAt: new Date().toISOString()
          }
        }
      };
    });
    const updated = result.value;
    if (!updated || updated.decisionId !== decisionId) return { acknowledged: false, reason: 'DECISION_NOT_FOUND_OR_INACTIVE' };
    return { acknowledged: updated.deliveryAcks?.[connectorKey]?.status === status || updated.deliveryAcks?.[connectorKey]?.status === 'RECEIVED', decisionId, symbol: normalizedSymbol, status: updated.deliveryAcks?.[connectorKey]?.status || status };
  },

  /**
   * Converts a rejected candidate into an auditable NO_CANDIDATE record
   * and releases the per-symbol active-candidate slot atomically.
   */
  async rejectCandidate({ symbol, decisionId, reasons = [] } = {}) {
    const normalizedSymbol = String(symbol || '').toUpperCase();
    if (!normalizedSymbol || !decisionId) throw new Error('symbol and decisionId are required.');
    const symbolPath = paths.decisions(normalizedSymbol);
    const result = await databaseService.transaction(symbolPath, current => {
      if (!current || !current[decisionId]) return current;
      const existing = current[decisionId];
      if (existing.status !== 'CANDIDATE') return current;
      return {
        ...current,
        [decisionId]: {
          ...existing,
          status: 'NO_CANDIDATE',
          outcome: 'NO_CANDIDATE',
          active: false,
          rejectionReasons: [...new Set([...(existing.rejectionReasons || []), ...reasons.map(String)])],
          rejectedAt: new Date().toISOString()
        }
      };
    });
    const updated = result.value?.[decisionId];
    return updated || null;
  },

  /**
   * Releases a candidate without deleting its audit record.
   */
  async releaseActiveCandidate(symbol, decisionId) {
    const symbolPath = paths.decisions(symbol);

    const result = await databaseService.transaction(
      symbolPath,
      current => {
        if (!current || !current[decisionId]) {
          return current;
        }

        const existing = current[decisionId];

        if (
          existing.status !== 'CANDIDATE' ||
          existing.active !== true
        ) {
          return current;
        }

        return {
          ...current,
          [decisionId]: {
            ...existing,
            active: false,
            releasedAt: new Date().toISOString()
          }
        };
      }
    );

    if (!result.committed) {
      return false;
    }

    const updated = result.value?.[decisionId];

    return Boolean(
      updated &&
      updated.active === false
    );
  }

});

export default decisionsRepository;
