import { useMemo, useRef, useState } from 'react';
import { Clock, History, ImagePlus, PencilLine, Plus, Search, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { ProductMedia } from '@/components/shared/ProductMedia';
import { Money } from '@/components/shared/Money';
import { useDb, usePermission } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import {
  createProduct,
  listProductPriceHistory,
  updateProduct,
} from '@/services/live/catalogService';
import type { Product, ProductCategory } from '@/types/domain';
import { formatDateTime } from '@/utils/date';
import { parseMoneyToCents } from '@/utils/money';

const CATEGORIES: Array<{ value: ProductCategory; label: string }> = [
  { value: 'cakes', label: 'Cakes' },
  { value: 'pastries', label: 'Pastries' },
  { value: 'beverages', label: 'Beverages' },
  { value: 'custom', label: 'Custom Cakes' },
  { value: 'other', label: 'Other' },
];

async function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const raw = String(reader.result ?? '');
      const img = new Image();
      img.onerror = () => resolve(raw);
      img.onload = () => {
        const maxSide = 720;
        const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * ratio));
        canvas.height = Math.max(1, Math.round(img.height * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
}

function ProductImageField({
  value,
  fallbackSlug,
  fallbackArtIndex,
  onChange,
  onError,
}: {
  value: string;
  fallbackSlug?: string;
  fallbackArtIndex: number;
  onChange: (next: string) => void;
  onError: (err: unknown) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError(new Error('Please select a valid image file (PNG, JPG, WebP).'));
      return;
    }
    try {
      const dataUrl = await readImageAsDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      onError(err);
    }
  };

  return (
    <Field label="Product Image (Upload or URL)">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper/50 p-3">
        <ProductMedia
          slug={fallbackSlug}
          artIndex={fallbackArtIndex}
          imageUrl={value || undefined}
          sizes="80px"
          className="h-16 w-20 shrink-0 rounded-lg border border-line bg-cream"
        />
        <div className="min-w-[180px] flex-1 space-y-2">
          <Input
            value={value.startsWith('data:') ? '' : value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              value.startsWith('data:')
                ? 'Uploaded image attached'
                : 'Paste image URL (https://... or /images/...)'
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleFile(e)}
              className="hidden"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => inputRef.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5" /> Upload photo
            </Button>
            {value && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onChange('')}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </Button>
            )}
          </div>
        </div>
      </div>
    </Field>
  );
}

