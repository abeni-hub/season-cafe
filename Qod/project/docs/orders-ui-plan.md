# Orders UI plan

## Files to touch

- `src/pages/bms/OrdersPage.tsx` — polish both tabs, filters, row details, and actions without changing workflows or permissions.
- `src/components/ui/DataTable.tsx` — add a reusable fixed-layout, horizontally scrollable table shell for both Orders tables.
- `src/components/ui/index.ts` — export the shared table.
- `src/components/ui/Badge.tsx` — allow compact, truncating badges within the fixed status column.
- `src/components/bms/shared.tsx` — keep the local-ledger banner exclusive to Settings & Backup.
- `src/admin/i18n.tsx` — add labels and action copy in English and Amharic.

## Design

- Palette: bakery cream `#FBF8F1`, deep leaf `#1F5A3D`, cocoa `#5D4635`, warm paper `#FFFFFF`, muted sage `#E9F0E8`.
- Type: existing display serif for page heading and summary figures; existing sans-serif for filters, table data, and actions.
- Layout: left-aligned page heading, one quiet summary strip, then a two-row filter grid and a fixed-column table. Keep the table as a wide ledger on desktop; contain horizontal scrolling within the table on narrow screens.

```text
Orders
[summary figures -----------------------------------------------]
[search.......................................] [Export]
[Type] [Status] [Payment] [Date range-------------------------]
[Order #][Customer / Items........][Type][Delivery][Payment][Status][Actions]
```

```text
Daily Sales
[search.......................................] [Export]
[Method] [Period] [Payment] [Date range------------------------]
[Receipt #][Customer][Items........][Cashier][Method][Payment][Date][Amount][...]
```

The brand palette and serif are required by the existing UI; the distinctive element is the restrained bakery-ledger table, not added cards, gradients, or decorative labels. Narrow screens retain the same data hierarchy and scroll only inside the table.

## Scope checks

- Reuse existing role-safe selectors and action handlers; do not broaden access or alter transitions.
- Keep all financial figures out of Kitchen views.
- Seed-data scan found no fulfilled orders with a future delivery date and no matching misspellings or 1,000-item seed quantities to correct.
- Settings & Backup already retains the local-ledger notice in its data-storage card.
