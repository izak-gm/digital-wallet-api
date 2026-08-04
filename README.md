# Digital Wallet API

A production-oriented Digital Wallet backend built with **NestJS + TypeScript + Prisma + PostgreSQL**.

## Features

- Register / Login (JWT access + refresh tokens, rotated on each refresh)
- Wallet auto-created for every new user
- Role-based access control (USER / ADMIN)
- Deposit money
- Withdraw money (with balance checks)
- Transfer money between users (atomic, double-entry ledger)
- Transaction history (paginated + filterable)
- Security: Helmet, CORS, bcrypt password hashing, rate limiting (Throttler)

## Tech Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js |
| Framework | NestJS |
| Language | TypeScript |
| ORM | Prisma |
| Database | PostgreSQL |
| Auth | JWT (access + refresh), bcrypt |
| Security | Helmet, CORS, class-validator, Throttler |

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start Postgres (or point DATABASE_URL at your own instance)
docker run --name wallet-db -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=digital_wallet -p 5432:5432 -d postgres:16

# 3. Configure environment
cp .env.example .env
# edit .env: set real JWT_ACCESS_SECRET / JWT_REFRESH_SECRET

# 4. Run migrations (creates tables)
npx prisma migrate dev --name init

# 5. (optional) seed an admin user -> admin@wallet.com / Admin@12345
npm run prisma:seed

# 6. Start the API
npm run start:dev
```

API will be live at `http://localhost:3000/api/v1`.
Interactive Swagger docs: `http://localhost:3000/api/docs` (use "Authorize" with an access token to test protected routes).

## Frontend

The frontend (React + TypeScript + MUI) is a **separate, independently deployable project** — it only talks to this API over HTTP via `VITE_API_BASE_URL`. It is not bundled in this repo.

Set `CORS_ORIGIN` in `.env` to the frontend's origin (e.g. `http://localhost:5173` for local dev) so browser requests from it are allowed.

## Project Structure

```
src/
├── auth/           # register, login, refresh, logout, JWT strategy/guard
├── users/          # profile + admin user management
├── wallets/        # deposit, withdraw, transfer
├── transactions/   # transaction history
├── prisma/         # PrismaService (global module)
├── common/         # decorators, guards, filters, enums shared across modules
├── app.module.ts
└── main.ts
prisma/
├── schema.prisma
└── seed.ts
```

## Authentication Flow

1. `POST /api/v1/auth/register` → creates user + wallet, returns `accessToken` + `refreshToken`
2. `POST /api/v1/auth/login` → returns tokens
3. Send `Authorization: Bearer <accessToken>` on all protected routes
4. When access token expires (15 min default), `POST /api/v1/auth/refresh` with the refresh token to get a new pair (old refresh token is revoked — rotation prevents replay)
5. `POST /api/v1/auth/logout` revokes all active refresh tokens for the user

## API Reference

All routes are prefixed `/api/v1`. 🔓 = public, 🔒 = requires `Authorization: Bearer <token>`, 👑 = ADMIN only.

### Auth
| Method | Path | Access | Body |
|---|---|---|---|
| POST | `/auth/register` | 🔓 | `{ email, password, firstName, lastName }` |
| POST | `/auth/login` | 🔓 | `{ email, password }` |
| POST | `/auth/refresh` | 🔓 | `{ refreshToken }` |
| POST | `/auth/logout` | 🔒 | — |

### Users
| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/users/me` | 🔒 | own profile + wallet |
| GET | `/users` | 👑 | list all users |
| GET | `/users/:id` | 👑 | view a user |
| PATCH | `/users/:id/role` | 👑 | `{ role: "ADMIN" \| "USER" }` |
| PATCH | `/users/:id/deactivate` | 👑 | disable a user |

### Wallets
| Method | Path | Access | Body |
|---|---|---|---|
| GET | `/wallets/me` | 🔒 | — |
| POST | `/wallets/deposit` | 🔒 | `{ amount, description? }` — internal, immediate |
| POST | `/wallets/withdraw` | 🔒 | `{ amount, description? }` — internal, immediate |
| POST | `/wallets/transfer` | 🔒 | `{ recipientEmail, amount, description? }` |
| POST | `/wallets/deposit/mpesa` | 🔒 | `{ phoneNumber, amount, description? }` — STK push, async |
| POST | `/wallets/withdraw/mpesa` | 🔒 | `{ phoneNumber, amount, description? }` — B2C payout, async |

### M-Pesa (Daraja) — internal webhooks
| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/mpesa/stk-callback` | 🔓 | Safaricom calls this to confirm a deposit |
| POST | `/mpesa/b2c-result` | 🔓 | Safaricom calls this to confirm a withdrawal payout |
| POST | `/mpesa/b2c-timeout` | 🔓 | Safaricom calls this if `b2c-result` wasn't reachable in time |

These three are hidden from Swagger (`@ApiExcludeController`) since they're not part of the public API surface — Safaricom calls them directly, never your frontend.

### Transactions
| Method | Path | Access | Query |
|---|---|---|---|
| GET | `/transactions` | 🔒 | `?type=DEPOSIT\|WITHDRAWAL\|TRANSFER_IN\|TRANSFER_OUT&page=1&limit=20` |
| GET | `/transactions/:id` | 🔒 | — |

### Misc
| Method | Path | Access |
|---|---|---|
| GET | `/health` | 🔓 |

