# Redwave build log — what each batch established

The per-batch record of how the frontend and its supporting endpoints were built, in **build
order (oldest first)**. Each entry is the note written when that batch shipped: what it built, the
decisions and their reasons, the bugs it fixed and why they happened, the migration it needs, and
how it was verified.

## How this relates to `CLAUDE.md`

| Read this | For |
| --- | --- |
| **`CLAUDE.md` §13** | The **durable conventions** — the rules you must follow when writing new code. That is the short, always-loaded file. |
| **This file** | The **history and rationale** — why a convention exists, what a batch changed, which migration it added, what it left deferred. |

`CLAUDE.md` is loaded into context at the start of every session; this file is not. So §13 holds
the rules, and this file holds the reasoning behind them. **When the two disagree, `CLAUDE.md`
wins** — it is maintained; entries here are a point-in-time record and are not rewritten when a
later batch supersedes them.

Read the relevant entry here **before** reworking an area: it usually explains why the obvious
simpler approach was already tried and rejected. Several entries record bugs whose causes are
genuinely non-obvious (the silent Excel export, the `download (5).xlsx` CORS header, the
premature-logout refresh, the double-scroll tables) — those are the most valuable pages here.

## Conventions inside an entry

- **"Verified LOCAL"** = the §2.5 verification gate was run and passed at that commit. It is a
  historical record, not a claim about the current tree.
- **"Operator: `migrate deploy`"** = that batch shipped a migration someone must apply. Migrations
  are cumulative and already listed under `backend/prisma/migrations/`.
- **"Browser pass"** = what a human still needed to check by eye (light/dark, live data, maps,
  real files). Where an entry says a visual pass was *not* done, it was not done at that time.
- **`#N`** refers to the numbered invariants in `CLAUDE.md` §3; **`§N`** to a `CLAUDE.md` section;
  `SALE-001a` / `EXP-014` / `BILL-012`-style ids to requirements in `docs/SRS.md`.

## Entries

