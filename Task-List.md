# Task-List.md — SARA Feature Backlog & Delivery Board

> **Project:** SARA (سرا) — Self-Governed Dormitory Management System
> **Document type:** Authoritative feature backlog and status board
> **Version:** 1.0.0 · **Last updated:** 2026-11-19
> **Owner:** Software Architect
> **Companion document:** [`AGENTS.md`](AGENTS.md) (rules, standards, gates)

---

## 1. Purpose and the Control Rule

This file is **the only authoritative status of features**. If a feature is not in this file, it does
not exist. If its status here disagrees with a slide, a chat message, or a commit message, this file
wins and the other source is corrected.

### The hard gate (enforced at review)

> **No implementation starts until the feature's row below has a filled `SPEC` and `PLAN` column,
> both files exist, and both are marked `Approved`.**

The sequence for every new feature is therefore always:

```
1. Add a row to §6 with ID, title, persona, priority, milestone, dependencies → Status: Backlog
2. Write docs/specs/SPEC-XXXX-<slug>.md          → review → Status: Specced   (SPEC Approved)
3. Write docs/plans/PLAN-XXXX-<slug>.md          → review → Status: Planned   (PLAN Approved)
4. Write/accept required ADRs if a decision emerges                        → Status: Ready
5. TDD implementation (Red → Green → Refactor)                              → Status: In Progress
6. PR + review (all CI gates green)                                        → Status: In Review
7. Merge, update this file with PR link, SPEC/PLAN → Implemented            → Status: Done
```

**A row may not skip columns.** A row with `Status: In Progress` and empty `SPEC`/`PLAN` is a process
violation and the PR is closed, not fixed in review.

---

## 2. Status Legend

| Status | Meaning | Who sets it |
|--------|---------|-------------|
| `Backlog` | Identified, not yet specified. Scope may still change. | Architect |
| `Specced` | `SPEC` written and **Approved**. Scope frozen. | Architect |
| `Planned` | `PLAN` written and **Approved**. Tasks, risks, and rollback defined. | Architect / implementer |
| `Ready` | Definition of Ready satisfied (AGENTS.md §15). May be picked up immediately. | Implementer |
| `In Progress` | Red test written; implementation underway. One feature per developer at a time. | Implementer |
| `In Review` | PR open, CI running/green, awaiting reviewer. | Implementer |
| `Blocked` | Cannot proceed; reason and blocker recorded in the Notes column and §8. | Anyone |
| `Done` | Merged to `main`; Definition of Done satisfied; PR link recorded. | Architect |
| `Deferred` | Consciously postponed beyond V1. Needs a new decision to revive. | Architect |
| `Superseded` | Replaced by another feature ID; link kept for history. | Architect |

**Priority (MoSCoW):** `M` = Must (V1 cannot ship), `S` = Should (V1 unless time forces out), `C` =
Could (nice to have), `W` = Won't (recorded to prevent re-litigation).

---

## 3. Milestones

| Milestone | Theme | Exit criteria |
|-----------|-------|---------------|
| **M0 — Foundation** | A running, tested, reproducible skeleton | `make bootstrap && make test` passes on a clean machine; CI green; empty app deployed locally. |
| **M1 — Identity & Access** | Accounts, sessions, roles, admin panel | A user can register, log in, and be assigned a role; every endpoint is permission-tested. |
| **M2 — Dormitory Catalog** | Dorms, buildings, rooms, beds, availability | A manager can model a dormitory; a user can browse it with live availability. |
| **M3 — Requests & Allocation** | The core business value | Resident applies → manager approves → bed allocated → check-in/out, with no double allocation possible. |
| **M4 — Operations & Insight** | Reporting, notifications, hardening, deployment | Manager sees occupancy reports; notifications work; security/a11y review passed; deployable. |

---

## 4. Current Focus

| Field | Value |
|-------|-------|
| **Active milestone** | M4+ — Operational Enhancements |
| **Engineering tasks (`T-01`..`T-14` + Dashboard Enhancements)** | Core tasks and 6 operational enhancements implemented across feature branches and merged into `main` |
| **Runtime stack** | Node.js 22 + Express (`/server.ts`), Drizzle ORM + Cloud SQL PostgreSQL (`/src/db/`), Firebase Auth, Vue 3 SPA (`/apps/web`) |
| **Decisions pending** | none |
| **Working agreements** | Branch-per-slice delivery (`feat/*`), server-side RBAC/block scoping, Jalali UI dates, deterministic Vitest suite |