## Example curl walkthrough

```bash
BASE=http://localhost:3000/api/v1

# Register
curl -s -X POST $BASE/auth/register -H "Content-Type: application/json" -d '{
  "email":"alice@example.com","password":"Passw0rd!","firstName":"Alice","lastName":"W"
}' | tee alice.json

ACCESS=$(jq -r .accessToken alice.json)

# Deposit
curl -s -X POST $BASE/wallets/deposit -H "Authorization: Bearer $ACCESS" \
  -H "Content-Type: application/json" -d '{"amount":1000}'

# Check wallet
curl -s $BASE/wallets/me -H "Authorization: Bearer $ACCESS"

# Register a second user, then transfer
curl -s -X POST $BASE/auth/register -H "Content-Type: application/json" -d '{
  "email":"bob@example.com","password":"Passw0rd!","firstName":"Bob","lastName":"K"
}' > bob.json

curl -s -X POST $BASE/wallets/transfer -H "Authorization: Bearer $ACCESS" \
  -H "Content-Type: application/json" \
  -d '{"recipientEmail":"bob@example.com","amount":250,"description":"lunch"}'

# Transaction history
curl -s $BASE/transactions -H "Authorization: Bearer $ACCESS"
```

## M-Pesa (Daraja) setup

### 1. Get sandbox credentials
Register at [Safaricom's Daraja portal](https://developer.safaricom.co.ke), create an app, and grab:
- Consumer Key / Secret
- The sandbox test shortcode (`174379`) and Lipa Na M-Pesa passkey (published on the Daraja docs)
- For B2C: initiator name, initiator password → used to generate `MPESA_SECURITY_CREDENTIAL` (encrypted with Safaricom's public cert — see their B2C docs for the exact OpenSSL command)

### 2. Expose your local server to the internet
Safaricom's servers must be able to reach your callback URLs — `localhost` won't work. Use a tunnel in local dev:

```bash
ngrok http 3000
# then set MPESA_CALLBACK_BASE_URL=https://<your-ngrok-id>.ngrok-free.app/api/v1/mpesa
```

### 3. Fill in `.env`
All the `MPESA_*` variables in `.env.example` — see that file for the full list.

### 4. Test with sandbox test numbers
Safaricom's sandbox accepts specific test MSISDNs for STK Push (documented on the Daraja portal) — real phone numbers won't receive a prompt in sandbox mode.

### How the async flow actually works

Deposits and withdrawals via M-Pesa are **not immediate** — STK Push and B2C are asynchronous APIs:

1. `POST /wallets/deposit/mpesa` → prompts the customer's phone, creates a `PENDING` transaction, returns immediately. **The wallet balance has not changed yet.**
2. Customer enters their M-Pesa PIN → Safaricom calls `POST /mpesa/stk-callback` on your server, seconds later
3. Only then does the wallet actually get credited (`WalletsService.confirmMpesaDeposit`)
4. Your frontend should poll `GET /transactions/:id` (or add a websocket push) until `status` moves from `PENDING` to `SUCCESS`/`FAILED`

Withdrawals work in reverse — funds are **reserved (debited) immediately** at initiation so the same balance can't be withdrawn twice while the B2C payout is in flight, then automatically refunded if `POST /mpesa/b2c-result` (or the `b2c-timeout` fallback) reports failure.

### Production security note

`/mpesa/*` endpoints are `@Public()` because Safaricom can't send your app's JWT — but `@Public()` only removes the auth requirement, it is **not** a security boundary on its own. In production, restrict these routes at your reverse proxy/firewall to Safaricom's published IP ranges (see the Daraja docs), and treat any callback payload as untrusted input until you've cross-checked it — the `metadata` JSON field on `Transaction` stores the raw callback for exactly this kind of audit/dispute resolution.

## Design notes / why things are built this way

- **Money as `Decimal`**: Prisma's `Decimal(18,2)` + `Prisma.Decimal` arithmetic is used everywhere instead of JS `number`, avoiding floating-point rounding errors on financial amounts.
- **Atomicity**: deposit/withdraw/transfer each run inside a single `prisma.$transaction`, so a crash mid-operation can't leave a wallet debited without a matching ledger entry (or vice versa).
- **Double-entry-ish ledger**: a transfer writes both a `TRANSFER_OUT` row (sender) and a `TRANSFER_IN` row (recipient), so each user's history reads naturally from their own side.
- **Refresh token rotation**: refresh tokens are hashed with bcrypt before storage (never stored raw) and revoked on use, so a leaked old token can't be replayed.
- **Global guards**: `JwtAuthGuard` runs on every route by default; use `@Public()` to opt out (register/login/refresh/health). `RolesGuard` only restricts routes that declare `@Roles(...)`.

## What's intentionally out of scope (given the 24h window)

These are natural next steps once the core is delivered:
- Email verification / password reset flow
- Idempotency keys on deposit/withdraw/transfer (to safely retry on network failure)
- Webhooks for external payment gateway integration
- Swagger/OpenAPI docs (`@nestjs/swagger` — quick to bolt on if you want it)
- Dockerfile + docker-compose for one-command spin-up
- Unit/e2e test suite (structure is in place, empty `test/` folder created)

Say the word and I'll add any of these next — Swagger and docker-compose are the fastest wins if you want a demo-ready package.
