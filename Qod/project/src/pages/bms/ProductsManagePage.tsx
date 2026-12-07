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
  costPerUnit: string;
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
  costPerUnit: '350',
  prepMinutes: '45',
  category: 'custard',
  available: true,
  visibleOnWebsite: true,
};

export function ProductsManagePage() {
  const { products, priceHistory, availableProductStock, createProduct, updateProduct } =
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
      costPerUnit: String(p.costPerUnit),
      prepMinutes: String(p.prepMinutes ?? 45),
      category: p.category,
      available: p.available,
      visibleOnWebsite: p.visibleOnWebsite,
    });
    setModalOpen(true);
  };

  const saveProduct = () => {
    const price = Number(draft.price);
    const costPerUnit = Number(draft.costPerUnit);
    const prepMinutes = Number(draft.prepMinutes);
    if (!draft.name.trim() || !Number.isFinite(price) || price <= 0) {
      toast.push('Product name and positive selling price are required.', 'error');
      return;
    }

    if (editing) {
      updateProduct(editing.id, {
        name: draft.name.trim(),
        nameAm: draft.nameAm.trim() || draft.name.trim(),
        description: draft.description.trim(),
        price,
        costPerUnit: Number.isFinite(costPerUnit) ? costPerUnit : editing.costPerUnit,
        prepMinutes: Number.isFinite(prepMinutes) ? prepMinutes : 45,
        category: draft.category,
        available: draft.available,
        visibleOnWebsite: draft.visibleOnWebsite,
      });
      toast.push(`${draft.name.trim()} updated`, 'success');
    } else {
      createProduct({
        name: draft.name.trim(),
        nameAm: draft.nameAm.trim() || draft.name.trim(),
        description: draft.description.trim() || 'Freshly baked House patisserie.',
        price,
        costPerUnit: Number.isFinite(costPerUnit) ? costPerUnit : 350,
        prepMinutes: Number.isFinite(prepMinutes) ? prepMinutes : 45,
        category: draft.category,
        available: draft.available,
        visibleOnWebsite: draft.visibleOnWebsite,
      });
      toast.push(`${draft.name.trim()} added to catalogue`, 'success');
    }
    setModalOpen(false);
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
      <DemoBanner />

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {products.map((p) => {
          const marginPct =
            p.price > 0 ? Math.round(((p.price - p.costPerUnit) / p.price) * 100) : 0;
          const homeStock = availableProductStock(p.id, 'home_bakery');
          const cafeStock = availableProductStock(p.id, 'cafe');

          return (
            <Card key={p.id} className="overflow-hidden flex flex-col">
              <div className="aspect-[16/10] bg-beige-100">
                <ProductArt product={p} className="w-full h-full object-cover" />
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

                  <div className="grid grid-cols-2 gap-3 mt-4">
                    <div className="rounded-lg bg-beige-100/80 px-3 py-2.5">
                      <p className="text-[11px] text-charcoal-muted">Price</p>
                      <p className="font-semibold text-sm text-charcoal mt-0.5">
                        {formatEtb(p.price)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-beige-100/80 px-3 py-2.5">
                      <p className="text-[11px] text-charcoal-muted">Cost / unit</p>
                      <p className="font-semibold text-sm text-charcoal mt-0.5">
                        {formatEtb(p.costPerUnit)}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-charcoal-muted">
                    Margin {marginPct}% · {p.prepMinutes ?? 45}m prep ·{' '}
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
                        updateProduct(p.id, { available: !p.available });
                        toast.push(
                          `${productName(p)} marked ${!p.available ? 'available' : 'sold out'}`,
                          'info'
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
                        updateProduct(p.id, { visibleOnWebsite: !p.visibleOnWebsite });
                        toast.push(
                          `${productName(p)} ${!p.visibleOnWebsite ? 'visible' : 'hidden'} on website`,
                          'info'
                        );
                      }}
                    >
                      {p.visibleOnWebsite ? 'Hide' : 'Show'}
                    </Button>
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
        subtitle="Changes persist locally and update POS, Recipes, and public Website listings immediately."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={saveProduct}>{editing ? t('action.save') : t('action.create')}</Button>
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
          <Input
            label={`Cost / Unit (${t('currency.code')})`}
            type="number"
            min="0"
            value={draft.costPerUnit}
            onChange={(e) => setDraft({ ...draft, costPerUnit: e.target.value })}
          />
          <Select
            label="Category"
            value={draft.category}
            onChange={(e) => setDraft({ ...draft, category: e.target.value as Product['category'] })}
          >
            <option value="custard">Custard</option>
            <option value="pastry">Pastry</option>
            <option value="tart">Tart</option>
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
