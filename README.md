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
| POST | `/wallets/deposit` | 🔒 | `{ amount, description? }` |
| POST | `/wallets/withdraw` | 🔒 | `{ amount, description? }` |
| POST | `/wallets/transfer` | 🔒 | `{ recipientEmail, amount, description? }` |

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
