import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { useDb } from '@/hooks/useStore';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import { confirmShopHandover } from '@/services/live/productionService';
import type { ShopHandover } from '@/types/domain';

interface ConfirmHandoverModalProps {
  handover: ShopHandover | null;
  onClose: () => void;
}

export function ConfirmHandoverModal({ handover, onClose }: ConfirmHandoverModalProps) {
  const db = useDb();
  const toast = useToast();
  const { t, productName, locationName } = useI18n();
  const [receivedQty, setReceivedQty] = useState('');
  const [varianceNote, setVarianceNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (handover) {
      setReceivedQty(String(handover.producedQty));
      setVarianceNote('');
    }
  }, [handover]);

  if (!handover) return null;

  const product = db.products.find((p) => p.id === handover.productId);
  const parsedQty = Number(receivedQty);
  const validQty = Number.isFinite(parsedQty) && parsedQty >= 0 && parsedQty <= handover.producedQty;
  const variance = validQty ? Math.round((handover.producedQty - parsedQty) * 1000) / 1000 : 0;

  const submit = async () => {
    if (!validQty) {
      toast.push('Enter a valid received count (0 to produced quantity).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await confirmShopHandover(handover.id, {
        confirmedQty: parsedQty,
        varianceNote: varianceNote.trim() || undefined,
      });
      toast.success(`${handover.code} — ${t('prod.status.confirmed')}`);
      onClose();
    } catch (error) {
      toast.error(error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(handover)}
      onClose={onClose}
      title={t('prod.confirmModalTitle', { code: handover.code })}
      description={t('prod.confirmModalDesc')}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void submit()} disabled={!validQty || submitting}>
            <CheckCircle2 className="h-4 w-4" />
            {t('prod.confirmSubmit')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-paper/60 p-3.5 text-xs">
          <p className="font-semibold text-forest-deep">{productName(product)}</p>
          <p className="mt-1 text-muted">
            {locationName(handover.fromLocation)} → {locationName(handover.toLocation)}
          </p>
          <p className="mt-2 font-medium text-ink tabular-nums">
            {t('prod.producedQty')}: <span className="font-bold">{handover.producedQty}</span>
          </p>
        </div>

        <Field label={t('prod.receivedQty')} htmlFor="confirm-received-qty">
          <Input
            id="confirm-received-qty"
            type="number"
            min={0}
            max={handover.producedQty}
            step="1"
            value={receivedQty}
            onChange={(e) => setReceivedQty(e.target.value)}
          />
        </Field>

        {variance > 0 && (
          <div className="rounded-xl border border-[#e7c3b8] bg-[#f6e3dd]/60 px-3.5 py-2.5 text-xs text-[#8d2f24]">
            <span className="font-semibold">{t('prod.varianceQty')}:</span> {variance}{' '}
            {t('common.units')}
          </div>
        )}

        <Field label={t('prod.varianceNote')} htmlFor="confirm-variance-note">
          <Textarea
            id="confirm-variance-note"
            rows={2}
            value={varianceNote}
            onChange={(e) => setVarianceNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