> Update this block at the start of every working session. It must never be stale.

---

## 5. Dependency Graph

```mermaid
graph LR
  F0001[F-0001 Tooling] --> F0002[F-0002 API skeleton]
  F0001 --> F0003[F-0003 Web skeleton]
  F0001 --> F0004[F-0004 Dev env & seed]
  F0002 --> F0005[F-0005 DB conventions]
  F0002 --> F0101[F-0101 Registration]
  F0002 --> F0104[F-0104 RBAC core]
  F0101 --> F0102[F-0102 Login/session]
  F0102 --> F0103[F-0103 Password reset]
  F0102 --> F0105[F-0105 User administration]
  F0104 --> F0105
  F0102 --> F0106[F-0106 Profile & settings]
  F0005 --> F0107[F-0107 Audit log]
  F0005 --> F0201[F-0201 Dormitories]
  F0201 --> F0202[F-0202 Buildings & floors]
  F0202 --> F0203[F-0203 Rooms]
  F0203 --> F0204[F-0204 Beds]
  F0204 --> F0205[F-0205 Public catalog]
  F0205 --> F0301[F-0301 Request submission]
  F0104 --> F0302[F-0302 Review workflow]
  F0301 --> F0302
  F0302 --> F0303[F-0303 Bed allocation]
  F0204 --> F0303
  F0303 --> F0304[F-0304 Residency lifecycle]
  F0303 --> F0305[F-0305 Waitlist & cancellation]
  F0304 --> F0306[F-0306 Occupancy dashboard]
  F0306 --> F0401[F-0401 Reports & exports]
  F0302 --> F0307[F-0307 Notifications]
```

---

## 6. Feature Backlog

### M0 — Foundation

| ID | Feature | Persona | MoSCoW | Status | SPEC | PLAN | ADR | Depends on |
|----|---------|---------|:------:|--------|------|------|-----|------------|
| **F-0001** | Repository, tooling & CI foundation (monorepo layout, installable packages, pytest + vitest harness, PowerShell helpers, Makefile-equivalent commands) | Architect | M | **Done** | `SPEC-0001` | `PLAN-0001` | 0001, 0004, 0006 | — |
| **F-0002** | Backend skeleton (app factory, settings, structured logging hooks, request-ID middleware, RFC 9457 error model, `/health/live` + `/health/ready`, OpenAPI export) | Architect | M | **Done** | `SPEC-0001` | `PLAN-0001` | 0002 | F-0001 |
| **F-0003** | Frontend skeleton (Vite + Vue 3 + TS strict, router, Pinia, Tailwind design tokens, RTL shell, `fa-IR` locale, Vitest harness) | Architect | M | **Done** | `SPEC-0001` | `PLAN-0001` | 0003, 0013 | F-0001 |
| **F-0004** | Local dev environment & seeding (Cloud SQL PostgreSQL + Drizzle schema + idempotent demo dormitories & accounts) | Architect | M | **Done** | `SPEC-0001` | `PLAN-0001` | 0002, 0012 | F-0001, F-0002 |
| **F-0005** | Database conventions & migration baseline (Drizzle PostgreSQL schema, UUID PKs, partial unique index on active bed allocations, seed module) | Architect | M | **Done** | `SPEC-0001` | `PLAN-0001` | 0002, 0012 | F-0002 |

### M1 — Identity & Access

