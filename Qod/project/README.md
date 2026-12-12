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

## Data Source

Django REST APIs are the source of truth for operational ERP data. Browser storage is limited to authentication tokens and legitimate UI preferences, with no demo-data fallback for failed API requests.
