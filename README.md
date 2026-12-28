
# TRADING_BRAIN

**PAPER-only market analysis and virtual trading simulation backend.**

TRADING_BRAIN is the backend service for the MT5 market-data connector and the separate web dashboard.

It runs on Node.js and Express, is deployed on Railway, and uses Firebase Realtime Database through Firebase Admin.

---

## 1. Operating boundaries

The backend is restricted to PAPER mode.

- Supported instruments: EURUSD, GBPUSD and XAUUSD.
- Required timeframes: M5 and M15.
- M5 and M15 conclusions must agree before a candidate is confirmed.
- Only completed candles are analysed.
- Maximum one active candidate per instrument.
- Virtual balances and positions remain separate from real broker accounts.
- The MT5 connector transports market data and status; it does not execute broker orders.

The backend must reject unsupported operating modes.

## 2. Technology

- Node.js 22
- Express
- Firebase Admin SDK
- Firebase Realtime Database
- Railway
- Node.js built-in test runner

## 3. Installation

Clone or download the backend repository.

Install dependencies:

```bash
npm install
```

Run the backend locally:

```bash
npm start
```

Run the tests:

```bash
npm test
```

Check the server syntax:

```bash
npm run check
```

## 4. Environment configuration

Create your private `.env` file using the environment variable names in `.env.example`.

Production requires:

- APP_NAME
- NODE_ENV
- PORT
- FIREBASE_PROJECT_ID
- FIREBASE_DATABASE_URL
- FIREBASE_CLIENT_EMAIL
- FIREBASE_PRIVATE_KEY
- CONNECTOR_API_SECRET
- DASHBOARD_USERNAME
- DASHBOARD_PASSWORD_HASH
- ALLOWED_ORIGINS

Other supported settings include:

- DEFAULT_MODE
- DEFAULT_TIMEFRAMES
- LOG_LEVEL

The production environment must use:

```env
NODE_ENV=production
DEFAULT_MODE=PAPER
DEFAULT_TIMEFRAMES=M5,M15
```

Never commit `.env` or expose Firebase private keys, connector secrets or dashboard credentials.

## 5. Starting the backend

The application starts through:

```bash
npm start
```

Railway uses:

```bash
npm run start:production
```

Startup performs the following operations:

1. Validates the environment.
2. Rejects unsupported operating modes.
3. Initializes Firebase Admin.
4. Verifies Realtime Database connectivity.
5. Records the backend startup status.
6. Creates the Express application.
7. Starts listening on the configured Railway port.
8. Displays the successful startup message.

The backend must not announce successful startup before the HTTP server is listening.

## 6. Health endpoints

Public service health:

```text
GET /health
```

API health:

```text
GET /api/v1/health
```

The Railway health-check endpoint is:

```text
/health
```

## 7. API route groups

All API routes use the `/api/v1` prefix.

| Route | Responsibility |
|---|---|
| `/health` | Backend health |
| `/connector` | Connector registration and heartbeat |
| `/market` | Market candle data |
| `/analysis` | Analysis information |
| `/decisions` | Decision records |
| `/trades` | Simulated trade records |
| `/account` | Virtual account |
| `/analytics` | Simulation analytics |
| `/dashboard` | Dashboard overview |
| `/settings` | Backend settings |

Authentication and validation requirements apply to the relevant endpoints.

## 8. Database

Firebase Realtime Database is accessed through Firebase Admin on the backend only.

The documented database structure includes:

```text
system/
  status/

settings/
  brain/

connector/
  {connectorId}/

market_data/
  {symbol}/
    {timeframe}/

analysis/
  {symbol}/
    {timeframe}/

decisions/
  {symbol}/
    {decisionId}/

commands/
  {connectorId}/

account/
  virtual/

positions/
  virtual/

performance/
  summary/

controls/

analytics/
logs/
notifications/
```

Use the canonical database schema and repository modules when accessing these paths.

Do not introduce undocumented duplicate database paths.

## 9. Railway deployment

1. Push the backend repository to your Git provider.
2. Create a Railway project.
3. Connect the repository.
4. Add all required production environment variables.
5. Ensure the Node.js version is compatible with the package configuration.
6. Deploy the application.
7. Check the Railway deployment logs.

Railway uses:

```bash
npm ci
```

to install the locked dependency tree and:

```bash
npm run start:production
```

to start the backend.

The health-check path is `/health`.

After successful startup, Railway logs should display:

```text
BOT HAS SUCCESSFULLY STARTED
```

This confirms backend startup, not that the analysis engine is already processing market data.

## 10. Testing

Run:

```bash
npm test
```

The test groups cover:

- Brain orchestration and decisions.
- Completed-candle selection and timeframe agreement.
- Strategy validation and outputs.
- Risk gates.
- Virtual account balance and equity.
- Paper simulation and recovery.

Do not deploy while required tests are failing.

## 11. Operational safety

- Keep the backend in PAPER mode.
- Do not add live broker execution functions.
- Never expose private credentials in logs.
- Validate connector data before persistence.
- Preserve decision and simulation audit history.
- Keep Firebase Admin credentials exclusively on the backend.
- Use graceful shutdown when Railway stops or restarts the service.

---

**Project:** TRADING_BRAIN  
**Runtime:** Node.js 22  
**Hosting:** Railway  
**Database:** Firebase Realtime Database  
**Operating mode:** PAPER only