| ID | Feature | Persona | MoSCoW | Status | SPEC | PLAN | ADR | Depends on |
|----|---------|---------|:------:|--------|------|------|-----|------------|
| **F-0101** | User registration (public signup, normalized email uniqueness, password policy, scrypt/PBKDF2, immediate session) | User | M | **Done** | `SPEC-0002` | `PLAN-0002` | 0005 | F-0002, F-0005 |
| **F-0102** | Authentication & sessions (login, logout, JWT access token, rotating opaque refresh token with reuse detection, Firebase Google Sign-In) | All | M | **Done** | `SPEC-0003` | `PLAN-0003` | 0005 | F-0101 |
| **F-0103** | Password reset & recovery (`T-03`: request by email, single-use expiring SHA-256 token, revoke all sessions on reset, rate limit + generic response) | All | S | **Done** | `SPEC-0003` | `PLAN-0003` | 0005 | F-0102 |
| **F-0104** | RBAC core (`T-02`: `requireStaff` / `requireAdmin` / strict `canAccessBlock` scoping, 401/403/404 semantics) | All | M | **Done** | `SPEC-0003` | `PLAN-0003` | 0005 | F-0002 |
| **F-0105** | User administration (`T-02`: admin list/search/filter, suspend/reactivate, role & `managed_block_ids` assignment with self-demotion protection, audit emission) | Admin | M | **Done** | `SPEC-0003` | `PLAN-0003` | 0005, 0007 | F-0102, F-0104 |
| **F-0106** | Profile & account settings (`T-03`, `T-10`: view/edit own profile, change password, active sessions list + revoke individual/others) | All | S | **Done** | `SPEC-0003` | `PLAN-0003` | 0005 | F-0102 |
| **F-0107** | Audit log foundation (`T-02`: append-only `audit_logs` table, in-transaction writer, admin-only read-only viewer) | Admin | S | **Done** | `SPEC-0003` | `PLAN-0003` | 0007 | F-0005 |
| **F-0108** | Email verification (single-use 24 h token, `pending_verification → active`, resend; deferred until SMTP mail port) | User | S | Backlog | `—` | `—` | 0005 | F-0102 |
| **F-0109** | Auth rate limiting & abuse protection (`T-03`: sliding-window rate limits on `/login`, `/register`, `/forgot-password`, `429` + `Retry-After`) | All | M | **Done** | `SPEC-0003` | `PLAN-0003` | 0005 | F-0102 |

### M2 — Dormitory Catalog

| ID | Feature | Persona | MoSCoW | Status | SPEC | PLAN | ADR | Depends on |
|----|---------|---------|:------:|--------|------|------|-----|------------|
| **F-0201** | Dormitory registry (`T-09`: block CRUD, gender policy, rules, supervisor, archive protection when active/reserved beds exist) | Manager | M | **Done** | `—` | `—` | 0002 | F-0005, F-0104 |
| **F-0202** | Buildings & floors (`T-09`: floor counts, per-block house rules, restore/archive workflow) | Manager | M | **Done** | `—` | `—` | 0002 | F-0201 |
| **F-0203** | Rooms (`T-09`: unique room number per block, monthly fee, notes, `out_of_service` toggle, create/edit modals) | Manager | M | **Done** | `—` | `—` | 0002 | F-0202 |
| **F-0204** | Beds & availability computation (`T-01`: `available/reserved/occupied/maintenance`, derived room counts, `beds_active_request_uniq` partial unique index) | Manager | M | **Done** | `—` | `—` | 0002 | F-0203 |
| **F-0205** | Public catalog browsing (`T-04`: resident catalog with block/fee/availability filters, live available bed count, Jalali dates, RTL) | User | M | **Done** | `—` | `—` | 0003 | F-0204 |
| **F-0206** | Media & documents (dorm/room images, house-rules PDF, signed-URL delivery) | Manager | C | Backlog | `—` | `—` | 0002 | F-0201 |

### M3 — Requests & Allocation

| ID | Feature | Persona | MoSCoW | Status | SPEC | PLAN | ADR | Depends on |
|----|---------|---------|:------:|--------|------|------|-----|------------|
| **F-0301** | Accommodation request submission (`T-05`: draft save, edit/submit, duplicate active request guard per block) | User | M | **Done** | `—` | `—` | 0002 | F-0205 |
| **F-0302** | Request review workflow (`T-06`: manager queue with search/status tabs, claim, request info + resident resubmit, approve, reject with reason) | Manager | M | **Done** | `—` | `—` | 0008 | F-0301 |
| **F-0303** | Bed allocation (`T-01`, `T-07`: atomic conditional `UPDATE beds` preventing double booking, audit + resident notification) | Manager | M | **Done** | `—` | `—` | 0008 | F-0302, F-0204 |
| **F-0304** | Residency lifecycle (`T-07`: check-in, atomic bed transfer, stay extension, check-out, resident active allocation view) | Manager / User | M | **Done** | `—` | `—` | 0008 | F-0303 |
| **F-0305** | Waitlist & cancellation (`T-08`: waitlist state & queue filter, resident withdraw, manager cancel, SLA reservation expiry sweep) | User / Manager | S | **Done** | `—` | `—` | 0008 | F-0303 |
| **F-0306** | Occupancy dashboard (manager/admin KPI strip, block occupancy bars, urgent queue, recent audit feed) | Manager / Admin | S | **Done** | `—` | `—` | 0009 | F-0304 |
| **F-0307** | Notifications (`T-11`: persistent in-app notification inbox, unread badge, mark-read & mark-all-read for all roles) | All | S | **Done** | `—` | `—` | 0010 | F-0302 |

