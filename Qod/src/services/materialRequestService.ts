import type { LocationId, MaterialRequest } from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { AppError } from './errors';
import { requireAnyPermission } from './guard';
import { nextCode, requirePositive, roundQty } from './helpers';
import { consumeFifoDemoBatches, requireStock } from './inventoryLedger';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';

export function listMaterialRequests(): MaterialRequest[] {
  return [...(getDb().materialRequests ?? [])].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export interface MaterialRequestCreateInput {
  requestedByDept: 'kitchen' | 'shop';
  location?: LocationId;
  lines: Array<{ itemId: string; quantity: number; notes?: string }>;
  notes?: string;
}

export function createMaterialRequest(input: MaterialRequestCreateInput): MaterialRequest {
  const actor = requireAnyPermission(['material_requests.create', 'kitchen.manage', 'inventory.manage']);
  const location = input.location ?? 'home_bakery';
  const validLines = input.lines.filter((l) => l.itemId && l.quantity > 0);
  if (!validLines.length) {
    throw new AppError('Add at least one material line to request from Store.');
  }

  return mutateDb((draft) => {
    if (!draft.materialRequests) draft.materialRequests = [];
    if (!draft.notifications) draft.notifications = [];

    const seen = new Set<string>();
    const prepared = validLines.map((line) => {
      const qty = roundQty(line.quantity);
      requirePositive(qty, 'Quantity must be greater than zero.');
      if (seen.has(line.itemId)) throw new AppError('Each material can only appear once per request.');
      seen.add(line.itemId);
      const item = draft.inventoryItems.find((entry) => entry.id === line.itemId);
      if (!item || item.kind === 'finished') {
        throw new AppError('Only valid raw materials or packaging can be requested.');
      }
      return {
        id: uid('mrl'),
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        quantityRequested: qty,
        quantityIssued: 0,
        fifoCostCents: 0,
        notes: line.notes?.trim() || undefined,
      };
    });

    const ts = nowIso();
    const req: MaterialRequest = {
      id: uid('req'),
      code: nextCode(draft, 'mat_req', 'REQ'),
      requestedByDept: input.requestedByDept,
      requestedBy: actor.name,
      location,
      status: 'pending',
      totalCostCents: 0,
      lines: prepared,
      notes: input.notes?.trim() || undefined,
      createdAt: ts,
    };
    draft.materialRequests.unshift(req);
    draft.notifications.unshift({
      id: uid('notif'),
      targetDepartment: 'store',
      senderDepartment: input.requestedByDept,
      kind: 'material_request',
      title: `Mass Material Request ${req.code} from ${input.requestedByDept === 'kitchen' ? 'Kitchen' : 'Shop'}`,
      message: `${actor.name} requested ${prepared.length} material(s).`,
      referenceType: 'material_request',
      referenceId: req.id,
      referenceCode: req.code,
      targetRoute: '/admin/inventory',
      isRead: false,
      createdAt: ts,
    });
    draft.activity.unshift({
      id: uid('act'),
      message: `${req.code} submitted by ${actor.name}.`,
      actor: actor.name,
      createdAt: ts,
    });
    return req;
  });
}

export function issueMaterialRequest(requestId: string, note = ''): MaterialRequest {
  const actor = requireAnyPermission(['material_requests.issue', 'inventory.manage']);
  return mutateDb((draft) => {
    const req = (draft.materialRequests ?? []).find((r) => r.id === requestId);
    if (!req) throw new AppError('Material request not found.');
    if (req.status !== 'pending') throw new AppError(`${req.code} is already ${req.status}.`);
    if (!draft.notifications) draft.notifications = [];

    req.lines.forEach((line) => {
      const item = draft.inventoryItems.find((i) => i.id === line.itemId);
      requireStock(draft, line.itemId, req.location, line.quantityRequested, item?.name ?? 'Material');
    });

    const ts = nowIso();
    let totalCost = 0;
    req.lines.forEach((line) => {
      const res = consumeFifoDemoBatches(draft, {
        itemId: line.itemId,
        location: req.location,
        quantity: line.quantityRequested,
        reason: 'material_issue',
        refId: req.id,
        note: `Issued ${req.code} to ${req.requestedByDept}`,
        at: ts,
        createdBy: actor.name,
      });
      line.quantityIssued = line.quantityRequested;
      line.fifoCostCents = res.totalCostCents;
      totalCost += res.totalCostCents;
    });

    req.status = 'issued';
    req.totalCostCents = totalCost;
    req.decisionNote = note.trim() || undefined;
    req.reviewedBy = actor.name;
    req.reviewedAt = ts;

    draft.notifications.unshift({
      id: uid('notif'),
      targetDepartment: req.requestedByDept,
      senderDepartment: 'store',
      kind: 'material_issued',
      title: `Materials Issued: ${req.code}`,
      message: `Store issued ${req.lines.length} material(s) via FIFO.`,
      referenceType: 'material_request',
      referenceId: req.id,
      referenceCode: req.code,
      targetRoute: req.requestedByDept === 'kitchen' ? '/admin/kitchen' : '/admin/pos',
      isRead: false,
      createdAt: ts,
    });
    draft.activity.unshift({
      id: uid('act'),
      message: `${req.code} issued via FIFO by ${actor.name}.`,
      actor: actor.name,
      createdAt: ts,
    });
    return req;
  });
}

export function rejectMaterialRequest(requestId: string, reason: string): MaterialRequest {
  const actor = requireAnyPermission(['material_requests.issue', 'inventory.manage']);
  const clean = reason.trim();
  if (!clean) throw new AppError('Provide a reason for rejection.');
  return mutateDb((draft) => {
    const req = (draft.materialRequests ?? []).find((r) => r.id === requestId);
    if (!req) throw new AppError('Material request not found.');
    if (req.status !== 'pending') throw new AppError(`${req.code} is already ${req.status}.`);
    if (!draft.notifications) draft.notifications = [];

    const ts = nowIso();
    req.status = 'rejected';
    req.decisionNote = clean;
    req.reviewedBy = actor.name;
    req.reviewedAt = ts;

    draft.notifications.unshift({
      id: uid('notif'),
      targetDepartment: req.requestedByDept,
      senderDepartment: 'store',
      kind: 'material_rejected',
      title: `Material Request Rejected: ${req.code}`,
      message: clean,
      referenceType: 'material_request',
      referenceId: req.id,
      referenceCode: req.code,
      targetRoute: req.requestedByDept === 'kitchen' ? '/admin/kitchen' : '/admin/pos',
      isRead: false,
      createdAt: ts,
    });
    draft.activity.unshift({
      id: uid('act'),
      message: `${req.code} rejected by ${actor.name}: ${clean}`,
      actor: actor.name,
      createdAt: ts,
    });
    return req;
  });
}
