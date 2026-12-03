import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ImagePlus,
  MessageSquare,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { useToast } from '@/components/ui/toast';
import { BakeryImage } from '@/components/shared/BakeryImage';
import { useDb } from '@/hooks/useStore';
import { createCustomInquiry, ORDER_TYPE_LABELS } from '@/services/live/orderService';
import { HAS_REMOTE_API } from '@/config/brand';
import { EDITORIAL_MEDIA } from '@/config/media';
import { useGsapScope } from '@/lib/gsap';
import { EDITORIAL_EASE } from '@/lib/motion';
import { cn } from '@/utils/cn';
import type { Order } from '@/types/domain';

type FormState = {
  name: string;
  email: string;
  phone: string;
  kind: 'individual' | 'organization';
  organization: string;
  type: 'custom' | 'organizational' | 'bulk';
  cakeType: string;
  occasion: string;
  deliveryDate: string;
  servings: string;
  flavorPreferences: string;
  budget: string;
  description: string;
  notes: string;
};

const CAKE_TYPE_OPTIONS = [
  'Single-tier celebration cake',
  'Multi-tier botanical or wedding cake',
  'Assorted counter pastry box',
  'Corporate / event dessert table',
  'Bespoke seasonal tart assortment',
] as const;

const SERVING_PRESETS = ['10–15 guests', '20–30 guests', '40–60 guests', '80+ event box'] as const;

const FLAVOR_PRESETS = [
  'Madagascar Vanilla & Berry',
  'Belgian Dark Chocolate',
  'Espresso Mocha',
  'Strawberry & Pastry Cream',
  'Caramelized Mille-feuille',
] as const;

const MAX_REF_IMAGE_BYTES = 5 * 1024 * 1024;

function buildInitialState(prefillItem?: string | null): FormState {
  const cleanItem = prefillItem?.trim() || '';
  return {
    name: '',
    email: '',
    phone: '',
    kind: 'individual',
    organization: '',
    type: cleanItem ? 'bulk' : 'custom',
    cakeType: cleanItem ? 'Assorted counter pastry box' : CAKE_TYPE_OPTIONS[0],
    occasion: '',
    deliveryDate: '',
    servings: '',
    flavorPreferences: cleanItem,
    budget: '',
    description: cleanItem ? `Interested in ordering ${cleanItem} for an upcoming date.` : '',
    notes: '',
  };
}