### M4 — Operations & Insight

| ID | Feature | Persona | MoSCoW | Status | SPEC | PLAN | ADR | Depends on |
|----|---------|---------|:------:|--------|------|------|-----|------------|
| **F-0401** | Reports & exports (`T-12`: request funnel, rejection reasons, block utilization & monthly revenue summary, UTF-8 BOM formula-safe CSV export) | Manager / Admin | S | **Done** | `—` | `—` | 0009 | F-0306 |
| **F-0402** | System settings & feature flags (admin-editable settings with typed schema) | Admin | S | Backlog | `—` | `—` | 0007 | F-0105 |
| **F-0403** | Accessibility & performance hardening (keyboard-accessible modals, ARIA alerts, responsive RTL ≥360px, `tabular-nums`) | All | S | Backlog | `—` | `—` | 0003 | F-0307, F-0401 |
| **F-0404** | Security review & hardening (RBAC scoping, rate limiting, CSV sanitization, password reset token hashing, no raw `v-html`) | All | M | **Done** | `—` | `—` | 0005 | F-0402 |
| **F-0405** | Production deployment & observability (single Node/Express production build, `/health/live`, `/health/ready`) | Architect | S | Backlog | `—` | `—` | 0011 | F-0403, F-0404 |

### Post-M4 Operational Enhancements

| ID | Feature | Status | Notes |
|----|---------|--------|-------|
| F-0501 | Tuition/rent payments & financial ledger (`payments` table, scoped staff & resident APIs, revenue reconciliation in reports) | **Done** (`feat/dashboard-enhancements`) | Delivered via `AdminPaymentsTab.vue` & `ResidentRequestsTab.vue` |
| F-0502 | Maintenance & incident tickets (`maintenance_tickets` table, resident reporting, staff workflow + bed lock/reopen) | **Done** (`feat/dashboard-enhancements`) | Delivered via `MaintenanceTicketsTab.vue` |
| F-0503 | Native mobile apps | Deferred | Responsive web covers V1 |
| F-0504 | SMS notifications | Partial (`SARA_NOTIFICATION_WEBHOOK_URL` hook) | Pluggable webhook port active in `pushNotification` |
| F-0505 | Multi-tenant SaaS mode | Deferred | Premature; single-operator V1 |
| F-0506 | Anonymous public booking (Cal.com-style) | Deferred | Contradicts residency model |

---

## 7. Feature Intake Template

Copy this block to §6 when adding a feature. Every field is mandatory at `Backlog` time; `SPEC` and
`PLAN` may be `—` until the gates are passed.

```markdown
| **F-0XXX** | <feature name — outcome-oriented, not "user module"> | <Admin/Manager/User/All> | <M/S/C/W> | Backlog | `—` | `—` | <ADR ids> | <F-ids> |
```

**Intake checklist (before the row is accepted):**

- [ ] The feature is a **vertical slice** with observable user value, not a technical layer.
- [ ] It is small enough that SPEC + PLAN fit on two pages each.
- [ ] Its dependencies are listed and are already `Done` or scheduled before it.
- [ ] A rough effort estimate (`S` ≤ 1 day, `M` 2–3 days, `L` 4–5 days) is recorded in the Notes.
- [ ] Any architectural decision it forces is listed in the `ADR` column, even if not yet written.

---

## 8. Blocked & At-Risk Register

| Feature | Blocker | Owner | Since | Next action |
|---------|---------|-------|-------|-------------|
| `F-0108` | Email SMTP provider deferred for verification links | Architect | 2026-11-29 | Wire SMTP/Mailpit provider when email delivery is configured |

Update this table whenever a feature enters or leaves `Blocked`. An empty table should say "none".

---

## 9. Done Log (reverse chronological)

