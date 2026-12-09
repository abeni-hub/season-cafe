# Orders Upgrade Plan

## Phase 1 - Permissions
- [x] Add branch assignments to users and lock branch selection for kitchen/café roles.
- [x] Add role-safe order selectors that remove totals, payments, bank names, and cashier names for kitchen users.
- [x] Hide the POS/Daily Sales tab and financial totals from kitchen users.
- [x] Remove kitchen-visible payment, bank, cashier, and total data from the Orders table.
- [x] Apply role-safe order/payment data to Dashboard and other kitchen-accessible views.

## Verification
- [x] Build succeeds.
- [x] Owner can use Orders and Daily Sales.
- [x] Kitchen cannot see Daily Sales or payment/cashier/financial fields.
- [x] Cashier remains branch-scoped and retains permitted POS/payment access.
- [x] No console errors on `/bms/orders`.
