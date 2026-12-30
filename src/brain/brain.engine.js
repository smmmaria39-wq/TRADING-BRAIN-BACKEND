// ===============================================
// File: src/brain/brain.engine.js
// Purpose: Orchestrates the complete analysis cycle
//          from data readiness to decision and persistence
// ===============================================

export class BrainEngine {
    constructor({
        state,
        timeframeManager,
        m5Engine,
        m15Engine,
        strategyManager,
        decisionEngine,
        decisionCoordinator,
        riskEngine,
        paperTradingEngine,
        settingsProvider,
        healthMonitor
    }) {
        const dependencies = {
            state,
            timeframeManager,
            m5Engine,
            m15Engine,
            strategyManager,
            decisionEngine,
            decisionCoordinator,
            riskEngine,
            paperTradingEngine,
            settingsProvider,
            healthMonitor
        };

        for (const [name, dependency] of Object.entries(dependencies)) {
            if (!dependency) {
                throw new Error(
                    `BrainEngine requires dependency: ${name}`
                );
            }
        }

        this.state = state;
        this.timeframeManager = timeframeManager;
        this.m5Engine = m5Engine;
        this.m15Engine = m15Engine;
        this.strategyManager = strategyManager;
        this.decisionEngine = decisionEngine;
        this.decisionCoordinator = decisionCoordinator;
        this.riskEngine = riskEngine;
        this.paperTradingEngine = paperTradingEngine;
        this.settingsProvider = settingsProvider;
        this.healthMonitor = healthMonitor;

        this.cycleLocks = new Map();
    }

    async start() {
        const settings = await this.settingsProvider.getSettings();

        this.assertPaperMode(settings);

        if (settings.enabled === false) {
            throw new Error('Brain is disabled in system settings.');
        }

        this.state.start();

        return this.state.getSnapshot();
    }

    async stop(reason = 'Manual stop') {
        this.state.stop(reason);

        return this.state.getSnapshot();
    }

    async pause(reason = 'Manual pause') {
        this.state.pause(reason);

        return this.state.getSnapshot();
    }

    async resume() {
        const readiness = await this.healthMonitor.checkReadiness();

        if (!readiness.ready) {
            throw new Error(
                `Brain cannot resume: ${readiness.reason ?? 'System not ready.'}`
            );
        }

        const settings = await this.settingsProvider.getSettings();

        this.assertPaperMode(settings);

        this.state.resume();

        return this.state.getSnapshot();
    }

    assertPaperMode(settings) {
        if (!settings || settings.mode !== 'PAPER') {
            const error = new Error(
                'TRADING-BRAIN supports PAPER mode only.'
            );

            error.code = 'UNSUPPORTED_MODE';

            throw error;
        }
    }

    async processClosedM5Candle({
        symbol,
        candleId
    }) {
        if (!symbol || !candleId) {
            throw new Error('Symbol and completed M5 candle ID are required.');
        }

        if (
            this.state.status !== 'RUNNING' ||
            !this.state.enabled ||
            this.state.paused
        ) {
            return {
                status: 'SKIPPED',
                reason: 'BRAIN_NOT_RUNNING'
            };
        }

        if (this.cycleLocks.has(symbol)) {
            return {
                status: 'SKIPPED',
                reason: 'ANALYSIS_ALREADY_RUNNING'
            };
        }

        const operation = this.runAnalysisCycle({
            symbol,
            candleId
        });

        this.cycleLocks.set(symbol, operation);

        try {
            return await operation;
        } catch (error) {
            this.state.recordError(error);
            throw error;
        } finally {
            this.cycleLocks.delete(symbol);
        }
    }

