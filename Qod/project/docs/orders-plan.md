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

## Phase 2 - Status and Payment Logic
- [x] Replace Fulfilled-before-delivery transitions with Delivered status behavior.
- [x] Add unpaid override protection for Ready/Delivered transitions.
- [x] Add a configurable minimum-deposit threshold before In production.
- [x] Show due and overdue indicators from delivery dates.
- [x] Add a clickable Customer Orders summary bar for balances and due orders.

## Phase 3 - Orders Table UX
- [x] Add labeled order and sales filters, sortable columns, and pagination.
- [x] Add an order detail drawer with payment, status, delivery, and print actions.
- [x] Add quick payment capture with payment method and bank details.
- [x] Add customer and payment-status columns to POS sales, with Ethiopian and Gregorian dates.
- [x] Add filtered CSV/Excel exports for customer orders and POS sales.
- [x] Persist kitchen status override reasons and report failed dispatch/delivery actions.