| Date | Feature | Branch | Notes |
|------|---------|--------|-------|
| 2026-11-29 | Dashboard Operational Enhancements (`F-0501`, `F-0502`, SLA Alerts, Pagination, Smart Bed Suggestion, Print Slip, `FA/EN` Toggle) | `feat/dashboard-enhancements` | Periodic background SLA sweep + Overview alerts, server-side date-range & pagination on requests/audit, smart bed density ranking, `@media print` admission slip, payments & maintenance tickets modules, header `FA/EN` locale toggle, and `SARA_NOTIFICATION_WEBHOOK_URL` hook. |
| 2026-11-29 | `T-11`..`T-14` (`F-0307`, `F-0401`, docs & tests) | `feat/t11-t14-reports-tests-docs` | In-app notifications inbox + unread badges, management reports & formula-safe UTF-8 BOM CSV export, Jalali/CSV Vitest specs, docs sync. |
| 2026-11-29 | `T-07`..`T-10` (`F-0106`, `F-0201..0203`, `F-0304`, `F-0305`) | `feat/t07-t10-residency-jalali` | Atomic bed transfer & stay extension, waitlist + reservation SLA expiry sweep, blocks/rooms CRUD & archive guard, Jalali formatting (`date-fns-jalali`), profile/password/session settings tab. |
| 2026-11-29 | `T-04`..`T-06` (`F-0205`, `F-0301`, `F-0302`) | `feat/t04-t06-resident-portal` | Resident catalog browsing, draft/submit requests with per-block duplicate guard, tracking, `info_requested` resubmit, withdraw. |
| 2026-11-29 | `T-02`..`T-03` (`F-0103..0105`, `F-0107`, `F-0109`) | `feat/t02-t03-rbac-security` | Strict manager block scoping, admin-only audit viewer, rate limiters (`429`), password reset flow, active sessions revocation, Firebase Google Sign-In. |
| 2026-11-29 | `T-01` (`F-0004`, `F-0005`, `F-0204`, `F-0303`, `F-0306`) | `feat/t01-cloudsql-persistence` | Cloud SQL PostgreSQL + Drizzle ORM schema (9 tables + partial unique bed lock index), idempotent demo seeding, Express API + Admin Overview Dashboard. |
| 2026-11-19 | `F-0001`..`F-0003`, `F-0101`, `F-0102` | `main` | Monorepo foundation, Vue 3 RTL shell, authentication & rotating refresh token design. |

---

## 10. Milestone Progress

| Milestone | Features | Done | Progress |
|-----------|:--------:|:----:|----------|
| M0 — Foundation | 5 | 5 | 100% |
| M1 — Identity & Access | 9 | 8 | 89% |
| M2 — Dormitory Catalog | 6 | 5 | 83% |
| M3 — Requests & Allocation | 7 | 7 | 100% |
| M4 — Operations & Insight | 5 | 2 | 40% |
| **Total** | **32** | **27** | **84%** |

> Update this table in the same PR that changes a feature's status to `Done`. It is a derived view —
> when it disagrees with §6, §6 is correct and this table must be recomputed.

---

## 11. Change Log of This Document

| Date | Change | By |
|------|--------|----|
| 2026-11-19 | v1.0.0 — initial backlog: 30 features across 5 milestones, gates and templates. | Architect |
| 2026-11-19 | v1.1.0 — F-0001/0002/0003/0005 and F-0101/0102 marked Done with evidence; added F-0108 and F-0109. | Architect |
| 2026-11-29 | v2.0.0 — Synced full backlog with Cloud SQL PostgreSQL + Express + Vue 3 implementation across `T-01`..`T-14` branches (`M0` 100%, `M3` 100%, overall 84%). | Engineer |
| 2026-11-29 | v2.1.0 — Implemented dashboard operational enhancements (`F-0501`, `F-0502`, SLA alerts, pagination, smart bed suggestion, print slip, `FA/EN` switcher) on `feat/dashboard-enhancements`. | Engineer |

---

## 12. Immediate Next Step

All core `T-01`..`T-14` slices are complete and verified on `main`. Optional V1+ items remaining in `Backlog`: `F-0108` (SMTP email verification), `F-0206` (dormitory media/PDF uploads), `F-0402` (admin settings/flags), `F-0403` (a11y/Lighthouse CI audits), and `F-0405` (observability/deployment automation).
