import { useState } from 'react';
import { Edit3, Package } from 'lucide-react';
import { Button, Card, Input, Modal, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { AdminHeader } from '@/pages/admin/shared';
import type { Product } from '@/types';

export function AdminProductsPage() {
  const { t, formatMoney, productName } = useI18n();
  const { products, productsLoading, productsError, reloadProducts, updateProduct } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const toast = useToast();
  const [selected, setSelected] = useState<Product | null>(null);
  const [price, setPrice] = useState('');

  const savePrice = async () => {
    if (!selected || !Number.isFinite(Number(price)) || Number(price) <= 0) {
      toast.push('Enter a positive selling price.', 'error');
      return;
    }
    try {
      await updateProduct(selected.id, { price: Number(price) });
      toast.push(t('action.save'), 'success');
      setSelected(null);
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Catalog update failed.', 'error');
    }
  };

  return (
    <div>
      <AdminHeader titleKey="nav.products" subtitleKey="website.subtitle" />
      {productsError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{productsError} <Button size="sm" variant="outline" onClick={() => void reloadProducts()}>Retry</Button></div>}
      {productsLoading && <p className="py-8 text-center text-sm text-charcoal-muted">Loading catalog…</p>}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {products.map((product) => (
          <Card key={product.id} className="overflow-hidden">
            <div className="h-44 bg-beige-100">
              <img src={product.imageUrl} alt={productName(product)} className="w-full h-full object-cover" loading="lazy" />
            </div>
            <div className="p-5">
              <div className="flex items-start gap-3">
                <div className="flex-1">
                  <h2 className="font-display text-lg font-semibold">{productName(product)}</h2>
                  <p className="text-xs text-charcoal-muted mt-1">{product.nameAm}</p>
                </div>
                <Package className="w-5 h-5 text-charcoal-muted" />
              </div>
              <p className="mt-4 font-semibold text-green-700">{formatMoney(product.price * 100)}</p>
              {hasPermission('catalogue.manage') && (
                <Button size="sm" variant="outline" className="mt-4" onClick={() => { setSelected(product); setPrice(String(product.price)); }} icon={<Edit3 className="w-3.5 h-3.5" />}>
                  {t('action.update')}
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
      <Modal open={selected !== null} onClose={() => setSelected(null)} title={selected ? productName(selected) : ''} subtitle="Catalogue editing is scoped to owner accounts." size="sm" footer={<><Button variant="ghost" onClick={() => setSelected(null)}>{t('action.cancel')}</Button><Button onClick={() => void savePrice()}>{t('action.save')}</Button></>}>
        <Input label="Price (ETB)" type="number" min="0.01" value={price} onChange={(event) => setPrice(event.target.value)} />
      </Modal>
    </div>
  );
}
