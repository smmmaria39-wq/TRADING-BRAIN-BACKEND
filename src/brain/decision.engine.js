// ===============================================
// File: src/brain/decision.engine.js
// Purpose: Converts validated features into candidate or no-candidate results
// ===============================================

import { randomUUID } from 'node:crypto';

export class DecisionEngine {
    constructor({
        confidenceEngine,
        decisionConfig = {}
    } = {}) {
        if (!confidenceEngine) {
            throw new Error('Confidence engine is required.');
        }

        this.confidenceEngine = confidenceEngine;
        this.decisionConfig = decisionConfig;
    }

    generate(input) {
        if (!input || typeof input !== 'object') {
            throw new Error('Decision input is required.');
        }

        const {
            symbol,
            timeframe,
            candleId,
            strategyResults
        } = input;

        if (!symbol || !timeframe || !candleId) {
            throw new Error(
                'Decision requires symbol, timeframe and candle ID.'
            );
        }

        if (!Array.isArray(strategyResults)) {
            throw new Error('Strategy results must be an array.');
        }

        const validResults = strategyResults.filter(result =>
            result && ['VALID', 'SIGNAL'].includes(result.status) &&
            ['BUY', 'SELL', 'NEUTRAL', 'BULLISH', 'BEARISH'].includes(result.direction)
        ).map(result => ({
            ...result,
            direction: result.direction === 'BULLISH' ? 'BUY' : result.direction === 'BEARISH' ? 'SELL' : result.direction,
            evidence: (result.evidence || []).map(item => ({
                ...item, name: item.name || item.type, score: item.score
            }))
        }));

        const directionalResults = validResults.filter(
            result => result.direction !== 'NEUTRAL'
        );

        const directions = [
            ...new Set(
                directionalResults.map(result => result.direction)
            )
        ];

        const createdAt = new Date().toISOString();

        if (
            directionalResults.length === 0 ||
            directions.length !== 1
        ) {
            return this.noCandidate({
                symbol,
                timeframe,
                candleId,
                createdAt,
                reason: directionalResults.length === 0
                    ? 'NO_VALID_DIRECTIONAL_EVIDENCE'
                    : 'STRATEGY_DIRECTION_CONFLICT',
                strategyResults
            });
        }

        const direction = directions[0];

        const selectedResults = directionalResults.filter(
            result => result.direction === direction
        );

        const evidence = selectedResults.flatMap(
            result => Array.isArray(result.evidence)
                ? result.evidence
                : []
        );

        if (evidence.length === 0) {
            return this.noCandidate({
                symbol,
                timeframe,
                candleId,
                createdAt,
                reason: 'INSUFFICIENT_EVIDENCE',
                strategyResults
            });
        }

        // Strategy evidence without configured numeric scores is descriptive only.
        // Never manufacture scores from labels or market direction.
        if (evidence.some(item => typeof item?.score !== 'number')) {
            return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: 'EVIDENCE_SCORE_NOT_CONFIGURED', strategyResults });
        }

        let confidence;
        try { confidence = this.confidenceEngine.calculate(evidence); }
        catch (error) {
            return this.noCandidate({ symbol, timeframe, candleId, createdAt, reason: `CONFIDENCE_VALIDATION_FAILED:${error.message}`, strategyResults });
        }

        return {
            decisionId: randomUUID(),
            symbol,
            timeframe,
            candleId,
            direction,
            status: 'PENDING_CONFIRMATION',
            outcome: 'CANDIDATE_PROPOSAL',
            confidence,
            strategyEvidence: selectedResults,
            rejectionReasons: [],
            createdAt,
            calculationVersion: confidence.calculationVersion
        };
    }

    noCandidate({
        symbol,
        timeframe,
        candleId,
        createdAt,
        reason,
        strategyResults = []
    }) {
        return {
            decisionId: randomUUID(),
            symbol,
            timeframe,
            candleId,
            direction: 'NONE',
            status: 'NO_CANDIDATE',
            outcome: 'NO_CANDIDATE',
            confidence: null,
            strategyEvidence: strategyResults,
            rejectionReasons: [reason],
            createdAt
        };
    }
}

export default DecisionEngine;