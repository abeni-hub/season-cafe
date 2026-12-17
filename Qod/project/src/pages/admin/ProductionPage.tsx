import { useState } from 'react';
import { Factory, PackageCheck } from 'lucide-react';
import { Button, Card, Input, Tabs, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { AdminHeader } from '@/pages/admin/shared';

export function AdminProductionPage() {
  const { t } = useI18n(); const { handovers, confirmShopReceipt } = useAdminStore(); const { hasPermission } = useAdminAuth(); const toast = useToast(); const [tab, setTab] = useState('handovers'); const [quantities, setQuantities] = useState<Record<string, string>>({}); const [notes, setNotes] = useState<Record<string, string>>({});
  const confirm = async (id: string) => {
    const rawQty = quantities[id];
    const qty = Number(rawQty);
    if (rawQty === undefined || rawQty.trim() === '' || !Number.isSafeInteger(qty) || qty < 0) {
      return toast.push(t('pos.receiptQtyInvalid'), 'error');
    }
    const result = await confirmShopReceipt(id, qty, notes[id]);
    toast.push(result.ok ? t('pos.receiptConfirmed') : t(result.error), result.ok ? 'success' : 'error');
  };
  return <div><AdminHeader titleKey="nav.production" subtitleKey="kitchen.subtitle" /><Tabs tabs={[{ id: 'handovers', label: 'Handovers (SH-...)' }, { id: 'issues', label: 'Material Issues (MI-...)' }, { id: 'usage', label: 'Daily Usage' }, { id: 'batches', label: 'Scheduled Batches' }]} active={tab} onChange={setTab} />{tab === 'handovers' ? <div className="mt-5 space-y-4">{handovers.map((handover) => <Card key={handover.id} className="p-5"><div className="flex flex-wrap gap-4 items-start"><div className="w-11 h-11 rounded-xl bg-green-50 text-green-700 flex items-center justify-center"><PackageCheck className="w-5 h-5" /></div><div className="flex-1"><div className="flex items-center gap-2"><h2 className="font-display text-lg font-semibold">{handover.reference}</h2><span className="text-xs text-charcoal-muted">{handover.status}</span></div><p className="text-sm text-charcoal-muted mt-1">{handover.productName} · produced {handover.producedQty}</p>{handover.confirmedQty !== undefined && <p className="mt-2 text-sm text-green-700">Received {handover.confirmedQty} · variance {handover.varianceQty}</p>}</div>{handover.status === 'ready_for_shop' && hasPermission('orders.receive_dispatch') && <div className="w-full sm:w-72 space-y-2"><Input label="Physical quantity received" type="number" min="0" value={quantities[handover.id] ?? ''} onChange={(event) => setQuantities({ ...quantities, [handover.id]: event.target.value })} /><Input label="Variance note (optional)" value={notes[handover.id] ?? ''} onChange={(event) => setNotes({ ...notes, [handover.id]: event.target.value })} /><Button size="sm" className="w-full" onClick={() => void confirm(handover.id)}>Confirm Shop Receipt</Button></div>}</div></Card>)}{!handovers.length && <p className="text-sm text-charcoal-muted">{t('common.none')}</p>}</div> : <Card className="mt-5 p-10 text-center"><Factory className="w-8 h-8 mx-auto text-charcoal-muted" /><h2 className="mt-3 font-display text-lg font-semibold">{tab === 'issues' ? 'Material issue ledger' : tab === 'usage' ? 'Daily ingredient usage' : 'Scheduled production batches'}</h2><p className="mt-1 text-sm text-charcoal-muted">Production records remain linked to recipes, requests, batches and stock movements.</p></Card>}</div>;
}
