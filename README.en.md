# ZP · B2B

[简体中文](README.md) | **English**

ZP · B2B is a wholesale ceramic tile ordering platform for the ZP factory in Uzbekistan. Customers browse tiles and order by the box. Staff record orders in the accounts and ship them from the warehouse. The factory’s Ledger system supplies customer records, inventory and account prices.

## Features

- **Catalog and stock** — Browse by category, model, grade and shade. See the area covered by whole boxes, view original images and import galleries in bulk.
- **Tile previews** — Extract individual tile faces from product images and compare layouts in a paving preview or a Three.js showroom.
- **Daily receipts and balances** — View incoming stock, balances in the original currencies and credit by category within the signed-in customer’s permissions.
- **Accounts** — Sync customer identities, manage invitations and login details, and control stock visibility.
- **Pricing and orders** — Request account quotes, place orders directly or on behalf of a customer, attach files, fill in missing prices and track status changes through shipment.
- **Support** — Exchange messages and order cards, track unread messages and manage conversations from the staff workspace.
- **Test accounts** — Super admins can create staff and test users. Test customers use simulated products and checkout without creating live orders.
- **Interface** — Russian, Uzbek, Chinese and English, theme switching, mobile layouts, a PWA service worker and optional Sentry monitoring.

Shipping in B2B and recording stock movements in Ledger are separate operations. B2B does not push orders to ERP, create Ledger sales documents or lock stock across systems.

## Technology

| Layer | Tools |
| --- | --- |
| Frontend | Vue 3, TypeScript, Vite 5, Vue Router 4 and Vue composables |
| UI | Tailwind CSS, Radix Vue, custom components, Lucide and Three.js |
| Localization | Dictionary lookup in `src/lib/i18n.ts` for `ru`, `uz`, `zh` and `en` |
| Backend | Supabase PostgreSQL, Auth, row-level security, Storage, Realtime and Edge Functions |
| Data sources | Ledger and exchange rates from the Central Bank of Uzbekistan |
| Testing | Vitest, Vue Test Utils, PGlite, Playwright and Python |

## Local development

Use Node.js 24 to match CI and install dependencies with npm. Database and function deployments require the Supabase CLI. Local image processing requires Python 3 and Pillow.

```sh
npm ci
cp -n .env.example .env.local
```

Set the following values in `.env.local` for your development project.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Required B2B Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Required public anonymous key for that project |
| `VITE_SUPABASE_FUNCTIONS_URL` | `https://<project-ref>.supabase.co/functions/v1` for invitations, account management, directory access, quotes and live orders |
| `VITE_SENTRY_DSN` | Optional. Leave empty to disable monitoring. |
| `VITE_SENTRY_ENVIRONMENT` | Optional environment name |
| `VITE_SENTRY_RELEASE` | Optional release identifier |

Treat all `VITE_*` values as public. Keep service role keys, Ledger credentials and scheduled job tokens on the server or in Supabase Secrets.

```sh
npm run dev
```

Open `http://localhost:5173`. Vite starts the frontend only. Live workflows require a migrated B2B development database, deployed functions and configured data sources.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite |
| `npm run type-check` | Check Vue and TypeScript types |
| `npm test` | Run unit, component and database logic tests |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run build` | Check types and build into `dist/` |
| `npm run preview` | Serve the build locally |
| `npm run lint:check` | Run ESLint with the repository warning threshold |
| `npm run format:check:changed` | Check changed source files against `FORMAT_BASE_REF` or the script default |
| `npm run i18n:check` | Report missing translations |
| `npm run e2e` | Run all Playwright projects |
| `npm run e2e:ui` | Open the Playwright UI |
| `npm run test:images:local` | Run Python image workflow tests |

Install Chromium and WebKit before running the full browser suite.

```sh
npm run e2e:install
npx playwright install webkit
npm run e2e
```

The `mobile-safari` project uses WebKit. Run `npm run e2e:ci` for the Chromium subset used in CI. Playwright starts a dedicated server on port 4174 by default. Set `E2E_PORT` to change it or `E2E_BASE_URL` to use an existing server. See `playwright.config.ts`.

GitHub Actions also checks types, Vitest, lint, changed file formatting, image processing, the build and migration order, and reports translation coverage and dependency audit results.

## Roles and routes

| Role | Home and access |
| --- | --- |
| `admin` | `/admin/products` — products, allocations, accounts, assisted orders, finance, warehouse, support and notifications |
| Super admin | An `admin` with `is_super_admin=true` can also access `/settings/staff` and `/settings/test-customers`. |
| `customer` / `fin_customer` | `/catalog` — checkout, own orders, chat, notifications and settings |
| `guest` | `/guest/products` — limited catalog access |
| `test_customer` | `/catalog` — simulated products, pricing and checkout |

Admins and live customers can view daily stock receipts at `/receipts` and account funds at `/finance/balances`. The legacy roles `checker`, `finance` and `warehouse` have no dedicated home pages. Old bookmarks redirect from `/audit` to `/orders`, `/admin/staff` to `/settings/staff`, and both `/admin/prices` and `/admin/accounts/import` to `/admin/accounts`.

Public routes include `/login`, `/forgot-password`, `/reset-password` and `/customer-invite`. Sign-in preserves valid internal destinations.

## Business rules

### Customer identity

Ledger supplies customer names, tax IDs, categories, account types and status. B2B maps numeric Ledger IDs to stable UUIDs and stores login links, inventory permissions and order history. Admins explicitly sync identities. Refreshing the cached directory leaves login permissions unchanged. Regrouping accounts with existing logins requires additional validation.

Orders record the parent account and selected subaccount. Account types are `1_public`, `2_cash` and `3_export`. Source events and scheduled refreshes update the directory cache. Quotes and live orders validate source data again.

### Inventory and visibility

- `ledger.stock_summary()` supplies inventory by full model code. Sync preserves product IDs, images and existing customer groups.
- Grade 1 includes premium tiles. Grade 2 is counted separately. Available whole boxes exclude reservations and boxes awaiting loading.
- Ledger StockShare grants access by customer category, model and grade. Manual assignments can cover unmatched models while preserving grade restrictions. Daily receipts respect the same scope.
- The scheduled sync runs every five minutes. A failed sync preserves the last successful snapshot. If Ledger returns no sharing rules, inventory can refresh without updating grants.

### Pricing and orders

The catalog has no universal unit price. The selected account, product category, grade and region determine the quote. The server checks prices again at submission and stores the original customer and quote snapshots. Later edits leave those snapshots intact.

New orders use **USD per square meter**. Multiply whole boxes by the grade-specific area per box and the unit price. Round each line to two decimal places before summing. Historical UZS-per-box orders keep their original units.

Customers can submit items with missing prices. The total stays hidden until staff supply all prices before accounting. A source read failure blocks submission. Available category credit deducts outstanding unshipped orders. An unknown outstanding amount leaves remaining credit unknown. Exceeding the limit alone does not block submission.

```text
pending ──► accounted ──► shipped
   └──────► cancelled
