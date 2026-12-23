import { Fragment, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Boxes,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
} from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Input,
  Modal,
  Select,
  Switch,
  Tabs,
  Textarea,
  useToast,
} from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { createIdempotencyKey } from '@/services/http';
import type { InventoryStockRow } from '@/services/inventoryApi';

type InventoryTab = 'raw' | 'finished' | 'activity' | 'transfers' | 'alerts';
type StockReason =
  | 'adjustment'
  | 'wastage'
  | 'return'
  | 'production_output'
  | 'production_consumption';

interface WarehouseEntry {
  branchId: string;
  branchCode: string;
  branchName: string;
  row: InventoryStockRow;
}

interface GroupedItem {
  key: string;
  itemName: string;
  variantName?: string;
  unit: string;
  totalQty: number;
  hasLowStock: boolean;
  isAllOut: boolean;
  warehouses: WarehouseEntry[];
}

export function InventoryPage() {
  const {
    products,
    rawMaterials,
    inventoryStockRows,
    inventoryMovements,
    inventoryTransfers,
    lowStock,
    inventoryLoading,
    inventoryError,
    reloadInventory,
    branches,
    activeBranchId,
    adjustStock,
    transferInventory,
  } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, productName } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState<InventoryTab>('finished');
  const [query, setQuery] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const [adjustRow, setAdjustRow] = useState<InventoryStockRow | null>(null);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState<StockReason>('adjustment');
  const [note, setNote] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const adjustmentKeys = useRef(new Map<string, string>());

  const [transferRow, setTransferRow] = useState<InventoryStockRow | null>(null);
  const [toBranchId, setToBranchId] = useState('');
  const [transferQty, setTransferQty] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferring, setTransferring] = useState(false);
  const transferKeys = useRef(new Map<string, string>());

  const canManage = hasPermission('inventory.manage');
  const canTransfer = canManage || hasPermission('transfers.manage');
  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.active),
    [branches]
  );

  const visibleBranches = useMemo(() => {
    if (activeBranchId === 'all') return activeBranches;
    const match = activeBranches.filter((b) => b.id === activeBranchId);
    return match.length ? match : activeBranches;
  }, [activeBranches, activeBranchId]);

  const groupedFinishedItems = useMemo<GroupedItem[]>(() => {
    const groups: GroupedItem[] = [];
    const seen = new Set<string>();

    for (const product of products) {
      const variants =
        product.variants && product.variants.length > 0
          ? product.variants.filter((v) => v.isActive)
          : [
              {
                id: '',
                name: 'Standard',
                sku: '',
                price: product.price,
                isDefault: true,
                isActive: true,
              },
            ];

      for (const variant of variants) {
        const groupKey = `fin:${product.id}:${variant.id}`;
        seen.add(groupKey);

        const warehouses: WarehouseEntry[] = visibleBranches.map((br) => {
          const existing = inventoryStockRows.find(
            (r) =>
              r.kind === 'finished_product' &&
              r.branchId === br.id &&
              r.itemId === product.id &&
              (!variant.id || r.variantId === variant.id)
          );
          const row: InventoryStockRow = existing ?? {
            id: `virtual-fin-${br.id}-${variant.id || product.id}`,
            kind: 'finished_product',
            branchId: br.id,
            branchCode: br.code,
            itemId: product.id,
            itemName: productName(product),
            unit: 'pcs',
            quantity: 0,
            reorderLevel: 5,
            isLowStock: true,
            variantId: variant.id || undefined,
            variantName: variant.name,
            variantSku: variant.sku || undefined,
          };
          return { branchId: br.id, branchCode: br.code, branchName: br.name, row };
        });

        const totalQty = warehouses.reduce((s, w) => s + w.row.quantity, 0);
        const hasLowStock = warehouses.some((w) => w.row.isLowStock);
        groups.push({
          key: groupKey,
          itemName: productName(product),
          variantName:
            variants.length > 1 || (variant.name && variant.name !== 'Standard')
              ? variant.name
              : undefined,
          unit: 'pcs',
          totalQty,
          hasLowStock,
          isAllOut: totalQty <= 0,
          warehouses,
        });
      }
    }

    // Include any stock rows whose product isn't loaded in catalog yet
    for (const r of inventoryStockRows) {
      if (r.kind !== 'finished_product') continue;
      if (activeBranchId !== 'all' && r.branchId !== activeBranchId) continue;
      const groupKey = `fin:${r.itemId}:${r.variantId ?? ''}`;
      if (seen.has(groupKey)) continue;
      seen.add(groupKey);
      groups.push({
        key: groupKey,
        itemName: r.itemName,
        variantName: r.variantName,
        unit: r.unit,
        totalQty: r.quantity,
        hasLowStock: r.isLowStock,
        isAllOut: r.quantity <= 0,
        warehouses: [
          {
            branchId: r.branchId,
            branchCode: r.branchCode,
            branchName:
              activeBranches.find((b) => b.id === r.branchId)?.name ?? r.branchCode,
            row: r,
          },
        ],
      });
    }

    return groups;
  }, [products, visibleBranches, inventoryStockRows, activeBranchId, activeBranches, productName]);

  const groupedRawItems = useMemo<GroupedItem[]>(() => {
    const groups: GroupedItem[] = [];
    const seen = new Set<string>();

    for (const mat of rawMaterials) {
      const groupKey = `raw:${mat.id}`;
      seen.add(groupKey);
      const warehouses: WarehouseEntry[] = visibleBranches.map((br) => {
        const existing = inventoryStockRows.find(
          (r) => r.kind === 'raw_material' && r.branchId === br.id && r.itemId === mat.id
        );
        const row: InventoryStockRow = existing ?? {
          id: `virtual-raw-${br.id}-${mat.id}`,
          kind: 'raw_material',
          branchId: br.id,
          branchCode: br.code,
          itemId: mat.id,
          itemName: mat.name,
          unit: mat.unit,
          quantity: 0,
          reorderLevel: mat.reorderLevel,
          isLowStock: true,
        };
        return { branchId: br.id, branchCode: br.code, branchName: br.name, row };
      });
      const totalQty = warehouses.reduce((s, w) => s + w.row.quantity, 0);
      const hasLowStock = warehouses.some((w) => w.row.isLowStock);
      groups.push({
        key: groupKey,
        itemName: mat.name,
        unit: mat.unit,
        totalQty,
        hasLowStock,
        isAllOut: totalQty <= 0,
        warehouses,
      });
    }

    for (const r of inventoryStockRows) {
      if (r.kind !== 'raw_material') continue;
      if (activeBranchId !== 'all' && r.branchId !== activeBranchId) continue;
      const groupKey = `raw:${r.itemId}`;
      if (seen.has(groupKey)) continue;
      seen.add(groupKey);
      groups.push({
        key: groupKey,
        itemName: r.itemName,
        unit: r.unit,
        totalQty: r.quantity,
        hasLowStock: r.isLowStock,
        isAllOut: r.quantity <= 0,
        warehouses: [
          {
            branchId: r.branchId,
            branchCode: r.branchCode,
            branchName:
              activeBranches.find((b) => b.id === r.branchId)?.name ?? r.branchCode,
            row: r,
          },
        ],
      });
    }

    return groups;
  }, [rawMaterials, visibleBranches, inventoryStockRows, activeBranchId, activeBranches]);

  const filterGroupedItems = (items: GroupedItem[]) => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (inStockOnly && item.totalQty <= 0) return false;
      if (!q) return true;
      return (
        item.itemName.toLowerCase().includes(q) ||
        (item.variantName ?? '').toLowerCase().includes(q) ||
        item.warehouses.some(
          (w) =>
            w.branchCode.toLowerCase().includes(q) ||
            w.branchName.toLowerCase().includes(q)
        )
      );
    });
  };

  const filteredFinished = useMemo(
    () => filterGroupedItems(groupedFinishedItems),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groupedFinishedItems, query, inStockOnly]
  );
  const filteredRaw = useMemo(
    () => filterGroupedItems(groupedRawItems),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groupedRawItems, query, inStockOnly]
  );

  const visibleMovements = inventoryMovements.filter(
    (movement) => activeBranchId === 'all' || movement.branchId === activeBranchId
  );
  const visibleTransfers = inventoryTransfers.filter(
    (transfer) =>
      activeBranchId === 'all' ||
      transfer.fromBranchId === activeBranchId ||
      transfer.toBranchId === activeBranchId
  );
  const lowRows = [
    ...(lowStock?.rawMaterials ?? []),
    ...(lowStock?.finishedProducts ?? []),
  ].filter((row) => activeBranchId === 'all' || row.branchId === activeBranchId);

  const toggleExpanded = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const submitAdjustment = async () => {
    if (!adjustRow) return;
    const quantityDelta = Number(delta);
    if (!Number.isFinite(quantityDelta) || quantityDelta === 0) {
      toast.push('Enter a non-zero adjustment quantity.', 'error');
      return;
    }
    const keyInput = JSON.stringify([
      adjustRow.kind,
      adjustRow.branchId,
      adjustRow.itemId,
      adjustRow.variantId,
      quantityDelta,
      reason,
      note.trim(),
    ]);
    const idempotencyKey = adjustmentKeys.current.get(keyInput) ?? createIdempotencyKey();
    adjustmentKeys.current.set(keyInput, idempotencyKey);
    setAdjusting(true);
    try {
      await adjustStock({
        kind: adjustRow.kind,
        branchId: adjustRow.branchId,
        itemId: adjustRow.itemId,
        variantId: adjustRow.variantId,
        quantityDelta,
        reason,
        note: note.trim(),
        idempotencyKey,
      });
      adjustmentKeys.current.delete(keyInput);
      toast.push('Stock adjustment recorded', 'success');
      setAdjustRow(null);
      setDelta('');
      setNote('');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Stock adjustment failed.', 'error');
    } finally {
      setAdjusting(false);
    }
  };

  const submitTransfer = async () => {
    if (!transferRow) return;
    const quantity = Number(transferQty);
    if (
      !toBranchId ||
      toBranchId === transferRow.branchId ||
      !Number.isFinite(quantity) ||
      quantity <= 0
    ) {
      toast.push('Choose a different destination branch and enter a positive quantity.', 'error');
      return;
    }
    const keyInput = JSON.stringify([
      transferRow.kind,
      transferRow.branchId,
      toBranchId,
      transferRow.itemId,
      transferRow.variantId,
      quantity,
      transferNote.trim(),
    ]);
    const idempotencyKey = transferKeys.current.get(keyInput) ?? createIdempotencyKey();
    transferKeys.current.set(keyInput, idempotencyKey);
    setTransferring(true);
    try {
      const transfer = await transferInventory({
        kind: transferRow.kind,
        fromBranchId: transferRow.branchId,
        toBranchId,
        itemId: transferRow.itemId,
        variantId: transferRow.variantId,
        quantity,
        note: transferNote.trim() || undefined,
        idempotencyKey,
      });
      transferKeys.current.delete(keyInput);
      toast.push(`${transfer.reference} recorded`, 'success');
      setTransferRow(null);
      setTransferQty('');
      setTransferNote('');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Stock transfer failed.', 'error');
    } finally {
      setTransferring(false);
    }
  };

  const renderAccordionTable = (items: GroupedItem[]) => (
    <Card className="overflow-hidden">
      <div className="divide-y divide-beige-200 md:hidden">
        {items.map((item) => {
          const expanded = Boolean(expandedKeys[item.key]);
          return (
            <div key={item.key} className="p-4 space-y-2.5">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => toggleExpanded(item.key)}
                className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-charcoal truncate">{item.itemName}</p>
                  {item.variantName && <p className="text-xs text-charcoal-muted truncate">{item.variantName}</p>}
                  <p className="text-xs text-charcoal-soft tabular-nums mt-0.5">
                    {item.totalQty.toLocaleString()} {item.unit} · {item.warehouses.length}{' '}
                    {item.warehouses.length === 1 ? 'warehouse' : 'warehouses'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.isAllOut ? (
                    <Badge tone="danger" dot>Out</Badge>
                  ) : item.hasLowStock ? (
                    <Badge tone="warning" dot>Low</Badge>
                  ) : (
                    <Badge tone="success" dot>OK</Badge>
                  )}
                  {expanded ? <ChevronDown className="w-4 h-4 text-green-900" /> : <ChevronRight className="w-4 h-4 text-charcoal-muted" />}
                </div>
              </button>
              {expanded && (
                <div className="space-y-2 pt-1">
                  {item.warehouses.map(({ branchId, branchCode, branchName, row }) => {
                    const isOut = row.quantity <= 0;
                    return (
                      <div key={`${item.key}-${branchId}`} className="rounded-xl border border-beige-200 bg-cream-50/70 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-charcoal">{branchName} ({branchCode})</span>
                          <span className={`text-xs font-semibold tabular-nums ${isOut ? 'text-red-700' : 'text-charcoal'}`}>
                            {row.quantity.toLocaleString()} {row.unit}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {canManage && (
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<Boxes className="w-3.5 h-3.5" />}
                              onClick={() => {
                                setAdjustRow(row);
                                setDelta('');
                                setNote('');
                              }}
                            >
                              Adjust
                            </Button>
                          )}
                          {canTransfer && !isOut && activeBranches.some((b) => b.id !== row.branchId) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                              onClick={() => {
                                setTransferRow(row);
                                setToBranchId(activeBranches.find((b) => b.id !== row.branchId)?.id ?? '');
                                setTransferQty('');
                                setTransferNote('');
                              }}
                            >
                              Transfer
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm min-w-[680px]">
          <thead>
            <tr className="border-b border-beige-200 bg-beige-100/70 text-left">
              <th className="px-4 py-3 text-xs font-semibold text-charcoal-muted w-10" />
              <th className="px-4 py-3 text-xs font-semibold text-charcoal-muted">Item</th>
              <th className="px-4 py-3 text-xs font-semibold text-charcoal-muted">Total On Hand</th>
              <th className="px-4 py-3 text-xs font-semibold text-charcoal-muted">Warehouses</th>
              <th className="px-4 py-3 text-xs font-semibold text-charcoal-muted">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-beige-200">
            {items.map((item) => {
              const expanded = Boolean(expandedKeys[item.key]);
              return (
                <Fragment key={item.key}>
                  <tr
                    onClick={() => toggleExpanded(item.key)}
                    className="hover:bg-cream-100/60 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3.5 text-charcoal-muted">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-label={`Toggle ${item.itemName} warehouse breakdown`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpanded(item.key);
                        }}
                        className="p-1 rounded hover:bg-beige-200/70 transition-colors cursor-pointer"
                      >
                        {expanded ? (
                          <ChevronDown className="w-4 h-4 text-green-900" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-charcoal-muted" />
                        )}
                      </button>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-charcoal">{item.itemName}</p>
                      {item.variantName && (
                        <p className="text-xs text-charcoal-muted">{item.variantName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-semibold tabular-nums text-charcoal">
                      {item.totalQty.toLocaleString()} {item.unit}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-charcoal-muted">
                      {item.warehouses.length}{' '}
                      {item.warehouses.length === 1 ? 'warehouse' : 'warehouses'}
                    </td>
                    <td className="px-4 py-3.5">
                      {item.isAllOut ? (
                        <Badge tone="danger" dot>
                          Out of stock
                        </Badge>
                      ) : item.hasLowStock ? (
                        <Badge tone="warning" dot>
                          Low stock
                        </Badge>
                      ) : (
                        <Badge tone="success" dot>
                          In stock
                        </Badge>
                      )}
                    </td>
                  </tr>

                  {expanded && (
                    <tr className="bg-cream-50/80">
                      <td colSpan={5} className="px-6 py-4">
                        <div className="rounded-xl border border-beige-200 bg-white overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-beige-100/60 border-b border-beige-200 text-left">
                                <th className="px-4 py-2 font-semibold text-charcoal-muted">
                                  Warehouse / Branch
                                </th>
                                <th className="px-4 py-2 font-semibold text-charcoal-muted">
                                  Quantity
                                </th>
                                <th className="px-4 py-2 font-semibold text-charcoal-muted">
                                  Reorder Level
                                </th>
                                <th className="px-4 py-2 font-semibold text-charcoal-muted">
                                  Status
                                </th>
                                <th className="px-4 py-2 text-right font-semibold text-charcoal-muted">
                                  Actions
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-beige-100">
                              {item.warehouses.map(({ branchId, branchCode, branchName, row }) => {
                                const isOut = row.quantity <= 0;
                                return (
                                  <tr key={`${item.key}-${branchId}`}>
                                    <td className="px-4 py-2.5 font-semibold text-charcoal">
                                      {branchName} ({branchCode})
                                    </td>
                                    <td
                                      className={`px-4 py-2.5 font-semibold tabular-nums ${
                                        isOut ? 'text-red-700' : 'text-charcoal'
                                      }`}
                                    >
                                      {isOut
                                        ? `0 ${row.unit} (Out of stock)`
                                        : `${row.quantity.toLocaleString()} ${row.unit}`}
                                    </td>
                                    <td className="px-4 py-2.5 text-charcoal-muted tabular-nums">
                                      {row.reorderLevel.toLocaleString()} {row.unit}
                                    </td>
                                    <td className="px-4 py-2.5">
                                      {isOut ? (
                                        <Badge tone="danger">Out of stock</Badge>
                                      ) : row.isLowStock ? (
                                        <Badge tone="warning">Low stock</Badge>
                                      ) : (
                                        <Badge tone="success">In stock</Badge>
                                      )}
                                    </td>
                                    <td className="px-4 py-2.5 text-right">
                                      <div className="inline-flex gap-2">
                                        {canManage && (
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            icon={<Boxes className="w-3.5 h-3.5" />}
                                            onClick={() => {
                                              setAdjustRow(row);
                                              setDelta('');
                                              setNote('');
                                            }}
                                          >
                                            Adjust
                                          </Button>
                                        )}
                                        {canTransfer &&
                                          !isOut &&
                                          activeBranches.some((b) => b.id !== row.branchId) && (
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                                              onClick={() => {
                                                setTransferRow(row);
                                                setToBranchId(
                                                  activeBranches.find((b) => b.id !== row.branchId)
                                                    ?.id ?? ''
                                                );
                                                setTransferQty('');
                                                setTransferNote('');
                                              }}
                                            >
                                              Transfer
                                            </Button>
                                          )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="p-8 text-center text-sm text-charcoal-muted">
                  No matching inventory items.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Expand any item to view quantities across authorized warehouses and adjust stock."
        actions={
          <Button
            variant="outline"
            icon={<RefreshCw className="w-4 h-4" />}
            disabled={inventoryLoading}
            onClick={() => void reloadInventory()}
          >
            {inventoryLoading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      />

      {inventoryError && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {inventoryError}{' '}
          <Button size="sm" variant="outline" onClick={() => void reloadInventory()}>
            Retry
          </Button>
        </div>
      )}

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'finished', label: `Finished Products (${filteredFinished.length})` },
            { id: 'raw', label: `Raw Materials (${filteredRaw.length})` },
            { id: 'activity', label: `Movements (${visibleMovements.length})` },
            { id: 'transfers', label: `Transfers (${visibleTransfers.length})` },
            { id: 'alerts', label: `Low Stock (${lowRows.length})` },
          ]}
          active={tab}
          onChange={(value) => setTab(value as InventoryTab)}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="w-full max-w-md relative">
          <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            aria-label="Search inventory"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search items or warehouses…"
            className="pl-10"
          />
        </div>
        {(tab === 'raw' || tab === 'finished') && (
          <Switch
            checked={inStockOnly}
            onChange={setInStockOnly}
            label="In stock only"
          />
        )}
      </div>

      {(tab === 'raw' || tab === 'finished') &&
        renderAccordionTable(tab === 'raw' ? filteredRaw : filteredFinished)}

      {tab === 'activity' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Immutable Stock Movement History"
            subtitle="Each row is returned by the backend movement ledger."
          />
          <div className="divide-y divide-beige-100">
            {visibleMovements
              .filter(
                (movement) =>
                  !query.trim() ||
                  `${movement.itemName} ${movement.reference} ${movement.note}`
                    .toLowerCase()
                    .includes(query.trim().toLowerCase())
              )
              .map((movement) => (
                <div
                  key={movement.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {movement.itemName}
                      {movement.variantName ? ` · ${movement.variantName}` : ''}{' '}
                      <span className="text-xs text-charcoal-muted">· {movement.branchCode}</span>
                    </p>
                    <p className="text-xs text-charcoal-muted">
                      {movement.reason.replace(/_/g, ' ')} ·{' '}
                      {movement.reference || 'No reference'} · {movement.performedBy || 'Staff'} ·{' '}
                      {dateTimeLabel(movement.createdAt)}
                      {movement.note ? ` · ${movement.note}` : ''}
                    </p>
                    <p className="mt-1 text-xs">
                      Balance: {movement.balanceBefore} → {movement.balanceAfter} {movement.unit}
                    </p>
                  </div>
                  <span
                    className={`font-semibold tabular-nums ${
                      movement.quantity >= 0 ? 'text-green-700' : 'text-terra-600'
                    }`}
                  >
                    {movement.quantity >= 0 ? '+' : ''}
                    {movement.quantity} {movement.unit}
                  </span>
                </div>
              ))}
            {!visibleMovements.length && (
              <p className="p-6 text-center text-sm text-charcoal-muted">
                No movements recorded.
              </p>
            )}
          </div>
        </Card>
      )}

      {tab === 'transfers' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Inter-branch Transfers"
            subtitle="Transfers atomically deduct and receive stock and link both movement records."
          />
          <div className="divide-y divide-beige-100">
            {visibleTransfers
              .filter(
                (transfer) =>
                  !query.trim() ||
                  `${transfer.reference} ${transfer.itemName} ${transfer.fromBranchCode} ${transfer.toBranchCode}`
                    .toLowerCase()
                    .includes(query.trim().toLowerCase())
              )
              .map((transfer) => (
                <div
                  key={transfer.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {transfer.reference} · {transfer.itemName}
                      {transfer.variantName ? ` · ${transfer.variantName}` : ''}
                    </p>
                    <p className="text-xs text-charcoal-muted">
                      {transfer.fromBranchCode} → {transfer.toBranchCode} ·{' '}
                      {transfer.createdBy || 'Staff'} · {dateTimeLabel(transfer.createdAt)}
                      {transfer.note ? ` · ${transfer.note}` : ''}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">{transfer.quantity}</span>
                </div>
              ))}
            {!visibleTransfers.length && (
              <p className="p-6 text-center text-sm text-charcoal-muted">
                No transfers recorded.
              </p>
            )}
          </div>
        </Card>
      )}

      {tab === 'alerts' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Low-stock Alerts"
            subtitle="Low-stock flags and thresholds are calculated by the backend."
          />
          <div className="divide-y divide-beige-100">
            {lowRows
              .filter(
                (row) =>
                  !query.trim() ||
                  `${row.itemName} ${row.branchCode}`
                    .toLowerCase()
                    .includes(query.trim().toLowerCase())
              )
              .map((row) => (
                <div
                  key={row.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {row.itemName} · {row.branchCode}
                    </p>
                    <p className="text-xs text-charcoal-muted">
                      Reorder at {row.reorderLevel} {row.unit}
                    </p>
                  </div>
                  <Badge tone="warning" dot>
                    {row.quantity} {row.unit} remaining
                  </Badge>
                </div>
              ))}
            {!lowRows.length && (
              <p className="p-6 text-center text-sm text-charcoal-muted">
                No low-stock alerts.
              </p>
            )}
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(adjustRow)}
        onClose={() => !adjusting && setAdjustRow(null)}
        title="Adjust Stock"
        subtitle="The backend validates the resulting balance and records an immutable movement."
        footer={
          <>
            <Button variant="ghost" disabled={adjusting} onClick={() => setAdjustRow(null)}>
              {t('action.cancel')}
            </Button>
            <Button
              disabled={adjusting}
              icon={<Boxes className="w-4 h-4" />}
              onClick={() => void submitAdjustment()}
            >
              {adjusting ? 'Saving…' : t('action.save')}
            </Button>
          </>
        }
      >
        {adjustRow && (
          <div className="space-y-4">
            <p className="text-sm font-medium">
              {adjustRow.itemName}
              {adjustRow.variantName ? ` · ${adjustRow.variantName}` : ''} ·{' '}
              {adjustRow.branchCode} · Current {adjustRow.quantity} {adjustRow.unit}
            </p>
            <Input
              label="Signed quantity delta"
              type="number"
              step="0.001"
              value={delta}
              onChange={(event) => setDelta(event.target.value)}
            />
            <Select
              label="Reason"
              value={reason}
              onChange={(event) => setReason(event.target.value as StockReason)}
            >
              <option value="adjustment">Adjustment</option>
              <option value="wastage">Wastage</option>
              <option value="return">Return</option>
              <option value="production_output">Production output</option>
              <option value="production_consumption">Production consumption</option>
            </Select>
            <Textarea
              label="Note / reference details"
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(transferRow)}
        onClose={() => !transferring && setTransferRow(null)}
        title="Transfer Stock"
        subtitle="The server validates source availability and records the paired branch movements."
        footer={
          <>
            <Button variant="ghost" disabled={transferring} onClick={() => setTransferRow(null)}>
              {t('action.cancel')}
            </Button>
            <Button
              disabled={transferring}
              icon={<ArrowRightLeft className="w-4 h-4" />}
              onClick={() => void submitTransfer()}
            >
              {transferring ? 'Transferring…' : t('action.transfer')}
            </Button>
          </>
        }
      >
        {transferRow && (
          <div className="space-y-4">
            <p className="text-sm font-medium">
              {transferRow.itemName}
              {transferRow.variantName ? ` · ${transferRow.variantName}` : ''} · From{' '}
              {transferRow.branchCode} · {transferRow.quantity} {transferRow.unit} available
            </p>
            <Select
              label="Destination branch"
              value={toBranchId}
              onChange={(event) => setToBranchId(event.target.value)}
            >
              {activeBranches
                .filter((branch) => branch.id !== transferRow.branchId)
                .map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.name}
                  </option>
                ))}
            </Select>
            <Input
              label="Quantity"
              type="number"
              min="0.001"
              step="0.001"
              value={transferQty}
              onChange={(event) => setTransferQty(event.target.value)}
            />
            <Textarea
              label="Note (optional)"
              rows={2}
              value={transferNote}
              onChange={(event) => setTransferNote(event.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
