import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  MinusCircle,
  PackagePlus,
  Plus,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { Tabs, TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  adjustStock,
  createInventoryItem,
  listInventoryBatches,
  listInventoryItems,
  listLowStock,
  listMovements,
  listStockRows,
  receiveStockBatch,
} from '@/services/live/inventoryService';
import {
  issueMaterialRequest,
  listMaterialRequests,
  rejectMaterialRequest,
} from '@/services/live/materialRequestService';
import type { ItemKind, LocationId, MaterialRequest, Unit } from '@/types/domain';
import { formatDate, formatDateTime } from '@/utils/date';
import { parseMoneyToCents, quantity } from '@/utils/money';
import { cn } from '@/utils/cn';

type TabKey = 'stock' | 'requests' | 'batches';

export function InventoryPage() {
  const db = useDb();
  const toast = useToast();
  const { t, money, locationName, movementReasonName } = useI18n();
  const canManage = usePermission('inventory.manage');
  const canReceiveBatch = usePermission('batches.create') || canManage;
  const canIssueRequests = usePermission('material_requests.issue') || canManage;
  const canPurchasing = usePermission('purchasing.manage');

  const [tab, setTab] = useState<TabKey>('stock');
  const [logMode, setLogMode] = useState<'batches' | 'history'>('batches');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | ItemKind>('all');
  const [removeOpen, setRemoveOpen] = useState(false);
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [addStockOpen, setAddStockOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<MaterialRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const rows = listStockRows();
  const batches = listInventoryBatches();
  const materialRequests = listMaterialRequests();
  const movements = listMovements(500);
  const lowStock = listLowStock();
  const items = listInventoryItems();
  const rawItems = items.filter((i) => i.kind !== 'finished');

  const pendingRequests = materialRequests.filter((r) => r.status === 'pending');

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (kind !== 'all' && row.item.kind !== kind) return false;
      if (!needle) return true;
      return row.item.name.toLowerCase().includes(needle) || row.item.sku.toLowerCase().includes(needle);
    });
  }, [rows, query, kind]);

  const filteredBatches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return batches.filter((b) => {
      if (!needle) return true;
      return (
        b.batchNumber.toLowerCase().includes(needle) ||
        (b.itemName ?? '').toLowerCase().includes(needle) ||
        (b.supplierName ?? '').toLowerCase().includes(needle)
      );
    });
  }, [batches, query]);

  const filteredRequests = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return materialRequests.filter((r) => {
      if (!needle) return true;
      return (
        r.code.toLowerCase().includes(needle) ||
        r.requestedBy.toLowerCase().includes(needle) ||
        r.lines.some((l) => (l.itemName ?? '').toLowerCase().includes(needle))
      );
    });
  }, [materialRequests, query]);

  const filteredMovements = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return movements.filter((mv) => {
      if (!needle) return true;
      const item = db.inventoryItems.find((e) => e.id === mv.itemId);
      return (
        (item?.name ?? '').toLowerCase().includes(needle) ||
        (mv.batchNumber ?? '').toLowerCase().includes(needle) ||
        (mv.note ?? '').toLowerCase().includes(needle)
      );
    });
  }, [movements, query, db.inventoryItems]);

  const stockPagination = useTablePagination(filteredRows, `stock|${query}|${kind}`);
  const reqPagination = useTablePagination(filteredRequests, `reqs|${query}`);
  const batchPagination = useTablePagination(filteredBatches, `batches|${query}`);
  const mvPagination = useTablePagination(filteredMovements, `mv|${query}`);

  const stockValue = batches.some((b) => b.remainingQuantity > 0)
    ? batches.reduce((sum, b) => sum + b.remainingQuantity * b.unitCostCents, 0)
    : rows.reduce((sum, row) => sum + row.total * row.item.costPerUnitCents, 0);

  const [removeForm, setRemoveForm] = useState({
    itemId: items[0]?.id ?? '',
    location: 'home_bakery' as LocationId,
    mode: 'remove' as 'remove' | 'wastage',
    quantity: '',
    note: '',
  });
  const [newItem, setNewItem] = useState({
    name: '',
    kind: 'raw' as 'raw' | 'packaging',
    unit: 'kg' as Unit,
    cost: '',
    reorderLevel: '5',
  });
  const [addForm, setAddForm] = useState({
    itemId: rawItems[0]?.id ?? items[0]?.id ?? '',
    location: 'home_bakery' as LocationId,
    quantity: '',
    unitCost: rawItems[0] ? String(rawItems[0].costPerUnitCents / 100) : '',
    supplierId: '',
    expiryDate: '',
    note: '',
  });

  const openAddForItem = (itemId: string) => {
    const found = items.find((i) => i.id === itemId);
    setAddForm({
      itemId,
      location: 'home_bakery',
      quantity: '',
      unitCost: found ? String(found.costPerUnitCents / 100) : '',
      supplierId: '',
      expiryDate: '',
      note: '',
    });
    setAddStockOpen(true);
  };

  const openRemoveForItem = (itemId: string) => {
    setRemoveForm({
      itemId,
      location: 'home_bakery',
      mode: 'remove',
      quantity: '',
      note: '',
    });
    setRemoveOpen(true);
  };

  const submitAddStock = async () => {
    try {
      const created = await receiveStockBatch({
        itemId: addForm.itemId,
        location: addForm.location,
        quantity: Number(addForm.quantity),
        unitCostCents: parseMoneyToCents(addForm.unitCost),
        supplierId: addForm.supplierId || undefined,
        expiryDate: addForm.expiryDate || undefined,
        note: addForm.note,
      });
      toast.success(`Added to stock (${created.batchNumber}).`);
      setAddStockOpen(false);
      setAddForm((prev) => ({ ...prev, quantity: '', expiryDate: '', note: '' }));
    } catch (error) {
      toast.error(error);
    }
  };

  const submitRemove = async () => {
    try {
      await adjustStock({
        itemId: removeForm.itemId,
        location: removeForm.location,
        mode: removeForm.mode,
        quantity: Number(removeForm.quantity),
        note: removeForm.note,
      });
      toast.success('Stock updated.');
      setRemoveOpen(false);
      setRemoveForm((current) => ({ ...current, quantity: '', note: '' }));
    } catch (error) {
      toast.error(error);
    }
  };

  const submitNewItem = async () => {
    try {
      await createInventoryItem({
        name: newItem.name,
        kind: newItem.kind,
        unit: newItem.unit,
        costPerUnitCents: parseMoneyToCents(newItem.cost),
        reorderLevel: Number(newItem.reorderLevel || 0),
      });
      toast.success('Material added.');
      setNewItemOpen(false);
      setNewItem({ name: '', kind: 'raw', unit: 'kg', cost: '', reorderLevel: '5' });
    } catch (error) {
      toast.error(error);
    }
  };

  const handleIssueRequest = async (id: string) => {
    try {
      const req = await issueMaterialRequest(id);
      toast.success(`${req.code} approved and sent.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const handleRejectRequest = async () => {
    if (!rejectTarget) return;
    try {
      const req = await rejectMaterialRequest(rejectTarget.id, rejectReason);
      toast.success(`${req.code} declined.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Store & Stock"
        title="Simple Inventory"
        description="Check what is in stock, add new stock with automatic batch numbers, and send materials to Kitchen."
        actions={
          <div className="flex flex-wrap gap-2">
            {canReceiveBatch && (
              <Button onClick={() => setAddStockOpen(true)}>
                <Plus className="h-4 w-4" /> Add Stock
              </Button>
            )}
            {canManage && (
              <Button variant="outline" onClick={() => setNewItemOpen(true)}>
                <PackagePlus className="h-4 w-4" /> New Material
              </Button>
            )}
            {canPurchasing && (
              <Link to="/admin/purchasing" className={buttonClasses('subtle', 'md')}>
                <Truck className="h-4 w-4" /> Suppliers
              </Link>
            )}
          </div>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Stock Value</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{money(stockValue)}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Low Stock Items</p>
          <p className="mt-1 font-display text-xl text-clay-deep tabular-nums">{lowStock.length}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Pending Requests</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{pendingRequests.length}</p>
        </div>
      </div>

      {lowStock.length > 0 && (
        <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-clay/25 bg-clay-wash px-4 py-2.5 text-xs text-clay-deep">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>Low stock:</strong>{' '}
            {lowStock
              .slice(0, 4)
              .map((row) => `${row.item.name} (${quantity(row.total)} ${row.item.unit})`)
              .join(', ')}
            {lowStock.length > 4 ? ` +${lowStock.length - 4} more` : ''}
          </span>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input
            className="pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search material, cake, or batch #..."
          />
        </div>
        {tab === 'stock' && (
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className="w-44"
          >
            <option value="all">All types</option>
            <option value="raw">Raw Materials</option>
            <option value="packaging">Packaging</option>
            <option value="finished">Finished Cakes</option>
          </Select>
        )}
      </div>

      <Tabs<TabKey>
        items={[
          { key: 'stock', label: 'Current Stock', count: filteredRows.length },
          { key: 'requests', label: 'Kitchen Requests', count: pendingRequests.length },
          { key: 'batches', label: 'Batches & History' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'stock' && (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">Item</th>
                <th className="th text-right">In Stock</th>
                <th className="th text-right">Unit Cost (FIFO)</th>
                <th className="th">Status</th>
                {(canReceiveBatch || canManage) && <th className="th text-right">Quick Actions</th>}
              </tr>
            </thead>
            <tbody>
              {stockPagination.paginatedRows.map((row) => (
                <tr
                  key={row.item.id}
                  className={cn('transition-colors hover:bg-paper/40', row.low && 'bg-clay-wash/25')}
                >
                  <td className="td">
                    <p className="font-semibold text-ink">{row.item.name}</p>
                    <p className="text-[11px] text-muted">
                      {row.item.kind === 'raw'
                        ? 'Ingredient'
                        : row.item.kind === 'packaging'
                          ? 'Packaging'
                          : 'Finished Cake'}{' '}
                      · Store {quantity(row.byLocation.home_bakery)} / Shop {quantity(row.byLocation.cafe)} {row.item.unit}
                    </p>
                  </td>
                  <td className="td text-right font-semibold text-ink tabular-nums">
                    {quantity(row.total)} {row.item.unit}
                  </td>
                  <td className="td text-right text-xs tabular-nums">
                    {money(row.item.costPerUnitCents)} / {row.item.unit}
                  </td>
                  <td className="td">
                    <Pill tone={row.low ? 'amber' : 'green'}>
                      {row.low ? 'Low' : 'In Stock'}
                    </Pill>
                  </td>
                  {(canReceiveBatch || canManage) && (
                    <td className="td text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canReceiveBatch && row.item.kind !== 'finished' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openAddForItem(row.item.id)}
                          >
                            <Plus className="h-3.5 w-3.5" /> Add
                          </Button>
                        )}
                        {canManage && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openRemoveForItem(row.item.id)}
                          >
                            <MinusCircle className="h-3.5 w-3.5" /> Remove
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <PaginationBar
            page={stockPagination.page}
            totalPages={stockPagination.totalPages}
            totalItems={stockPagination.totalItems}
            pageSize={stockPagination.pageSize}
            startIndex={stockPagination.startIndex}
            endIndex={stockPagination.endIndex}
            onPageChange={stockPagination.setPage}
            onPageSizeChange={stockPagination.setPageSize}
          />
        </TableShell>
      )}

      {tab === 'requests' && (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">Request</th>
                <th className="th">Requested By</th>
                <th className="th">Materials</th>
                <th className="th text-right">Cost</th>
                <th className="th">Status</th>
                <th className="th text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {reqPagination.paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="td py-8 text-center text-sm text-muted">
                    No material requests yet.
                  </td>
                </tr>
              ) : (
                reqPagination.paginatedRows.map((req) => (
                  <tr key={req.id} className="transition-colors hover:bg-paper/45">
                    <td className="td">
                      <p className="font-mono text-xs font-bold text-forest-deep">{req.code}</p>
                      <p className="text-[11px] text-muted">{formatDateTime(req.createdAt)}</p>
                    </td>
                    <td className="td text-xs">
                      <span className="font-semibold capitalize">{req.requestedByDept}</span>
                      <p className="text-[11px] text-muted">{req.requestedBy}</p>
                    </td>
                    <td className="td text-xs">
                      <ul className="space-y-0.5">
                        {req.lines.map((line, i) => (
                          <li key={line.id ?? i}>
                            <strong>
                              {quantity(line.quantityRequested)} {line.unit}
                            </strong>{' '}
                            {line.itemName}
                          </li>
                        ))}
                      </ul>
                      {req.notes && <p className="mt-1 text-[11px] text-muted">{req.notes}</p>}
                    </td>
                    <td className="td text-right text-xs font-semibold tabular-nums">
                      {req.totalCostCents > 0 ? money(req.totalCostCents) : 'Pending'}
                    </td>
                    <td className="td">
                      <Pill
                        tone={
                          req.status === 'issued'
                            ? 'green'
                            : req.status === 'rejected'
                              ? 'red'
                              : 'amber'
                        }
                      >
                        {req.status === 'issued' ? 'Sent' : req.status}
                      </Pill>
                    </td>
                    <td className="td text-right">
                      {req.status === 'pending' && canIssueRequests ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button size="sm" onClick={() => void handleIssueRequest(req.id)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Send
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRejectTarget(req)}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Decline
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted">{req.reviewedBy || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <PaginationBar
            page={reqPagination.page}
            totalPages={reqPagination.totalPages}
            totalItems={reqPagination.totalItems}
            pageSize={reqPagination.pageSize}
            startIndex={reqPagination.startIndex}
            endIndex={reqPagination.endIndex}
            onPageChange={reqPagination.setPage}
            onPageSizeChange={reqPagination.setPageSize}
          />
        </TableShell>
      )}

      {tab === 'batches' && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={logMode === 'batches' ? 'primary' : 'outline'}
              onClick={() => setLogMode('batches')}
            >
              <Boxes className="h-3.5 w-3.5" /> Active Batches (FIFO)
            </Button>
            <Button
              size="sm"
              variant={logMode === 'history' ? 'primary' : 'outline'}
              onClick={() => setLogMode('history')}
            >
              Stock History
            </Button>
          </div>

          {logMode === 'batches' ? (
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">Batch #</th>
                    <th className="th">Material</th>
                    <th className="th text-right">Remaining / Received</th>
                    <th className="th text-right">Unit Cost</th>
                    <th className="th">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {batchPagination.paginatedRows.map((batch) => (
                    <tr
                      key={batch.id}
                      className={cn(
                        'transition-colors hover:bg-paper/45',
                        batch.remainingQuantity === 0 && 'opacity-50',
                      )}
                    >
                      <td className="td font-mono text-xs font-bold text-forest-deep">
                        {batch.batchNumber}
                      </td>
                      <td className="td text-xs font-medium text-ink">
                        {batch.itemName ?? 'Material'}
                        {batch.supplierName ? ` · ${batch.supplierName}` : ''}
                      </td>
                      <td className="td text-right text-xs font-semibold tabular-nums">
                        {quantity(batch.remainingQuantity)} / {quantity(batch.quantityReceived)}{' '}
                        {batch.itemUnit}
                      </td>
                      <td className="td text-right text-xs tabular-nums">
                        {money(batch.unitCostCents)}
                      </td>
                      <td className="td text-xs text-muted">
                        {formatDate(batch.receivedDate)}
                        {batch.expiryDate && ` · Exp ${formatDate(batch.expiryDate)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <PaginationBar
                page={batchPagination.page}
                totalPages={batchPagination.totalPages}
                totalItems={batchPagination.totalItems}
                pageSize={batchPagination.pageSize}
                startIndex={batchPagination.startIndex}
                endIndex={batchPagination.endIndex}
                onPageChange={batchPagination.setPage}
                onPageSizeChange={batchPagination.setPageSize}
              />
            </TableShell>
          ) : (
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">Date</th>
                    <th className="th">Item</th>
                    <th className="th">Batch #</th>
                    <th className="th">Type</th>
                    <th className="th text-right">Change</th>
                    <th className="th">By</th>
                  </tr>
                </thead>
                <tbody>
                  {mvPagination.paginatedRows.map((movement) => {
                    const item = db.inventoryItems.find((entry) => entry.id === movement.itemId);
                    return (
                      <tr key={movement.id} className="transition-colors hover:bg-paper/45">
                        <td className="td whitespace-nowrap text-xs">{formatDateTime(movement.createdAt)}</td>
                        <td className="td text-xs font-medium text-ink">{item?.name ?? 'Unknown'}</td>
                        <td className="td font-mono text-[11px] text-forest-deep">
                          {movement.batchNumber ?? '—'}
                        </td>
                        <td className="td text-xs">{movementReasonName(movement.reason)}</td>
                        <td
                          className={cn(
                            'td text-right text-xs font-semibold tabular-nums',
                            movement.quantityDelta < 0 ? 'text-[#8d2f24]' : 'text-forest',
                          )}
                        >
                          {movement.quantityDelta > 0 ? '+' : ''}
                          {quantity(movement.quantityDelta)} {item?.unit}
                        </td>
                        <td className="td text-xs text-muted">{movement.createdBy}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <PaginationBar
                page={mvPagination.page}
                totalPages={mvPagination.totalPages}
                totalItems={mvPagination.totalItems}
                pageSize={mvPagination.pageSize}
                startIndex={mvPagination.startIndex}
                endIndex={mvPagination.endIndex}
                onPageChange={mvPagination.setPage}
                onPageSizeChange={mvPagination.setPageSize}
              />
            </TableShell>
          )}
        </div>
      )}

      {/* Simple Add Stock Modal (Auto Batch Number) */}
      <Modal
        open={addStockOpen}
        onClose={() => setAddStockOpen(false)}
        title="Add Stock (Auto Batch #)"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAddStockOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitAddStock()}>
              <ClipboardList className="h-4 w-4" /> Save Stock
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Material" htmlFor="add-item" className="sm:col-span-2">
            <Select
              id="add-item"
              value={addForm.itemId}
              onChange={(e) => {
                const item = rawItems.find((i) => i.id === e.target.value);
                setAddForm((prev) => ({
                  ...prev,
                  itemId: e.target.value,
                  unitCost: item ? String(item.costPerUnitCents / 100) : prev.unitCost,
                }));
              }}
            >
              {rawItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.unit})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Quantity" htmlFor="add-qty">
            <Input
              id="add-qty"
              inputMode="decimal"
              value={addForm.quantity}
              onChange={(e) => setAddForm((prev) => ({ ...prev, quantity: e.target.value }))}
            />
          </Field>
          <Field label="Unit Cost (ETB)" htmlFor="add-cost">
            <Input
              id="add-cost"
              inputMode="decimal"
              value={addForm.unitCost}
              onChange={(e) => setAddForm((prev) => ({ ...prev, unitCost: e.target.value }))}
            />
          </Field>
          <Field label="Supplier (optional)" htmlFor="add-supplier">
            <Select
              id="add-supplier"
              value={addForm.supplierId}
              onChange={(e) => setAddForm((prev) => ({ ...prev, supplierId: e.target.value }))}
            >
              <option value="">— Local / Direct —</option>
              {db.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Expiry Date (optional)" htmlFor="add-expiry">
            <Input
              id="add-expiry"
              type="date"
              value={addForm.expiryDate}
              onChange={(e) => setAddForm((prev) => ({ ...prev, expiryDate: e.target.value }))}
            />
          </Field>
          <Field label="Note (optional)" htmlFor="add-note" className="sm:col-span-2">
            <Input
              id="add-note"
              value={addForm.note}
              onChange={(e) => setAddForm((prev) => ({ ...prev, note: e.target.value }))}
              placeholder="Receipt or delivery note"
            />
          </Field>
        </div>
      </Modal>

      {/* Simple Remove / Wastage Modal */}
      <Modal
        open={removeOpen}
        onClose={() => setRemoveOpen(false)}
        title="Remove / Record Wastage"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoveOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitRemove()}>Save</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Item" htmlFor="rm-item">
            <Select
              id="rm-item"
              value={removeForm.itemId}
              onChange={(e) => setRemoveForm((c) => ({ ...c, itemId: e.target.value }))}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.unit})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Reason">
              <Select
                value={removeForm.mode}
                onChange={(e) =>
                  setRemoveForm((c) => ({ ...c, mode: e.target.value as 'remove' | 'wastage' }))
                }
              >
                <option value="remove">Used / Issued</option>
                <option value="wastage">Spoiled / Wastage</option>
              </Select>
            </Field>
            <Field label="Location">
              <Select
                value={removeForm.location}
                onChange={(e) =>
                  setRemoveForm((c) => ({ ...c, location: e.target.value as LocationId }))
                }
              >
                {db.settings.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {locationName(loc.id)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Quantity">
            <Input
              inputMode="decimal"
              value={removeForm.quantity}
              onChange={(e) => setRemoveForm((c) => ({ ...c, quantity: e.target.value }))}
            />
          </Field>
          <Field label="Note">
            <Input
              value={removeForm.note}
              onChange={(e) => setRemoveForm((c) => ({ ...c, note: e.target.value }))}
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={rejectTarget ? `Decline Request · ${rejectTarget.code}` : 'Decline Request'}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void handleRejectRequest()}>Confirm</Button>
          </div>
        }
      >
        <Field label="Reason">
          <Textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Explain why materials cannot be sent"
          />
        </Field>
      </Modal>

      <Modal
        open={newItemOpen}
        onClose={() => setNewItemOpen(false)}
        title="Add New Material"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setNewItemOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitNewItem()}>Save</Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2">
            <Input
              value={newItem.name}
              onChange={(e) => setNewItem((c) => ({ ...c, name: e.target.value }))}
            />
          </Field>
          <Field label="Type">
            <Select
              value={newItem.kind}
              onChange={(e) => setNewItem((c) => ({ ...c, kind: e.target.value as 'raw' | 'packaging' }))}
            >
              <option value="raw">Ingredient</option>
              <option value="packaging">Packaging</option>
            </Select>
          </Field>
          <Field label="Unit">
            <Select
              value={newItem.unit}
              onChange={(e) => setNewItem((c) => ({ ...c, unit: e.target.value as Unit }))}
            >
              {['kg', 'g', 'l', 'ml', 'pcs', 'box'].map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Default Unit Cost (ETB)">
            <Input
              inputMode="decimal"
              value={newItem.cost}
              onChange={(e) => setNewItem((c) => ({ ...c, cost: e.target.value }))}
            />
          </Field>
          <Field label="Low Stock Alert Level">
            <Input
              inputMode="decimal"
              value={newItem.reorderLevel}
              onChange={(e) => setNewItem((c) => ({ ...c, reorderLevel: e.target.value }))}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
