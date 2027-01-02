# Broker execution (DEMO / LIVE)

This describes the broker execution workflow present in the current source. A successful backend start or passing unit tests do not prove that MT5 has submitted or filled an order.

## Flow
MT5 candles -> rule (rules.js) -> risk (risk.js) -> command -> EA claims it -> OrderSend -> result -> reconciliation.

BUY: on M5 and M15, EMA20 > EMA50, close > EMA20, MACD histogram > 0, RSI > 50, ADX >= 20.
SELL: the mirror image (same ADX). Otherwise no trade.
Stop = 1.5 x M5 ATR. Take profit = 2 x stop.

## First DEMO run
1. Deploy the backend with DEFAULT_MODE=DEMO, DEMO_EXECUTION_ENABLED=true and your Firebase, secret and dashboard values filled in.
2. In Firebase Realtime Database explicitly set `controls/emergencyStop` to `false`, `controls/paused` to `false`, and `controls/enabled` to `true`. Missing emergency-stop state is fail-closed and treated as active.
3. Copy `Experts/TradingBrainConnector.mq5` to `MQL5/Experts/`, and the `TradingBrainConnector` folder to `MQL5/Include/`. Compile in MetaEditor (F7).
4. MT5: Tools > Options > Expert Advisors: allow algorithmic trading and add the backend URL to WebRequest.
5. Attach the EA to one chart. Set InpConnectorSecret = CONNECTOR_API_SECRET, InpAllowDemoTrading = true.
6. Arm the bot:

       curl -c jar -H "Content-Type: application/json" -d '{"username":"admin","password":"YOUR_PASSWORD"}' $URL/api/v1/auth/login
       curl -b jar -X PATCH -H "Content-Type: application/json" -d '{"enabled":true}' $URL/api/v1/settings

## Check these
- `decisions/{symbol}`: every candle's BUY, SELL or no trade, with the reason.
- `commands/{connectorId}`: canonical PAPER and broker command lifecycle. Broker commands are mode-scoped and have `simulationOnly: false`; older `broker_commands/{connectorId}` records are retained and bridged non-destructively.
- `account/broker/{mode}/{accountId}`: canonical account snapshot. `broker_accounts/{connectorId}` is kept as a compatibility mirror.
- `positions/broker/{mode}/{accountId}`, `orders/broker/{mode}/{accountId}`, `deals/broker/{mode}/{accountId}`: broker-reported lifecycle state.
- `reconciliation/{mode}/{accountId}`: last API reconciliation summary.

## Stop
`POST /api/v1/controls/stop` with `{"reason":"..."}` blocks NEW orders. It does not close open positions.
To restart, use the authenticated controls/settings APIs where possible. If an operator changes RTDB manually, explicitly set `controls/emergencyStop=false`, `controls/enabled=true`, `controls/paused=false`, and ensure `settings/brain/enabled=true`; never clear the stop until readiness checks pass.

## LIVE
Only after DEMO has behaved. Set DEFAULT_MODE=LIVE, LIVE_EXECUTION_ENABLED=true and ALL of:

    LIVE_RISK_PER_TRADE=          LIVE_MAX_DAILY_LOSS=
    LIVE_MAX_TOTAL_RISK=          LIVE_MAX_OPEN_POSITIONS=
    LIVE_MAX_TOTAL_MARGIN=        LIVE_MAX_SYMBOL_MARGIN=
    LIVE_MAX_STOP_DISTANCE_EURUSD=
    LIVE_MAX_STOP_DISTANCE_GBPUSD=
    LIVE_MAX_STOP_DISTANCE_XAUUSD=

Fractions are decimals (0.005 = 0.5%). In the EA use a NEW InpConnectorID (a connector stays bound to one account) and set InpAllowLiveTrading = true.
One backend runs one mode. Use a separate Firebase database for LIVE.

## Limits to know
- Use a dedicated account: a pending order, or a position without a stop loss or on another symbol, blocks new trades.
- Symbols must contain EURUSD, GBPUSD or XAUUSD (a broker's "GOLD" is not recognised).
- An UNKNOWN command blocks its symbol until broker evidence resolves it. Check it in MT5.
- Daily loss is measured from the first equity snapshot of each UTC day.
- The strategy is untested for profitability.

## Automatic limits by account size
Set `LIVE_RISK_PROFILE=TIERED` (or `DEMO_RISK_PROFILE=TIERED` to test). The other limit variables are then ignored.

| Equity | Tier | Positions | Total open risk | Total margin |
|---|---|---|---|---|
| under $50 | MICRO | 1 | 0.5% | 10% |
| $50 to under $1000 | SMALL | 2 | 1% | 15% |
| $1000 and over | STANDARD | 3 | 1.5% | 20% |

All tiers: 0.5% risk per trade, 2% daily loss, 10% margin per symbol.
Accounts in USC or EUC are divided by 100 to find the tier.
