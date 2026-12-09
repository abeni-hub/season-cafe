# Season Cake — Business Management System (BMS) & Storefront

Vite + React + TypeScript application for **Season Cake** (`Home Bakery`, `Café Counter`, `Kitchen Queue`, `Orders`, `FIFO Inventory`, `Production`, `Finance`, `Compliance Reports`, `Branches`, `Staff Attendance`, and public website CMS).

## Running Locally

```bash
npm install
npm run dev
```

Open:
- Public storefront: `http://localhost:5173/`
- Executive & Operations Portal: `http://localhost:5173/bms`

Checks:

```bash
npm run typecheck
npm run lint
npm run build
```

## Persistence & Multi-Device Production Migration

All BMS operational state (`BmsLedgerState` in `src/admin/ledger.ts`) currently persists automatically to browser `localStorage` on the local machine. Users can export **JSON snapshots**, export **CSV sales/orders**, and restore backups from **Settings & Backup** (`/bms/settings`).

> **Recommended Production Upgrade:** Before running live across separate Cashier tablets, Kitchen displays, and Branch phones simultaneously, migrate persistence in `src/admin/ledger.ts` and `src/admin/store.tsx` from `localStorage` to a real multi-device backend with server-verified authentication and role permissions—such as **Supabase** (PostgreSQL + Realtime + RLS), **Firebase** (Firestore + Auth), or a **PostgreSQL** API backend.
