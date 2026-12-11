import { useState } from 'react';
import { Edit3, Eye, EyeOff, History, Plus } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Modal, Select, Switch, Textarea, useToast } from '@/components/ui';
import { ProductArt } from '@/components/shared/ProductArt';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { Product } from '@/types';

interface ProductDraft {
  name: string;
  nameAm: string;
  description: string;
  price: string;
  prepMinutes: string;
  category: Product['category'];
  available: boolean;
  visibleOnWebsite: boolean;
}

const emptyDraft: ProductDraft = {
  name: '',
  nameAm: '',
  description: '',
  price: '900',
  prepMinutes: '45',
  category: 'custard',
  available: true,
  visibleOnWebsite: true,
};

export function ProductsManagePage() {
  const { products, priceHistory, productCategories, productsLoading, productsError, reloadProducts, availableProductStock, createProduct, updateProduct, deleteProduct } =
    useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatEtb, productName } = useI18n();
  const toast = useToast();

  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);

  const canManage = hasPermission('catalogue.manage');

  const openCreate = () => {
    setEditing(null);
    setDraft(emptyDraft);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setDraft({
      name: p.name,
      nameAm: p.nameAm ?? '',
      description: p.description,
      price: String(p.price),
      prepMinutes: String(p.prepMinutes ?? 45),
      category: p.category,
      available: p.available,
      visibleOnWebsite: p.visibleOnWebsite,
    });
    setModalOpen(true);
  };

  const saveProduct = async () => {
    const price = Number(draft.price);
    const prepMinutes = Number(draft.prepMinutes);
    if (!draft.name.trim() || !Number.isFinite(price) || price <= 0) {
      toast.push('Product name and positive selling price are required.', 'error');
      return;
    }

    if (editing) {
      await updateProduct(editing.id, {
        name: draft.name.trim(),
        nameAm: draft.nameAm.trim() || draft.name.trim(),
        description: draft.description.trim(),
        price,
        prepMinutes: Number.isFinite(prepMinutes) ? prepMinutes : 45,
        category: draft.category,
        available: draft.available,
        visibleOnWebsite: draft.visibleOnWebsite,
      });
    } else {
      await createProduct({
        name: draft.name.trim(),
        nameAm: draft.nameAm.trim() || draft.name.trim(),
        description: draft.description.trim() || 'Freshly baked House patisserie.',
        price,
        costPerUnit: 0,
        prepMinutes: Number.isFinite(prepMinutes) ? prepMinutes : 45,
        category: draft.category,
        available: draft.available,
        visibleOnWebsite: draft.visibleOnWebsite,
      });
    }
    setModalOpen(false);
    toast.push(`${draft.name.trim()} ${editing ? 'updated' : 'added to catalogue'}`, 'success');
  };

  const saveProductSafely = async () => {
    try {
      await saveProduct();
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Catalog update failed.', 'error');
    }
  };

  const updateProductSafely = async (id: string, patch: Partial<Product>, success: string) => {
    try {
      await updateProduct(id, patch);
      toast.push(success, 'success');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Catalog update failed.', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('products.title')}
        subtitle={t('products.subtitle')}
        actions={
          canManage && (
            <Button icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
              {t('products.addProduct')}
            </Button>
          )
        }
      />
      {productsError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{productsError} <Button size="sm" variant="outline" onClick={() => void reloadProducts()}>Retry</Button></div>}

      {productsLoading ? <p className="py-10 text-center text-sm text-charcoal-muted">Loading catalog…</p> : products.length === 0 && !productsError ? <p className="py-10 text-center text-sm text-charcoal-muted">No products are available in the catalog.</p> : null}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {products.map((p) => {
          const homeStock = availableProductStock(p.id, 'home_bakery');
          const cafeStock = availableProductStock(p.id, 'cafe');

          return (
            <Card key={p.id} className="overflow-hidden flex flex-col">
              <div className="h-44 w-full shrink-0 overflow-hidden bg-beige-100">
                <ProductArt product={p} className="h-full w-full" />
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-charcoal">
                      {productName(p)}
                    </h3>
                    <Badge tone={p.available ? 'success' : 'danger'} dot>
                      {p.available ? 'Available' : 'Sold out'}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-sm text-charcoal-muted line-clamp-2">
                    {p.description}
                  </p>

                  <div className="rounded-lg bg-beige-100/80 px-3.5 py-2.5 mt-4 flex items-center justify-between">
                    <span className="text-xs text-charcoal-muted">Price</span>
                    <span className="font-semibold text-sm text-charcoal">
                      {formatEtb(p.price)}
                    </span>
                  </div>

                  <p className="mt-3 text-xs text-charcoal-muted">
                    {p.prepMinutes ?? 45}m prep ·{' '}
                    {p.visibleOnWebsite ? 'Shown on website' : 'Hidden on website'}
                  </p>
                  <p className="mt-1 text-[11px] text-charcoal-soft">
                    {t('location.home_bakery')}: {homeStock} · {t('location.cafe')}: {cafeStock}
                  </p>
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-beige-100">
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<Edit3 className="w-3.5 h-3.5" />}
                      onClick={() => openEdit(p)}
                    >
                      {t('action.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        void updateProductSafely(p.id, { available: !p.available },
                          `${productName(p)} marked ${!p.available ? 'available' : 'sold out'}`,
                        );
                      }}
                    >
                      {p.available ? 'Mark sold out' : 'Mark available'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={
                        p.visibleOnWebsite ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )
                      }
                      onClick={() => {
                        void updateProductSafely(p.id, { visibleOnWebsite: !p.visibleOnWebsite },
                          `${productName(p)} ${!p.visibleOnWebsite ? 'visible' : 'hidden'} on website`,
                        );
                      }}
                    >
                      {p.visibleOnWebsite ? 'Hide' : 'Show'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void deleteProduct(p.id).then(() => toast.push(`${productName(p)} deactivated`, 'success')).catch((error) => toast.push(error instanceof Error ? error.message : 'Could not deactivate product.', 'error'))}>Deactivate</Button>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {priceHistory.length > 0 && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader
            title={t('products.priceHistory')}
            action={<History className="w-4 h-4 text-charcoal-muted" />}
          />
          <div className="divide-y divide-beige-100">
            {priceHistory.slice(0, 10).map((entry) => (
              <div key={entry.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <strong className="text-charcoal">{entry.productName}</strong> changed from{' '}
                  <span className="text-charcoal-muted">{formatEtb(entry.oldPrice)}</span> to{' '}
                  <span className="font-semibold text-green-800">{formatEtb(entry.newPrice)}</span>
                </span>
                <span className="text-xs text-charcoal-muted">
                  {entry.changedBy} · {dateTimeLabel(entry.changedAt)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t('products.editProduct') : t('products.addProduct')}
        subtitle="Changes are saved to the catalog and then reflected in the product list."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={() => void saveProductSafely()}>{editing ? t('action.save') : t('action.create')}</Button>
          </>
        }
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label="Product Name (EN)"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <Input
            label="Product Name (አማርኛ)"
            value={draft.nameAm}
            onChange={(e) => setDraft({ ...draft, nameAm: e.target.value })}
          />
          <Input
            label={`Selling Price (${t('currency.code')})`}
            type="number"
            min="1"
            value={draft.price}
            onChange={(e) => setDraft({ ...draft, price: e.target.value })}
          />
          <Select
            label="Category"
            value={draft.category}
            onChange={(e) => setDraft({ ...draft, category: e.target.value as Product['category'] })}
          >
            {productCategories.map((category) => <option key={category.id} value={category.slug}>{category.name}</option>)}
          </Select>
          <Input
            label={`Prep SLA (${t('pos.prepTime')})`}
            type="number"
            min="5"
            value={draft.prepMinutes}
            onChange={(e) => setDraft({ ...draft, prepMinutes: e.target.value })}
          />
          <div className="sm:col-span-2">
            <Textarea
              label="Description"
              rows={3}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          <div className="flex items-center gap-3">
            <Switch
              checked={draft.available}
              onChange={(checked) => setDraft({ ...draft, available: checked })}
              label="Available for sale"
            />
          </div>
          <div className="flex items-center gap-3">
            <Switch
              checked={draft.visibleOnWebsite}
              onChange={(checked) => setDraft({ ...draft, visibleOnWebsite: checked })}
              label="Visible on public website"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
