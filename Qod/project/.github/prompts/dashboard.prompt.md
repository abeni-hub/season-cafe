---
mode: agent
description: Upgrade Executive Overview dashboard in phases
---
Upgrade the Executive Overview dashboard (/bms).

PROCESS (strict, to save quota)
1. Use #codebase to find the dashboard page, KPI/stat components, alert/notification code, the store selectors, and i18n files. Write a checklist plan to docs/dashboard-plan.md. No code yet.
2. ONE phase at a time. After each: `npm run build`, fix errors, use Playwright to screenshot /bms at 1920px and 768px as Owner and as Kitchen, check console errors, tick the checklist, STOP and wait for "next".

PHASE 1: Layout and metrics
- Hero row of 3 large cards: Today's Earnings (ETB, vs-yesterday % with up/down arrow, small sparkline), Orders (count plus unpaid balance in ETB), Low Stock (count plus "View items" link).
- Quick Actions row directly under the hero row; "New Order" is the primary button.
- Secondary smaller KPI row: Total Shop Stock (with unit, "419 items"), Orders in Kitchen, Stock Availability.
- Tooltip separating Stock Availability (products in stock at the Café) from Low Stock (ingredients below reorder level).
- Remove the duplicate Low Stock display.
- Rename "Resting Today: Dawit" to "Day off today: Dawit".
- Kitchen role must not see any money figures (earnings, balances). Enforce through the selectors.

PHASE 2: Charts and insights
- Sales trend chart (today by hour, toggle 7 days / 30 days) using Recharts. Hide from roles without finance permission.
- Top 5 selling products today (name, qty, ETB).
- Loading skeletons and empty states (e.g. "No sales yet today").

PHASE 3: Needs Attention and alerts
- One "Needs Attention" panel merging overdue reports/tax, low stock, shop stock to confirm. Sorted Critical (red), Warning (amber), Info (blue), each with one action button.
- The 30-day-overdue Ministry Tax Report is CRITICAL: red styling, days overdue, "File now" button.
- Fix the header count so "Report Deadlines Requiring Action (2)" lists both items.
- Notification bell: unread-only count, grouped by severity, "Mark all as read", auto-resolve when the cause is fixed.
- Remove the "Persistent local ledger active" banner from this page.

PHASE 4: Polish
- "Workspace View" renamed "Preview as", visible only to Owner/Superadmin. It must be a preview only; real access comes from role permissions.
- Raise contrast of small grey text to WCAG AA.
- Responsive at 390px (cards stack). Hover states, focus outlines, aria-labels.

FINISH: summary of changed files and assumptions (max 15 lines).