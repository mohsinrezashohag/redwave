# CLAUDE.md — Redwave ERP / HRM Platform

> Operational context for every Claude Code session on this project.
> Read this first. It is intentionally short. The detail lives in the design docs (see References).
> If anything here conflicts with a prompt, **the invariants in this file win** unless a human explicitly overrides them.

---

## 1. What this is

A custom ERP/HRM platform for **Redwave Marketing Inc.**, a telecom sales agency. Independent field reps ("distributors") sell internet/TV/home-phone for program partners ("clients": Valley Fiber, RF Now, CTI). The system automates the full pipeline: sales capture → validation → commission (one flat rep rate per item, paid in full; no tiers and no 70/30 since 2026-11-13 — Redwave applies those manually from the exports) → clawbacks → bi-weekly pay run → expenses → client billing → documents/e-signature → reporting.

**This is a financial ledger first and an app second.** Correctness of money is the highest priority. Underpaying a rep is unacceptable.

This is a **greenfield build** — nothing is reused from any prior system. When the repo is empty, scaffold it per §4. References to a "previous system" describe mistakes to avoid, not assets to inherit.

### References (authoritative; read these for detail — do not duplicate them here)
These live in the repo and the tooling can open them directly:
- **`docs/BRD.md`** — business requirements (what the business needs).
- **`docs/SRS.md`** — system requirements, UI requirements, worked examples, state machine (how it must behave). Requirements are `<MODULE>-NNN`.
- **`docs/data-model.md`** — data dictionary (12 modules, 48 entities, surrogate UUID PKs). The visual ERD is **`docs/Redwave_Data_Model.drawio`** (open in diagrams.net).
- **`docs/architecture.md`** — layers, module boundaries, REST/OpenAPI contract. Visual: **`docs/Redwave_Architecture.drawio`**.
- **`docs/design-system.md`** — design language, tokens (light + dark), component library, states, screen blueprints. Visual colour swatches are in the companion `.docx`.
- **`docs/build-log.md`** — the per-batch build history (37 entries, oldest first): what each batch established and **why**, the bugs it fixed and their causes, its migration, what it deferred. Not loaded into context — read the relevant entry before reworking an area. The **rules** distilled from it live in §13/§14 here, which win on any disagreement.

The client-facing `.docx`/`.drawio` originals may also be kept in `docs/`; the `.md` files above are the canonical in-repo reference for building.

---

## 2. Tech stack (LOCKED — do not deviate)

