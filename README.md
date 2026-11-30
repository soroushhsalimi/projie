# SARA — سرا

**Self-Governed Dormitory Management System** — a Persian-first, RTL web platform for dormitories run by a community, cooperative, or private owner.

SARA replaces paper ledgers, handwritten requests, and phone-based approvals with a traceable digital workflow:

- **Residents (`user`)** browse active blocks and available rooms, save drafts or submit accommodation requests, respond to document-completion requests, withdraw pending applications, view active bed allocations, and receive in-app notifications.
- **Dormitory Managers (`manager`)** operate within their assigned blocks (`managed_block_ids`): review request queues, claim/approve/waitlist/reject requests, perform concurrency-safe bed allocations, execute check-in, atomic bed transfers, stay extensions, check-out, reservation SLA sweeps, and manage room/bed status.
- **System Administrators (`admin`)** manage dormitory blocks (create, edit rules, archive with active-bed protection), govern user accounts/roles/manager block scopes, review the append-only audit log, and inspect management reports & CSV exports.

> See [`Task-List.md`](Task-List.md) for the authoritative feature backlog and branch delivery log.

---

## Architecture & Stack

- **Backend API (`/server.ts`, `/src/server/`, `/src/db/`):** Node.js 22 + Express + TypeScript, Drizzle ORM + Cloud SQL PostgreSQL (`pg`), Firebase Admin SDK, RFC 9457 Problem Details error model.
- **Frontend SPA (`/apps/web`):** Vue 3 (`<script setup lang="ts">`), TypeScript strict, Vite, Pinia, Vue Router 4, `vue-i18n` (`fa-IR` RTL default + `en-US`), `date-fns-jalali` (Jalali calendar display, UTC storage), Tailwind CSS, Firebase Web Auth (Google Sign-In).
- **Database Schema (`/src/db/schema.ts`):** 11 tables (`users`, `refresh_tokens`, `password_reset_tokens`, `blocks`, `rooms`, `beds`, `requests`, `notifications`, `audit_logs`, `payments`, `maintenance_tickets`) with partial unique index `beds_active_request_uniq` guaranteeing zero double-booking.

---

## Quick Start

```bash
# Install dependencies
npm install

# Run development server (Express API + Vite middleware on port 3000)
npm run dev

# Build frontend production bundle + check TypeScript
npm run build
npm run lint

# Run Vitest unit tests
npm test
```

### Demo Accounts (Seeded via `/src/db/seed.ts`)

| Role | Email | Password | Scope |
|------|-------|----------|-------|
| Admin | `admin@sara.ir` | `Admin12345!` | System-wide + all blocks |
| Manager | `manager@sara.ir` | `Manager12345!` | Scoped to `block-bahar` & `block-niloofar` |
| Resident | `resident@sara.ir` | `Resident12345!` | Resident self-service portal |

---

## Key API Endpoints (`/api/v1`)

| Group | Endpoints | Notes |
|-------|-----------|-------|
| **Health** | `GET /health/live`, `GET /health/ready` | Liveness & PostgreSQL readiness probes |
| **Auth & Sessions** | `POST /auth/register`, `POST /auth/login`, `POST /auth/firebase`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `PATCH /auth/profile`, `POST /auth/change-password`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/sessions/revoke-others` | Rotating opaque refresh tokens, rate-limited public auth routes (`429`), Firebase Google Sign-In |
| **Notifications** | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` | User-scoped in-app inbox |
| **Resident Portal** | `GET /catalog/rooms`, `GET/POST /resident/requests`, `POST /resident/requests/:id/submit`, `POST /resident/requests/:id/resubmit`, `POST /resident/requests/:id/withdraw`, `GET /resident/payments`, `GET/POST /resident/maintenance` | Active non-archived blocks, draft/submit, duplicate active request guard, payment ledger & repair reporting |
| **Dormitory Operations** | `GET /admin/overview`, `GET/POST /admin/requests`, `POST /admin/requests/:id/transition`, `POST /admin/requests/:id/transfer`, `POST /admin/requests/:id/extend`, `POST /admin/requests/expire-stale`, `GET/POST/PATCH /admin/blocks`, `GET/POST/PATCH /admin/rooms`, `PATCH /admin/beds/:id`, `GET/POST/PATCH /admin/payments`, `GET/POST/PATCH /admin/maintenance` | Strict server-side `canAccessBlock` manager scoping, SLA alerts & background expiry, atomic conditional bed allocation |
| **Administration & Reports** | `GET /admin/users`, `PATCH /admin/users/:id`, `GET /admin/audit`, `GET /admin/reports`, `GET /admin/reports/export.csv` | Admin-only user/role/scope & paginated audit endpoints; UTF-8 BOM formula-safe CSV export & payment revenue totals |

---

## Security Safeguards

- Server-side RBAC (`requireStaff`, `requireAdmin`) and block scoping (`canAccessBlock`) enforced on every staff endpoint.
- Concurrency-safe conditional bed locking (`WHERE id = $1 AND status = 'available'`) backed by `beds_active_request_uniq`.
- Sliding-window rate limiting (`429` + `Retry-After`) on login, registration, and password reset endpoints.
- Formula-injection sanitization (`sanitizeCsvCell`) and UTF-8 BOM on CSV exports.
- Session rotation with reuse-family revocation, SHA-256 hashed reset/refresh tokens, and password-change session revocation.