    async runAnalysisCycle({ symbol, candleId }) {
        const settings = await this.settingsProvider.getSettings();

        this.assertPaperMode(settings);

        if (settings.enabled === false) {
            return {
                status: 'SKIPPED',
                reason: 'BRAIN_DISABLED_IN_SETTINGS'
            };
        }

        if (settings.paused === true || settings.emergencyStop === true) {
            return {
                status: 'SKIPPED',
                reason: 'SYSTEM_SAFETY_CONTROL_ACTIVE'
            };
        }

        const readiness = await this.healthMonitor.checkReadiness();

        if (!readiness.ready) {
            this.state.setStatus('DEGRADED');

            return {
                status: 'NO_CANDIDATE',
                reason: 'SYSTEM_NOT_READY',
                details: readiness.reason ?? null
            };
        }

        if (
            this.state.hasProcessedCandle(symbol, 'M5', candleId)
        ) {
            return {
                status: 'SKIPPED',
                reason: 'M5_CANDLE_ALREADY_PROCESSED'
            };
        }

        // 1. Load correctly ordered completed candle history.
        const history = await this.timeframeManager.loadAnalysisHistory({
            symbol,
            requiredTimeframes: ['M5', 'M15']
        });

        if (
            !history ||
            !Array.isArray(history.M5) ||
            !Array.isArray(history.M15)
        ) {
            return {
                status: 'NO_CANDIDATE',
                reason: 'INSUFFICIENT_TIMEFRAME_HISTORY'
            };
        }

        // 2. Validate market data and completed candle selection.
        const validated = await this.timeframeManager.validateHistory({
            symbol,
            history,
            requireCompletedCandles: true
        });

        if (!validated.valid) {
            return {
                status: 'NO_CANDIDATE',
                reason: 'INVALID_MARKET_DATA',
                details: validated.errors ?? []
            };
        }

        const latestM5 = validated.history.M5.at(-1);
        const latestM15 = validated.history.M15.at(-1);

        if (this.state.hasProcessedPair?.(symbol, latestM5.candleId, latestM15.candleId)) {
            return { status: 'SKIPPED', reason: 'CANDLE_PAIR_ALREADY_PROCESSED' };
        }

        if (latestM5.candleId !== candleId) {
            return {
                status: 'NO_CANDIDATE',
                reason: 'M5_TRIGGER_CANDLE_MISMATCH'
            };
        }

        // 3. Calculate M5 and M15 analysis independently.
        const [m5Features, m15Features] = await Promise.all([
            this.m5Engine.analyze(validated.history.M5),
            this.m15Engine.analyze(validated.history.M15)
        ]);

        // 4. Run registered strategies independently per timeframe.
        const [m5Strategies, m15Strategies] = await Promise.all([
            this.strategyManager.evaluate({
                symbol,
                timeframe: 'M5',
                candle: latestM5,
                features: m5Features
            }),

            this.strategyManager.evaluate({
                symbol,
                timeframe: 'M15',
                candle: latestM15,
                features: m15Features
            })
        ]);

        // 5. Convert strategy results into timeframe decisions.
        const m5Decision = this.decisionEngine.generate({
            symbol,
            timeframe: 'M5',
            candleId: latestM5.candleId,
            strategyResults: m5Strategies.results
        });

        const m15Decision = this.decisionEngine.generate({
            symbol,
            timeframe: 'M15',
            candleId: latestM15.candleId,
            strategyResults: m15Strategies.results
        });

        // 6. Require strict M5/M15 agreement.
        const decision = await this.decisionCoordinator.coordinate({
            symbol,
            m5Decision: {
                ...m5Decision,
                status: m5Decision.outcome === 'CANDIDATE_PROPOSAL'
                    ? 'CANDIDATE'
                    : 'NO_CANDIDATE'
            },
            m15Decision: {
                ...m15Decision,
                status: m15Decision.outcome === 'CANDIDATE_PROPOSAL'
                    ? 'CANDIDATE'
                    : 'NO_CANDIDATE'
            }
        });

        // 7. Run the simulation-only risk gate.
        const riskResult = await this.riskEngine.evaluate({
            mode: 'PAPER',
            symbol,
            decision,
            marketData: validated.history,
            features: {
                M5: m5Features,
                M15: m15Features
            }
        });

        if (!riskResult.allowed) {
            return {
                ...decision,
                status: 'NO_CANDIDATE',
                outcome: 'NO_CANDIDATE',
                rejectionReasons: [
                    ...(decision.rejectionReasons ?? []),
                    ...(riskResult.reasons ?? ['RISK_GATE_REJECTED'])
                ]
            };
        }

        // 8. Update only the virtual simulation ledger.
        if (decision.outcome === 'CANDIDATE') {
            if (settings.paused !== true) {
                await this.paperTradingEngine.processCandidate({
                    decision,
                    marketData: validated.history,
                    riskResult
                });
            }
        }

        // 9. Record the processed candle after successful processing.
        this.state.markCandleProcessed(symbol, 'M5', candleId);
        this.state.markCandleProcessed(symbol, 'M15', latestM15.candleId);
        this.state.markPairProcessed?.(symbol, latestM5.candleId, latestM15.candleId);

        this.state.recordAnalysis();

        return {
            status: 'COMPLETED',
            decision,
            riskResult,
            processedAt: new Date().toISOString()
        };
    }

    getStatus() {
        return this.state.getSnapshot();
    }
}

export default BrainEngine;