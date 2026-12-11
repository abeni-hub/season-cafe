import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Users } from 'lucide-react';
import { PageHeader } from '@/components/bms/shared';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Textarea, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import type { Customer, CustomerType } from '@/types';
import { ordersApi } from '@/services/ordersApi';
import { useAdminAuth } from '@/admin/auth';

export function CustomersPage() {
  const { activeBranchId } = useAdminStore();
  const { hasPermission } = useAdminAuth();
  const { t, formatEtb, formatMoney } = useI18n();
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<import('@/types').AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canManage = hasPermission('customers.manage');

  const reload = async () => {
    setLoading(true); setError(null);
    try {
      const [customerRows, orderRows] = await Promise.all([ordersApi.listCustomers({ is_active: 'true' }), ordersApi.listOrders()]);
      setCustomers(customerRows); setOrders(orderRows);
    } catch { setCustomers([]); setOrders([]); setError('Customer data could not be loaded from the server.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, [activeBranchId]);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | CustomerType>('all');
  const [selected, setSelected] = useState<Customer | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const [name, setName] = useState('');
  const [type, setType] = useState<CustomerType>('individual');
  const [orgName, setOrgName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((c) => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.organizationName ?? '').toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [customers, query, typeFilter]);

  const handleCreate = async () => {
    if (!name.trim()) {
      toast.push('Customer name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const input = { name: name.trim(), customerType: type, organizationName: orgName.trim(), phone: phone.trim(), email: email.trim(), address: address.trim(), notes: notes.trim(), ...(!editingId && activeBranchId !== 'all' ? { branchId: activeBranchId } : {}) };
      const saved = editingId ? await ordersApi.updateCustomer(editingId, input) : await ordersApi.createCustomer(input);
      setCustomers((prev) => editingId ? prev.map((customer) => customer.id === saved.id ? saved : customer) : [...prev, saved]);
      setSelected(saved); setAddOpen(false); setEditingId(null);
      toast.push(editingId ? 'Customer updated.' : `${saved.name} added.`, 'success');
    } catch { toast.push('Customer save failed. No changes were saved.', 'error'); }
    finally { setSaving(false); }
  };

  const openEdit = (customer: Customer) => {
    setEditingId(customer.id); setName(customer.name); setType(customer.type); setOrgName(customer.organizationName ?? '');
    setPhone(customer.phone ?? ''); setEmail(customer.email ?? ''); setAddress(customer.address ?? ''); setNotes(customer.notes ?? ''); setAddOpen(true);
  };

  const selectedOrders = useMemo(() => {
    if (!selected) return [];
    return orders.filter(
      (o) =>
        o.customerId === selected.id ||
        o.customerName.toLowerCase() === selected.name.toLowerCase()
    );
  }, [orders, selected]);

  return (
    <div>
      <PageHeader
        title={t('customers.title')}
        subtitle={t('customers.subtitle')}
        actions={
          <Button disabled={!canManage} icon={<Plus className="w-4 h-4" />} onClick={() => { setEditingId(null); setName(''); setType('individual'); setOrgName(''); setPhone(''); setEmail(''); setAddress(''); setNotes(''); setAddOpen(true); }}>
            Add Customer
          </Button>
        }
      />
      {error && <Card className="mb-4 p-4 text-sm text-red-800">{error} <Button size="sm" variant="outline" onClick={() => void reload()}>Retry</Button></Card>}
      {loading && <p className="mb-3 text-sm text-charcoal-muted">Loading customers…</p>}

      <div className="flex flex-wrap gap-3 mb-5">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="w-4 h-4 text-charcoal-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by customer, organisation, or phone..."
            className="pl-10"
          />
        </div>
        <div className="w-48">
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | CustomerType)}>
            <option value="all">All customer types</option>
            <option value="individual">Individual</option>
            <option value="organization">Organization</option>
            <option value="government">Government</option>
            <option value="bulk">Bulk / Events</option>
          </Select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title="No matching customers"
          description="Try clearing search filters or add a new customer."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[740px]">
              <thead>
                <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                  {['CUSTOMER', 'TYPE', 'CONTACT', 'ORDERS', 'OUTSTANDING BALANCE', ''].map((h) => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-charcoal-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-beige-200">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelected(c)}
                    className="hover:bg-cream-100/60 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-charcoal">{c.name}</p>
                      {c.organizationName && (
                        <p className="text-xs text-charcoal-muted">{c.organizationName}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={c.type === 'individual' ? 'neutral' : 'brand'}>{c.type}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-charcoal-muted">
                      {[c.phone, c.email].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-5 py-3.5 font-medium">{c.totalOrders}</td>
                    <td className="px-5 py-3.5 font-semibold text-terra-600">
                      {c.outstandingBalance > 0 ? formatEtb(c.outstandingBalance) : '—'}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Button size="sm" variant="ghost">
                        {t('action.view')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Customer Detail Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.name ?? ''}
        subtitle={selected ? `${selected.type}${selected.organizationName ? ` · ${selected.organizationName}` : ''}` : ''}
        size="lg"
      >
        {selected && (
          <div className="space-y-4">
            {canManage && <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => openEdit(selected)}>Edit customer</Button></div>}
            <div className="grid sm:grid-cols-2 gap-3 text-sm rounded-xl bg-beige-100/70 p-4">
              <div>
                <p className="text-xs text-charcoal-muted">Contact</p>
                <p className="font-medium mt-0.5">{selected.phone ?? '—'}</p>
                <p className="text-xs text-charcoal-muted">{selected.email ?? ''}</p>
              </div>
              <div>
                <p className="text-xs text-charcoal-muted">Outstanding Balance</p>
                <p className="font-display text-lg font-semibold text-terra-600 mt-0.5">
                  {formatEtb(selected.outstandingBalance)}
                </p>
              </div>
              {selected.address && (
                <div className="sm:col-span-2">
                  <p className="text-xs text-charcoal-muted">Address</p>
                  <p className="text-xs mt-0.5">{selected.address}</p>
                </div>
              )}
              {selected.notes && (
                <div className="sm:col-span-2">
                  <p className="text-xs text-charcoal-muted">Notes</p>
                  <p className="text-xs mt-0.5">{selected.notes}</p>
                </div>
              )}
            </div>

            <div>
              <h4 className="font-display text-base font-semibold mb-2">
                Linked Orders ({selectedOrders.length})
              </h4>
              <div className="divide-y divide-beige-100 border border-beige-200 rounded-xl overflow-hidden">
                {selectedOrders.map((o) => (
                  <Link
                    key={o.id}
                    to={`/bms/orders/${o.id}`}
                    className="flex items-center justify-between px-4 py-3 text-sm hover:bg-cream-50"
                  >
                    <div>
                      <p className="font-mono font-semibold text-green-800">{o.reference}</p>
                      <p className="text-xs text-charcoal-muted">
                        {o.lines.map((l) => `${l.quantity}× ${l.productName}`).join(', ')}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold">{formatMoney(o.totalCents)}</p>
                      <Badge tone={o.status === 'fulfilled' ? 'success' : 'brand'}>
                        {t(`status.${o.status}`)}
                      </Badge>
                    </div>
                  </Link>
                ))}
                {selectedOrders.length === 0 && (
                  <p className="p-4 text-xs text-charcoal-muted">No orders recorded yet.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Customer Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={editingId ? 'Edit Customer' : 'Add Customer'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>{t('action.cancel')}</Button>
            <Button disabled={saving || !canManage} onClick={() => void handleCreate()}>{saving ? 'Saving…' : t('action.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Full Name / Contact Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Select label="Customer Type" value={type} onChange={(e) => setType(e.target.value as CustomerType)}>
            <option value="individual">Individual</option>
            <option value="organization">Organization</option>
            <option value="government">Government</option>
            <option value="bulk">Bulk / Events</option>
          </Select>
          <Input label="Organization Name (optional)" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
