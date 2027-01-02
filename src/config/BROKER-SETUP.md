# Broker execution (DEMO / LIVE)

This replaces the README statements that broker execution is disabled.

## Flow
MT5 candles -> rule (rules.js) -> risk (risk.js) -> command -> EA claims it -> OrderSend -> result -> reconciliation.

BUY: on M5 and M15, EMA20 > EMA50, close > EMA20, MACD histogram > 0, RSI > 50, ADX >= 20.
SELL: the mirror image (same ADX). Otherwise no trade.
Stop = 1.5 x M5 ATR. Take profit = 2 x stop.

## First DEMO run
1. Deploy the backend with DEFAULT_MODE=DEMO, DEMO_EXECUTION_ENABLED=true and your Firebase, secret and dashboard values filled in.
2. In Firebase Realtime Database set `controls/emergencyStop` to `false` (needed for pause/resume).
3. Copy `Experts/TradingBrainConnector.mq5` to `MQL5/Experts/`, and the `TradingBrainConnector` folder to `MQL5/Include/`. Compile in MetaEditor (F7).
4. MT5: Tools > Options > Expert Advisors: allow algorithmic trading and add the backend URL to WebRequest.
5. Attach the EA to one chart. Set InpConnectorSecret = CONNECTOR_API_SECRET, InpAllowDemoTrading = true.
6. Arm the bot:

       curl -c jar -H "Content-Type: application/json" -d '{"username":"admin","password":"YOUR_PASSWORD"}' $URL/api/v1/auth/login
       curl -b jar -X PATCH -H "Content-Type: application/json" -d '{"enabled":true}' $URL/api/v1/settings

## Check these
- `decisions/{symbol}`: every candle's BUY, SELL or no trade, with the reason.
- `broker_commands/{connectorId}`: order status and the broker's reply.

## Stop
`POST /api/v1/controls/stop` with `{"reason":"..."}` blocks NEW orders. It does not close open positions.
To restart, set `controls/emergencyStop=false`, `controls/enabled=true`, `controls/paused=false` in Firebase.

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
