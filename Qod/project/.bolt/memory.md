# Project memory

## Product intent & audience

- "SEASON CAKE" bakery platform: public storefront (product catalog) + business portal under `/admin/*` serving a two-location bakery (Home Bakery + Café).
- Three staff roles: `owner` (full access incl. finance, reports, employees, website/settings), `kitchen` (production queue, material requests), `cafe` (POS, dispatch receipt/confirmations). Role-scoped menus, notifications, and pop-up alerts.

## Brand personality & voice

- Warm, artisanal bakery feel; polished production quality, not generic. User-supplied "SEASON CAKE" logo across public site and admin.

## Visual design & UX direction

- Hero uses rich, appetizing bakery-scene photography (a prior background was rejected); all products must use real photos.
- Currency: Ethiopian Birr formatted as `ETB` (Amharic mode: `ብር`) everywhere — site, dashboard, POS, charts.
- Bilingual `EN | አማርኛ` header toggle translating products, statuses, role names, and money formatting; per-staff language preference remembered.
- Restrained motion in operational screens (dashboard entrance, POS tile hover lift); always respect `prefers-reduced-motion`.

## Decisions, constraints & rationale

- Framework: Vite + React, JSX, Tailwind, lucide-react only; `@/` path alias (per `.bolt/prompt`).
- Admin modules implemented: dashboard (urgent SLA banner, 6 KPI cards, financial snapshot with 30-day income/expense/POS profit + trend/top-product charts, live kitchen queue, refill confirmations, low stock, activity log); POS (2 tabs: multi-item cart with 5 payment methods, cash tendered/change-due, printable receipt, Shelf Sale vs Send-to-Kitchen with smart split logic, schedule-for-later, paid-on-order toggle; 3-step dispatches/delivery with paginated history); Kitchen queue (5 stat tiles, 1s SLA countdown that starts only on "Start Preparing", urgency tiers `urgent`/`due_soon`/`on_time`, stage progression, mass material requests `REQ-...`); Orders (full lifecycle `inquiry`→`fulfilled`, quotations, deposits/partial/final/refunds, custom-orders desk); Inventory (FIFO batch engine `BAT-...` with weighted avg cost, approve-and-issue draining oldest lots, movement ledger) + Purchasing (suppliers, POs — stock increases only on receipt); Production (`SH-...` handovers with strict Café variance control: stock += confirmedQty, variance logged), Recipes (BOM, unit COGS, margin); Transfers, Customers, Payments, Expenses, Reports (CSV/print), Employees CRUD (safeguards: can't delete self or last owner; per-user permission overrides), Website & Settings/CMS/Enquiries managed without touching public layout.
- Notification system: department bell with unread counter, sender tag, click-to-read + navigate to `targetRoute`, "Mark all read"; 15s polling + sound chimes and role-scoped pop-up alerts (kitchen: new tickets/urgent SLA; cafe: dispatches/batches awaiting receipt; inventory: pending requests/low stock).
- Verification gate: type check + production build must pass before a change counts as done (fixed duplicate reports import and malformed inventory button tag this way).
- Data layer: browser storage only (per original spec, prepared for a future Django API); resetting browser storage restores demo data.
- Demo accounts at `/admin/login`: `owner@seasoncake.example/owner123`, `kitchen@seasoncake.example/kitchen123`, `cafe@seasoncake.example/cafe123` (landing pages: Dashboard, Kitchen, POS).

## Open questions & assumptions

- Assumption: product data loads asynchronously; all states must be `null`/`undefined`-safe.
- Open: migration path to a real backend/hosted database (next candidate step); whether ETB amounts need further localization (thousands separators, "Birr" spelling).