```

New orders go directly to accounting. Both `pending` and historical `audited` orders can be recorded or cancelled. Once recorded, an order can only move to shipment. Shipping deducts allocated inventory. Status changes appear in `order_status_log`. See the [order status migration](supabase/migrations/20261211000000_remove_order_review.sql).

## Deployment

### Database and data sources

Review all pending migrations in `supabase/migrations/`, including both numbered and timestamped versions. The first two migrations alone are insufficient. Before initializing a new project, review historical demo data, staff migrations and the required super admin in `20261208000001_staff_access.sql`. Development resets are separate maintenance operations.

Check the target project because the repository includes an existing project ID. Set `B2B_PROJECT_REF` to the intended project reference and review the dry run before applying migrations.

```sh
supabase login
supabase link --project-ref "$B2B_PROJECT_REF"
supabase db push --dry-run
supabase db push
```

Inventory, directory and price lookups share four server-side settings — `B2B_LEDGER_SUPABASE_URL`, `B2B_LEDGER_SUPABASE_ANON_KEY`, `B2B_LEDGER_INVENTORY_EMAIL` and `B2B_LEDGER_INVENTORY_PASSWORD`.

### Edge Functions

| Function | Purpose | `verify_jwt` |
| --- | --- | --- |
| `complete-invite` | Redeem a customer invitation before login | `false` |
| `bind-customer-email` | Bind a customer email | `true` |
| `reset-customer-password` | Reset a customer password | `true` |
| `create-staff-user` | Create staff, guest or test accounts | `true` |
| `reset-staff-password` | Reset staff or test passwords | `true` |
| `change-own-password` | Change the current user's password | `true` |
| `uzi-erp-customers` | Directory, identity sync, cache refresh, funds, receipts, quotes and orders | `true` |
| `sync-ledger-inventory` | Scheduled inventory and StockShare sync | `false` |

```sh
supabase functions deploy
```

For individual deployments, the two functions with gateway JWT verification disabled use these commands.

```sh
supabase functions deploy complete-invite --no-verify-jwt
supabase functions deploy sync-ledger-inventory --no-verify-jwt
```

The invitation function validates the origin and a single-use invitation. Inventory sync checks `x-ledger-inventory-token`. Review `supabase/config.toml`, `supabase/functions/_shared/staff-origin.ts`, Secrets, Cron and Vault for the target environment.

### Frontend and authentication

Vercel runs `npm run build`, serves `dist/` and rewrites application routes to `index.html` through `vercel.json`. Set the public `VITE_*` values before deployment and rebuild after changing them. In Supabase Authentication, set Site URL to the frontend origin and allow the production and development `/reset-password` URLs.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/assets/` and `src/components/` | Styles, UI, product previews, showroom and chat |
| `src/composables/` | Authentication, catalog, cart, orders and real-time chat |
| `src/lib/` and `src/locales/` | Supabase, pricing, images, monitoring and translations |
| `src/router/`, `src/directives/` and `src/types/` | Routes, permission checks and types |
| `src/views/` | Customer, admin, authentication, finance, warehouse and settings pages |
| `supabase/migrations/` and `supabase/functions/` | SQL migrations, policies, triggers, RPCs and Edge Functions |
| `scripts/` | Image processing, inventory sync, pricing checks and maintenance |
| `tests/` and `tests-e2e/` | Vitest and Playwright suites |
| `docs/` | Guides and operational notes |

## Further reading

The following guides are in Chinese. For legacy roles and URLs, check the current router.

- [Ledger inventory sync](docs/LEDGER_INVENTORY_SYNC.md)
- [Account pricing and directory cache](supabase/LEDGER_ORDER_PRICING.md)
- [Product images and bulk imports](docs/PRODUCT_IMAGE_WORKFLOW.md)
- [Staff accounts and password recovery](docs/STAFF_ACCOUNTS_AND_PASSWORDS.md)
- [Routing and page caching](docs/ROUTING_AND_CACHE.md)
- [Linting](docs/LINTING.md)
- [Translation backlog](docs/I18N_TRANSLATION_BACKLOG.md)
