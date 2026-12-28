# TilePort · ZP B2B

[简体中文](README.md) | **English**

TilePort is a wholesale ceramic tile ordering platform for the ZP factory in Uzbekistan. Customers browse tiles and order by the box. Staff record orders in the accounts and ship them from the warehouse. The factory’s Ledger system supplies customer records, inventory and account prices.

## Features

- **Catalog and stock** — Browse by category, model, grade and shade. See the area covered by whole boxes, view original images and import galleries in bulk.
- **Tile previews** — Extract individual tile faces from product images and compare layouts in a paving preview or a Three.js showroom.
- **Daily receipts and balances** — View incoming stock, balances in the original currencies and credit by category within the signed-in customer’s permissions.
- **Accounts** — Sync customer identities, manage invitations and login details, and control stock visibility.
- **Pricing and orders** — Request account quotes, place orders directly or on behalf of a customer, attach files, fill in missing prices and track status changes through shipment.
- **Support** — Exchange messages and order cards, track unread messages and manage conversations from the staff workspace.
- **Test accounts** — Super admins can create staff and test users. Test customers use simulated products and checkout without creating live orders.
- **Interface** — Russian, Uzbek, Chinese and English, theme switching, mobile layouts, a PWA service worker and optional Sentry monitoring.
- **Workspace** — Find models with an optional photo filter, start a purchase draft from an existing platform order and share offers or showroom views.
- **Notifications** — Subscribe to Web Push on supported devices and send a test notification.

Ledger delivery is configurable. A delivery receipt confirms that Ledger received the order. Staff still need to check prices and warehouse allocations before conversion.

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

| User | Main routes |
| --- | --- |
| Customers (`customer`, `fin_customer`) | Workspace `/workspace`, purchasing `/purchase`, sales `/sales`, catalog `/catalog`, prices `/prices`, orders `/orders` and balances `/finance/balances` |
| Staff (`admin`) | Products `/admin/products`, assignments `/admin/assign`, accounts `/admin/accounts`, ordering on behalf of customers, orders, finance `/finance` and chat `/chat`, subject to grants |
| Super admins | Additional access to `/settings/permissions`, `/settings/staff` and `/settings/test-customers` |
| Guests (`guest`) | Product and inventory browsing within granted permissions |
| Test customers (`test_customer`) | Catalog and simulated checkout only |

Staff and customers can choose an accessible workspace or catalog as their login page on this device. Shared offers and showroom views open at `/offer` and `/showroom/view`. Both `/audit` and `/warehouse` redirect to `/orders`. See [routes](src/router/index.ts) and [staff permissions](src/lib/staffPermissions.ts).

## Finding a feature

Open the pinned AI assistant in the chat widget or workspace and choose All features. The global search also opens the guide. Ask “How do I place an order?” or “Where can I track my order?” The widget also understands “What can I do on this page?” Instructions and links reflect the current user's access. Customers still review and submit their own orders.

Recognized guidance requests run in the browser without a model call or access to financial data. By default, subaccounts see regular stock within their authorized scope. Reserved stock needs a separate grant. Each shortcut checks its own permission.

## Business rules

1. **Identity and inventory.** Ledger supplies customer records. Directory refresh preserves login bindings. Inventory sync reads `b2b_stock_snapshot` and applies StockShare rules and reservations. Check the customer's model and grade permissions when investigating missing stock.
2. **Pricing.** Select a specific account. The server rechecks the quote and stores a snapshot. For USD per square meter, multiply boxes by area per box for that grade and by unit price. Round each line to two decimals before summing. Missing prices require follow-up. A failed source request blocks submission.
3. **Approval and delivery.** Child orders requiring approval wait for the parent. Super admins can disable delivery, select parent accounts or include all regular customers. Exclusions take precedence. Enabling delivery does not backfill orders placed while disabled.
4. **Tracking.** The list shows platform status. Open `/orders/:id` for sales documents and Didox details. A signature alone does not establish payment. For delivery failures check `order_sync_outbox` and the [recovery guide](docs/order-bridge.md) before retrying.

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
| `sync-ledger-inventory` | Inventory, reservations and StockShare sync | `true` |
| `dispatch-ledger-orders` | Deliver queued orders to Ledger | `false` |
| `tileport-ai-chat` | The assistant is pinned first in the default desk and widget inbox. Customers see authorized stock. Allowlisted test accounts retain their separate entry. Non-clerk administrators with chat and catalog or inventory access can query stock read-only. Other staff with chat access can ask for general tile advice only. Each user gets 12 requests per minute and 150 per rolling 24 hours. | `true` |
| `web-push` | Device notifications | `false` |

```sh
supabase functions deploy
```

Use [the project configuration](supabase/config.toml) for gateway JWT settings. Inventory sync requires both a gateway JWT and `x-ledger-inventory-token` matching `LEDGER_INVENTORY_CRON_TOKEN`. Order delivery checks `x-order-token` against `LEDGER_ORDER_TOKEN`. Configure a separate Ledger sender, Vault and Cron following the [order bridge guide](docs/order-bridge.md).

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
