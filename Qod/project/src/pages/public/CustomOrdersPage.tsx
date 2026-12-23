import { useEffect, useState } from 'react';
import { useForm, SubmitHandler } from 'react-hook-form';
import { CalendarDays, ClipboardList, Building2, PackageCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { Input, Textarea, Select, Button, Spinner } from '@/components/ui';
import { Reveal } from '@/components/shared/Motion';
import { websiteApi } from '@/services/websiteApi';
import { useToast } from '@/components/ui';
import type { PublicBranch } from '@/types';

type InquiryType = 'custom_cake' | 'corporate' | 'government' | 'bulk';

interface FormValues {
  name: string;
  email: string;
  phone: string;
  organization?: string;
  type: InquiryType;
  deliveryDate: string;
  details: string;
}

const typeOptions: { value: InquiryType; label: string; icon: React.ReactNode; blurb: string }[] = [
  { value: 'custom_cake', label: 'Custom Cake', icon: <CakeIcon />, blurb: 'Birthdays, weddings, one-of-a-kind designs' },
  { value: 'corporate', label: 'Corporate Order', icon: <Building2 className="w-5 h-5" />, blurb: 'Office events, client hospitality, dessert tables' },
  { value: 'government', label: 'Government / Institution', icon: <ClipboardList className="w-5 h-5" />, blurb: 'Ministries, departments and public institutions' },
  { value: 'bulk', label: 'Bulk Order', icon: <PackageCheck className="w-5 h-5" />, blurb: 'Large-quantity supply for any occasion' },
];

function CakeIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19h16M5 19v-5a2 2 0 012-2h10a2 2 0 012 2v5M12 12V9m0 0a1.5 1.5 0 001.5-1.5c0-.8-1.5-2.5-1.5-2.5s-1.5 1.7-1.5 2.5A1.5 1.5 0 0012 9z" />
    </svg>
  );
}

