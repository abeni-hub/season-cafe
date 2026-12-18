import type { AdminOrder, AdminRole } from '@/types';

export function selectBranchOrders(
  orders: AdminOrder[],
  activeBranchId: string,
  assignedBranchId?: string,
  authorizedBranchIds?: string[]
): AdminOrder[] {
  if (activeBranchId && activeBranchId !== 'all') {
    return orders.filter(
      (order) =>
        !order.branchId ||
        order.branchId === activeBranchId ||
        order.productionBranchId === activeBranchId
    );
  }
  if (authorizedBranchIds && authorizedBranchIds.length > 0) {
    const allowed = new Set(authorizedBranchIds);
    return orders.filter(
      (order) =>
        !order.branchId ||
        allowed.has(order.branchId) ||
        (order.productionBranchId ? allowed.has(order.productionBranchId) : false)
    );
  }
  if (assignedBranchId) {
    return orders.filter(
      (order) =>
        !order.branchId ||
        order.branchId === assignedBranchId ||
        order.productionBranchId === assignedBranchId
    );
  }
  return orders;
}

export function selectRoleSafeOrders(
  orders: AdminOrder[],
  role: AdminRole,
  assignedBranchId?: string,
  activeBranchId = 'all',
  authorizedBranchIds?: string[]
): AdminOrder[] {
  const branchOrders = selectBranchOrders(
    orders,
    activeBranchId,
    role === 'owner' ? undefined : assignedBranchId,
    authorizedBranchIds
  );
  if (role !== 'kitchen') return branchOrders;

  return branchOrders
    .filter((order) => !order.reference.startsWith('POS-'))
    .map((order) => ({
      ...order,
      lines: order.lines.map((line) => ({
        ...line,
        unitPriceCents: 0,
      })),
      subtotalCents: 0,
      discountPercent: 0,
      discountCents: 0,
      totalCents: 0,
      paidCents: 0,
      paymentMethod: undefined,
      bankName: undefined,
      paidOnOrder: undefined,
      soldBy: undefined,
      soldByRole: undefined,
      deliveryAddress: undefined,
    }));
}