1. Brand assets & the `Logo` component (built — real Redwave mark, tokenized + themed)
2. `LoadingSpinner` — the branded loading animation (built; visual-only)
3. Auth / session (built — login flow)
4. Screen patterns (built — Sales cluster is the reference; COPY these for every later screen)
5. Typed responses & the error envelope (built — Batch A #2; the contract now carries response schemas)
6. Dashboards, charting & notifications (built — reporting read-layer; reuses the Sales playbook)
7. Account & Settings (built — Session 1: My Account + Administration hub + profile-change-review)
8. Administration admin CRUD (built — Session 2: Users · Role builder · Notification-settings editor)
9. Expenses (built — ITEM-FIRST: DataTable list, multi-add, KM maps, real receipts, per-item bulk approval, grouped export)
10. Clients & Products + the EFFECTIVE-DATING UI (built — Admin Config Session 1; Commission Config = Session 2)
11. Commission Config + the TIER-BRACKET editor (built — Admin Config Session 2)
12. Pay Run UI (built — the money orchestrator's review-and-commit surface)
13. Clawback UI (built — enter a recovery against a paid/frozen item + list pending→applied)
14. Billing & Statements UI (built — generate + view the client statement & commission invoice per client·period)
15. Documents & E-Signature UI (built — REAL: PDF upload · preview · field placement · in-system signing · download)
16. Data Import & Integration UI (built — REAL upload → map → reconcile → commit wizard + templates)
17. Chatbot UI (built — the FINAL screen; a thin surface over the leak-proof, intent-only assistant)
18. Shared data primitives + the SERVER-SIDE list contract (built — adopt these on every new list/form)
19. Notifications overhaul + SA event management/broadcast + dead-tab fixes (built — Notifications batch)
20. Configurable product types · rate-card CRUD · client custom fields · commission CRUD (built — Config batch)
21. Dashboards & Reporting overhaul (built — Operations queues · Business KPIs · trends · scoped Manager/Rep · greenfield)
22. Holdback release rule · dual-mode incentives · password reset/invite + email · team management (built)
23. Security hardening — cookie/CSRF · helmet/CSP · MFA · sessions · Swagger lock · audit view · rate-limit · PII (built)
24. Billing — gapless numbering · immutability · reconciliation · QuickBooks (built — Billing batch)
25. Bundle-bonus pricing into statement/invoice totals (built — configurable trigger, client-bill only)
26. Client expense billing document — split billing (built — BILL-012 / EXP-014, migration `20260617000000`)
27. Per-type expense fields + Alert/Warning validation (built — EXP-002a / EXP-013, migration `20260618000000`)
28. Report-as-folder expense rework (built — EXP-001, Meeting 3, migration `20260619000000`; SAP Concur folder model)
29. RBAC governance for admin surfaces + system-wide double-scroll fix (built — NO migration; seed-only)
30. Per-client commission rates + the client price chart (built — review items 5/12/19; migration `20260622000000`)
31. Weekly client billing + the wide statement line (built — review items 4/7/8/9; migration `20260623000000`)
32. Export naming, the sales export shape, and sale-detail navigation (built — review items 6/10/11; NO migration)
33. Expense UAT batch — office origin · per-unit caps · one folder per week · category grouping (built — items 13-18; migration `20260624000000`)
34. Import — value vocabulary, multi-type rows, sheet/header detection, dry-run preview, opt-in create-missing (built — items from the UAT file; migration `20260625000000`)
35. Import — real-world file shapes: column-per-type products, rep aliases, no-MPU matching (built — migrations `20260626000000` + `20260627000000`)
36. Expenses — receipt + description relaxed per category, and inline row actions (built — migration `20260628000000`)
37. Expenses — one report folder per STAKEHOLDER per week, enforced by the database (built — migration `20260629000000`)

---

### Brand assets & the `Logo` component (built — real Redwave mark, tokenized + themed)
The real two-tone logo (orange wave + "Red" / black "wave marketing") replaced the placeholder "R" marks.
- **`Logo`** (`components/ui/Logo.tsx`, barrel-exported): inlines the SVG via **`svgr`** (`import … from
  '…svg?react'`; added `vite-plugin-svgr` with `svgrOptions:{svgo:false}` + the `vite-plugin-svgr/client`
  type ref in `vite-env.d.ts`). Props: `variant 'full'|'mark'`, `size 'sm'|'md'|'lg'` (heights 20/28/40px),
  `title`, `decorative`. Used in the **Sidebar** (`full`, `mark` when collapsed, `decorative`) and **Login**
  (`full`); **TopBar/AppShell carry no logo** (brand lives in the always-visible sidebar). In the showcase.
- **The dark-theme treatment (the design decision):** the logo "ink" (wordmark + lower wave) is
  **`currentColor`**, so it inherits each placement's text token — light on the navy sidebar (which is navy in
  BOTH themes via `--on-brand`), near-black/near-white on the theme-flipping login card (its `.brand` sets
  `color: var(--text-primary)`). The orange is the **constant** token **`--brand-orange: #ff6600`** (added to
  theme.css `:root`, like `--on-accent`; legible on white, navy, and dark). Two SVGs in
  `assets/brand/` (`redwave-logo.svg` full, `redwave-mark.svg` icon-only) are edited to be themeable: root
  `fill="currentColor"` (ink inherits) + orange paths `style="fill:var(--brand-orange)"` (no `<style>`/`<defs>`;
  svgo off keeps them). **No hard-coded hex anywhere but the brand SVGs + theme.css** (stylelint-clean).
- **Convention:** **`src/assets/brand/`** = themeable in-app brand assets (logo + mark variants; future client
  logos — VF/RF/CTI), consumed via `?react` + `Logo`. **`public/`** = static, fixed-colour browser/OS artifacts:
  `favicon.svg` (square, orange-only mark — reads on any tab bar) + the raster set (`favicon.ico`,
  `apple-touch-icon.png`, `icon-192/512.png`, `site.webmanifest`) **generated by `npm run gen:icons`**
  (`scripts/gen-icons.mjs`, via `@resvg/resvg-js` + `to-ico`; navy tile bg). `index.html` links them + sets
  `theme-color`. Re-run `gen:icons` if the mark changes. **Verified:** stylelint + build (svgr/tsc) + lint green.

### `LoadingSpinner` — the branded loading animation (built; visual-only)
The plain-text/placeholder loading states were replaced by the branded SMIL-animated SVG (`assets/brand/
loading.svg` — a hand + bouncing "LOADING" letters). **`components/ui/LoadingSpinner.tsx`** (barrel-exported):
inlined via svgr (`?react`, the `Logo` convention), props `size 'sm'|'md'|'lg'` (48/96/160px square) + `label`
(a11y, default "Loading", on a `role="status"` wrapper). **Theme-safe:** the gray `#444444` "LOADING" ink was
swapped to `currentColor`, driven by the wrapper's `color: var(--text-secondary)`, so it's legible on BOTH
themes; the blue hand keeps its own colours; the SMIL animation is preserved (svgo off). The art already reads
"LOADING", so callers add NO separate text label. **Used at the two genuine full-area spinner spots only:** the
route-level **Suspense fallback** (`routes/router.tsx`) and the **session boot** (`auth/SessionLoading.tsx`,
which also dropped its stale "R" placeholder + CSS spinner). **Deliberately left as purpose-built indicators:**
table/`Skeleton`/`TableSkeleton` (the `DataState` loading default), the `Button` inline spinner, and the
chatbot "thinking" dots — the big "LOADING" illustration would be wrong in those micro/skeleton contexts. In the
showcase. **Note:** the motion is SMIL, so `prefers-reduced-motion` doesn't gate it (a property of the asset).

### Auth / session (built — login flow)
Login, the session, protected routes, the convenience-only permission gate, and the server theme-sync
are wired (`frontend/src/auth/`, `pages/login/`). Verify: backend up + seeded, `npm -w frontend run dev`,
sign in as `superadmin@redwave.local` / `DevSuperAdmin!123`.

- **UI permission-gating is CONVENIENCE ONLY — the server is the real gate (§5).** `useAuth().permissions`
  (the `effective_permissions` from `/v1/auth/me`) drives routing + `useCan(perm)` / `<Can permission>`,
  which only hide/show UI. The backend RBAC guard rejects any unpermitted call with 403 + audit
  regardless of what the UI renders. Every `useCan`/`<Can>` carries this caveat in-code.
- **Token storage:** access token **in-memory** (`api/auth-store`); refresh token in **`localStorage`**
  (`redwave-refresh`) so a reload silently re-authenticates (`auth/session.ts`). Tradeoff accepted for an
  internal ERP. **`auth/session.ts`** owns: token storage, a **single-flight `refreshAccessToken`**,
  `clearSession`, and the `onSessionExpired` callback (how the non-React client signals React).
- **Refresh = SILENT; only a DEFINITIVE 401/403 logs you out (never a 5xx/network).** `doRefresh()` returns
  a discriminated `RefreshResult` (`{ok,token}` | `{ok:false, expired:true}` | `{ok:false, expired:false}`):
  refresh **200** → new access token, keep session; refresh **401/403** → `clearSession` + `expired:true`;
  refresh **5xx/408/429 or a network throw** → **transient, session KEPT** (`expired:false`). The `onResponse`
  401 interceptor (`api/client.ts`) runs a single-flight refresh and **retries the original request once**
  (raw `fetch`, excludes `/v1/auth/login|refresh|logout`, no loops); only `expired` calls `notifySessionExpired`
  → redirect to `/login`; a transient result **returns the original response without logging out**. On boot
  `AuthProvider` **retries a transient refresh** (~4×2s) to ride a Render cold start before giving up (and even
  then keeps the refresh token, so a later reload recovers). This fixed the "logged out within a minute" report
  — the cause was the old refresh clearing the session on any non-OK response, so a cold-start 503 nuked it; the
  JWT TTLs were fine (see §5 auth-stack note). `session.test.ts` (Vitest) covers 200/401/503/network. **Multi-tab**
  logout/expiry syncs via the `storage` event on the refresh key.
- **`AuthProvider`** (App.tsx order: `ThemeProvider › AuthProvider › QueryClientProvider › Tooltip › Toast
  › Router`) boots by restoring the session (refresh→`/me`, StrictMode-guarded), exposes
  `login`/`logout`/`setTheme`, and holds `{status, user, roles, permissions, isSuperAdmin}`; `logout` calls
  `queryClient.clear()` so the next session starts with no stale cache. **`RequireAuth`** is an element
  guard (loaders can't read context). Routes: `/login` (public) + protected `/` (home), `/showcase`, and
  the Sales cluster (`/sales`, `/sales/new`, `/sales/:id`).
- **Theme server-sync (loop closed):** on login the user's `theme_preference` from `/me` is applied
  locally; changing the theme while authed PATCHes `/v1/account/theme` (`useAuth().setTheme`, used by
  `ThemeToggle`); logged-out = local/System. No-flash boot preserved.
- **DONE (Security batch — see the §13 "Security hardening" subsection + `docs/security.md`):** the refresh
  token is now an **httpOnly, rotating, DB-backed cookie** (no longer in localStorage / the JSON body) with
  double-submit CSRF, `sid`-based immediate revocation, TOTP MFA, and active-session management. The
  password-reset flow is wired (AUTH-002). *(`@ApiResponse` typed responses are DONE, Batch A #2.)*

### Screen patterns (built — Sales cluster is the reference; COPY these for every later screen)
The Sales cluster (`frontend/src/features/sales/`) is the FIRST feature screen and sets the conventions.
Build new screens by copying its shape — don't invent a second pattern.

- **Feature-module folder shape:** `features/<name>/` = `sales.types.ts` (response types **aliased to the
  generated schema** + request DTOs re-exported from it — Batch A #2) · `api/keys.ts` (query-key factory) · `api/use*.ts`
  (queries + mutations + the list hook) · `components/` · `pages/` (one default-export per route). Keep a
  module's code under its folder; cross-module reads go through the typed client, not shared internals.
- **Server-state = TanStack Query** over the existing `openapi-fetch` `api`, via a thin
  **`unwrap<T>(api.GET(...))`** (`lib/query/unwrap.ts`) that ok-checks and casts (responses are
  `never`-typed — see below) and throws **`ApiError`** on failure. Query keys come from a **factory**
  (`salesKeys.list(filters)`); **mutations `invalidateQueries({ queryKey: salesKeys.all })` on success**.
  `queryClient` config: `staleTime 30s`, `retry 1`, no refetch-on-focus (`lib/query/queryClient.ts`).
- **Loading/empty/error = `<DataState>`** (`components/data/DataState.tsx`) wrapping the content — it
  renders the foundation `TableSkeleton`/`TableError`(with retry)/`TableEmpty` from `isLoading/isError/
  isEmpty`. **Errors → toast** via **`useApiErrorToast()`** (`lib/api/apiError.ts`): its handler is
  `(err) => void` so it drops straight into a mutation `onError` (extra RQ args ignored). Mutation
  success → an explicit `useToast()` call by the caller.
- **Forms = react-hook-form + zod** (`zodResolver`) wired to the foundation **`FormField`**: plain inputs
  use **`register`** (forwardRef `Input`/`Textarea`); Radix controls (`Select`/`MultiSelect`/`Checkbox`)
  use a **`Controller`**; `fieldState.error?.message` / `formState.errors.<f>?.message` → `FormField error`.
  Radix `Select` forbids an empty `value` — use a sentinel (`'__all__'`/`'__self__'`) mapped to `undefined`.
  See `SaleForm.tsx` (dependent client→products dropdown; live composite-ID preview).
- **List = server-side FILTERS + client-side sort/paginate**, isolated in one hook (`api/useSalesList.ts`,
  `PAGE_SIZE` 15). This is the **swap-seam**: when the backend adds list pagination, change only this hook.
  **Filter state lives in the URL search params** (page owns it via `useSearchParams`, passes
  `{filters, onChange}` to the filter bar) so a preset like `/sales?status=entered` is a shareable link
  (the sidebar "Validation" item IS that link). Bulk row-select → foundation `BulkActionBar`.
- **Detail = a deep-linkable route `/sales/:id`** (NOT a drawer) — `useParams` → a `*DetailView` that
  fetches + handles its own loading/error/not-found via `DataState`. This is the canonical detail pattern.
- **`useCan` + status gating is CONVENIENCE ONLY (§5).** Call `useCan(perm)` **unconditionally** (rules of
  hooks — never inside `&&` after a status check), then combine: e.g. `canValidate = status==='entered' &&
  useCanApprove`. The server re-authorizes every call; a hidden button is not security. Reads degrade
  gracefully when a permission is absent (e.g. the client column/dropdown only render with `clients:view`).
- **Sidebar routing:** items with a `to` render as `NavLink` (active via a `match(location)` predicate for
  query-param presets); screens not yet built stay disabled placeholders.
- **Breadcrumbs are GLOBAL + route-driven — NEW ROUTES MUST DECLARE CRUMB METADATA.** The shell renders ONE
  `RouteBreadcrumbs` trail (routes/RouteBreadcrumbs.tsx) on every authenticated screen from the registry in
  **`routes/crumbs.ts`** (label / dynamic entity kind / logical `parent` / optional permission per route
  path — the router is flat, so hierarchy comes from `parent` pointers; `withCrumbs` injects `handle.crumb`
  and WARNS in dev for a route without an entry). Adding a route = add its `crumbs.ts` entry; ad-hoc
  per-page breadcrumbs are FORBIDDEN (`PageHeader` no longer takes a `breadcrumbs` prop). Dynamic detail
  labels resolve via the page's OWN query hooks (same key → cache-shared, never a duplicate fetch;
  skeleton → truncated-id fallback in routes/crumbLabels.tsx); unpermitted ancestors render as text (§5).
- **Verified live** (seeded backend): full Sales write path 200/201 (create→`sale_date[-mpu]-client_code`,
  list+filters, get with derived pay period, greenfield toggle, single+bulk validate, soft-delete), 400 on
  a bad payload, and a **Sales-Rep token reads `/v1/clients` → 200** (the seed grant) with `/v1/sales`
  own-scoped. A rep create requires a Manager-role `field_manager_id`; the seed ships only a Super Admin
  (which has **no linked rep**, so it must create sales **on-behalf** with `rep_id`).
- **Backend follow-ups this surfaced:** (1) **`@ApiResponse` response DTOs** across modules so `gen:api`
  emits typed responses — **DONE (Batch A #2)**; every feature's `*.types.ts` now ALIASES the generated
  schema instead of hand-writing response shapes (see "Typed responses & the error envelope" below);
  (2) **server-side list pagination** for `/v1/sales` (returns a plain array today — hence the client-side
  seam) — still open, not blocking.

### Typed responses & the error envelope (built — Batch A #2; the contract now carries response schemas)
The OpenAPI contract used to declare request bodies but **no response schemas**, so `gen:api` emitted
`content?: never` and every feature **hand-wrote** its response types. Batch A #2 added `@ApiResponse`
response DTOs across **all ~22 controllers / ~65 endpoints**, regenerated the client, and re-pointed every
feature onto the generated types. Reuse these conventions for any new endpoint/feature.

- **Backend: one `*.response.ts` per module** (`modules/<m>/dto/*.response.ts`, ~50 DTO classes) — each
  field an explicit `@ApiProperty`. **Money/Decimal → `string` ALWAYS** (`@ApiProperty({ type: String })`;
  #1) — incl. non-money decimals (pct, km). Nullable/enum/nested fields carry an **explicit** `type`/`enum`/
  `type: () => Child` so swagger reflection never degrades them to `Record<string,never>`. **Free-form JSON
  blobs** (`payment_details`, import `raw_data`/`mapped_data`, `error_summary`, expense `scope_filters`) use
  `@ApiProperty({ type: 'object', additionalProperties: true })` (counts map →
  `additionalProperties: { type: 'number' }`); a KNOWN object shape (e.g. `proposed_changes`) is modeled as a
  real nested DTO, NOT a blob. Naming: `<Entity>Response` → `components['schemas']['<Entity>Response']`.
- **Error envelope is now per-endpoint.** `@ApiErrorResponses()` (`common/errors/api-error-responses.decorator.ts`,
  `applyDecorators`) attaches `ErrorEnvelopeDto` to 400/401/403/404/409/422 at the **controller-class level**
  (one line, cascades to every route) — closing the Batch A #1 gap. Success stays per-method
  (`@ApiOkResponse`/`@ApiCreatedResponse`, `isArray: true` for lists; `@ApiNoContentResponse` for 204).
- **Frontend: ALIAS, don't hand-write.** Every `features/*/*.types.ts` now does
  `export type Sale = components['schemas']['SaleResponse']` (type NAME kept → zero call-site churn). Enums
  derive from the contract (`SaleStatus = …['SaleResponse']['status']`). `unwrap<T>` keeps its cast signature
  (responses are now typed at the call site via the alias). **HRM has no frontend feature** → backend DTOs +
  annotations only, no re-point.
- **Request-quirk fixes (also Batch A #2):** `TierBracketDto.max_count` + import `rows`/`mapped_data` no longer
  regenerate as `Record<string,never>`, so the last hand-written request bodies + boundary casts were dropped.
  (Pre-existing `CreateRepDto`/`UpdateRepDto.payment_details` still regenerate as `Record<string,never>` — a
  REQUEST DTO with no frontend consumer; harmless, left as-is.)
- **Verified:** backend 61 suites/305 tests + lint green; `contract:export` (82 paths, +~50 schemas) →
  `gen:api` emits real response types (no field `Record<string,never>` regression); frontend build (tsc, the
  coupling guard) + lint green; live spot-checks across every module = **exact key parity** (money = string,
  nested shapes, JSON blobs, PII redaction, leaderboard money-free). **Deliberately NOT done:** per-endpoint
  `@ApiResponse` already covers success+errors, but a few action endpoints over-declare a field the runtime
  omits (e.g. Pay Run `setBonus` types the line WITH `rep`; the service returns it without — the UI only
  invalidates, never reads it) — acceptable, documented.

### Dashboards, charting & notifications (built — reporting read-layer; reuses the Sales playbook)
The four role-scoped dashboards, the counts-only leaderboard, and the notifications bell compose the
existing leak-proof Reporting endpoints. They REUSE the Sales playbook exactly; the ONE new pattern is
**charting**. Folders: `features/dashboards/` (+ `charts/`) and `features/notifications/`.

- **Charting = Recharts, themed via tokens (THE chart pattern).** Every series colour is a `var(--chart-N)`
  (`charts/chartTheme.ts` `CHART_SERIES`/`seriesColor`), NEVER a hard-coded hex — so charts adapt to
  light/dark for free. **`styles/theme.css` now defines `--chart-1..5` for BOTH themes** (the dark block
  lightens them; the light slate `--chart-5` is invisible on dark otherwise). `charts/ChartContainer.tsx`
  is the chrome shell (title + fixed-height body the recharts `ResponsiveContainer` fills);
  `charts/ThemedBarChart.tsx` is the reusable single-series bar (per-category colour via `<Cell>`, value
  printed on the bar, **series labelled directly — no legend box**, §3.4); `charts/ChartTooltip.tsx` is a
  token-styled tooltip replacing the library default. **Recharts is pinned to v3** — its `dataKey` is a
  strict `TypedDataKey`, so `ThemedBarChart` types `data` as an **open `Record<string,string|number>`**
  (NOT a generic `T`) so plain-string `categoryKey`/`valueKey` are accepted; charts are **lazy-loaded**
  with the dashboard pages so the ~350 kB recharts chunk never loads on other screens.
- **`StatCard` is a foundation component** (`components/ui/StatCard.tsx`, in the barrel): the design-system
  KPI tile (mono `--text-2xl` value + label + optional `Delta`/footnote). Use it for every KPI everywhere.
- **Money is display-only via `lib/format/money.ts`** — pure string grouping ("1234.5"→"$1,234.50"), **no
  float math** (#1). For charts, values are `Number()`-coerced ONLY to plot (never to compute money).
- **Role landing + nav.** `useAuth()` now exposes **`repId`** (from `/me`'s `rep_id`). The index route is
  `features/dashboards/pages/DashboardLanding.tsx` → `<Navigate>` by role: **SA→business · Admin→admin ·
  Manager→manager · linked rep→rep · else reports:view→leaderboard · else module-card home**. The Sidebar
  "Dashboards" group shows items per **access predicate** (Business=`isSuperAdmin`; Operations=admin/SA;
  Team=`reports:view`+admin/manager; My Dashboard=`!!repId`; Leaderboard=`reports:view`). All gating is
  convenience — the **server is the real gate (§5)**: each dashboard page treats a query **403** as a
  graceful `AccessDenied` (helper `isForbidden(error)` in `lib/api/apiError.ts`).
- **Business dashboard is SUPER ADMIN ONLY** (server-enforced); it has a pay-period selector
  (`usePayPeriods`, gated `payrun:view`). The endpoint returns single-period **scalars only**, so the chart
  is a single-period financial breakdown and a `<Banner>` states that **cross-period trend charts await a
  backend aggregation endpoint** (NOT faked by looping). **Leaderboard is counts-only** at the source — the
  UI renders rank/rep/activation_count with **no money column, ever** (smoke asserts no money key).
- **Notifications bell** (`features/notifications/NotificationsBell.tsx`, wired into `TopBar`): a Popover
  list of the caller's OWN notifications (own-scoped server-side); unread dot from `useNotifications({is_read:
  false})`; click an unread row → `PATCH /v1/notifications/{id}/read` → invalidate. **No mark-all** (no
  endpoint). Closes the in-app notification loop (signature events now surface here).
- **Verified live** (seeded backend): SA loads business/admin/manager/leaderboard/notifications/pay-periods
  (all 200, correct shapes), SA→`/v1/dashboards/rep` **403** (no linked rep → `AccessDenied`); the rep
  fixture confirms rep→business **403** (server-enforced) and rep→rep-dashboard/leaderboard **200**; the
  leaderboard JSON carries **no money key**. **Not done (needs a browser):** the light/dark visual pass of
  the charts.
- **Backend follow-up this surfaced:** a **period-aggregation/trend endpoint** for the business dashboard
  (so trend-over-time charts can be built). *(The `@ApiResponse` response-DTO follow-up is DONE — Batch A #2;
  all dashboard/leaderboard/notification responses now alias the generated schema.)*

### Account & Settings (built — Session 1: My Account + Administration hub + profile-change-review)
The personal "My Account" area + the profile-change-review workflow. Reuses the playbook exactly.
Folders: `features/account/` (the tabbed personal area) and `features/admin/` (the Administration area;
Session 1 = hub shell + review queue; Session 2 adds users/roles/notification-settings editors).

- **HR-edit is request-not-live-write (the law here, SRS AUTH-011, design-system §10.6).** The Profile tab
  reads `GET /v1/account/profile` (which carries **`change_pending` + `pending_request`** — NOT
  `useAuth().user`, which lacks the flag). Saving name/phone/avatar POSTs **only the changed fields** to
  `/v1/account/profile-change-requests` → toast "Submitted for review (not saved live)" → invalidate; the
  **live profile is unchanged** and a `PendingChangeBanner` shows the proposed values. While a change is
  pending the edit form is **disabled** (one request at a time). **Theme is the deliberate INSTANT
  exception** — the Preferences tab reuses the wired `<ThemeToggle/>` (`useAuth().setTheme` → instant +
  `PATCH /v1/account/theme`); the UI calls this out explicitly.
- **My Account = foundation `Tabs`** (`features/account/pages/AccountPage.tsx`): Profile · Security
  (change-password RHF+zod, `type="password"`, never echoed/logged) · **Signatures** (manage saved reusable
  e-signatures — draw/type/upload, set default, delete; own-scoped) · Preferences (theme) · Notifications
  (**read-only**). No permission gate — every user manages their own account.
- **Notifications tab degrades by design.** The only channel-config endpoint is `settings:view`-gated
  (Super Admin), so the tab shows the real event×channel list ONLY to an SA (`useCan('settings:view')` gates
  the fetch); everyone else gets a graceful "your administrator controls these" Banner. **There is no
  per-user override** (AUTH-013). A user-facing read endpoint is the §12 follow-up.
- **Profile-change-review queue** (`features/admin/pages/ProfileReviewPage.tsx`, `useCan('profile:approve')`
  + server-scoped): the queue (`GET /v1/profile-change-requests`) is **routed server-side** (SA=all,
  Admin=any rep, field-manager=own reps — AUTH-012); **the UI NEVER filters it**. Each `ReviewRequestCard`
  shows the subject + **current → proposed** per changed field (current from `subject`, proposed from
  `proposed_changes`) + **Approve** (applies to the live user) / **Reject** (confirm Modal → discards). 403 →
  `AccessDenied`.
- **Administration hub** (`features/admin/pages/AdminHomePage.tsx`): a card grid; each `AdminHubCard` is
  gated by reading `useAuth().permissions.has(perm)` (so the page can `.filter` without breaking
  rules-of-hooks — do NOT call `useCan` per item in a loop). Built card → a `Link`; unbuilt → a **"coming
  soon"** card (Users/Roles/Notification-settings = Session 2; Commission/Clients/Expense-categories = their
  own future screens). No admin permission at all → `AccessDenied`.
- **`Avatar` is a foundation component** (`components/ui/Avatar.tsx`, barrelled): initials circle +
  optional `avatar_url` image; `size sm|md|lg`. Used by the profile header + review queue (+ Session-2 user
  list). **Avatar file upload stays stubbed** — `avatar_url` is a text field in the edit-as-request form.
- **Nav:** Sidebar gained an **"Administration"** group ("Administration" `/admin` shown if the caller has
  any admin-card permission; "Profile reviews" `/admin/profile-review` shown with `profile:approve`) and an
  **"Account"** group ("My Account" `/account`, always). The TopBar user-menu "My Account" button now
  `navigate('/account')`.
- **Verified live** (seeded backend, `smoke.rep` fixture so SA creds stay pristine): **request → SA-approve
  → APPLIED** and **request → SA-reject → DISCARDED** (proving the live write is withheld until approval),
  the SA queue contains the rep's request (routing), change-password (wrong current → 400, change → 200,
  restore → 200), read-only notification-settings (200), and the instant theme PATCH (200). **Not done
  (needs a browser):** the light/dark visual pass.
- **Deferred to Session 2:** user management (list/create/edit/roles/deactivate), the role builder
  (module×action matrix; built-in roles `is_system` → rename/delete blocked 409, permissions editable), and
  the notification-settings **editor** (`PATCH /v1/notification-settings`). The read hook + types already
  live in `features/notifications/` for the editor to reuse.

### Administration admin CRUD (built — Session 2: Users · Role builder · Notification-settings editor)
Fills the three Session-1 "coming soon" hub cards. All in `features/admin/` (one administration feature);
the notification-settings WRITE lives in `features/notifications/` next to its read hook. Reuses the playbook.

- **User management** (`features/admin/pages/UsersPage.tsx`, `users:view`): a Table (Avatar, email, role
  Badges, status) + a create/edit **Modal** (`UserFormModal`, RHF+zod). **Create** generates a strong
  **temp password shown once** (`lib/password.generateTempPassword`, Web Crypto; copy + regenerate) → POSTs
  the required `password` (the backend has no invite/reset/must-change — see §12); the user changes it under
  My Account → Security. **Edit** has NO password field (no admin-set-password endpoint); it PATCHes
  name/phone/status and, if roles changed, `PUT /users/{id}/roles` (full replacement). **Soft-deactivate** =
  `PATCH {status:'inactive'}` (immediate revoke; never a hard delete) behind a confirm. **Self-guardrails**
  (the server has NO self-protection): you can't deactivate your own account or change your own roles/status.
- **Role builder** (`RolesPage` + `RoleEditorPage` at `/admin/roles[/new|/:id]`, `roles:view`/`edit`): list
  shows a **"Built-in" Badge** + permission/user counts; the editor is a **deep-linkable route** (the matrix
  is too big for a modal). **`PermissionMatrix`** = rows × 6 action columns (`view/create/edit/approve/
  delete/export`), a Checkbox per existing `(module,action)` permission keyed by **permission id** (empty
  cell where a module lacks an action), with **row + column "select-all"** (indeterminate when partial); the
  selected `Set<permissionId>` is owned by `RoleEditor`, the matrix computes the next set. Save = `PUT
  /roles/{id}/permissions` (+ `PATCH` name/description). **Built-in rules (reflect the backend exactly):**
  rename + delete are blocked (server 409; the UI disables them) but **permissions ARE editable** on built-in
  roles (with a warning) — **EXCEPT Super Admin, which the UI keeps fully read-only** (it holds all 90; the
  server has no self-protection, so neutering it would lock everyone out).
- **Notification-settings editor** (`NotificationSettingsPage`, `settings:view`; save `settings:edit`):
  **reuses `useNotificationSettings()`** (Session 1) for the read + `useSaveNotificationSettings()`
  (`features/notifications/api`) for the write. A per-event in-app/email **Switch** grid, **dirty-tracked**
  vs the loaded settings; "Save changes" PATCHes **only the changed rows**. No per-user override (global).
- **Wiring:** the AdminHomePage cards now link (`/admin/users`, `/admin/roles`, `/admin/notifications`); the
  Sidebar Administration group gained Users/Roles/Notifications NavLinks (each `show`-gated by its permission).
- **Verified live** (seeded backend, SA token, creates-then-cleans-up): user create + role-assign + edit +
  **deactivate → login 401 (immediate revoke)** + reactivate; `GET /modules`=15 + `/permissions`=90; create
  custom role + **edit permissions persists** (re-GET confirms); **built-in rename → 409, delete → 409**;
  custom role DELETE → 204 (cleanup); notification-settings toggle → 200 + restore. The test user is left
  **inactive** (no hard-delete endpoint exists). **Not done (needs a browser):** the light/dark visual pass
  (esp. the matrix). **§12 follow-ups recorded:** AUTH-002 invite/reset + a server-side self-protection check.

### Expenses (built — ITEM-FIRST: DataTable list, multi-add, KM maps, real receipts, per-item bulk approval, grouped export)
The daily expenses workflow, rebuilt item-first. `features/expenses/`. Reuses the playbook (DataTable +
`use{Feature}Table` + bulk + export). SRS §11; design-system §10.4. The **expense item is the unit** — no
weekly report in the UI.

- **Item-first API hooks.** `expenses.types.ts` aliases the generated schema (`ExpenseItem(Page)`,
  `BulkReviewResult`, `ReceiptUpload`). `api/useExpenseItems.ts` = `useExpenseItemsTable(filters)`
  (server page+sort, reset-on-filter), `useExpenseItem(id)`, `useAllExpenseItems`/`fetchAllExpenseItems`
  (export/grouped summary), `useFieldConfigs`, `useExpenseExports`. `api/useExpenseMutations.ts` =
  create-items / update / review / **bulk-review** / delete / export + **`useUploadReceipt`** (raw multipart
  fetch to `POST /v1/expense-receipts`, bearer from the session).
- **List = item DataTable** (`ExpenseItemsTable` on `ExpensesListPage`): server-paginated; filters in the URL
  (status/category/rep/client/date-range/search), **default = current pay cycle** (`payrun:view`). Columns:
  date · category (+ KM badge) · rep/client (gated) · description · status · amount (mono). Row kebab →
  View/Edit/Delete (edit-gating EXP-007; delete only pre-approval, `expenses:delete`). Approvers
  (`expenses:approve`) get row-select → a **bulk approve/reject/send-back** bar (`BulkReviewBar` →
  `/bulk-review`). `ExpenseApprovalsPage` is the same table fixed to `status=submitted`.
- **Add = multi-item** (`ExpenseForm`, RHF+zod+`useFieldArray`): "Add another item" captures several at once →
  `POST /v1/expense-items`; **edit = a single item** → PATCH. `ExpenseItemRow` picks a category →
  `KmItemFields` or `StandardItemFields`. Schema/builders in `components/expenseForm.schema.ts`
  (`buildItemsBody`/`buildItemBody`; km amount omitted).
- **KM amount is SERVER-AUTHORITATIVE; distance via Maps (env-gated).** `KmItemFields` branches on
  `maps.config#mapsEnabled` (`VITE_GOOGLE_MAPS_API_KEY`): with a key → `MapStops` (`@react-google-maps/api`
  Places autocomplete per stop → real lat/lng, a route `GoogleMap` + `DirectionsService` that **auto-derives
  `total_km`**); without → manual address + total-km entry (lat/lng `'0'`). The server re-derives the
  authoritative distance + always computes the amount; `km.ts#kmPreview` is the indicative-only preview.
- **Receipts upload for real** (`ReceiptField`): selecting a file → `useUploadReceipt` → stores the returned
  access-controlled URL; required per category (config-driven, client + server gate). Graceful when storage
  is unconfigured (server returns a reference).
- **Grouping + export (FE-6).** `ExpenseExportControls` = a grouping Select (none/daily/weekly/monthly;
  from/to = custom range) + the Batch-1 `ExportMenu` (per-item rows, or grouped period·count·total buckets) as
  CSV/Excel/PDF; `GroupedSummary` (StatCards) shows the bucket totals. `format.ts#groupItems` buckets via
  `sumMoney` (exact, #1). The server-recorded export (`ExportModal` → `POST /v1/expense-exports`) is kept for
  the per-rep KM-log client submission (stub `file_url`). `ExpenseStatusBadge` unchanged.
- **Nav/routes unchanged:** `/expenses[/new|/approvals|/:id|/:id/edit]` (Sidebar Expenses + Approvals).
  Removed the report-era files (`useExpenses`, `ExpenseReportsTable`, `ExpenseReviewCard`).
- **Verified LOCAL only** (tsc + build + lint + stylelint green). Operator applies `migrate deploy` + re-seeds
  bootstrap, and optionally sets `GOOGLE_MAPS_API_KEY`/`SUPABASE_*`/`VITE_GOOGLE_MAPS_API_KEY`. Light/dark +
  live-data + the map/upload visual pass needs a browser/running backend with the keys.

### Clients & Products + the EFFECTIVE-DATING UI (built — Admin Config Session 1; Commission Config = Session 2)
The deployment-setup config for the **billing stream** (what we charge partners). `features/clients/`. Fills
the "Clients & Products" hub card. Reuses the playbook + the admin list+detail-route shape. SRS §6; CLAUDE
#3 (keep billing rates SEPARATE from commission) + #10 (effective-dating).

- **#3 is structural here:** the feature reads ONLY `/v1/clients*` — **zero path touches `commission_*`**.
  Commission Config is a **separate feature** (Session 2), never one screen/hook joining the two streams.
- **EFFECTIVE-DATING UI = APPEND-NEW-FUTURE-ROW, never edit/delete (#10).** Billing rates have GET + POST
  only. The UI is a **read-only current/pending/past table** (`EffectiveDatedTable`, status badged via
  `RateStatusBadge` — both **domain-agnostic**, written for Session 2 to reuse on tiers/flats/holdback) +
  an **"Add rate" form** (`BillingRateFormModal`). Adding a **future-dated** rate **supersedes the scope's
  pending row + bounds the current** (server-side); the form states this. **The `status` comes from the
  server** (`'current'|'pending'|'past'`) — no client-side date math (just a `todayIso` default + a
  client-side back-date guard that the **server enforces with 422**). Existing rows are NEVER edited.
  `BillingRate.amount` is an exact-decimal string (`MoneyInput` in, `money()` out). The shared table takes
  `EffectiveColumn<T>[]` (caller's leading columns) + auto-renders effective_from/to + status.
- **Clients/Products CRUD = Modals** (`ClientFormModal`, `ProductFormModal`); billing rates live on the
  **client DETAIL route** `/admin/clients/:id` (header+edit · Products · BillingRatesPanel). **Soft-deactivate**
  = `PATCH {is_active:false}` (preserves history; never delete) behind a confirm; reactivate flips it back.
  **`product_type` is IMMUTABLE** — the edit form omits it (shows it read-only as a Badge); the backend
  **rejects** a `product_type` in `UpdateProductDto` with **400** (`forbidNonWhitelisted`) — stronger than
  ignoring. `rate_kind='product'` requires a product (server 422); add-on kinds (tv_addon/…) don't.
- **Nav:** AdminHomePage "Clients & Products" card now links `/admin/clients`; Sidebar Administration group
  gained a "Clients & Products" item (`clients:view`). Routes: `/admin/clients`, `/admin/clients/:id`.
- **Verified live** (seeded backend, SA token; clients/products/rates have no DELETE so they persist — the
  test client is soft-deactivated as cleanup): client create + **dup code → 409** + rename + deactivate/
  reactivate; product create + **product_type-immutable edit → 400** + deactivate; **effective-dating core:**
  rate@today → **current**, rate@+10d → **A bounded (→+9d) + B pending**, rate@+30d → **B superseded/gone, A
  current, C pending**, **back-date → 422**, **product-kind without product_id → 422**, tv_addon without
  product → 201; list rows carry `status`, `?status=current` filters. **Not done (needs a browser):** the
  light/dark visual pass (esp. the effective-dated table). **Session 2 (DONE):** Commission Config — see the
  next subsection.

### Commission Config + the TIER-BRACKET editor (built — Admin Config Session 2)
The deployment-setup config for the **rep-commission stream** (what we pay reps). `features/commission/`.
Fills the "Commission Config" hub card. Reuses the playbook + the promoted effective-dating UI. SRS §7;
CLAUDE #3 (keep commission SEPARATE from clients) + #5 (engine owns tiering; UI only stores) + #10
(effective-dating) + #1 (exact decimal). One scannable page `/admin/commission` (`commission:view`; 403 →
AccessDenied) of stacked Card sections; every Add/Set action gated `commission:edit` (server is the real gate).

- **PROMOTION:** `EffectiveDatedTable` + `RateStatusBadge` (+ the `RateStatus` type) were moved from
  `features/clients/components/` → **`components/ui/`** (barrel-exported) and Session-1 clients re-pointed to
  the barrel. So Commission imports them from the **foundation**, NOT from `features/clients` — there's no
  commission→clients code dependency and **#3 reads cleanly**. (Both features still build/lint/stylelint clean.)
- **#3 is structural here:** the feature's RATE reads are ONLY `/v1/commission/*` + `/v1/incentives`. The
  incentive scope picker's `/v1/clients` read (gated `clients:view`) is a **client reference** the backend
  validates `scope_client_id` against — **never a join of the two rate streams** (no path combines
  `commission_*` with `client_billing_rates`).
- **TIER-BRACKET editor (the custom piece — STORAGE + VALIDATION ONLY, #5).** `TierBracketEditor` is a
  `useFieldArray` of 4 brackets (default Schedule-C-v2 shape); each row = tier_number, min_count, max_count
  + an **"open top" Switch** that nulls max_count, rate (`MoneyInput`); add/remove rows. The pure
  `tiers.logic.ts#validateTierBrackets` is a **client-side MIRROR of the backend** `tier-schedule.logic.ts`
  (≥1 bracket · first min=0 · exactly one open and it's highest · max≥min · **contiguous: each min = prev
  max+1**). It runs live on `useWatch` and **blocks submit** (disabled button) while invalid, showing a
  Banner; a valid set renders a read-only range preview. **It never determines which tier a count falls in
  — the engine does that at runtime (#5).** Shared form types/mappers live in `tierForm.ts` (avoids a
  circular import between the editor + modal). **Batch A #2 fixed** the `TierBracketDto.max_count` swagger
  nullable quirk (explicit `type: Number, nullable: true`), so the generated `CreateTierScheduleDto` is now
  used directly — the hand-written `CreateTierScheduleBody` + boundary cast were **dropped**.
- **Effective-dating = APPEND-NEW-FUTURE-ROW (#10), reusing the shared table.** Tier schedules / flat rates /
  holdback split each render in `EffectiveDatedTable` (server `status`; a future-dated row supersedes the
  scope's pending + bounds the current; **back-date → 422**; closed rows never edited). `TierScheduleModal`,
  `FlatRateModal`, `HoldbackSplitModal` all show the supersession Banner + an `effective_from` ≥ `todayIso()`
  client guard (server re-enforces 422).
- **Flat rates** (`FlatRatesSection`/`FlatRateModal`): product_type Select offers **only greenfield_internet /
  tv / home_phone** (internet omitted — "internet is tiered; set it in the tier schedule"); the server still
  **422s internet** (proven). Amount `MoneyInput`/`money()`.
- **Holdback split** (`HoldbackSplitSection`/`HoldbackSplitModal`): advance_pct + holdback_pct as decimal
  fractions; a **live "Total = 100%" ✓/✗** computed with **exact integer basis points** (`pct.ts`
  `toBasisPoints`/`totalsToHundred` — no float, #1); submit blocked unless they sum to 10000 (server 422s ≠1).
- **Holdback-release** (`ReleaseSettingSection`): **PROPOSED (SRS §17), store-only & sticky** (NOT
  effective-dated) — a `ProposedChip` + an explicit "stored only; Pay Run/Redwave interprets which cycle the
  30% releases into" note; a free-text `release_rule` Set form pre-filled via RHF `values`. (§12.)
- **Incentives** (`IncentivesSection`/`IncentiveModal`): a Table (name · scope client/product · target ·
  window · amount via `money()` · status) with row actions Edit + End (status→ended) and a status filter.
  Create = **per_activation only**; `target_based` is shown but **DISABLED** with a `ProposedChip` + "deferred
  §12 — not engine-applied yet" note (and renders with a `ProposedChip` in the list). Scope client = **All /
  Specific → `useClients` picker** (the #3-safe reference); scope product type = static enum Select, optional.
  Edit = name/amount/status. The created-then-ended incentive persists (no delete endpoint).
- **Nav:** AdminHomePage "Commission Config" card links `/admin/commission`; Sidebar Administration group
  gained a "Commission Config" item (`SlidersHorizontal`, `commission:view`). Route: `/admin/commission`.
- **Verified live** (seeded backend, SA token; effective-dated configs have NO delete → valid future rows are
  written **value-identical** to Schedule C v2 at far-future dates, the release rule is **restored**, the
  incentive **ended** — SA creds untouched): **29/29 smoke checks pass** — seeded Schedule C v2 current
  (110/125/145/160, flats 100/30/30, split 0.70/0.30); a future VALID schedule → **bounds current + pending**,
  a later one **supersedes** the pending; **flat internet → 422**; **holdback 0.60+0.30 ≠1 → 422**; release
  set→read-back→restore; **per_activation → 201**; **target_based without target_count → 422**; **back-dated
  tier schedule → 422**. **Two backend findings (NOT this session's code; flagged):** (1) the API serializes
  Prisma `Decimal` as a **canonical string without trailing zeros** (`"160"`, `"0.7"`) — still a string (#1
  holds) and `money()` pads to 2dp, so display is correct; (2) **tier contiguity violations returned 500, not
  422 — FIXED (Batch A #1, global exception filter).** See "Global exception filter & error envelope" below:
  a global `AllExceptionsFilter` now normalizes every error to the contract envelope `{ error: { code, message,
  details } }`, and `tier-schedule.service` wraps the pure `validateTierBrackets` throw in a framework-free
  `DomainError` → **422 + code `TIER_SCHEDULE_INVALID`** (verified by smoke). **Not done (needs a browser):** the
  light/dark visual pass (esp. the bracket editor + the effective-dated tables).

### Pay Run UI (built — the money orchestrator's review-and-commit surface)
The UI for the Pay Run pipeline (SRS §9). `features/payrun/`. The backend does ALL money logic (engine,
70/30, holdback, snapshots, atomic+idempotent finalize); **this UI computes NOTHING** — every amount is
server-sourced and displayed via `money()` (exact-decimal, tabular-mono, right-aligned) / `sumMoney()`
(integer-cents totals, no float). Reuses the playbook exactly. Two pages under the Money nav group.

- **The line API carries the 7 payout components + net + the RECONCILIATION facts** (`lineData`):
  `commission_70` (70% advance), `holdback_release_30` (released), `incentive_total`, `expense_total`,
  `bonus_amount`/`bonus_note`, `clawback_total`, `net_payout`, **plus `gross_commission` (the 70/30 base),
  `amount_held` (THIS period's 30%), `tier_at_payment`, `internet_tally`, `rate_per_activation`** — all
  copied VERBATIM off the engine's `PeriodResult` at draft **and** finalize (migration
  `20260620000000_payrun_line_reconciliation`, 5 nullable cols; **no money is recomputed**, #1/#5; nullable
  only for pre-migration rows and a 0-tally tier/rate). **The invariant `gross === commission_70 +
  amount_held` holds exactly** (spec-locked, no lost cent), so a "the 70% looks wrong" report is decidable
  on screen: `$287` is 70% of a **$410** gross, not the assumed $420 — rate composition, not a split error.
  The drawer renders the full waterfall `gross − 30% held = 70% advance → + released + incentives +
  expenses + bonus − clawback = net`, above a basis line (`Tier N · tally internet @ rate`); the +/−/=
  glyphs are presentation only.
- **Period-level 30% view — `GET /v1/pay-runs/:id/holdback`** (`payrun:view`, `PayRunHoldbackSummaryResponse`):
  `held_this_period`, `held_release_period` (WHEN it releases), `releasing_this_period`,
  `clawback_setoff_this_period`, `outstanding_total`, `by_origin[]`. **Every total is server-computed** so the
  UI never aggregates the ledger (the reviewer's "no arithmetic in the component"). Reuses `scopeRepIds`, the
  pure `resolveScheduledReleasePeriod`, and the frozen `holdback_ledger`. On a **draft** the current hold +
  release period are a **projection** (`is_projection: true` — nothing hits the ledger until finalize);
  finalized figures are read from the ledger. FE: `HoldbackSummaryPanel` + a "Held this period (30%)" KPI.
- **Period list `/pay-runs`** (`payrun:view`): the pre-loaded 2026 schedule (`usePayPeriods`) **joined
  client-side** with the run headers (`usePayRuns`, latest run per period) to derive each row's run state —
  no run / draft / finalized / exported. Action by state: **no run → "Draft a run"** (`payrun:create`, POSTs
  then routes to the workspace); **draft → "Open draft"**; **finalized/exported → "View"**. `PeriodStatusBadge`
  (open/closed/paid) + `PayRunStatusBadge` (draft/finalized/exported) — **NOT `StatusPill` (sale-only)**.
- **Workspace `/pay-runs/:id`** (`usePayRun`): header + status badge + KPI `StatCard`s (reps, total advance,
  total net via `sumMoney`); a **"Draft — not finalized"** banner vs a **"Finalized — locked"** banner once
  committed. `PayRunLinesTable` = one row per rep (advance · released · incentives · expenses · bonus ·
  clawback · NET), money right-aligned mono, a totals row (`sumMoney`). **`NetPayoutCell` is the one place
  net is shown — a NEGATIVE net (clawbacks > commission) renders in danger colour with the sign, never
  hidden/floored.** Row kebab → "View breakdown" (+ "Set bonus" when draft+approver). The empty period shows
  a graceful "no validated sales" banner.
- **Drill-down** (`LineBreakdownDrawer`): the rep's component **waterfall** straight from the line (advance +
  released + expense + incentive + bonus − clawback = net — the +/−/= are presentation, no math) + that
  rep's **holdback ledger** rows (period labels joined from the schedule). **`HoldbackPanel`** = the same
  ledger run-wide (read-only).
- **Bonus** (`BonusModal`, `payrun:approve` + draft): `MoneyInput` decimal string + note → `useSetBonus`; the
  **server recomputes net**. **Finalize** (`FinalizeConfirmModal`, `payrun:approve` + draft): a deliberate,
  **explained** confirm (lists what it commits: freezes snapshots, sales→Paid, records/releases holdback,
  applies expenses/clawbacks, composes net; "cannot be undone"); the button is **disabled while in flight
  (no double-submit)**; on success the run is **locked/read-only** and finalize is no longer offered
  (re-finalize is a backend no-op). **Export** (`ExportModal`, `payrun:export` + finalized): csv/json →
  `useExportRun` → toast with `line_count`; the run shows **exported**. `useCan` is convenience — the **server
  is the real gate (§5)**; 403 → `AccessDenied`.
- **Nav/route:** the Sidebar **Money** group's "Pay Run" placeholder now links `/pay-runs` (`Wallet`,
  `payrun:view`). Routes: `/pay-runs`, `/pay-runs/:id`.
- **Verified live** (seeded backend, SA token; **a full end-to-end path now exists** — seed the $3,310 case
  via the Sales/HRM/Clients APIs, then draft/finalize here; created users/reps/clients persist, SA creds
  untouched): **25/25 smoke checks pass** — manager→rep→client+products→27-item sale + greenfield sale →
  bulk-validate → **draft: 70% advance = $2,317.00** (the $3,310 fixture) → **idempotent re-draft** → **bonus
  recomputes net (+$100 exactly)** → **finalize: status finalized, period → paid, sales → paid, holdback
  `amount_held` = $993.00, re-finalize no-op** → **export csv (run → exported)** → **empty period draft → 0
  lines** → **NEGATIVE net via the real clawback path** (claw back a paid $145 item, a tiny next-period sale
  → line `clawback_total` 145, `net_payout` < 0). **Not done (needs a browser):** the light/dark visual pass
  (esp. the line table, the breakdown drawer, and the finalize confirm).

### Clawback UI (built — enter a recovery against a paid/frozen item + list pending→applied)
The entry + list surface for cancellation recoveries (SRS §10). `features/clawback/`. The backend does the
clawback CALCULATION (the engine, off the frozen snapshot) and feeds the deduction into Pay Run; **this UI
computes no money and does no date math**. Reuses the playbook; two pages under the Money nav group.

- **The recovery AMOUNT is SERVER-SOURCED (#1/#6) — confirmed UX "blank = server computes".** The entry form's
  amount field is **BLANK by default** (`ClawbackEntryModal`): leaving it blank **omits `amount`** from the
  POST body so the backend defaults it to the engine's `computeClawbackAmount` (rate + incentive off the
  frozen snapshot). The snapshot **components** (`rate_applied`, `incentive_amount`) are shown **read-only**
  for transparency but the **UI never sums them**; a typed value only overrides. The created clawback's
  **server `amount`** is what the list/toast show. (No preview endpoint exists — this is the only invariant-
  pure way to "show the default.")
- **NO date math (#6):** `reported_date` is captured (default `todayIso()`) and **labelled informational** —
  "drives no logic; no window is computed or enforced." Nothing in the UI reads/computes a 30/60-day window.
- **Only PAID/frozen items clawable (#2):** the pure `clawback.logic.ts#isClawable` = `commission_paid != null
  && item_status != 'clawed_back'`. The snapshot is **never edited** — a clawback is a NEW record.
- **Per-item / no re-tier (#5):** the items panel + the entry modal **state** that a clawback recovers ONE
  item and does not touch the internet activation or re-tier the period.
- **Entry `/clawbacks/new`** (`clawback:create` + `sales:view` to search): a **paid-sale finder**
  (`PaidSaleFinder`) — the Sales API has **no text search**, so it fetches **paid + clawed_back** sales
  (`useSalesQuery` from the Sales feature; a sale flips to `clawed_back` when one item is recovered but its
  other paid items stay clawable) and filters CLIENT-side by Sale ID / customer; a "# clawable items" COUNT
  column. Select a sale → **`PaidItemsPanel`** shows its clawable items (frozen `rate_applied` /
  `incentive_amount` read-only) with a "Claw back" action; non-clawable items are greyed with the reason →
  **`ClawbackEntryModal`**. **422 (not paid) / 409 (double)** surface via `useApiErrorToast` (the panel also
  pre-disables non-clawable items, so they're rare).
- **List `/clawbacks`** (`clawback:view`): `useClawbacks({status?})` + a status filter (all/pending/applied).
  Records are **FLAT** (no joins) → `ClawbackListTable` shows reported_date · amount (`money()`) · reason ·
  `ClawbackStatusBadge` (pending→warning, applied→success; **NOT StatusPill** — sale-only) · **Applied run**
  (period # mapped from `applied_in_pay_run_id` via `usePayRuns()` when `payrun:view`, else "—") · **View
  sale** (`sale_id` → `/sales/:id` for context). Connects to Pay Run: a **pending** clawback is deducted →
  shows **applied + the linked run** once a run finalizes.
- **Reuse:** the Sales feature's `useSalesQuery`/`useSaleQuery` + `Sale`/`SaleItem` types power the finder;
  `sales.types.ts#SaleItem` was **extended** with the real frozen-snapshot fields it already returns
  (`tier_at_payment`, `rate_applied`, `commission_paid`, `incentive_id`, `incentive_amount` — additive; the
  Sales feature is unaffected). The create mutation invalidates **both** `['clawback']` and `['sales']` (a
  clawback flips the item + sale to `clawed_back`).
- **Nav/route:** the Sidebar **Money** group's "Clawbacks" placeholder now links `/clawbacks` (`Undo2`,
  `clawback:view`). Routes: `/clawbacks`, `/clawbacks/new`.
- **Verified live** (seeded backend, SA token; seed a paid item via Sales→validate→Pay-Run-finalize; created
  rows persist, SA creds untouched): **16/16 smoke checks pass** — finalize freezes a paid **$30 TV** item →
  **clawback with no amount → server default `amount` = 30.00, status `pending`** → **a $20 incentive →
  default = 50.00** (engine calc, separate client) → **override `12.34` accepted** → **late `reported_date`
  2030-12-31 accepted (no date math)** → **second clawback on the same item → 409** → **non-paid item → 422**
  → list shows the two as `pending` → **finalize the rep's next period → both flip to `applied` + linked to
  that run**. **Not done (needs a browser):** the light/dark visual pass (esp. the finder, the items panel,
  and the entry modal).

### Billing & Statements UI (built — generate + view the client statement & commission invoice per client·period)
The CLIENT-FACING billing surface (SRS §12). `features/billing/`. The backend prices EVERYTHING from
`client_billing_rates` (effective-dated by `sale_date`); **this UI prices nothing and shows NO commission
data (#3)** — it triggers generation and renders the server's numbers. Reuses the playbook; two pages under
the Money nav group.

- **#3 is structural here:** the feature's data reads are ONLY `/v1/statements`, `/v1/invoices`, `/v1/clients`
  (names), `/v1/pay-periods` (labels) — **ZERO path touches `commission_*`/engine/pay-run money**, and no
  commission amount is ever shown on a statement. The invoice `total_commission` IS the **billing-stream**
  statement total (server) — never the rep payout.
- **The UI prices NOTHING (#1):** generate is a backend call; the statement total + line totals are
  server-sourced; `money()` is display only; **no `sumMoney` on the lines** (the total is the server's
  `total_amount`). **NO GST** — no tax line/field anywhere. **ONE LINE PER CUSTOMER** — the backend aggregates;
  `StatementLinesTable` just renders (customer · products_summary · line_total).
- **Generate / regenerate (`GenerateBillingModal`, `billing:create`):** client + period Selects
  (`ClientPeriodPicker`, reusing `useClients`/`usePayPeriods`) → generate the **statement THEN the paired
  invoice**. Generation **PERSISTS + REPLACES** (no preview endpoint), so when a statement already exists for
  the (client, period) the modal shows an explicit **regenerate-confirm Banner**. On success → the statement
  detail page. The UI states "the server prices from billing rates — this screen computes nothing."
- **UNPRICED 422 → helpful (`UnpricedBanner`):** the backend refuses to under-bill (422 with
  `unpriced:[{product_name, sale_date}]`). To surface the per-product detail, the shared **`ApiError` was
  extended with an optional `details`** (the parsed body) and **`unwrap` now threads the response body
  through** (additive; all features inherit). `billing.logic.ts#extractUnpriced` pulls the array → the banner
  lists each product + date with a link to **Clients & Products** (`/admin/clients/{clientId}`) to add the
  rate.
- **Statement detail `/billing/statements/:id`** (`billing:view`): `useStatement(id)` (lines + total) +
  `useInvoiceFor(client_id, pay_period_id)` (the paired invoice). Renders the **total `StatCard`** (server
  `total_amount`, no client sum), `StatementLinesTable` (one line per customer, NO GST note), and the
  **`InvoiceCard`** (one-line `total_commission` = billing-stream statement total). **Regenerate** (explicit,
  `billing:create`) + **Export** (`BillingExportModal`, pdf/excel, `billing:export`) → stub `file_url`.
- **List `/billing`** (`billing:view`): `useStatements({client_id?, pay_period_id?})` + the `ClientPeriodPicker`
  filter (`allowAll`). Columns: client (name via `useClients` map) · period (`#num` via `usePayPeriods` map) ·
  **total** (`money()`) · generated date · View. **No status badge** — the backend has **no status column**
  on statements/invoices (generated vs exported isn't distinguishable; the list shows the generated date).
- **Nav/route:** the Sidebar **Money** group's "Billing" placeholder now links `/billing` (`FileText`,
  `billing:view`). Routes: `/billing`, `/billing/statements/:id`.
- **Verified live** (seeded backend, SA token; seed client + products + `client_billing_rate`s + confirmed
  sales in a **FUTURE** period — billing rates reject back-dating, so they must be effective on the sale_date;
  created rows persist, SA creds untouched): **18/18 smoke checks pass** — generate → **ONE line per customer
  (2 lines)**, **NO GST field**, **effective-dating by sale_date** (internet $50 up to D2-1 vs $60 from D2 →
  Alice $50, Bob $90), **total $140 server-sourced**; **invoice `total_commission` == statement total**;
  **regenerate → same id, exactly one statement (replace-in-place, no duplicate)**; an **unpriced product →
  422 with `unpriced[]`** (product + sale_date) **that does NOT replace the existing statement**; **export
  statement (excel) + invoice (pdf) → stub `file_url`**. **Note:** effective-dating across a rate change needs
  the earlier rate to be **current** (effective today) so the later future rate **bounds** it rather than
  **superseding** a pending row. **Not done (needs a browser):** the light/dark visual pass (esp. the statement
  table, the generate modal, and the unpriced banner).

### Documents & E-Signature UI (built — REAL: PDF upload · preview · field placement · in-system signing · download)
The documents workflow (SRS §13). `features/documents/`. The backend DERIVES the overall status, enforces
ROW-LEVEL sign/cancel auth, scopes visibility (owner-or-recipient; 404 for outsiders), and STAMPS signed
copies server-side; **this UI displays the server's truth, never re-derives status, models signing as
row-level (not a permission), and computes no money/coordinates the server is authoritative for**. Reuses the
playbook. **Upload + signing are now REAL** (storage + pdf-lib stamping). Two pages under the People nav group
+ a **My Account → Signatures** tab. NEW deps (frontend): `pdfjs-dist` (preview, **lazy** — its own ~360 kB
chunk, loads only on document screens) + `signature_pad` (drawing).

- **Signing is ROW-LEVEL, NOT a permission (the law here, §5).** Sign/decline/cancel carry **no
  `@RequirePermission`**; the pure `documents.logic.ts#findMyPendingSignature(doc, userId)` (current user via
  `useAuth().user.id`) decides whether to OFFER Sign/Decline — only when the user has a **`pending` signature
  in a `pending` request**. **No `documents:sign` anywhere.** The server is the real gate: a non-signer → 403,
  an already-closed request → 409 (both surfaced via the error toast). Cancel shows for requester/owner/admin
  on a pending request (`canCancel`).
- **The overall status is SERVER-DERIVED — displayed, never recomputed.** `DocumentStatusBadge` (draft·shared·
  partially_signed·completed·declined) + `SignerStatusBadge`/`RequestStatusBadge` render `doc.status` /
  request / signer statuses straight from the server. **Decline is terminal** (the modal warns; once declined
  nothing more can be signed).
- **Share == request-signature, UNIFIED (DOC-002, confirmed UX).** One **"Request signatures"** action
  (`RequestSignatureModal`): a `MultiSelect` of users (recipients) + optional message/due-date. Recipients
  become BOTH the shared-with/visibility set AND the asked signers — there is no share-without-signing.
- **Visibility is the server's.** The list returns ONLY visible docs (owner/recipient; Admin/Super see all) —
  the UI never filters. A non-visible **detail fetch → 404 → a GRACEFUL not-found** Banner (`isNotFound(err)`;
  `useDocument` uses `retry:false`), **NOT** an `AccessDenied`/permission error.
- **The detail returns raw user IDs only** (no names) — `useUserLookup` (reuses `useUsers`, gated `users:view`)
  builds an id→name/avatar map; the current user resolves to **"You"** (`useAuth`), an unknown id to a short
  id. **There is NO audit-timeline endpoint** — `DocumentTimeline` is **composed** from the detail's nested
  `signature_requests` + `document_signatures` (request created · each sign with `signed_at` · declines); IP +
  full audit_log aren't exposed (a flagged backend follow-up). Declines carry no timestamp in the response.
- **Upload is REAL + PDF-only** (`UploadDocumentModal`, `documents:create`): a multipart PDF + title + doc_type
  via the shared `lib/api/multipartUpload.ts` (bearer from the session) → `POST /v1/documents`; non-PDF guarded
  client-side + the server 422s. The **original is stored once + never mutated** (DOC-001/004).
- **Preview + download = pdf.js + access-controlled URLs.** `PdfDocumentView` (lazy) renders all pages to
  canvases + exposes each page's display size for overlays; `DocumentPreview` wraps a `…/file-url` query.
  Every file (original / per-signer copy / final copy / saved signature) is fetched via a **short-TTL signed
  URL** from an RBAC/visibility-gated endpoint (`useDocumentFileUrl`/`useCompletedFileUrl`/`useSignatureFileUrl`);
  `DownloadLink` is the download/open anchor. The object path is never exposed.
- **Field placement** (`FieldPlacer`, in `RequestSignatureModal` behind a Switch): the requester places
  signature/initial/date/text fields per recipient on the PDF (drag to move, corner to resize), stored as
  normalized 0..1 fractions (top-left) sent with the request. No fields → a simple click-to-sign.
- **In-system signing** (`SignDeclineModal`): preview the document with the signer's fields highlighted, apply
  a signature (**a saved one, drawn via the `SignaturePad` ui primitive, or typed → PNG**), fill text fields
  (dates auto server-side) → the server stamps a per-signer copy. A **"sign outside the app"** path uploads an
  externally-signed PDF (`/sign-upload`, method=uploaded). The signature image goes up as `signature_id` (saved)
  or `signature_image` (inline data-URL).
- **Saved signatures** (`features/account` → Signatures tab): list (image thumbnails via own-scoped file-url),
  create by **draw / type / upload**, set default, delete — own-scoped, no permission. Shared helpers in
  `lib/signature.ts` (`dataUrlToFile`/`typedSignatureDataUrl`).
- **Nav/route:** the Sidebar **People** group's "Documents" item links `/documents` (`FileSignature`,
  `documents:view`). Routes: `/documents`, `/documents/:id`.
- **Verified LOCAL only** (tsc + build + lint + stylelint green; `PdfDocumentView` is its own lazy chunk;
  backend 74 suites / 394 tests green incl. real pdf-lib stamping on an in-memory PDF + the `original never
  mutated` assertion). The operator applies `migrate deploy` (the `documents_esign_real` migration) + sets the
  Supabase creds; the **live + light/dark + real preview/stamp visual pass needs a browser** with storage
  configured. The earlier 18-check smoke predates the storage/stamping rewrite (the workflow assertions still
  hold; re-run against Supabase to exercise the real files).

### Data Import & Integration UI (built — REAL upload → map → reconcile → commit wizard + templates)
The import wizard (SRS §15). `features/import/`. The backend does ALL pipeline work (parse/clean/classify, the
reconcile-before-commit GATE, the ATOMIC + idempotent commit, the 7 handlers); **this UI uploads a file,
adjusts the mapping, reconciles, and commits — it does NO matching/commit logic**. Reuses the playbook +
`lib/api/multipartUpload`. Three pages + a templates panel under the Administration nav group.

- **STAGE = a REAL file upload** (`NewImportPage`, `import:create`): kind Select (the **8 targets** in `KINDS`,
  `import.types.ts`) + client / reconcile_total (when needed) + an optional **saved-mapping** picker
  (`useImportMappings`) + a real `FileUpload` (xlsx/xls/csv/tsv) → multipart `useStageImport` → the batch
  detail. The historical kind shows a clear **reference-only** note. (The old JSON `RowsEditor`/`parseRows` are
  **gone**.)
- **MAP** (`MappingEditor`, while staged, `import:edit`): system fields (from the target's `templates.ts`
  field defs) → a Select of the parsed source columns (pre-filled with a client-side guess); **Apply** →
  `remap` (re-map/clean/classify the stored `raw_data`, no re-upload); **Save** → a reusable mapping (mapping
  CRUD, IMP-002). The server already auto-suggested a mapping at upload.
- **DOWNLOADABLE TEMPLATES** (`TemplatesPanel` on the import home, `templates.ts`): Excel + CSV for every
  target — clients · products/rates · billing rates · reps · historical sales · opening holdback · the
  **VF / RF Now / CTI** client-report formats — each with the exact columns, example rows, and a column
  data-dictionary (generated client-side via `exportRows`). VF/RF/CTI are **sensible defaults** (refine from a
  real file; import is mapping-driven).
- **REVIEW + RECONCILE** (`ImportDetailPage`): `StepIndicator` + count `StatCard`s + `ImportRowsTable` (per-row
  status + cleaned mapped data + matched target + **issue**); per-row **Match / Edit / Ignore** (the existing
  modals); a **Download error report (CSV)** button surfaces the outstanding rows. The **Commit** button is
  disabled while `outstandingCount > 0` (the **server 422 is the real gate**, incl. the holdback
  `reconcile_total` check the UI never computes).
- **COMMIT** (`CommitConfirmModal`): now a **typed confirmation** (`ConfirmDialog requireTyped="COMMIT"`) that
  explains the per-kind atomic apply; double-submit-safe. On success the batch is **committed + locked**;
  re-commit is a backend no-op and is NOT offered.
- **Nav/route:** Sidebar Administration "Import" → `/import`; routes `/import`, `/import/new`, `/import/:id`.
  `StatusPill` gained the `historical` status (muted). **Verified LOCAL only** (tsc + build + lint + stylelint
  green). Operator applies `migrate deploy` + Supabase creds; the live + light/dark visual pass needs a browser.

### Chatbot UI (built — the FINAL screen; a thin surface over the leak-proof, intent-only assistant)
The natural-language assistant (SRS RPT-011). `features/chatbot/`. The backend is **structurally leak-proof**:
the (stubbed) LLM returns an **intent only** (no ids/SQL) and the entitlement-gated tools take **only the
AuthUser**, so a user can only ever get their own-scope data. **This UI is a THIN SURFACE** — it sends a prompt
and renders the server's scoped text answer; it does **NO data access of its own** and enforces **NO scope**.
Reuses the playbook. One page under the Dashboards nav group.

- **THIN SURFACE (the law here, §5).** The feature's ONLY network call is `POST /v1/chatbot/query`
  (`useChatQuery`). **ZERO other data fetch** — no path reads sales/commission/holdback/etc. to "help" the
  bot. The UI renders the answer text and applies no scope logic; the backend is the guarantee.
- **Authenticated-only — no permission gate.** The endpoint carries no `@RequirePermission`, so the page has
  **no `useCan`/`AccessDenied`** and the Sidebar item (`show: () => true`) is shown to **every** signed-in
  user. Per-user scope is enforced **server-side** in the tool layer (`isToolAllowed` + tools that take only
  the AuthUser): self tools need a linked rep, roster needs manager/admin, business needs Super Admin — a
  disallowed tool returns the **refusal** text.
- **Text-only response** `{ conversation_id, intent, answer }` — `answer` is a string the server already
  formatted (no structured data). **Refusals / unrecognized prompts come back as a normal 200** → rendered as
  ordinary assistant bubbles (graceful "I can't answer that"), NOT errors. Only a **400** (empty / >500-char)
  or a network failure is a real error → `useApiErrorToast` (the typed prompt is kept).
- **SESSION-ONLY conversation.** There is **no history endpoint** (conversations persist server-side for audit
  only), so the thread lives in **component state** — navigating away/reloading clears it (the banner says so).
  No invented persistence.
- **HONEST stub framing (§12).** The stubbed LLM recognises **5 keyword intents** (`my_sales_count`,
  `my_commission`, `my_holdback`, `roster_summary`, `business_summary`; else `unknown`). A `Banner` frames it
  as a **preview with limited capability**, and `SuggestionChips` (the 5 example prompts) make it usable + show
  what it can answer. Assistant bubbles show a **subtle intent chip**; the `MessageBubble`/`ChatMessages`/
  `ChatInput` (Enter sends, Shift+Enter newline; auto-scroll; a "thinking" indicator) are hand-built from
  foundation components (no chat lib).
- **Nav/route:** the Sidebar **Dashboards** group gained an **"Assistant"** item (`Sparkles`, `/chatbot`,
  shown to all). Route: `/chatbot`.
- **Verified live** (seeded backend; a rep fixture — a Sales-Rep user **linked** to a rep — proves per-user
  scoping; created user/rep persist, SA creds untouched): **10/10 smoke checks pass** — **SA (no linked rep)**:
  `business_summary` **allowed** (real answer), `my_commission` **refused** (no rep), `unknown` refused,
  **>500-char → 400**, **empty → 400**; **rep**: `my_commission` **allowed** (own scope), `roster_summary`
  **refused** (not a manager), `business_summary` **refused** (not SA) — same prompts, different allow/deny per
  user, proving the server's leak-proof scoping while the UI just renders. **Also fixed:** a corrupted
  `components/ui/Breadcrumbs.tsx` (a missing interface `}` — an IDE truncation) restored so the build passes.
  **Not done (needs a browser):** the light/dark visual pass (the conversation + input).

### Shared data primitives + the SERVER-SIDE list contract (built — adopt these on every new list/form)
A batch of shared primitives + an app-shell pass. **New screens MUST reuse these** rather than reinventing.

- **SERVER-SIDE list contract (arch §5.1) — `{ data, meta }`.** List endpoints accept `?page=&limit=&sort=field:dir&search=` (+ their filters) and return `{ data: [...], meta: { total, page, limit, pageCount } }`. **`page` is 1-based**, `limit` default 20 / **max 100**. Shared backend primitives in **`common/pagination/`**: `PaginationQuery` (base DTO feature query DTOs `extends`), pure `paginate.ts` (`toSkipTake`/`buildPage`/`resolveOrderBy(sort, allowlist, fallback)` — the **allowlist is the orderBy-injection guard**), `PageMetaResponse`. A service builds `where` (preserving `ScopeService` scoping + filters + a `search` OR-filter), then `Promise.all([findMany({where,orderBy,skip,take}), count({where})])` → `buildPage`. Each list has a per-entity `*PageResponse` DTO (`@ApiProperty({ type: () => [X] })` + `@ApiOkResponse`). **Done on `/v1/sales` + `/v1/clients`; new `GET /v1/products` (cross-client, `clients:view`)**; the nested `/v1/clients/{id}/products` stays a plain array. **Indexes** added (`sales` status + `client_id,sale_date`; `clients` is_active; `products` client_id,is_active + product_type) via the hand-authored `add_list_pagination_indexes` migration (CREATE INDEX only — applies with `migrate deploy`, no shadow DB).
  - **Ripple:** moving an endpoint to `{data,meta}` breaks every dropdown/finder that unwrapped it as an array. The fix pattern: keep the array-returning hook (`useClients`, `useSalesQuery`) but **unwrap `.data` with a capped `limit` (100)**; add a SEPARATE paginated hook (`useClientsPage`/`useSalesPage`) for the management DataTable. (Finder/dropdown reads cap at 100 until a typeahead combobox lands.)
- **`<DataTable>`** (`components/data/DataTable.tsx`) — the enterprise list surface over the `Table` primitives: `DataColumn<Row,SortKey>[]` (header/align/numeric/`sortKey`/`render`), server `sort`+`onSortChange`, pager (`page/pageCount/total/limit/onPageChange`), controlled selection (`selectedIds`/`onSelect`/`isRowSelectable`/`onToggleAll`, tri-state select-all), `rowActions`+`bulkActions` slots, and a **dedicated FORBIDDEN state** (`isForbidden(error)` → friendly panel, **not** "Failed to load"). The server-driven list hook (`useSalesList`/`useClientsTable`/`useProductsTable`) owns page+sort state and resets to page 1 on a filter/sort change. **Reference adoptions: Sales, Clients, Products** — copy their shape.
- **`<ConfirmDialog>`** (`components/ui`) — confirm on `Modal` that restates the consequence; **`requireTyped`** gates irreversible/financial actions (type a phrase to enable). Used for bulk soft-delete; **finalize/clawback can adopt it**.
- **`exportRows` + `<ExportMenu>`** (`components/data`, `lib/export/`) — CSV (hand-rolled), Excel (**`write-excel-file`**) + PDF (**`jspdf`+`jspdf-autotable`**) **dynamically imported** (load only on export). Caller passes `getRows()` (a paged `fetchAll*` respecting filters, OR the selection). **Print** = browser dialog + a print stylesheet (`#main-content` only; `.no-print` opt-out in `base.css`). Chose `write-excel-file` over SheetJS `xlsx` (parse-side CVEs) / `exceljs` (pulls `jimp→request`).
- **`<DatePicker>`** (`components/ui`) — a custom token-styled calendar in a Radix Popover; value/onChange **always `'YYYY-MM-DD'`**, opens to today, optional min/max. **Replaced every native `<input type=date>`** (OS-locale bug). **`<PayPeriodSelect>`** (`components/data`) — effective-dated config selects a **pay period** (`Period N · start–end`), emitting the period's start (`effective_from`) or end (`effective_to`, with open-ended); future-only (server rejects back-dating). Used in the billing-rate + commission config modals (BRD §9.4 / SRS §6.2).
- **`<SelectWithOther>`** (`components/ui`) — a Select that reveals a text input on "Other" → `{ value, other_text }`. Available wherever free entry is needed.
- **Overlays + z-index + responsive shell.** Radix menus already portal; the clip fixes were (a) `max-height: var(--radix-*-content-available-height)` + `overflow-y:auto` on the Select/DropdownMenu/Popover viewports, and (b) **reordering the z-index ladder so floating menus (dropdown/select/popover = 1300) sit ABOVE modal/drawer content (1200)** — a Select opened inside a Modal was rendering behind it (both portal to `<body>`; z-index decides). The shell is now responsive on the design-system §8 breakpoints (`--bp-mobile 640` / `--bp-tablet 1024`, `lib/useMediaQuery`): **<640px** sidebar → off-canvas drawer (hamburger); **640–1024** icon rail; **>1024** full. `.sr-only` helper in `base.css`.
- **Global search** (`GET /v1/search?q=`, `modules/search/`) — authenticated; the SERVICE scopes each group to the caller's perms (reps→`hrm:view`, clients→`clients:view`, sales→`ScopeService`). **No new RBAC permission** (the role-permission matrix is unchanged). FE: `features/search/GlobalSearch` is the real top-bar box (debounced, grouped results, deep-links).
- **Verified LOCAL only** (build + lint + stylelint + 329 backend tests green; the `add_list_pagination_indexes` migration is applied by the operator with `migrate deploy`). The light/dark + live-data visual pass needs a browser/running backend.

### Notifications overhaul + SA event management/broadcast + dead-tab fixes (built — Notifications batch)
A real, Super-Admin-manageable notification system + the previously dead Reps/Reports/`/users` tabs fixed.
The architecture below is durable — reuse it; don't reinvent.

- **The emitter seam is PROMOTED to `common/notifications/`** (`notification-emitter.ts`: `NOTIFICATION_EMITTER`
  token + `NotificationEmitter {emit, emitMany, emitRole}` interface + `NotificationEvent` with optional
  `variables`). `NotificationsModule` (`modules/reporting/`) is **`@Global()`** and binds it via
  `NotificationEmitterAdapter`, so **any** domain module injects `@Inject(NOTIFICATION_EMITTER)` with no
  import + no cycle (NotificationsService depends only on Prisma/Audit/`EMAIL_DISPATCHER`). Emits are
  **post-commit, best-effort** (never inside a `$transaction`, never throw to the originating action); rep
  `user_id` is nullable → **`emitMany` centralizes the null-skip**. `emitRole(event, roleName, payload)`
  targets active users in a role. **Templates render in `notify`** via the pure
  `common/notifications/render-template.ts#renderTemplate(tpl, vars, fallback)` — `{var}` substitution that
  **falls back to the complete call-site text if ANY token is unfilled** (never shows a raw `{placeholder}`).
- **Catalogue (bootstrap, idempotent):** **17 automatic events** + `broadcast`, each with `label` +
  `title_template` + `body_template` (new nullable `NotificationEventSetting` columns). The upsert `update`
  refreshes label/templates but **never clobbers** the SA's channel toggles. The documented
  **recipients + variables per event** live in `frontend/src/features/notifications/eventCatalogue.ts`
  (mirrors the emit sites) — shown read-only in the editor. **A genuinely NEW automatic trigger needs a code
  change** (a new emit call); the SA manages wording/channel, not trigger logic.
- **API (own-scoped, paginated):** `GET /v1/notifications` → `{data, meta}` (PaginationQuery: page/limit/
  sort/search + `is_read`); `GET /unread-count`; `PATCH /:id {is_read}` (replaced `/:id/read`);
  `POST /mark-all-read`; `POST /mark-read {ids, read}`; `POST /broadcast` gated
  **`@RequirePermission('notifications','broadcast')`**. Settings GET/PATCH carry label/title/body templates.
- **Frontend:** the bell shows a **numeric unread-count badge** (`useUnreadCount`, `refetchInterval 60s` +
  `refetchOnWindowFocus`); **`lib/notifications/resolveLink.ts`** deep-links a notification to its record by
  `related_entity_type`; clicking marks read + navigates. **Notification Center** `/notifications` (DataTable:
  unread/all filter + search, bulk mark read/unread, row click-through). **SA event management** extends the
  settings editor (per-event channels + title/body template inputs + read-only recipients). **Broadcast
  composer** `/admin/broadcast` (audience everyone/role/specific-users, gated `notifications:broadcast`).
- **Dead-tab fixes:** `features/reps/` (server-paginated roster on DataTable, `/admin/reps`, `hrm:view`);
  `features/reports/ReportsLandingPage` (hub of dashboard cards, `/reports`, `reports:view`); router gained
  `/users`→`/admin/users` + `/reps`→`/admin/reps` redirects and a friendly **catch-all `NotFoundPage`** so no
  path dead-ends. Sidebar Reps/Reports items now carry a `to`.
- **Paginated `GET /v1/reps`** (`buildPage`, sort allowlist `rep_code/full_name/status/hire_date/created_at`,
  PII redaction preserved) — the contract was regenerated.
- **Verified LOCAL only** (backend build + affected specs green; frontend build + lint + stylelint green). The
  **operator applies the migration (`migrate deploy`) + re-seeds bootstrap** (idempotent) against Supabase to
  add `notifications:broadcast` + the 17-event catalogue/templates. Light/dark + live-data visual pass needs a
  browser.

### Configurable product types · rate-card CRUD · client custom fields · commission CRUD (built — Config batch)
The deployment-config surfaces are now runtime-managed. Reuse these patterns; the invariants below are load-bearing.
- **Product-type catalogue (the engine's behaviour seam).** `product_type_catalogue` (key PK · label ·
  `behaviour` enum `tiered|greenfield|standard_addon` · `is_system` · `is_active`) replaced the fixed Prisma
  `ProductType` enum (dropped); `products`/`commission_flat_rates`/`incentives.scope_product_type` are String
  FKs → `catalogue.key`, `sale_items.product_type` is a plain snapshot (no FK, #2). **CRUD lives in the
  COMMISSION module** (it's an engine-config concept): `GET /v1/product-types` (authenticated reference) +
  `POST`/`PATCH /:key` (**`product_types:edit`** — its own RBAC module; originally `commission:edit`, re-pointed
  in the RBAC-governance batch so the catalogue is grantable independently of Commission Config). **A new type is FORCED `standard_addon`** (behaviour never
  client-supplied) so it can NEVER change tally/greenfield logic (#5/#9); the 4 core types are `is_system`
  (behaviour immutable, non-deletable, non-deactivatable). **Q2: create may carry an inline COMMISSION flat
  rate** written to `commission_flat_rates` in the same `$transaction` (the catalogue row stores no rate — #3
  holds; this is the commission stream, distinct from the product inline CLIENT-BILLING rate). FE:
  `features/productTypes/` (DataTable manager at `/admin/product-types`) + `useProductTypes()`; the hard-coded
  `PRODUCT_TYPES` arrays were replaced by the live catalogue in the product / flat-rate / incentive / filter
  dropdowns; `productTypeLabel` humanizes unknown SA keys.
- **`billing_rates` module (SA-only).** The 17th RBAC module — its 6-action grid gates the client rate cards,
  granted to **Super Admin only** by default (Admin/Manager/Rep lose default rate visibility; a custom
  Business-Partner role can be granted `billing_rates:view`). The nested `/v1/clients/:id/billing-rates`
  endpoints were re-gated (`view`/`create`) and gained **`PATCH`/`DELETE .../:rateId`** (`edit`/`delete`).
- **Rate-card + commission CRUD honour #10 (pending-only edit/delete).** `billing-rates.service` +
  `tier-schedule`/`flat-rate`/`holdback` services gained `update`/`remove` restricted to **pending** rows
  (current/past → 422, supersede instead); edit re-runs `planSupersession`, delete re-opens any predecessor it
  had bounded (no gap). Shared `commission/effective-edit.util` (`assertPending`/`resolveEditWindow`).
  Incentives gained `remove` (only if no `sale_item` references it — else end it, #2). FE: `EffectiveDatedTable`
  grew an optional `rowActions` slot; the clients `BillingRatesPanel` (gated `billing_rates:view`, hidden
  otherwise) + the commission sections offer pending-row Edit (reusing the create modals in an edit mode) +
  Delete (`ConfirmDialog`); tier-edit = delete + re-add (the bracket editor is the create surface).
- **Product create inline CLIENT-BILLING rate** — `CreateProductDto.initial_billing_rate` (rate_kind
  `product`) written with the product in one tx; providing it additionally requires `billing_rates:create`.
- **Client custom fields** — `client_custom_fields` (name/value + display_order, no cascade); Create/Update
  client accept a `custom_fields[]` REPLACED in a tx; the detail GET includes them. FE: a `useFieldArray` on
  `ClientFormModal` (edit fetches the detail first so existing fields load before a save — never wiped) +
  display on `ClientDetailPage`.
- **Two hand-authored migrations** (`product_type_catalogue`, `client_custom_fields`) — operator runs
  `migrate deploy` + re-seeds bootstrap (idempotent: 4 core types `is_system`, the `billing_rates` grid).
  **Verified LOCAL only** (backend 68 suites/350 tests + build green; contract regen; frontend build + lint +
  stylelint green). Light/dark + live-data visual pass needs a browser.

### Dashboards & Reporting overhaul (built — Operations queues · Business KPIs · trends · scoped Manager/Rep · greenfield)
The read-layer is now real end-to-end. **Money invariant holds throughout: dashboards are READ-ONLY aggregation
over frozen tables — no commission is recomputed, no new money logic.** Reuse these patterns.
- **`reports:business` (off-grid, SA-only)** — a `business` `PermissionAction` value (migration
  `reports_business_action`) seeded off-grid; gates `GET /v1/dashboards/business` + `…/business/trends`. The
  `SalesTarget`/`sales_targets` entity ALREADY existed (original 48-entity schema / init migration) — no new
  table; BE-4 wired its CRUD.
- **Business dashboard (`dashboards.service#business`)** — period-aware (default = current period). KPIs READ
  from frozen tables: revenue (`client_statements.total_amount`), payout (`pay_run_lines.net_payout`), net
  margin $/% (display), holdback {held/scheduled `holdback_ledger`, released `pay_run_lines.holdback_release_30`},
  clawback total + **rate** (= clawback ÷ `commission_70`), expense km/other (`expense_items` by category),
  activations by product/client + internet + greenfield $ (`sale_items.commission_paid`), validation funnel,
  tier distribution (all active reps bucketed via `countToTier`), client mix, and PoP growth. One bounded
  confirmed-items `findMany` reduces the count breakdowns in JS.
- **Trends (`#businessTrends`, `GET …/business/trends?periods=N`)** — last N periods (≤24) reduced from single
  `findMany` passes; returns headline series + `by_product` / `by_client_revenue` / `tier_distribution` over
  time. **Bounded in-app aggregation; materialized views stay deferred.**
- **Manager (`#manager`)** — roster AGGREGATE money (payout/holdback) + top performers by activation count +
  target-vs-actual ALWAYS; **per-rep payout + money-ranking only when the caller holds `hrm:edit`** (the
  payment_details gate), built/omitted server-side (`can_see_rep_money`). **Rep (`#rep`)** — adds own target +
  recent sales. **Targets** (`targets.{service,controller}`): `GET /v1/sales-targets` (scoped) + `PUT`
  (`hrm:edit` + roster-scope check).
- **FE** — `features/dashboards/`: business page rebuilt (KPI `StatCard`s + funnel + by-product/tier/client
  bars + `BusinessTrends`); new token-themed `ThemedLineChart` / `ThemedStackedAreaChart` + `SeriesTooltip`
  (colours from `--chart-N`, lazy-loaded). Manager/Rep pages scoped (roster aggregates, `SetTargetsModal`,
  rep target + recent-sales). **Operations queues** are all live (`AdminQueueCard` `to` for every card; a
  `/documents?queue=awaiting-signatures` preset + the `pending_signatures` documents filter, with the admin
  count counting those DOCUMENTS so count==queue); **expense approvals gained bulk-approve** (`BulkActionBar`).
- **Greenfield** — `Switch` gained `tone="success"` (grey off / green on); `SaleForm` uses it; `GreenfieldBadge`
  is now green "Greenfield" / muted "Standard", shown across the sales list/detail/validation queue.
- **Verified LOCAL only** (backend 69 suites/358 tests + build green; contract regen — 2 enum migrations
  `reports:business` only; frontend build + lint + stylelint green). Operator: `migrate deploy` + re-seed
  bootstrap to add `reports:business`. Light/dark + live-data visual pass needs a browser.

### Holdback release rule · dual-mode incentives · password reset/invite + email · team management (built)
The confirmed-rules batch — all CONFIRMED rules + a new feature, money/security paths.
- **Holdback release (CONFIRMED).** `holdback-release.logic#resolveScheduledReleasePeriod` parses the sticky
  structured rule `cycles:N` / `days:N` (`next_cycle_after_30_days`=`days:30` alias). The SA picks it once in
  Commission Config (`ReleaseSettingSection` — mode + N, future-holds-only). Pay Run finalize applies a
  **clawback set-off**: a rep's pending clawback reduces the due release first (records
  `holdback_ledger.clawback_applied`, lowers `amount_released`), remainder hits net — recovered once, net
  unchanged. Surfaced in `HoldbackPanel`/`LineBreakdownDrawer` (a "set-off" column). Specs: both modes + the
  set-off.
- **Dual-mode incentives (CONFIRMED).** Enum `target_based` → **`one_time`** (rename migration). The engine
  applies both threshold-relative: `per_activation` pays beyond `target_count` (null/0 = all), `one_time` pays
  one bonus at the threshold-crossing activation; period-level pass, separate from the 70/30 base (#1), frozen
  in the snapshot (#2). FE `IncentiveModal` has both modes + a threshold field + per-mode help (ProposedChip
  gone). Fixtures for both modes + boundary.
- **AUTH-002 (Resend wired).** `common/email` `MailerService` (Resend, env-gated graceful) + the notification
  `EMAIL_DISPATCHER` rebound to it. **Invite** (`CreateUserDto.password` optional → set-password link),
  **forgot** (`@Public`, non-enumerating) + **reset** (`@Public`) via single-use hashed `PasswordResetToken`,
  **admin reset** (`POST /v1/users/:id/reset-password` link|temp — admin never sees the password). **Policy**
  (`auth/password-policy.ts`) + **lockout** (`failed_login_attempts`/`locked_until`, 5/15 default) +
  `must_change_password` (login + `/me`; FE `RequirePasswordChange` gate → `/change-password`). FE pages:
  `features/auth` (forgot/reset/set-password) + the invite/reset UI in User Management. **DNS for
  `app.redwavemarketing.ca`** is operator-set in Namecheap (records in `docs/external-services.md` §2; the
  DKIM value comes from the Resend dashboard).
- **Team management.** `POST /v1/reps/bulk-assign-manager` (`hrm:edit`) + the `?fieldManagerId=` manager-team
  filter (the roster scope `ScopeService.getRepScope` already reads `field_manager_id`). FE: the reps roster
  `DataTable` gains bulk-select + an "Assign manager" action + a manager filter.
- **No new permission** (release/incentive = `commission:edit`; team = `hrm:edit`; invite/reset =
  `users:create`/`users:edit`; forgot/reset = `@Public`). New env: `RESEND_API_KEY`/`EMAIL_FROM`/
  **`APP_BASE_URL`** + `LOCKOUT_*`/`*_TTL_MINUTES`. **`APP_BASE_URL` is the SINGLE source for every
  user-facing email link** (`common/email/app-link.ts`: trailing-slash-normalized, proper URL joining;
  legacy `APP_URL` honored, deprecated): dev defaults to `http://localhost:5173`; **in production there is
  NO default** — unset → a loud startup error and the mailer **REFUSES to send link-bearing emails**
  (fail-safe; this fixed the prod bug where reset/invite/temp-password emails linked to localhost). Migrations: `incentive_one_time` (enum rename) + `auth_reset_lockout` (User
  cols + `password_reset_tokens`). **Verified LOCAL** (backend 80 suites/456 tests + build green; contract
  regen; frontend build+lint+stylelint green). Operator: `migrate deploy` + set the Resend env + DNS;
  light/dark + live-email visual pass needs a browser + a configured Resend domain.

### Security hardening — cookie/CSRF · helmet/CSP · MFA · sessions · Swagger lock · audit view · rate-limit · PII (built)
The security batch. Authoritative posture doc: **`docs/security.md`**. Server-side RBAC is still the real
gate; the audit trail is append-only.
- **Refresh → httpOnly rotating cookie + double-submit CSRF.** `refresh_sessions` table; the cookie value is
  opaque `<sid>.<secret>` (only the secret HASH stored), **rotated** each `/v1/auth/refresh` — replaying an
  old secret is **reuse → the session is revoked** (breach detection). `rw_refresh` (httpOnly) + `rw_csrf`
  (readable) cookies; `Secure`+`Domain=COOKIE_DOMAIN` in prod only (dev host-only via the Vite proxy). Access
  tokens carry `sid`; `JwtAuthGuard` rejects revoked sessions → **immediate** force-logout. `TokenService.
  verifyAccess` accepts `JWT_ACCESS_SECRET` or `*_OLD` (zero-downtime secret rotation). A **global**
  `CsrfGuard` checks `X-CSRF-Token == rw_csrf` on mutating cookie-session requests (skips safe methods,
  `@CsrfExempt` pre-auth routes, and Bearer/API requests with no csrf cookie). **Duplicate-cookie safe (prod
  403 fix):** the guard matches the header against EVERY `rw_csrf` value in the raw Cookie header — a stale
  HOST-ONLY cookie from a pre-`COOKIE_DOMAIN` deploy sorts first and shadowed the fresh domain cookie for
  cookie-parser (403 on every mutation); cookie ISSUE also expires the host-only variant of both auth cookies
  first, so affected browsers heal on the next login/refresh (`cookie.util.ts#allCookieValues`). FE: the
  refresh token is NO LONGER in localStorage / the JSON body — `doRefresh()` POSTs with `credentials:'include'`
  + the CSRF header; the client + multipart uploads send both on every request (locked by `api/client.test.ts`);
  multi-tab logout via a localStorage ping.
- **MFA (TOTP + recovery codes), policy-driven.** `user_mfa` + `mfa_recovery_codes` (otplib; 10 hashed
  one-time codes, shown once). Enroll/disable from **My Account → Security** (`/auth/mfa/{setup,enable,
  disable}`); login is two-step when enrolled (`mfa_token` challenge → `/auth/mfa/verify`, no session until
  verified). Policy: `roles.mfa_required` (SA seeded true) + singleton `security_settings.mfa_enforced`
  (**default OFF** so testers aren't locked out) at `/admin/security` (`settings:view/edit`); when ON, a
  required-role un-enrolled user is routed to `/setup-mfa` (RequireMfaEnrollment; `/me` carries
  `mfa_enrollment_required`). SA force-logout + disable-MFA on `/v1/users/:id` (`users:edit`); active-session
  list/revoke at `/v1/auth/sessions` (self) + the My-Account sessions panel.
- **Headers.** Helmet on the API (HSTS prod, frame-ancestors none, nosniff, referrer, strict API CSP; relaxed
  CSP on `/docs`). SPA security headers in `frontend/vercel.json` (CSP with `script-src 'self'` — the theme
  boot is externalised to `public/theme-boot.js`; `worker-src blob:` for pdf.js; `connect-src` = API origin +
  Maps + Supabase — **operator sets the real API origin**). **Swagger `/docs` is disabled in prod** unless
  `ENABLE_SWAGGER=true` + HTTP Basic (`SWAGGER_USER`/`SWAGGER_PASSWORD`).
- **Audit (append-only).** `audit_log.ip_address` stamped from an `AsyncLocalStorage` request context.
  New `audit` RBAC module (`audit:view`/`export`, **SA only**). `GET /v1/audit-logs` (filter actor/entity/
  action/date + pagination) → the SA **Audit log** page (`/admin/audit`) with a before→after drawer; the same
  endpoint filtered by entity powers the reusable **`<HistoryTab entityType entityId/>`** (the Batch-1
  deferred per-record history), wired into the Sale detail as the reference adoption. **No write/update/delete
  path — the trail stays immutable.**
- **Chatbot rate-limit/cost-cap.** Per-user 60s window (`CHATBOT_RPM`, in-memory) + daily cap from the
  persisted conversation count (`CHATBOT_DAILY_CAP`); over the limit → a **graceful 200** (`intent:
  'rate_limited'`, a normal assistant bubble), never an error. (Dropped the unused `@nestjs/throttler`.)
- **PII / exports.** Pay-run + expense exports now scope to the caller's reps (manager=roster, rep=own,
  admin/SA=all) — the pay-run export previously leaked every rep's pay. PIPEDA stance + secrets-rotation
  runbook in `docs/security.md`.
- **Migration** `20260610170000_security_hardening` (additive: 4 tables + `roles.mfa_required` +
  `audit_log.ip_address`). New env (see `.env.example` / `docs/security.md`): `NODE_ENV`, `COOKIE_DOMAIN`,
  `CORS_ORIGIN`, `ENABLE_SWAGGER`, `SWAGGER_USER`/`PASSWORD`, `MFA_ISSUER`, `MFA_CHALLENGE_TTL`,
  `CHATBOT_RPM`/`CHATBOT_DAILY_CAP`, `JWT_ACCESS_SECRET_OLD`. **Verified LOCAL** (backend 84 suites/489 tests
  + build + contract regen green; frontend build + lint + stylelint + tsc + session test green). Operator:
  `migrate deploy` + re-seed bootstrap (adds the `audit` perms + SA `mfa_required` + `security_settings`) +
  set the env + the Vercel CSP `connect-src` origin. Live cookie/CSP round-trip + a real MFA enrol + the
  light/dark visual pass need a browser.

### Billing — gapless numbering · immutability · reconciliation · QuickBooks (built — Billing batch)
The client-billing surface is now accounting-grade. Reuse these; the invariants are load-bearing. Posture
unchanged: priced SOLELY from `client_billing_rates` (#3, `billing.no-commission.spec` still green), ONE LINE
PER CUSTOMER, **NO GST**, single-currency **CAD**.
- **Gapless sequential numbers.** `document_sequences` (key `statement`/`invoice`, `current_value`) is the
  per-type counter, incremented **atomically inside the issue `$transaction`** (`SequenceService.next(tx,key)`
  → row lock → gapless, concurrency-safe). Display `STMT-00001` / `INV-00001`. Numbers are minted ONLY on
  issue (never on preview). Scheme = **global per document type** (issuer-side register).
- **Immutability = append-only versions.** A generate CREATES a NEW numbered `issued` statement/invoice and
  marks the prior current one `superseded` + `superseded_by_id` (metadata only — number/total/lines/file are
  **never** mutated; lines are never deleted). A correction is just another generate → a new numbered doc.
  Replace-in-place is GONE. "Current" = the issued version; the list shows every version (audit trail).
- **Preview.** `POST /v1/clients/:id/statements/preview` (`billing:create`) returns the one-line-per-customer
  draft + total, **not persisted, no number minted** (422 on an unpriced product, like generate).
- **Real files, rendered on demand from the FROZEN record.** `statement-excel.renderer` (exceljs),
  `invoice-pdf.renderer` (pdf-lib), `quickbooks-csv.renderer` (QB-mappable CSV, no tax, CAD). `GET
  /v1/{statements,invoices}/:id/download` (`billing:view`, `?format=excel|quickbooks` for statements) STREAMS
  the bytes (works with storage off); `POST …/export` (`billing:export`) additionally records a
  `billing_exports` row + uploads via `common/storage` when configured, then streams. FE downloads use
  `lib/api/downloadFile` (raw fetch + bearer + CSRF → blob).
- **Reconciliation (`modules/reconciliation/`, NOT in billing/ — keeps the #3 scan clean).** `GET
  /v1/reconciliation/statements` (`billing:view`): statement total = Σ lines = Σ **live re-priced** confirmed
  sales (a drift = stale → flag). `GET /v1/reconciliation/pay-runs/:id` (`payrun:view`): each line's net =
  `computeNet(components)` (reused from payrun), run total = Σ net → flags mismatches. **Two INDEPENDENT
  checks; never joins the two rate streams.** FE: `/admin/reconciliation` (Money nav + Admin hub card).
- **Central rounding policy = `common/money`** (`roundMoneyHalfUp`/`formatMoney`/`sumMoney`): exact decimal
  in storage, **2dp HALF_UP at the presentation boundary only**, CAD. Used by billing + exports +
  reconciliation; the FE authority is `lib/format/money#money`. (The isolated Commission Engine keeps its own
  identical helper to preserve §6 purity — same rule, separate stream.)
- **Single-currency CAD (CONFIRMED).** No FX/multi-currency code anywhere; on-screen `$`, exports labelled CAD.
- **No new permission** — `billing:view/create/export` (Admin + SA) cover everything; pay-run tie-out reuses
  `payrun:view`. Migration `20260611120000_billing_numbering_immutability` (additive: numbers/status/
  superseded + `document_sequences` + `billing_exports`; `file_url` nullable; invoices gain `generated_by`;
  bootstrap seeds the counters idempotently — **never resets** an existing one). **Verified LOCAL** (backend
  88 suites/511 tests + build green; contract regen 131 paths; frontend build+lint+stylelint+tsc green).
  **Excel/PDF layout is a faithful GENERIC default — refine against Redwave's real client template** (same
  stance as the import templates). Operator: `migrate deploy` + re-seed bootstrap + set Supabase storage; the
  real-file/visual pass needs a browser + the real template.

### Bundle-bonus pricing into statement/invoice totals (built — configurable trigger, client-bill only)
`bundle_bonus` billing rates are now **applied** to client statement/invoice line totals (previously only
`rate_kind='product'` priced; add-on **products** were already billed). Still **client-bill only** (#3 — the
commission engine/stream is untouched; `billing.no-commission.spec` stays green). Reuse this shape.
- **The trigger is configurable, not special-cased.** `client_billing_rates.bundle_product_types String[]`
  (migration `20260616000000_bundle_trigger`, additive `TEXT[] DEFAULT '{}'`) lists the product-type
  catalogue keys that must ALL be present on a sale for the bundle to apply (e.g. `{home_phone,tv}` for RF
  Now's $35 HP+TV). Stored **SORTED** so it keys the effective-dating scope deterministically; empty for
  every non-bundle rate.
- **Validation (`billing-rates.service#resolveBundleTypes`):** a `bundle_bonus` needs **≥2 distinct active
  catalogue types** and **no `product_id`** (client-wide; 422 otherwise); any other kind must carry an empty
  set (422 if given). The trigger is part of the bundle's identity (set at create, immutable like
  `rate_kind`).
- **Effective-dating scope keyed by the trigger set.** `create`'s `existing` query, `update`'s `others`
  query, `remove`'s predecessor `updateMany`, and `groupByScope`'s key all include the sorted trigger for
  `bundle_bonus` rows (`${product_id??'null'}|${rate_kind}|${trigger}`), so **distinct bundles supersede only
  their own history** — HP+TV and Internet+TV don't collide (#10).
- **Application (`StatementService.priceClientPeriod`):** after product pricing, load the client's
  `bundle_bonus` rates grouped by trigger; for each sale whose `sale_item.product_type`s cover a bundle's
  trigger, `selectEffectiveRate` on the **sale_date** and append a **synthetic `PricedItem`**
  `{product_id:null, product_name:"<A + B> bundle", rate}` (once per sale per bundle) — `buildStatement`
  (pure; `PricedItem.product_id` widened to `string|null`) sums it into `line_total`/`total_amount` and shows
  the label in `products_summary`. Bundles are **additive/optional** (a missing bundle rate is simply not
  applied — no 422; the unpriced-422 stays for base **products** only). Clawed-back items are already
  excluded, so a re-issue drops a bundle whose component was clawed back (correct).
- **Frozen-FX is automatic (#12).** The bundle adds to `draft.total_amount` in the **client's currency**;
  `generate`'s `resolveIssueFx` converts the fuller total to `amount_cad` **once** at issue — no FX code
  change. A **USD** client's `(internet + add-on + bundle) USD × frozen rate = amount_cad`; reconciliation
  reads the same frozen figure and re-prices via the same `priceClientPeriod` (consistent by construction).
- **FE:** `BillingRateFormModal` shows a **product-type MultiSelect** (from `useProductTypes`, ≥2) when
  `rate_kind='bundle_bonus'` (hides the product picker; edit shows the trigger read-only as Badges);
  `BillingRatesPanel`'s "Product / trigger" column renders a bundle's trigger (e.g. "Home Phone + TV").
- **No new permission** (`billing_rates:*` gates rate CRUD, `billing:*` gates statements). **Verified LOCAL**
  (backend **642 tests** incl. the USD add-on+bundle statement freeze `385 USD × 1.365 = 525.53 CAD`; tsc +
  contract regen 136 paths; FE gen:api + build + lint + stylelint + tsc green). Operator: `migrate deploy`
  (stacks on the currency migration) — no re-seed needed. Browser pass: add a bundle_bonus trigger HP+TV on
  RF Now, a sale with HP+TV, generate → the line total includes +$35 and the summary shows the bundle; a USD
  client's bundle rolls into `amount_cad` at issue.

### Client expense billing document — split billing (built — BILL-012 / EXP-014, migration `20260617000000`)
The per-client EXPENSE billing document (kilometres + food) — a SEPARATE client-facing document from the
commission statement/invoice, built by REUSING the billing doc machinery. Lives in `modules/billing/`
(intra-module reuse; no cross-module DI). Still **client-bill only** (#3 — reads ONLY `expense_items` +
`km_rate_config(client_bill)`, NEVER a commission table; a `no-commission` structural spec locks it).
- **New entity `client_expense_documents`** (mirrors `ClientStatement`): gapless `document_number` (**CEXP-**,
  minted on issue via the shared `SequenceService` key `'client_expense'`), `status` (issued|superseded,
  self-referential `superseded_by`), the frozen-FX quintet, `selection_filters` jsonb (the rep/day selection),
  and **`line_detail` jsonb** — the FROZEN grouped snapshot (the data-model keeps line detail grouped/derived
  with no sub-table, so it's frozen as jsonb → a re-render is byte-stable even if expenses change). `BillingExport`
  gained `client_expense_document_id`; `kind='expense_bill'`.
- **Pricing (`ClientExpenseDocService.priceExpenseDoc`):** approved, **non-personal** (EXP-012) `km`+`meals`
  items for the client/period (narrowed by the rep/day selection). **km is RE-PRICED** = `roundHalfUp(km_log.
  billable_km × client-bill rate)` — the stored `amount`/`computed_amount` are REP-priced and NEVER reused;
  the client-bill rate resolves via `km_rate_config(stream=client_bill)` + the pure `selectKmRate`, and a km
  item with **no client-bill rate → 422** (never the $0.45 default — decision). **Food = NATIVE currency:** a
  meal is billed at its `amount` only if `original_currency == client.currency`; a mismatch is **excluded +
  surfaced** (`excluded[]`), never converted. The pure `expense-doc.logic.ts#buildExpenseDoc` groups one line
  per **type × rep × day**. Receipts are never referenced (EXP-003).
- **FX + immutability:** `generate` reuses `StatementService.resolveIssueFx` (FX frozen ONCE at issue, #12 —
  CAD→rate 1, foreign→override ?? BoC ?? 422) and the `$transaction { sequence.next → create(issued) →
  supersede prior }` pattern; **preview mints nothing**. A USD doc: `(km@client-bill + native food) USD ×
  frozen rate = amount_cad`.
- **Real PDF + export:** `ExpenseDocPdfRenderer` (pdf-lib) renders from the frozen `line_detail` (grouped km/
  food sections, per rep/day, total, CAD-equivalent if foreign, no receipts); `BillingExportService.
  {render,export}ExpenseDoc` + `record()` (kind `expense_bill`). Endpoints under **`/v1/clients/:id/expense-
  documents[/preview]`** (billing:create) + **`/v1/expense-documents[/:id[/download|/export]]`** (billing:view
  / billing:export) — **no new permission** (reuses the billing grid). FE: `features/expenseDocs/` (generate
  modal with rep/day MultiSelects + preview + excluded banner + FX-override; list; detail; PDF download) under
  the **Money** nav.
- **Verified LOCAL** (backend **665 tests** incl. km re-price ≠ rep amount, km-no-rate 422, currency-mismatch
  exclude, immutability/supersede, the USD freeze `100 USD × 1.365 = 136.50 CAD` + the half-up boundary
  `123.45 × 1.365 = 168.51`; tsc + contract regen 142 paths; FE gen:api + build + lint + stylelint + tsc).
  Operator: `migrate deploy` (stacks on the bundle migration) + re-seed bootstrap (adds the `client_expense`
  sequence key). Browser pass: at `/admin/km-rates` add a **client-bill** km rate; approve a km + a meal for a
  client in a period; generate at `/billing/expense-documents` → a `CEXP-00001` PDF (km + food per rep/day);
  for **CTI (USD)** enter the km client-bill rate + a USD meal → the doc totals in USD and freezes `amount_cad`;
  a km item with no client-bill rate → 422; a CAD meal on the USD client → excluded. **Still deferred:** the
  expense doc is NOT in the reconciliation tie-out scope (statements + pay-runs only); server-side export
  artifacts upload only when Supabase is configured (else a `pending://` record + on-demand download).

### Per-type expense fields + Alert/Warning validation (built — EXP-002a / EXP-013, migration `20260618000000`)
Config-driven per-expense-type CAPTURE fields + a two-level (Alert/Warning) validation engine. Sets up — but
does NOT include — the report-as-folder rework (own sub-plan); alerts aggregate to an interim home (the
approvals/list header) until the report folder lands.
- **Storage (additive):** `expense_field_configs.fields Json` (the per-type field schema — an array of
  `{key,label,type,required,options?,soft_cap?}`) + `amount_soft_cap Decimal(12,2)?` (category-level cap →
  Warning); `expense_items.field_values Json?` (the captured values, like `tags`). No `expense_reports` change.
- **Fields are METADATA ONLY (#1):** the rep enters the total `amount` (authoritative); gratuity/vendor/etc.
  are **never summed** into any total. The pay-run seam + client-expense-doc read `amount`/`amount_cad`
  exactly as before (a money-invariant spec asserts field_values never perturb the reimbursement).
- **Validation is DERIVED / stateless** — the pure `modules/expenses/validation.logic.ts#validateExpenseItem`
  (mirrors `km.logic` purity) recomputes `{alerts, warnings}` from the item + its category schema on every
  read. **Alerts BLOCK save** (missing required amount/receipt/field → the service `assertNoAlerts` throws
  422 with `alerts[]`, folding the old scattered throws into one engine); **Warnings never block** (over a
  soft cap; a **km trip the commute deduction zeroed** → `km_zero_claim`) — the item saves already "flagged".
  Approval is NOT gated by validation (approver judgement, EXP-008). `buildItemContent` also `pickFieldValues`
  (drops unknown/blank keys → schema-enforced jsonb).
- **Read + aggregate:** every `ExpenseItemResponse` carries a derived `validation` block (list + detail);
  `GET /v1/expense-items/validation-summary` aggregates flagged/alert/warning counts over the same filters as
  the list (the approvals-queue header). `field-schema.logic.ts#assertFieldDefs` validates a def array
  (unique snake_case keys, valid type, select→options); `FieldConfigService.update` + **`PATCH
  /v1/expense-field-configs/:key`** (`expenses:edit`) make the schema SA-editable — **no admin editor UI this
  track** (config is API-editable; seed is the default). **No new permission** (`expenses:*` covers it).
- **Seed:** bootstrap seeds default field sets (Meals `vendor*`/city/gratuity/attendees + `amount_soft_cap
  30.00`; Hotel `hotel_name*`/location; Flight airline/route; km/rental/gas/other none) — populated on first
  seed (empty → set), **never clobbering** an SA-customized schema (notification-settings pattern).
- **FE:** `ExpenseItemRow` renders a config-driven **`DynamicFields`** (text/textarea/number/money/date/select)
  for non-km + a live **warnings** Banner; `expenseForm.schema` is schema-aware (required fields → zod errors
  block submit). A pure `features/expenses/validation.ts` mirrors the engine (Alerts block submit, Warnings
  "save anyway"; exact-cents money compare, no float). `ExpenseValidationBadge` (alert→danger/warning→warning,
  Tooltip) in the list cell + detail; `ValidationSummaryBanner` (via `useValidationSummary`) on the approvals
  + list headers; the detail shows captured field_values + the alert/warning banners.
- **Verified LOCAL** (backend **692 tests** incl. the pure engine + field-schema + save-blocking + the
  money-invariant `gratuity never touches amount/amount_cad` + summary aggregation + field-config PATCH; tsc +
  contract regen 144 paths; FE gen:api + build + lint + stylelint + tsc + a validation.test.ts vitest). Operator:
  `migrate deploy` (stacks on `20260617000000`) + re-seed bootstrap (adds the field schemas + soft caps,
  idempotent). Browser pass: a Meals item with no vendor → an Alert blocks save; amount $45 → a Warning (over
  the $30 cap) shows but saves; the item shows a warning badge in the list/detail + the Approvals header shows
  the flagged count; a km trip under 30 km → the "$0 reimbursable" warning; `PATCH .../meals` to add a required
  field → new items enforce it. **Still deferred:** the SA field-schema editor UI; new categories beyond the
  7-value `ExpenseCategory` enum (need an enum migration). *(The interim approvals/list aggregation now also
  lifts onto the folder header — see the "Report-as-folder" §13 build note.)*

### Report-as-folder expense rework (built — EXP-001, Meeting 3, migration `20260619000000`; SAP Concur folder model)
The expense module moved from item-first to **report-as-folder**: a rep CREATES a named report (folder) and
adds items into it; the whole folder is submitted + reviewed as a unit. Built ON TOP of the prior tracks
(validation engine, frozen-FX, per-type fields) — none rebuilt. **The folder is a PURE grouping layer** — a
structural spec (`folder-agnostic.spec.ts`) locks that the pay-run seam, client-expense-doc, and dashboards
NEVER reference `expense_report_id`, and `pay_period_id` stays derived from the item's own `expense_date`, so
every money read counts an item once exactly as before (#1/#12 untouched — no regression).
- **Data model:** `expense_reports` (the dormant wrapper) becomes the live folder — **added `name`**, **dropped
  the vestigial `status`/`approved_by`/`approved_at`/`pay_period_id`** (folder status is DERIVED, not stored);
  **`expense_items.expense_report_id` → NOT NULL**; a **backfill** wraps any report-less items into
  `(submitter, rep, business-week Mon–Sun)` folders (`date_trunc('week', expense_date)`). Keep `name`,
  `submitted_by`, `rep_id`, `week_start`/`week_end` (a **label only** — never overrides an item's pay period).
- **Item state machine:** item create now lands in **`draft`** (was `submitted`) and **requires a folder**;
  `POST /v1/expense-reports/:id/submit` transitions the folder's `draft|sent_back` items → `submitted` (+ the
  approver notification, moved off create). Pure `folder-status.logic.ts#deriveFolderStatus` → `empty →
  needs_attention → draft → pending → approved → rejected` (aggregate of item statuses).
- **RBAC edit rule (§5, server-side):** the owner-capable writes floor at **`expenses:create`** with service
  authorization — the **OWNER** edits/deletes while **unapproved**; once **approved**, only **Admin/Super
  Admin** may correct (a Manager with `expenses:edit` is refused). Field-config CRUD stays `expenses:edit`.
- **Folder API** (`modules/expenses/`, new `ExpenseReportsService` + `folder-status.logic`, reuses
  `bulkReview` + the validation engine): `/v1/expense-reports` create/list(paginated, scoped, derived
  status+total+aggregated validation; `?awaiting_review=true` = the approval queue = folders with a submitted
  item)/detail(+items with per-item validation)/rename/**delete-cascade** (422 if any approved)/**submit**/
  **review** (bulk over items). No new permission.
- **FE** (`features/expenses/`): `/expenses` is a **SegmentedControl "Folders | All items"** (folders =
  `FoldersTable` with derived status + total + flagged count + admin row quick-actions; "All items" = the
  kept flat table + export). **New report** modal (Mon–Sun week pre-filled, pure `businessWeek`). The
  **workspace** `/expenses/reports/:id` = header (status + aggregated validation + Submit/Approve-all/Return-
  all/Reject-all/Rename/Delete) + **collapsible item rows** (hand-rolled per the `audit/HistoryTab` pattern —
  one expands at a time; inline Edit via the now edit-only `ExpenseForm`; per-item Review) + a full-width
  **"Add expense"** control that stays open for fast multi-add (`InlineItemForm`). Approvals page = the
  folder queue. Item creation is folder-only now, so `/expenses/new` + `ExpenseForm` create-mode were removed.
- **Verified LOCAL** (backend **716 tests** incl. `folder-status`, `ExpenseReportsService`, the folder-agnostic
  regression lock, and the owner/Admin+SA edit rules; tsc + contract regen 148 paths; FE gen:api + build +
  lint + stylelint + tsc + `businessWeek` vitest). Demo seed rewritten to create → submit → approve folders.
  Operator: `migrate deploy` (stacks on `20260618000000` — runs the backfill + NOT-NULL alter) + re-seed
  (`SEED_DEMO=yes`). Browser pass: create a report (week pre-filled) → add several items via the repeated Add
  control → the header shows the flagged count + derived status → Submit → it appears in the approver's folder
  queue → Approve-all (or open + per-item, incl. a foreign FX item) → an approved item edits only for Admin/SA,
  unapproved for the owner → delete cascades unapproved (422 if approved) → the pay run + a client expense doc
  read the same approved items unchanged. Verify at 360px. **Deferred:** a per-item "Add expense here" button
  between rows (the below-list control + fast multi-add covers the need); no `paid`-lock on an approved item
  (an Admin/SA correction never alters a FINALIZED pay run's frozen line — only not-yet-frozen reads).

### RBAC governance for admin surfaces + system-wide double-scroll fix (built — NO migration; seed-only)
A browser pass showed a **Sales Rep seeing Administration-area tabs** and the **Roles matrix unable to govern
some tabs**. Root cause: those surfaces were gated on **read** perms reps legitimately hold (`clients:view`,
`expenses:view`, `reports:view`), and two admin surfaces had **no permission of their own**. Fixed by proper
governance; the server was always the real gate (§5 — this was a visibility leak, not a security hole).
- **Two new RBAC modules — `km_rates` + `product_types` (seed-only; NO Prisma migration; the 6 grid actions
  already exist).** Added to `common/rbac/rbac.constants.ts#MODULE_KEYS` (18 → **20**) + `bootstrap.ts`
  `MODULE_NAMES`; the grid loop auto-creates their 6 perms; `ADMIN_GRANTS` gains `km_rates:{view,edit}` +
  `product_types:{view,edit}` (Super Admin auto). **Re-pointed** `km-rate.controller` (`expenses:view/edit` →
  `km_rates:view/edit`) and `ProductTypesController` writes (`commission:edit` → `product_types:edit`); the
  `GET /v1/product-types` reference read stays **permission-free** (form dropdowns). **Managers intentionally
  lose km-rate management** (they held `expenses:edit`; km rates are org config).
- **Off-grid perms are now controllable in the Roles matrix.** `PermissionMatrix.tsx` renders an **"Additional
  permissions"** section for every permission whose action ∉ the 6 grid columns (`reports:business`,
  `notifications:broadcast`, generic), each its own checkbox; the module-row "select-all" (`idsForModule`) now
  covers **grid actions only** (kills the old indeterminate leak where the row toggle secretly swept them). The
  two new modules appear as normal rows automatically (no FE change).
- **Sidebar / hub re-gated so reps stop seeing admin config** (`Sidebar.tsx`, `AdminHomePage.tsx`):
  `ADMIN_CARD_PERMS` drops `clients:view`; Clients/Products → `clients:create`; Product Types →
  `product_types:view`; KM Rates → `km_rates:view`; **Reports moved to the Dashboards group** (reps keep it
  via `reports:view`, so the Administration group is now truly admin-only and vanishes for reps). The two admin
  pages' `useCan` gates re-pointed to the new perms (`KmRatesPage`, `ProductTypesPage` — the latter now
  view-gates the page + edit-gates Add/row-Edit). Clients/Products pages + backend unchanged (`clients:view`).
- **Double-scroll / footer fix (system-wide).** The shell is a correct single-scroller with a pinned footer;
  wide/tall **tables** were the culprit (`overflow-x:auto` → a phantom both-axes scroll container with sticky
  headers anchored to it, colliding with the footer). Fix = **bounded self-scrolling panes**: `PermissionMatrix
  .scroll` → `overflow:auto` + `max-height:72vh`; the shared `Table` gained an opt-in **`maxHeight`** prop
  (adds `.pane { overflow:auto }` + inline max-height) threaded through `DataTable` with a **default `'72vh'`**,
  so every full-page list is contained (sticky header works, footer never overlapped) while short lists stay
  under the cap (unchanged) and modal/embedded `Table`s (no `maxHeight`) are untouched.
- **No migration** (modules/perms are seeded rows). **Operator: re-seed bootstrap** (idempotent — adds the 2
  module rows + 12 perms + Admin grants; SA auto). **Verified LOCAL:** backend 716 tests + build + contract
  regen (148 paths; description-only diff); FE gen:api + build + lint + stylelint green. Browser pass: a rep
  no longer sees the Administration group (deep-link `/admin/km-rates` → AccessDenied); the SA Roles matrix
  shows KM Rates + Product Types rows + the Business/Broadcast toggles; the matrix + long lists scroll within
  their own pane with the footer clean (360px + light/dark).

### Per-client commission rates + the client price chart (built — review items 5/12/19; migration `20260622000000`)
Commission tier schedules and flat rates can now be scoped to ONE CLIENT, effective-dated by the same
supersession as everything else, with the **global row as the fallback**. Reuse this shape; the invariant
framing below is load-bearing.
- **Not a #3 violation.** Scoping commission rates *by* client reads nothing from `client_billing_rates` —
  it stays the rep-commission stream, scoped by client exactly like `incentives.scope_client_id` and
  `km_rate_config`. A `Client` back-relation on a commission table *looks* like #3 on review; it is not.
- **#5 is preserved absolutely — the TALLY stays client-blind.** `commission-engine.service.ts` counts every
  internet activation across all clients into ONE number (the line is commented as forbidden to filter by
  client), then resolves the bracket via a memoised `bracketFor(clientId)` = `determineTier(internetTally,
  tiersByClient[clientId] ?? tiers)`. Per-client means a per-client **rate**, never a per-client tally.
  A regression spec (`#5 REGRESSION: the tally ignores clientId entirely`) locks it.
- **Schema (additive):** `commission_tier_configs.client_id` + `commission_flat_rates.client_id`, both
  nullable UUID FK → `clients` (RESTRICT) + an index. **No unique constraints** (supersession is procedural;
  Postgres treats NULLs as distinct). **`HoldbackConfig` stays GLOBAL** — a per-client split would need
  per-client rounding and would break the derived `advance + holdback === gross`. Deliberately out of scope.
- **Resolution** = the pure `commission/client-scope.logic.ts` (`scopeWhere`, `scopeKeyOf`, `selectForClient`,
  `selectEffectiveByScope`), generalising `selectKmRate`. Scopes key on `client_id ?? 'GLOBAL'` (spec mocks omit
  the field, so `=== null` would drop the global row). `common/effective-dating.ts` needed **zero changes** —
  it is scope-agnostic; only the `where` clauses and grouping keys changed.
- **`EngineConfig` keeps `tiers`/`flatRates` as the GLOBAL fallback** and ADDS optional `tiersByClient` /
  `flatRatesByClient`. Leaving the existing fields untouched is what lets all 14 original engine fixtures
  pass verbatim. `getEngineConfig(date)` **keeps its `(date)` signature** — ONE call per run, as-of close; a
  `clientId` parameter would let a single run straddle effective dates.
- **`PeriodResult.tierNumber` / `ratePerActivation` are now "the UNIFORM value, else null"** — the honest
  representation once clients can differ. Per-item `tierAtPayment`/`rateApplied` stay exact, so the frozen
  snapshot (#2) loses nothing; the pay-run drawer says *why* the line scalars are blank ("Mixed client rates").
- **THREE latent bugs this surfaced and fixed** (all would have corrupted other scopes): (1) the provider and
  `dashboards#effectiveTierBrackets` handed **ungrouped** headers to `selectEffectiveRate`, so a per-client
  row with a later `effective_from` would have become the GLOBAL schedule for everyone — the provider now
  groups by scope first, and dashboards read `client_id: null` explicitly (the indicative tier-progress
  ladder); (2) both `remove` paths re-opened bounded predecessors with **no client filter**, resurrecting
  another scope's superseded row — now scope-bound. Bootstrap idempotency guards gained `client_id: null`.
- **Engine purity is now ASSERTED, not just documented** (`engine/engine.purity.spec.ts`, modelled on
  `billing.no-commission.spec.ts`): a source scan bans Prisma/DB/sibling imports, Prisma delegates, and any
  clock/randomness; behavioural tests assert zero constructor deps, identical output across instances, and
  that neither the config (incl. the per-client maps) nor the activation list is mutated.
- **`client_id` is immutable on edit** (like `rate_kind`/`product_type`); an unknown/inactive client is a 422
  from the shared `client-scope.util#resolveClientScope` — never a silent global write. List endpoints take
  `?client_id=` (a client id, the literal `global`, or omit for every scope). **No new RBAC**
  (`commission:view`/`edit`).
- **FE:** `features/commission/` gained a page-level **`ScopeSelector`** (All scopes / Global / one client)
  threaded to the tier + flat-rate sections; **`commissionKeys.tiers()/flatRates()` now carry the clientId**
  (without it the cache serves one client's schedule to another). Both modals share a **`ClientScopeField`**
  (mirroring `IncentiveModal`'s scope_mode radio) and pre-select the page scope; the "All scopes" view gains
  an "Applies to" column; an empty client scope reads "no schedule of its own — paid at the global rates".
- **Review #12 needed NO code (rejected a speed column).** Speeds are PRODUCTS: the sale-entry picker maps a
  client's products unconditionally, does not dedupe by `product_type`, and `Product` has no
  `@@unique(client_id, product_type)` — so `Internet 500Mbps` / `Internet 1Gbps` appear as separate options
  with no deploy. Client BILLING rates are per-product (per-speed pricing already works); commission rates
  are per-product_type, so all speeds of a client earn that client's tier rate.
- **Review #19 — the price chart** (`features/clients/priceChart.ts` + `PriceChart.tsx`): the rates panel is
  now a SegmentedControl "Current prices | Rate history". The chart is a **pure selection projection** (no
  arithmetic, #1; server-derived statuses, no date math) — one row per product with today's rate + the next
  scheduled change, then one row per client-wide rate (each bundle trigger its own row). **A product with no
  current rate stays visible and is flagged** — that is exactly the condition that 422s a statement as
  unpriced. Same `billing_rates:view` gate; both views share one query key so there is no second fetch.
- **Verified LOCAL** (backend **773 tests** — 19 engine incl. 5 per-client fixtures + the purity guard, the
  provider scope-grouping specs, and the service isolation specs; build + contract regen 149 paths; FE
  gen:api + build + lint + stylelint + 61 vitest incl. `priceChart.test.ts`). Operator: `migrate deploy`
  (additive — existing rows keep `client_id = NULL` = global, so behaviour is **unchanged** until a
  per-client row is added). Browser pass: Commission Config → scope to a client → add a tier schedule + flat
  rate → a rep selling for that client AND another is paid each client's rate off ONE shared tally (the
  drawer shows "Mixed client rates"); the client record shows the current price chart; adding
  `Internet 1Gbps` under a client makes it selectable on sale entry with no deploy.

### Weekly client billing + the wide statement line (built — review items 4/7/8/9; migration `20260623000000`)
The client statement now reproduces the workbook Redwave actually sends (`docs/uat/billing-target-format.md`,
verified against `docs/uat/Sample Billing for Client.xlsx`). Three defects, one cause: the line was too narrow
and only ONE rate kind was priced. Still **client-bill only** (#3 — `billing.no-commission.spec` green, and it
now scans the two new files automatically).
- **`billing_periods` — billing has its OWN calendar.** Weekly **Mon–Sun**, sequential `period_number` =
  "Bill 17", seeded for 2026 by the pure `modules/billing/billing-periods.seed-data.ts` (anchor Mon
  `2026-01-05`). Deliberately NOT the pay period: pay periods run **Sun–Sat biweekly**, so a bill straddles
  two of them. Statements + invoices gained `billing_period_id`; **`pay_period_id` relaxed to nullable** so
  documents issued before the change keep theirs. `GET /v1/billing-periods` (`billing:view`, read-only +
  seeded, like pay periods). **No new RBAC permission.**
- **Every rate kind is applied now** (`statement.service#priceClientPeriod`, ONE rate read split by kind):
  internet = the product rate on the internet product (per speed); **TV/HP = the client-wide `tv_addon` /
  `hp_addon` if in force, ELSE the TV/HP product rate** — the add-on WINS, they never stack, so today's
  product-rate data (per `docs/rate-grid.md`) bills identically and a client migrates by simply adding an
  add-on rate; `bundle_bonus` unchanged; **`spiff`** is client-wide + date-bounded by its own
  `effective_from`/`to`, and that window is FROZEN on the statement (`spiff_from`/`spiff_to`) so the column
  header reproduces on a re-render. Everything else priced lands in **`other_total`** (never dropped).
  **A product priced by no kind at all is still a 422** with `unpriced[]`.
- **The line is the client's row** (`client_statement_lines`, all new columns nullable + `sort_order`):
  sale_date · rep_code · rep_name · customer first/last · address · channel · product_name ·
  has_internet/tv/home_phone · internet_rate · tv_rate · hp_rate · bundle_bonus · spiff · other_total ·
  line_total. **`line_total` is the EXACT sum of the six components** (spec-locked over many compositions).
  `statement.logic.ts` stays pure; it gained `splitCustomerName` as the LEGACY fallback only.
- **`sales.customer_first_name` / `customer_last_name`** — the bill prints them as separate columns. Captured
  on the sale form + the `sales_entry` import target; **`customer_name` is DERIVED** from the pair in ONE
  helper (`sales.service#customerNameFields`) so the two can never drift. Sales entered before the split are
  split at generation.
- **The Excel IS the target format** (`statement-excel.renderer`): 17 columns, header on row 2, **summary
  strip on row 1** as live `COUNTIF` / `SUBTOTAL(9,…)` over an **autofiltered** range — so the client's
  filtering updates the totals, exactly as the source workbook does. Real Date + Boolean cell types (so
  `COUNTIF(…,TRUE)` matches). An **"Other" column appears only when a row carries one**, keeping the default
  output at exactly 17 columns. Read-back assertions in `renderers.spec` lock the layout.
- **The UI still computes nothing.** A server-computed `summary` (counts + column totals via
  `statement-summary.logic`, summed from the FROZEN lines — never re-priced) drives the detail page's strip
  and the preview banner. `StatementLinesTable` is the wide row-per-sale table; the pickers, list, preview and
  reconciliation all moved to billing weeks (`useBillingPeriods`, `Bill 27 · Jun 29 – Jul 5`).
- **Forward-only, per the immutability rule.** Nothing rewrites an issued document: legacy statements keep
  `pay_period_id` + narrow lines and still download as issued; **regenerate** to get the new format (a new
  gapless number supersedes the prior version). The business dashboard attributes a bill to the pay period
  containing its **Monday** (`stmtIn`), so revenue trends keep working across both shapes.
- **Verified LOCAL** (backend **805 tests** incl. the add-on-wins/product-fallback pair, the spiff window, the
  six-component sum, the 17-column + summary-strip + autofilter read-back, and the billing-week generator;
  build + contract regen 150 paths; FE gen:api + build + lint + stylelint + 61 vitest). Operator:
  `migrate deploy` (additive; stacks on `20260622000000`) + **re-seed bootstrap** (adds the 2026 billing
  weeks). Browser pass: add a VF `spiff` for the week + confirm the TV/HP rates → enter sales across
  Mon 2026-06-29 → Sun 2026-07-05 with mixed TV/HP → generate that bill → the detail shows the strip + wide
  lines → download the Excel and compare with the sample; a sale on the following Monday falls into the NEXT
  bill even though the pay period has not rolled.

### Export naming, the sales export shape, and sale-detail navigation (built — review items 6/10/11; NO migration)
A UAT pass on the exports. Two of the three were latent bugs with non-obvious causes; record them so they
are not reintroduced.
- **`lib/export/exportFilename.ts` is THE naming convention** — `redwave-<source>[-<period>]-<generated>`
  (e.g. `redwave-sales-2026-07-01_2026-07-23-20260723`). Pure, deterministic (the caller passes
  `generatedOn`, so it never reads a clock), slug-safe. **Every** client-generated file goes through it:
  sales · clients · products · reps · expenses (+ grouped) · import templates · report exports. The reports
  feature keeps its thin `exportFilename(type, today)` wrapper but now DELEGATES to the shared one.
  `exportRows`/`ExportMenu` still take a plain `filename` string — one seam, callers build it.
- **BUG 1 — client-side Excel export produced NO file.** `write-excel-file` **v4** removed the `fileName`
  option: the call now returns `{ toBlob, toFile }` and downloads ONLY via **`.toFile(name)`**.
  `exportRows` still passed `{ fileName }` **behind a hand-written cast that defeated the real types**, then
  `await`ed the returned object — not a thenable, so nothing happened, silently, with no error. Fixed by
  calling `.toFile()`; the cast is now narrowed to the matrix argument ONLY so the real return type still
  applies and the next breaking change fails the build instead of the user.
- **BUG 2 — `download (5).xlsx`.** `enableCors` in `main.ts` had **no `exposedHeaders`**. The browser hides
  every response header from JS cross-origin, so `downloadFile`'s `Content-Disposition` read was always
  null in production (FE on `app.` → API on `api.`) and it fell through to its literal `'download'`
  fallback. Fixed with `exposedHeaders: ['Content-Disposition']` on **both** branches. This affected EVERY
  server-rendered file (statements, invoices, expense documents, import error reports, signed PDFs) — it
  only manifests in production, never through the dev proxy, so keep the header when touching CORS.
- **The sales export uses the CLIENT BILL's column shape** (`features/sales/saleExport.ts`, pure +
  unit-tested): Sale ID · date · customer · Channel · Client · **Product (the internet speed)** ·
  Internet/TV/Home Phone flags · a rate per component · Other · Total · greenfield · status — replacing one
  `"Internet, TV, Home Phone"` cell. Same component split the statement renderer uses (internet =
  catalogue behaviour `tiered`/`greenfield`; TV/HP = the `is_system` keys; everything else → **Other**), so
  a sales export reads beside a bill. **The money is the FROZEN COMMISSION snapshot** (`rate_applied`) — it
  is deliberately **BLANK on an unpaid sale** (a zero would read as "earned nothing") and **no client
  billing rate is read here** (#3): a rep's export never reveals what the client is charged. Summed with
  `sumMoney` (integer cents, #1). `saleExportRowAccessor` caches per sale identity so the ~9 component
  columns project each row once. **The on-screen table is unchanged** — this is the export only.
- **`SaleItemResponse` gained `product { name }`** (`SALE_INCLUDE` now nests the product) — the type key
  alone cannot name a speed. Also used on the Sale detail, which showed only a type label.
- **Sale detail gained header NAVIGATION** — "Enter sale" (`sales:create`) + "All sales", so entering one
  sale leads straight into the next. The actions that act on THAT sale (validate/greenfield/delete) stay
  with the record.
- **Verified LOCAL** (backend 805 tests + build + contract regen 150 paths; FE gen:api + build + lint +
  stylelint + **76 vitest** incl. `exportFilename` and `saleExport`). **No migration, no new permission.**
  Operator: redeploy the API for the CORS header. Browser pass: Sales → Export Excel actually produces a
  file named `redwave-sales-….xlsx` (it produced nothing before) with the component columns — a paid sale
  shows rates, an entered one shows blanks; Billing → download a statement → `STMT-00001.xlsx`, not
  `download (n).xlsx`; Sale detail → "Enter sale".

### Expense UAT batch — office origin · per-unit caps · one folder per week · category grouping (built — items 13-18; migration `20260624000000`)
Six findings from an expenses UAT pass. Reuse the patterns; the framings below are the load-bearing part.
- **#14 — "Invalid input" on empty OPTIONAL fields (a form-state bug, not a DTO one).** RHF registers a
  `field_values.<key>` the moment its control MOUNTS, so an untouched optional field held `undefined` while
  the zod schema demanded `z.record(z.string(), z.string())` → the whole record failed. Fixed on the FORM
  side, per the finding: `DynamicFields` now registers with `defaultValue=""`, and the record accepts
  `string | undefined` (required-ness is enforced by the superRefine, which reports against the FIELD with
  its label — never by the record's value type). `pickNonBlank` already strips blanks from the payload.
- **#17 — the meals soft cap is PER MEAL, so ONE item may cover a day's meals.** A $30 per-item cap flagged
  a combined lunch+dinner item, pushing reps to split what is one receipt into two rows. A field def may now
  declare **`multiplies_cap`** (number fields, at most one per category — `assertFieldDefs` enforces both):
  its value SCALES `amount_soft_cap`, so a `meals_count` of 2 is judged against $60. Bootstrap seeds
  `meals_count` on meals. **A blank / non-numeric / <1 count falls back to 1**, so a malformed entry can
  never LOWER the bar. Config-driven — no category is special-cased, and a category without a multiplier is
  bit-for-bit unchanged. Mirrored in the FE engine (`validation.ts`, exact integer cents).
- **Seeding now MERGES a field schema instead of skipping it.** The old rule ("never clobber a customized
  schema") meant an already-seeded deployment could NEVER receive a default added later — `meals_count`
  would never arrive. Bootstrap now appends only seed-default fields the stored schema lacks (matched by
  key), preserving SA fields, their order and the SA's cap.
- **#16 — one folder per rep + week.** `ExpenseReportsService.create` RESOLVES to the caller's existing
  folder for the same `(submitted_by, rep_id, week_start)` (oldest first — the ORIGINAL, not the newest
  duplicate) and returns it with its LIVE aggregates + **`reused: true`**, rather than minting a duplicate.
  A week is one container by design; two folders is how items get submitted twice or missed at review. No
  migration, no unique constraint — a null-rep folder and an admin creating on behalf keep working.
- **#15 — km trips DEFAULT to the office origin.** New singleton **`expense_settings`** (office address +
  optional lat/lng, all nullable) mirroring the `SecuritySetting` lazy-row pattern. `GET /v1/expense-settings`
  is **authenticated with NO permission** (every rep's km form reads it — it is an org address); `PATCH` is
  `settings:edit`. `KmItemFields` fills stop 0 in a SEPARATE effect (the settings fetch can resolve after
  mount) and **only when blank**, so editing an existing km log never rewrites its origin. It is a default,
  not a lock. Admin surface: an `OfficeOriginCard` on `/admin/km-rates` — origin and rate answer the same
  question. **No new RBAC module.**
- **#18 — grouping gained a CATEGORY dimension.** `GroupMode` += `'category'`; `groupItems` takes optional
  `configs` to label the bucket (humanized-key fallback) and sorts category buckets by label while date
  buckets stay newest-first. The grouped export's first column follows the dimension ("Category" vs "Period").
- **#13 — the km-rate refusal now links to its fix.** The 422 is CORRECT (the server will not invent a price,
  and deliberately will not fall back to the rep rate — #3), so the UI stops burying it in a toast:
  `MissingKmRateBanner` lists the unpriced DATES (deduped — a rate covers a date, not an item) and links to
  `/admin/km-rates`. Mirrors the billing `UnpricedBanner`; the structured `missing_km_rate[]` is read off
  `ApiError.details`.
- **Verified LOCAL** (backend **817 tests** incl. the per-unit cap + its fallbacks, the multiplier guards and
  folder resolution; build + contract regen 151 paths; FE build + lint + stylelint + **85 vitest** incl.
  `format.test.ts`). Operator: `migrate deploy` (additive singleton table) + **re-seed bootstrap** (merges
  `meals_count` into the meals schema), then set the office at `/admin/km-rates`.

### Import — value vocabulary, multi-type rows, sheet/header detection, dry-run preview, opt-in create-missing (built — items from the UAT file; migration `20260625000000`)

**The bug.** An admin uploading `docs/uat/Sales Upload.xlsx` (16 historical sales) got a batch where **all
16 rows were `error`**, so the reconcile gate refused the commit. Parsing, auto-mapping and cleaning were
all correct — 9/9 headers mapped, dates → `2026-06-01`, money → `400.00`. The failure was entirely in
CLASSIFICATION: the `Product type` column reads `Internet` (11×), `Internet, TV` (3×) and
`Internet, TV, Home Phone` (2×), while `classifyHistoricalSaleRow` compared the raw cell to a catalogue key
with exact, case-sensitive `Set.has()`. So `Internet` ≠ `internet` failed on capitalisation alone, and a
multi-type cell failed twice over. The message — `no Internet, TV product for client VF — import products
first` — was actively misleading: the products existed, the *string* didn't match, and it sent operators
off to re-import their product master for nothing.

**Cause.** The pipeline normalised **column names** (aliases → mapping) and **cell formats** (dates, money,
codes) but never normalised **cell values** against the system's own vocabularies. The live-sales target had
half-solved this locally with `splitProductTypes` (comma-split + lowercase), which is why `sales_entry:sales`
would have accepted the same file — proof the fix belonged in a shared layer, not one classifier.

**What was built.**
- **`value-vocabulary.logic.ts`** (new, pure) — the missing layer. Resolution is layered because `/` is both
  a separator and a legal label character: the WHOLE cell is matched exactly first (so a custom
  `TV/Streaming` type survives), then split on `,;|`⏎, and only a fragment that still fails is split on
  `/` `+`. Vocabularies are **catalogue-driven** (`buildProductTypeVocab` from `product_type_catalogue`), so
  an SA-added `standard_addon` — "Protection Plan" → `protection_plan` — resolves with no code change.
  An ambiguous or unrecognised value stays **unknown rather than guessed** (`Internet TV` → unknown,
  `Fibre Optic` → unknown): a wrong guess silently mis-files a sale.
- **`normalize.ts`** — the single `normalizeToken` fold, now shared by header matching and value matching so
  the two can never drift.
- **Historical sales take a multi-type row.** `product_type` → **`product_types`** on
  `master_migration:sales`; one row becomes ONE sale with N `sale_items`. `loadMapping` carries a rename
  shim so an existing saved mapping doesn't silently lose the column. SALE-001a is deliberately NOT applied
  here — it is an entry rule, and history may record a TV-only household.
- **The money rule.** A row's `billed_amount` is ONE household figure, so it is recorded **exactly once, on
  the base item** (tiered/greenfield, else the first) with the rest NULL. Never divided: splitting would
  invent an attribution the file never stated and couldn't round cleanly ($350 over 3 items). Σ therefore
  equals the file's own column total, which is what the Business dashboard sums.
- **Every other target** got the same treatment via its own vocabulary (`market`, `rate_kind`, rep/sale
  `status`, a product's `product_type`), plus a **`bool` FieldType** (`coerceBool`/`isTrue`) replacing the
  per-handler regexes.
- **Parser tolerance** — sheet selection and header-row detection, both SCORED against the target's own
  aliases rather than guessed positionally, so an Instructions tab or a title banner no longer becomes the
  header row. An explicit `sheet` always wins; with no expected fields the old behaviour is unchanged.
- **Dry-run preview** — `POST /v1/imports/preview` (rides `import:create`, writes nothing). The
  parse → map → clean → classify sequence was extracted from `stage` into a shared private `analyze()`, so
  the preview can never disagree with what staging actually produces.
- **Grouped issues** — `group-issues.logic.ts` collapses identical problems (folding out quoted values and
  codes) so 16 rows failing one way read as ONE fixable thing. Stored in `error_summary` (already JSON — no
  migration) and surfaced by `IssueGroupsBanner`, following the `UnpricedBanner` pattern.
- **Mapping assignment is globally scored**, not first-come-first-served — a field declared early could
  previously capture a column a later field matched far better (`client_code`'s "code" alias swallowing a
  `Rep code` column).

**Verified LOCAL:** **909 backend tests** (113 suites, up from 817) + lint + build + contract regen; FE
build + lint + stylelint + 85 vitest — all green. `uat-sales-file.spec.ts` rebuilds the real file's exact
shape (its verbatim product/amount pairs, including the one $280 row) and locks the outcome: **16 rows → 23
sale_items → Σ 5880.00**, gate open; and with an unknown type, ONE grouped error that does *not* say "import
products first". **Operator: `migrate deploy`** (one additive boolean, defaulting to today's behaviour).

**Opt-in auto-creation of referenced master data (`create_missing`, migration `20260625000000`).** A real
go-live file references clients/reps/products that don't exist yet, so a second pass added an OPT-IN:
`create_missing` on `master_migration + sales` turns a missing client / rep / product from an `error` into a
MATCHED row carrying a `will create …` note, and the commit creates the record inside the same transaction.
The lines that matter:
- **Migration only.** The service returns **422** if the flag is set on any other target — above all LIVE
  sales, where an invented rep or product would flow straight into the tier tally and the pay run (#5).
- **The catalogue is never extended.** An unresolvable product TYPE stays an error with or without the flag:
  `product_type_catalogue` is Super-Admin-governed configuration (#10), not something a file may add to.
- **Nothing priced is invented.** A created product gets NO `client_billing_rate` (#3) and no money field;
  records are minimal and obviously provisional (named after their own code) so an admin completes them in
  Clients & Products / HRM afterwards. A created rep's hire date is the row's own `sale_date` — the only
  defensible value in the file — and rep codes are still never reused (#11).
- **The flag is PERSISTED on the batch** (hence the migration): classification re-runs on remap and on a
  single-row reconcile edit, and without it those re-runs would judge rows under the opposite rule and
  silently flip an opted-in batch back to `error`.
- **The preview warns before anything is staged**, listing the exact clients / reps / products by code. With
  the flag OFF the same list is shown as information ("these don't exist yet"), which beats leaving the
  operator to decode N identical error rows. A matched row's note is styled as information, not danger.

**Deferred.** The `mixed` import_type is still unsupported.

### Import — real-world file shapes: column-per-type products, rep aliases, no-MPU matching (built — migrations `20260626000000` + `20260627000000`)

**What prompted it.** A staged `client_report + sales` batch showed 3/3 rows outstanding with "no MPU ID —
manual match required", and the Column mapping panel displayed nonsense (MPU ID → TV, Customer → Agent ID).
Reading Redwave's own working files (`docs/uat/Client billing report.xlsx`, `Payroll report.xlsx`) explained
all of it and turned up three more mismatches between what the system expected and what the business
actually keeps.

**MPU ID, settled.** It is the PARTNER's per-house identifier (SRS glossary), printed on the remittance file
they send. CTI and VF supply it; **RF Now does not**, and neither do Redwave's own sheets. It is optional
everywhere — `SALE-001` says "where available", the column is nullable, the Sale ID uses it "if provided".
Redwave never invents it. But bulk validation matched on it **and nothing else**, so a file without one
failed every row, which is exactly what the screenshot showed. `IMP-004` says match on MPU "where
available"; the where-it-isn't path had never been built.

**Four fixes.**
- **The mapping panel was showing a fiction.** `MappingEditor` recomputed its OWN mapping with a crude
  normalized-contains match that ignored the target's field aliases, while the copy claimed "the server
  auto-suggested a mapping at upload" — and Apply would have committed that guess over the server's correct
  one. The reason it re-guessed: the applied mapping was only ever RETURNED by stage/remap, never stored, so
  a detail-page refetch lost it. `import_batches.applied_mapping` now persists it, remap updates it, and the
  panel renders exactly that. The client-side `guess()` is deleted.
- **Column-per-type products** (`product-columns.logic.ts`). The real files give each type its own true/false
  COLUMN (`Internet | TV | Home Phone`) rather than a list cell — no target could read that. Detection is
  **exact** (`resolveVocabExact`) precisely so `"Internet Rate"` is never mistaken for the internet flag, and
  an explicit list cell still WINS per row; the flags are the fallback, which is what makes the real file's
  `Product` column ("Fibre 1gig/2.5gig", a marketing name that resolves to nothing) harmless. Both layouts
  are supported — nothing about the single-cell format changed.
- **Rep aliases** (`reps.external_code`). The files call a rep `Redwave20`; the system knows them as
  `RW-D-0001`. An optional, editable, UNIQUE alias now resolves alongside `rep_code` in every import path
  (classification and both commit handlers). `rep_code` is untouched and still the immutable never-reused
  business key (#11) — this is a second lookup key, not a rename. It is set via the reps import
  (`master_migration:reps` gained the column); there is no rep create/edit form in the UI to add it to.
- **No-MPU matching** (`sale-matching.logic.ts`). A row without an MPU is matched on customer name +
  address + date. The rule that governs it: **a fuzzy match never auto-validates a sale**, because
  validating the wrong one pays the wrong rep. Only an unambiguous strong candidate auto-matches — one that
  clears the threshold AND leads the runner-up by 20 — and everything else comes back with its scored
  candidates and the reasons they scored, for the operator to confirm (SALE-007's "surfacing only
  mismatches", with the candidates already found). Address comparison keys on house number + street stem so
  `Dr` vs `Drive` agrees; names key on surname + first initial so `M. Thibault` matches `Mark Thibault`. The
  case that proves the design is the **spouse**: same surname, same address, different sale — indistinguishable
  by score, and correctly refused by the ambiguity guard rather than guessed. `client_report:sales` gained
  `service_address` (only that — the agent/product columns were deliberately not added).

**Verified LOCAL:** **950 backend tests** (115 suites) + lint + build + contract regen; FE build + lint +
stylelint + 85 vitest — all green. `product-columns.logic.spec` uses the file's VERBATIM header row
(trailing spaces and all) and locks that the three Rate columns are never read as flags.
**Operator: `migrate deploy`** (two additive columns; both default to today's behaviour).

**Left alone deliberately.** The `mixed` import_type is still unsupported. `supplies_mpu_id` is still stored
but unread — matching now falls back on its own when a row has no MPU, so the flag is not load-bearing.
Templates are still only on the import home, not inside the wizard.

### Expenses — receipt + description relaxed per category, and inline row actions (built — migration `20260628000000`)

**Two small UX asks, one design rule each.**

**1. A meal may have no receipt and nothing to say.** The expense form demanded both, so a home-made meal
couldn't be entered at all. The fix is NOT a hard-coded exception for `meals`: receipt-requiredness was
already per-category config (`expense_field_configs.requires_receipt`), so **description now works the same
way** — a new `requires_description` column, defaulting to **true** so every existing category is unchanged,
and the **seed ships Meals with both relaxed**. Which categories relax is configuration a Super Admin owns
(#10), never a category key compiled into the app.

Three lines held while relaxing it:
- **Absent config = REQUIRED** everywhere (`requires_description !== false`), so an unconfigured or
  newly-added category never silently stops asking.
- **Relaxing the prose never relaxes the money.** A missing amount is still a blocking Alert and the soft
  cap still warns — spec-locked on both the server and the FE mirror.
- The server's enforcement moved from the DTO (`@MinLength(1)`) to the **Alert engine**, which is where the
  equivalent receipt rule already lives, so one mechanism now governs both. `assertNoAlerts` throws the same
  422. The DTO is optional and a blank description stores `''`; **display falls back to the category label**
  (`descriptionLabel`) so a list shows "Meals" rather than an empty cell that reads as missing data.

The copy says so warmly rather than just dropping the asterisk — an unexplained missing `*` reads as a bug,
not as permission: *"Optional — attach one if you have it. No problem if there isn't one (a home-made meal,
or a vendor that gives none)."*

**2. Row actions behind a kebab when the column is empty.** New shared `components/data/RowActions`
takes the same `MenuEntry[]` every table already builds and decides **at runtime**: **≤2 actions on a
desktop viewport render as real buttons**, more than that (Users has five) or any narrower viewport falls
back to the kebab. Deciding from the actual item count rather than per-table means a menu that later grows
past the threshold collapses back on its own instead of silently overflowing the column. All 11 kebab call
sites now route through it; the hand-rolled `DropdownMenu` + `IconButton` pattern is gone from feature code.
Two, not three, is the default: three crowds the tables that already carry many columns (Sales, Import rows).

**Verified LOCAL:** **955 backend tests** (115 suites) + lint + build + contract regen; FE build + lint +
stylelint + **89 vitest** — all green. **Operator: `migrate deploy` + re-run `prisma:seed`** (the seed's
update clause is what flips Meals; the column itself defaults to today's behaviour).

**Note.** The "Invalid input" shown on untouched optional fields in the reported screenshot was already
fixed at HEAD (`defaultValue=""` in `DynamicFields`, commit `e8977be`) — that screenshot came from an older
deployed build, so no further change was needed there.

### Expenses — one report folder per STAKEHOLDER per week, enforced by the database (built — migration `20260629000000`)

**The report.** Naimur saw three folders for the same business week. `create` already tried to prevent that,
but keyed on **`(submitted_by, rep_id, week_start)`** — which includes WHO TYPED IT IN. So a rep creating
their own folder and an admin creating one "on behalf of" that same rep produced TWO folders for one rep's
week, each invisible to the other's dedup check. A folder's identity is **whose expenses it holds**, not who
opened it.

**The stakeholder rule.** `rep_id` set → the folder belongs to that REP, whoever opened it. `rep_id` null →
it belongs to the USER (an admin expensing their own, with no rep record). `create` now keys on that, so an
admin opening a folder for a rep who already has one **resolves to it** instead of making a second.

**Enforced in the DB, not just in code.** Two PARTIAL unique indexes —
`(rep_id, week_start) WHERE rep_id IS NOT NULL` and `(submitted_by, week_start) WHERE rep_id IS NULL`. Two,
because a plain unique on `(rep_id, week_start)` would not constrain the null-rep rows at all (Postgres
treats every NULL as distinct). This also closes the **create race**: `findFirst`-then-`create` is not
atomic, so two rapid submits could both miss the existing row. **Prisma cannot express a partial index**, so
they live in raw SQL and are invisible to `schema.prisma` — a comment on the model warns that `migrate dev`
will offer to drop them as drift and that the offer must be refused.

**Existing duplicates are merged by the migration**, because a unique index cannot be created over duplicate
rows. Items are moved onto the keeper (the OLDEST folder in each group, so the one people have been using
survives) and only THEN are the emptied folders deleted — the schema has no cascades and the DB RESTRICTs,
so deleting a folder still holding items would fail rather than lose them.

**A security consequence of the re-key, handled.** Reuse now returns *another person's* folder together with
its live aggregates, so `create` gained a scope check on `dto.rep_id`: a caller outside `all`/roster scope
gets **403** instead of a readout of that rep's totals. There was no such check before, because before, the
call could only ever return the caller's own folder.

**Two UI truths.** The success toast said "Report folder created" even when the server had returned
`reused: true` — reporting a creation while landing the user on a folder that already has items is how
someone concludes the app made a duplicate; it now says *"Opened your existing folder for this week."* And
the folder list's Rep column, previously shown only to `hrm:view` holders, is now **forced on whenever the
loaded rows span more than one stakeholder** — after this change two rows for one week can only mean two
different people, which is exactly when the list must say whose.

**Verified LOCAL:** **959 backend tests** (115 suites) + lint + build + contract regen; FE build + lint +
stylelint + 89 vitest — all green. The regression is spec-locked: an admin creating on behalf of a rep who
already has that week resolves to the existing folder and calls `create` zero times.
**Operator: `migrate deploy`** — note it MERGES existing duplicate folders as described.

### UAT-file audit fixes — the client-facing Agent ID, and the demo seed that could not run (built — migration `20260630000000`)

**Where this came from.** The four `docs/uat/*.xlsx` workbooks had never been parsed — the packets in
`docs/claude-code/` were written against their *descriptions*. Parsing them cell-by-cell (formulas included)
produced `docs/claude-code/system-audit.md` and turned up two defects in shipped code, fixed here. The other
findings are packet work and are sequenced in that document.

**1. The client statement printed the wrong Agent ID.** `Client billing report.xlsx` cell `B3` is
`Redwave20`, resolved to a name by an `XLOOKUP` over the client's own 43-agent roster — that is
**`reps.external_code`**. We froze and printed `reps.rep_code` (`RW-D-0001`) in the column headed
**Agent ID**, so a partner reconciling our statement against their roster could not match a single agent.
`docs/uat/billing-target-format.md` documented it as `rep_code`, which is how it was built that way; that
line is corrected. Notably the existing fixtures already used `rep_code: 'Redwave15'` — the intent was
always the partner code, only the wiring disagreed.

**Additive column, not a repointed one.** `client_statement_lines.rep_external_code` is **new and
nullable**, and the renderer prints `rep_external_code ?? rep_code`. Repointing the existing column at a
different source would have left one column meaning two different things depending on issue date, and would
have changed what an already-issued statement re-renders as — the mutation the append-only rule forbids
(#2 / §14.2). With a new column, every historical line keeps NULL and re-renders byte-identically, and the
same fallback is the correct runtime answer for a rep with no partner code yet (`external_code` is nullable;
reps are created by import). **No backfill, deliberately** — re-issuing a corrected statement is the
sanctioned path, and that call is Redwave's, not ours. Spec-locked both ways: the partner code is printed,
and a line without one still renders its frozen `rep_code`. Reconciliation and pay-run lines are
**untouched** — those are the rep stream, where `rep_code` is the right identifier.

**2. `SEED_DEMO=yes` could not complete.** `demo.ts` called `documents.upload(dto, stubPdf, sa)` against a
**two**-argument `upload(dto, user)` whose first act is `files.claim(dto.file_path, …)`. It was not merely
argument drift: the documents module had moved to the claim-based pipeline, where `upload` takes a
*previously registered path*, never bytes — so no argument fix alone would work. The seed now registers the
stub PDF first: through the **real `FilesService`** when storage is configured (bytes + row + audit), and as
a metadata-only `stored_files` row when it is not — `claim` is a pure DB check, so the demo still gets a
signable document and only the bytes are absent, which the `…/file-url` endpoint already degrades on.
`FilesService` is a deliberate 503 without storage and must not be softened to accommodate a seed.

**Why it stayed hidden, and the hole closed.** `tsconfig.json` includes `src/**/*` only and the seed runs
`--transpile-only`, so `prisma/` and `scripts/` were never typechecked. **`tsconfig.json` could not simply
be widened**: with `src` alone TypeScript infers `rootDir: src` and emits `dist/main.js`, which is what
`start:prod` runs — adding `prisma/` moves the emit to `dist/src/main.js` and breaks production start. So
the wider net is a separate **`tsconfig.typecheck.json`** (`noEmit`, includes `src` + `prisma` + `scripts`)
behind **`npm -w backend run typecheck`**. It passed with zero errors once the seed was fixed, so nothing
else had drifted.

**Two latent wipe bugs found while making the seed re-runnable.** `wipe.ts` deleted `signature_requests`
without first deleting `signature_fields`, which references them — no cascades and the DB RESTRICTs, so any
placed field would have made `seed:reset` fail outright. And `stored_files` was not wiped at all, so each
demo run would leave an orphan row. Both added.

**Verified LOCAL:** **961 backend tests** (115 suites, +2 new) + typecheck + lint + build + contract regen;
FE build + lint + stylelint + 89 vitest — all green.

**The `mfa.service.spec` flake, diagnosed and fixed while it blocked this gate.** It fired on three separate
full runs here, always the same two tests. The cause was **not** the TOTP window that §12 assumed: there is
no `testTimeout` in the jest config, so Jest's **default 5 s** applied, while `enable()` bcrypt-hashes **ten
recovery codes at cost 10** and those two tests then verify against the hashes — 4.5 s and 3.5 s on an idle
machine, over 5 s under a parallel suite. They were the only two slow enough to cross it, which is exactly
why the failure looked load-dependent and passed on a standalone re-run. Fixed with `jest.setTimeout(30_000)`
in that spec, keeping the real bcrypt cost under test rather than weakening it to fit an arbitrary limit.
**Operator: `migrate deploy`** (additive nullable column, no backfill, no downtime).

### Import — back-dated REP-stream config: km rates, tier schedules, commission flat rates (built — packet 04; migration `20260701000000`)

**The asymmetry this closes.** `effective-dates.util.ts` rejects a past `effective_from` with 422 across
every effective-dated config, which is correct — it protects closed periods (#10). But
`client_billing_rate` already had a sanctioned way in (`handlers/billing-rate.handler.ts`, described in its
own header as the audited migration path) and the **REP stream had none**. That is what broke UAT: Siam set
a km rate mid-week and every expense before that date became unpriceable. At go-live the same applies to
every historical rate and tier schedule — which is why this was worth doing before the packets ahead of it
in the original ordering.

**The guard is untouched.** This adds a SECOND, audited path — every row lands as an `import_rows` record
on a committed `import_batches` — it does not relax the first. Both live services still 422 a back-dated
create, and their specs now carry a DO-NOT-RELAX note pointing here, because the likeliest future mistake
is deleting those assertions as "obsolete" once the import can back-date.

**Three targets, not one, and not four.** `TARGET_FIELDS` is keyed `${source}:${import_type}` and each key
holds ONE flat field list that drives cleaning, mapping auto-suggestion and the template — so one pair per
row SHAPE. A single `commission_config` pair covering tiers + flat rates would have made nearly every
column optional and wrecked the header scoring that picks a mapping.

**`product_types` was dropped from the packet, deliberately.** `product_type_catalogue` has no effective
dating at all (`key`/`label`/`behaviour`/`is_system`/`is_active`) — the `parseEffectiveWindow` call in
`product-type.service` is for the optional INLINE flat rate, not the type. So there was no back-date guard
to bypass and nothing for this packet to fix. Bulk catalogue loading is a different feature, and the
catalogue stays SA-governed (§14 rule 7). Its own packet if Redwave wants it.

**One row = one whole tier schedule.** A schedule is a `commission_tier_configs` row owning N
`commission_tiers`, but every import target here is "1 row = 1 entity = 1 gate unit" — the reconcile gate
accepts or rejects a row on its own. Bracket-per-row would mean one bad row leaves a *partial* schedule and
the gate can no longer judge a row by itself. So the whole schedule travels in one cell
(`0-6:110|7-16:125|17-35:145|36+:160`), exactly as IMP-013 put a bundle's `product_types` in one cell for
the same reason (§14 rule 9). **Tier numbers are derived from the rate order** (highest rate = Tier 1,
Schedule C v2), so a file can never disagree with itself about which bracket is "tier 2", and the pure
`parseTierSpec` hands off to the SAME `validateTierBrackets` the live API uses — an import can never store
a schedule the UI would have refused. The classifier runs that parse at CLASSIFY time, so a bad cell is an
`error` the gate blocks before any write, not a throw mid-commit.

**Round-trip, not just a write.** The packet's requirement is not "a row was written" but "an expense that
predates today can now be priced" and "the engine picks the schedule up for a historical `sale_date`". So
the specs feed exactly what the handler wrote to the REAL selectors — `selectKmRate` and
`selectEffectiveRate` — and assert both directions: a date after `effective_from` resolves to the imported
row, and a date before it still resolves to nothing, so an import cannot retroactively price everything.

**Two invariants held explicitly.** The km handler writes `rep` and `client_bill` as separate rows on
separate scopes and nothing joins them (#3); the commission handler touches no `client_billing_rates` at
all. A client-scoped tier schedule scopes only the RATE LOOKUP — the internet tally stays cross-client (#5),
which is the engine's business and not the handler's. Rates are exact decimal STRINGS → Prisma `Decimal`,
never `parseFloat` (#1). A blank `client_code` is the GLOBAL row throughout, so a missing code is legal and
only a code resolving to nothing is an error. An unknown product type rolls the whole batch back rather
than being created (§14 rule 7).

**No new RBAC permission** — the three targets ride the existing `import:create` / `import:approve`, and
the commit transaction, `evaluateGate` and re-commit idempotency are unchanged. FE gets three `KINDS`
entries + three `TemplateDef`s, so the wizard, the downloadable template and the mapping editor field list
all appear automatically.

**Verified LOCAL:** 227 import tests (14 suites) incl. 13 new `tier-spec.logic` cases and 9 new
config-migration cases; full backend suite + typecheck + lint + build + contract regen; FE build + lint +
stylelint + vitest.
**Operator: `migrate deploy`** — three additive enum values, `ADD VALUE IF NOT EXISTS`, not used in the
same migration, so it is safe inside the migrate-deploy transaction (PostgreSQL 12+).

### Expenses — categories become CONFIG, not code (built — packet 10; migration `20260702000000`)

**Smaller than the packet assumed, because most of it already existed.** `expense_field_configs` was already
the category catalogue — `category_key` unique, label, receipt/description rules, per-type `fields[]`, soft
cap, `is_active`, with SA CRUD that could create a new key today. The only thing keeping the list closed was
that **`expense_items.category` was the `ExpenseCategory` enum**, so a new key was catalogue-only until
someone shipped a migration. `field-config.service.ts` said so in its own header. `category` is now a String
FK to `category_key`, and adding "parking" is a config change.

**Two of the packet's premises were wrong, both in our favour.** It said `meals` drives `multiplies_cap` —
it does not; `multiplies_cap` has been a **field-level** flag since the per-type-fields batch, bound to no
category name, so there was nothing to generalise. And its Postgres warning (`ALTER TYPE … ADD VALUE` cannot
be USED in the transaction that adds it) applies to **option A**, which this is not. Option B was taken, as
the packet recommended.

**Behaviour, never the name.** A new column `expense_field_configs.behaviour` (`km` | `standard`) is what
the code branches on — `expenses.service` (km log create/edit, the one-per-(rep,date) rule, the
server-authoritative amount) and `validation.logic`. So an SA-added category cannot silently acquire mileage
handling, and a renamed one cannot lose it. This mirrors `product_type_catalogue` (key + behaviour +
is_system), which solved the same problem for products — deliberately not a second pattern. `is_system`
locks the seven day-one categories. Spec-locked in both directions: a category **named** `km` with standard
behaviour gets no mileage handling, and one named `mileage` with km behaviour gets all of it, keeps its own
key on the item, and is covered by the same one-claim-per-day rule.

**The real migration trap was the column, not the enum.** `expense_items.category` is an enum column holding
live rows. `USING category::text` preserves every value verbatim — the seven enum labels are exactly the
seven `category_key`s, so no backfill and no data change — but the FK is only safe if the two sets actually
match. The migration therefore **verifies that before constraining**, raising a readable exception naming
the offending value rather than letting the constraint abort with a generic error. `ON DELETE RESTRICT`
matches the schema-wide no-cascades rule, so a category in use cannot be deleted out from under its items.

**Why the form layer may still key on the `km` string.** `behaviour` is deliberately **not settable through
the field-config API** — `create` and `update` build their `data` explicitly and never write it — so an
SA-created category is always `standard` and the seeded `km` row is the only km-behaviour category that can
exist. That is what lets `expenseForm.schema.ts` (zod, no config in scope) keep its shape rules keyed on the
key. It is safe by construction, not by luck, and `field-config.service.spec.ts` now locks it: if someone
exposes `behaviour` on those DTOs, those tests fail and force the form schema to be threaded in the same
change. The live validation mirror (`validation.ts`) and `ExpenseItemRow` already use behaviour.

**No pricing is touched.** Categories carry no rate; `amount_soft_cap` is an existing warning threshold,
unchanged. The FE needed no enum edit because `ExpenseCategory` was already an alias of the generated
schema type (§13.2) — it followed the contract automatically.

**Verified LOCAL:** 142 expenses tests (13 suites) incl. 8 new; full backend suite + typecheck + lint +
build + contract regen; FE build + lint + stylelint + vitest.
**Operator: `migrate deploy`** — changes a live column's type and adds an FK. Re-run `prisma:seed`
afterwards so the seven built-ins get `behaviour`/`is_system` (the migration sets them too, so this is
belt-and-braces on an already-seeded database).

### Billing — bulk statement generation (built — packet 06; NO migration)

**The gap Siam hit in UAT.** `billing-generation.controller.ts` exposed only `POST /v1/clients/:id/statements`
— one client at a time — so closing a billing week meant generating each statement by hand. New
**`POST /v1/billing-periods/{id}/statements/generate-all`** issues every active client's statement for the
week in one action, on the existing `billing:create` (Admin/Super Admin) — **no new permission**.

**It COMPOSES `generate()` per client rather than reimplementing anything** — pricing, gapless numbering,
FX freezing and supersession are all the existing code path. Three properties fall out of that, each
spec-locked in the new `bulk-statements.spec.ts` (13 tests):

1. **A failing client fails ALONE.** `generate()` owns its own `$transaction`, so a client with an unpriced
   product aborts only itself. That is the point of the batch: a partial run is the NORMAL outcome, and an
   operator fixes one rate instead of losing the week. The 422's structured `unpriced[]` is carried through
   into the per-client failure entry, so the UI links each failure straight to the rate screen that fixes it
   (§13.5) rather than reporting an opaque error.
2. **FX freezes PER DOCUMENT (#12).** Each `generate()` resolves its own client's currency at its own issue
   moment. The endpoint deliberately accepts **no batch-level fx override** — one rate spread across clients
   billing in different currencies is precisely the mistake #12 exists to prevent, and CTI is USD. A client
   needing a manual rate goes through the per-client endpoint. A spec asserts `generate` is never called
   with a 4th argument.
3. **Numbering stays gapless.** Clients are issued **sequentially**: `SequenceService.next` row-locks the
   counter so concurrent callers are safe regardless, but serial issue means the batch never contends with
   itself and the numbers within a run are deterministic. Specs assert 20 clients get 20 unique, strictly
   consecutive numbers, and that a mid-batch failure burns none.

**Bulk generation is NOT a bulk re-issue.** A client already holding an `issued` statement for the week is
**skipped** — never renumbered, never duplicated — so re-running after fixing a rate is safe. Correcting an
issued statement stays the deliberate per-client action, so a whole week can't be silently superseded by a
mis-click.

**One nullable that had to be handled honestly rather than cast away:** `client_statements.statement_number`
is `Int?` — null *only* on legacy rows issued before gapless numbering, which are immutable and so were
never back-filled. Such a client is still correctly skipped; the result reports `statement_number: null` and
the UI renders "existing statement". The generated entries assert non-null, which is true by construction
since `generate()` mints inside its own transaction.

**FE:** a secondary "Generate all" action on `/billing` (the primary stays the single-client generate, which
is also the only route to a re-issue) opening `BulkGenerateModal` — a week picker, then a result split into
three explicit groups (issued / skipped / failed) with each failure's unpriced products listed and linked.
The toast reports what actually happened; it never says "done" over a partial run.

**Verified LOCAL:** 13 new specs; full backend suite + typecheck + lint + build + contract regen; FE build +
lint + stylelint + vitest. **No migration** — this is an endpoint over existing tables.

### Small items — sales-export agent columns · geocoded office origin · expense-doc tie-out (built; NO migration)

Three long-standing gaps recorded as open after the UAT batch, cleared together. None needed a schema
change — in two of the three the columns already existed and only the wiring was missing.

**1. The sales export carries the agent.** `SaleResponse` exposed only `rep_id`, so the client-bill-shaped
export omitted the Agent ID / Agent Name pair the STATEMENT freezes — the two could not be read side by
side. `SALE_INCLUDE` now selects the rep and `attachPeriods` (the single shaper every sales read passes
through) flattens `rep_external_code` / `rep_code` / `rep_name` onto the response. The export prints
`rep_external_code ?? rep_code`, **the same fallback the statement uses**, so a sales export and a bill line
up agent-for-agent. Still no billing rate anywhere near it (#3).

**2. The office origin is geocoded.** `expense_settings.office_lat` / `office_lng` and the PATCH DTO already
accepted coordinates; only `OfficeOriginCard` never captured them, so the defaulted first km stop was an
address with no lat/lng and the server fell back to the rep's typed total. The card now uses Places
autocomplete (same `MAPS_LOADER_ID` / libraries as `MapStops`) and sends the coordinates, so the office
contributes to the server's authoritative route derivation like any geocoded stop. **Typing by hand clears
any previously picked coordinates** — keeping a stale lat/lng would silently send route derivation to where
the office is not. Without a browser Maps key it degrades to the plain text field and stores no
coordinates, exactly as before.

**3. The client expense document is inside the tie-out.** `/v1/reconciliation/*` covered statements and pay
runs only, so a `CEXP-` document had no integrity check at all. New `GET /v1/reconciliation/expense-documents`
(`billing:view`, no new permission) ties frozen total = Σ frozen `line_detail` = the live re-derive, reusing
`ClientExpenseDocService.preview` (now exported from `BillingModule`) rather than reimplementing the
derivation.

Three deliberate choices there. It is a **separate** pure function `tieOutExpenseDoc`, not a generalised
`tieOutStatement` — an expense document is a different stream with its own selection and its own sequence,
and merging them would invite one to be re-priced with the other's rules (the same reasoning as #3). It is
keyed by the **PAY period**, not the Mon–Sun billing week a statement uses — the two calendars are never
substituted (§14 rule 1). And an un-derivable live total (a km item whose client rate went missing) is
reported as a **discrepancy**, never silently passed as a match: "could not check" must not read as
"checked and fine". `line_detail` is jsonb, so its amounts are read defensively rather than trusted.

**Verified LOCAL:** 6 new tie-out specs; full backend suite + typecheck + lint + build + contract regen; FE
build + lint + stylelint + vitest. **No migration.**

### Commission — PER-PRODUCT rep rates (built; migration `20260703000000`)

Redwave confirmed a rep can be paid differently for a 150mb than a 1gig activation, and that the two rate
streams stay separate: what we bill the client and what we pay the rep are different numbers per product,
and the margin is the difference. Client billing was already per product; the REP side was not — internet
paid one volume-tiered rate for every speed, and add-ons paid one flat rate per product TYPE.

**The rule, in Redwave's words: the TALLY decides which bracket, the PRODUCT decides the rate.** So the
half that did NOT change is the important half. The internet tally is still ONE cross-client count over
every internet activation (#5); the bracket boundaries still live on `commission_tiers` and still decide
which tier that tally lands in for every product alike; greenfield is still excluded and flat-rated (#9);
a cancellation still never re-tiers (#6). Only the rate lookup gained a dimension — exactly what the
existing per-CLIENT scoping already does, which resolves a rate and never the tally.

**Additive by construction, which is the safety story.** New `commission_tier_rates` rows are OVERRIDES:
the ladder's own `rate_per_activation` remains the fallback, and `commission_flat_rates.product_id` is
nullable with NULL keeping its existing meaning (the whole type). With no rows and no product_id, every
payout is byte-for-byte what it was — and that is why **all four mandatory §6 fixtures, the engine purity
guard, and the provider/pay-run end-to-end fixtures pass unchanged**. Resolution is most-specific-first:
`(client+product) → (product) → ladder` for tiers, and `(client+product) → (product) → (client+type) →
(type)` for add-ons.

**Three guards, each turning a silent no-op into a 422.** A configured rate that can never resolve is worse
than a missing one — it looks configured and pays nothing:
- a tier rate must target a **TIERED** product (an add-on is flat-rated);
- the **tier must exist** in the schedule (no tally could reach a bracket that was never defined);
- **a product belongs to exactly one client**, so a rate scoped to a different client is rejected. That
  last one also means the per-client dimension is largely implied by the product — it is kept because it
  mirrors the existing pattern and costs nothing, but it can no longer be set to something unreachable.
The same product/type consistency check was added to product-scoped flat rates.

**A scope-key bug that would have cost money, caught while extending flat rates.** Supersession keys on the
scope, so adding `product_id` to the table meant adding it to the scope in `create`, `update` AND `remove`.
Without it a new premium-TV rate would have superseded the TYPE-wide TV rate and silently stopped every
other TV product being paid — a failure that shows up as missing money, not as an error. Spec-locked in
all three places.

**Engine:** `ActivationInput` gains an optional `productId` (rate lookup only), `EngineConfig` gains four
optional maps, and `computeItem`/`flatRateFor` resolve them. 10 new engine tests, including that the tally
stays one cross-client cross-product count and that the same product pays differently in different
brackets. **Provider:** partitions flat rows by `(product_id ?? null)` — treating a MISSING product_id like
an explicit null, or a mock without the field would misfile every row as product-specific.

**FE:** a "Per-product rates" card directly under the tier schedule it refines, with the modal picking
client → product → tier. The empty state says every product is paid the schedule rate, because no rows is
the correct default rather than a gap.

**Verified LOCAL:** 24 new specs; full backend suite + typecheck + lint + build + contract regen; FE build +
lint + stylelint + vitest. **Operator: `migrate deploy`.** No seed change — rates are entered through the
admin UI.

### Commission — the per-product tier guard now checks the ladder that ACTUALLY prices the product (fix)

**The hole.** The per-product rep-rate batch shipped `assertTierExists`, which asked "does this tier number
exist in ANY tier schedule". Rates do not resolve that way. The engine picks the ladder for the
ACTIVATION's client (`tiersByClient[clientId] ?? tiers`), so the only tiers that can ever be reached for a
product are the ones in ITS client's schedule — its own if it has one, else the global fallback.

**Why it mattered in practice, not just in theory.** The live database has a client-scoped schedule for RF
Now containing a single bracket (`0–∞`), so RF activations can only ever be stamped Tier 1. Under the old
guard an admin could create a Tier 2 or Tier 3 per-product rate for an RF product: it would pass validation,
be stored, appear configured in the UI — and never resolve, silently paying the schedule rate forever. That
is precisely the "looks configured, pays nothing" failure the surrounding guards exist to prevent, which is
what makes a too-loose check worse than none: it grants false confidence.

(The RF schedule itself is bad data — Redwave confirmed every client is tiered alike, so RF should carry the
full Schedule C v2 ladder. That is a data correction, made by superseding the current row (#10), not a code
change, and it is tracked separately. VF also has a client-scoped config that merely duplicates the global
one — harmless today, but a second place that must be kept in sync.)

**The fix.** `assertTierExists(tierNumber, productClientId, on)` resolves the schedule exactly as the engine
does — the product's client's own effective config, else the global one — and checks the bracket is in THAT
ladder. Validated on the rate's **start date**, since that is when it begins to apply and the schedule in
force then is the one that matters. The error names the tiers the ladder actually has, so the fix is obvious
from the message. No effective schedule at all is its own 422 rather than a silent pass.

**Spec-locked, including the case the first version missed:** a Tier 3 rate is REJECTED for a client whose
own ladder has only Tier 1, even though Tier 3 exists globally; the same tier is accepted when the client's
ladder defines it; the global ladder is used when the client has no schedule of its own.

**Verified LOCAL:** 18 tier-rate specs (+4); full backend suite + typecheck + lint + build + contract regen;
FE build + lint + vitest. No migration, no contract change.

### DATA — RF Now's tier schedule corrected (no code change)

RF Now's live client-scoped schedule held a SINGLE bracket (`0–∞ @ 145`), so RF activations were paid a
flat rate with no volume tiering while every other client was graduated — a rep's 3rd and 40th RF
activation both paid $145, where VF paid $110 and $160. Redwave confirmed every client is tiered alike, so
this was bad data, not a negotiated deal.

**Corrected by SUPERSESSION, never by editing or deleting** (#10). A one-off guarded script drove the real
`TierScheduleService.create()` rather than writing Prisma directly, so bracket validation ran, the current
row was BOUNDED rather than mutated, and the change landed in `audit_log` exactly as it would from the admin
UI. That audit row — not the script, which was removed after running — is the durable record.

Two judgement calls worth recording:
- **Effective from the start of the next pay period (2026-08-30, period 18), not today.** A pay run resolves
  ONE config for a whole period, so a mid-period change would re-price activations already made under the
  old rate.
- **The new ladder was COPIED from the live global config**, not hard-coded, so it cannot drift from
  whatever Schedule C v2 actually says.

Verified through the real resolution path, not the table: `CommissionConfigProvider.getEngineConfig`
returns RF's flat bracket on 2026-08-25 and the full 110/125/145/160 ladder on 2026-09-01. Past pay is
untouched regardless — paid `sale_items` carry frozen snapshots (#2).

**Still open:** VF also carries a client-scoped config that merely duplicates the global ladder. Harmless
today, but it is a second place to keep in sync, and the next edit to the global ladder will silently not
reach VF. More broadly, there is **no way to RETIRE a client-scoped schedule** once it is current — only to
supersede it with another one — so a client can never be returned to the global fallback. Worth an admin
affordance if per-client ladders stay rare.

### Pay Run — payroll report in Redwave's Excel format (built — packet 02; migration `20260704000000`)

**The largest confirmed gap from Meeting 4** — nothing existed for it. Redwave keeps a payroll workbook by
hand; this produces it. The prerequisite (Agent columns on `SaleResponse`) was already done in the
small-items batch, so this packet did not rebuild that plumbing.

**Mirrors the billing trio exactly, and shares nothing with it.** Pure logic (`payroll-report.logic.ts`) →
frozen wide line (`payroll_report_lines`) → renderer (`renderers/payroll-excel.renderer.ts`) → endpoints →
FE action, the same four-part shape as statements. But it is the REP-PAY stream throughout: every amount
comes from `sale_items.rate_applied` / `incentive_amount`, and no code path reaches the client-billing
tables (#3). **`payroll.no-billing.spec.ts` is the mirror of `billing.no-commission.spec.ts`** — a source
scan for billing imports and Prisma delegates, a purity check on the logic module, and the packet's own DoD
grep kept EXECUTABLE so it cannot quietly stop being true. (Comments were reworded to say "the
client-billing rate tables" rather than naming the table, so the naive grep stays clean too.)

**Written at FINALIZE, from the same engine result that freezes the snapshots** (#2/#8), inside the same
transaction. That is what makes the report and the pay incapable of disagreeing — nothing is recomputed at
render time. A draft run therefore has no lines: the read returns `is_finalized: false` and the FE does not
offer the download, because an empty sheet would misrepresent the state rather than reflect it. Same
principle as the sales export being blank on unpaid sales.

**Two details taken from their actual file rather than assumed**, both places where copying the statement
renderer would have been wrong: the row-1 strip is `SUBTOTAL` on the three MONEY columns with **no
`COUNTIF`** on the flag columns (the billing sheet has them, the payroll sheet does not), and `Customer` /
`Address` are **one column each** (the statement splits the customer name; this sheet holds a first name
only).

**The spec fixture asserts their strip — 375.00 / 262.50 / 112.50 — not their per-row rates.** Their
`Internet Rate` is typed by hand and inconsistent: a literal `125` in one row, a hard-coded `=IF(...)` 145
in another, which are Schedule C v2 Tier 3 and Tier 2 switched manually. **The system computes what they
retype**, so per-row equality would assert their bookkeeping rather than our correctness — the packet says
so explicitly and the spec header records why.

**Greenfield and Spiff are the two ADDITIONS** (Meeting 4), inserted before `Total 100 %`. Greenfield gets
its own column because it is flat-rated and tally-excluded (#9) — folding it into internet would misreport
both. An `Other` column appears only when a priced item has no column of its own, so nothing is silently
dropped while the common case stays the exact 18-column target.

**The 70/30 split is derived, not computed twice:** the advance is rounded half-up and the holdback is the
remainder, so the two always sum to the total exactly — the same derivation the engine uses, spec-locked
across awkward amounts. The row-1 strip sums the printed LINES rather than re-summing components, so the
sheet is internally consistent after per-line rounding.

**No new permission** — preview rides `payrun:view`, the download `payrun:export`, alongside the ADP export.
`docs/uat/payroll-target-format.md` written, mirroring the billing one.

**Verified LOCAL:** 19 new specs; full backend suite + typecheck + lint + build + contract regen; FE build +
lint + stylelint + vitest. **Operator: `migrate deploy`.**

### Pay Run — per-rep pay statement, admin-issued and rep self-service (built — packet 03; NO migration)

Answers what Siam asked for directly — *"70% for this sale, the price was $88, the other 30% held"* — **per
sale, not a period summary**. Built entirely on packet 02's frozen `payroll_report_lines`, filtered to one
rep, so a statement and the payroll report reconcile **by construction** rather than by two calculations
agreeing (#2). Nothing is recomputed and no migration was needed.

**The security shape is the packet, and two of its three guarantees are STRUCTURAL rather than checks that
could be removed:**

- **The self-service surface takes no `repId` at all.** `PayStatementsController` (`/v1/pay-statements`,
  `/v1/pay-statements/{runId}`) names the RUN but never the rep — that comes from the token. "Rep A requests
  rep B" is not a request this API can express, which is stronger than validating an id would be. A spec
  asserts the controller source contains no `repId`, because a missing parameter cannot be quietly deleted
  the way a guard clause can.
- **The rep-facing DTO is its own type**, not a reuse of the admin payroll line — the packet says so
  explicitly. A spec asserts the response's exact allowed key set, so a field added to the admin serializer
  later cannot leak into a rep's document without someone also editing that list.
- A user with **no linked rep is 403, not an empty 200**: "you have no statements" and "you are not a rep"
  are different facts and should not look alike.

**A deliberate deviation from the packet, recorded here because it changes the permission model.** Packet 03
suggests a bespoke `pay_statements:read_self`. That would need a new `PermissionAction` enum value and its
migration (as `broadcast` and `business` did). Instead this uses a new **module key `pay_statements` with
the standard `view` action** on an endpoint that has no repId — functionally stronger (the parameter does
not exist rather than being validated) and seed-data only. Its own module row matters: statement access is
grantable **without** any pay-run access, so a rep never reaches the run, another rep's lines, or an
org-wide total. Granted to Sales Rep by default.

**FE:** a "Pay statement" row action on the pay-run detail page, offered only on a FINALIZED run (a draft
has no frozen lines), plus `/my-pay-statements` for a logged-in rep. Row selection is a real `<button>`
rather than a click handler on the row, so it is keyboard-reachable and announced (§7).

**Verified LOCAL:** 9 new security specs; full backend suite + typecheck + lint + build + contract regen; FE
build + lint + stylelint + vitest. **Operator: re-run `prisma:seed`** so the new `pay_statements` module and
its Sales Rep grant exist (idempotent bootstrap; no migration).

### Pay Run — admin-configurable billing and pay cycles (built — packet 08; migration `20260705000000`)

Both calendars were constants in seed code: pay Sun–Sat/14d/payday+13 and billing Mon–Sun/7d. Redwave
wanted control of both, **including the one-day boundary offset between them**, so they become config.

**FORWARD-ONLY is the whole reason this is safe, and the guard is in the SERVICE, not the UI.** A finalized
pay run and an issued statement or invoice are immutable and gapless-numbered (#2/#8). Moving a period
boundary underneath one does not throw — the numbers simply stop reconciling, quietly, and are found weeks
later by someone chasing a discrepancy. So regeneration refuses any period holding one and returns a 422
carrying `blocked[]`, where each entry **names the blocking document**: "period 18 is blocked" sends an
admin hunting, "period 18 has finalized pay run 3f2a…" does not.

**It refuses ENTIRELY rather than skipping the frozen ones.** A partial application leaves the calendar
half-moved, which is harder to reason about — and harder to undo — than a refusal.

**Three separations that make the feature behave:**
- **Recording a shape moves nothing.** `POST /v1/period-configs` is additive config; periods change only on
  a separate, guarded regenerate. The destructive-looking action is the one carrying the guard.
- **Preview and apply share one planner.** A preview computed by its own path is a preview that can lie.
- **Periods are UPSERTED, never deleted and re-created** — existing rows are referenced by the very
  documents that freeze them.

**A billing calendar rejects a payday offset (422) rather than ignoring it.** A bill is what the client owes,
not what a rep is paid (§14 rule 1); silently dropping a field an admin deliberately filled in is how config
drifts from intent. A negative payday offset is refused too — a rep is never paid before the period closes.

**The two-calendar overlap is surfaced**, as the packet asks: `GET /v1/period-configs/overlap/{n}` reports
which billing weeks touch a pay period and which cross its boundary. A spec pins the concrete artifact —
pay period 1 starts Sunday 4 Jan but the billing calendar starts Monday 5 Jan, so **the pay period's first
day belongs to no billing week at all**. That is the offset Redwave wants to control, made visible instead
of discovered mid-reconciliation.

**Falls back to genesis.** With `period_configs` empty, `shapeFor` returns the seeded shapes — the system
worked before this table existed and keeps working with it empty.

**A spec bug worth recording:** the first guard fixtures hard-coded "period 1", which passes today and
silently tests nothing once real time moves past it — regeneration starts from the period containing TODAY
(period 18 as of writing). The mocks now answer from the range the service actually queries, so they stay
true on any date.

**No new permission:** reads ride `payrun:view`, writes `settings:edit`. **36 new specs** (18 pure
calendar logic, 18 service/guard).

**Verified LOCAL:** full backend suite + typecheck + lint + build + contract regen; FE build + lint +
stylelint + vitest. **Operator: `migrate deploy`** — one additive table, nothing rewritten.

### Reporting — per-sale margin and rates in force (built — packet 07; NO migration)

The spread between what a client is billed and what a rep is paid IS Redwave's earning, and it existed
nowhere: not a column, not a screen. The business dashboard's `net_margin` is a CASH margin
(revenue − net payout, after expenses, bonuses, released holdback and clawbacks) — with the 30% holdback,
what is PAID in a period is not what was EARNED in it. This is per-sale product margin.

**This module deliberately crosses invariant #3, and it is the only place that may.** Packet 07 sanctions
it under conditions the code honours exactly and specs enforce:
- **Read-only, `reporting/` only.** A spec walks `billing/`, `payrun/`, `engine/` and `commission/` and
  fails if margin logic appears in any of them.
- **No Prisma relation between the streams.** The two sides are queried SEPARATELY and joined in memory on
  `sale_id`; a spec reads `schema.prisma` and asserts `PayrollReportLine` references no client-billing
  model. Adding a relation "to make the query cleaner" would remove the guard the system rests on, and
  nothing would fail loudly when it did.
- **Never feeds pricing.** Nothing computed here reaches a rate, a commission or a document.

**Packet 02 made this straightforward.** Both sides are already frozen wide lines keyed by `sale_id` —
`client_statement_lines` from an issued statement, `payroll_report_lines` from a finalized run — so margin
is a subtraction of two committed numbers, never a re-price (#2). Only ISSUED statements count; a
superseded version is history, not what is owed.

**#12 — currencies are never summed.** A statement line is in its document's currency and only the document
TOTAL has a frozen `amount_cad`; per-line CAD is not stored. Rather than re-converting (which #12 forbids),
every row carries its currency and roll-ups group BY currency, so a USD client appears as its own group
instead of being folded into a CAD total at a rate nobody froze. Spec-locked.

**Super Admin only** — `reports:business` on the controller AND an `isSuperAdmin` re-check in the service
with an audited denial, because a decorator alone would let a future role grant leak it. A plain Admin is
403, not just a rep.

**Two honest limitations stated on screen** rather than left to be discovered: a sale billed but not yet
paid shows zero rep cost (labelled "not yet paid" — its margin is not final), and the two calendars mean a
period never ties out exactly, which is inherent, not a bug. A NEGATIVE margin is shown with its sign and
danger colour, never hidden (§13.6).

**Rates in force** answers what we charge and pay for a product TODAY, which the per-sale view cannot for a
product that has not sold. A tiered product reports EVERY bracket rather than one number — a rep's internet
rate depends on the period's volume, so a single figure would be right only sometimes.

**A guard bug worth recording:** the first version of the "no margin code elsewhere" scan matched the WORD
`margin`, which flagged two comments in `payrun/` that say *"no client rate, no margin"* — the very
statements asserting the invariant holds. It now strips comments before scanning.

**DEFERRED, and the packet's own definition of done says so:** *"per-sale margin is correct for a mixed
VF + RF week, verified by hand against the two workbooks."* That needs the real client rates entered, which
is an operator task at handover. The arithmetic is spec-locked; the hand-verification against Redwave's
workbooks is outstanding.

**No new permission, no migration.** 19 new specs.

### Reporting — admin-configurable export columns (built — packet 09; migration `20260706000000`)

A Redwave format change becomes a settings change rather than a dev ticket — Mohsin raised this himself in
the meeting. The export analogue of `ImportFieldMapping`: saved, named, optionally per-client layouts.

**#3 IS ENFORCED IN THE REGISTRY, not the UI or the service, and that is the whole design.** A configurable
layout is precisely the mechanism by which someone could quietly reunite the two rate streams — "just add
the client rate to the payroll export, it's only a report". `export-fields.registry.ts` makes that
**unexpressible**: the payroll report owns no client-rate field and the statement owns no rep-pay field, so
a layout naming one is rejected at validation, before it is stored. The packet says it outright — "enforce
the split in the registry itself, not in the UI" — and the DoD's own assertion ("the payroll field registry
contains no client-rate field") is a spec, tested in BOTH directions.

**Validation runs BEFORE the write.** A stored-but-unrenderable layout would fail at download time, in
front of whoever needed the file. Four rules, each protecting something specific: unknown field (the #3
boundary), no duplicates (a double-counting strip), required fields present, and — only where a formula
strip exists — **money columns contiguous**. `SUBTOTAL` spans a RANGE, so a text column wedged into the
money block makes the strip sum a column of words: a workbook that looks right and totals wrong, which is
worse than one full of `#REF!`.

**Selection, order and label are configurable; the layout ENGINE is not.** The payroll renderer is now
layout-driven and resolves each cell by field key rather than position.

**#2 — an issued document keeps the layout it was ISSUED with.** `client_statements.export_layout_id`
freezes that choice; `resolveFrozen` reads it back so a re-render reproduces the original rather than
today's configuration. Every existing row is NULL = the built-in default, which is how those documents were
issued, so historical statements re-render byte-identically. Layouts are **deactivated, never deleted**, and
the FK is `RESTRICT` — a layout an issued document references cannot be removed from under it.

**Two deliberate fallbacks:** a stored layout that no longer validates (a retired field) falls back to the
default rather than emitting a broken workbook, and a malformed jsonb column list is parsed defensively.
Reporting a clean default beats failing a download nobody can fix in the moment.

**DEFERRED, stated plainly: the STATEMENT renderer is not yet layout-driven.** Its columns are interleaved
with FX, currency-label and spiff-window logic, and making it configurable safely is more than I would take
on at the end of a long session on a live document path. `export_layout_id` is therefore always NULL today —
the column exists now because adding it later would mean migrating a table of immutable documents. The
registry, validation, admin screen and freeze mechanism are all in place for when that renderer is
converted. Packet 09's DoD line "the statement workbook accepts a configured layout" is **outstanding**.

**No new permission** (reads `reports:view`, writes `settings:edit`). **29 new specs.**

**Verified LOCAL:** full backend suite + typecheck + lint + build + contract regen; FE build + lint +
stylelint + vitest. **Operator: `migrate deploy`** — one additive table plus a nullable column.

### Reporting — the STATEMENT renderer is now layout-driven too (packet 09 completed; no migration)

Closes the one line of packet 09's definition of done left outstanding: *"the statement workbook accepts a
configured layout."* The deferral is now resolved rather than carried.

**An architecture fix first.** `ExportLayoutService` and the field registry moved from `modules/reporting/`
to **`common/export/`**. Billing needs them to freeze a layout at issue, and a domain module must never
depend on the reporting module to render its own documents — reporting depends on domains, not the reverse.
Same cross-cutting seam as `common/sequence` and `common/fx`, provided directly by each module that needs
it. `StatementService`'s arity tripwire moved 5 → 6, and its comment now names the new seam and says
explicitly that raising the number requires stating what was added and why it is neutral, so the assertion
stays a tripwire rather than becoming bookkeeping.

**The registry gained a `flag` dimension, because the statement has a second positional constraint the
payroll sheet does not.** Its row-1 strip carries `COUNTIF` over the Internet/TV/Home-Phone block as well as
`SUBTOTAL` over the money block, and both formulas span a RANGE. So presence-flag columns must stay
contiguous too — a column wedged into either block makes the formula cover the wrong cells. That is worse
than `#REF!`, because the workbook looks right and totals wrong. Both blocks are now validated the same way.

**Header text is reproduced, not just column order.** Money headings carry the document's currency and the
spiff heading carries its own frozen window, so a re-render regenerates the exact header text the document
was issued with — not today's currency or today's spiff dates.

**#2 is now wired end to end.** `StatementService.generate` resolves the layout in force and freezes its id
onto the document BEFORE the transaction (reading configuration is not part of the money write);
`resolveFrozen` reads it back at render time. Every existing statement carries NULL = the built-in default,
which is how it was issued — so all 8 live statements re-render byte-identically.

**Verified LOCAL:** 1151 backend tests (126 suites) + typecheck + lint + build + contract regen; FE build +
lint + stylelint + 92 vitest. No migration — `export_layout_id` already existed from the packet-09 batch.

### Production UAT fixes — pre-packet-02 runs had empty pay statements; ADP export saved nothing; dead nav to PR #19 screens (no migration)

Found while testing packets 02/03 on production against run **#10**, the one finalized-and-exported run.

**Empty pay statement + payroll workbook on run #10 ("not finalized", $0.00).** Both readers build only
from `payroll_report_lines`, which finalize writes. The table arrived with packet 02 (migration
`20260704000000`) **after** run #10 was finalized, and no backfill was written. The money was always
correct (`pay_run_lines`, the holdback ledger and the `sale_items` snapshots were intact). Only the
derived document rows were missing. Two fixes:
- `is_finalized` now comes from the run's **status**, not `lines.length > 0`, which had turned "no lines
  recorded" into a false "not finalized". The admin drawer and the rep's own page now say so honestly when
  a finalized run has no lines.
- **`PayRunService.backfillPayrollLines`** + operator script **`npm -w backend run payroll:backfill`**
  (dry-run by default; `BACKFILL_CONFIRM=yes` writes). It rebuilds lines from the frozen `rate_applied` /
  `incentive_amount` through the SAME `writePayrollLines` finalize uses (the sales `include` is now one
  shared `PAYROLL_SALE_INCLUDE`). The engine is not re-run (#5), no snapshot is written (#2), and no client
  rate is read (#3). It reconciles per rep (Σ rate_applied = frozen `gross_commission`, and its half-up 70%
  = `commission_70`) and refuses the run on any mismatch or on a paid sale with no pay-run line. It is
  idempotent (skips a run with any line), uses one transaction per run, and writes one audit row
  attributed to `SEED_SUPERADMIN_EMAIL`.

**ADP Export toasted success but saved no file.** `POST /v1/pay-runs/:id/export` returns the file text in
`content`, and `ExportModal` never wrote it to disk. It now saves via `triggerSave` (exported from
`lib/api/downloadFile`) under `exportFilename` (`redwave-payrun-adp-period-N-…`). No backend change.

**PR #19's screens were unreachable.** `/reports/margin`, `/admin/period-configs` and
`/admin/export-layouts` were routed but nothing linked to them. They now have a Reports card plus Admin
tiles and sidebar entries, each on its page's own permission. The top-bar cycle chip was a hard-coded
"Cycle 11 · Jun 2026" placeholder. It now shows the period containing today in Winnipeg, and is hidden
without `payrun:view`.

**Operator, after deploy:** run `npm -w backend run payroll:backfill` and check run #10 lists 4 reps (Sam
Stone 70% $2,019.50 / 30% $865.50, matching the Pay Run screen). Then re-run with `BACKFILL_CONFIRM=yes`.

**Verified LOCAL:** 1160 backend tests (127 suites, +1 suite `payroll-backfill.spec`) + typecheck + lint +
build; FE build + lint + stylelint + 96 vitest. No contract change, no migration.

**Follow-ups found during the same production UAT (PRs #21–#23):**
- **ADP export amounts were `2019.5` / `406`.** `Decimal#toString` drops trailing zeros. Each amount is
  now written with `toFixed(2)`. Values are stored at 2 dp, so only the text changes. `toCsv` also never
  quoted, so a rep name containing a comma would have shifted every later column. Fields are now
  RFC 4180 quoted. Both are spec-locked in `pay-run.service.spec`.
- **The first real backfill run was REFUSED: "Transaction not found".** It inserts 38 rows one by one over
  the Supabase pooler, from an operator PC, and outlived Prisma's 5 s interactive-transaction default.
  The transaction rolled back cleanly and wrote nothing. It now uses finalize's `{ timeout: 120_000 }`
  (spec-locked). **Any `$transaction` that loops per row needs an explicit timeout.**
- **Outcome on production:** the dry run listed run #10 with 4 reps and 38 sales, and every rep's 70% / 30%
  matched the Pay Run screen and holdback ledger (Sam $2,019.50 / $865.50 … total $3,377.50 /
  $1,447.50). The write run then reported `written`. Statements and the payroll workbook for #10 are now
  populated.
- **Pay statement didn't fit its drawer.** At the fixed 420 px, its six columns wrapped and Your 70% /
  Held 30% sat off-screen. `Drawer` gained `size="wide"`. Both widths are now tokens: `--drawer-width`
  420 px (default) and `--drawer-width-wide` 760 px, recorded in design-system §6.5.
- **…and widening it made it WORSE.** The drawer body reused `.summary`, the pay-run page's KPI-card
  auto-fit grid. At 420 px that grid fit one column, so the content stacked by accident. At 760 px it put
  the heading and the table side by side and crushed the table. The statement now has its own stacked
  `.statement` layout. This shipped because the change was verified by build/lint/test only. Layout
  needs a browser look, and that is the step that was skipped (the local app points at production, so it
  was not run).

### HRM — rep profile, equipment + documents screens, encrypted SIN (client request 2026-11-11; migration `20261111000000`)

Naimur asked for "the whole profile of each rep, including name, DOB, address, SIN number, jacket/t-shirt
size and iPad tracking". There was no phase-one reference, so the fields are exactly the ones listed (plus
phone/email, which a login-less rep had nowhere to keep).

**What existed:** `reps` held only name, codes, manager, status, dates and `payment_details`. The
equipment (HRM-006) and documents (HRM-005) APIs were complete, but **no screen used them**. The reps page
was a read-only list, with no detail page and no create/edit form.

**Built:**
- **Migration (additive, nullable):** `date_of_birth`, `phone`, `email`, `address_street/city/province/postal`,
  `sin_ciphertext`, `sin_last3`, `jacket_size`, `tshirt_size`. Closes the §12 "dedicated `reps.contact`"
  deferral.
- **`common/crypto/field-cipher.ts`:** AES-256-GCM with a random IV and an auth tag, so a tampered value
  fails instead of decrypting to garbage. Token format is `v1.iv.tag.ct`; the key is `PII_ENCRYPTION_KEY`
  (env only). There was no encryption helper before; bcrypt is one-way and cannot serve a SIN that must be
  read back.
- **`toRepView`, the single rep serializer.** It strips the ciphertext and last-3, adds `sin_on_file` and
  `sin_masked`, and nulls DOB/contact/address/payment details without `hrm:edit`.
  - **Pre-existing leak shape fixed:** `create`/`update` returned the RAW row. That was harmless until the
    table held a ciphertext, and would have shipped it to the browser.
  - Every other module already loads reps with a narrow `select` (checked), so nothing else can pick up
    the new columns.
- **Validation:**
  - SIN: 9 digits plus Luhn, checked server-side and mirrored client-side; blank on edit keeps it, `''`
    clears it.
  - Postal code: normalised to `A1A 1A1`.
  - DOB: not in the future (Winnipeg today).
  - Sizes and province: allowlists.
- **`POST /v1/reps/:id/sin/reveal`** (`hrm:edit`): writes a `reveal_sin` audit row on every call, without
  the value. No key → 503, never a plain-text fallback. A rep without a SIN still saves when the key is
  missing.
- **Audit:** profile values are logged as presence flags only. A spec greps the audit payload for every PII
  value.
- **Frontend (`features/reps/`):**
  - `/admin/reps/:id` with the tabs **Profile** (Personal · Uniform · Employment), **Equipment** (assign with
    deposit `MoneyInput`, mark returned, withhold the deposit behind a `ConfirmDialog`) and **Documents**
    (upload; open via signed URL, `hrm:edit` only).
  - **Add rep / Edit profile** form (`RepFormModal`, RHF+zod, pure `repForm.ts`).
  - Reveal shows the SIN for 30 s and toasts that the view was audited.
  - The list's names link to the profile, and an **Add rep** button opens the form.
  - New crumb `rep`.

**Operator:** set `PII_ENCRYPTION_KEY` on Render (32 random bytes, base64; the command is in
`backend/.env.example`) and **back it up**, because losing it makes every stored SIN unreadable. Then run
`prisma:deploy`.

**Verified LOCAL:** 1183 backend tests (130 suites: +`field-cipher.spec`, +`rep-profile.logic.spec`,
+`reps.profile.spec`) + typecheck + lint + build + contract regen; FE build + lint + stylelint + 109 vitest
(+`repForm.test`). **Not yet seen in a browser.** The local app points at production, so the screens get
their first look after deploy.

### HRM — who controls which rep-profile field; the rep's own profile on My Account (no migration)

Follow-up to the rep profile. The client wanted a rep to see their profile when they sign in, with some
fields theirs to change and the rest HR's. **Confirmed split:**

| Rep can… | Fields |
| --- | --- |
| **request a change** (their reviewer approves, then it applies) | name · phone · contact email · address · jacket size · t-shirt size |
| **only view** (HR edits on `/admin/reps/:id`) | rep code · partner code · status · hire/termination date · field manager · date of birth · SIN (masked, no reveal) · equipment + deposits · documents (can open their own, can't upload) |

**Built on the existing review flow, not beside it:**
- `ProfileChangeRequestDto` gained the rep fields. They are accepted only from a user with a linked rep
  (422 otherwise), and the postal code is normalised.
- On approval they go to the **rep** record, with name and phone mirrored onto it so the login and the
  rep never disagree.
- Rep contact/address values enter the audit log as presence only (`auditSafe`).
- A spec asserts the request DTO **cannot carry** DOB / SIN / rep code / status / manager / hire date.
- The reviewer card now shows the rep's **current** values (`subject.rep` on the review queue), not a
  misleading "—".
- The requested `email` is the rep's **contact** email; the login email never changes through this path.
- Routing is unchanged: a rep's request goes to their field manager or an admin. The manager therefore
  sees the proposed address, which they need in order to review it.

**Read-only self view:** `MyRepProfileController` at `/v1/account/rep-profile`, `/equipment`,
`/documents` and `/documents/:docId/file-url`.
- **No route takes a rep id.** The rep comes from the token (403 when not linked), the same structural
  guarantee as `/v1/pay-statements`.
- `MyRepProfileResponse` adds `field_manager_name`, because a rep cannot list users.
- Frontend: My Account → Profile shows the extended request form plus `MyRepProfileSection`. That section
  reuses `RepProfileCard` / `RepEquipmentPanel` / `RepDocumentsPanel` with a `self` flag (token-scoped
  hooks, no actions, masked SIN, documents openable).

**Also fixed:** the Export Layouts sidebar entry and Admin tile were gated on `reports:view`, which every
rep holds, so the link appeared in a rep's sidebar. The server only allowed reads (writes need
`settings:edit`), so nothing could be changed. The nav and crumb now use `settings:edit`.

**Verified LOCAL:** 1189 backend tests + typecheck + lint + build + contract regen; FE build + lint +
stylelint + 109 vitest. Not yet seen in a browser.

### Commission — 100% pay, no tiers: configured, not coded; the screens stop saying "70/30" (no migration)

**Directive (Naimur / John, 2026-11-11):** *"No more 70-30, calculate 100%. No tier system"*. Every client
pays out differently, so tier and holdback adjustments happen **manually outside the system**, from its
reports. Confirmed with the user: one flat rep rate per product per client, 100% paid, old holds release as
scheduled, rule effective from today (production data is demo), no in-system adjustment feature. Redwave
enters the rates themselves.

**Why no engine change:** the existing config already expresses it.
- A **single `[0, ∞)` bracket** is valid (`validateTierBrackets`).
- A **1.0000 / 0.0000** split passes `holdback.dto` (sum = 1).
- With those, the engine pays exactly the per-product rate × 100%.
- Keeping the engine intact keeps the §6 fixtures and the purity spec meaningful, and keeps the change
  reversible by configuration.
- Bootstrap only creates config when it is *missing*, so a deploy will not revert it.

**What the code had to change:**
- **No zero holdback rows.** Finalize wrote a `holdback_ledger` row per rep per period even when
  `holdbackAmount` was 0, which would later "release" $0. It now skips the row. Prior 70/30 holds still
  release in step (d) (spec: a 100/0 finalize writes no row, pays 110 + releases 33 = 143).
- **Labels follow the real split.** `CommissionConfigProvider.getHoldbackSplit(date)` (label-only, exact
  strings) is exposed as `split` on the run, the payroll report and the rep statement.
  - The frontend uses the pure `features/payrun/split.ts`. The labels read "Paid now (100%)" / "Your 100%",
    and the held column, card and breakdown row are **hidden** at 100/0 instead of showing zeros.
  - The holdback panel stays while any old hold is releasing or outstanding (it now says so) and hides when
    there is nothing deferred.
  - Affected: lines table, stat cards, breakdown drawer, finalize modal, statement drawer, My pay
    statements.
- **Payroll workbook headers** `0.7` / `0.3` (Redwave's own style) now print the run's real split (`1` / `0`).
  A header an admin renamed in Export Layouts is left alone (spec).

**Operator — set it in Commission Config (effective today or later; it applies to every period ending on
or after that date):**
1. **Holdback split:** add `advance 1.0000 / holdback 0.0000`.
2. **Tier schedule:** replace the global schedule, **and each client-scoped one**, with one bracket:
   tier 1, min 0, no max.
3. **Per-product rep rates:** re-enter each product's flat rate as a **tier-1** row. Rows keyed to tiers
   2–4 stop matching once the ladder is a single bracket.
4. Add-ons (TV / HP / …) are already flat. Greenfield stays $100 and out of the tally (#9).

**Verified LOCAL:** 1193 backend tests (131 suites; +`payroll-excel.renderer.spec`, +100/0 finalize case)
+ typecheck + lint + build + contract regen; FE build + lint + stylelint + 113 vitest (+`split.test`).
Not yet seen in a browser.

### UI — form accessibility warnings and round-trip map pins (no migration)

Browser "Issues" seen on the KM expense form, fixed in the SHARED components so every form benefits:
- **`Select` is always controlled.** Callers pass `value={x || undefined}` for "nothing picked", which
  flipped it uncontrolled → controlled (React warning). Undefined now maps to `''`, Radix 2.2's "no
  selection", which shows the placeholder.
- **Hidden native inputs get a `name`.** Radix renders a hidden `<select>` / radio inputs inside a `<form>`.
  `Select` now names it `name ?? id` and `RadioGroup` names it `name ?? useId()`. This clears "form field
  should have an id or name".
- **`FormField` labels GROUPS correctly.** A `<label for>` pointed at a `RadioGroup` or a `<div>` of inputs
  is invalid and leaves the controls unlabelled. `FormField` now detects a group (a `RadioGroup`, or any host
  element other than input/select/textarea/button/…, or the `group` prop) and names it with
  `aria-labelledby` (plus `role="group"` for a plain container) instead.
- **Map pins numbered 1, 2, 3, matching the stop list.** `DirectionsRenderer` now runs with
  `suppressMarkers`; on a round trip Google's last letter ("C") sat on top of "A", so the start looked
  missing.

The CSP "eval" notice is deliberately left alone: nothing is broken by it, and allowing `unsafe-eval` would
weaken XSS protection. Verified LOCAL: FE build + lint + stylelint + 118 vitest (+`FormField.test`).

### Commission "Use tier schedule" toggle (base prices) · Sales export log · payroll layout applied (migration `20261112000000`)

**What Redwave asked (2026-11-11):** the system records sales; Redwave does the pay maths in Excel and
exports whenever it likes. Tiers will be kept **off**, with a toggle "just in case". With tiers off, **each
product has its own base price**. The Excel outputs are the **Payroll report** and the **Sales export**
(columns as they are). The system must **record every export** and offer "only sales not exported before".

**Part 1: the toggle. No migration and no engine change.**
- **The model.** "Tiers off" for a scope (Global or a client) is a single `[0, ∞)` tier-1 bracket (the
  default price) plus tier-1 per-product rates. The engine's existing lookup (client+product → product →
  bracket) pays each product its own price at any volume. A new engine spec proves it: 2×160 + 3×145 +
  1×140 = 895, and 40 activations pay 40× the unit price.
- **Writing it.** `POST /v1/commission/base-prices` (`BasePricesService`) does everything in **one
  transaction**:
  - supersedes the scope's schedule;
  - writes each product price;
  - ends the old tier-1 price of any product left on the default.
  It validates first: every product must be an internet product of that client, no duplicates, no
  back-dating.
  - **Global takes a default only.** A global product price would override every client's ladder,
    including one that keeps tiers.
- **Switching back ON.** `CreateTierScheduleDto.end_product_base_prices` ends the scope's tier-1 prices in
  the same transaction (`endTierRatesWithinTx`, pure `planEndRows`: pending → deleted, current → bounded,
  past untouched, #10).
- **Frontend.**
  - A `Switch` on the Tier schedule card, disabled on "All scopes". Off opens `BasePricesModal` (dated,
    default plus per-product prices, blank = default); on opens `TierScheduleModal` in "turn tiers on" mode.
  - The card shows the default and each product's price; a client following Global says so and offers
    **Set own prices**.
  - Mode is derived, not stored (`tierMode.ts`).
  - **Bug fixed:** the per-product rate form's tier picker read `schedules.data[0]`, which is the OLDEST
    schedule (often past), and a client without its own ladder got no tiers. It now uses the schedule
    *in force* with the Global fallback.

**Part 2: sales export log.**
- **Migration `20261112000000`** (additive): `report_exports.row_count` and `only_new`, plus the
  append-only join table `report_export_sales` holding exactly which sales each export contained.
- **`POST /v1/sales/exports`** (`sales:export`) records first (RPT-015's "no record, no file"), then
  returns the rows; the browser builds the file from those rows with the **unchanged** columns.
  - It uses the **same scoped where as the list** (`listWhere`, extracted), so a rep only ever exports
    their own sales.
  - `only_new` adds `export_links: { none: {} }`, company-wide.
  - Over 5,000 rows → 422. Nothing matching → no log entry.
- **`GET /v1/sales/exports/summary`** (last export, matching, never-exported) and **`GET /v1/sales/exports`**
  (history; everyone-sees-all only for all-scope callers). The routes are declared **before** `:id`, and
  the RBAC spec asserts that order.
- **Frontend.**
  - A line under the Sales header: "Last exported … by … · N sales · Excel".
  - An "Only sales not exported before (N of M)" checkbox the Export button honours.
  - A collapsible **Export history**.
  - `ExportMenu.getRows` now receives the chosen format (backward-compatible).
  - New `displayDateTime` (Winnipeg).
- **Behaviour change:** the Sales Export button now needs **`sales:export`** (Admin + Super Admin by
  default). It used to show for anyone who could see sales, unrecorded. Grant it to Manager in Roles if
  managers should export.

**Part 3.** The payroll workbook download now applies the admin's saved **payroll Export Layout**
(`ExportLayoutService.resolve('payroll')`). Before, it always used the default. The workbook is re-rendered
from frozen lines each time, so the layout in force *now* is correct. CLAUDE §12's stale "no Rep column"
item is struck: the sales export has had Agent ID / Agent Name since `7373b95`.

**Paid vs unpaid (decided):** the sales export is unchanged. Status says entered / validated / paid, and the
amounts are the frozen snapshot, blank until paid (§13.10). Redwave uses the base prices as its reference.

**Operator:** `prisma:deploy` (adds `20261112000000`) before the backend deploy.

**Verified LOCAL:** 1212+ backend tests (+`base-prices.spec`, +engine base-price cases, +`sales-export.spec`,
RBAC specs) + typecheck + lint + build + contract regen; FE build + lint + stylelint + vitest (+`tierMode`,
+`basePricesForm`, +`saleExportLog`). Not yet seen in a browser.

### Rep profile — banking, headshot, immigration + government ID documents with expiry (migration `20261112100000`)

**Ask (Naimur, 2026-11-12).** Banking (institution, transit, account, plus a void cheque / direct deposit
form), a JPG/PNG headshot for the future ID card, an immigration document (work permit / study permit / PR
card) and a government ID (driver's licence / passport). Everything `hrm:edit`. Decided with the user: reps
see their own **read-only** (account masked, no self-reveal); the account number is **encrypted like the
SIN** with an audited Reveal; documents carry an **expiry** with a 60-day warning.

- **Banking lives in `reps.payment_details`** (no new column): `{institution_no, transit_no, account_last4,
  account_ciphertext}`. The account is encrypted with `common/crypto/field-cipher` (no key → 503, never
  stored in clear). Written only through the DTO's `banking` object (`reps.service#paymentDetailsData`):
  a raw `payment_details` write cannot set or remove a banking key, so a client can't plant an unencrypted
  account. A blank account keeps the one on file; `banking: null` clears it; other `payment_details` keys
  are preserved. Bad digit counts → 422 with a plain message (3 / 5 / 7–12 digits).
- **Reads:** `toRepView` strips `account_ciphertext` from `payment_details` always and adds a derived
  `banking: {institution_no, transit_no, account_masked: '••••4567'}` for `hrm:edit` and the rep's own view.
  `POST /v1/reps/:id/banking/reveal` (`hrm:edit`) decrypts and audits `reveal_account` without the value.
  The rep audit payload carries `banking_present` only.
- **Documents:** `doc_type` is now an allowlist (`hrm/rep-documents.logic.ts#REP_DOC_TYPES`: banking,
  headshot, work_permit, study_permit, pr_card, drivers_licence, passport, contract, other); older free-text
  rows still display as written. A headshot must be JPG/PNG; `expires_on` (new DATE column) is accepted only
  for the permit / PR card / licence / passport types. All 422 on violation; the FE mirrors the rules
  (`features/reps/repDocTypes.ts`).
- **Frontend:** a Banking card on the profile (masked account, HR Reveal 30 s, "void cheque on file"); a
  Banking section in the rep form (`PrivateInput`, account write-only, all-or-nothing checks); a document
  type picker + "Expires on" date + Expired / Expires-in-N-days badges; the latest headshot as the avatar on
  the rep detail page and on My Account (`RepHeadshot`, signed URL; initials otherwise).
- **No new permission.** The ID card itself is a later step; this only stores the photo.

**Operator:** `prisma:deploy` (adds `20261112100000`) before the backend deploy. `PII_ENCRYPTION_KEY` is
already required (SIN).

**Verified LOCAL:** 1226 backend tests (+banking cases in `reps.profile.spec`, +`rep-documents.logic.spec`)
+ typecheck + lint + build + contract regen; FE build + lint + stylelint + vitest 143 (+`repDocTypes`,
+banking form cases). Not yet seen in a browser.

### Profile photo: upload only, and a rep's photo is their HR headshot (no migration)

**Ask (2026-11-12).** The "Avatar URL" text field on My Account ("file upload is coming later") looked
unprofessional; storage is in place, so photos are uploaded, never linked. Decided with the user: **a rep's
photo IS their HR headshot** (reps don't set their own); admins / managers upload theirs.

- **New file purpose `avatar`** on `POST /v1/files` (`avatars/yyyy/mm/uuid.ext`); upload refuses a PDF and
  `FilesService.claim(…, 'avatar')` accepts JPEG/PNG only.
- **`common/avatar/`** (`AvatarService`, @Global; rules in the pure `avatar.logic.ts`): a rep-linked user →
  latest `headshot` rep document; anyone else → their `avatars/` path; an old pasted http(s) link still
  displays; anything else → null. Paths are signed in ONE batch call (`StorageService.signedUrls`, 1 h TTL),
  because the bucket is private and an `<img>` can't send the bearer. **`avatar_url` in every user response
  now carries a display URL, never a path** (`/me`, account profile, users list/one, review queue).
- **Writes:** the profile-change request takes `avatar_url` = a claimed own `avatars/` path or `''` (remove);
  a link fails the claim (422); a rep gets 422 ("Your photo is the headshot HR keeps on file"). Approval is
  unchanged. `avatar_url` was **removed** from the admin user create/update DTOs (unused, and a second way to
  set a raw link).
- **Review queue:** `proposed_avatar_preview` (signed URL of the proposed upload) → the card shows current →
  proposed photos; the pending banner says "New photo" / "Removed" rather than a path.
- **Frontend:** `PhotoPicker` (Upload / Change / Remove, browser-side downscale, progress, local preview) on
  My Account for non-reps; reps see one line pointing to HR. The duplicate headshot block in
  `MyRepProfileSection` is gone — the header photo is the headshot now.

**Verified LOCAL:** 1235 backend tests (+`avatar.service.spec`, +avatar claim, +profile-photo request rules
and review preview) + typecheck + lint + build + contract regen; FE build + lint + stylelint + vitest
(+`profileFields`). Not yet seen in a browser.

### Copy pass: no em-dashes in user-facing sentences (no migration)

**Ask (2026-11-12).** Em-dashes joining clauses ("Optional — shown to the submitter") read as machine-written.
The client asked for the copy a professional product would use. Every user-visible sentence was rewritten by
hand, about 230 frontend strings plus the backend messages users see: error toasts (422/409 messages),
import issues and the import template dictionary, reconciliation discrepancies, chatbot replies, the
password-reset email, the expense-document PDF footer and the "document completed" notification (seed
template + service fallback). Each became two sentences, a comma, a colon or parentheses, whichever read
naturally; a few were also de-jargoned ("FX" → "exchange rate", "re-tier" → "recalculate the tier").

**Kept:** the em-dash as an **empty-value placeholder** (table cells, `'—'`), en-dash ranges ("Mon–Sun"),
code comments, Swagger descriptions and operator console output. The rule is in CLAUDE §7.

**Note:** the "document completed" notification template is seeded. Bootstrap refreshes templates, so the
next deploy's `prisma:seed` updates the production row (channel toggles are untouched).

**Verified LOCAL:** 1235 backend tests (11 specs updated to the new wording) + typecheck + lint + build +
contract regen; FE build + lint + stylelint + vitest 145.

### Photo editing: pen on hover, crop / zoom / rotate before saving (no migration, no API change)

**Ask (2026-11-12).** An admin should change a rep's photo from the profile itself: a pen on hover over the
photo, the same on the Edit profile form, a preview in the circle once a photo is picked, and a way to
adjust it before saving.

- **Shared primitives** (`components/ui/`): `PhotoEditorDialog` (drag to position inside a circle mask,
  zoom slider 1–3×, rotate 90°, arrow keys / +− for keyboard users; Save renders a 512×512 JPEG on a canvas
  with the same numbers the preview uses) and `EditableAvatar` (Avatar + a pen overlay on hover / focus; a
  permanent pen badge on touch screens via `@media (hover: none)`). Geometry is pure and tested
  (`lib/files/photoCrop.ts`). `Avatar` gained an `xl` (88px) size.
- **Rep page** (`/admin/reps/:id`, `hrm:edit`): the header photo is editable; Save photo uploads a new
  `headshot` rep document straight away (older headshots stay under Documents as history). `hrm:view`-only
  callers still see initials.
- **Rep Edit / Add form:** a Photo row at the top. The picked + edited photo previews in the circle, with
  **Edit photo** (reopens the editor at the same crop) and **Undo**; it uploads only when the form is saved,
  after the rep exists, so it works on Add too. If the photo upload fails after the rep saved, the user is
  told to retry with the pen.
- **My Account** (non-reps): the same pen + editor; the edited image goes through `POST /v1/files`
  (purpose `avatar`) and still waits for review.

**Verified LOCAL:** FE build + lint + stylelint + vitest 149 (+`photoCrop`). No backend change. **Not seen in
a browser** (the local app points at production); check hover, the editor drag on touch, and dark mode.

### Basics sweep, batch 1: photos everywhere, the session and screens stay current (no migration)

**Ask (2026-11-12).** A rep's photo was set but the top bar still showed "RR"; fix every basic rule of that
kind. Three read-only audits (people/photos, staleness after changes, everyday UX) found the root causes.
Decided: rep photos show everywhere a rep is shown (including the leaderboard); two batches.

- **Top bar:** shows the signed-in user's photo (`Avatar`; a rep's = their headshot), the role under the
  email, and the menu now closes after a choice (`Popover` gained controlled `open`).
- **`Avatar` falls back to initials** when a link fails (an expired signed URL), and retries a new link.
- **Session:** `/me` was loaded once per session, so name/photo/permissions/rep link went stale after any
  approval, role edit or self edit, and the photo link died after 1 h. `AuthProvider` now refreshes it
  quietly after every successful change (debounced), every 45 min, and on tab return after 5 min — without
  re-applying the theme (so a just-picked theme is never undone).
- **Screens:** ~110 mutations each refreshed only their own feature (an import commit refreshed 1 of 8
  areas; finalizing a pay run left sale statuses old; dashboards/leaderboard/margin/history were never
  refreshed). A global `MutationCache.onSuccess` now marks every cached query stale (on-screen ones refetch;
  signed file-URL queries excepted), and stale queries refetch on window focus.
- **Rep photos in responses:** `AvatarService.resolveReps` (latest headshot per rep, one batch sign) →
  `photo_url` on reps list/detail, leaderboard (still no money — spec-locked), manager roster, sales
  (`rep_photo_url`), pay-run lines, search; the audit actor gains `avatar_url`. Shown via the new
  `PersonName` (photo + name) in those screens plus expense folders, the field-manager column and document
  owners; a new **Rep** column on the sales list for managers/admins.
- **Silent failures:** notification mark-read / mark-all / bulk now toast on error; "Set default"
  signature toasts on success.

**Verified LOCAL:** 1237 backend tests (+`resolveReps`, audit actor select) + typecheck + lint + build +
contract regen; FE build + lint + stylelint + vitest 153 (+`Avatar` fallback, +`queryClient` freshness).
Not seen in a browser (the local app points at production).

### Basics sweep, batch 2: forms, confirmations, navigation, search (no migration, frontend only)

- **Unsaved changes:** `Modal` gained `dirty` (+ `useModalDirty` for a form rendered inside it); closing
  with edits (Esc, overlay, X, Cancel via `ModalClose`) asks "Discard unsaved changes?". Wired into the 16
  form modals. Full-page forms (Sale entry, New import) use `useUnsavedChangesGuard` (`useBlocker` +
  `beforeunload`; `allowLeave()` before the post-save redirect).
- **Reset on open:** Rep, Client, Billing rate, Holdback split, Km rate and Bonus modals no longer reopen
  with the last session's input.
- **Confirmations:** folder Send all back / Reject all (shared `FolderDecisionDialog`, optional note on each
  item), product Deactivate (both tables), user Force log out / Disable MFA, incentive End — via the new
  `useConfirm()`. Folder row-menu actions disable while one is running.
- **Navigation:** tab titles from the crumb registry ("Riley Rivera · Reps · Redwave", record names
  resolved like the crumb); session expiry shows a message on login and returns to the same page (in-app
  paths only); `RecordNotFound` on 404 for client, statement, expense document, import, pay run, role, sale
  and rep; Leaderboard shows AccessDenied on 403; Sale entry is gated on `sales:create` up front;
  `AccessDenied`'s title no longer says "dashboard" everywhere; an import with no rows says so.
- **Search:** ↑/↓/Enter/Esc with `aria-activedescendant`, a real error state, rep results open the rep
  profile, the placeholder no longer promises "customers".
- **Images:** a saved signature whose link fails shows "image unavailable", never a broken image.

**Verified LOCAL:** FE build + lint + stylelint + vitest 156 (+`Modal` guard, +`pageTitle`). No backend
change. Not seen in a browser.

### ID documents: read issue/expiry dates automatically, HR confirms (migration `20261112200000`)

**Ask (2026-11-12).** "Can the app read the issue and expiry dates from the uploaded document, and tell if
it's genuine?" Decided: Google Gemini reads the five ID types; HR always confirms; nothing is saved on the
AI's say-so. Honest scope: no software proves a photo of an ID is genuine, so the UI shows CHECKS, never
"verified".

- **Migration:** `rep_documents.issued_on DATE` (+ upload accepts `issued_on`; issue must precede expiry;
  both only on the expiring types).
- **`DocumentReaderService`** (`hrm/`): Gemini multimodal with a JSON `responseSchema` (name, issue,
  expiry, MRZ lines), told to return null rather than guess; every date re-validated and dropped if
  malformed. 20 s timeout, 15 MB cap. No key → 503; unreadable → 422 — both fall back to typing.
- **`id-document.logic.ts`** (pure): name match (any order, accent-folded), date sanity (not issued in the
  future, issued before expiry, not expired), ICAO 9303 MRZ check digits for passports (TD3) and cards (TD1)
  plus MRZ-vs-printed expiry. Spec'd against the ICAO specimen documents, including a tampered digit.
- **Endpoints (hrm:edit):** `POST /v1/reps/:id/documents/read` (before upload), `POST …/documents/:docId/read`
  (a document already on file), `PATCH …/documents/:docId` (save confirmed dates, audited before/after).
  The read audit row carries only which fields were found — never values, name or image.
- **Frontend:** choosing an ID file opens "confirm the dates": the read dates pre-fill editable fields with
  the checks beside them (✓ / ⚠), Save uploads with the confirmed dates. A **Dates** button on each ID row
  edits the dates and reads the document straight away when it has none (fixes IDs uploaded before this).
  A new **Issued** column. Reading off or failing → a plain note, and manual entry.

**Operator:** `prisma:deploy` (adds `20261112200000`). Set `GEMINI_API_KEY` on Render with a **paid** key
(optional `DOC_READER_MODEL`).

**Verified LOCAL:** 1254 backend tests (+`id-document.logic`, +`rep-documents.read`, RBAC) + typecheck +
lint + build + contract regen; FE build + lint + stylelint + vitest 157. Not seen in a browser.


### Rep documents: edit, replace, delete with 30-day recovery, nightly purge (migration `20261112300000`)

**Ask (2026-11-12).** "It's normal to be able to remove or edit these files. A deleted file should be
recoverable for 30 days, then permanently removed from storage." Decided: rep documents only; Admin + Super
Admin may delete/restore (seed grants Admin `hrm:delete`).

- **Migration:** `rep_documents.deleted_at` + `deleted_by` (FK users) + index `(rep_id, deleted_at)`.
- **Soft delete everywhere:** every live read filters `deleted_at: null`, including `AvatarService`, so a
  deleted headshot falls back to the previous one (or initials). A deleted document can't be opened or edited.
- **Endpoints:** `PATCH …/documents/:docId` widened to type + dates (`hrm:edit`; a type without dates clears
  them, a PDF can't become the headshot); `POST …/:docId/replace` (`hrm:edit`, multipart: new live row + old
  row to the bin in one tx, omitted dates carry over); `DELETE …/:docId`, `GET …/documents/deleted`,
  `POST …/:docId/restore` (`hrm:delete`; restore 409 after 30 days). Audits carry the type, never the path.
- **Purge:** `StorageService.remove(paths)` (first object delete in the app) + `RepDocumentPurgeService`:
  batches of 100 past the cutoff, objects removed FIRST, rows deleted only after (re-checking `deleted_at`); a
  refused batch keeps its rows and is skipped for the rest of the run. Daily `@Cron` 03:00 Winnipeg + one
  run a minute after the server starts (main.ts only, never scripts). No audit row for the purge itself
  (`audit_log.user_id` is required and the job has no actor); counts go to the server log.
  `npm -w backend run documents:purge` (dry-run default, `PURGE_CONFIRM=yes`).
- **Frontend:** row actions (kebab) Open · Edit · Replace file · Delete. Edit reuses the dates panel with a
  Type picker (+ dirty guard); Replace re-reads an ID's dates for HR to confirm; Delete confirms first. A
  collapsed **Recently deleted** section (hrm:delete) lists who deleted it, when, the purge date and Restore.
  The toast has no Undo action (the toast API carries none); Restore sits right below instead.

**Operator:** `prisma:deploy` (adds `20261112300000`); `prisma:seed` re-syncs Admin's grants (deploys run it).


### File preview window (no migration)

**Ask (2026-11-12).** "Wherever we have a JPG or PDF there should be a preview window, a bit bigger to suit
the screen, formal." Built `components/data/FilePreviewDialog` on `Modal` (new `size="xl"`, 1200px max):
PDFs render page by page with pdf.js filling the window width (capped at 1000px), images fit the window
without stretching, any other type says so and offers Open in new tab. The dialog asks the caller for a fresh
signed URL on open and again for Open in new tab (receipt links live 60 s). Kind comes from the object name
in the URL (`lib/files/fileKind.ts`, tested). The pdf.js viewer moved from `features/documents` to
`components/pdf/` so two features share it; its CSS referenced three tokens that don't exist
(`--surface-sunken`, `--surface-raised`, `--shadow-md`), now real ones. **Used by:** rep documents (Preview
replaces Open, also on the rep's own view) and expense receipts (folder row + item detail). The Documents
module already had its own inline viewer. Other files still referencing the missing surface tokens:
`SignaturePad`, `signatures`, `audit`, `fieldPlacer` CSS (not touched).


### Super Admin: no permission checks, instant profile edits, three built-in avatars (no migration)

**Ask (2026-11-12).** "The Super Admin doesn't need permission checks; bypass them globally. Remove the photo
upload for them; let them pick one of three avatars with one click. A fun feature, keep it simple."

- **Guard:** `PermissionsGuard` returns true for `isSuperAdmin` before the permission lookup (spec'd with a
  permission the role row lacks); FE `useCan` mirrors it. Scope is untouched.
- **Profile:** the SA's change request is written as `approved` (reviewed_by = self) and applied in the same
  tx, audited as `approve`; the form says "Save changes" and the toast "Profile updated".
- **Avatars:** `preset:compass|wave|summit`, drawn in-house as SVGs in the brand navy/orange/blue
  (`frontend/public/avatars/`, fixed colours like the favicon). `avatarSource` maps a preset to
  `/avatars/<name>.svg` (same origin as the app, nothing to sign). The SA may send only a preset (or ''); a
  preset from anyone else is 422. `AvatarPresetPicker`: three 72px circles, click applies at once, selected
  ring + check.

Scope note: only the Super Admin's own account; Admins and other non-rep users keep the upload.


### Holdback removed from payroll entirely (migrations `20261113000000` + `20261113000100`)

**Ask (2026-11-13).** "Remove the 70/30 as a whole, and stop adding any held amount to payroll. We will do those
items offline." It had only been *configured* away (2026-11-11): the seed still wrote 0.7/0.3 and every
finalize still released old holds into net and set clawbacks off against them.

**Decided with the user:** holds still waiting are never paid by the system (marked `settled_offline`); old
runs stay readable, showing their held/released figures only where non-zero.

- **Engine unchanged.** `CommissionConfigProvider.getEngineConfig` passes `NO_HOLDBACK` (100%) in code; it no
  longer reads `holdback_config`, so a missing row can't 422 and re-entering a split can't revive it.
  `getHoldbackSplit` stays, only to label an old run.
- **Finalize:** steps (c) ledger write and (d) release + clawback set-off deleted. Full clawback deducts from
  net (#6). The draft preview no longer projects a release, so draft net = finalized net (the old preview
  ignored the set-off and could differ). No `holdback_released` notification.
- **Migrations:** `HoldbackReleaseStatus += settled_offline` (own file: Postgres can't use a new enum value in
  the transaction that adds it), then `held|scheduled → settled_offline`. Nothing else is rewritten (#2/#8).
- **Removed:** `GET /v1/pay-runs/:id/holdback`, `GET /v1/holdback-ledger`, Commission Config
  `holdback-config` + `holdback-release-setting` (+ `HoldbackService`, DTOs, `holdback-release.logic`), the
  `balance_migration:holdback` import (a batch staged before now gets a clear 422 at commit), dashboard
  fields (rep `holdback_pending_release` + `commission.holdback_release_30`, manager `roster_holdback`,
  business `holdback`, trends `holdback_released`), the chatbot `my_holdback` intent, the seed's split,
  release rule and `holdback_released` template. The tables stay.
- **Old runs:** run, payroll report and statement responses carry `has_holdback` (frozen held/released
  non-zero). Workbook: `advance_70`/`holdback_30` are no longer required layout fields and print only then.
  ADP export: `commission` column (was `commission_70`); `holdback_release` only for an old run that released.
- **Frontend:** pay run detail drops the Held card and both holdback panels; lines table says Commission
  (Released only for an old run); breakdown drawer waterfall is commission + incentives + expenses + bonus −
  clawback (old split rows only when `has_holdback`); statements show Commission only; Commission Config
  loses the split and release sections; dashboards lose the holdback cards and the hard-coded "70% advance";
  reports export says Commission; import, chatbot, notification catalogue and copy cleaned.

**Operator:** `prisma:deploy` (two migrations). The ADP CSV header changed from `commission_70` to
`commission`; if a payroll import maps by header, update its mapping.

**Verified LOCAL:** 1245 backend tests (payrun spec rewritten: no ledger write, no release even with a waiting
hold, full clawback, draft = finalize; §6 engine fixtures untouched) + typecheck + lint + build + contract
regen; FE build + lint + stylelint + vitest 162. Not seen in a browser.

### Tiers and the 70/30 removed from the system entirely (migration `20261113100000`)

**Ask (2026-11-13).** "Remove all the 70/30, holdback and tier stuff from code, UI and the system. The existing
data is demo data, update it to match. Tiers and splits are maintained by Redwave manually; they need to do their
sales work and export perfectly." Decided: greenfield keeps its own rate; old tier/holdback tables and columns
are DROPPED after converting the prices in force.

- **Pay model:** every sale item pays ONE flat rep rate, most specific wins: client+product → product →
  client+type → type. Greenfield internet skips the product steps and pays the greenfield rate (fixes the latent
  pitfall where an internet product's own rate would have beaten the greenfield rate). A missing rate throws →
  422. Paid in full; incentives unchanged.
- **Engine** rewritten to that model (no brackets, tally, tier snapshot or split). `engine.purity.spec` kept and
  adapted. New fixtures: 20 internet + 4 TV + 3 HP + 2 greenfield → $2,610; most-specific wins; greenfield
  ignores the product rate; missing rate throws; per-product clawback; both incentive modes.
- **Commission config:** tier schedule, per-product tier rate and base-prices services/routes/DTOs/specs deleted;
  `FlatRateService` takes every type (incl. internet) and an optional `product_id`; the provider builds only the
  four rate maps + incentives. `schedule-c-v2.ts` → `genesis-rates.ts` (internet 110, greenfield 100, TV 30,
  HP 30), seeded by bootstrap.
- **Migration:** converts each scope's entry-bracket rate → that scope's `internet` type rate and each in-force
  entry-tier product price → a product rate; renames `pay_run_lines.commission_70` → `commission`, rewrites old
  demo runs (`commission = gross`, `net` recomposed); drops `holdback_release_30`, `amount_held`,
  `gross_commission`, tier/tally/rate columns, `payroll_report_lines.advance_70/holdback_30` (saved payroll
  layouts lose those fields), `sale_items.tier_at_payment`, the tier and holdback tables and
  `HoldbackReleaseStatus`; renames behaviour `tiered` → `internet`. Unused `ImportType` values stay (Postgres
  can't drop enum values cleanly); the import refuses them.
- **Readers:** pay run (finalize/draft/backfill/report/statement/export), payroll workbook (one Total column),
  dashboards (no tier progress / distribution; rep `commission.commission`), margin rates-in-force (one
  `rep_rate`, resolved like the engine, now client-aware), chatbot, import (tier-schedule kind removed),
  reconciliation tie-out, billing/sales/import behaviour checks.
- **Frontend:** Commission Config = **Rep rates** (type or product, global or client) + Incentives; the tier
  screens, base prices, tier mode, `split.ts`, `TierProgressBar` and tier charts deleted; pay run / statements /
  drawer show Commission only; clawback, import, product-type, dashboard and report copy cleaned. Sales row
  actions and pay-run line actions are clickable icons (`RowActions iconOnly`).

**Not done:** the rep-rate IMPORT still takes product type only (no per-product column).

**Operator:** `prisma:deploy` (adds `20261113100000`); `prisma:seed` (bootstrap rates, idempotent).

### Rep banking details, ID holder details and the Data accuracy tab (migration `20261113200000`)

Client follow-up items 2 and 3 (item 4, the sales row icons, shipped with the tier removal above).

- **Banking:** `payment_details` gains `bank_name` (typed, else derived from the 3-digit institution number via
  `CANADIAN_BANKS` in `rep-profile.logic`; the FE keeps a copy to suggest it while typing) and `account_holder`.
  The routing number is **derived on read** both ways (electronic `0IIITTTTT`, cheque `TTTTT-III`), never stored.
  No migration (JSON column). The rep form shows Bank name / Account holder / a read-only Routing no.; the
  Banking card shows all of them. The account stays encrypted, masked and reveal-audited.
- **ID holder details** (migration `20261113200000_rep_document_id_details`): `rep_documents` gains
  `name_on_document`, `date_of_birth`, `document_number_ciphertext` (field-cipher) and `document_number_last4`.
  The reader prompt + `parseMrz` (TD3/TD1, 2-digit birth year placed by today's year) suggest DOB and number;
  `withMrzDetails` fills what the print lacked; a new `dob` check compares with the profile. HR confirms them in
  the document review dialog; they are saved on upload / edit / replace (replace carries the old ones over),
  **never logged** (the audit row records only `id_details_changed`) and the number is never returned unmasked.
  Storing a number without `PII_ENCRYPTION_KEY` is a 422. All document responses go through `toDocView`.
- **Data accuracy tab** (`GET /v1/reps/:id/data-accuracy`, `hrm:edit`; FE tab only with `hrm:edit`): the profile
  beside the latest live ID of each kind, same rows in every column (name, DOB, document no., issued, expires,
  address), grey value boxes, differences outlined in the warning tone, a summary banner. Match flags are the
  server's; a value missing on either side is "not on file", never a difference.
- **Tests:** MRZ DOB/number + century, `withMrzDetails`, the `dob` check, encryption + redaction + no-logging,
  the no-key 422, the comparison (latest per kind, live only, missing ≠ mismatch), RBAC; FE routing/bank-name and
  the column mapping. Verified LOCAL: 1165 backend tests, typecheck, lint, build, contract export; FE tsc, lint,
  stylelint, 153 vitest, build. **Not seen in a browser** (the local app points at production).

**Operator:** `prisma:deploy` (adds `20261113200000`). `PII_ENCRYPTION_KEY` must be set on Render to store
document numbers (it already is required for SIN / bank account).

### Sales export for offline tier and split work (no migration)

Reviewed against the client's 11 Nov sales export PDF. Redwave now does tiers and the 70/30 split by hand
from this file, so it has to carry everything they need.

- **Rates on unpaid sales:** the rate columns were blank until a pay run, which was almost every row. Now that
  each item pays one flat rate, the export shows the rate **in force on the sale date** for unpaid live
  sales. The server resolves it with `CommissionEngineService.rateInForce` (the pay run's own lookup,
  greenfield included) and the config is loaded once per sale date. It is never stored. The new **Rate basis**
  column reads `Paid` (frozen) or `Estimated`. No rate set = blank.
- **Deleted sales** were exported (and logged as "exported", which skewed "only new"). They are now left out
  unless the status filter is `deleted`.
- **New columns:** Incentive, Rate basis, Pay period, Validated on, MPU ID, Street, City, Province, Postal
  code. **Product** lists every product on the sale (internet first). **Status** is the human label.
- **Excel/CSV money is numeric** (plain decimal; Excel cells are numbers, 2 dp), so Redwave can total it.
  The PDF keeps `$` formatting and drops the detail columns (`pdf: false`) to stay readable.
- Removed the stale `tier_at_payment` field from `SaleItemResponse` (the column was dropped on 13 Nov).
- Verified LOCAL: 1167 backend tests, typecheck, lint, build, contract export; FE tsc, lint, stylelint, 156
  vitest, build. Not seen in a browser.
- **Follow-up:** a **Clawed back** column (per sale, summed from the clawback records, export only) so the
  deduction shows next to the paid amount; **Client** is left off the PDF (Channel already shows the code)
  to give the printed table room.

### Duplicate guard and pre-handover data cleanup (no migration)

The client's export still showed test sales (`RW-D-*`), hundreds of deleted re-import copies and, worse,
**the same household validated twice** (e.g. `2026-07-03-MPU-3291-VF` and `-VF-1`, same rep and customer).
Re-importing a file created a second payable copy of every sale, because neither the import nor manual
entry looked at the MPU, and the Sale ID just appended `-1`.

- **Guard:** the live-sales import classifies a row whose client + MPU matches a non-deleted sale (or an
  earlier row of the same file) as `duplicate`, and the reconcile gate blocks it. `SalesService` create
  returns 409 with the existing sale code. It runs on the caller's tx, so it also protects the import commit.
  Rows without an MPU (RF Now) are unaffected. Deleted sales don't count, so a corrected re-entry still works.
- **Cleanup** (`npm -w backend run data:cleanup`, dry run by default, `CLEANUP_CONFIRM=yes` writes, one tx):
  removes the demo reps and everything they own (statements that billed a demo sale, demo-only pay runs,
  expenses, documents) and deactivates their logins. It collapses client + MPU duplicates, keeping the
  single paid copy or else the oldest, and reports any group with two paid copies. It purges soft-deleted
  sales unless a clawback, payroll line or statement line still points at them. Same-name lookalikes
  without an MPU are only listed. Pure planner in `common/ops/sales-cleanup.ts`, spec'd.
- **Export:** "Channel" (it printed the client code under a second name) is now **Client** (code); the full
  name is **Client name** in CSV/Excel. Removed two unused 70/30 / tier CSS rules from the pay-run styles.

### Client meeting 2026-11-16: commission reports, duplicate approval, 5-day edits (migration `20261116000000`)

Sixteen requests plus handwritten notes from the 2026-11-16 meeting, built by six parallel workstreams
(see `AGENTS.md`). Billing was kept unchanged by decision.

- **Commission reports replace fixed pay runs.** `pay_runs` gained `date_from`/`date_to`/`client_id`/`rep_id`/
  `label`; `pay_period_id` is nullable. A draft previews per-rep totals and per-sale detail; Mark as paid runs
  the existing finalize transaction over the window and scope. The claim `updateMany` count must equal the
  draft's sale count, otherwise 409 and a full rollback, so a sale validated or paid between preview and mark
  can never be paid twice or silently skipped. Expenses join by item date in the window
  (`run-window.logic.ts`). `pay-run.range.spec.ts` drives the service against an in-memory store with the real
  engine. Legacy period runs still finalize.
- **Clawbacks and reconciliation hidden.** Nav, routes (redirects), crumbs and dashboard widgets removed;
  `ClawbackModule` binds the zero provider. Code and data kept. Old runs that really deducted a clawback no
  longer show that line, so their visible components do not add up to net; the stored net is correct.
- **Duplicates flagged, not refused.** `sales.duplicate_of_sale_id` + approve-duplicate endpoint; validate is
  blocked until approved; import reconcile gained `accept_duplicate`. Supersedes the 409 guard of the
  previous entry.
- **5-day sale edits.** `sale_edit_requests` table; `sale-edit.logic.ts` computes the window in Winnipeg time;
  SaleEditPage + SaleEditRequestsPage; notifications `sale_edit_requested` / `sale_edit_decided`.
- **Sales form.** Province/State and City dropdowns (`lib/geo/regions.ts`, mirrored in `common/geo`); Rep ID
  always required; `useReps` fetches 100 active reps (the 20-row default is why reps after REDWAVE15 looked
  missing).
- **Reps.** Precise per-field 409s (a partner-code clash used to say "rep_code already used"), rep_code vs
  external_code cross-check, natural rep_code sort, recruitment document type, Linked login picker, photo zip
  export (`GET /v1/reps/photos/export`), daily birthday cron + upcoming-birthdays card.
- **Imports.** Blank optional cells no longer error; unparseable values get their own message; blank and
  Total rows dropped (`dropUnusedRows`).
- **Expenses.** Receipt required for every category except km (absent config = required); gratuity removed
  (migration data fix); the bootstrap seed no longer overwrites the SA's receipt settings on reseed;
  round-trip confirm dialog.
- **Documents and calendar.** Full-page signing (`/documents/:id/sign`), pending-signatures banner on the
  dashboards and documents list, FieldPlacer fixes, DatePicker rewrite (month/year jump, Winnipeg today,
  keyboard grid, touch targets).
- **Leaderboard and assistant.** Approved + pending counts, colour-coded; Gemini function-calling assistant
  over scoped tools, SA on/off in Administration, stub fallback without a key.
- **Verified LOCAL:** backend 139 suites / 1301 tests, typecheck, lint, build; contract export + gen:api;
  frontend build, lint, stylelint, 43 files / 201 tests. **Not seen in a browser yet.**
- **Found while testing on a copy of live (2026-11-18).** 13 sales stored the province inside the city ("Edmonton, AB"), so addresses printed "AB, AB". `common/geo/regions#splitCityRegion` (mirrored in `lib/geo`) now splits such a value on create, edit and the live-sales import, the detail page guards old values, and migration `20261118000000_sale_city_province_fix` repairs the stored rows. Every action button got a leading icon (`leftIcon`, lucide, 16px); dialog-dismiss buttons (Cancel, Close, Keep editing, Discard) stay text-only so the main action stands out. Same pass: a product whose name equals its type no longer reads "TV · TV" (`lib/format/text#sameLabel`/`joinDistinct`), and record History reads as "Field: before → after" in plain words with internal ids hidden (`features/audit/historyDiff.ts`, spec'd); the raw JSON stays behind "Technical details" and in the Audit log drawer.
- **Operator:** `prisma:deploy` (two migrations) then `prisma:seed` (adds the four notification events). Set
  `GEMINI_API_KEY` on Render only if Redwave wants the AI assistant (tool results go to Google).

## App Review Feedback follow-up: auto-validate, wider duplicates, rep exports, assistant small talk, background checks (migration `20261128000000`)

**Why.** Redwave re-checked its 2026-11-13 "App Review Feedback" PDF against the live app on 2026-11-27 and marked each item Done or Remaining. This batch covers the Remaining items that needed no further input.

**What changed.**
- **No per-sale validation (Admin side → Validation).** `resolveSaleCreate` now writes a clean sale as `validated` (`validated_by` = submitter), for manual entry and the live-sales import. Only a flagged possible duplicate is created `entered` and waits under the sidebar's **Needs review** (the old Validation preset). Approve-duplicate validates in the same write. Pay Run is untouched; it still claims `validated` by `sale_date`. A client-report import confirms sales: it matches entered + validated, and an already-validated sale is a no-op (it would otherwise 409 and roll the batch back). The live-sales "status" column is now inert for clean rows.
- **Duplicates by name or address (High #3).** New pure `sales/sale-duplicate.logic.ts`: same client, not deleted, with MPU first, then street + city (folded, with street-type words normalised: "Drive" = "Dr"), then full customer name (two words or more). Flag, never block. `sales.duplicate_reason` records why, and the badge, banner and notification say it. The candidate query is narrowed by MPU, house number and name, then decided in JS.
- **Reps export their own sales (Rep side → Reports).** Sales Rep gained `sales:export` (bootstrap, so `prisma:seed` applies it). The export was already scope-filtered and shows rep rates only (#3). The catch: "only new" is company-wide, so a rep's export would have hidden those sales from the admin's next "only new" file. `report_exports.personal` now marks a self-scope export; shared "only new" ignores personal exports, and a rep's "only new" reads only their own.
- **Assistant (High #4).** In basic mode (Gemini off), "how are you", "what do I have access to" and "who is REDWAVE05" all got the refusal. The stub now routes greeting / help / rep_lookup first. Help lists only what the caller's role may ask. The new `rep_lookup` tool (basic + AI) resolves a rep or partner code **scoped in the query** (a rep only ever finds themself), returning name, status and manager only.
- **Background checks (Naimur).** New `background_check` doc type with HR-typed issue + expiry dates (`DATED_DOC_TYPES`). It is deliberately NOT in `EXPIRING_DOC_TYPES`, so it is never sent to the ID reader and never compared on Data accuracy.

**Migration** `20261128000000_sale_duplicate_reason_autovalidate`: `sales.duplicate_reason` (backfilled `mpu` for existing flags) and `report_exports.personal` (default false). Additive.

**Operator, after deploy.** `prisma:deploy` → `prisma:seed` (rep export grant) → `npm -w backend run sales:auto-validate` (dry run), then with `AUTOVALIDATE_CONFIRM=yes` to validate the backlog of entered sales.

**Deferred.** Billing custom date range and the "An unexpected error occurred" on statements (needs the Render log line or correlation id). The import item the reviewer marked "remaining" (MPU ID and activation date are already optional; needs the failing file). An edit that changes a sale's name or address does not re-run duplicate detection.

## Import reads the real files: VF/RF bills and the NLF sold report (no migration)

**Why.** The reviewer marked the import "remaining", and Redwave sent the files it actually uses: the VF and RF weekly bill sheets (CSV) and a Northern Lights Fiber "sold report" exported from the sales-tracking app (xlsx). Run through the real parse → map → clean → classify pipeline, every row of each failed.

**Causes and fixes.**
- **Client in "Channel" / "Workspace".** Neither was a client alias; every row said client_code is required. Added both. A workspace like "Northern Lights Fiber - Redwave" resolves to the ONE client whose name it starts with (`party-resolve.logic#resolveClientRef`).
- **Header words claimed the wrong columns.** "Agent Name" became the customer (shared word "name"), the building-type "Type" column became the product types (and, as an explicit cell, overrode the TRUE/FALSE flags), "Competitor Product (old)" became product types, "Unit No" became the MPU ID. `suggest-mapping` now ignores generic words (name, type, code, date, product, unit…) for containment/token matches; exact aliases still match them.
- **The plan was ignored.** Every sale got the client's FIRST internet product, so the per-product billing rate (and any per-product rep rate) could be wrong. New optional `product_name` (Product / Internet Speed): resolved by folded name within the client at classify (error naming it when absent), and the commit handler attaches that product for its type.
- **One-cell addresses.** New pure `address.logic#splitServiceAddress`: street / city / province / postal, reading from the end; handles land locations with no town, a bracketed note after the province, rural municipalities (kept beside the town), and geocoder tails ("…, Alberta, T9X 1G2, Canada"; "Vermilion, Town of Vermilion" → Vermilion). Unrecognised shapes are kept as written.
- **Sold-report add-ons.** "TV Add-on" / "Home Phone Add-on" yes/no columns are read as type flags; a bare "Phone" (contact number) never is.
- **Rep by name.** `party-resolve.logic#resolveRepRef`: code or partner code first; else the whole name ignoring spaces ("adnansaquib") or every word belonging to exactly ONE active rep ("Rahman Shifat"). Resolved codes are written back into the staged row so commit never re-guesses; each name match is shown on the row; an ambiguous name is an error listing the candidates.
- **Encoding.** `parser.service#decodeText`: a CSV that is not valid UTF-8 is decoded as Windows-1252 ("St Anne's Rd" had become "St Anne�s Rd").

**Decided.** Drop-permit rows (no internet; RF bills them at $73) stay out of the import: they error under SALE-001a and are marked Ignore; billing stays offline. Same-household rows in one file (e.g. the McIntyre/MbIntyre pair) are flagged by the address duplicate check at commit.

**Verified.** The actual VF, RF and sold-report files through the real parser/mapping/cleaning; 243 import specs (address, party resolution, staging of each file shape, named-product commit).

**Follow-up (same day): one standard wording for every import row issue.** Operators could not act on messages like `client_code is required` or `rep RW-D-0001 not found or not active`: they named internal keys, often dropped the value that failed, and rarely said what to do. New pure `import/issue-format.logic.ts` builds every message as `<Column>: <problem, quoting the value>. <fix>.` (`fieldLabel` maps keys to the column a person sees; `missingIssue` / `invalidIssue` / `clientNotFoundIssue` / `repNotFoundIssue` cover the common cases). All classifiers (live, historical, client report, rates, clients, products, reps), the date/amount checks, the name-match and product-name checks and the client-report candidate messages now use it. The FE `IssueText` (rows table + grouped-issue banner) bolds the column. The error-report CSV carries the same text.

## App Review Feedback gaps: customer phone, incentives hidden, weekly leaderboard, vendor licence (migration `20261128100000`)

**Why.** Checking the review PDF item by item against the code (not only the reviewer's Done/Remaining comments) found four items that were never built.

- **Customer phone on a sale [High].** New nullable `sales.customer_phone` (free text, max 30). Carried by create/update DTOs, the response, the 5-day edit diff (blank clears, like first/last name), the sale form (`PrivateInput`, so the browser never autofills the rep's own number), the detail page (a tap-to-call link), the sales export (Phone column) and the live-sales import (`customer_phone`, aliases phone / phone number / cell; the sold report's "Phone" column now lands here).
- **Remove incentives for now.** Hiding the section alone would have let an existing incentive nobody can see reach a pay run, so `CommissionConfigProvider` returns none while `INCENTIVES_ENABLED = false` (a spec proves it does not even read them). Same keep-the-data pattern as clawbacks. The admin hub card and page subtitle no longer mention incentives.
- **Leaderboard week-based, pending yellow / accepted blue.** `GET /v1/leaderboard` takes `range=week` (default, Mon–Sun in Winnipeg, pure `leaderboard-window.logic`) or `range=period` and returns the `window` counted. The page has a This week / Pay period switch and shows the dates. Accepted moved from green to blue (`--chart-1` / `--info`); pending stays yellow. Counts only, as before.
- **Consumer protection / vendor licence.** New `vendor_licence` rep document type with HR-entered issue and expiry dates (`DATED_DOC_TYPES`); its status is the existing expiry flag (expired / expires within 60 days). Not an ID, so never sent to the reader or Data accuracy.

**Operator.** `prisma:deploy` applies `20261128100000_sale_customer_phone` (additive). No seed change.

## Import never fails the whole file: salvage, partial commit, "what's missing" (migration `20261130000000`)

**Why.** Imports were all-or-nothing: one bad optional cell or one unknown add-on failed the row, and any failed row blocked Commit for the whole file. Redwave asked that entries with empty or bad data still go in as long as the minimum is there, with a proper message at the top saying what is missing so people can decide whether to correct it.

**Decisions (Redwave).** Bad product data: import the usable part, leave the rest empty and flag it. Possible duplicates: imported held.

**What changed.**
- **Minimum vs salvage.** A live-sale row is skipped only without a client, an active rep, a readable sale date, a customer, or an internet product the client has. The pure `salvage.logic#salvageLiveRow` handles the rest: unknown types and add-ons the client has no product for are left off, an unknown plan falls back to the default product, unreadable optional cells (activation date, status, MPU, phone, postal, province) are left empty, an unreadable greenfield is No. Each produces a standard `Column: problem. fix.` warning; a row's messages are one per line.
- **Partial commit.** `reconcile-gate.logic#planCommit`: matched rows apply, live-sales duplicates are applied as HELD sales (SalesService flags them; commit already needs `import:approve`), unresolved rows are marked `ignored` with their issue kept (`resolved_by` empty tells an automatic skip from a manual ignore). Only a batch with nothing applicable is refused (422 with the reason). One transaction with an explicit 120 s timeout; re-commit stays a no-op.
- **Warnings follow the sale.** `sales.import_warnings text[]` (migration `20261130000000_sale_import_warnings`) is written by the live-sales handler via `createWithinTx({ importWarnings })`. The sales list has a top banner + `has_import_warnings` filter + "Missing data" badge; the sale page lists them with Edit and **Mark as checked** (`POST /v1/sales/:id/dismiss-import-warnings`, `sales:edit`, audited). A draft commission report shows `sales_with_import_warnings` for its window and scope, since a dropped add-on would pay the rep short until fixed.
- **"What's missing in this file".** Pure `file-summary.logic`: counts (ready / with missing data / held / skipped), missing required columns with the column names that work (a field supplied another way, e.g. product types from yes/no columns, is not reported), and a "set up first" list aggregating each missing client / rep / product / plan / unknown type once with its row count. Returned on the preview and on `GET /v1/imports/:id` (`ImportBatchDetailResponse`). The FE `FileSummaryBanner` shows it at the top of both; the review gets a row filter (All / Missing data / Held / Skipped) and Commit reads "Commit N rows". `splitIssue` moved to `lib/format/issueText` so sales can bold columns too.

**Verified.** The four real Redwave files (VF and RF bills, the NLF sold report and the NLF template file) through the real preview against a stand-in database: VF 166 ready / 26 skipped (11 drop permits + reps deliberately missing from the stand-in), RF 116 ready / 1 with a plan warning / 24 drop permits skipped, sold report 18 ready / 1 missing Home Phone / 6 skipped for an unknown rep, template file 9/9 ready. Plus specs for salvage, planCommit, the mixed partial commit, sale warnings + dismiss, file summary, the commission-report count.

**Operator.** `prisma:deploy` applies the additive migration. No seed change.

**Follow-up (same day): fix a skipped row where you see it; rows as a table; search.** Redwave's first committed import skipped two rows (a rep's partner code was missing), and the only way to bring them in was to rebuild a file by hand; the error report was empty after commit (skipped rows become `ignored`) and held each row as one JSON column. Now: `POST /v1/imports/:id/rows/:rowId/import` (`import:approve`, committed batches) applies the corrected values, re-checks the row against today's data with the staging classifier and imports it with the commit handler in its own transaction, or keeps the edits and returns the new reason (an imported row is refused, so nothing is created twice). The FE `RowFixModal` replaces the raw-JSON editor with labelled fields per import type and the reason on top ("Save and re-check" while staged, "Fix and import" once committed). The rows table shows plain columns per type (`rowColumns.ts`: a sale reads Customer · Address · Rep · Products · Sale date), keeps the reason visible, and links imported rows to their sale. The error report now includes rows skipped at commit, one column per system field plus a `reason` column, so it can be corrected and imported as is. Separately, the sales list search now also matches the client (name/code), the rep (name, rep code, partner code) and the address: typing a client's name found nothing before.

## Every row is imported: missing required values go on stand-ins (no migration)

**Why.** Naimur reviewed the import page (two rows skipped because rep "REDWAVE63" was not found) and asked that even a row missing a REQUIRED value be imported with a warning, so Redwave can fix it by hand later, and that such a sale count right away. Keep the warning loud so it gets noticed.

**The constraint.** Every sale must have a rep, a client and a sale date in the schema, and pay run, billing, the Sale ID, scoping and the leaderboard all assume them. Making them nullable was a large, risky change. Instead a missing one gets a clearly marked stand-in.

**What changed.**
- **System placeholders** (`common/placeholders/placeholders.ts`, created by the bootstrap seed, idempotent): the `UNASSIGNED` rep (field manager = SA, code reserved for good, #11) and the `UNASSIGNED` client (no products, no rates, so never billed). Both are hidden from the reps and clients lists, and so from every picker.
- **Salvage never skips.** `placeholdersFor` (salvage.logic): unknown/blank/ambiguous rep → Unassigned rep; unknown/blank client → Unassigned client with no products; missing/unreadable sale date → today (Winnipeg); missing customer → "(no name)". No internet is a warning, not a skip. Each has a standard warning on the row and on the sale. Without the seeded placeholders a row errors as before, never a silent pick.
- **Sale creation.** `createWithinTx({ allowIncomplete })`, passed only by the live-sales import: skips SALE-001a and the scope check for the Unassigned rep only; sales on the Unassigned client are not duplicate-checked against each other. Manual entry keeps every rule.
- **Never paid, never ranked.** Pay run `repsWithValidatedSales` (which drives draft AND finalize) excludes the Unassigned rep; a draft reports `sales_without_rep` (danger banner "N sales have no rep and will not be paid"). The leaderboard excludes it too.
- **Completing it.** `missing_details` on every sale response (pure `sales/sale-missing.logic`) and `POST /v1/sales/:id/complete-missing` (`sales:edit`, audited): rep only from Unassigned, client + products only from the Unassigned client, products only with a product warning, sale date only with a date warning, customer only with a customer warning; entered/validated only. A new client or date re-mints the Sale ID; a new client re-runs the duplicate check (a match holds the sale). The warnings it settles are removed. FE: "Complete missing details" dialog on the sale page; the sale banner turns red while the rep is Unassigned.

**Verified LOCAL.** Backend 149 suites / 1407 tests, typecheck, lint, contract export; frontend gen:api, build, lint, stylelint, 216 tests.

**Operator.** No migration. After deploy run `prisma:seed` (bootstrap only) to create the two placeholders; until then imports behave as before.

## Billing data export for any date range, client-wise (no migration)

**Why.** App Review Feedback (High): billing is prepared offline, so the app only needs to export the billing data client by client, over a custom start and end date instead of a billing week. Statements could only be produced per numbered billing week.

**What changed.**
- `StatementService.priceClientPeriod` was split: the pricing body is now `priceClientWindow(client, from, to)`, which returns what it could not price instead of throwing. The statement / invoice / preview path still 422s on an unpriced product exactly as before (spec-locked).
- `POST /v1/billing-exports` (`billing:export`, audited as `billing_range_export`): `{date_from, date_to, client_id?}`, at most 366 days. One client, or every active client with sales in the range (the Unassigned import placeholder is never billed). One row per billable sale on sale_date (#7), priced from client billing rates only (#3). Nothing is numbered, frozen or stored. An unpriced product does not block the export: it is named per line (`missing_rates`) and per client (`unpriced`).
- `StatementPreviewLineResponse` now documents `rep_external_code` (the server already sent it).
- FE: `/billing/export` (crumb under Billing): From / To / Client, then Show, then one card per client (reusing `StatementLinesTable`), then Export (CSV / Excel / PDF) with client, agent, customer, address, products, flags, each rate component, total and a Missing rate column. A danger banner lists any missing rates with a link to Clients & Products. The Billing page's primary action is now "Export billing data"; statement generation stays as a secondary action.

**Verified LOCAL.** Backend 149 suites / 1414 tests (5 new for the export), typecheck, lint, build, contract export; frontend gen:api, build, lint, stylelint, 216 tests. Not seen in a browser.

**Operator.** No migration, no seed change.

**Follow-up (same day): the date range IS the Billing screen.** The review asked to *replace* the billing week selector with a start and end date, but the first cut put the range on a separate page and left `/billing` opening on the week picker. Now `/billing` is the date-range export (title "Billing"); issued weekly statements moved to `/billing/statements` (a "Statements" button on Billing; detail pages, the not-found link and statement notifications point there); `/billing/export` redirects to `/billing`. A user with `billing:view` but not `billing:export` lands on the statements list. Same day: Billing filters line up by label, empty states use the standard component, and Generate all skips the Unassigned import client.

**Follow-up: week option kept, data shown upfront.** Redwave asked to keep the week option and to see the data without pressing anything. The Billing screen now opens on this year so far, all clients, and loads by itself (a query keyed on the filters, kept 5 minutes, no refetch on focus since each load is audited). A **Billing week** picker (newest first, up to the current week) fills in that week's Mon–Sun; typing dates switches it back to "Custom dates". The Show button is gone.

**Follow-up: a readable Billing table.** With real data (VF: 1,129 sales) the reused statement table was unreadable. The Billing screen now uses its own `BillingRangeTable` (issued statements keep the workbook layout): a customer with several sales is one collapsible row with a count and a cents-exact subtotal (pure `billingRange.logic#groupByCustomer`, case/space-folded names); Internet / TV / Home phone each show the amount when sold ($0.00 kept) or "—", replacing a flag column plus a price column; Channel dropped (the card names the client); the address is one truncated line with a tooltip; money right-aligned and never wrapping (`USD 60.00`); Agent and Total sticky while scrolling sideways; a warning icon on the Total names products with no rate; 25 customers per page. The pager moved out of `DataTable` into the shared `components/data/Pager`. The missing-rate banner is collapsed by default and lists one line per client + product with a sale count and date span (`summariseUnpriced`). The export file is unchanged (one flat row per sale).

## Import upload and commit hardening; audit ids (no migration)

**Why.** Two production failures in a row (2026-12-11/12). A correct VF bill CSV was refused with "an Excel (.xlsx/.xls) or CSV/TSV file is required", and a 63-rep master import failed at commit with "An unexpected error occurred".

**Causes.**
- **CSV refused:** `@nestjs/common` 11.1's `FileTypeValidator` identifies a file by its magic number and ignores its name. CSV/TSV are plain text with no magic number, so every CSV was refused. Reproduced with the installed version: CSV and TSV rejected, XLSX accepted.
- **Reps commit:** `reps.rep_code` and `reps.external_code` are both UNIQUE, but the reps classifier only checked the rep code against the database. A repeated rep code or partner code in the file, or a partner code an existing rep already holds, passed the review and was refused by Postgres mid-commit. The Prisma error became a masked 500 with no row named, and the batch rolled back.
- **Audit ids:** `audit_log.entity_id` is a UUID column. Product-type create/edit (the type key) and period-calendar generation (a period number) passed text, so the request failed AFTER the change was saved. Same bug class as the billing all-clients export and the margin denial fixed earlier.

**What changed.**
- `import/import-file.validator.ts` replaces the magic-number check on both import uploads: a known extension (`xlsx|xls|csv|tsv|txt`), or a spreadsheet/text mimetype when the name has no extension. Same rule the parser uses to pick CSV vs Excel. Other uploads (PDF/images) keep Nest's check, which works for binary formats.
- `classifyReps` finds every reps collision before commit, case-insensitively and across the file: rep code repeated in the file, rep code already someone's partner code, partner code repeated in the file, partner code already used by another rep. Each is a standard row message naming the other rep.
- `import/commit-error.logic#rowCommitError` wraps every commit handler call (full commit and "Fix and import"): a database refusal (P2002 unique, P2003 reference, P2000 too long, P2020 too large, P2006/P2007 format) becomes a 422 `Row N: <Column>: <problem>. <fix>.`. Domain and client errors gain the row prefix. Any other error stays a masked 500 (arch §11). The batch still rolls back whole (#8).
- `AuditService.log` (via the pure `auditRow`) files a non-UUID entity id under the actor and keeps the key as `after_json.entity_key`, so no caller can fail a request this way again.

**Verified LOCAL.** Import + audit suites (304 tests, new: validator 16, reps collisions, commit refusal message, rowCommitError, auditRow), then the full backend gate.

**Operator.** No migration, no seed. The rep import that failed can be committed again after deploy; if it has a repeated or taken code, the review now shows which row and which rep.

**Follow-up (same day): fix steps in the commit window; empty templates on the upload step.** A failed commit used to be a corner toast. `CommitConfirmModal` now keeps the window open with a danger banner: for a refused row (`Row N: <Column>: <problem>. <fix>.`, parsed by the pure `import.logic#commitFailure`) it names the row, shows the reason with the column bold, and lists the steps (find the row, Edit or Skip it, commit again; nothing was applied); for a server fault it says nothing was imported and shows the support reference (`details.correlationId`); the button reads "Try again". The upload step (`NewImportPage`) now offers an EMPTY template (header row only, `templates#templateRows(def, true)`) for the selected import type as Excel or CSV, plus its required columns; the import home keeps the example version. Every import type is mapped to a template (spec-locked). FE only.

**Follow-up: commit re-checks, and every failure is pinned to its row.** The 63-rep batch still failed with a masked 500 after the deploy: it had been STAGED before the new reps checks existed, so its rows were still "ready", and the refused row raised an error the row-mapper did not translate. Now: (1) `ImportService.recheckBeforeCommit` re-runs the staging classifier on every row about to be applied, against today's data, for all master/config targets (clients, products, reps, billing/km/rep rates, historical sales); a row that would fail is marked `error` with its reason and the commit answers 422 before writing anything. (2) Any handler failure, including one nobody anticipated, becomes a `RowCommitFailure` (`commit-error.logic#toRowFailure`): the transaction rolls back, the reason is saved on that row outside it, the real error is logged with the row number, and an unanticipated one carries a support reference. (3) The 422 carries `details.rows` (row number + reason each) and `remaining`; the commit window lists the rows, explains that they are now Skipped, and offers "Import the other N rows" (the next commit skips them). The rows table refreshes after a refusal (`useCommit` invalidates on settle).

**Follow-up: a reps import updates reps already in the system.** The 63-rep file listed people who were already reps: each under a new code (`RW-D-0032`) with their existing code as the partner code (`REDWAVE32`), so every row was refused as "partner code already used". Creating them would have made a second record per person, splitting sales and pay. Now a row whose code (rep code or partner code, either column, case-insensitive) matches an existing rep with the same name (folded: case, accents, spacing) is matched to that rep. The review lists the changes ("Will update: Hire date 2026-01-01 → 2026-05-24; Status active → TERMINATED. The rep code stays REDWAVE32") and commit applies exactly that plan (`repUpdatePlan`, pure, shared). The rep code never changes (#11). A code on a different person, codes on two different reps, or two rows about one rep stay row errors. A batch already staged picks this up through **Apply mapping** (re-classifies every row) or a re-upload; the commit re-check runs it too.

**Sale type dropdown (2026-12-23).** Shadman asked for a dropdown in place of the "Greenfield request" switch on the sale form: Regular (preselected, top), Greenfield, MDU, FTTN, Walleye, Drop permit. New `SaleType` enum + `sales.sale_type` (default `regular`); the migration backfills `greenfield` where `is_greenfield` was true. To keep the money path untouched, `is_greenfield` stays the pay-run signal and is derived from the type in one write (`applySaleType`, replacing `applyGreenfield`), which also recomputes `counts_toward_tally`. Create / edit / edit requests / validate / `POST /:id/greenfield` accept `sale_type` and still accept the old boolean (pending edit requests filed before the change carry only `is_greenfield`). The live-sales import gained an optional `Sale type` column (unknown value → imported as Regular with a standard warning); sales list and detail show a Sale type badge, the CSV/Excel export a Sale type column next to Greenfield. No RBAC change. Verified LOCAL: backend 153 suites / 1454 tests, typecheck, lint, build; frontend build, lint, stylelint, 227 tests. Operator: `prisma:deploy` applies the migration.

**No technical details on screen (2026-12-23).** The sale History panel showed a "Technical details" toggle with raw JSON and internal ids. Removed everywhere: the History toggle; the audit log's raw Before/After, id fragments and table names (Type and Action are now dropdowns of plain names); id fallbacks in expenses, km rates, reconciliation, clawback entry and breadcrumbs; the import "Batch 4f2a…" subtitle; the placeholder home page ("useCan", "CLAUDE §5"); "GEMINI_API_KEY" in Assistant settings; internal type keys in the import preview and on Product types (a new type's key is now derived from its name); code styling in the billing no-rate banners; the environment and commit in the footer (the commit moved to `<html data-build>`). History now NAMES what it used to hide: `GET /v1/audit-logs` resolves every uuid a row mentions (reps, clients, products, users, sales, roles) into `names` + `record_label`, so "Rep: Jane Doe (REDWAVE32)" appears instead of nothing; sale types read MDU/FTTN/Drop permit. The import support reference is shortened to 8 characters and labelled "Reference for support" (the full id stays in the server log line). Verified LOCAL: backend 1455 tests, typecheck, lint; frontend build, lint, 229 tests.

**Manager validation switch (2026-12-25).** The team asked that every sale go to the manager for validation, with the manager able to set the sale type (FTTN, MDU...) while validating. Since 2026-11-28 a clean sale was validated on entry, and Naimur had gone both ways, so this is a Super Admin switch, not a code rule: new singleton `sales_settings.require_manager_validation` (migration `20261225000000`, lazily created, no row = ON), `GET/PATCH /v1/sales-settings` (`settings:edit` to write), and a "Sales validation" card on Administration. `SalesService.create` reads it (`requiresManagerValidation`) and, when on, creates the sale `entered` and notifies the rep's field manager (`sale_awaiting_validation`, seeded; skipped when the manager entered it). Imports are excluded by decision: `createWithinTx` never asks. Managers could only VIEW sales, so the built-in Manager role gained `sales:approve` (validate, bulk-validate and set the sale type are all roster-scoped by `loadScoped`). `SaleTypeControl` replaces the "Mark greenfield" button on the sale page and is the Sale type cell for entered sales in Needs review. Pay safety: a draft commission report now returns `sales_awaiting_validation` and shows a warning with a link to Needs review, since unvalidated sales are left out of pay. Also removed a `clients:view` permission key from the sale form copy. Verified LOCAL: backend 1461 tests, typecheck, lint, build; frontend build, lint, stylelint, 229 tests. Operator: `prisma:deploy` (table) then `prisma:seed` (Manager permission + notification event).


## Expense rep names + TRUE/FALSE sales export (2026-12-25)

**Bug:** the expense list, detail page and export showed "Unknown rep" for most items. The names came from
the `/v1/reps` lookup called with no `limit`, so only the first 20 reps (the list default) were loaded; with
60+ reps the rest never resolved. **Fix:** every expense item response now carries `rep { full_name, rep_code }`
and `submitter { full_name }` (Prisma include in `expenses.service` + `expense-report.service`), and the FE
reads them through `features/expenses/expenseOwner.ts` (an item with no rep shows its submitter, the person
the expense belongs to). The expense reps lookup still feeds the pickers and folder list, now with
`limit: 100`. No migration. **Sales export:** the Internet / TV / Home Phone / Greenfield flags are written
as TRUE/FALSE (team request); Excel gets real boolean cells via the new `ExportColumn.boolean`.
Verified LOCAL: backend 1461 tests + typecheck + lint + build; contract export + gen:api; FE build, lint,
stylelint, 229 tests. Not seen in a browser.

## Rates start on any date + self-extending period calendars (2026-12-25)

**Bug:** no billing rate could be added on 25 Dec 2026. The Effective from field was a pay-period list
filtered to periods starting today or later, and only 2026 had ever been seeded (period 26 started 20 Dec),
so the list was empty. The same applied to rep, product and product-type rate forms.
**Decision (owner):** rates start on any date. The pay-period rule dated from fixed pay runs, where one run
priced a whole period; since commission reports (2026-11-16) each sale is priced by the rate in force on its
own sale date, so a mid-period start is correct. The four forms now use `DatePicker` (min today; the server
still rejects back-dating), matching km rates; `PayPeriodSelect` was removed. The rep-rate form gained the
end-on-or-after-start check the billing form already had.
**Calendars:** `PeriodExtensionService` appends future pay periods and billing weeks daily (and once after
boot) up to a year ahead. Append-only with `skipDuplicates`; refuses (logs) when the shape in force would
not start the day after the last stored period, so it never creates a gap or overlap. Moving periods stays
the guarded Regenerate. No migration. Verified LOCAL (see the gate run in the commit).

## Weekly mileage sheet + receipts PDF + Lunch/Dinner on meals (2026-12-26)

**Request:** a team member sent "Mileage ERP sample sheet.xlsx" (Trips: one row per rep per day with from/to,
trip type, claim km, mileage, lunch, dinner, gas, hotel, other, day total, status, manager notes; Week Summary
per agent) and asked for the expense export in that shape, with the receipts attached.
**Built:**
- `expense-workbook.logic.ts` (pure, spec'd against the sample: Redwave33's week gives 712.12 km, $320.44
  mileage, $270 meals, $590.44 total). Claim KM = `billable_km`, Mileage = the km log's `computed_amount`,
  other money = the frozen `amount_cad`; a foreign item not yet converted is left out of the money and named in
  the notes. "As written" = a km log whose stops have no coordinates (typed distance).
- `ExpenseWorkbookService`: `POST /v1/expense-exports/workbook` (.xlsx via exceljs, Trips + Week Summary) and
  `POST /v1/expense-exports/receipts` (one PDF via pdf-lib: cover + one captioned page per receipt image, or
  each page of a receipt PDF scaled onto a captioned page; an unreadable receipt keeps a placeholder page so
  numbering holds; max 300 → 422; storage off → 503). Both use the new `ExpensesService.filterWhere` (the list's
  scoped WHERE, now shared by list + validation summary), exclude personal items, write an `expense_exports`
  row and audit (the receipts file as a download). Manager Notes come from the latest non-empty review note in
  `audit_log` (notes were never stored on the item).
- Meals gained a required `meal_type` select (Lunch / Dinner / Lunch and dinner / Other), appended to
  existing databases by the bootstrap merge on `prisma:seed`. Older and combined meals go to "Meals (other) $".
- FE: two items in the Expenses Export menu (`ExportMenu.extraItems`), gated on `expenses:export`; a meal with
  no description reads "Meals (Lunch)".
**Not in the app, so not in the file:** the sheet's "On hold" / "Held - next week" statuses. No migration.

## Weekly expense sheet, one file with receipt links (2026-12-27)

**Request:** the team sent "Mileage ERP sample sheet (Last).xlsx" and asked for ONE organised file: all
expenses (mileage, meals, hotel, gas) with each receipt reachable from its row, and 0 instead of blank.
**Built (no migration, no new endpoint):**
- The workbook now has the sample's three sheets: **Trips** (one row per km claim: from/to, trip type, claim
  km, mileage, status, manager notes, receipt), **Expenses** (one row per other item: category, Lunch / Dinner
  for meals, description [blank → the category], amount, receipt, Receipt Status Attached / Missing / Not
  required from the category's `requires_receipt`, status, notes) and **Week Summary** (per week + client + agent:
  Claim KM, Mileage, Meals, Hotel, Gas, Other, Total, every empty column 0.00, a TOTAL row). Trips and
  Expenses end in a TOTAL row written as a SUM formula with the server's own total cached, so an edit in Excel
  re-totals. Header fill, frozen header, filters, and Status / Receipt Status dropdowns from a hidden
  "Dropdown options" sheet (the team's manual "On hold", "Held - next week" and "Doesn't match" are offered
  there; the app never sets them). An unconverted foreign amount reads 0.00 with the reason in the notes.
- **Receipt links:** "View receipt (R3)" links to `/expenses/:id?receipt=1` (`appLink` + `APP_BASE_URL`); the
  detail page opens the in-app receipt viewer on that flag and drops it from the address. Chosen over a signed
  storage URL (expires in a minute, or would expose a private file to anyone holding the sheet) and over
  pictures embedded in the xlsx (no PDF receipts, heavy file). Login keeps the query, so the link survives a
  sign-in. The R-numbers still match the Receipts PDF, which stays in the menu for printing.
- Menu entry renamed "Weekly expense sheet (Excel)".

## The expense sheet becomes the expense export: CSV / Excel / PDF (2026-12-27)

**Request:** "Weekly expense sheet (Excel)" should not be a separate option, and files need a proper name:
the chosen dates, else a generic "expense sheet".
**Built (migration `20261227000000_export_format_csv`, additive: `ExportFormat` += `csv`):**
- `POST /v1/expense-exports/workbook` takes `format` (`xlsx` default · `csv` · `pdf`, `ExpenseSheetExportDto`).
  CSV = ONE table (`buildSheetCsv`: a row per trip or expense in the shared order, a trip's Amount is its
  mileage, an expense's Claim KM is 0.00, a TOTAL row, BOM for Excel; the Receipt cell is the in-app link).
  PDF = `expense-sheet.pdf.ts` (pdf-lib, landscape tables for Trips / Expenses / Week Summary, header repeated
  per page, TOTAL rows, page numbers, each receipt a URI link annotation into the app).
- FE: with no grouping and `expenses:export`, the Export split button's Excel (default) / CSV / PDF call the
  server; Receipts (PDF) and Print follow. Grouped modes keep the browser-built buckets (+ Receipts PDF). A
  caller without `expenses:export` keeps the old browser-built item list (the server would 403).
- Names: `redwave-expense-sheet-<from>_<to>-<generated>`, or `redwave-expense-sheet-<generated>` with no dates
  (server `sheetFilename` mirrors `exportFilename`); receipts `redwave-expense-receipts-...`.
**Behaviour change:** the ungrouped export no longer lists personal items or the Tags column (the sheet is the
reimbursement view, EXP-012).

## The expense sheet on ONE sheet (2026-12-27)

**Request:** no tabs. Everything (mileage, meals, hotel, gas, totals) on one organised sheet.
**Built (no migration, no endpoint change):** `buildLedger` (pure) replaces the three-tab builders: week →
person → one line per expense, sorted week, person, date, category (the receipts PDF shares the order, so R-numbers
still match). Each line's amount sits in its own column (KM, Mileage, Lunch, Dinner, Meals, Hotel, Gas, Other,
Total), the rest 0.00. Excel: navy week band, light person band, lines, a person subtotal, a week total, a grand
total; totals are `SUBTOTAL(9, …)` (nested subtotals are skipped, so the week and grand totals never double count)
carrying the server's Decimal totals as cached values; outline levels (band + lines 2, person subtotal 1, week rows
0) make Excel's 1 2 3 buttons collapse to the totals, which replaces the Week Summary tab; zeros print grey
(`[Color16]`); dropdowns are inline lists, so there is no hidden lists sheet; landscape, fit to one page wide,
header repeated. PDF mirrors it (the date column drops the year, the week band carries it; Details = the route
for a trip, else the description, plus any manager note). CSV = the same lines flat with a TOTAL row.
**Bug fixed:** an unapproved CAD item exported 0.00 with "not converted to CAD yet", because `amount_cad` is
frozen only at approval. A CAD amount needs no conversion, so the item's own amount is used; a foreign one still
reads 0.00 and now says "converted to CAD when approved".

## Export layouts actually work (2026-12-27)

**Report:** on Administration → Export layouts the edit option did nothing, and a saved arrangement seemed lost.
**Causes:** (1) the Saved layouts table had no row actions, so a layout could never be opened again; (2) the
editor always started from the built-in default, so after saving it looked as if the order had not been kept;
(3) there was no way to put a layout in use or take it out of use, and several could be "Active" at once;
(4) statement exports never read a layout at all (`resolveFrozen` was unused); (5) Sales and Expenses were
offered but no export applies a layout for them, so saving one changed nothing. The move up / down code was fine.
**Fix:** backend `revise` (PUT, a new version, the old row untouched), `activate`, one-in-use per scope inside a
tx on save / revise / activate, `created_at` on the response, `applied` on the registry, and the statement export
now passes its frozen layout to the renderer. Frontend: the editor opens on the layout in use (else the default)
once per report choice, never on a refetch; it says what it holds; the table shows the report name, the saved
date, In use / Not in use, and Edit · Use this layout · Stop using; when editing, Save changes or Save as a new
layout. Only applied reports are listed. No migration. Tests: export-layout service spec (save switches the
scope off, revise creates a new version and is refused when invalid, activate, 404s, applied flags).

## Saved import mappings can be renamed, updated and deleted (2026-12-27)

**Found by** an app-wide sweep for half-built controls after the Export layouts fix. A mapping could only be
created: "Save mapping" always added a new record, so the picker on New import only grew, duplicates included,
and nothing listed mappings. `PATCH`/`DELETE /v1/import-mappings/:id` existed but no screen called them, and
DELETE would have been a masked 500 for any mapping a batch had used (the `import_batches.field_mapping_id` FK).
A mapping saved for one migration type (Reps) was also offered for every other one (Clients...), because
mappings are stored per source and every master-data migration shares `master_migration`.
**Fix (no migration):** names unique per source + client (409 + `existing_id`); update audits before/after;
delete unlinks batches then deletes in one tx; the list carries `batch_count`. Frontend: a Saved mappings card
on the import home (Used for, Client, Columns, Imports, Rename / Delete), "Replace it?" on a name clash, "Update
<name>" on a batch staged with a mapping, the query key now includes the source, and `mappings.logic` offers a
mapping only for import types whose template has all its fields (a mapping that fits none is offered for all
types of its source, never hidden). Tests: `import-mappings.spec.ts` (9), `mappings.logic.test.ts` (3).

## The sales export follows its layout (2026-12-27)

**Report (team):** in Export layouts the Sales export had no address column to move to the front, and moving
columns changed nothing in the file. **Cause:** the sales export is built in the browser from a hard-coded column
list and never read a layout; the Sales registry also listed only 19 of the file's 29 columns (no address, phone,
MPU ID, pay period...), and a `channel` field the file no longer has. **Fix (no migration):** the registry lists
every column of the file under a stable key (`street`, `city`, `province`, `postal_code`, `customer_phone`...);
`sales` is now an applied report; `POST /v1/sales/exports` returns `columns` (the layout in use, else the default)
with the rows; each page column carries its key and `applySaleExportLayout` picks, orders and renames them
(unknown fields skipped, never an empty file). `ExportMenu.getRows` may now return `{ rows, columns }`. A stored
Sales layout naming the old `channel` field no longer validates, so the export falls back to the default until it
is re-saved. Tests: registry (address offered, sales applied), `saleExportLayout.test.ts`.

## Rep assets, required rep contact, GPS on sales (2026-12-27)

**Team requests (Shadman):** assets (iPad IMEI, ID card, car magnet) in profile management; rep phone and email
mandatory; GPS optional on sales. ("PC ID for sales, mandatory" is on hold until the team says what a PC ID is.)
**Assets (no migration):** the rep Equipment tab is renamed Assets and offers iPad, ID card and Car magnet first;
the identifier is labelled per type (IMEI for an iPad / phone, card number, magnet number) and the deposit is
optional (blank is sent as 0.00, the column stays NOT NULL). A rep sees their own on My Account.
**Contact:** `RepsService.requireContact` refuses a new rep without phone + email (422 in words) and refuses
clearing either on edit; older reps without them stay editable for other fields. `AccountService` refuses a
rep's change request that clears them. The rep form marks both required. Spec fixtures gained phone/email.
**GPS (migration `20261227100000_sale_gps`):** first built as device capture ("Use my location", lat/lng
decimals), then changed the same day at the team's request to ONE optional free-text column `sales.gps_location`
(max 200), because many sales are made over the phone and the rep is not at the customer's address. It is typed
on entry and editable like the customer phone (`sale-edit.logic`, the approver diff labels it "GPS location"); the
sale page links it to Google Maps only when it reads as a "lat, lng" pair (`saleLocation#gpsMapsHref`); the sales
export and its layout registry carry it as `gps`. The Permissions-Policy stays `geolocation=()`. The live-sales
import does not read a GPS column yet. Operator: `prisma:deploy`.

## A rep's phone and email: the rep and HR admins only (2026-12-27)

**Rule (Redwave):** a rep's phone number and email are visible only to admins and the rep. **Audit:** rep
responses already redact them without `hrm:edit` (`toRepView`); the users list is Admin-only and the audit log
SA-only. The leak was the profile-change review queue: a rep's FIELD MANAGER reviews that rep's requests and was
sent the rep's current phone, login email and contact email, plus any new ones requested, and was notified of
them. **Fix (no migration):** `seesRepContact` (= SA or `hrm:edit`); for anyone else the queue drops requests
that change the phone or email and nulls those fields on the rest; approve / reject of a contact change is a 403
(audited); `ScopeService.reviewerUserIds(subject, { contactChange })` leaves the field manager out.
`ReviewSubjectResponse.email` is now nullable; the review card hides it when null. Tests: account spec (4),
`scope.reviewers.spec.ts` (2).

## PC ID / order number, and the customer phone for admins only (2026-12-27)

**Team requests (Shadman):** "PC ID or order number" on sales, mandatory; "customer phone number and email needs
to be admin access only (not for manager or assistant manager)". Decisions (owner): PC ID is a typed field on a
sale entered by hand (imports do not carry it); the customer phone is visible to admins only, even to the rep who
typed it; sales keep NO customer email field (the rep-profile phone/email requirement stays as built).
**PC ID:** `sales.pc_id` TEXT (same uncommitted migration as GPS, renamed `20261227100000_sale_gps_pc_id`).
`SalesService.create` refuses a manual sale without it (422 in words); `createWithinTx` (imports) never asks.
Editable through the edit window / edit requests, never cleared by a blank (`sale-edit.logic` text group).
Searchable from the Sales list, shown on the sale page, and a `pc_id` column in the sales export + its layout.
**Customer phone:** `common/privacy/private-contact.ts` holds the one gate for private contact details
(`seesPrivateContact` = SA or `hrm:edit`; the rep-contact rule now reuses it) and a pure, non-mutating
`redactCustomerPhone` that walks a response (sales, pages, edit-request `changes` and `diff`). A
`CustomerContactInterceptor` on both sales controllers applies it for non-admins, chosen over per-method redaction
because many methods return the raw sale and a new one could forget. Other modules read only selected sale
columns (search, dashboards, chatbot) or are admin-only (pay runs, imports, hidden clawbacks). The form shows a
locked "Hidden" phone field to non-admins and never sends it; the sale page reads "Hidden (admins only)".
Tests: `private-contact.spec.ts`, the PC ID create rule, `sale-edit.logic` PC ID diff.

## Rep assets: attached file, edit, Recently deleted (2026-12-27)

**Team request:** "need view and option like documents" on the rep Assets tab, and the same information on the
rep's own profile. Decisions (owner): each asset may carry an optional photo or PDF that opens in the same preview
window as documents and can be replaced; delete works like documents (Recently deleted for 30 days, restorable by
Admin / Super Admin, then removed for good). **Migration `20261227200000_rep_equipment_file_bin`:**
`rep_equipment.file_path`, `deleted_at`, `deleted_by` (FK users) + index `(rep_id, deleted_at)`. **Backend:** a
new upload purpose `asset` (JPG/PNG/PDF) on `POST /v1/files`; `RepEquipmentService` claims the path on assign /
edit, frees the replaced object after the save, never returns the path (`toEquipmentView` → `has_file`), filters
`deleted_at: null` on every live read, and gains `fileUrl` (signed URL; the rep's own route restricts to their
rep), `remove`, `listDeleted`, `restore` (409 after 30 days, reusing `rep-documents.logic`). `PATCH
/v1/equipment/:id` now also edits the details and the file. `RepDocumentPurgeService.purgeExpiredEquipment` runs
in the same nightly job and the `documents:purge` script (object first, then the row). **Frontend:**
`RepEquipmentPanel` has icon actions (View, Edit, Attach / Replace file, Mark returned, Withhold deposit, Delete;
the kebab takes over past four), a File column, an Assign / Edit modal with an optional file, and a Recently
deleted section; the rep's My Account Assets card shows View for their own assets. Tests: 7 new in
`rep-equipment.service.spec.ts`. Gate: backend 1520 tests, typecheck, lint, build; contract export + gen:api;
frontend build, lint, stylelint, 238 tests.

## Customer phone required + customer email, admins only (2026-12-28)

**Why:** the team asked (Shadman) for the customer phone to be mandatory and a customer email added, both
visible to admins only (not managers or assistant managers). Both are required on a sale entered by hand;
imports stay lenient (§14 #9: an import never fails), the same as PC ID.

**Migration `20261228000000_sale_customer_email`:** `sales.customer_email TEXT` (nullable: older and imported
sales have none). **Backend:** `SalesService.create` returns 422 without a phone or an email; `createWithinTx`
(import) never asks. The email is stored trimmed and lower-cased. `sale-edit.logic#diffSaleChanges` now treats
the phone like `pc_id` (a blank never clears it) and adds the email the same way. `private-contact#redactCustomerPhone`
became `redactCustomerContact`, hiding both fields with their own `*_hidden` flag and masking both in edit-request
diffs. The live-sales import gains an optional Email column (new cleaning type `email`: shape check, lower-cased;
an unreadable value is left empty with a warning through the salvage list). The export-fields registry and the
sales export carry an Email column. Phone and email are deliberately NOT searchable: a non-admin finding a sale by
a value they cannot see would reveal it. **Frontend:** `SaleForm` requires both on a new sale (and on an edit
only when the sale already has one), with an email shape check; a hidden value shows as a disabled "Hidden"
field and is never sent. `SaleDetailView` gains an Email row; the live-sales template gains an Email column.
Gate: backend 1523 tests, typecheck, lint, build; contract export + gen:api; frontend build, lint, stylelint,
238 tests. Not checked in a browser. Operator: `prisma:deploy`.

## Expense sheet .xlsx opened with a "found a problem" repair prompt (2026-12-28)

**Cause:** the Receipt Status / Status dropdowns were set per cell, and exceljs 4.4's validation optimiser sorts
addresses as TEXT ("R10" before "R7"), so once lines reached row 10 it wrote the same cell into two ranges
(`R10` and `R7:R10`). Excel rejects overlapping validations and offers to repair. The PDF never had dropdowns.
**Fix:** `writeLedgerXlsx` adds ONE validation per column per person block (`addRangeValidation`, a range key the
optimiser writes as given), and the sheet declares `outlineLevelRow: 2`. Regression test reads the raw sheet XML
and asserts no cell sits in two validations. **Rule:** never set `cell.dataValidation` cell by cell in exceljs;
add a range. Gate: backend 1524 tests, typecheck, lint, build.

## Export layouts: delete, one row per layout, grouped fields, one-cell Address (2026-12-28)

**Why:** Naimur's team must set the export columns themselves (address first some days, rep or client name
mandatory on others) and the screen got in the way: moving "the address" on the sales export meant moving four
separate rows that also never printed on the PDF; each edit added a duplicate row to Saved layouts (old versions
are kept for issued statements), so the copy in use was easy to lose; and there was no delete.
**Migration `20261228100000_export_layout_delete`:** `export_layouts.deleted_at` + `replaced_by_id`, with a
backfill from the audit log (`before_json.replaces`) so versions replaced before today leave the list too.
**Backend:** `ExportLayoutService.remove` (`DELETE /v1/export-layouts/:id`) hides for good and returns
`was_in_use`; "stop using" moved to `POST /:id/deactivate`. `revise` marks the old row `replaced_by_id`.
`list`/`resolve` skip deleted and replaced rows; `activate`/`revise`/`deactivate`/`remove` answer 404 for a
deleted one and 409 ("edited since, reload") for a replaced one; `resolveFrozen` still reads both (#2). The
registry gives every field a `group` and lets a field sit out of the default (`notInDefault`): the sales export
now defaults to one `address` cell, with Street / City / Province / Postal code offered right under it. The sales
export response carries `layout_in_use`. **Frontend:** Available fields are grouped (Customer, Rep, Client, Sale,
Money) with Add all / Remove all per group; Saved layouts gets a confirmed Delete; `fullAddress` builds the
one-cell address (skips import '—' placeholders); a saved layout's columns all print on the PDF. Gate: backend
1529 tests, typecheck, lint, build; contract export + gen:api; frontend build, lint, stylelint, 241 tests. Not
checked in a browser. Operator: `prisma:deploy`.

## Customer phone + email: the sale's rep sees them, fixes go to the admins (2026-12-28)

**Why:** a rep may type a wrong number or email, so the selling rep must see them and be able to fix them; a
manager or assistant manager still must not see them, and the fix must reach the admins.
**Migration `20261228200000_sale_edit_request_contact`:** `sale_edit_requests.touches_contact` (backfilled from
`changes`). **Backend:** `redactCustomerContact(body, ownRepId)` leaves a sale or edit request whose `rep_id` is
the caller's rep untouched (edit requests now carry `rep_id`); everyone else but admins still sees them hidden.
`requestEdit` flags a request touching the phone or email and notifies only Admin + Super Admin (not the field
manager); `listEditRequests` filters such requests out in the query for a non-admin; approve / reject of one and a
direct `edit` of the phone or email are 403 for a non-admin. Same 5-day window as every field (user decision).
**Frontend:** wording only ("Only admins and the sale's rep can see it"; "A change goes to an admin for approval"
on a rep's edit; "Hidden" for everyone else). Gate: backend 1535 tests, typecheck, lint, build; contract export +
gen:api; frontend build, lint, stylelint, 241 tests. Not checked in a browser. Operator: `prisma:deploy`.