export function CustomOrdersPage() {
  const [searchParams] = useSearchParams();
  const prefillItem = searchParams.get('item');
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const db = useDb();
  const toast = useToast();

  const [form, setForm] = useState<FormState>(() => buildInitialState(prefillItem));
  const [errors, setErrors] = useState<Partial<Record<keyof FormState | 'referenceImage', string>>>({});
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referencePreviewUrl, setReferencePreviewUrl] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    order: Order;
    cakeType: string;
    flavorPreferences: string;
    servings: string;
    referenceName?: string;
    previewUrl?: string | null;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!prefillItem) return;
    setForm((current) => ({
      ...current,
      flavorPreferences: current.flavorPreferences || prefillItem,
      description:
        current.description || `Interested in ordering ${prefillItem} for an upcoming date.`,
    }));
  }, [prefillItem]);

  useEffect(() => {
    return () => {
      if (referencePreviewUrl) {
        URL.revokeObjectURL(referencePreviewUrl);
      }
    };
  }, [referencePreviewUrl]);

  useGsapScope(
    rootRef,
    ({ gsap, reduced }) => {
      if (reduced) return;
      gsap.from('[data-custom-hero]', {
        y: 18,
        opacity: 0,
        duration: 0.65,
        stagger: 0.1,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    },
    [Boolean(submitted)],
  );

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const toggleFlavor = (flavor: string) => {
    const parts = form.flavorPreferences
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = parts.includes(flavor);
    const next = exists ? parts.filter((item) => item !== flavor) : [...parts, flavor];
    update('flavorPreferences', next.join(', '));
  };

  const onReferenceChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrors((curr) => ({ ...curr, referenceImage: 'Please choose a PNG, JPEG, or WebP image.' }));
      return;
    }
    if (file.size > MAX_REF_IMAGE_BYTES) {
      setErrors((curr) => ({
        ...curr,
        referenceImage: 'Reference image must be 5 MB or smaller.',
      }));
      return;
    }
    if (referencePreviewUrl) {
      URL.revokeObjectURL(referencePreviewUrl);
    }
    setReferenceFile(file);
    setReferencePreviewUrl(URL.createObjectURL(file));
    setErrors((curr) => ({ ...curr, referenceImage: undefined }));
  };

  const clearReferenceImage = () => {
    if (referencePreviewUrl) {
      URL.revokeObjectURL(referencePreviewUrl);
    }
    setReferenceFile(null);
    setReferencePreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetAll = () => {
    clearReferenceImage();
    setSubmitted(null);
    setForm(buildInitialState(null));
    setErrors({});
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: Partial<Record<keyof FormState | 'referenceImage', string>> = {};
    if (!form.name.trim()) nextErrors.name = 'Please include your name.';
    if (!form.phone.trim() && !form.email.trim()) {
      nextErrors.phone = 'Add a phone number or email address so we can reply.';
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (form.kind === 'organization' && !form.organization.trim()) {
      nextErrors.organization = 'Add the organisation name.';
    }
    if (!form.description.trim()) {
      nextErrors.description = 'Describe your cake design or pastry request.';
    }
    if (form.deliveryDate && form.deliveryDate < todayIso) {
      nextErrors.deliveryDate = 'Choose today or a future event date.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const order = await createCustomInquiry({
        contact: {
          name: form.name,
          kind: form.kind,
          organization: form.organization,
          phone: form.phone,
          email: form.email,
        },
        type: form.type,
        cakeType: form.cakeType,
        flavorPreferences: form.flavorPreferences,
        referenceImageName: referenceFile?.name,
        description: form.description,
        deliveryDate: form.deliveryDate,
        occasion: form.occasion,
        servings: form.servings,
        budget: form.budget,
        notes: form.notes,
      });
      setSubmitted({
        order,
        cakeType: form.cakeType,
        flavorPreferences: form.flavorPreferences,
        servings: form.servings,
        referenceName: referenceFile?.name,
        previewUrl: referencePreviewUrl,
      });
      toast.success(`Enquiry logged as ${order.code}.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      toast.error(error);
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="container-page flex justify-center py-16">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EDITORIAL_EASE }}
          className="w-full max-w-2xl"
        >
          <div className="rounded-3xl border border-line bg-cream p-8 text-center shadow-soft">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-forest-wash text-forest">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <p className="eyebrow mt-5">Enquiry received</p>
            <h1 className="mt-2 font-display text-3xl text-forest-deep">
              Thank you, {form.name.split(' ')[0]}.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Your request was logged as{' '}
              <span className="font-semibold text-ink">{submitted.order.code}</span>.{' '}
              {HAS_REMOTE_API
                ? 'The bakery team will review your brief and respond with availability and a written quotation.'
                : 'In this local preview it appears immediately in the bakery BMS inquiry queue ready for quoting.'}
            </p>

            <dl className="mt-6 grid gap-3 rounded-2xl border border-line bg-paper/65 p-5 text-left text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Order category
                </dt>
                <dd className="mt-1 font-medium text-ink">
                  {ORDER_TYPE_LABELS[submitted.order.type]}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Cake type
                </dt>
                <dd className="mt-1 font-medium text-ink">{submitted.cakeType}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Size / servings
                </dt>
                <dd className="mt-1 font-medium text-ink">
                  {submitted.servings || 'To be confirmed'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Event date
                </dt>
                <dd className="mt-1 font-medium text-ink">
                  {submitted.order.deliveryDate ?? 'To be discussed'}
                </dd>
              </div>
              {submitted.flavorPreferences && (
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                    Flavor preferences
                  </dt>
                  <dd className="mt-1 font-medium text-ink">{submitted.flavorPreferences}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Design description
                </dt>
                <dd className="mt-1 font-medium text-ink">
                  {submitted.order.items[0]?.description}
                </dd>
              </div>
              {submitted.referenceName && (
                <div className="flex items-center gap-3 sm:col-span-2">
                  {submitted.previewUrl && (
                    <img
                      src={submitted.previewUrl}
                      alt="Uploaded design reference"
                      className="h-14 w-14 shrink-0 rounded-xl border border-line object-cover"
                    />
                  )}
                  <div>
                    <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                      Reference photo attached
                    </dt>
                    <dd className="mt-0.5 text-xs font-medium text-ink">{submitted.referenceName}</dd>
                  </div>
                </div>
              )}
            </dl>

            <div className="mt-6 flex flex-wrap justify-center gap-2.5">
              <Button onClick={resetAll}>Submit another enquiry</Button>
              <Link
                to="/products"
                className="inline-flex items-center gap-2 rounded-xl border border-forest/25 px-4 py-2.5 text-sm font-semibold text-forest hover:bg-forest-wash"
              >
                Browse Signature Menu
              </Link>
            </div>
            <p className="mt-5 text-[11px] leading-relaxed text-muted">
              {HAS_REMOTE_API
                ? 'Recorded in the bakery system. No online payment is collected and no baking is scheduled until your written quotation is confirmed.'
                : 'Demo note: no online payment is collected and no email is sent automatically.'}
              {db.siteContent.contactPhone
                ? ` For time-sensitive enquiries, call ${db.siteContent.contactPhone}.`
                : ''}
            </p>
          </div>
        </motion.div>
      </div>
    );
  }

  const activeFlavors = form.flavorPreferences
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div ref={rootRef} className="container-page py-14 lg:py-20">
      <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
        <div data-custom-hero className="max-w-2xl">
          <p className="eyebrow">Custom, Celebration &amp; Corporate</p>
          <h1 className="mt-3 text-balance font-display text-4xl text-forest-deep sm:text-5xl">
            Let&apos;s plan the bake.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-muted">{db.siteContent.customOrderNote}</p>
          <div className="mt-6 flex flex-wrap gap-2.5 text-xs text-ink-soft">
            <span className="rounded-full border border-line bg-cream px-3.5 py-1.5 font-medium">
              Botanical tiered cakes
            </span>
            <span className="rounded-full border border-line bg-cream px-3.5 py-1.5 font-medium">
              Custom flavor pairings
            </span>
            <span className="rounded-full border border-line bg-cream px-3.5 py-1.5 font-medium">
              Corporate &amp; event boxes
            </span>
          </div>
        </div>

        <div data-custom-hero className="mx-auto w-full max-w-md lg:max-w-none">
          <div className="overflow-hidden rounded-3xl border border-line bg-cream shadow-soft">
            <BakeryImage
              src={EDITORIAL_MEDIA.customCelebration.src}
              srcSmall={EDITORIAL_MEDIA.customCelebration.srcSmall}
              width={EDITORIAL_MEDIA.customCelebration.width}
              height={EDITORIAL_MEDIA.customCelebration.height}
              alt={EDITORIAL_MEDIA.customCelebration.alt}
              sizes="(max-width: 1024px) 100vw, 40vw"
              priority
              className="aspect-[4/3] w-full lg:aspect-[5/4]"
            />
          </div>
        </div>
      </div>

      <div className="mt-12 grid gap-8 lg:grid-cols-[1.4fr_0.6fr]">
        <form onSubmit={submit} className="card space-y-6 p-6 sm:p-8" noValidate>
          {/* Contact Details */}
          <div>
            <p className="eyebrow mb-4">1 · Contact Details</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer name *" htmlFor="name" error={errors.name}>
                <Input
                  id="name"
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="Full name"
                />
              </Field>
              <Field label="Customer type" htmlFor="kind">
                <Select
                  id="kind"
                  value={form.kind}
                  onChange={(e) => update('kind', e.target.value as FormState['kind'])}
                >
                  <option value="individual">Individual</option>
                  <option value="organization">Organisation / Business</option>
                </Select>
              </Field>
              <Field label="Phone number" htmlFor="phone" error={errors.phone}>
                <Input
                  id="phone"
                  value={form.phone}
                  onChange={(e) => update('phone', e.target.value)}
                  placeholder="Mobile or daytime number"
                />
              </Field>
              <Field label="Email address" htmlFor="email" error={errors.email}>
                <Input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={(e) => update('email', e.target.value)}
                  placeholder="name@example.com"
                />
              </Field>
              {form.kind === 'organization' && (
                <Field
                  label="Organisation name"
                  htmlFor="organization"
                  error={errors.organization}
                  className="sm:col-span-2"
                >
                  <Input
                    id="organization"
                    value={form.organization}
                    onChange={(e) => update('organization', e.target.value)}
                    placeholder="Company or institution name"
                  />
                </Field>
              )}
            </div>
          </div>

          {/* Cake Specifications */}
          <div className="border-t border-line pt-6">
            <p className="eyebrow mb-4">2 · Cake &amp; Event Details</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Cake type / format" htmlFor="cakeType">
                <Select
                  id="cakeType"
                  value={form.cakeType}
                  onChange={(e) => update('cakeType', e.target.value)}
                >
                  {CAKE_TYPE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Order workflow type" htmlFor="type">
                <Select
                  id="type"
                  value={form.type}
                  onChange={(e) => update('type', e.target.value as FormState['type'])}
                >
                  <option value="custom">Custom celebration cake</option>
                  <option value="organizational">Organisational / corporate order</option>
                  <option value="bulk">Bulk patisserie box order</option>
                </Select>
              </Field>
              <Field label="Event date" htmlFor="deliveryDate" error={errors.deliveryDate}>
                <Input
                  id="deliveryDate"
                  type="date"
                  min={todayIso}
                  value={form.deliveryDate}
                  onChange={(e) => update('deliveryDate', e.target.value)}
                />
              </Field>
              <Field label="Occasion" htmlFor="occasion">
                <Input
                  id="occasion"
                  value={form.occasion}
                  onChange={(e) => update('occasion', e.target.value)}
                  placeholder="Wedding, birthday, launch, gifting…"
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Size or servings" htmlFor="servings">
                  <Input
                    id="servings"
                    value={form.servings}
                    onChange={(e) => update('servings', e.target.value)}
                    placeholder="e.g. Two tiers (~40 guests) or 24 individual pastries"
                  />
                </Field>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {SERVING_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => update('servings', preset)}
                      className={cn(
                        'rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                        form.servings === preset
                          ? 'border-forest bg-forest text-cream'
                          : 'border-line bg-paper text-muted hover:border-forest/40 hover:text-forest',
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <Field label="Flavor preferences" htmlFor="flavorPreferences">
                  <Input
                    id="flavorPreferences"
                    value={form.flavorPreferences}
                    onChange={(e) => update('flavorPreferences', e.target.value)}
                    placeholder="Select chips below or describe sponge, custard, and fruit fillings…"
                  />
                </Field>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {FLAVOR_PRESETS.map((flavor) => {
                    const selected = activeFlavors.includes(flavor);
                    return (
                      <button
                        key={flavor}
                        type="button"
                        onClick={() => toggleFlavor(flavor)}
                        className={cn(
                          'rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                          selected
                            ? 'border-clay-warm bg-clay-wash text-clay-deep'
                            : 'border-line bg-paper text-muted hover:border-forest/40 hover:text-forest',
                        )}
                      >
                        {flavor}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Design Description & Reference Image */}
          <div className="border-t border-line pt-6">
            <p className="eyebrow mb-4">3 · Design Brief &amp; Visual Reference</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Design description *"
                htmlFor="description"
                error={errors.description}
                className="sm:col-span-2"
              >
                <Textarea
                  id="description"
                  rows={4}
                  value={form.description}
                  onChange={(e) => update('description', e.target.value)}
                  placeholder="Describe colour palette, botanical or floral accents, ribbon finishes, inscription wording, or tier proportions…"
                />
              </Field>

              <div className="sm:col-span-2">
                <label htmlFor="referenceImage" className="field-label">
                  Reference image upload (optional)
                </label>
                <div className="rounded-2xl border border-dashed border-beige bg-paper/70 p-4">
                  {!referencePreviewUrl ? (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-wash text-forest">
                          <ImagePlus className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-forest-deep">
                            Attach an inspiration or sketch photo
                          </p>
                          <p className="text-[11px] text-muted">
                            PNG, JPEG or WebP up to 5 MB · previewed before you submit
                          </p>
                        </div>
                      </div>
                      <label
                        htmlFor="referenceImage"
                        className="cursor-pointer rounded-xl border border-forest/30 bg-cream px-4 py-2 text-xs font-semibold text-forest transition-colors hover:bg-forest-wash"
                      >
                        Choose photo
                      </label>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <img
                          src={referencePreviewUrl}
                          alt="Reference cake inspiration preview"
                          className="h-16 w-16 shrink-0 rounded-xl border border-line object-cover shadow-xs"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-forest-deep">
                            {referenceFile?.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            {referenceFile ? `${Math.round(referenceFile.size / 1024)} KB · Ready to include with enquiry` : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={clearReferenceImage}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-clay-deep transition-colors hover:bg-clay-wash"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    id="referenceImage"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={onReferenceChange}
                    className="sr-only"
                  />
                </div>
                {errors.referenceImage && (
                  <p className="mt-1.5 text-xs font-medium text-clay-deep">{errors.referenceImage}</p>
                )}
              </div>

              <Field label="Budget guide (optional)" htmlFor="budget" className="sm:col-span-2">
                <Input
                  id="budget"
                  value={form.budget}
                  onChange={(e) => update('budget', e.target.value)}
                  placeholder="Optional budget range to shape recommendations"
                />
              </Field>
              <Field label="Additional instructions" htmlFor="notes" className="sm:col-span-2">
                <Textarea
                  id="notes"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => update('notes', e.target.value)}
                  placeholder="Dietary notes, delivery timing, collection window, or invoice details…"
                />
              </Field>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            <p className="max-w-sm text-[11px] leading-relaxed text-muted">
              No payment is collected online. Your brief is{' '}
              {HAS_REMOTE_API ? 'sent directly to the bakery team' : 'logged in the demo workspace'} for
              a written quotation.
            </p>
            <Button type="submit" size="lg" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit Custom Cake Request'}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </form>

        <aside className="space-y-5">
          <div className="rounded-2xl border border-line bg-cream p-5">
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
              <ClipboardList className="h-3.5 w-3.5" /> What happens next
            </p>
            <ol className="mt-4 space-y-4">
              {[
                {
                  icon: MessageSquare,
                  title: 'Brief & availability review',
                  copy: 'We confirm kitchen capacity for your event date and discuss any flavor or floral details.',
                },
                {
                  icon: Sparkles,
                  title: 'Written quotation',
                  copy: 'Dimensions, flavor pairings, pricing, and pickup or delivery timing are shared clearly.',
                },
                {
                  icon: CalendarDays,
                  title: 'Deposit & bake schedule',
                  copy: 'An advance deposit confirms your date; production is scheduled specifically for your event.',
                },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-forest-wash text-[11px] font-bold text-forest tabular-nums">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">{step.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">{step.copy}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-2xl border border-line bg-forest-deep p-5 text-cream/85">
            <p className="font-display text-lg text-cream">Corporate &amp; event orders</p>
            <p className="mt-2 text-xs leading-relaxed text-cream/75">
              Need boxed pastries for meetings, launches, or hospitality gifting? Select Bulk or
              Organisational order and share purchase-order notes above.
            </p>
            <Link
              to="/contact"
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-clay-soft transition-colors hover:text-cream"
            >
              Prefer to speak directly? Contact us <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
