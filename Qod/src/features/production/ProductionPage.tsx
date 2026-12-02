import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChefHat,
  Flame,
  FlaskConical,
  MinusCircle,
  PackageCheck,
  Send,
  Store,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { Tabs, TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { BatchStatusPill } from '@/components/shared/StatusPills';
import { ProductMedia } from '@/components/shared/ProductMedia';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  BATCH_FLOW,
  advanceBatch,
  createBatch,
  dispatchBatchToShop,
  ingredientAvailability,
  listBatches,
} from '@/services/live/productionService';
import {
  confirmShopHandover,
  issueMaterialsToKitchen,
  listMaterialIssues,
  listShopHandovers,
  shopBakeAtCounter,
  submitReadyForShop,
  withdrawDailyUsage,
} from '@/services/handoverService';
import { listEmployees } from '@/services/live/employeeService';
import { listMovements, stockAt } from '@/services/live/inventoryService';
import type { BatchStatus, LocationId, ProductionBatch, ShopHandover } from '@/types/domain';
import { dayOffset, formatDate, formatDateTime, isToday } from '@/utils/date';
import { quantity } from '@/utils/money';

type TabKey = 'handovers' | 'issues' | 'usage' | 'batches';

export function ProductionPage() {
  const db = useDb();
  const toast = useToast();
  const { t, productName, locationName, batchStatusName } = useI18n();
  const canManage = usePermission('production.manage');
  const canIssue = usePermission('inventory.manage') || canManage;
  const canConfirmHandover = usePermission('handover.confirm');
  const canShopBake = usePermission('shop.bake');

  const [tab, setTab] = useState<TabKey>('handovers');
  const [createOpen, setCreateOpen] = useState(false);
  const [readyModalOpen, setReadyModalOpen] = useState(false);
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [shopBakeOpen, setShopBakeOpen] = useState(false);
  const [linkedIssueId, setLinkedIssueId] = useState<string | undefined>(undefined);
  const [confirming, setConfirming] = useState<ShopHandover | null>(null);
  const [receivedQty, setReceivedQty] = useState('');
  const [varianceNote, setVarianceNote] = useState('');

  const batches = listBatches();
  const batchPagination = useTablePagination(batches, 'prod-batches');
  const handovers = listShopHandovers();
  const materialIssues = listMaterialIssues();
  const products = db.products.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const rawItems = db.inventoryItems.filter((item) => item.kind !== 'finished');
  const employees = listEmployees().filter((employee) => employee.isActive);
  const openOrders = db.orders.filter((order) => ['confirmed', 'in_production'].includes(order.status));

  const pendingHandovers = handovers.filter((h) => h.status === 'ready_for_shop');
  const confirmedHandovers = handovers.filter((h) => h.status === 'confirmed');
  const pendingIssues = materialIssues.filter((m) => m.status === 'sent_to_kitchen');
  const totalVariance = confirmedHandovers.reduce((sum, h) => sum + (h.varianceQty ?? 0), 0);

  const recentUsageMovements = useMemo(
    () =>
      listMovements(100)
        .filter((m) => m.reason === 'production_consumption')
        .slice(0, 15),
    [db],
  );

  // Ready for Shop submission form
  const [handoverDraft, setHandoverDraft] = useState<{
    consumeRecipe: boolean;
    note: string;
    quantities: Record<string, string>;
  }>({
    consumeRecipe: false,
    note: '',
    quantities: {},
  });

  // Store -> Kitchen material issue form
  const [issueLines, setIssueLines] = useState<Array<{ itemId: string; quantity: string }>>([
    { itemId: 'ing_flour', quantity: '' },
    { itemId: 'ing_milk', quantity: '' },
  ]);
  const [issueNote, setIssueNote] = useState('');

  // Shop self-bake form
  const [shopBakeDraft, setShopBakeDraft] = useState({
    productId: products[0]?.id ?? '',
    quantity: '',
    note: '',
  });

  // Daily usage withdrawal form
  const [usageLines, setUsageLines] = useState<Array<{ itemId: string; quantity: string }>>([
    { itemId: 'ing_flour', quantity: '' },
    { itemId: 'ing_milk', quantity: '' },
  ]);
  const [usageNote, setUsageNote] = useState('');

  const [draft, setDraft] = useState<{
    title: string;
    productId: string;
    quantity: string;
    location: LocationId;
    scheduledFor: string;
    assignedEmployeeId: string;
    orderId: string;
    notes: string;
  }>({
    title: '',
    productId: products[0]?.id ?? '',
    quantity: '',
    location: 'home_bakery',
    scheduledFor: dayOffset(0),
    assignedEmployeeId: '',
    orderId: '',
    notes: '',
  });

  const openReadyFromIssue = (issueId?: string) => {
    setLinkedIssueId(issueId);
    setReadyModalOpen(true);
  };

  const submitHandover = async () => {
    try {
      const items = Object.entries(handoverDraft.quantities)
        .map(([productId, val]) => ({ productId, quantity: Number(val) }))
        .filter((entry) => entry.quantity > 0);
      const created = await submitReadyForShop({
        items,
        consumeRecipe: handoverDraft.consumeRecipe,
        materialIssueId: linkedIssueId,
        note: handoverDraft.note,
      });
      toast.success(`${created.length} batch(es) → ${t('prod.status.ready_for_shop')}`);
      setReadyModalOpen(false);
      setLinkedIssueId(undefined);
      setHandoverDraft({ consumeRecipe: false, note: '', quantities: {} });
    } catch (error) {
      toast.error(error);
    }
  };

  const submitIssueToKitchen = () => {
    try {
      const issue = issueMaterialsToKitchen({
        location: 'home_bakery',
        lines: issueLines
          .filter((l) => l.itemId && Number(l.quantity) > 0)
          .map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
        note: issueNote,
      });
      toast.success(`${issue.code} → ${t('prod.issueStatus.sent_to_kitchen')}`);
      setIssueModalOpen(false);
      setIssueLines([
        { itemId: rawItems[0]?.id ?? '', quantity: '' },
        { itemId: rawItems[4]?.id ?? rawItems[1]?.id ?? '', quantity: '' },
      ]);
      setIssueNote('');
    } catch (error) {
      toast.error(error);
    }
  };

  const submitShopBake = () => {
    try {
      shopBakeAtCounter({
        productId: shopBakeDraft.productId,
        quantity: Number(shopBakeDraft.quantity),
        note: shopBakeDraft.note,
      });
      toast.success(t('prod.btn.shopBake'));
      setShopBakeOpen(false);
      setShopBakeDraft((prev) => ({ ...prev, quantity: '', note: '' }));
    } catch (error) {
      toast.error(error);
    }
  };

  const openConfirmModal = (handover: ShopHandover) => {
    setConfirming(handover);
    setReceivedQty(String(handover.producedQty));
    setVarianceNote('');
  };

  const handleConfirmHandover = async () => {
    if (!confirming) return;
    try {
      const updated = await confirmShopHandover(confirming.id, {
        confirmedQty: Number(receivedQty),
        varianceNote,
      });
      toast.success(`${updated.code} — ${t('prod.status.confirmed')}`);
      setConfirming(null);
    } catch (error) {
      toast.error(error);
    }
  };

  const submitDailyUsage = () => {
    try {
      withdrawDailyUsage({
        location: 'home_bakery',
        lines: usageLines
          .filter((l) => l.itemId && Number(l.quantity) > 0)
          .map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
        note: usageNote,
      });
      toast.success(t('prod.usageSubmit'));
      setUsageLines([
        { itemId: rawItems[0]?.id ?? '', quantity: '' },
        { itemId: rawItems[4]?.id ?? rawItems[1]?.id ?? '', quantity: '' },
      ]);
      setUsageNote('');
    } catch (error) {
      toast.error(error);
    }
  };

  const submitBatch = async () => {
    try {
      const recipe = db.recipes.find((entry) => entry.productId === draft.productId);
      await createBatch({
        title: draft.title,
        productId: draft.productId || undefined,
        recipeId: recipe?.id,
        quantity: Number(draft.quantity),
        location: draft.location,
        scheduledFor: draft.scheduledFor || undefined,
        assignedEmployeeId: draft.assignedEmployeeId || undefined,
        orderId: draft.orderId || undefined,
        notes: draft.notes,
      });
      toast.success('Production batch scheduled.');
      setCreateOpen(false);
      setDraft((current) => ({ ...current, title: '', quantity: '', notes: '', orderId: '' }));
    } catch (error) {
      toast.error(error);
    }
  };

  const advance = async (batch: ProductionBatch, next: BatchStatus) => {
    try {
      await advanceBatch(batch.id, next);
      toast.success(`${batch.code} → ${batchStatusName(next)}`);
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('prod.eyebrow')}
        title={t('prod.title')}
        description={t('prod.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {canIssue && (
              <Button variant="outline" onClick={() => setIssueModalOpen(true)}>
                <Truck className="h-4 w-4" />
                {t('prod.btn.issueToKitchen')}
              </Button>
            )}
            {canManage && (
              <Button onClick={() => openReadyFromIssue(undefined)}>
                <Send className="h-4 w-4" />
                {t('prod.btn.readyForShop')}
              </Button>
            )}
            {canShopBake && (
              <Button variant="subtle" onClick={() => setShopBakeOpen(true)}>
                <Store className="h-4 w-4" />
                {t('prod.btn.shopBake')}
              </Button>
            )}
            {canManage && (
              <Button variant="ghost" onClick={() => setCreateOpen(true)}>
                <ChefHat className="h-4 w-4" />
                {t('prod.btn.scheduleBatch')}
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="card px-4 py-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('prod.tab.issues')}
          </p>
          <p className="mt-1 font-display text-2xl text-clay-deep tabular-nums">
            {pendingIssues.length}
          </p>
        </div>
        <div className="card px-4 py-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('prod.pendingConfirmations')}
          </p>
          <p className="mt-1 font-display text-2xl text-clay-deep tabular-nums">
            {pendingHandovers.length}
          </p>
        </div>
        <div className="card px-4 py-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('prod.confirmedToday')}
          </p>
          <p className="mt-1 font-display text-2xl text-forest-deep tabular-nums">
            {confirmedHandovers.length}
          </p>
        </div>
        <div className="card px-4 py-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {t('prod.totalVariance')}
          </p>
          <p className="mt-1 font-display text-2xl text-ink tabular-nums">
            {quantity(totalVariance)} {t('common.units')}
          </p>
        </div>
      </div>

      <Tabs<TabKey>
        items={[
          { key: 'handovers', label: t('prod.tab.handovers'), count: pendingHandovers.length },
          { key: 'issues', label: t('prod.tab.issues'), count: pendingIssues.length },
          { key: 'usage', label: t('prod.tab.usage') },
          { key: 'batches', label: t('prod.tab.batches'), count: batches.length },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'handovers' && (
        <div className="space-y-6">
          {pendingHandovers.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {pendingHandovers.map((handover) => {
                const product = db.products.find((p) => p.id === handover.productId);
                return (
                  <div
                    key={handover.id}
                    className="card flex items-center justify-between gap-4 border-forest/25 bg-forest-wash/40 p-4"
                  >
                    <div className="flex items-center gap-3">
                      {product && (
                        <ProductMedia
                          slug={product.slug}
                          artIndex={product.artIndex}
                          imageUrl={product.imageUrl}
                          name={productName(product)}
                          sizes="56px"
                          className="h-12 w-14 shrink-0 rounded-xl border border-line"
                        />
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-forest-deep">{handover.code}</span>
                          <Pill tone="amber">{t('prod.status.ready_for_shop')}</Pill>
                        </div>
                        <p className="mt-0.5 text-sm font-bold text-ink">
                          {quantity(handover.producedQty)} × {productName(product)}
                        </p>
                        <p className="text-[11px] text-muted">
                          {handover.submittedBy} · {formatDateTime(handover.submittedAt)}
                        </p>
                      </div>
                    </div>
                    {canConfirmHandover && (
                      <Button size="sm" onClick={() => openConfirmModal(handover)}>
                        <PackageCheck className="h-4 w-4" />
                        {t('dash.handover.confirmBtn')}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <TableShell>
            <table className="table-base">
              <thead>
                <tr>
                  <th className="th">#</th>
                  <th className="th">{t('nav.catalogue')}</th>
                  <th className="th text-right">{t('prod.producedQty')}</th>
                  <th className="th text-right">{t('prod.receivedQty')}</th>
                  <th className="th text-right">{t('prod.varianceQty')}</th>
                  <th className="th">{t('common.status')}</th>
                  <th className="th">{t('common.date')}</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody>
                {handovers.map((h) => {
                  const product = db.products.find((p) => p.id === h.productId);
                  return (
                    <tr key={h.id} className="transition-colors hover:bg-paper/45">
                      <td className="td font-semibold text-forest-deep">{h.code}</td>
                      <td className="td text-xs font-medium text-ink">{productName(product)}</td>
                      <td className="td text-right tabular-nums">{quantity(h.producedQty)}</td>
                      <td className="td text-right tabular-nums">
                        {h.confirmedQty !== undefined ? quantity(h.confirmedQty) : '—'}
                      </td>
                      <td className="td text-right tabular-nums">
                        {h.varianceQty !== undefined ? (
                          <span className={h.varianceQty !== 0 ? 'font-semibold text-clay-deep' : 'text-muted'}>
                            {quantity(h.varianceQty)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="td">
                        <Pill tone={h.status === 'confirmed' ? 'green' : 'amber'}>
                          {t(`prod.status.${h.status}`)}
                        </Pill>
                      </td>
                      <td className="td text-xs text-muted">{formatDateTime(h.submittedAt)}</td>
                      <td className="td text-right">
                        {h.status === 'ready_for_shop' && canConfirmHandover && (
                          <Button size="sm" variant="outline" onClick={() => openConfirmModal(h)}>
                            {t('dash.handover.confirmBtn')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        </div>
      )}

      {tab === 'issues' && (
        <div className="space-y-4">
          <TableShell>
            <table className="table-base">
              <thead>
                <tr>
                  <th className="th">#</th>
                  <th className="th">{t('exp.ingredients')}</th>
                  <th className="th">{t('common.status')}</th>
                  <th className="th">{t('common.notes')}</th>
                  <th className="th">{t('common.date')}</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody>
                {materialIssues.map((issue) => (
                  <tr key={issue.id} className="transition-colors hover:bg-paper/45">
                    <td className="td font-semibold text-forest-deep">{issue.code}</td>
                    <td className="td text-xs">
                      {issue.lines
                        .map((l) => {
                          const item = db.inventoryItems.find((i) => i.id === l.itemId);
                          return `${quantity(l.quantity)} ${item?.unit ?? ''} ${item?.name ?? l.itemId}`;
                        })
                        .join(', ')}
                    </td>
                    <td className="td">
                      <Pill tone={issue.status === 'completed' ? 'green' : 'amber'}>
                        {t(`prod.issueStatus.${issue.status}`)}
                      </Pill>
                    </td>
                    <td className="td text-xs text-muted">{issue.note ?? '—'}</td>
                    <td className="td text-xs text-muted">{formatDateTime(issue.issuedAt)}</td>
                    <td className="td text-right">
                      {issue.status === 'sent_to_kitchen' && canManage && (
                        <Button size="sm" onClick={() => openReadyFromIssue(issue.id)}>
                          <Flame className="h-3.5 w-3.5" />
                          {t('prod.btn.readyForShop')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </div>
      )}

      {tab === 'usage' && (
        <div className="grid gap-6 xl:grid-cols-[1.1fr_1.4fr]">
          <section className="card p-5">
            <h2 className="font-display text-lg text-forest-deep">{t('prod.usageTitle')}</h2>
            <p className="mt-1 text-xs text-muted">{t('prod.usageDesc')}</p>

            <div className="mt-4 space-y-2.5">
              {usageLines.map((line, idx) => {
                const item = rawItems.find((i) => i.id === line.itemId);
                const avail = line.itemId ? stockAt(line.itemId, 'home_bakery') : 0;
                return (
                  <div key={idx} className="grid grid-cols-12 items-start gap-2">
                    <div className="col-span-7">
                      <Select
                        aria-label={`Ingredient ${idx + 1}`}
                        value={line.itemId}
                        onChange={(e) =>
                          setUsageLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, itemId: e.target.value } : row)),
                          )
                        }
                      >
                        {rawItems.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.name} ({entry.unit})
                          </option>
                        ))}
                      </Select>
                      {item && (
                        <p className="mt-1 text-[10px] text-muted tabular-nums">
                          {quantity(avail)} {item.unit} available
                        </p>
                      )}
                    </div>
                    <div className="col-span-4">
                      <Input
                        inputMode="decimal"
                        placeholder={item ? `Qty (${item.unit})` : 'Qty'}
                        value={line.quantity}
                        onChange={(e) =>
                          setUsageLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)),
                          )
                        }
                      />
                    </div>
                    <div className="col-span-1 flex justify-end pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setUsageLines((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                          )
                        }
                      >
                        ×
                      </Button>
                    </div>
                  </div>
                );
              })}

              <Button
                size="sm"
                variant="subtle"
                onClick={() =>
                  setUsageLines((prev) => [...prev, { itemId: rawItems[0]?.id ?? '', quantity: '' }])
                }
              >
                + {t('common.add')}
              </Button>

              <Field label={t('common.notes')} htmlFor="usage-note">
                <Input
                  id="usage-note"
                  value={usageNote}
                  onChange={(e) => setUsageNote(e.target.value)}
                  placeholder="Morning dough & custard prep..."
                />
              </Field>

              <Button className="w-full" onClick={submitDailyUsage} disabled={!canIssue}>
                <MinusCircle className="h-4 w-4" />
                {t('prod.usageSubmit')}
              </Button>
            </div>
          </section>

          <section>
            <h3 className="mb-3 font-display text-lg text-forest-deep">
              {t('inv.tab.movements')} ({t('reason.production_consumption')})
            </h3>
            <TableShell>
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="th">{t('common.date')}</th>
                    <th className="th">{t('common.items')}</th>
                    <th className="th text-right">{t('common.quantity')}</th>
                    <th className="th">{t('common.notes')}</th>
                  </tr>
                </thead>
                <tbody>
                  {recentUsageMovements.map((mv) => {
                    const item = db.inventoryItems.find((i) => i.id === mv.itemId);
                    return (
                      <tr key={mv.id} className="hover:bg-paper/45">
                        <td className="td whitespace-nowrap text-xs">{formatDateTime(mv.createdAt)}</td>
                        <td className="td text-xs font-medium text-ink">{item?.name ?? '—'}</td>
                        <td className="td text-right text-xs font-semibold text-[#8d2f24] tabular-nums">
                          {quantity(mv.quantityDelta)} {item?.unit}
                        </td>
                        <td className="td text-xs text-muted">{mv.note ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableShell>
          </section>
        </div>
      )}

      {tab === 'batches' && (
        <TableShell>
          <table className="table-base">
            <thead>
              <tr>
                <th className="th">#</th>
                <th className="th">{t('nav.catalogue')}</th>
                <th className="th">{t('common.location')}</th>
                <th className="th">{t('common.date')}</th>
                <th className="th">{t('common.status')}</th>
                <th className="th">{t('inv.title')}</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {batchPagination.paginatedRows.map((batch) => {
                const product = db.products.find((entry) => entry.id === batch.productId);
                const availability = ingredientAvailability(batch);
                const shortages = availability.filter((entry) => entry.short);
                const next = BATCH_FLOW[batch.status];
                return (
                  <tr key={batch.id} className="transition-colors hover:bg-paper/45">
                    <td className="td">
                      <p className="font-medium text-ink">{batch.code}</p>
                      <p className="text-[11px] text-muted">{batch.title}</p>
                    </td>
                    <td className="td text-xs">
                      <div className="flex items-center gap-2.5">
                        {product && (
                          <ProductMedia
                            slug={product.slug}
                            artIndex={product.artIndex}
                            imageUrl={product.imageUrl}
                            name={productName(product)}
                            sizes="40px"
                            className="h-8 w-10 shrink-0 rounded-md border border-line"
                          />
                        )}
                        <div>
                          <span>{product ? productName(product) : batch.title}</span>
                          <span className="block text-muted tabular-nums">
                            {quantity(batch.quantity)} {t('common.units')}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="td text-xs">{locationName(batch.location)}</td>
                    <td className="td text-xs">
                      {batch.scheduledFor ? formatDate(batch.scheduledFor) : '—'}
                      {batch.scheduledFor && isToday(batch.scheduledFor) && (
                        <span className="ml-1 text-[10px] font-semibold uppercase tracking-wide text-clay">
                          {t('common.today')}
                        </span>
                      )}
                    </td>
                    <td className="td">
                      <BatchStatusPill status={batch.status} />
                    </td>
                    <td className="td text-xs">
                      {availability.length === 0 ? (
                        <span className="text-muted">—</span>
                      ) : shortages.length ? (
                        <span className="inline-flex items-center gap-1 text-[#8d2f24]">
                          <AlertTriangle className="h-3 w-3" /> {shortages.length}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-forest">
                          <FlaskConical className="h-3 w-3" /> {t('inv.status.ok')}
                        </span>
                      )}
                    </td>
                    <td className="td text-right">
                      {canManage && (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {next
                            .filter((status) => status !== 'cancelled')
                            .map((status) => (
                              <Button
                                key={status}
                                size="sm"
                                variant={status === 'completed' ? 'primary' : 'outline'}
                                onClick={() => void advance(batch, status)}
                              >
                                {batchStatusName(status)}
                              </Button>
                            ))}
                          {(batch.status === 'completed' || batch.status === 'ready') &&
                            (!batch.handoverStatus || batch.handoverStatus === 'in_kitchen') && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => void dispatchBatchToShop(batch.id)}
                              >
                                <Send className="h-3 w-3" /> Dispatch to Shop
                              </Button>
                            )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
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
      )}

      {/* Store -> Kitchen Ingredient Issue Modal */}
      <Modal
        open={issueModalOpen}
        onClose={() => setIssueModalOpen(false)}
        title={t('prod.issueTitle')}
        description={t('prod.issueDesc')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setIssueModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitIssueToKitchen}>
              <Truck className="h-4 w-4" />
              {t('prod.btn.issueToKitchen')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {issueLines.map((line, idx) => {
            const item = rawItems.find((i) => i.id === line.itemId);
            const avail = line.itemId ? stockAt(line.itemId, 'home_bakery') : 0;
            return (
              <div key={idx} className="grid grid-cols-12 items-start gap-2">
                <div className="col-span-7">
                  <Select
                    value={line.itemId}
                    onChange={(e) =>
                      setIssueLines((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, itemId: e.target.value } : row)),
                      )
                    }
                  >
                    {rawItems.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name} ({entry.unit})
                      </option>
                    ))}
                  </Select>
                  {item && (
                    <p className="mt-1 text-[10px] text-muted tabular-nums">
                      {quantity(avail)} {item.unit} in Store
                    </p>
                  )}
                </div>
                <div className="col-span-4">
                  <Input
                    inputMode="decimal"
                    placeholder={item ? `Qty (${item.unit})` : 'Qty'}
                    value={line.quantity}
                    onChange={(e) =>
                      setIssueLines((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)),
                      )
                    }
                  />
                </div>
                <div className="col-span-1 flex justify-end pt-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setIssueLines((prev) =>
                        prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                      )
                    }
                  >
                    ×
                  </Button>
                </div>
              </div>
            );
          })}
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              setIssueLines((prev) => [...prev, { itemId: rawItems[0]?.id ?? '', quantity: '' }])
            }
          >
            + {t('common.add')}
          </Button>
          <Field label={t('common.notes')} htmlFor="issue-note">
            <Input
              id="issue-note"
              value={issueNote}
              onChange={(e) => setIssueNote(e.target.value)}
              placeholder="Morning bake stock run..."
            />
          </Field>
        </div>
      </Modal>

      {/* Shop Self-Cook Modal */}
      <Modal
        open={shopBakeOpen}
        onClose={() => setShopBakeOpen(false)}
        title={t('prod.shopBakeTitle')}
        description={t('prod.shopBakeDesc')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShopBakeOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitShopBake}>
              <Store className="h-4 w-4" />
              {t('prod.btn.shopBake')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label={t('nav.catalogue')} htmlFor="shop-bake-prod">
            <Select
              id="shop-bake-prod"
              value={shopBakeDraft.productId}
              onChange={(e) => setShopBakeDraft((p) => ({ ...p, productId: e.target.value }))}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {productName(p)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.quantity')} htmlFor="shop-bake-qty">
            <Input
              id="shop-bake-qty"
              inputMode="decimal"
              value={shopBakeDraft.quantity}
              onChange={(e) => setShopBakeDraft((p) => ({ ...p, quantity: e.target.value }))}
            />
          </Field>
          <Field label={t('common.notes')} htmlFor="shop-bake-note">
            <Input
              id="shop-bake-note"
              value={shopBakeDraft.note}
              onChange={(e) => setShopBakeDraft((p) => ({ ...p, note: e.target.value }))}
            />
          </Field>
        </div>
      </Modal>

      {/* Submit Ready for Shop Modal */}
      <Modal
        open={readyModalOpen}
        onClose={() => {
          setReadyModalOpen(false);
          setLinkedIssueId(undefined);
        }}
        title={t('prod.submitHandoverTitle')}
        description={t('prod.submitHandoverDesc')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setReadyModalOpen(false);
                setLinkedIssueId(undefined);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitHandover()}>
              <Send className="h-4 w-4" />
              {t('prod.btn.readyForShop')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {products.map((product) => (
            <div
              key={product.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2"
            >
              <div className="flex items-center gap-2.5">
                <ProductMedia
                  slug={product.slug}
                  artIndex={product.artIndex}
                  imageUrl={product.imageUrl}
                  name={productName(product)}
                  sizes="40px"
                  className="h-9 w-11 shrink-0 rounded-lg border border-line"
                />
                <span className="text-sm font-medium text-ink">{productName(product)}</span>
              </div>
              <Input
                className="w-24 text-right"
                inputMode="decimal"
                placeholder="0"
                value={handoverDraft.quantities[product.id] ?? ''}
                onChange={(e) =>
                  setHandoverDraft((prev) => ({
                    ...prev,
                    quantities: { ...prev.quantities, [product.id]: e.target.value },
                  }))
                }
              />
            </div>
          ))}

          {!linkedIssueId && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-paper/70 px-3 py-2.5 text-xs font-medium text-ink-soft">
              <input
                type="checkbox"
                checked={handoverDraft.consumeRecipe}
                onChange={(e) =>
                  setHandoverDraft((prev) => ({ ...prev, consumeRecipe: e.target.checked }))
                }
                className="h-4 w-4 rounded border-line text-forest"
              />
              <span>Deduct recipe ingredients automatically from Kitchen store</span>
            </label>
          )}

          <Field label={t('common.notes')} htmlFor="handover-note">
            <Input
              id="handover-note"
              value={handoverDraft.note}
              onChange={(e) => setHandoverDraft((prev) => ({ ...prev, note: e.target.value }))}
            />
          </Field>
        </div>
      </Modal>

      {/* Confirm Shop Receipt Modal */}
      <Modal
        open={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        title={confirming ? t('prod.confirmModalTitle', { code: confirming.code }) : ''}
        description={t('prod.confirmModalDesc')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void handleConfirmHandover()}>
              <PackageCheck className="h-4 w-4" />
              {t('prod.confirmSubmit')}
            </Button>
          </div>
        }
      >
        {confirming && (
          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-paper/60 px-3.5 py-2.5 text-xs">
              <p className="text-muted">{t('prod.producedQty')}</p>
              <p className="mt-0.5 text-base font-bold text-forest-deep tabular-nums">
                {quantity(confirming.producedQty)} ×{' '}
                {productName(db.products.find((p) => p.id === confirming.productId))}
              </p>
            </div>
            <Field label={t('prod.receivedQty')} htmlFor="prod-confirm-qty">
              <Input
                id="prod-confirm-qty"
                inputMode="decimal"
                value={receivedQty}
                onChange={(e) => setReceivedQty(e.target.value)}
              />
            </Field>
            {Number(receivedQty) !== confirming.producedQty && Number.isFinite(Number(receivedQty)) && (
              <div className="rounded-xl border border-[#ead7ad] bg-[#f7edd7]/60 px-3 py-2 text-xs text-[#7a5a17]">
                {t('prod.varianceQty')}:{' '}
                <span className="font-bold tabular-nums">
                  {quantity(confirming.producedQty - Number(receivedQty))}
                </span>
              </div>
            )}
            <Field label={t('prod.varianceNote')} htmlFor="prod-confirm-note">
              <Input
                id="prod-confirm-note"
                value={varianceNote}
                onChange={(e) => setVarianceNote(e.target.value)}
              />
            </Field>
          </div>
        )}
      </Modal>

      {/* Schedule Batch Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('prod.btn.scheduleBatch')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitBatch()}>{t('prod.btn.scheduleBatch')}</Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('nav.catalogue')} htmlFor="batch-product" className="sm:col-span-2">
            <Select
              id="batch-product"
              value={draft.productId}
              onChange={(e) => setDraft((current) => ({ ...current, productId: e.target.value }))}
            >
              <option value="">Custom production</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {productName(product)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title" htmlFor="batch-title">
            <Input
              id="batch-title"
              value={draft.title}
              onChange={(e) => setDraft((current) => ({ ...current, title: e.target.value }))}
            />
          </Field>
          <Field label={t('common.quantity')} htmlFor="batch-qty">
            <Input
              id="batch-qty"
              inputMode="decimal"
              value={draft.quantity}
              onChange={(e) => setDraft((current) => ({ ...current, quantity: e.target.value }))}
            />
          </Field>
          <Field label={t('common.location')} htmlFor="batch-location">
            <Select
              id="batch-location"
              value={draft.location}
              onChange={(e) =>
                setDraft((current) => ({ ...current, location: e.target.value as LocationId }))
              }
            >
              {db.settings.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {locationName(loc.id)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.date')} htmlFor="batch-date">
            <Input
              id="batch-date"
              type="date"
              value={draft.scheduledFor}
              onChange={(e) => setDraft((current) => ({ ...current, scheduledFor: e.target.value }))}
            />
          </Field>
          <Field label="Assigned" htmlFor="batch-employee">
            <Select
              id="batch-employee"
              value={draft.assignedEmployeeId}
              onChange={(e) =>
                setDraft((current) => ({ ...current, assignedEmployeeId: e.target.value }))
              }
            >
              <option value="">—</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('nav.orders')} htmlFor="batch-order">
            <Select
              id="batch-order"
              value={draft.orderId}
              onChange={(e) => setDraft((current) => ({ ...current, orderId: e.target.value }))}
            >
              <option value="">—</option>
              {openOrders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.notes')} htmlFor="batch-notes" className="sm:col-span-2">
            <Textarea
              id="batch-notes"
              value={draft.notes}
              onChange={(e) => setDraft((current) => ({ ...current, notes: e.target.value }))}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