export function CustomOrdersPage() {
  const toast = useToast();
  const [type, setType] = useState<InquiryType>('custom_cake');
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reference, setReference] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void websiteApi.listPublicBranches()
      .then((rows) => {
        if (!active) return;
        setBranches(rows);
        if (rows.length > 0) setSelectedBranchId((prev) => prev || rows[0].id);
      })
      .catch(() => {
        if (active) setBranches([]);
      });
    return () => { active = false; };
  }, []);

  const {
    register, handleSubmit, reset, formState: { errors },
  } = useForm<FormValues>();

  const onSubmit: SubmitHandler<FormValues> = async (data) => {
    setSubmitting(true);
    try {
      const selectedBranchName = branches.find((b) => b.id === selectedBranchId)?.name;
      const saved = await websiteApi.submitInquiry({
        name: data.name,
        email: data.email,
        phone: data.phone,
        type,
        branchId: selectedBranchId || undefined,
        message: `Delivery: ${data.deliveryDate}\nBranch: ${selectedBranchName || '—'}\nOrganization: ${data.organization || '—'}\n\n${data.details}`,
      });
      setReference(saved.orderReference || `SC-${new Date().getFullYear()}-${saved.id.slice(-4).toUpperCase()}`);
      reset();
      toast.push('Your request has been received. We will respond within one working day.', 'success');
    } catch {
      toast.push('We could not submit your request. Please try again or call us.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-20">
      <Reveal className="text-center max-w-2xl mx-auto mb-12">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-terra-500 mb-3">Custom Orders</p>
        <h1 className="font-display text-display-lg font-semibold text-charcoal text-balance">
          Tell us what you're planning.
        </h1>
        <p className="mt-5 text-charcoal-muted leading-relaxed">
          Every request gets a personal response and a clear quotation — normally within one working day.
          For large orders we ask for a deposit to confirm your date.
        </p>
      </Reveal>

      <Reveal delay={0.1} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-12">
        {typeOptions.map((opt) => (
          <button
            key={opt.value}
            onClick={() => setType(opt.value)}
            aria-pressed={type === opt.value}
            className={`text-left p-5 rounded-card border transition-all ${
              type === opt.value
                ? 'border-green-600 bg-green-50 shadow-soft ring-1 ring-green-600'
                : 'border-beige-300 bg-white hover:border-green-300'
            }`}
          >
            <span className={`w-10 h-10 rounded-full flex items-center justify-center mb-3 ${type === opt.value ? 'bg-green-600 text-white' : 'bg-beige-100 text-charcoal-soft'}`}>
              {opt.icon}
            </span>
            <p className="font-medium text-charcoal">{opt.label}</p>
            <p className="mt-1 text-xs text-charcoal-muted leading-relaxed">{opt.blurb}</p>
          </button>
        ))}
      </Reveal>

      {reference ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-xl mx-auto bg-white rounded-2xl border border-green-200 shadow-soft p-10 text-center"
        >
          <div className="w-14 h-14 rounded-full bg-green-50 flex items-center justify-center mx-auto mb-4 text-green-700">
            <ClipboardList className="w-7 h-7" />
          </div>
          <h2 className="font-display text-2xl font-semibold text-charcoal">Request received</h2>
          <p className="mt-3 text-charcoal-muted text-sm leading-relaxed">
            Your reference is <span className="font-semibold text-charcoal">{reference}</span>. Keep it handy —
            our team will reach out using the contact details you provided within one working day.
          </p>
          <Button className="mt-6" variant="outline" onClick={() => setReference(null)}>
            Submit another request
          </Button>
        </motion.div>
      ) : (
        <motion.form
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={handleSubmit(onSubmit)} className="max-w-2xl mx-auto bg-white rounded-2xl border border-beige-200 shadow-soft p-6 sm:p-10 space-y-5">
          <div className="grid sm:grid-cols-2 gap-5">
            <Input label="Your name *" error={errors.name?.message} {...register('name', { required: 'Please tell us your name' })} placeholder="Full name" />
            <Input
              label="Email *"
              type="email"
              error={errors.email?.message}
              {...register('email', {
                required: 'We need an email to reply',
                pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Enter a valid email address' },
              })}
              placeholder="you@example.com"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-5">
            <Input label="Phone *" error={errors.phone?.message} {...register('phone', { required: 'A phone number helps us confirm quickly' })} placeholder="+251 9..." />
            {branches.length > 0 ? (
              <Select
                label="Branch *"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            ) : type !== 'custom_cake' ? (
              <Input label="Organization / Department" {...register('organization')} placeholder="Company, ministry or association" />
            ) : null}
          </div>
          {branches.length > 0 && type !== 'custom_cake' && (
            <Input label="Organization / Department" {...register('organization')} placeholder="Company, ministry or association" />
          )}
          <div className="grid sm:grid-cols-2 gap-5">
            <Select label="Order type *" value={type} onChange={(e) => setType(e.target.value as InquiryType)}>
              {typeOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
            <Input
              label="Needed by (date) *"
              type="date"
              error={errors.deliveryDate?.message}
              {...register('deliveryDate', { required: 'When do you need it?' })}
            />
          </div>
          <Textarea
            label="Tell us about your order *"
            rows={5}
            error={errors.details?.message}
            {...register('details', {
              required: 'A short description helps us quote accurately',
              minLength: { value: 20, message: 'Please give at least a sentence or two (20+ characters)' },
            })}
            placeholder={
              type === 'custom_cake'
                ? 'e.g. Two-tier cake for 40 guests, vanilla and strawberry, buttercream flowers, delivery to Bole…'
                : 'e.g. 300 vanilla custard cakes and 150 mocha for a staff reception on the 12th, delivery to the Secretariat…'
            }
          />
          <div className="flex items-start gap-2.5 bg-beige-100 rounded-xl p-4">
            <CalendarDays className="w-4 h-4 mt-0.5 text-terra-500 shrink-0" />
            <p className="text-xs text-charcoal-muted leading-relaxed">
              Custom and large orders are confirmed by quotation with a deposit. Your requested date is reserved
              once the quotation is accepted — we will never charge before you approve the price.
            </p>
          </div>
          <Button type="submit" size="lg" disabled={submitting} className="w-full sm:w-auto" icon={submitting ? <Spinner className="w-4 h-4" /> : undefined}>
            {submitting ? 'Submitting…' : 'Submit Request'}
          </Button>
        </motion.form>
      )}
    </div>
  );
}