- **Single-stack TypeScript, end to end.** True modular monolith (one deployable).
- **Backend:** TypeScript + **NestJS** (one module per domain).
- **Frontend:** **React + TypeScript** (consumes the generated API client).
- **Database:** **PostgreSQL**. Exact `NUMERIC` for money. JSONB where the model uses it.
- **ORM:** **Prisma** (PostgreSQL). Money columns use Prisma **`Decimal`** (`@db.Decimal`, backed by Postgres `NUMERIC`) — **never `Float`/`number`** (#1). **Pay-run finalize (#8) and import commit run inside Prisma interactive transactions** (`$transaction`). Prisma owns the migrations (under `backend/prisma/migrations/`); `db/` documents/points to them. Pinned to **Prisma 6** — do not auto-upgrade to v7 (it drops `url` from the datasource block); the VS Code Prisma extension may flag this as an error, which is a false positive for our toolchain.
- **Schema conventions (data model is built — all 48 entities, `init` migration applied).** Models are **PascalCase + `@@map("snake_table")`**; **columns stay snake_case**, 1:1 with `docs/data-model.md`. Surrogate UUID PKs (`@db.Uuid`), business keys `@unique`, join tables composite `@@id`. **Money `Decimal(12,2)`**; non-money decimals: pct `(5,4)`, `*_km` `(10,2)`, `rate_per_km` `(6,3)`, lat/lng `(9,6)`. **Product types are a CONFIGURABLE catalogue** (`product_type_catalogue`, key PK + `behaviour` enum `internet|greenfield|standard_addon`), NOT a fixed enum — the SA adds types at runtime (always `standard_addon`; the 4 core types are `is_system`, behaviour locked). `products`/`commission_flat_rates`/`incentives.scope_product_type` are String FKs → `catalogue.key`; `sale_items.product_type` stays a plain string snapshot (no FK, #2). `sale_items` snapshot fields are **nullable until paid** (#2). Polymorphic id columns (`audit_log.entity_id`, `notifications.related_entity_id`, `import_rows.matched_entity_id`) carry **no FK**. No cascade deletes (ledger preserves records).
- **API:** **REST, described by an OpenAPI 3 spec** — the spec is the contract/seam for backend, frontend, and the future mobile app.
- **Auth:** JWT bearer tokens. **RBAC enforced server-side** on every endpoint.
- **Files:** S3-compatible object storage; references stored in Postgres.
- **Background jobs:** in-stack job queue (exports, email, heavy aggregation).
- **Dates & timezone (canonical — America/Winnipeg).** Every date-boundary decision (which pay period a `sale_date` falls in, period start/end, "today"/"now" defaults) is made in **America/Winnipeg**, via `backend/src/common/timezone.ts` (`todayInWinnipeg()` → `'YYYY-MM-DD'`, `winnipegDateOnly()` → UTC-midnight `Date`; built on `Intl.DateTimeFormat('en-CA', { timeZone })` — DST-correct, no date lib). Dates are **stored + compared as `'YYYY-MM-DD'` parsed at UTC-midnight on both sides**, so the pure date logic (`resolvePayPeriod`, `selectEffectiveRate`) stays timezone-agnostic; **only** the `now`/`today` derivations are Winnipeg-zoned. This is what keeps a late-night sale (e.g. 23:30 Winnipeg = next-day UTC) in the correct period (#7). Never reintroduce a bare `new Date()` / `toISOString().slice(0,10)` for a date boundary — use the helper. (`timezone.spec.ts` covers DST + a boundary sale.)

Do not introduce a second language/runtime. The data-import module is **in-stack TypeScript**, isolated by boundary (it writes to staging tables), not by language. A separate analytics/ML service is a possible Phase-3+ decision only — not now.

---

## 2.5 Commands (build · test · contract · migrate · seed)

npm **workspaces** monorepo (`backend`, `frontend`, `contract`); run everything from the repo
root with `-w`. Numbered `2.5` on purpose — §3–§13 are cross-referenced by number from this file,
`docs/*.md`, and code comments, so they are never renumbered.

### First run on a fresh clone

```sh
npm install                                   # root; workspaces are hoisted
cp backend/.env.example backend/.env          # then edit: DATABASE_URL, JWT_* secrets
cp frontend/.env.example frontend/.env        # optional (Maps key, API origin)
npm run prisma:generate                       # Prisma client from schema.prisma
npm -w frontend run gen:api                   # REQUIRED — see below
npm -w backend run prisma:deploy              # apply the migrations to your DB
npm -w backend run prisma:seed                # bootstrap catalogue (+ SEED_DEMO=yes for demo data)
```

**`gen:api` is not optional on a fresh clone.** `frontend/src/api/generated/` is gitignored
(`.gitignore` `**/generated/`), so `schema.d.ts` does not exist until you generate it and
`npm -w frontend run build` fails until you do. It reads the **committed**
`contract/openapi.yaml`, so it needs no running backend and no database.

### Dev servers

```sh
npm run dev:backend     # NestJS :3000 — /health, Swagger /docs (dev only)
npm run dev:frontend    # Vite :5173 — proxies /v1, /api, /health → :3000
```

### The verification gate

This is the runnable form of what every `docs/build-log.md` entry calls *"Verified LOCAL"*. Run it before
calling a piece of work done:

```sh
npm -w backend run test              # jest
npm -w backend run typecheck         # tsc --noEmit over src + prisma + scripts (see below)
npm -w backend run lint
npm -w backend run build             # nest build — compiles src/ only
npm -w backend run contract:export   # only when an endpoint/DTO changed → contract/openapi.yaml
npm -w frontend run gen:api          #   "  must follow contract:export (see below)
npm -w frontend run build            # tsc --noEmit && vite build
npm -w frontend run lint
npm -w frontend run stylelint        # token enforcement — no raw hex/px outside theme.css (§13)
npm -w frontend run test             # vitest
```

### Running a single test

Backend jest: `rootDir` is `src`, `testRegex` is `.*\.spec\.ts$`; the positional argument is a
regex matched against the file path.

```sh
npm -w backend exec -- jest src/modules/engine/commission-engine.service.spec.ts
npm -w backend exec -- jest commission-engine         # path pattern
npm -w backend exec -- jest -t "cross-client"         # by test name
npm -w backend exec -- jest --watch commission        # watch a subset
```

Frontend vitest:

```sh
npm -w frontend run test -- saleExport                          # positional filter
npm -w frontend exec -- vitest run src/features/sales/saleExport.test.ts
npm -w frontend exec -- vitest                                  # watch
```

### Database & seeds

| Command | Does | Who runs it |
| --- | --- | --- |
| `npm -w backend run prisma:migrate` | `migrate dev` — **authors** + applies a new migration | developer, local only |
| `npm -w backend run prisma:deploy` | `migrate deploy` — **applies** pending migrations, authors nothing | operator / CI / prod |
| `npm -w backend run prisma:seed` | bootstrap catalogue (idempotent); demo data **only** under `SEED_DEMO=yes` | both — prod deploys run this |
| `npm -w backend run seed:reset` | handover clean-wipe of transactional data, keeps the master catalogue | operator; needs `RESET_CONFIRM=yes` |
| `npm -w backend run sa:reset` | Super Admin password/lockout recovery | local only; needs `RESET_SA_CONFIRM=yes` |
| `npm -w backend run payroll:backfill` | rebuild payroll lines for runs finalized before packet 02 (dry-run default) | operator; writes only with `BACKFILL_CONFIRM=yes` |
| `npm -w backend run data:cleanup` | pre-handover cleanup: demo reps (`RW-D-*`), client + MPU duplicates, soft-deleted sales (dry-run default) | operator; writes only with `CLEANUP_CONFIRM=yes` |
| `npm -w backend run sales:auto-validate` | ONE-TIME: validate the sales entered before auto-validate (held duplicates skipped; dry-run default) | operator; writes only with `AUTOVALIDATE_CONFIRM=yes` |
| `npm -w backend run prisma:studio` | Prisma Studio | developer |

Never run `prisma:migrate` against a deployed database — it can reset it. Operators run
`prisma:deploy`. Details of what each seed writes are in §4.

### Gotchas (each of these cost real time to rediscover)

- **Root `npm test` runs the backend jest suite only.** Frontend vitest is a separate command.
  There is no root aggregate for typecheck, stylelint, or frontend tests — run them per workspace.
- **`contract:export` → `gen:api` is one unit.** Running the first without the second leaves the
  frontend typed against a stale contract, and the drift surfaces as a confusing `tsc` error in
  an unrelated feature.
- **`backend/tsconfig.json` `include` is `src/**/*` only** and the seed entry runs with
  `--transpile-only`, so `nest build` does NOT typecheck `backend/prisma/` or `backend/scripts/`.
  **`npm -w backend run typecheck` (`tsconfig.typecheck.json`, `noEmit`) is what covers them** —
  run it, not just `build`. **Do not "simplify" this by widening `tsconfig.json`'s `include`:**
  with `src` alone TypeScript infers `rootDir: src` and emits `dist/main.js`, which is what
  `start:prod` runs; adding `prisma/` moves the emit to `dist/src/main.js` and breaks production
  start. This gap is how the demo seed's `documents.upload(dto, bytes, user)` call survived the
  move to the claim-based upload pipeline and made `SEED_DEMO=yes` fail at the documents step.
- **PowerShell is the primary shell here.** `&&` chaining is unavailable in Windows PowerShell 5.1
  — use `;` with an `if ($?)` guard, or the Bash tool.

---

## 3. THE INVARIANTS (never violate)

These are the rules that, if broken, produce wrong money or a privacy/security breach. Treat them as hard constraints.

1. **Exact-decimal money, never floats.** All monetary values use a decimal type / integer minor units. No `number` float arithmetic on money, ever. *In API DTOs money is a validated decimal **string** (never a JS `number`), stored as Prisma `Decimal` and serialized back as a string.*
2. **Sale-item snapshots are immutable.** When a `sale_item` is paid, its `rate_applied`, `commission_paid`, and `incentive_amount` are frozen. Never update a snapshot. Corrections happen via a **new** clawback/adjustment record.
3. **The two rate streams never mix.** `client_billing_rates` (what we charge the client) and the `commission_*` tables (what we pay the rep) are separate, with no code path that joins or combines them. (This was the prior system's core defect.)
4. **No in-system clawback date math.** The system does **not** compute or enforce 30/60-day windows. A clawback is entered manually when the client reports a cancellation, at any time. Recover the exact amount from the snapshot.
5. **One flat rep rate per item; NO tiers and NO 70/30 split (client decision 2026-11-13).** Each sale item pays ONE rate, most specific wins: **(client + product) → (product) → (client + product type) → (product type)**; a `client_id`-null row is the GLOBAL fallback. A missing rate is a 422 naming the type — a rep is never silently paid $0. The rep is paid **in full**. Redwave applies any tier or split **manually, outside the system**, from the exports; never reintroduce a tally, bracket, holdback or split in code.
6. **Clawback is a flat deduction.** A clawback subtracts the exact amount originally paid (incl. any incentive) from the rep's pay-run total, in full. Per `sale_item`, so one product can be clawed back without touching others on the same sale. *Built (`modules/clawback/`): entry targets a **PAID** `sale_item` (frozen `commission_paid` ≠ null, else 422); the amount is the engine's `computeClawbackAmount` from the snapshot (rate + incentive) — the snapshot is **never edited** (#2), there is **no date math** (#6), and only the target item + its sale flip to `clawed_back` (one clawback per item). It is `pending` until a pay run deducts it, then `applied` + linked. The `CLAWBACK_TOTAL_PROVIDER` seam is rebound to `ClawbackPayrunProvider`; finalize calls `markApplied(...)` in its transaction so the deduction is recorded exactly once.* **HIDDEN (client decision 2026-11-16):** the Clawbacks and Reconciliation screens are removed from the nav, router (redirects) and crumbs, and `ClawbackModule` binds `CLAWBACK_TOTAL_PROVIDER` back to the **zero** provider, so no pay run deducts a clawback. The module, endpoints and data are KEPT; re-enable by rebinding `ClawbackPayrunProvider` and restoring the routes.
7. **`sale_date` governs the pay period.** Not validation date, not activation date. `activation_date` is stored for reference only and **drives no logic**. *Built (Sales): `sales` has **no `pay_period_id` FK**, so the period is **derived** from `sale_date` via the pure `modules/sales/pay-period.logic.ts#resolvePayPeriod` (period whose `[start,end]` contains `sale_date`). Validation never touches `sale_date`. Pre-loading `pay_periods` is Pay Run's job — derived period is null until then.*
8. **Pay-run finalize is atomic and idempotent.** One DB transaction; an `Idempotency-Key` so a retry never double-pays. Finalize is what freezes the snapshots (#2). *Built (`modules/payrun/pay-run.service.ts`): the whole finalize runs in **one `prisma.$transaction`** (a mid-step throw rolls back entirely). `pay_runs` has **no idempotency-key column**, so idempotency is **state-based** — re-finalizing a non-draft run is a no-op, plus freeze-once guards (sales become `paid`). Finalize freezes `sale_item` snapshots, transitions sales Validated→in_pay_run→paid, applies bonuses, composes net.* **Date-range commission reports (2026-11-16):** a run is no longer tied to a fixed pay period. `pay_runs` carries `date_from`/`date_to` (on **`sale_date`**, #7) + optional `client_id`/`rep_id` scope + `label`; `pay_period_id` is nullable (legacy period runs stay valid history and still finalize). A draft is a preview; **Mark as paid** = the same finalize transaction over the window+scope: it claims the validated sales in that window (`updateMany` count must equal the draft count, else **409 + full rollback**), freezes snapshots, sales → paid. A sale already paid is never in a later window. Expenses join a range report when their item date falls in the window (`run-window.logic.ts`). The UI calls it **Commission reports** (`/pay-runs`).
9. **Greenfield internet pays the greenfield rate**, never the internet product's own rate (the engine skips the product lookup for it). The greenfield signal is `sale_items.counts_toward_tally = false` on an internet item, set from the sale's **confirmed state** at entry and validation; nothing tiers on that flag any more.
10. **Configuration is effective-dated, read at runtime — never hard-coded.** Rep rates, incentives, products, billing rates. A change is a new effective-dated row; it never rewrites a closed period. *The supersession pattern is a **shared pure module** `common/effective-dating.ts` (`planSupersession`/`selectEffectiveRate`/`deriveStatus`): a new future row **supersedes** the scope's pending row (deleted) and **bounds** the current row's `effective_to` to the day before; **back-dating is rejected (422)**; selection picks the row in force on a date. Used by Clients billing rates (scope = client+product+rate_kind) and the rep rates (scope = client+product_type+product).*
11. **Rep codes are never reused** — including codes of terminated reps. Enforce uniqueness at the DB level. *Built in `modules/hrm/reps.service.ts`: a **case-insensitive service pre-check** across **all** reps (any status) rejects reuse with `409`, with the DB `@unique` as a backstop. Termination is a **soft status change** (never a delete), so a terminated rep's row persists and its code stays reserved. rep_code is immutable after creation.*
12. **Captured FX rates and their converted CAD amounts are frozen — never re-converted** (Meeting 3; treat like immutable snapshots #2). Foreign-capable records store the fieldset `{original_amount, original_currency, fx_rate, fx_rate_date, amount_cad}`. The rate/`amount_cad` are captured **once** at a single defined event and never recomputed: **client-bill FX freezes at document ISSUE** (statement/invoice/client-expense-doc — never on preview; a correction re-issues a new numbered doc with a fresh rate), **rep-expense FX freezes at APPROVAL**. Reconciliation and all roll-ups read the stored `amount_cad`; the original amount + currency + rate + date are retained for audit. `fx_rate` is high-precision (`Decimal(18,8)`); `amount_cad` is rounded 2 dp **half-up** (the house rule). The allowed currency set is config-driven (`currencies`, USD/CAD + extensible), never hard-coded. **Rep pay is CAD-only** — `commission_*`, `pay_run_lines`, `holdback_ledger`, and `clawbacks` carry no FX fields; a foreign rep expense reaches the pay run already converted as its frozen `amount_cad`. FX source is env-gated (Bank of Canada Valet API) with approver manual override + graceful no-key fallback — the confirmed rate is what's frozen. (§8.3/BILL-011/EXP-014 · `docs/*`.)

---

## 4. Repo structure (built — this is the actual layout)

This is a **monorepo** named `RedWave/`. The scaffold is long done; what follows describes what is
there now.

```
RedWave/
  CLAUDE.md        this file (repo-root context, read every session)
  docs/            the markdown specs above + the .drawio / .docx originals
  contract/        OpenAPI 3 spec (source of truth; openapi.yaml IS committed)
  backend/         NestJS app
    src/modules/   21 domain modules — see below
    src/common/    cross-cutting building blocks — see backend/src/common/README.md
    prisma/        schema.prisma + migrations/ + seed/ (bootstrap · demo · wipe)
  frontend/        React + TS app (25 features; consumes the generated client)
  db/              migration docs/pointer — the actual SQL lives in `backend/prisma/migrations/`
```

**The 21 backend modules** (`backend/src/modules/`). The first 13 are the original domain set;
the last 8 were split out or added as the system grew.

| Module | Owns |
| --- | --- |
| `auth/` | login, JWT + refresh sessions, MFA, password reset, the global guards |
| `account/` | own profile + theme + profile-change requests + saved e-signatures |
| `users/` | user CRUD, role assignment, admin-assisted reset |
| `roles/` | role CRUD + the permission matrix (built-in roles are `is_system`) |
| `hrm/` | reps, rep documents, equipment |
| `clients/` | clients, products, client billing rates, custom fields |
| `commission/` | rep rates (per product type / product, per client), incentives, product-type catalogue |
| `engine/` | the Commission Engine — **PURE, isolated, no deps** (see §6) |
| `sales/` | sales, sale_items, validation, the composite Sale ID |
| `payrun/` | pay periods, runs, lines, payroll report, ADP export |
| `clawback/` | cancellation recoveries against frozen snapshots |
| `expenses/` | expense reports (folders), items, km logs, field configs, km rates |
| `billing/` | statements, invoices, client expense documents, billing periods, exports |
| `documents/` | documents, signature requests, in-system stamping |
| `import/` | data import & integration (stage → reconcile → commit) |
| `reporting/` | dashboards, leaderboard, notifications, chatbot, report exports |
| `reconciliation/` | statement + pay-run tie-out (deliberately **not** inside `billing/`, so the #3 source scan stays clean) |
| `files/` | the unified upload pipeline (`POST /v1/files`) + claim validation |
| `currencies/` | the currency catalogue reference read |
| `audit/` | the append-only audit-log read surface (SA only) |
| `search/` | global search — reuses each entity's own permission, adds none |

One module = one NestJS module owning its tables and endpoints. A module calls another's **defined interface**, never reaches into its internals.

**Seeding & clean-wipe (`backend/prisma/`).** Two operator scripts share one bootstrap:
- `seed/bootstrap.ts` — the **genesis catalogue** the system needs day-one (RBAC 15 modules/90 perms, 4 built-in roles, Super Admin, the genesis rep rates per product type, 2026 pay periods, expense/notification/chatbot configs). Idempotent upserts; **an existing Super Admin password is never overwritten**.
- `seed/demo.ts` — a rich, **idempotent** demo (re-running wipes + regenerates transactional data — never duplicates) anchored to the **run-time current pay period** so the leaderboard/dashboards are live whenever it runs: 3 clients (VF/RF/CTI) + own products + billing rates, a manager + 8 reps (`RW-D-*`), sales across three cycles spread by `sale_date`, a **finalized** prior cycle (paid in full), clawbacks, a statement, expenses (incl. a KM log), notifications, a pending signature. It drives the **real services** so every invariant holds (#8/#2/#5/#6/#3).
- `seed/wipe.ts` — FK-safe child→parent delete of **transactional tables only** (schema has no cascades; the DB RESTRICTs hard deletes). `seed.ts` (entry, `npm run prisma:seed`) = Nest context → bootstrap **(always)** → demo **only when `SEED_DEMO=yes`**. **Production deploys run `prisma:seed`, so they seed the idempotent BOOTSTRAP ONLY — never the demo** (the demo wipes + regenerates transactional data, so it must never run on a deploy once real data exists; opt in locally with `SEED_DEMO=yes`). `reset.ts` (`npm run seed:reset`, unchanged) = the **handover clean-wipe**: guarded by `RESET_CONFIRM=yes`, it wipes transactional data and re-seeds the bootstrap, **keeping the master catalogue** (login, roles, clients, products, reps, commission config, pay periods, chatbot config). Demo logins use `DEMO_PASSWORD` in `seed/demo.ts` (rotate via the UI).
- `scripts/reset-superadmin.ts` (`npm run sa:reset`) — a **guarded, LOCAL-RUN-ONLY** Super Admin recovery (for a locked-out / unknown-password SA, since bootstrap never overwrites the password). Guarded by `RESET_SA_CONFIRM=yes`; re-hashes `SEED_SUPERADMIN_PASSWORD` for `SEED_SUPERADMIN_EMAIL` (case-insensitive; refuses a non-SA) with the canonical `common/crypto/password-hash`, clears lockout, revokes that user's sessions, and **deactivates any leftover extra Super Admins** (`KEEP_EXTRA_SA=yes` to keep). Never prints the password/hash. Testable core in `common/ops/superadmin-reset.ts`.

---

## 5. RBAC (enforce server-side, every endpoint)

- Every endpoint declares the `(module, action)` permission it requires (see the API reference). `action` ∈ view/create/edit/approve/delete/export.
- An RBAC guard checks the caller's effective permissions (union of their roles' grants) on **every** request. Missing permission → `403` + audit-log entry.
- **Data scope is enforced in the query, not the response filter.** A rep reads only their own data; a manager only their roster; Super Admin all. The Business/Executive dashboard is **Super Admin only** — partner financials never exposed to anyone else.
- Two reps must never be able to see each other's earnings. The leaderboard shows **counts only, never money**.

### Implementation (built — Auth & RBAC module). Reuse this pattern in every module.
- **The Super Admin passes EVERY permission check (2026-11-12):** `PermissionsGuard` allows `user.isSuperAdmin` before looking at the permission set, and the FE `useCan` mirrors it, so a permission added later can never lock the owner out. Data scope still applies per service (the SA's is `all`). The SA's own profile edits apply at once (still recorded as an approved `profile_change_requests` row + audited), and the SA's picture is one of three built-in avatars (`avatar.logic#AVATAR_PRESETS`, stored `preset:<name>`, served from `frontend/public/avatars/`) instead of an upload; no one else may use a preset.
- **Two global guards** (`backend/src/common/guards/`, registered as `APP_GUARD` in `AuthModule`, in order): `JwtAuthGuard` authenticates (verifies the access JWT, loads the user + roles→permissions fresh each request, **rejects inactive users** → immediate revocation) then `PermissionsGuard` authorizes.
- **Decorators** (`backend/src/common/decorators/`): `@Public()` skips auth (login/refresh/health); `@RequirePermission(moduleKey, action)` declares the gate; `@CurrentUser()` injects the `AuthUser`. A route with no `@RequirePermission` is **authenticated-only**.
- **Permission identity is the string `moduleKey:action`** (e.g. `users:view`); effective permissions = the union of the user's roles, built by `buildEffectivePermissions` (`common/rbac/permissions.util.ts`). Denial → `403` **and** an `access_denied` audit row.
- **Query-level scoping** lives in `ScopeService` (`common/scope/`): `all` / `roster` / `self` rep-id scope, plus profile-review routing. Apply `where: { rep_id: { in: … } }`; never filter after fetch.
- **Auditing is explicit** at the service layer via `AuditService` (`common/audit/`, `@Global`) — accurate before/after — not a magic interceptor; the guard logs denials. `audit_log.entity_id` is a UUID column: a text key (a product-type key, a period number) is filed under the actor with the key kept as `after_json.entity_key` (`auditRow`, 2026-12-12), because a raw text id made Postgres refuse the insert and failed the request AFTER the change was saved.
- **Auth stack:** `@nestjs/jwt` with **custom guards (no passport)**; **access + refresh** tokens (separate secrets, env `JWT_*`); password hashing with **bcryptjs** (`password_hash` never selected/returned). **TTLs are ms-strings (not coerced):** `JWT_ACCESS_TTL` (`'15m'`) / `JWT_REFRESH_TTL` (`'7d'`) are passed **verbatim** to `signAsync({ expiresIn })` — jsonwebtoken parses the string natively. Do **not** wrap them in `parseInt`/`Number` (that yields `15`/`NaN` ms → tokens expire instantly, the classic "logged out within a minute"). `token.service.spec.ts` locks the access call to `expiresIn: '15m'` (string). The premature-logout bug was **not** here — it was the frontend refresh clearing the session on transient failures; see the "Auth / session" entry in `docs/build-log.md`.
- **HR-field profile edits** (name/phone/avatar) go through `ProfileChangeRequest` review (`account` module) — never a direct write; **theme applies instantly**. (SRS §4.4)
- **RBAC catalogue:** **20 module keys** + 6 actions seeded as the standard grid (`billing_rates` — its full 6-action set gates the client billing rate cards, **granted to Super Admin only** by default so partner financials aren't visible to every `clients:view` holder; a custom Business-Partner role can be granted `billing_rates:view`; **`audit`** — `audit:view`/`audit:export` gate the SA audit log + per-record History, **Super Admin only** by default — see "Security hardening" in `docs/build-log.md`; **and the two config surfaces `km_rates` + `product_types`** — their own module rows [previously piggybacked on `expenses:*`/`commission:edit`] so a role can be granted km-rate / product-type management independently; `km_rates:view`/`edit` gate `/v1/km-rates` and `product_types:edit` gates the product-type catalogue writes [the `GET /v1/product-types` reference read stays permission-free], both granted to Admin + Super Admin by default), **plus two off-grid permissions `notifications:broadcast` + `reports:business`** (each kept off the module×action grid so the action doesn't cross-product onto every module: `broadcast` gates the manual broadcast, `business` gates the business/executive dashboard + cross-period trends); 4 built-in (`is_system`) roles (`prisma/seed.ts`, idempotent). `broadcast` and `business` are added to the `PermissionAction` Prisma enum (migrations) and granted to **Super Admin only** (already in the SA's all-perms grant); each is seeded by an explicit `permission.upsert` after the grid. Built-in roles can't be deleted/renamed (RBAC keys off names like `Super Admin`). Module keys live in `common/rbac/rbac.constants.ts`. The `permissions` table carries `@@unique([module_id, action])`. **The catalogue is unchanged by the global-search endpoint** — `/v1/search` adds **no new permission**; it reuses the per-entity reads (`hrm:view`/`clients:view`/sales scope) to gate each result group.
- **API surface:** all routes under **`/v1`** (URI versioning; `/health` is version-neutral); Swagger UI at **`/docs`** (dev only — in production it is DISABLED unless `ENABLE_SWAGGER=true`, then gated behind HTTP Basic; never public — see "Security hardening" in `docs/build-log.md`); `npm run contract:export` writes the spec to `contract/openapi.yaml`.
- **Global error envelope (built — `common/filters/all-exceptions.filter.ts`, Batch A #1).** One `APP_FILTER` (`@Catch()`, registered in `app.module.ts` like the global guards) normalizes **every** error to the contract envelope **`{ error: { code, message, details } }`** (arch §5.1), statuses preserved. Three classes: **`HttpException`** → `CODE_BY_STATUS[status]` (400→`BAD_REQUEST`, 401→`UNAUTHORIZED`, 403→`FORBIDDEN`, 404→`NOT_FOUND`, 409→`CONFLICT`, 422→`UNPROCESSABLE_ENTITY`), message from the response (array joined → `details.messages`), structured payloads (billing's **`unpriced`**, the import gate) preserved into `details`; **`DomainError`** (the **framework-free** marker `common/errors/domain-error.ts` — extends `Error`, **no `@nestjs/common` import**, carries `code`/`message`/`details?`) → **422**; **anything else** (bare `Error`, Prisma, the engine's internal-invariant throws) → **masked 500** generic message + `details.correlationId` (`randomUUID()`) + a server-side `Logger.error` (no internal leak, arch §11). **Map a client-fault domain error at the service boundary**, never inside pure/mirrored logic: e.g. `tier-schedule.service` wraps the pure `validateTierBrackets` bare-`Error` in `DomainError('TIER_SCHEDULE_INVALID', …)`; the engine throws are **left bare → stay 500** (real server faults, NOT 422). Contract: `ErrorEnvelopeDto` is registered via `extraModels` (in `main.ts` + `scripts/export-openapi.ts`) so the envelope is documented in `components.schemas` (per-endpoint `@ApiResponse` wiring still deferred — responses are `never`-typed). FE companion: `frontend/src/lib/query/unwrap.ts` reads `body.error.message`/`body.error.details`. **Reuse `DomainError` for any new client-fault domain rule** instead of returning a bare `Error` (→ 500) or coupling pure logic to Nest.
- **Sensitive-PII gating (built, HRM):** sensitive fields are **redacted in the query/response server-side**, gated on a permission — e.g. rep `payment_details` and document `file_url`s require **`hrm:edit`** (a plain `hrm:view` caller gets them nulled), computed from `user.permissions.has(permissionKey(...))`. Sensitive values are also kept **out of audit payloads**. Reuse this redaction pattern for other PII. **Rep-profile field ownership (confirmed 2026-11-11):** a rep may **request** name, phone, contact email, address and jacket/t-shirt size (`profile_change_requests`, approved by their reviewer, applied to the REP record with name+phone mirrored to the user); **rep code, partner code, status, hire/termination date, field manager, DOB, SIN, equipment and documents are HR-only** — the request DTO cannot even carry them (spec-locked). A rep reads their own profile via the token-scoped `/v1/account/rep-profile*` (no id param): SIN **masked, no self-reveal**; own documents openable, not uploadable. **Every rep response goes through `toRepView` (`hrm/reps.service.ts`)** — a new private rep column must be added to its `PII_FIELDS` list, and a value that must be read back (like the SIN) is encrypted with `common/crypto/field-cipher`, never stored in clear. **Banking (2026-11-12)** lives in `payment_details` with the account encrypted the same way; responses expose only the derived `banking` (account masked, HR reveal audited, the rep sees their own masked) and the ciphertext is stripped from every response — write banking only through the DTO's `banking` object, never a raw `payment_details` write. **Bank name, account holder + routing (2026-11-13):** `bank_name` (typed, else derived from the institution number via `rep-profile.logic#CANADIAN_BANKS`) and `account_holder` ride the same `banking` object; the routing numbers (electronic `0IIITTTTT`, cheque `TTTTT-III`) are **derived on read, never stored**. **ID holder details + Data accuracy (2026-11-13, migration `20261113200000`):** HR confirms `name_on_document` / `date_of_birth` / document number on an ID (the reader + MRZ only suggest them); the number is stored **encrypted** (`document_number_ciphertext`, field-cipher; 422 without `PII_ENCRYPTION_KEY`) with its last four, and **every document response goes through `toDocView`** (`rep-documents.service.ts`), which strips the ciphertext, exposes only `document_number_masked`, and nulls the identity details without `hrm:edit`. `GET /v1/reps/:id/data-accuracy` (`hrm:edit`) compares the profile with the latest live ID of each kind; matches are server-computed and a value missing on either side is never a mismatch. **ID dates are read, never trusted (2026-11-12):** for permits, PR cards, licences and passports, `DocumentReaderService` (Gemini, env-gated on `GEMINI_API_KEY`, optional `DOC_READER_MODEL`) returns issue/expiry dates + consistency checks (`id-document.logic.ts`: name match, date sanity, ICAO 9303 MRZ check digits) as SUGGESTIONS; nothing read is stored or logged, only the dates HR confirms are saved (upload or `PATCH …/documents/:docId`), and the UI never calls a document "verified". **Deleting a rep document is a 30-day soft delete (2026-11-12):** `rep_documents.deleted_at` puts it in "Recently deleted" (`hrm:delete`, Admin + SA; edit/replace stay `hrm:edit`); **every live read filters `deleted_at: null`** (list, file-url, read, edit, the rep's own view and the headshot in `AvatarService`), so a new query over `rep_documents` must too. Restore works until `purgeDueDate` (`rep-documents.logic.ts`, one 30-day constant); **Replace file** = new live row + the old one to the bin in one tx. `RepDocumentPurgeService` (daily 03:00 Winnipeg + once a minute after boot; `npm -w backend run documents:purge`, dry-run default, `PURGE_CONFIRM=yes` writes) removes the OBJECT first and the row only after; a refused object keeps its row for the next run. **A rep's photo shows wherever the rep is shown** (reps list/detail, leaderboard, manager roster, sales, pay-run lines, search): rep-shaped responses carry `photo_url` from `AvatarService.resolveReps` (latest headshot, one batch sign); `Avatar` falls back to initials when a link fails. **Profile photos (2026-11-12) are uploaded, never linked:** a rep's photo is their latest HR headshot; anyone else uploads via `POST /v1/files` purpose `avatar` (JPG/PNG, claimed on the change request). `avatar_url` in every user response is a signed DISPLAY URL from `AvatarService` (`common/avatar/`) — never return the stored path, and never accept a link.
- **Sale lifecycle + Sale ID (built, Sales):** the **§16 state machine** is the authoritative pure model in `modules/sales/sale-status.logic.ts` (`assertTransition` → 409 on any invalid move); Sales owns create→entered, validate (entered→validated), delete (entered|validated→**soft** `status=deleted`); in_pay_run/paid/clawed_back are triggered by Pay Run/Clawback. The composite **Sale ID** is pure (`sale-id.logic.ts`: `sale_date[-mpu]-client`, duplicate → `-1/-2`, never blocked). Sales **produces activations only** — `sale_items` snapshot fields stay **NULL** until Pay Run (#5/#2). Reads/mutations are **scoped via `ScopeService`** in the query (rep=own/manager=roster/admin=all).
- **Pay Run composes, never reimplements (built, `modules/payrun/`):** finalize gathers a rep's validated sales → `mapToEngineProductType` (greenfield internet → `greenfield_internet`, #9) → **`CommissionConfigProvider.getEngineConfig`** (the rep rates + incentives) → **`CommissionEngineService`** — it never re-derives commission. Engine result (decimal.js) → Prisma `Decimal` via `.toFixed(2)` at the write boundary. Net = commission (in full) + expenses + incentives + bonus − clawbacks (clawbacks are 0 while hidden, #6). **No tiers, no holdback, no split (2026-11-13):** `pay_run_lines.commission` is the sum of the item rates; the full clawback deducts from net. The tier tables, holdback tables and every 70/30 / tier column were dropped by migration `20261113100000` after converting the prices then in force into rep rates; old demo runs were rewritten to the paid-in-full model. **Expenses & Clawbacks are injected seams** (`EXPENSE_TOTAL_PROVIDER`/`CLAWBACK_TOTAL_PROVIDER`, default zero) — those modules re-bind the token later without touching Pay Run.

---

## 6. The Commission Engine (isolated — get this right)

The most important piece. **Pure, deterministic, config-driven**, tested by direct instantiation.

- **No tiers and no 70/30 (client decision 2026-11-13).** Redwave: *"No more 70-30, calculate 100%. No tier
  system"*, then *"remove the 70/30 and tier stuff as a whole; we will do those items offline"*. Every sale
  item pays ONE flat rep rate (§3 #5) and the rep is paid in full. Tiers and splits are Redwave's manual,
  outside-the-system work from the exports — **never reintroduce them in code**.
- **Inputs:** a rep's activations for the period (product type, client, product, sale date) + the effective
  config (`EngineConfig`: `flatRates` / `flatRatesByClient` / `flatRatesByProduct` / `flatRatesByClientProduct`
  + incentives), built by `CommissionConfigProvider.getEngineConfig` (the Prisma.Decimal → decimal.js boundary).
- **Outputs:** per item `rateApplied` / `commissionBase` / `incentiveAmount` / `commissionPaid` (= rate +
  incentive, the snapshot a clawback recovers), plus `commissionTotal` / `incentiveTotal` / `totalEarned`.
- **Greenfield** (`greenfield_internet`) skips the product lookup and pays the greenfield rate (#9).
- **Incentives** stay separate from the rate and are paid in full; both modes are applied, threshold-relative:
  `per_activation` (bonus beyond `target_count`; null/0 = all) and `one_time` (one bonus at `target_count`,
  frozen onto the crossing activation).
- **Isolation:** imports only `decimal.js` + `@nestjs/common`; no Prisma, DB, HTTP or sibling module; no
  constructor deps; no clock. `engine.purity.spec.ts` enforces it (§14 rule 10).
- **Genesis rates** (`commission/genesis-rates.ts`, seeded): internet **$110**, greenfield internet **$100**,
  TV **$30**, Home Phone **$30**. Products and clients override them in Commission Config → Rep rates.
- **Fixtures** (`commission-engine.service.spec.ts`): 20 internet + 4 TV + 3 HP + 2 greenfield → **$2,610**;
  volume never changes a rate; most-specific rate wins; greenfield ignores the product rate; a missing rate
  throws; per-product clawback (TV −$30, with a $20 incentive −$50); both incentive modes.

---

## 7. Frontend & UX standards (enforced — not optional)

The product must feel **fast, polished, and purpose-built — never generic.**

- **No generic AI/template aesthetic.** Do **not** use the default framework palette, cookie-cutter card grids, or stock spacing. Use the project's **defined design system** (tokens, components, type scale, motion) — see the Frontend Design System doc. Never invent a one-off color, font size, or spacing value; use a token.
- **One design system, applied consistently.** Every screen uses the same components and tokens. Buttons, inputs, dropdowns, radios/checkboxes, file uploads, tables, modals, toasts, hero/header/footer — all come from the shared component library.
- **Performance:** fast first load; navigation feels instant; long lists virtualized + paginated; optimistic UI where safe; no layout shift.
- **Responsive:** clean from mobile width upward; the future mobile app shares the same API.
- **Accessible:** keyboard-navigable, sufficient contrast, labelled controls, focus states.
- **Nothing technical on screen (2026-12-23).** No raw JSON, internal ids (or id fragments), table/field keys, env-var names, build commits or developer notes in any user-visible text. History and the audit log show changes in words with ids as names (the audit read returns `names` + `record_label`, `audit-names.logic`); an unnamed record reads "Unknown rep" / "Not found". The only id a user ever sees is an 8-character **reference for support** on a server fault.
- **Copy style (2026-11-12): no em-dash (—) inside a sentence** in any user-visible text: UI, toasts, help text, error messages, emails, notifications, exported documents. Split into two sentences, or use a comma, colon or parentheses. The em-dash is reserved for an **empty value** in a table cell or field (`'—'`). Code comments and Swagger descriptions are exempt.
- **Every interactive element has all its states:** default, hover, focus, active, disabled, **loading, empty, error, success**. Nothing fails silently — every action shows feedback.
- **CRUD pattern:** list views have filtering, sorting, pagination, and clear row actions; forms validate inline with helpful messages; destructive actions confirm.
- **Data/analytics widgets** (dashboards, leaderboard) are readable at a glance: clear hierarchy, real units, no chartjunk.

If a design decision isn't covered by the design system, **stop and ask** rather than improvising a generic solution.

---

## 8. Workflow

- **Plan first.** Use Plan Mode to explore and produce a reviewed plan per module before writing code. Don't free-code a whole module unprompted.
- **Build order:** (1) Auth & RBAC → (2) Commission Engine against its fixtures → (3) Sales, Commission Config, Clients/Products, HRM → (4) Pay Run, Clawback, Expenses → (5) Billing, Documents, Import, Reporting. Frontend builds against the OpenAPI contract in parallel throughout.
- **Contract-first.** The OpenAPI spec changes **deliberately** and is reviewed; it is not a side effect of a code change. Regenerate the typed client when it changes.
- **Tests for money paths are mandatory**, not optional — Commission Engine, pay run, clawback. Use the §6 fixtures.
- **Migrations are versioned and ordered**; never hand-edit production schema.
- **Parallel-run** the pay run against the manual Excel process for 1–2 cycles before cutover.

---

## 9. Comment standard

Every business rule in code cites its source so future developers can trace it:

```ts
// One flat rep rate per item; greenfield pays the greenfield rate. — CLAUDE §3 #5/#9
// Clawback is a flat deduction from the pay-run total. — SRS CLAW-006
```

Each module file starts with a short header: its responsibility, its inputs/outputs, and the entities it owns. Prefer clear names over clever code in financial paths.

---

## 10. Common mistakes to avoid (this project specifically)

- ❌ Reintroducing tiers, a tally or a 70/30 split in code. → One flat rate per item, paid in full; Redwave does tiers/splits manually. (#5)
- ❌ Joining client billing rates with commission rates "to be efficient." → **Never.** (#3)
- ❌ Building 30/60-day clawback window logic. → The system does **no** date math; clawbacks are entered manually. (#4)
- ❌ Using `sale_date` vs `validation_date` vs `activation_date` interchangeably. → **`sale_date` governs.** Activation date is reference-only. (#7)
- ❌ Floating-point money. → Exact decimal only. (#1)
- ❌ Mutating a paid `sale_item` to "fix" it. → Snapshots are immutable; create a new record. (#2)
- ❌ Paying greenfield the internet product's rate. → Greenfield pays the greenfield rate. (#9)
- ❌ Enforcing access by hiding UI controls. → RBAC is **server-side**, scoped in the query. (§5)
- ❌ Shipping generic default-palette UI. → Use the defined design system; ask if uncovered. (§7)
- ❌ Writing a profile edit straight to the user record. → HR-field edits go through `profile_change_requests` review; only the theme preference applies instantly. (SRS §4.4)

---

## 11. Keeping this file current (read this)

This file is the project's **persistent memory**. Claude Code loads it at the start of **every** session — it is not a one-time prompt. There is no hidden memory between sessions beyond what is written in the repo (the code and these docs). So:

- **When a durable decision, convention, or invariant is established, record it here** (or in the relevant `docs/*.md`) — not only in chat. Chat is forgotten next session; this file is not.
- Examples worth recording: a new business rule confirmed by Redwave, a naming/folder convention, a resolved ambiguity, a gotcha discovered during the build, a change to the build order.
- After completing a meaningful piece of work, it is good practice to ask: *"does anything here need updating in CLAUDE.md?"* — and if so, update it in the same session.
- **Finishing a batch writes to TWO places, and the split is what keeps this file usable.** The
  **narrative** — what you built, why, the bug and its cause, the migration, how you verified,
  what you deferred — is a **new entry appended to `docs/build-log.md`**. Only the **rule a future
  session must follow** comes back here (§13 for frontend, §14 for backend domain rules), in a
  sentence or two. This file grew to 1,800 lines once by recording both; don't do it again.
- Keep it **lean**: record the rule, not the discussion. Point to `docs/*.md` for detail rather than pasting it in.
- A **stale** CLAUDE.md is worse than none — it misleads. If something here is no longer true, fix it immediately.
- When the three flagged items in **SRS §17** (greenfield-at-close, current-cycle cancellation) are confirmed by Redwave, record the confirmed rule here and remove the "proposed" caveat.

---

## 12. Deferred items (to revisit)

- **`roles.status` for soft-deactivation of roles.** AUTH-003 says the Super Admin can *deactivate* custom roles, but the data model has no status column on `roles`, so role removal is currently implemented as **delete-of-custom-only** (built-in roles blocked with `409`). Add a `roles.status` (active/inactive) field in a future migration and switch the "deactivate" path to a soft status change rather than a hard delete.
- **Dual-mode incentives in the Commission Engine (DONE — CONFIRMED).** Both modes are applied by the engine, threshold-relative: **`per_activation`** pays the bonus on each matching activation BEYOND `target_count` (null/0 = every activation — back-compatible) and **`one_time`** pays a single bonus once the rep reaches `target_count` matching activations (frozen onto the threshold-crossing activation). The enum value `target_based` was **renamed `one_time`** (Prisma `ALTER TYPE … RENAME VALUE` migration). Incentives apply in a period-level pass in `CommissionEngineService`, stay separate from the 70/30 base (#1), and freeze into the snapshot (#2). Fixtures cover both modes + the threshold boundary.
- ~~**Holdback-release timing**~~ (**REMOVED 2026-11-13** — no holdback; see §5 Pay Run). Was: The Super Admin sets a sticky **structured** rule via Commission Config: `release_rule` is `cycles:N` (release in the Nth pay period after the origin) or `days:N` (first period whose payday ≥ origin payday + N days); `next_cycle_after_30_days` is the `days:30` alias. A later change affects only future holds.
- **Back-dated / historical billing-rate loading (DONE — Import).** Clients & Products rejects a past `effective_from` (422) to protect closed periods; historical rates load through the **Import** module's `master_migration`+`clients` path (`billing-rate.handler.ts`, reconcile-gated, writes `client_billing_rate` directly, #10). The live POST still rejects back-dating.
- **`rate_kind ↔ product_id` pairing rules.** Only `rate_kind='product'` is required to carry a `product_id`; add-on kinds (tv_addon/hp_addon/spiff) may be client-wide (null product). **`bundle_bonus` is client-wide (never a `product_id`, 422 if given) and instead carries a `bundle_product_types` trigger set** (see the bundle-pricing entry below). Confirm with Redwave whether any add-on kind must (or must not) target a product.
- **Object-storage upload wiring (DONE — HRM rep documents; equipment has no file column).** Rep documents upload for real: `POST /v1/reps/{id}/documents` is multipart (PDF/image → `StorageService.upload('rep-docs', …)`, storing the object **path**; the `hrm:edit` redaction of `file_url` is preserved) + `GET /v1/reps/{id}/documents/{docId}/file-url` (`hrm:edit`, short-TTL signed URL). `RepEquipment` has **no file column** — if Redwave wants an equipment agreement/photo, add a column via migration then wire it the same way.
- **Rep profile (DONE — 2026-11, migration `20261111000000`).** `reps` gained DOB, phone, email, address, jacket/t-shirt size and an **encrypted SIN**; a rep detail page (`/admin/reps/:id`: Profile · Equipment · Documents) and an Add/Edit form now exist. PII is nulled without `hrm:edit` via the single `toRepView` serializer; the SIN reveal is audited. Rep documents (2026-11-12, migration `20261112100000`) take a fixed `doc_type` list (`rep-documents.logic.ts`), a JPG/PNG-only headshot (shown as the rep's avatar) and an optional `expires_on` for permits / PR card / licence / passport (flagged within 60 days). **Needs `PII_ENCRYPTION_KEY` on Render** (see `docs/security.md` §8).
- **Greenfield two-step at close (SALE-006/§17.2, PROPOSED).** Sales captures the confirmed flag as `sale.is_greenfield` + per-item `sale_item.counts_toward_tally` (`= internet && !is_greenfield`), set at entry and at validation. **Pay Run** must, at period close, map a greenfield internet activation to the flat **$100** rate (engine `productType=greenfield_internet`) when building engine inputs — Sales never runs the engine. Confirm the rule with Redwave.
- **Bulk-validation ↔ Import boundary (DONE — Import).** Sales implements **queue bulk-select** validation (`POST /v1/sales/bulk-validate`) and now exposes the tx-aware `SalesService.validateWithinTx`. The **client-report ingestion** (MPU matching, manual reconciliation, atomic commit) lives in the **Import** module (`client_report`+`sales`), which drives `validateWithinTx` inside its commit transaction. Real Excel/CSV parsing is still stubbed (rows fed).
- ~~**Holdback-release timing in Pay Run**~~ (**REMOVED 2026-11-13** — no holdback). Was: Finalize schedules each 30% hold via the pure `modules/payrun/holdback-release.logic.ts#resolveScheduledReleasePeriod`, which parses the sticky `cycles:N` / `days:N` rule (both modes, spec'd). At finalize a rep's pending **clawback sets off against the due release first** (records `holdback_ledger.clawback_applied`, lowers `amount_released`); only the remainder hits net — the clawback is recovered exactly once, net unchanged, books show the source. Same atomic/idempotent `$transaction` (#8).
- **Expense ↔ Pay Run seam (built, rebound; ITEM-FIRST).** `EXPENSE_TOTAL_PROVIDER` is bound to `ExpensePayrunProvider` (`modules/expenses/`); **read-only** (no finalize hook — unlike Clawback). It sums approved expense **ITEMS** directly by `{rep_id, pay_period_id, status:'approved'}` — each item's `pay_period_id` is derived from its **own `expense_date`** at create (EXP-009), so an approved item pays in the cycle of its date and Pay Run's finalize idempotency pays it **exactly once**. Pay Run finalize is **unchanged** (`expense-payrun.provider.spec` asserts the item-level where + no report join). Edge: an item **approved after** its period was already finalized is never auto-paid — needs manual re-assignment to an open period (no `paid_in_pay_run_id` column).
- **Clawback ↔ Pay Run seam (built, rebound).** `CLAWBACK_TOTAL_PROVIDER` is now bound to `ClawbackPayrunProvider` (`modules/clawback/`); finalize gained one hooked line `markApplied(rep, period, run, tx)` inside its transaction (atomic pending→applied + link). Two known edges: (a) a clawback entered *during* a finalize (admin-gated, rare) could be marked-but-not-deducted or vice-versa — acceptable now, revisit if concurrent entry becomes real; (b) a clawback for a rep with **no validated sales** in the period being run is not applied until their **next run that has a line** (it stays pending) — fine for active reps, but a terminated rep with a trailing clawback would never have it applied.
- **`pay_run_exports` table (PAY-010).** The data model has no pay-run export table, so the ADP export is currently generated, the run marked `exported`, and the **audit row is the stored record**. Add a `pay_run_exports` table (file_url/format/generated_by, like `expense_exports`) if the artifact must be persisted.
- **Expenses built (ITEM-FIRST; per-item approval).** `modules/expenses/` — the **expense item is the atomic unit**: `expense_items` gained `submitted_by`/`status`/`approved_by`/`approved_at`/`rep_id`/`pay_period_id` (derived from `expense_date`, EXP-009) and `expense_report_id` is **nullable** (the `expense_reports` table is kept for history/optional grouping; new items are report-less — migration `expense_items_item_first` backfills + applies with `migrate deploy`). Endpoints at **`/v1/expense-items`** (`ExpenseItemsController`): create one/**several** in a tx, paginated+scoped list (filters status/category/rep/client/period/date/search), per-item edit, **per-item + bulk review** (`/bulk-review`), delete. The **km log is pure** (`km.logic.ts`: single −30 / round −60, floor 0, `$0.45/km`); the km amount is **server-authoritative**. Approval is **per item** (submitted→approved/rejected/sent_back); **edit-gating** (EXP-007): pre-approval needs `expenses:edit` (Manager/Admin), **after approval only Super Admin**; delete (not-yet-approved) needs `expenses:delete` (Admin/SA). KM dedup is **one per (rep, expense_date)**. Receipt is **config-driven** (`expense_field_configs.requires_receipt`). Meal eligibility = approver judgement. Scoping reuses `ScopeService` (own = `submitted_by`, roster = `rep_id ∈ roster`, all). Seed grants: Admin gained `expenses:delete`.
- **Expense KM Maps + receipt storage (WIRED, env-gated, graceful).** **Distance:** `MapsService` (`GOOGLE_MAPS_API_KEY`) re-derives the authoritative route distance from the stops via the Directions API; falls back to the client `total_km` when no key / stub coords / error. **ROUND trips measure the CLOSED LOOP** (confirmed, SRS EXP-004): the first stop is appended as the final destination so the return drive is included — the rep enters only the outbound stops; an already-re-entered identical first/last stop is NOT double-appended (Decimal-equal coords). The FE map + auto-distance mirror the same rule (`km.ts#routeCoords`); the manual no-Maps fallback is unchanged (rep types the full driven distance); the −30/−60 deduction (`km.logic.ts`) is untouched — this is distance DERIVATION only. FE (`VITE_GOOGLE_MAPS_API_KEY`, `@react-google-maps/api`) does Places autocomplete + a route map + auto-distance, else manual entry. **Receipts (UNIFIED PIPELINE — see the §12 "Real file storage" entry):** receipts upload via `POST /v1/files` (purpose=receipt; in-browser image compression), the item stores the SERVER-GENERATED PATH (claim-validated), and viewing mints a 60s signed URL via `GET /v1/expense-items/{id}/receipt-url` — the legacy `/v1/expense-receipts` (long-lived URL on the row) is GONE. Maps never blocks the build/tests without keys; file endpoints 503 without the Supabase env.
- **Real file storage (DONE — unified pipeline; ORPHAN CLEANUP + export storage deferred).** **`POST /v1/files`** (`modules/files/`) is THE upload path for user files (receipts purpose=receipt, document originals purpose=document): JPEG/PNG/PDF ≤10 MB (422), **SERVER-generated path** `{purpose}s/yyyy/mm/uuid.ext` (pure `stored-files.logic.ts` — never client-supplied), bytes → the **PRIVATE** Supabase bucket via `StorageService.uploadObject`, metadata → **`stored_files`** (who/what/when + sha256; migration `20260613090000`), upload audited. **Claim validation** (`FilesService.claim`): a consumer may attach ONLY a path that exists + matches the purpose prefix + was uploaded by the caller (Admin/SA exempt; unknown/foreign → the SAME 422, no existence leak; document claims must be PDF). **Fail-safe:** Supabase env unset → `assertConfigured()` **503 "file storage not configured"** (envelope code `SERVICE_UNAVAILABLE`) — this pipeline never mints `local://` stubs (legacy flows — rep docs, e-sign copies, imports — keep their graceful fallback). **Downloads are per-domain** (no generic any-file endpoint): `GET /v1/expense-items/{id}/receipt-url` (item visibility → 60s signed URL; legacy stored http URLs pass through) + the existing documents/signature `…/file-url` endpoints; **issuance is audited** (`action:'download'`). **No new permission** (upload = authenticated; gates live at claim + download). FE: `lib/files/compressImage` (createImageBitmap → ≤2000px long edge → JPEG 0.8; PDFs pass through; HEIC decodes on iOS) + `lib/files/uploadStoredFile` (XHR progress, bearer+CSRF) + `FileUpload` per-file progress/error/retry/thumbnail (§6.3) + camera capture. **Deferred:** orphan-file cleanup job (an uploaded-but-never-claimed `stored_files` row + object lingers); server-side EXPORT artifacts (billing/expense exports) stay stubbed; Word→PDF conversion unchanged.
- **Scheduled jobs (2026-11-12): `@nestjs/schedule` is wired (`ScheduleModule.forRoot()` in `AppModule`).** The only job is the rep-document purge (see §5). Expense receipts, saved signatures and other stored files still have NO delete-to-storage path (deleting their record leaves the object), deliberately out of scope for now; reuse `StorageService.remove` + the purge pattern if Redwave wants them cleaned.
- **Expense km-rate config.** The km rate is the **constant `0.45 $/km`** (`km.logic.ts#DEFAULT_RATE_PER_KM`) — there is no rate-config table. If Redwave changes the rate or wants it effective-dated, add a config row + read it at submit (reuse the effective-dating pattern).
- **Configurable per-type FIELD schema (DONE — see the "Per-type expense fields + Alert/Warning" entry in `docs/build-log.md`); new CATEGORIES beyond the 7 enum values still deferred.** `expense_field_configs` now carries a config-driven **`fields[]`** per-type field schema + **`amount_soft_cap`** (SA-editable via `PATCH /v1/expense-field-configs/:key`); `expense_items.field_values` (jsonb) stores the captured values (metadata only, #1). But `expense_items.category` is still bound to the **`ExpenseCategory` enum** (km/meals/hotel/flight/rental/gas/other) — a **new category_key** (e.g. `parking`) is catalogue-only until an **enum migration** adds the value (the FIELD schema is fully dynamic; the CATEGORY set is not).
- **Expense export (FE file = real; server record = stub).** The FE generates the actual **CSV/Excel/PDF** client-side via the Batch-1 `ExportMenu`/`exportRows` (per-item rows or grouped daily/weekly/monthly buckets). The **server-recorded** `POST /v1/expense-exports` still writes an `expense_exports` row with a **stubbed `file_url`** (`s3://…`) — the server-side render + object-storage upload is still deferred (reuse `common/storage`).
- **2026 pay-period anchor/payday offset.** The seed generates a standard bi-weekly schedule (anchor Sunday `2026-01-04`, payday = close + 13d). Confirm the exact Redwave 2026 schedule + payday offset; adjust `pay-periods.seed-data.ts` if needed.
- **Billing built (read-only over sales × `client_billing_rates`; computes no commission).** `modules/billing/` — per client+period: **client statement** (one line per **sale** = customer/household, `products_summary` + `line_total`) and one-line **commission invoice**. **#3 is the law here**: priced **solely** from `client_billing_rates` (only `rate_kind='product'`, effective on each **sale_date** via the shared `selectEffectiveRate`, #7/#10) — **zero** path reads `commission_*`/engine; the pure `statement.logic.ts#buildStatement` is reused by the invoice so `total_commission` == statement `total_amount` (billing stream only). Asserted by `billing.no-commission.spec` (structural source scan + behavioral throw-on-touch Prisma mock + total equivalence). Confirmed rules: **invoice total = billing-stream statement total** (NOT rep payout); **missing rate → 422** (never silently under-bill); confirmed sales only (`validated|in_pay_run|paid`), excluding clawed-back sales **and** clawed-back items; **NO GST** (no tax field); **replace-in-place** regeneration per (client, period) in a txn (no `@@unique`, no silent dup). **No `ScopeService`** (per-client partner data, RBAC `billing:{view,create,export}`, Admin/Super Admin only). No seam, no migration, no Pay Run change.
- **Billing `bundle_bonus` pricing (DONE — Bundle-pricing track, migration `20260616000000`).** Add-on **products** (HP/TV/Protection Plan/Mesh/Speed-attach, entered as Products with per-product `rate_kind='product'` rates) are already billed. **`bundle_bonus` is now APPLIED to statement/invoice line totals** via a configurable trigger: `client_billing_rates.bundle_product_types String[]` (sorted; the product-type catalogue keys that must ALL be present on a sale). `billing-rates.service#create` validates a bundle carries **≥2 distinct active catalogue types + no `product_id`** (422 otherwise; non-bundle kinds must carry an empty set), and **keys the effective-dating scope by the trigger set** (`create`/`update`/`remove`/`groupByScope`) so DISTINCT bundles don't supersede each other. `StatementService.priceClientPeriod` loads the client's bundle rates, and for each sale whose `sale_item.product_type`s cover a bundle's trigger, appends a **synthetic `PricedItem`** `{product_id:null, name:"<A + B> bundle", rate}` (effective on `sale_date`, once per sale per bundle) → `buildStatement` sums it into the line/total in the **client's currency**, inside the frozen-FX `amount_cad` at issue (#12, automatic — no FX change). Reconciliation re-prices via the same path (consistent by construction). Still **client-bill only** (#3 — `billing.no-commission.spec` green; commission engine untouched). **Still deferred:** the add-on **KINDS** `tv_addon`/`hp_addon`/`spiff` remain unused/uncombined (no pinned combine rule; not in the grid) — if Redwave needs them, extend `priceClientPeriod` the same way.
- **Real billing export generation (DONE — Billing batch).** Statements/invoices/QuickBooks-CSV now render for real ON DEMAND (exceljs / pdf-lib / hand-rolled CSV) and stream from the FROZEN record; a `billing_exports` table records each artifact (+ Supabase upload when configured). Statements/invoices are also gapless-numbered + immutable now. See the "Billing — gapless numbering" entry in `docs/build-log.md`.
- **Documents & E-Signature built — REAL storage + in-system stamping (no e-sign vendor).** `modules/documents/` — upload (PDF via the unified **`POST /v1/files`** pipeline; the JSON create **claims** the stored path — see the §12 "Real file storage" entry) → share + **place fields** → sign (server **stamps** a per-signer copy) / decline / sign-upload → final all-signatures copy, with the overall status **derived** by the pure `document-status.logic.ts` (`deriveRequestStatus`/`deriveDocumentStatus`) + recomputed in a `$transaction` after every action (`status.recompute.ts` — UNCHANGED). **Share == signature request** (no shares table; DOC-002); recipients become the **visibility** set — a user sees only documents they own or are a recipient of, **Admin/Super Admin see all** (user-based `OR` in the query, NOT `ScopeService`). **Decline is terminal**. **RBAC maps to the real 6 actions**: upload + request = `documents:create`; reads + the `…/file-url` endpoints = `documents:view`; **sign / sign-upload / cancel + `/v1/signatures/{id}/file-url` carry NO permission** — authenticated + row-level (recipient / requester-owner-admin), per arch §6.10. Re-acting → 409. **Storage model (the law):** files (original, per-signer copy, final copy, saved-signature images, rep docs) live in Supabase by **object PATH**; bytes are served only via short-TTL signed URLs minted by the visibility-gated `…/file-url` endpoints — never public; `Document.original_file_url` is **set once, never mutated** (DOC-001/004). **Stamping** = `pdf-lib` (`stamp.service.ts` + the pure `stamp.logic.ts`: top-left-fraction → pdf-lib points, unit-tested) — loads the original, draws each field (signature/initial → image, date → signing date, text → typed value), uploads a NEW object; graceful no-op when storage is off. **PDF-only** at upload (non-PDF → 422; Word→PDF conversion deferred, §12). **New entities** (migration `20260610130000_documents_esign_real`): `signature_fields` (per request/recipient: type signature|initial|date|text, page, normalized x/y/w/h, value_text/value_image_path) + `user_signatures` (per-user saved reusable signature, method, is_default) + `signature_requests.completed_file_path`. **Saved signatures** = own-scoped `/v1/account/signatures` CRUD (no module permission). Signature events (request/sign/complete) emit via the **`NOTIFICATION_EMITTER` seam** (rebound by `NotificationsModule`). decline/sign time+IP in the **audit_log** (DOC-007). Seed unchanged (`documents:create` already on Manager + Sales Rep; **no new permission** — saved signatures + field placement + file-url all ride existing gates).
- **Data Import & Integration — REAL upload + parse + 8 targets + historical sales (stage → reconcile → commit; atomic + idempotent #8).** `modules/import/`. **Real file upload**: `POST /v1/imports` is **multipart** (xlsx/xls/csv/tsv) → `ParserService` (**exceljs** + **papaparse**) → `applyMapping` → `cleanMappedRow` (pure `clean.logic`: trim, **date→'YYYY-MM-DD'** by the cell's own day [no DST drift], **money→exact decimal string**, **codes UPPER-cased** [kills VF/Vf], missing→null) → classify → stage; the source file is stored via `StorageService.upload('imports')`. **Mapping is auto-suggested** from headers (pure `suggest-mapping.logic`) when no `field_mapping_id`; the `target-fields` registry (per `${source}:${import_type}`: field+type+aliases+required+dict) is the single source of truth for cleaning + suggestion + templates. **Mapping CRUD** (`/v1/import-mappings`, IMP-002) + **`POST /:id/remap`** (re-apply a mapping to the stored `raw_data`, no re-upload). **8 targets**: `client_report`+`sales` (bulk validation → `SalesService.validateWithinTx`); **`sales_entry`+`sales` (LIVE sales, IMP-013 — see below)**; `master_migration`+`clients`/`products`(+inline rate)/`billing_rates`(back-dated #10)/`reps`/`sales`(**historical**); `balance_migration`+`holdback`. Code-based classifiers + handlers (`handlers/master.handlers` + the re-keyed billing-rate/holdback) resolve client_code/rep_code/product_name → ids within the tx. **Commit** = the pure `reconcile-gate.logic#evaluateGate` (block any unmatched/duplicate/error; `balance_migration` reconciles to the operator `reconcile_total`, IMP-007) then ONE `prisma.$transaction` (throw → whole batch rolls back, stays `staged`); re-commit is a **no-op** (state-based). **Error report** `GET /:id/error-report` (CSV). RBAC per arch §6.11: create/view/edit + **commit = `import:approve`** (Admin/SA) — **no new permission** (mapping CRUD + remap + error-report ride existing). ImportModule imports StorageModule + SalesModule (one-directional).
- **LIVE sales bulk entry (IMP-013 — the 8th target; migration `20260621000000_import_live_sales`).** New `ImportSourceType` value **`sales_entry`** → pair **`sales_entry:sales`** → Kind `bulk_sales`. A new *source* (not type) because the pair must be unique — `pairingKind` and the FE `kindOf` both reverse-resolve by it, and both sales pairs were taken. **Creates REAL sales that DO reach the engine** (tier / pay run / clawback) — the opposite of `historical`. **ONE ROW = ONE SALE**: `product_types` is a comma-separated list so a bundle (and the mandatory internet base) fits one row, keeping the 1-row = 1-entity = 1-gate-unit model. Address columns are optional (blank → `'—'`). A `status` column of `validated` also runs the entered→validated transition at commit. **Drives `SalesService`, never reimplements it**: the new **`SalesService.createWithinTx(tx, dto, user, {importBatchId})`** mirrors `validateWithinTx` (tx first, no audit, no own `$transaction`), and the entry RULES (rep active + in scope, client active, products belong to the client, **SALE-001a internet base**, `countsTowardTally`, Sale ID) live in ONE private `resolveSaleCreate(db, …)` shared with the public `create`. **sale_code caveat:** the suffix count runs on `tx` so same-batch siblings are visible; the public `create` keeps its P2002 retry, but a retry is impossible inside a Postgres tx (a failed statement aborts it) so a genuine collision rolls the batch back. **Unresolvable client/rep/product classifies as `error`** (never creates master data), and **SALE-001a is pre-checked in the classifier** so a bad row is blocked by the gate instead of throwing mid-commit. **No commission is written at import** (snapshots stay NULL — Pay Run freezes them, #2/#5; spec-locked). **No new RBAC permission** (rides `import:create` / `import:approve`); the commit tx, `evaluateGate` and re-commit idempotency are unchanged. FE: a `KINDS` entry + a `templates.ts` `TemplateDef` (group `Sales`) + `KIND_TO_TEMPLATE` → the Excel/CSV download and the MappingEditor field list appear automatically.
- **Historical sales (CONFIRMED rule, IMP-012).** `master_migration`+`sales` → `sale.status='historical'` + `sale_items` with `counts_toward_tally=false`, commission snapshots **NULL** (#2: not a commission record), `historical_billed_amount` set (the source-file BILLED amount — a **billing-stream reference**, never commission, never joined to commission_*, #3), `import_batch_id` set (IMP-008). **Reference-only**: every rep-facing query already filters `CONFIRMED=[validated,in_pay_run,paid]` (or `'validated'`), so `historical` is **auto-excluded** from pay run / commission / tier / leaderboard / billing / clawback with NO filter change (a `dashboards.service.spec` locks it). The **Business dashboard ALONE blends it**: `business()`+`businessTrends()` add a separate historical `sale_items` pass into revenue (+Σ`historical_billed_amount`) + total_activations + by-product/by-client mix (current + prev), never into internet tally / greenfield / tier / payout. `SaleStatus` += `historical` (terminal, `sale-status.logic` `historical:[]`); migration `20260610140000_import_real_historical` (+ `historical_billed_amount`, `ImportType.billing_rates`, `sales.import_batch_id`).
- **Import deferrals (remaining).** **`mixed` import_type** unsupported. **Auto-creating referenced master data is DONE but migration-only** — `create_missing` on `master_migration + sales` (§14 rule 7, migration `20260625000000`); extending it to any other target is deliberately refused, so if Redwave ever wants it elsewhere that is a new decision, not a bug. **`clients.supplies_mpu_id` is stored but unread** — no-MPU matching falls back on its own per row, so the flag drives nothing; wire it up only if the UI should pre-empt asking for a column a partner never sends. **Saved mappings are managed (2026-12-27):** a mapping name is unique per source + client (case-insensitive, 409 with `details.existing_id`, which the batch's Column mapping card turns into "Replace it?"); the batch card can Update the mapping it was staged with; the import home lists them with Rename / Delete. Delete unlinks the batches first (`field_mapping_id` → null) in one tx, since the FK refused it. Mappings are stored per SOURCE, so the screen offers one only for import types whose template holds every field it maps (`mappings.logic`). **Templates are offered where the file is chosen (2026-12-12):** the upload step shows an EMPTY template (header row only, `downloadTemplate(def, fmt, { empty: true })`) for the selected type plus its required columns; the import home keeps the example version and the column guide. **A failed commit is explained in the commit window** (`import.logic#commitFailure`): the row and reason the server named, numbered fix steps, or the support reference of a server fault, never only a toast. **Commit re-checks every row before writing (2026-12-12):** `recheckBeforeCommit` re-runs the staging classifier against today's data for every master/config target (live sales and client-report validation excepted, their staging writes placeholders/matches); a row that would now fail, and any row a handler refuses at commit (`commit-error.logic#toRowFailure`, an unanticipated error gets a support reference), is saved as `match_status=error` WITH its reason outside the rolled-back transaction and answered as a 422 carrying `details.rows` + `remaining`, so the next commit imports the rest. A batch staged before a rule existed can therefore never reach the database unchecked. **A reps import UPDATES people already in the system (2026-12-12):** a row whose rep code or partner code matches an existing rep (in either column, case-insensitive) and whose name matches (folded) is `matched` to that rep; the review lists exactly what will change (`matching.logic#repUpdatePlan`, shared by review and commit: name, hire date, status, partner code; empty cells change nothing) and commit updates it. The rep code never changes (#11). Same code + different name, codes pointing at two reps, or two rows about one rep stay row errors. A rep's `external_code` alias is editable on the rep form (Partner code) as well as through the reps import. **Provenance is one-directional** for non-sales targets (clients/products/reps/rates/holdback) via `import_rows.matched_entity_id` (only **sales** carry `import_batch_id`). VF/RF/CTI templates are **sensible defaults** (`frontend/.../templates.ts`) — refine from a real file (import is mapping-driven, so any layout works). The **server-recorded** export render stays the only stub (FE templates are real, generated via `exportRows`). Excel parsing uses **exceljs** (not SheetJS `xlsx` — parse-side CVE avoidance, consistent with the export side).
- **Reporting & Dashboards built (read-layer; NO money recompute; leakage-scoped).** `modules/reporting/` — the final backend module: four role-scoped dashboards, a counts-only leaderboard, notifications, and a scoped read-only chatbot. **Every read is scoped server-side**: **rep** dashboard scopes to `user.repId` *directly* (null → 403 + audit — NOT `getRepScope`, which returns `roster` for a player-coach); **manager** uses `getRepScope` roster and **rejects a bare rep** (`scope.level==='self'` → 403); **business** is `@RequirePermission('reports','view')` + a service `if(!isSuperAdmin) 403+audit` (there is **no `business` action**); **admin** = `reports:view` + Admin/SA queues. **All money is READ** from `pay_run_lines`/`holdback_ledger`/`clawbacks`/`client_statements` (business net_margin = revenue − payout, a display subtraction — never recomputed, #1/#5); counts from `sales`/`sale_items`; tier-progress is a pure count→bracket lookup (`tier-progress.logic`, no rates). **Leaderboard** = company-wide ranked internet-activation **counts only** (no money field — asserted), visible to anyone with `reports:view` (Sales Rep seed gained `reports:view`). **Notifications** (`NotificationsModule`): `notify(event,user,…)` reads the global `NotificationEventSetting` (Super-Admin-set, **no per-user override**), creates in-app rows + stubbed `EMAIL_DISPATCHER`; best-effort (never breaks the triggering action); `GET /v1/notifications` is own-only; settings GET/PATCH gated `settings:{view,edit}` (Super Admin). **Chatbot** (`POST /v1/chatbot/query`, authenticated): the stubbed `LLM_PROVIDER` returns ONLY an allow-listed intent (no ids/SQL); tools take **only the AuthUser** + are entitlement-gated (`isToolAllowed`) → a rep can never retrieve another rep's/role's data regardless of prompt (proven by smoke). Seeded: 8 notification settings (`rate_change` in-app-only, RPT-010) + a `gemini` `ChatbotConfig` (`is_active=false`).
- **Reporting deferrals.** **Email/SMS dispatch stubbed** (`EMAIL_DISPATCHER` noop — real SMTP rebinds). **Gemini assistant (2026-11-16):** a function-calling agent (`chatbot/gemini-agent.ts`) over the scoped tools when `GEMINI_API_KEY` is set and the SA switches it on; otherwise `LLM_PROVIDER` = `StubLlmProvider`. **Sales targets (RPT-008) deferred** — leaderboard is pure counts (no target/progress column); no `SalesTarget` endpoints. **Materialized views deferred** — dashboards use Prisma `groupBy`/`count`/`aggregate`; the leaderboard counts a bounded period set in-app (raw GROUP BY / MV is the scale optimization). Other modules (Sales/Expenses/Pay Run) can call `NotificationsService.notify()` later for their events; only Documents signature events are wired now.
- **User-facing notification-preferences READ endpoint (deferred — surfaced by the Account UI).** AUTH-013 says every user can see (read-only) which notifications they receive, but the only channel-config endpoint is `GET /v1/notification-settings`, gated **`settings:view` (Super Admin)**. So the My Account → Notifications tab can only show the real list to a Super Admin; a non-SA gets a graceful "your administrator controls these" banner. Add a small authenticated, **own-scoped read** of the global event×channel settings (no per-user override — still SA-configured) so non-SA users can see their channels. No per-user override is intended (AUTH-013), just visibility.
- **Trend/period-aggregation dashboard endpoint (DONE — Dashboards overhaul + Reports hub).** `GET /v1/dashboards/business/trends?periods=N` (≤24, `reports:business`) powers the `BusinessTrends` charts on the Business dashboard AND the dedicated **`/reports/trends`** page (the hub card links it; the component gained an optional `periods` prop with a 6/12/24 depth selector).
- **On-demand report exports (DONE — RPT-015; SCHEDULING deferred).** `/reports/exports` + `features/reports/`: pick a type → scope → CSV/Excel/PDF → the data comes from EXISTING scope-enforced reads, the record is written FIRST (`POST /v1/report-exports`, no record → no file), then the shared `exportRows` generates the file client-side. Four types, each riding its EXISTING permission (**no new permission**), enforced PER TYPE in `modules/reporting/report-exports.service.ts` (a controller decorator can't vary by body; denial → 403 + audit): `business_summary`→`reports:business`, `leaderboard`→`reports:view` (counts only), `payrun_summary`→`payrun:export` (period's run lines), `expense_summary`→`expenses:export` (date range). The **`report_exports`** table (migration `20260611150000`) mirrors expense_exports (who/what/when + recorded `rep_scope` for the rep-scoped types) but stores the real client `filename` (no stub URL) and `report_type`/`format` as **validated Strings** (no enum migration per new type). `GET /v1/report-exports` = latest 50, own for non-admin / all for Admin+SA. **Scheduled/recurring exports are NOT built** — the hub card copy says "Generate and download reports" only.
- **User invite / password-reset flow (AUTH-002, DONE — Resend wired).** Real email via **Resend** (`common/email` `MailerService`, env-gated graceful; the notification `EMAIL_DISPATCHER` is rebound to it too). **Invite**: `CreateUserDto.password` is now optional — omitting it creates the user with `must_change_password` + emails a **set-password link** (`PasswordResetToken`, single-use, HASH-only, expiring). **Forgot** (`@Public POST /v1/auth/forgot-password`, non-enumerating) + **reset** (`@Public POST /v1/auth/reset-password`). **Admin-assisted** (`POST /v1/users/:id/reset-password`, `users:edit`): emails a reset link OR a forced-change temp password — the admin **never sees** the password. **Strength policy** (`auth/password-policy.ts`, ≥8 + upper+lower+digit) + **brute-force lockout** (`failed_login_attempts`/`locked_until`, default 5 attempts / 15 min). `must_change_password` rides login + `/me`; the FE forces a change. **No new permission** (invite/reset ride `users:create`/`users:edit`). DNS for `app.redwavemarketing.ca` is operator-set in Namecheap (records in `docs/external-services.md`). *Still open: a server-side actor self-check (block self-deactivate / self-role-removal) — the UI guards it but the server doesn't.*
- **KM map / geocoder (DONE — env-gated).** Wired: with `VITE_GOOGLE_MAPS_API_KEY` the FE captures real `lat`/`lng` via Places autocomplete + shows the route map + auto-derives the distance; with `GOOGLE_MAPS_API_KEY` the server re-derives the authoritative route distance via the Directions API. Graceful fallback (no key) = manual address + `total_km` (stops carry `lat`/`lng`=`'0'`, the server falls back to the typed total). The amount is always server-computed.
- **Expense item DELETE (DONE — per item).** `DELETE /v1/expense-items/{id}` (`expenses:delete`, scoped) removes a **not-yet-approved** item (approved items are preserved). The legacy `expense_reports`/`expense_exports` tables still have no delete endpoint. Real **server-side** export-file generation remains stubbed (the FE file export is real — see above).
- **Meeting-3 reconciliation + Wave 1 (DONE — docs commit `2f6bbd2`; see `docs/meeting-3-deltas.md`).** The 3rd-meeting deltas are reconciled into BRD/SRS/data-model/CLAUDE §3 (source of truth). **Wave 1 shipped** (additive, invariant-safe, no currency): (1) **internet-base rule (SALE-001a)** — a sale must include a tiered/greenfield product; standalone add-ons → 422 (`sales.service` + `SaleForm`); add-on flat rate may be **$0 (bill-only)** — already allowed. (2) **Clawback finder (CLAW-009)** — search Sale ID / customer / **address / rep name** + Rep/Address columns (`PaidSaleFinder`, client-side over the loaded clawable set; `/v1/search` also matches rep name). (3) **Personal / do-not-reimburse toggle (EXP-012)** — `expense_items.is_personal`; **excluded from the pay-run seam** (`ExpensePayrunProvider` `is_personal:false`) + the reimbursable grouped total; a "Personal" badge/column. (4) **Custom tags (EXP-002a)** — `expense_items.tags` jsonb `string[]` (client + channel); the grouped/searchable expense-TYPE picker is **deferred to the report-folder rework** (needs the expanded category model). (5) **Per-client, effective-dated km rate — REP stream (EXP-004)** — new `km_rate_config` table (two-stream #3: `rep` wired, `client_bill` stored for Wave 2); the km amount resolves the rep rate in force for the client on the item date (client-specific → global → **$0.45 default**), via pure `km-rate.logic#selectKmRate` + `KmRateService` (CRUD reuses `common/effective-dating`, back-date 422); admin at **`/admin/km-rates`** (**`km_rates:view`/`edit`** — its own RBAC module; originally `expenses:view`/`edit`, re-pointed in the RBAC-governance batch so km-rate management is grantable independently of Expenses). **3 additive migrations** (`20260614000000` is_personal, `20260614010000` tags, `20260614020000` km_rate_config) — operator runs `migrate deploy`. Verified LOCAL: 602 backend tests + build + contract regen green; FE build+lint+stylelint+tsc green. **Wave 2 (gated, NOT started):** per-client **currency + stored-FX** migration (§3 #12 blast-radius) with mandatory money-path tests; the **rate-grid data** for the 4 clients (VF/RF/CTI/VF Business — client-BILL, engine untouched #3) + `standard_addon` types (Wireless/Protection Plan/Mesh/Speed-attach) + configurable bundles; ~~split billing + the client expense billing document~~ (**DONE** — see the "Client expense billing document" entry in `docs/build-log.md`); ~~per-type field sets + Alert/Warning validation~~ (**DONE** — see the "Per-type expense fields + Alert/Warning" entry in `docs/build-log.md`). ~~The **expenses report-as-folder rework**~~ (**DONE** — see the "Report-as-folder expense rework" entry in `docs/build-log.md`; business week = **Mon–Sun**, migration `20260619000000`).
- **Currency / stored-FX money model (DONE — Wave-2 track 1, BACKEND-ONLY; migration `20260615000000`).** The money-model foundation for #12. New `currencies` catalogue (CAD/USD, admin-extensible, seeded in bootstrap) + `clients.currency` (FK, default CAD). The frozen stored-FX fieldset `{original_currency, fx_rate Decimal(18,8), fx_rate_date, amount_cad}` is on **`expense_items`** (frozen at APPROVAL) and **`client_statements` + `client_invoices`** (frozen at ISSUE); `amount`/`total_amount`/`total_commission` now hold the value in the record's currency. **FX source = shared `common/fx`** (`FxRateService` env-gated on `FX_RATE_SOURCE=bank_of_canada`, Bank of Canada Valet, no key, graceful null → manual; `FxModule` @Global; pure `convertToCad` = half-up via `common/money`). **Resolution at each capture = override → API → 422** (never guess; CAD → rate 1, no fetch): expense approval reads `ReviewDto.fx_rate`; billing issue reads `GenerateBillingDto.fx_rate`. **Roll-ups read `amount_cad`:** the pay-run seam (`ExpensePayrunProvider`) + **every consolidated-revenue/expense read on the business + trends dashboards** (`dashboards.service`) — a foreign expense reaches the pay run already CAD; rep pay stays **CAD-only** (commission_*/pay_run_lines/holdback/clawbacks unchanged). Billing renderers label the doc's currency + a CAD-equivalent line. Reconciliation unchanged (compares like-for-like in the client currency). **Backfill:** existing rows → `{CAD, 1, self}` (identity — provably unchanged). **INERT until a USD client exists** (rate-grid track). Verified LOCAL: **623 backend tests** (incl. the mandatory half-up `.xx5` boundary on BOTH approval + issue) + tsc + lint + contract regen green. Operator: `migrate deploy` (stacks on the 3 Wave-1 migrations) + re-seed bootstrap (adds currencies); optional `FX_RATE_SOURCE`. **FE deferred** to the rate-grid track (currency picker + FX-override UI, when there's a USD client to exercise). **Next tracks:** ~~rate-grid data (sets `CTI=USD`)~~ (done) → ~~split billing + `client_expense_documents`~~ (done) → ~~per-type fields + Alert/Warning~~ (done) → ~~report-folder rework~~ (done, §13). **Expense module = fully built.**
- **Rate-grid track — currency wiring + deferred currency FE (DONE — BE+FE; NO migration).** Brings the stored-FX model to life so a **USD client (CTI)** exercises the first real conversion. **Backend:** new tiny **`modules/currencies/`** — `GET /v1/currencies` (authenticated reference read, no permission, like `/v1/product-types`) + `CurrenciesService.assertSupported`. **`clients.currency` is now settable end-to-end** — `Create/UpdateClientDto` + service persist + `ClientResponse` carry it; a non-CAD code is validated (422 on unknown); **a currency CHANGE is BLOCKED once the client has an issued statement/invoice** (frozen billing history stays coherent, #12) — freely editable before. **Frontend** (`gen:api` regen first — the currency-track DTOs were stale in `schema.d.ts`): new shared **`features/currencies/useCurrencies`**; `ClientFormModal` billing-currency picker + `ClientDetailPage` display; **rate cards + `BillingRateFormModal` label the client's currency** (`money(amount, currency)` — a `USD 250.00` prefix for non-CAD, `$` default unchanged); **expense-form per-item currency picker** (`ExpenseItemRow` common-fields, **locked to CAD for km**); **approval FX-override** — `ReviewActions` opens an FX dialog for a FOREIGN item (`original_currency≠CAD` & `amount_cad==null`) collecting the rate + an approximate `amount_cad` preview, sent as `ReviewDto.fx_rate` (the server re-freezes authoritatively). **Bulk approve can't carry an override** → a foreign item relies on the FX source or is skipped (single-item path takes the manual rate). **Tests:** client-currency CRUD + the no-issued-statement guard; `GET /v1/currencies`; the first **source-driven** USD statement issue (`FxRateService→1.365` ⇒ `amount_cad 341.25`); business-dashboard CAD consolidation reads `amount_cad`. **632 backend tests** + FE build/lint/stylelint/tsc + contract regen green. **DATA-ENTRY is the operator's browser pass** (see `docs/rate-grid.md`): the 4 clients (CTI=USD) + products + billing rates + the new `standard_addon` types + the RF **$35 HP+TV `bundle_bonus`** row — all via existing admin UI, **no seed**. **Bundle APPLICATION to statement totals is now DONE** (see the "Billing `bundle_bonus` pricing" entry above — the RF $35 HP+TV row is priced into the line total once a sale has both). Get a client sign-off on the grid VALUES before entry.

### Open after the UAT batches (this session)
- ~~`prisma/seed/demo.ts` calls `documents.upload(dto, stubPdf, sa)`~~ (**FIXED** — the seed now registers the stub PDF through the real file pipeline, or as a metadata-only `stored_files` row when storage is off; `npm -w backend run typecheck` now covers `prisma/` + `scripts/` so the class of drift cannot recur. See the "UAT-file audit fixes" entry in `docs/build-log.md`.)
- ~~`mfa.service.spec.ts` is a flake~~ (**FIXED** — and the recorded cause was wrong: not a TOTP window, but Jest's **default 5 s** timeout [the jest config sets no `testTimeout`] against `enable()` bcrypt-hashing ten recovery codes at cost 10. Only the two tests that also verify against those hashes were slow enough to cross it, which is why it looked load-dependent. `jest.setTimeout(30_000)` in that spec; the real bcrypt cost stays under test. **If another spec starts failing only under a full parallel run, check its wall-clock against the 5 s default before assuming a race.**)
- ~~The sales export carries no Rep column~~ (**FIXED** — `SALE_INCLUDE` carries the rep and the list flattens `rep_external_code` / `rep_code` / `rep_name`, so the export has Agent ID + Agent Name.)
- **AI assistant privacy (2026-11-16).** With `GEMINI_API_KEY` set and the assistant switched on (`ChatbotSettingsCard`, `GET/PATCH /v1/chatbot/config`), the model calls scoped tools (`chatbot/ai-tools.ts`, each taking only the AuthUser) and the TOOL RESULTS (counts, statuses, the caller's own pay figures; never customer names or addresses) are sent to Google. Without a key it falls back to the keyword stub. Tell Redwave before enabling it.
- **Expense CATEGORIES are still enum-bound.** `expense_items.category` remains the `ExpenseCategory` enum (km/meals/hotel/flight/rental/gas/other); the per-type FIELD schema is fully dynamic but a new category key (e.g. `parking`) needs an enum migration. The new category GROUPING dimension inherits that ceiling.
- **The client expense document is outside the reconciliation tie-out.** `/v1/reconciliation/*` covers statements + pay runs only; a `CEXP-` document has no tie-out check.
- **Billing add-on kinds are now applied — except the ones with no rule.** `tv_addon` / `hp_addon` / `spiff` are live (add-on wins, product rate is the fallback). No combine rule was ever pinned for stacking several add-on kinds on one component, so only ONE rate fills each column; revisit if Redwave needs them to sum.
- **One folder per rep+week is enforced in the SERVICE, not the DB.** `create` resolves to the existing folder; there is no unique constraint (a null-rep folder and an admin creating on behalf both need to stay legal). A partial unique index on `(submitted_by, rep_id, week_start) WHERE rep_id IS NOT NULL` would harden it.

---

## 13. Frontend conventions (`frontend/`)

The design system and every shared primitive are **built**. Build screens on them; do **not**
reinvent them. Authoritative visual spec: `docs/design-system.md`. `npm run dev:frontend` → the
`/showcase` route renders every component in light + dark.

> **This section is the RULES. The per-batch history is `docs/build-log.md`** — 37 entries in
> build order recording what each batch established, why, which migration it needed, and how it
> was verified. Read the relevant entry there before reworking an area; it usually explains why
> the obvious simpler approach was already tried and rejected. Rules here win over anything
> there.

### 13.1 The foundation (never reinvent)

- **Tokens are the single source of truth.** `src/styles/theme.css` is the ONLY file with raw hex.
  Every component styles via `var(--token)` — never a hard-coded hex/px/font/radius/z-index.
  **stylelint enforces this** (`npm -w frontend run stylelint`). Theme switch = swap token values,
  zero component changes. If a design decision isn't covered by a token, **stop and ask** (§7).
- **Theme = `[data-theme]` on `<html>`.** `:root` (theme-independent) + `:root,[data-theme='light']`
  + `[data-theme='dark']`. Attribute selectors let a nested `<div data-theme>` re-root the cascade.
  `public/theme-boot.js` sets the attribute before first paint (no flash) — its storage key
  `redwave-theme` MUST match `ThemeProvider`, which owns Light/Dark/System and PATCHes
  `/v1/account/theme` when authenticated. The boot script is external because the SPA CSP is
  `script-src 'self'`.
- **Styling = CSS Modules** (`*.module.css`) per component. No Tailwind, no CSS-in-JS runtime.
- **a11y-heavy components use Radix unstyled primitives** (Dialog/Tabs/Toast/Select/Checkbox/Radio/
  Switch/Tooltip/Popover/DropdownMenu), styled 100% with tokens — focus-trap/ARIA/keyboard for
  free, no generic look. Simple components are hand-rolled. Icons: `lucide-react` only. Import
  from `@/components/ui` (barrel); layout from `components/layout/`.
- **Fonts: Figtree (UI) + JetBrains Mono (money/codes)** via `@fontsource` → `--font-sans` /
  `--font-mono`. Money and numerics use the `mono` class (`tabular-nums`) and are **right-aligned**.
- **Typed API client:** `openapi-fetch` over `npm -w frontend run gen:api` output
  (`src/api/generated/schema.d.ts` — never hand-edit; gitignored, see §2.5). **NO `baseUrl`** —
  generated path keys already include `/v1`, so a `/v1` baseUrl would double it. Bearer + CSRF are
  injected by the `onRequest` middleware.
- **Brand assets:** `Logo` (`variant full|mark`) and `LoadingSpinner` inline their SVG via `svgr`
  (`?react`). The logo "ink" is **`currentColor`** so it inherits each placement's text token; the
  orange is the constant token `--brand-orange`. **`src/assets/brand/`** = themeable in-app assets;
  **`public/`** = fixed-colour browser artifacts (favicon set, regenerate with
  `npm -w frontend run gen:icons`). `LoadingSpinner` is for **full-area waits only** — the route
  `Suspense` fallback and session boot. Everywhere else use `Skeleton`/`TableSkeleton`, the
  `Button` inline spinner, or the chatbot dots.

### 13.2 The screen playbook — copy this shape for every feature

The Sales cluster (`features/sales/`) is the reference implementation. Do not invent a second
pattern.

- **Feature folder shape:** `features/<name>/` = `<name>.types.ts` · `api/keys.ts` (query-key
  factory) · `api/use*.ts` · `components/` · `pages/` (one default export per route). Keep a
  module's code under its folder; cross-feature reads go through the typed client, never through
  another feature's internals. Shared-by-two-features UI gets **promoted to `components/ui/`**
  (that is how `EffectiveDatedTable` + `RateStatusBadge` moved out of `features/clients/` — so
  Commission has no code dependency on Clients and invariant #3 reads cleanly in the source).
- **Types ALIAS the generated schema** — `export type Sale = components['schemas']['SaleResponse']`.
  Never hand-write a response shape; derive enums from the contract too.
- **Freshness is global (2026-11-12).** `lib/query/queryClient.ts`'s `MutationCache` marks EVERY cached query stale after ANY successful mutation (on-screen ones refetch; signed file-URL queries excepted) and asks `AuthProvider` to quietly refresh `/me` (debounced; also every 45 min and on tab return after 5 min). Per-mutation invalidations are still welcome but are no longer the only line of defence. Stale queries refetch on window focus.
- **Server state = TanStack Query** over `unwrap<T>(api.GET(...))` (`lib/query/unwrap.ts`), which
  ok-checks and throws **`ApiError`** (carrying `details` from the error envelope). Query keys come
  from the factory; mutations `invalidateQueries` on success. Client config: `staleTime` 30s,
  `retry` 1, no refetch-on-focus.
- **Loading / empty / error = `<DataState>`**, which renders `TableSkeleton` / `TableError` (with
  retry) / `TableEmpty`. Errors → toast via `useApiErrorToast()`; success → an explicit
  `useToast()` by the caller. **Nothing fails silently** (§7).
- **Forms = react-hook-form + zod** (`zodResolver`) wired to `FormField`. Plain inputs use
  `register`; Radix controls use a `Controller`. Radix `Select` forbids an empty value — use a
  sentinel (`'__all__'`) mapped to `undefined`. Register optional fields with `defaultValue=""`:
  a control that mounts holding `undefined` will fail a `z.record(z.string(), z.string())` and
  surface as a bogus "Invalid input" on an untouched field.
- **Lists** use the server-side contract (13.4) via `useServerTable`; **filter state lives in the
  URL search params** so `/sales?status=entered` is a shareable link (sidebar presets are exactly
  that). Reset to page 1 on any filter/sort change.
- **Basic rules (2026-11-12) — every new screen inherits these; do not bypass them.** A form modal passes `dirty={formState.isDirty}` to `Modal` (or calls `useModalDirty` from a form rendered inside it) and wraps Cancel in `<ModalClose asChild>`, so closing with edits asks first; a modal whose form outlives it resets on open. A full-page form uses `lib/forms/useUnsavedChangesGuard` (call `allowLeave()` before the post-save redirect). A one-click destructive menu action goes through `useConfirm()`. A detail page renders `RecordNotFound` on a 404 (never a Retry). The browser tab title comes from the crumb registry automatically (`routes/crumbTitle.ts`). A session expiry lands on login with a message and returns to the same page.
- **Detail = a deep-linkable route** (`/sales/:id`), never a drawer. It fetches its own data and
  handles loading/error/not-found through `DataState`.
- **Breadcrumbs are global and route-driven. A NEW ROUTE MUST DECLARE CRUMB METADATA** in
  `routes/crumbs.ts` (label / entity kind / logical `parent` / optional permission). The router is
  flat, so hierarchy comes from `parent` pointers. Ad-hoc per-page breadcrumbs are **forbidden**;
  dev warns for a route with no entry.
- **Permission gating is CONVENIENCE ONLY — the server is the real gate (§5).** `useCan(perm)` /
  `<Can>` only hide UI. Call `useCan` **unconditionally** (rules of hooks), then combine with
  status: `const canValidate = status === 'entered' && canApprove`. Reads degrade gracefully when
  a permission is absent. A **403 renders `AccessDenied`**, a **404 a graceful not-found** — never
  a generic "failed to load".
- Feature routes are code-split via `React.lazy`.

### 13.3 Shared primitives — use these, don't rebuild them

`DataTable` (columns, server sort + pager, controlled selection, row/bulk actions, and a dedicated
**forbidden** state) · `RowActions` (inline buttons or kebab — see below) · `ConfirmDialog` (with **`requireTyped`** for irreversible/financial actions)
· `ExportMenu` + `exportRows` · `DatePicker` (value is always `'YYYY-MM-DD'`; **never** a native
`<input type=date>` — OS-locale bug) · `SelectWithOther` · `EffectiveDatedTable`
+ `RateStatusBadge` · `StatCard` (the KPI tile) · `Avatar` · `FileUpload` · `HistoryTab` (per-record
audit trail) · `SegmentedControl` · `MultiSelect` · `MoneyInput` · `SignaturePad` · `PrivateInput` · `PersonName` (photo + name for a person in any list) · `FilePreviewDialog` (a stored PDF/image in a large in-app window, Modal `size="xl"`; the caller passes `fetchUrl` and it mints a fresh signed URL per view and for "Open in new tab". **Any new place that opens a stored file uses it, never a bare `window.open`**; the pdf.js viewer lives in `components/pdf/`) · `EditableAvatar` + `PhotoEditorDialog` (photo: pen on hover → crop / zoom / rotate → a 512px JPEG; the caller decides whether to upload now or on Save).

- **A form holding SOMEONE ELSE's details (an admin entering a rep's phone, email, address or SIN) uses
  `PrivateInput`, not `Input`.** Chrome ignores `autocomplete="off"` on address-like fields and filled the
  admin's OWN saved contact details into a rep's profile; `PrivateInput` stays read-only until focused, so
  autofill skips it. Pass `autoComplete="off"` to that form's `Select`s too (best effort).

- **Row actions go through `RowActions`, never a hand-rolled kebab.** It takes the same `MenuEntry[]` as
  `DropdownMenu` and decides at RUNTIME: **≤2 actions on a desktop-width viewport render as real buttons**;
  more than that, or any narrower viewport, falls back to the kebab. Deciding from the actual item count
  (not per table) means a menu that grows past the threshold collapses back on its own instead of quietly
  overflowing the column. A table with a genuinely empty actions column may pass `maxInline={3}`; never
  more — past that the column starts driving the table's layout, which is what the kebab exists to prevent. **`iconOnly`** renders the inline actions as labelled icon buttons (native tooltip) and allows up to **4** inline; every item then needs an `icon` (rep documents use it: Open · Edit · Replace file · Delete).
- **Status badges are per-domain and not interchangeable.** `StatusPill` is **sale-only**; pay
  runs, periods, clawbacks, documents, expenses and rates each have their own badge component.
- **z-index ladder:** floating menus (dropdown/select/popover = 1300) sit **above** modal/drawer
  content (1200). Both portal to `<body>`, so z-index is what decides — a Select opened in a Modal
  rendered behind it before this was fixed.
- **Responsive shell** on the design-system breakpoints (`lib/useMediaQuery`): <640px off-canvas
  sidebar, 640–1024 icon rail, >1024 full. Verify new screens at 360px.
- **Long lists scroll inside their own pane.** `Table` takes `maxHeight` (threaded through
  `DataTable`, default `72vh`) so the page keeps a single scroller and the footer is never
  overlapped. Short lists stay under the cap and are unaffected; modal/embedded tables pass no
  `maxHeight`.
- **A drawer whose body is a multi-column money table uses `<Drawer size="wide">`** (760px token;
  default 420px). **Never borrow a page's layout class as a wrapper** — `payrun`'s `.summary` is an
  auto-fit KPI grid, and reusing it put the statement's heading and table side by side once the drawer
  widened. Give a stacked body its own flex-column class. **Layout changes need a browser look**, not
  just build/lint/test; the local app points at production, so say plainly when it wasn't seen.

### 13.4 The server-side list contract (arch §5.1)

List endpoints accept `?page=&limit=&sort=field:dir&search=` plus their filters and return
**`{ data, meta: { total, page, limit, pageCount } }`**. `page` is **1-based**; `limit` defaults to
20, **max 100**.

- Backend primitives live in `common/pagination/`: `PaginationQuery` (feature query DTOs extend
  it), `paginate.ts` (`toSkipTake` / `buildPage` / `resolveOrderBy`) and `PageMetaResponse`. A
  service builds `where` (preserving `ScopeService` scoping + filters + the `search` OR-filter),
  then `Promise.all([findMany, count])` → `buildPage`. **`resolveOrderBy`'s sort allowlist is the
  orderBy-injection guard** — always pass one.
- Each list gets a `*PageResponse` DTO and an index covering its filter/sort columns.
- **Ripple rule:** moving an endpoint to `{data,meta}` breaks every dropdown or finder that
  unwrapped it as an array. The fix is always the same — keep the array-returning hook but unwrap
  `.data` with a capped `limit` (100), and add a **separate** paginated hook for the management
  table.

### 13.5 Typed responses & the error envelope

- **Backend: one `*.response.ts` per module**, every field an explicit `@ApiProperty`.
  **Money/Decimal → `string` ALWAYS** (`@ApiProperty({ type: String })`, #1), including non-money
  decimals (pct, km). Nullable/enum/nested fields need an explicit `type`/`enum`/`type: () => Child`
  or swagger reflection degrades them to `Record<string, never>`. Free-form JSON uses
  `{ type: 'object', additionalProperties: true }`; a **known** shape is modelled as a real nested
  DTO, not a blob. Name them `<Entity>Response`.
- **`@ApiErrorResponses()` goes on the controller CLASS** (one line, cascades to every route) and
  attaches `ErrorEnvelopeDto` to 400/401/403/404/409/422. Success responses stay per-method.
- **Every error is normalized to `{ error: { code, message, details } }`** by the global
  `AllExceptionsFilter`. `DomainError` (framework-free, `common/errors`) → **422**; anything
  unrecognized → a **masked 500** with a correlation id. **Map a client-fault domain error at the
  service boundary**, never inside pure or mirrored logic — the engine's internal-invariant throws
  stay bare so they remain 500s.
- **Structured error payloads are a feature, not noise.** Billing's `unpriced[]`, expenses'
  `missing_km_rate[]` and the import gate survive into `details` — read them off `ApiError.details`
  and render an actionable banner that links to the fix (`UnpricedBanner`, `MissingKmRateBanner`),
  rather than burying a 422 in a toast.

### 13.6 Money on screen

- **The UI computes NO money.** Every amount is server-sourced. `lib/format/money.ts#money()` is
  pure string formatting; `sumMoney` totals in integer cents. Never `Number()` a money value except
  to plot a chart point (#1).
- Pay Run's waterfall, the statement's component columns and the clawback's snapshot fields are
  **presentation of server numbers** — the `+`/`−`/`=` glyphs do no arithmetic.
- **A negative net is shown** (danger colour, with its sign) — never hidden or floored to zero.
- **The leaderboard shows counts only, never money** (§5) — asserted at the source.

### 13.7 Charting

Recharts, **pinned to v3**, themed entirely through tokens. Series colours come from
`--chart-1..5` via `charts/chartTheme.ts` — never a hard-coded hex, so charts adapt to light/dark
for free. `ChartContainer` is the chrome; `ThemedBarChart` / `ThemedLineChart` /
`ThemedStackedAreaChart` + `ChartTooltip` / `SeriesTooltip` are the reusable marks. **Series are
labelled directly — no legend box.** Recharts v3's `dataKey` is a strict `TypedDataKey`, so chart
data is typed as an open `Record<string, string|number>` rather than a generic. Charts are
**lazy-loaded** with their page so the ~350 kB chunk never loads elsewhere.

### 13.8 Exports & generated files

- **`lib/export/exportFilename.ts` is THE naming convention** —
  `redwave-<source>[-<period>]-<generated>`. Pure and deterministic (the caller passes
  `generatedOn`, so it never reads a clock). **Every** client-generated file goes through it.
- `exportRows` / `ExportMenu` produce CSV (hand-rolled), Excel (**`write-excel-file`**) and PDF
  (`jspdf` + `jspdf-autotable`), **dynamically imported** so they load only on export. Print = the
  browser dialog plus a print stylesheet. `write-excel-file` v4 downloads **only** via
  **`.toFile(name)`** — the removed `{ fileName }` option fails silently, so never cast away its
  return type.
- **Server-rendered downloads need `exposedHeaders: ['Content-Disposition']` on CORS.** Without it
  the browser hides the header cross-origin and every file saves as `download (n)`. It only
  manifests in production, never through the dev proxy — keep the header when touching CORS.
  `lib/api/downloadFile` does the raw fetch + bearer + CSRF → blob.
- Excel/PDF chosen over SheetJS `xlsx` (parse-side CVEs) on both the render and the parse side
  (the backend parses with `exceljs`).

### 13.9 Auth, session and security (client side)

- **Access token in memory; the refresh token is an httpOnly, rotating, DB-backed cookie** with
  double-submit CSRF (`X-CSRF-Token` must match the readable `rw_csrf` cookie). It is never in
  `localStorage` and never in a JSON body. Replaying an old refresh secret is treated as **reuse →
  the session is revoked**.
- **Refresh is SILENT; only a DEFINITIVE 401/403 logs you out.** `doRefresh()` returns a
  discriminated result: 200 → new token; 401/403 → clear session + `expired`; **5xx/408/429/network
  throw → transient, session KEPT**. The 401 interceptor runs a single-flight refresh and retries
  the original request once. On boot a transient failure is retried (~4×2s) to ride a cold start.
  Clearing the session on any non-OK response is what caused the old "logged out within a minute"
  report — the JWT TTLs were never the problem. Multi-tab logout syncs via a `storage` event.
- Login is two-step when MFA is enrolled; `must_change_password` and `mfa_enrollment_required` ride
  `/me` and route the user to a forced-change / enrollment screen.

### 13.10 Domain laws the UI must not break

Each of these is enforced server-side too; the UI must not quietly reintroduce the thing the rule
forbids.

- **Billing prices nothing.** The billing feature reads only `/v1/statements`, `/v1/invoices`,
  `/v1/clients`, `/v1/billing-periods` — **zero** path touches `commission_*` or the engine (#3),
  and no commission amount ever appears on a statement. Totals are the server's. **NO GST.**
- **Clawback amounts are server-computed.** The entry form's amount is **blank by default** so the
  POST omits it and the backend derives it from the frozen snapshot; the snapshot components are
  shown read-only but **never summed** by the UI. `reported_date` is captured and labelled
  informational — **no window is computed anywhere** (#4).
- **Pay Run displays, never recomputes** (#5/#8). Finalize is a deliberate, explained confirm,
  disabled while in flight; once finalized the run is read-only.
- **Documents: signing is ROW-LEVEL, not a permission.** There is no `documents:sign`. Offer
  Sign/Decline only when the current user has a pending signature in a pending request; the server
  is the gate (403 / 409). The overall status is **server-derived** — display it, never recompute
  it. Decline is terminal.
- **The chatbot is a thin surface.** Its only network call is `POST /v1/chatbot/query`. It performs
  **no data access of its own** and enforces no scope — the backend's intent-only, entitlement-gated
  tools are the guarantee. Refusals arrive as normal 200s and render as ordinary bubbles.
- **Expenses are folder-first, ONE folder per stakeholder per week.** An item is created inside a
  report (folder) and the folder is submitted and reviewed as a unit; folder status is **derived**,
  never stored. A week is a single container: the key is **whose expenses these are** (the `rep_id`,
  or the `submitted_by` when there is no rep) — **never who created it**, or a rep's own folder and
  an admin's on-behalf folder for that same week coexist. Two partial unique indexes enforce it in
  the DB; a second create RESOLVES to the existing folder and returns `reused: true`, which the UI
  must report honestly rather than claiming it created one. The km amount is
  **server-authoritative** (client-side preview is indicative only). Validation **Alerts block
  save; Warnings never do**. Approval is approver judgement — validation does not gate it.
  **Whether an item needs a receipt or a description is per-category CONFIG**
  (`requires_receipt` / `requires_description`), never a category key hard-coded in the app — Meals
  ships with both relaxed. **Absent config means REQUIRED**, so a new category never silently stops
  asking, and relaxing either one never relaxes the **money**: a missing amount is still a blocking
  Alert and the soft cap still warns. A blank description displays as the category label.
  **The expense sheet is THE expense export (2026-12-27).** Ungrouped, the Expenses Export menu's CSV / Excel /
  PDF all call `POST /v1/expense-exports/workbook` with `format`. Excel and PDF are ONE sheet (no tabs): a band per
  week (Mon–Sun) → a band per person → one line per expense (mileage, meals by `meal_type` as Lunch / Dinner,
  hotel, gas, other; each amount in its own column, every other money column 0.00) → a person subtotal → a week
  total → a grand total. In Excel the totals are `SUBTOTAL(9, …)` formulas with the server totals cached, and
  outline groups (1 2 3) collapse to the totals. CSV is the same lines flat. Notes = the latest review note in the
  audit log. **A CAD item not yet approved uses its own amount** (no `amount_cad` until approval, and CAD needs no
  conversion); a foreign one reads 0.00 with "converted to CAD when approved". Grouped exports stay browser-built
  buckets; a caller without `expenses:export` keeps the browser-built item list. `POST
  /v1/expense-exports/receipts` = every receipt in one PDF (R1, R2... in the sheet's order, max 300). All take
  the list filters through `ExpensesService.filterWhere` (the screen's scope) and leave personal items out.
  Files are named `redwave-expense-sheet[-<from>_<to>]-<generated>`. Pure layout in `expense-workbook.logic.ts`
  (`buildLedger`), PDF in `expense-sheet.pdf.ts`. **A receipt link in a file goes to the app
  (`/expenses/:id?receipt=1`, built with `appLink`), never a signed storage URL**: it never expires and the
  reader must sign in, so the file leaks nothing.
- **Effective-dated config is APPEND-A-NEW-FUTURE-ROW** (#10). **Rates start on ANY date (2026-12-25)**: every rate form (billing, rep, product, product type, km) takes a plain `DatePicker` (today or later), not a pay period, because a commission report prices each sale by the rate in force on its own sale date. The UI shows a read-only
  current/pending/past table plus an "add rate" form; a future row supersedes the scope's pending
  row and bounds the current one **server-side**. Only **pending** rows may be edited or deleted.
  **The `status` comes from the server** — no client-side date math beyond a `todayIso()` default
  and a back-date guard the server re-enforces with 422.
- **The sales export shows the REP rate and reads no billing rate** (#3). A paid item shows its frozen
  snapshot; an unpaid live item (entered / validated / in pay run) shows the rate **in force on its sale
  date** (`estimated_rate`, resolved server-side by the engine's `rateInForce`, the pay run's own lookup,
  never stored), and the **Rate basis** column says `Paid` or `Estimated` (2026-11-15: Redwave does tiers
  and splits in Excel from this file). An item with no rate set stays **blank, never a zero**. A **Clawed back** column carries what clawbacks recovered from the sale (read from the clawback records), since the rate columns keep showing what was paid. Money columns
  are numbers in CSV/Excel (`ExportColumn.money`); detail columns are `pdf: false`. **Deleted sales are left
  out of an export** unless the status filter asks for them.
- **Every sales export is LOGGED before the file is built** (2026-11-11). The browser calls
  `POST /v1/sales/exports` (`sales:export`), which records who/when/format/filters/row count + EXACTLY which
  sales (`report_export_sales`) and returns the rows; the file is then built from those rows. Never export
  sales from `GET /v1/sales` directly — an unrecorded export breaks "only sales not exported before", which is
  **company-wide** (once anyone exported a sale it is no longer new). An export matching nothing logs nothing.

### 13.11 Where to read the history

`docs/build-log.md`, in build order. Jump by topic:

| Doing this | Build-log entry |
| --- | --- |
| Any new screen | *Screen patterns* · *Shared data primitives + the SERVER-SIDE list contract* |
| Typing a new endpoint | *Typed responses & the error envelope* |
| Effective-dated config UI | *Clients & Products* · *Commission Config* · *Per-client commission rates* |
| Anything money-facing | *Pay Run UI* · *Clawback UI* · *Billing & Statements UI* · *Billing — gapless numbering* · *Weekly client billing* · *Bundle-bonus pricing* · *Client expense billing document* |
| Expenses | *Expenses (ITEM-FIRST)* → *Per-type expense fields* → *Report-as-folder* → *Expense UAT batch* |
| Charts / dashboards | *Dashboards, charting & notifications* → *Dashboards & Reporting overhaul* |
| Notifications / broadcast | *Notifications overhaul + SA event management/broadcast* |
| Exports & generated files | *Export naming, the sales export shape* |
| Upload / preview / e-signature | *Documents & E-Signature UI* |
| Auth, sessions, MFA, CSRF | *Auth / session* → *Security hardening* |
| Admin surfaces & permission gating | *Account & Settings* · *Administration admin CRUD* · *RBAC governance* |
| Import wizard / templates | *Data Import & Integration UI* |
| Logo, favicon, loading states | *Brand assets & the `Logo` component* · *`LoadingSpinner`* |

### 13.12 Still deferred

**Combobox/autocomplete** and a full **date-range picker** (placeholders shipped; finder and
dropdown reads cap at 100 until a typeahead lands). Scheduled/recurring report exports. A
server-side field-schema editor for expense categories. Materialized views for dashboard
aggregation (bounded in-app `groupBy` today). See §12 for the backend deferrals.

---

## 14. Backend domain rules that aren't obvious from the code

Established across the build batches (the reasoning is in `docs/build-log.md`). Each of these, if
broken, produces a wrong document or wrong money, and none of them is apparent from reading the
surrounding code.

1. **Two calendars — never substitute one for the other.** `pay_periods` are **Sun–Sat,
   biweekly** and govern **rep pay** (a sale's period is derived from its `sale_date`, #7).
   `billing_periods` are **Mon–Sun, weekly**, sequentially numbered ("Bill 17"), and govern
   **client billing**. A bill therefore straddles two pay periods: a sale entered the Monday after
   a bill closes falls into the NEXT bill even though the pay period has not rolled. The expense
   **report folder** week is also Mon–Sun, but it is a *label only* — it never overrides an item's
   `pay_period_id`, which is derived from that item's own `expense_date`.

2. **Document numbers are gapless and minted exactly once, inside the issuing transaction.**
   `SequenceService.next(tx, key)` row-locks the `document_sequences` counter, so numbering is
   concurrency-safe and gapless. **Numbers are minted on ISSUE only — never on preview.**
   Statements, invoices and client expense documents are **append-only versions**: a correction
   issues a NEW numbered document and marks the prior one `superseded`; a number, total, line set
   or rendered file is **never** mutated. Replace-in-place is forbidden.

3. **Statement pricing composes, and never silently under-bills.** `line_total` is the exact sum
   of its components (internet · tv · hp · bundle · spiff · other) — spec-locked across many
   compositions. Every rate kind is applied: the client-wide add-on kinds (`tv_addon` / `hp_addon`)
   **win over** the product rate and never stack with it; `spiff` is bounded by its own effective
   window, which is **frozen onto the statement** so a re-render reproduces the same column header.
   A product priced by **no** kind at all is a **422 carrying `unpriced[]`** — never a zero and
   never a dropped line. Bundles are additive and optional: a missing bundle rate is simply not
   applied, not an error.
   **The billing data export (2026-11-30)**, `POST /v1/billing-exports` (`billing:export`), the `/billing` screen itself (statements moved to `/billing/statements`),
   prices ANY date range (one client or all) through the SAME `StatementService.priceClientWindow` as a
   statement, and numbers, freezes and stores nothing. It is the one place an unpriced product does not 422 (one
   missing rate must not block every client): it is listed per line (`missing_rates`) and per client
   (`unpriced`), shown in a banner and in the file, never silently zero.

4. **`customer_name` is DERIVED** from `customer_first_name` + `customer_last_name` in one helper,
   so the stored pair and the display name cannot drift. Sales entered before the split are split
   at generation time.

5. **Import resolves CELL VALUES through a vocabulary, not string equality.** Mapping normalises column
   names and cleaning normalises formats (dates/money/codes); `value-vocabulary.logic.ts` is the third
   layer that turns a human-written cell into a canonical key — `"Internet, TV"` → `internet,tv`,
   `"Home Phone"` → `home_phone`. It is **catalogue-driven**, so an SA-added product type resolves with no
   code change, and it **reports an unresolvable value rather than guessing** (`Fibre Optic` stays
   unknown). Resolution happens at CLASSIFY time and the canonical keys are written back into the staged
   row, so commit handlers never re-resolve. Never compare an imported cell to a catalogue key with `===`.

6. **A historical sale row is one HOUSEHOLD, and its billed amount is recorded once.**
   `master_migration:sales` takes `product_types` (possibly several) → one sale with N `sale_items`. The
   row's `billed_amount` goes on the **base item only** (catalogue behaviour `internet`/`greenfield`, else
   the first); the rest are NULL. It is **never divided** — splitting invents an attribution the source
   never stated and cannot round cleanly. This keeps `Σ historical_billed_amount` equal to the source
   file's own total, which is exactly what the Business dashboard sums (#1/#3).

7. **An import may create referenced master data only on the MIGRATION target, only by opt-in.**
   `create_missing` (persisted on the batch, because remap and a reconcile edit re-classify) turns a
   missing client / rep / product into a created placeholder on `master_migration + sales`. It is **422 on
   every other target** — above all live sales, where an invented rep or product would reach the pay run (#5). Three lines never move: an unresolvable **product TYPE** is still an error (the
   catalogue is SA-governed config, #10); a created product gets **no billing rate** (#3) and no money
   field; and the **preview lists exactly what will be created** before anything is staged.

8. **MPU ID is the PARTNER's identifier, and is optional everywhere.** It is a per-house id printed on the
   remittance file a program partner sends (CTI and VF supply it; **RF Now does not**, and neither do
   Redwave's own spreadsheets). Redwave never invents one. `sales.mpu_id` is nullable, the Sale ID uses it
   only "if provided", and a client report matches on it **where available** — a row without one falls back
   to customer name + address + date. That fallback **never auto-validates on a guess**: only an
   unambiguous strong candidate matches, and everything else is surfaced with its candidates for the
   operator, because validating the wrong sale pays the wrong rep. **A live sale is unique per client + MPU
   (2026-11-16):** the live-sales import classifies a repeat (against existing non-deleted sales or an earlier
   row of the same file) as `duplicate`, and `SalesService` create returns 409 naming the existing sale.
   Re-imported files had created a second, payable copy of each household. **Superseded 2026-11-16: a duplicate is FLAGGED, not refused.** Create (and the import `accept_duplicate` reconcile action, `import:approve`) stores the sale with `duplicate_of_sale_id` and notifies approvers (`duplicate_sale_flagged`); validate (single or bulk) refuses it with a 422 until `POST /v1/sales/:id/approve-duplicate` (`sales:approve`) clears the hold. A held duplicate therefore can never reach a pay run unapproved. **Widened 2026-11-28:** the flag also fires on the same street address + city or the same customer name for that client (pure `sales/sale-duplicate.logic.ts`, folds case/accents/street-type words; a one-word name or a blank street never matches), and `sales.duplicate_reason` (`mpu|address|name`) records why. Approve-duplicate now also VALIDATES the held sale in the same write.

9. **An import reads the file's shape; it does not demand one.** Product types may arrive as a list in one
   cell (`"Internet, TV"`) **or as one true/false column per type** — the layout Redwave's own files use.
   Detection of those columns is EXACT, so `"Internet Rate"` is never read as the internet flag, and an
   explicit list cell always wins over the flags. Reps resolve by `rep_code` **or** the optional
   `external_code` alias (`Redwave20`), so existing spreadsheets need no rewriting; `rep_code` remains the
   immutable, never-reused business key (#11). **Real files (2026-11-28, the VF/RF bills + the NLF sales-app "sold report"):** a one-cell address is split (`import/address.logic.ts`); a named plan (`product_name`: Product / Internet Speed) attaches THAT product, not the first of its type; "X Add-on" yes/no columns are type flags but a bare "Phone" never is; generic header words (name, type, product, unit…) never create a mapping on their own; a non-UTF-8 CSV is read as Windows-1252. A client may be named (workspace prefix) and a rep by full name, but **only an unambiguous match is accepted** and each name match is shown on the row (`import/party-resolve.logic.ts`); ambiguity is an error naming the candidates, because the wrong rep would be paid. **Every row issue is built with `import/issue-format.logic.ts`** and reads `<Column>: <problem, quoting the value>. <fix>.` (e.g. `Rep: "Abdul Malak" was not found among active reps. Add the rep, or use their rep code or partner code.`); never write a raw `client_code is required` again. The FE `IssueText` bolds the column. **An import never fails as a whole (2026-11-30).** Every live-sale row with data is imported (Naimur, same day): a missing or unknown rep / client goes on the seeded system **`UNASSIGNED`** rep / client (`common/placeholders`), a missing sale date becomes today and a missing customer "(no name)" (`salvage.logic#placeholdersFor`), and no internet is only a warning; the import alone passes `createWithinTx({ allowIncomplete })`, manual entry keeps every rule. **The Unassigned rep is never paid and never ranked** (excluded in `repsWithValidatedSales` + the leaderboard; a draft shows `sales_without_rep`) and both placeholders are hidden from lists and pickers. Everything else is salvaged by the pure `import/salvage.logic.ts`: unknown types, add-ons the client has no product for and an unknown plan are left off (default product used), unreadable optional cells are left empty, greenfield defaults to No, and each is a standard-format warning kept on the row AND on the sale (`sales.import_warnings`, cleared by `POST /v1/sales/:id/dismiss-import-warnings`). Commit is PARTIAL (`reconcile-gate.logic#planCommit`): usable rows apply, live duplicates come in HELD, the rest are marked `ignored` with their reason kept; only a file with nothing usable is refused. `file-summary.logic` gives the review its top banner (counts, missing columns with the names that work, what to set up first), and a draft commission report warns when sales in its window still carry import warnings (a dropped add-on would pay the rep short). A skipped row is fixed ON the review page: `POST /v1/imports/:id/rows/:rowId/import` (`import:approve`, committed batches only) re-checks one row against current data and imports it with the commit handler, or keeps the edits and returns the new reason; an imported row is refused (409). The rows table reads as plain columns per type (`rowColumns.ts`), imported sales link to the sale, and the error-report CSV lists skipped rows in re-importable columns with a `reason` column.

10. **The structural guard specs ARE the enforcement — never delete one to make a refactor pass.**
   `engine.purity.spec.ts` holds §6 (a source scan bans Prisma/DB/sibling imports and any clock or
   randomness; behavioural tests assert zero constructor deps and that neither the config nor the
   activation list is mutated). `billing.no-commission.spec.ts` holds #3 (source scan **plus** a
   throw-on-touch Prisma mock **plus** total equivalence). `folder-agnostic.spec.ts` holds the
   expense folder layer as pure grouping — no money read may reference `expense_report_id`. If one
   of these fails, an invariant broke: fix the code, not the spec.

11. **A table derived at finalize/issue needs a backfill for records that already exist.** Anything
   written only at a freeze event (e.g. `payroll_report_lines` at pay-run finalize) is empty for every
   run frozen before the table existed, so a feature that reads it ships broken on production history.
   Ship the backfill with the table, built **from the frozen snapshots only** (never a re-run of the
   engine, #2/#5), reconciled to the frozen totals and idempotent — the pattern is
   `PayRunService.backfillPayrollLines` + `npm -w backend run payroll:backfill` (dry-run default,
   `BACKFILL_CONFIRM=yes` writes). And read "is this finalized?" from the record's **status**, never from
   whether derived rows exist. **Any `$transaction` that loops per row needs an explicit `timeout`**
   (finalize and the backfill use `120_000`) — Prisma's 5 s default rolled back the first production
   backfill run.

12. **Rep rates have ONE editor** — Commission Config → Rep rates (`/v1/commission/flat-rates`): a rate per product type or per product, global or per client, effective-dated (#10). The tier schedule, per-product tier rates and base-prices endpoints are gone (2026-11-13).

13. **A sale is editable for 5 days, then frozen (2026-11-16).** The window runs from the Winnipeg day the sale was entered (`created_at`) through day 5 inclusive (`sale-edit.logic.ts`), only while the sale is `entered`/`validated`; the server returns `editable` + `edit_window_ends_on`, so the UI does no date math. An approver (`sales:edit`) edits directly (audited); a rep files a `sale_edit_requests` row (one pending per sale) that an approver approves (applied in one tx, window re-checked) or rejects. Client, sale date, MPU and rep are never editable; paid snapshots are never touched (#2). **One exception:** `POST /v1/sales/:id/complete-missing` (`sales:edit`, any day while entered/validated) sets ONLY what `missing_details` reports as missing: the rep away from Unassigned, the client + products away from the Unassigned client, the products/sale date/customer only with their import warning (`sale-missing.logic`). A new client or date re-mints the Sale ID.

14. **The leaderboard ranks on APPROVED counts and shows PENDING beside it (2026-11-16).** `approved_count` (validated/in_pay_run/paid) and `pending_count` (entered), counts only, never money (§5). **Week-based since 2026-11-28:** `GET /v1/leaderboard?range=week` (default, the Mon–Sun week in Winnipeg, `leaderboard-window.logic`) or `range=period`; the response carries `window {range, from, to}`. On screen accepted is BLUE (`--chart-1` / `--info`) and pending YELLOW (`--chart-4` / `--warning`); since auto-validate, pending = possible duplicates waiting for review.

15. **Manager validation is a Super Admin SWITCH (2026-12-25, migration `20261225000000`; supersedes the 2026-11-28 auto-validate below).** `sales_settings.require_manager_validation` (Administration → Sales validation, `PATCH /v1/sales-settings`, `settings:edit`; no row = ON) is read by `SalesService.create`: ON, a sale entered by hand is created `entered`, waits in Needs review, and the rep's field manager gets `sale_awaiting_validation` (not when they entered it). The live-sales IMPORT never asks the switch and keeps auto-validating. The built-in **Manager role has `sales:approve`** (roster-scoped: validate + set the sale type via `SaleTypeControl` on the sale page and in Needs review); `prisma:seed` re-applies built-in grants. A draft commission report shows `sales_awaiting_validation` (entered sales in its window/scope), because it pays validated sales only. OFF restores the rule below. **Original rule:** There is no per-sale validation step (App Review Feedback, 2026-11-28). `resolveSaleCreate` writes a clean sale as `validated` (`validated_by` = the submitter) for manual entry AND the live-sales import; only a flagged possible duplicate is created `entered` and waits in "Needs review" (`/sales?status=entered`). Pay Run is unchanged: it still claims `validated` sales by `sale_date` window (#7/#8). A client-report import now CONFIRMS sales (it matches entered + validated; an already-validated sale is a no-op, never a 409). The backlog from before the change is validated once by `npm -w backend run sales:auto-validate` (dry-run default, `AUTOVALIDATE_CONFIRM=yes` writes; held duplicates skipped). **Reps may export their own sales** (`sales:export` on Sales Rep): such an export is `report_exports.personal`, so it never makes a sale "not new" for the admin's company-wide "only new" export.


16. **Incentives are HIDDEN and pay nothing (App Review Feedback, 2026-11-28).** `CommissionConfigProvider` returns no incentives while `INCENTIVES_ENABLED = false` (commission-config.provider.ts), and the Commission config page no longer shows the section. The rows, the service and the engine's support are kept; re-enable by flipping the flag and restoring `<IncentivesSection />`, as with clawbacks (#6). Hiding the screen alone would have let an incentive nobody can see reach a pay run.

17. **Sale type replaces the greenfield switch (2026-12-23, migration `20261223000000`).** `sales.sale_type` (`SaleType` enum: regular [default, top of the dropdown] / greenfield / mdu / fttn / walleye / drop_permit). `is_greenfield` is DERIVED from it (`sale-type.logic#greenfieldOf`) and written in the same update by `SalesService.applySaleType`, so the pay run still reads only `is_greenfield` (#9) and only Greenfield changes money; the other types are labels (list, detail, export, import `Sale type` column). The legacy `is_greenfield` boolean is still accepted everywhere (`resolveSaleType`: `sale_type` wins; false clears greenfield back to regular but never wipes MDU/FTTN...). Never write `is_greenfield` without `sale_type`.  

18. **The period calendars extend themselves (2026-12-25).** `PeriodExtensionService` (daily 02:30 Winnipeg + once after boot) APPENDS pay periods and billing weeks so a year ahead always exists (pure `payrun/period-extension.logic.ts`). It never moves or deletes a period, and if the shape in force no longer lines up with the last stored period it adds nothing and logs why; moving periods stays the guarded Regenerate on Period calendars. Only 2026 was ever seeded, which emptied every period picker on 25 Dec 2026.

19. **Export layouts: ONE in use per report, and an edit is a new version (2026-12-27).** Saving, editing (`PUT /v1/export-layouts/:id`) or activating (`POST …/:id/activate`) a layout switches off every other layout for the same report + client scope in one tx, so `resolve` never has to pick between two. An edit never rewrites the old row: it creates a new one and marks the old one `replaced_by_id` (hidden from the list), because an issued statement keeps the layout it was issued with (`export_layout_id`, read back by `resolveFrozen`, #2). **Delete (2026-12-28, migration `20261228100000_export_layout_delete`)** is `DELETE /v1/export-layouts/:id`: it sets `deleted_at` (never erases), so `list`/`resolve`/`activate` skip it while `resolveFrozen` still reads it; "stop using" moved to `POST …/:id/deactivate`. Every registry field carries a `group` (customer / rep / partner / sale / money / expense) the screen uses for Add all / Remove all, and a `notInDefault` field (the sales export's Street / City / Province / Postal code, under the one-cell `address`) is offered but left out of the default. A sales export under a SAVED layout (`layout_in_use`) prints all its columns on the PDF; the default keeps the detail columns off. Statement, payroll and SALES exports apply a layout (the sales file is browser-built: `POST /v1/sales/exports` returns the layout's `columns`, and `saleExportLayout#applySaleExportLayout` maps them onto the page's keyed columns, so a column added to the sales export needs a registry field with the same key); the registry's `applied` flag says which, and the admin screen offers only those, so nothing saved there is inert. A new report type joins the screen only once its export reads the layout.

20. **Rep contact is required; a sale may carry a GPS location (2026-12-27, migration `20261227100000_sale_gps_pc_id`).** `RepsService.requireContact`: a new rep needs a phone AND an email, an edit may leave an older rep's blank ones alone but never clear them, and a rep's own change request may not clear them. The reps IMPORT writes reps directly and does not enforce this. **Only the rep and HR admins see a rep's phone and email** (`hrm:edit`, Admin + SA by default; `account.service#seesRepContact`): rep responses already redact them (`toRepView`), and the profile-change review queue hides a contact change from a field manager (not listed, 403 on approve/reject, not notified via `reviewerUserIds({ contactChange })`) and nulls the phone/email on the requests a manager does review. `sales.gps_location` is an optional free-text field typed as given (coordinates or a map link, max 200), on entry and edit like the customer phone; never read from the device, because many sales are made over the phone (Permissions-Policy keeps `geolocation=()`). It is reference only and drives no logic. **`sales.pc_id` (PC ID / order number)** is required on a sale entered by hand (`SalesService.create`, 422), not on imports (`createWithinTx` never asks), searchable, editable but never cleared. **A sale's customer phone and email (`sales.customer_email`, 2026-12-28, migration `20261228000000_sale_customer_email`) are required on a sale entered by hand** (`SalesService.create`, 422; imports never ask; an edit may set or change them but never clear one, and an older sale without one can still be edited) **and seen only by admins and the sale's own rep** (`common/privacy/private-contact#seesPrivateContact` = SA or `hrm:edit`, the same gate as rep contact; 2026-12-28 the selling rep too, never a manager): `CustomerContactInterceptor` on `SalesController` + `SaleEditRequestsController` runs `redactCustomerContact(body, user.repId)` on EVERY sales response, leaving a sale / edit request whose `rep_id` is the caller's own rep untouched and nulling both elsewhere (adds `customer_phone_hidden` / `customer_email_hidden`, masks edit-request diffs); a new sales endpoint is covered automatically, a sales read added to ANOTHER module must apply `redactCustomerContact` itself. **A rep fixes a wrong phone or email through an edit request (5-day window like any field) that goes to ADMINS ONLY** (migration `20261228200000_sale_edit_request_contact`): `sale_edit_requests.touches_contact` is set at create, the field manager is not notified, the list filters it out in the query for a non-admin, and approve / reject / a direct edit touching it is 403 for a non-admin. Neither is searchable (a match would reveal a value the caller cannot see). Rep assets (iPad IMEI, ID card, car magnet) are `rep_equipment` rows (the Assets tab); the deposit is optional in the UI (blank = 0.00). **Assets work like rep documents (migration `20261227200000_rep_equipment_file_bin`):** one optional photo / PDF per asset (`file_path`, claimed from `POST /v1/files` purpose `asset`, never returned; responses carry `has_file`, opened via `GET /v1/equipment/:id/file-url` or the rep's own `/v1/account/rep-profile/equipment/:id/file-url`), editable details + Replace file (`PATCH /v1/equipment/:id`), and Delete to Recently deleted for 30 days (`hrm:delete`, restore `POST /v1/equipment/:id/restore`), purged by the same `RepDocumentPurgeService` run. Every live `rep_equipment` read filters `deleted_at: null`.