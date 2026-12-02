import { useState } from 'react';
import { Wallet } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { TableShell } from '@/components/ui/table';
import { Pill } from '@/components/ui/badge';
import { Money } from '@/components/shared/Money';
import { useDb } from '@/hooks/useStore';
import { useTablePagination } from '@/hooks/useTablePagination';
import { useToast } from '@/components/ui/toast';
import { useI18n } from '@/i18n/I18nContext';
import { EXPENSE_CATEGORIES, listExpenses, recordExpense } from '@/services/live/expenseService';
import type { Expense, LocationId } from '@/types/domain';
import { formatDate, isoDate } from '@/utils/date';
import { parseMoneyToCents } from '@/utils/money';

const categoryTones: Record<Expense['category'], 'green' | 'blue' | 'neutral' | 'amber' | 'red' | 'outline' | 'clay'> = {
  ingredients: 'green',
  packaging: 'blue',
  utilities: 'neutral',
  rent: 'amber',
  salaries: 'clay',
  marketing: 'outline',
  other: 'neutral',
};

export function ExpensesPage() {
  const db = useDb();
  const toast = useToast();
  const { t, money, locationName, expenseCategoryName } = useI18n();
  const [open, setOpen] = useState(false);
  const expenses = listExpenses();
  const pagination = useTablePagination(expenses, 'expenses');

  const thisMonth = expenses.filter((expense) => {
    const date = new Date(expense.incurredAt);
    const now = new Date();
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  });
  const monthTotal = thisMonth.reduce((sum, expense) => sum + expense.amountCents, 0);
  const allTotal = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);

  const [draft, setDraft] = useState<{
    category: Expense['category'];
    amount: string;
    location: LocationId;
    incurredAt: string;
    note: string;
  }>({
    category: 'ingredients',
    amount: '',
    location: 'home_bakery',
    incurredAt: isoDate(new Date()),
    note: '',
  });

  const submit = async () => {
    try {
      await recordExpense({
        category: draft.category,
        amountCents: parseMoneyToCents(draft.amount),
        location: draft.location,
        incurredAt: draft.incurredAt,
        note: draft.note,
      });
      toast.success('Expense recorded.');
      setOpen(false);
      setDraft((current) => ({ ...current, amount: '', note: '' }));
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow={t('nav.finance')}
        title={t('nav.expenses')}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Wallet className="h-4 w-4" /> {t('common.add')}
          </Button>
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('rep.sales.expenses')}</p>
          <p className="mt-1 font-display text-xl text-clay-deep tabular-nums">{money(monthTotal)}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('common.total')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{money(allTotal)}</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{t('common.items')}</p>
          <p className="mt-1 font-display text-xl text-forest-deep tabular-nums">{expenses.length}</p>
        </div>
      </div>

      <TableShell>
        <table className="table-base">
          <thead>
            <tr>
              <th className="th">{t('common.date')}</th>
              <th className="th">{t('common.status')}</th>
              <th className="th">{t('common.location')}</th>
              <th className="th">{t('common.notes')}</th>
              <th className="th">By</th>
              <th className="th text-right">{t('common.total')}</th>
            </tr>
          </thead>
          <tbody>
            {pagination.paginatedRows.map((expense) => (
              <tr key={expense.id} className="transition-colors hover:bg-paper/45">
                <td className="td text-xs">{formatDate(expense.incurredAt)}</td>
                <td className="td">
                  <Pill tone={categoryTones[expense.category]}>{expenseCategoryName(expense.category)}</Pill>
                </td>
                <td className="td text-xs">{locationName(expense.location)}</td>
                <td className="td text-xs">{expense.note}</td>
                <td className="td text-xs text-muted">{expense.recordedBy}</td>
                <td className="td text-right font-medium"><Money cents={expense.amountCents} /></td>
              </tr>
            ))}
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

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('nav.expenses')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button onClick={() => void submit()}>{t('common.save')}</Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('common.status')} htmlFor="expense-category">
            <Select id="expense-category" value={draft.category} onChange={(e) => setDraft((current) => ({ ...current, category: e.target.value as Expense['category'] }))}>
              {EXPENSE_CATEGORIES.map((category) => (
                <option key={category} value={category}>{expenseCategoryName(category)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.total')} htmlFor="expense-amount">
            <Input id="expense-amount" inputMode="decimal" value={draft.amount} onChange={(e) => setDraft((current) => ({ ...current, amount: e.target.value }))} />
          </Field>
          <Field label={t('common.location')} htmlFor="expense-location">
            <Select id="expense-location" value={draft.location} onChange={(e) => setDraft((current) => ({ ...current, location: e.target.value as LocationId }))}>
              {db.settings.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>{locationName(loc.id)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.date')} htmlFor="expense-date">
            <Input id="expense-date" type="date" value={draft.incurredAt} onChange={(e) => setDraft((current) => ({ ...current, incurredAt: e.target.value }))} />
          </Field>
          <Field label={t('common.notes')} htmlFor="expense-note" className="sm:col-span-2">
            <Textarea id="expense-note" value={draft.note} onChange={(e) => setDraft((current) => ({ ...current, note: e.target.value }))} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