export function ProductsPage() {
  const db = useDb();
  const toast = useToast();
  const { t, money, productName, productTagline } = useI18n();
  const canManage = usePermission('products.manage');

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = useState<'sortOrder' | 'name' | 'priceAsc' | 'priceDesc'>('sortOrder');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    category: 'cakes' as ProductCategory,
    unit: 'piece',
    tagline: '',
    description: '',
    imageUrl: '',
    price: '',
    prepMinutes: '30',
    isPublished: true,
    isAvailable: true,
  });

  const [editing, setEditing] = useState<Product | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    category: 'cakes' as ProductCategory,
    unit: 'piece',
    tagline: '',
    description: '',
    imageUrl: '',
    price: '',
    prepMinutes: '30',
    priceChangeReason: '',
  });
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = db.products.filter((product) => {
      if (categoryFilter !== 'all' && (product.category ?? 'cakes') !== categoryFilter) {
        return false;
      }
      const active = product.isActive !== false;
      if (statusFilter === 'active' && !active) return false;
      if (statusFilter === 'inactive' && active) return false;
      if (!needle) return true;
      return (
        product.name.toLowerCase().includes(needle) ||
        product.tagline.toLowerCase().includes(needle) ||
        product.slug.toLowerCase().includes(needle)
      );
    });
    return list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'priceAsc') return a.priceCents - b.priceCents;
      if (sortBy === 'priceDesc') return b.priceCents - a.priceCents;
      return a.sortOrder - b.sortOrder;
    });
  }, [db.products, query, categoryFilter, statusFilter, sortBy]);

  const pagination = useTablePagination(
    filteredProducts,
    `${query}|${categoryFilter}|${statusFilter}|${sortBy}`,
  );

  const openEdit = (product: Product) => {
    setEditing(product);
    setEditForm({
      name: product.name,
      category: product.category ?? 'cakes',
      unit: product.unit ?? 'piece',
      tagline: product.tagline,
      description: product.description,
      imageUrl: product.imageUrl ?? '',
      price: (product.priceCents / 100).toString(),
      prepMinutes: String(product.prepMinutes ?? 30),
      priceChangeReason: '',
    });
  };

  const submitCreate = async () => {
    try {
      const priceCents = parseMoneyToCents(createForm.price);
      await createProduct({
        name: createForm.name,
        category: createForm.category,
        unit: createForm.unit,
        tagline: createForm.tagline,
        description: createForm.description,
        imageUrl: createForm.imageUrl,
        priceCents,
        prepMinutes: Number(createForm.prepMinutes) || 30,
        isPublished: createForm.isPublished,
        isAvailable: createForm.isAvailable,
      });
      toast.success('Product added to catalogue.');
      setCreateOpen(false);
      setCreateForm({
        name: '',
        category: 'cakes',
        unit: 'piece',
        tagline: '',
        description: '',
        imageUrl: '',
        price: '',
        prepMinutes: '30',
        isPublished: true,
        isAvailable: true,
      });
    } catch (error) {
      toast.error(error);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await updateProduct(editing.id, {
        name: editForm.name,
        category: editForm.category,
        unit: editForm.unit,
        tagline: editForm.tagline,
        description: editForm.description,
        imageUrl: editForm.imageUrl,
        priceCents: parseMoneyToCents(editForm.price),
        prepMinutes: Number(editForm.prepMinutes) || 30,
        priceChangeReason: editForm.priceChangeReason,
      });
      toast.success(`${productName(editing)} updated.`);
      setEditing(null);
    } catch (error) {
      toast.error(error);
    }
  };

  const toggle = async (
    product: Product,
    key: 'isActive' | 'isPublished' | 'isAvailable',
  ) => {
    try {
      const current = key === 'isActive' ? product.isActive !== false : product[key];
      await updateProduct(product.id, { [key]: !current });
      toast.success(`${productName(product)} updated.`);
    } catch (error) {
      toast.error(error);
    }
  };

  const historyRows = historyProduct ? listProductPriceHistory(historyProduct.id) : [];

  return (
    <div>
      <PageHeader
        eyebrow={t('cat.eyebrow')}
        title={t('cat.title')}
        description={
          canManage
            ? t('cat.subtitle')
            : 'Read-only product catalogue and selling prices for Shop Counter.'
        }
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New product
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input
            className="pl-9"
            placeholder="Search products..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | ProductCategory)}
          className="w-40"
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
          className="w-36"
        >
          <option value="all">All statuses</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive</option>
        </Select>
        <Select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="w-44"
        >
          <option value="sortOrder">Default order</option>
          <option value="name">Name (A–Z)</option>
          <option value="priceAsc">Price (Low–High)</option>
          <option value="priceDesc">Price (High–Low)</option>
        </Select>
      </div>

      <TableShell>
        <table className="table-base">
          <thead>
            <tr>
              <th className="th">{t('nav.catalogue')}</th>
              <th className="th">Category</th>
              <th className="th">Unit</th>
              <th className="th text-right">{t('cat.prepMinutes')}</th>
              <th className="th text-right">{t('common.total')}</th>
              <th className="th text-center">Active</th>
              <th className="th text-center">{t('cat.published')}</th>
              <th className="th text-center">{t('cat.available')}</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {pagination.paginatedRows.map((product) => {
              const active = product.isActive !== false;
              return (
                <tr key={product.id} className="transition-colors hover:bg-paper/45">
                  <td className="td">
                    <div className="flex items-center gap-3">
                      <ProductMedia
                        slug={product.slug}
                        artIndex={product.artIndex}
                        imageUrl={product.imageUrl}
                        name={productName(product)}
                        sizes="72px"
                        className="h-12 w-16 shrink-0 rounded-lg border border-line"
                      />
                      <div>
                        <p className="font-semibold text-ink">{productName(product)}</p>
                        <p className="max-w-xs truncate text-[11px] text-muted">
                          {productTagline(product)}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="td capitalize text-xs text-muted">
                    {product.category ?? 'cakes'}
                  </td>
                  <td className="td text-xs text-muted">{product.unit ?? 'piece'}</td>
                  <td className="td text-right tabular-nums text-xs text-ink">
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2 py-0.5 font-medium">
                      <Clock className="h-3 w-3 text-forest" />
                      {product.prepMinutes ?? 30} min
                    </span>
                  </td>
                  <td className="td text-right font-semibold tabular-nums">
                    <Money cents={product.priceCents} />
                  </td>
                  <td className="td text-center">
                    {canManage ? (
                      <button type="button" onClick={() => void toggle(product, 'isActive')}>
                        <Pill tone={active ? 'green' : 'neutral'}>
                          {active ? 'Active' : 'Inactive'}
                        </Pill>
                      </button>
                    ) : (
                      <Pill tone={active ? 'green' : 'neutral'}>
                        {active ? 'Active' : 'Inactive'}
                      </Pill>
                    )}
                  </td>
                  <td className="td text-center">
                    {canManage ? (
                      <button type="button" onClick={() => void toggle(product, 'isPublished')}>
                        <Pill tone={product.isPublished ? 'green' : 'neutral'}>
                          {product.isPublished ? t('cat.published') : t('cat.hidden')}
                        </Pill>
                      </button>
                    ) : (
                      <Pill tone={product.isPublished ? 'green' : 'neutral'}>
                        {product.isPublished ? t('cat.published') : t('cat.hidden')}
                      </Pill>
                    )}
                  </td>
                  <td className="td text-center">
                    {canManage ? (
                      <button type="button" onClick={() => void toggle(product, 'isAvailable')}>
                        <Pill tone={product.isAvailable ? 'green' : 'clay'}>
                          {product.isAvailable ? t('cat.available') : t('cat.unavailable')}
                        </Pill>
                      </button>
                    ) : (
                      <Pill tone={product.isAvailable ? 'green' : 'clay'}>
                        {product.isAvailable ? t('cat.available') : t('cat.unavailable')}
                      </Pill>
                    )}
                  </td>
                  <td className="td text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setHistoryProduct(product)}
                        title="Price history"
                      >
                        <History className="h-3.5 w-3.5" />
                      </Button>
                      {canManage && (
                        <Button size="sm" variant="outline" onClick={() => openEdit(product)}>
                          <PencilLine className="h-3.5 w-3.5" /> {t('cat.edit')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <PaginationBar
          page={pagination.page}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </TableShell>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create new product">
        <div className="space-y-4">
          <Field label="Product name">
            <Input
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              placeholder="e.g. Black Forest Gateau"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <Select
                value={createForm.category}
                onChange={(e) =>
                  setCreateForm({ ...createForm, category: e.target.value as ProductCategory })
                }
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Unit">
              <Input
                value={createForm.unit}
                onChange={(e) => setCreateForm({ ...createForm, unit: e.target.value })}
                placeholder="piece / box / kg"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Selling Price (ETB)">
              <Input
                type="number"
                min="1"
                value={createForm.price}
                onChange={(e) => setCreateForm({ ...createForm, price: e.target.value })}
              />
            </Field>
            <Field label="Prep Time (minutes)">
              <Input
                type="number"
                min="1"
                value={createForm.prepMinutes}
                onChange={(e) => setCreateForm({ ...createForm, prepMinutes: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Tagline">
            <Input
              value={createForm.tagline}
              onChange={(e) => setCreateForm({ ...createForm, tagline: e.target.value })}
            />
          </Field>
          <Field label="Description">
            <Textarea
              rows={2}
              value={createForm.description}
              onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
            />
          </Field>
          <ProductImageField
            value={createForm.imageUrl}
            fallbackArtIndex={db.products.length % 7}
            onChange={(imageUrl) => setCreateForm({ ...createForm, imageUrl })}
            onError={toast.error}
          />
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitCreate()}>Create product</Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `${t('cat.edit')} ${productName(editing)}` : 'Edit product'}
      >
        <div className="space-y-4">
          <Field label="Product name">
            <Input
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <Select
                value={editForm.category}
                onChange={(e) =>
                  setEditForm({ ...editForm, category: e.target.value as ProductCategory })
                }
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Unit">
              <Input
                value={editForm.unit}
                onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`${t('common.total')} (${db.settings.currency})`}>
              <Input
                type="number"
                value={editForm.price}
                onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
              />
            </Field>
            <Field label={t('cat.prepMinutes')}>
              <Input
                type="number"
                min="1"
                max="1440"
                value={editForm.prepMinutes}
                onChange={(e) => setEditForm({ ...editForm, prepMinutes: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Price change note (if updating price)">
            <Input
              value={editForm.priceChangeReason}
              onChange={(e) => setEditForm({ ...editForm, priceChangeReason: e.target.value })}
              placeholder="e.g. Butter cost increase"
            />
          </Field>
          <Field label="Tagline">
            <Input
              value={editForm.tagline}
              onChange={(e) => setEditForm({ ...editForm, tagline: e.target.value })}
            />
          </Field>
          <Field label="Description">
            <Textarea
              rows={3}
              value={editForm.description}
              onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
            />
          </Field>
          <ProductImageField
            value={editForm.imageUrl}
            fallbackSlug={editing?.slug}
            fallbackArtIndex={editing?.artIndex ?? 0}
            onChange={(imageUrl) => setEditForm({ ...editForm, imageUrl })}
            onError={toast.error}
          />
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void saveEdit()}>{t('common.save')}</Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(historyProduct)}
        onClose={() => setHistoryProduct(null)}
        title={
          historyProduct
            ? `Price History · ${productName(historyProduct)}`
            : 'Price History'
        }
      >
        {historyRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            No price changes recorded yet for this product.
          </p>
        ) : (
          <div className="space-y-2">
            {historyRows.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between rounded-xl border border-line bg-paper px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-ink">
                    {money(entry.oldPriceCents)} → {money(entry.newPriceCents)}
                  </p>
                  <p className="text-muted">
                    {entry.reason || 'Updated'} · {entry.changedBy}
                  </p>
                </div>
                <span className="text-[11px] text-muted">{formatDateTime(entry.changedAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
