import { Link } from 'react-router-dom';
import { ArrowRight, Clock, HeartHandshake, MapPin, Phone, Quote, Sparkles, Wheat } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { ProductArt } from '@/components/shared/ProductArt';
import { Reveal, StaggerGroup, StaggerItem, Parallax } from '@/components/shared/Motion';
import { catalogApi } from '@/services/catalogApi';
import { websiteApi } from '@/services/websiteApi';
import { useEffect, useState } from 'react';
import type { Product, PublicBranch, WebsiteSettings } from '@/types';
import { Skeleton } from '@/components/ui';

const heroImage = 'https://images.pexels.com/photos/10507819/pexels-photo-10507819.jpeg?auto=compress&cs=tinysrgb&w=1600';
const bakeryImage = 'https://images.pexels.com/photos/40408087/pexels-photo-40408087.jpeg?auto=compress&cs=tinysrgb&w=1200';
const bakingImage = 'https://images.pexels.com/photos/9403582/pexels-photo-9403582.jpeg?auto=compress&cs=tinysrgb&w=1200';

const GENERIC_PLACEHOLDER_DESCRIPTION = 'freshly baked house patisserie.';

function SectionHeading({ eyebrow, title, center = false }: { eyebrow: string; title: string; center?: boolean }) {
  return (
    <Reveal className={center ? 'text-center' : ''}>
      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-terra-500 mb-2.5">{eyebrow}</p>
      <h2 className="font-display text-display-md font-semibold text-charcoal text-balance leading-tight">{title}</h2>
    </Reveal>
  );
}

export function HomePage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [productsError, setProductsError] = useState(false);
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [settingsError, setSettingsError] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    catalogApi.listPublicProducts().then(setProducts).catch(() => {
      setProductsError(true);
      setProducts([]);
    });
    websiteApi.getSettings().then(setSettings).catch(() => setSettingsError(true));
    websiteApi.listPublicBranches().then(setBranches).catch(() => setBranches([]));
  }, []);

  const featuredProducts = products && settings?.featuredProductIds.length
    ? settings.featuredProductIds
        .map((id) => products.find((product) => product.id === id))
        .filter((product): product is Product => Boolean(product))
    : products?.slice(0, 7);

  const visibleBranches = branches.filter(
    (b) => b.address.trim() || b.phone.trim() || b.operatingHours.trim()
  );
  const primaryPhone = visibleBranches.find((b) => b.phone.trim())?.phone.trim();

  const cleanDescription = (desc: string | undefined) => {
    const trimmed = (desc ?? '').trim();
    if (!trimmed) return '';
    if (trimmed.toLowerCase() === GENERIC_PLACEHOLDER_DESCRIPTION) return '';
    return trimmed;
  };

  return (
    <div>
      {/* ── Editorial hero ─────────────────────────────────────────── */}
      <section className="relative min-h-[calc(100svh-5rem)] max-h-[760px] flex items-end overflow-hidden bg-green-900">
        <div className="absolute inset-0">
          <motion.img
            src={heroImage}
            alt="Artisan bakery display"
            className="w-full h-full object-cover"
            initial={reduced ? false : { scale: 1.08 }}
            animate={{ scale: 1 }}
            transition={{ duration: 8, ease: 'easeOut' }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-green-900 via-green-900/70 to-green-900/35" />
          <div className="absolute inset-0 bg-gradient-to-r from-green-900/65 to-transparent" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-20 sm:pt-24 pb-14 sm:pb-18 w-full">
          <motion.div
            initial={reduced ? false : 'hidden'}
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.1, delayChildren: 0.15 } } }}
            className="max-w-xl"
          >
            <motion.p
              variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }}
              className="text-xs font-semibold uppercase tracking-[0.28em] text-terra-300 mb-3.5"
            >
              Baked fresh, every season
            </motion.p>
            <motion.h1
              variants={{ hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0 } }}
              className="font-display text-[clamp(2rem,4.2vw,3.5rem)] font-semibold leading-[1.08] text-cream-100 text-balance"
            >
              {settings?.heroTitle || 'Custard cakes worth gathering around.'}
            </motion.h1>
            <motion.p
              variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }}
              className="mt-4 text-cream-200/90 text-base sm:text-lg leading-relaxed max-w-md"
            >
              {settings?.heroSubtitle ||
                'Seven classics perfected daily — and bespoke celebration cakes, corporate dessert tables and institutional supply, crafted with the same hand.'}
            </motion.p>
            <motion.div
              variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }}
              className="mt-7 flex flex-wrap gap-3"
            >
              <Link
                to="/products"
                className="group inline-flex items-center gap-2 bg-terra-500 hover:bg-terra-600 text-white rounded-full px-6 py-3 font-medium transition-all hover:shadow-lift"
              >
                See Our Products
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <Link
                to="/custom-orders"
                className="inline-flex items-center gap-2 border border-cream-100/35 backdrop-blur-sm bg-white/10 hover:bg-white/20 text-cream-100 rounded-full px-6 py-3 font-medium transition-colors"
              >
                Request a Custom Cake
              </Link>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {settings?.bannerText && (
        <aside className="bg-terra-50 border-y border-terra-100 px-4 py-3 text-center text-sm text-terra-800" aria-label="Announcement">
          {settings.bannerText}
        </aside>
      )}
      {settingsError && <p role="status" className="sr-only">Website content settings could not be loaded.</p>}

      {/* ── Featured products ──────────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
          <SectionHeading eyebrow="The Regulars" title="Our signature products" />
          <Reveal delay={0.1}>
            <Link to="/products" className="inline-flex items-center gap-1.5 text-sm font-medium text-green-700 hover:text-green-800 group">
              View all products <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </Reveal>
        </div>
        <StaggerGroup className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {(featuredProducts ?? Array.from({ length: 6 })).map((p, i) =>
            !p ? (
              <Skeleton key={i} className="aspect-[4/3] rounded-card" />
            ) : (
              <StaggerItem key={p.id}>
                <Link
                  to="/products"
                  className="group flex flex-col h-full bg-white rounded-card border border-beige-200 shadow-soft hover:shadow-lift transition-all duration-300 overflow-hidden hover:-translate-y-1"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-beige-100 shrink-0">
                    <ProductArt
                      product={p}
                      logoUrl={settings?.logoUrl}
                      className="w-full h-full"
                      eager={i < 3}
                    />
                  </div>
                  <div className="p-5 flex flex-col flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-display text-xl font-semibold text-charcoal group-hover:text-green-700 transition-colors">
                        {p.name}
                      </h3>
                      <span className="font-display text-lg font-semibold text-green-700 whitespace-nowrap tabular-nums">
                        ETB {p.price.toLocaleString()}
                      </span>
                    </div>
                    {cleanDescription(p.description) && (
                      <p className="mt-2 text-sm text-charcoal-muted leading-relaxed line-clamp-2 flex-1">
                        {cleanDescription(p.description)}
                      </p>
                    )}
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-terra-600 group-hover:text-terra-700">
                      View details <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </Link>
              </StaggerItem>
            )
          )}
        </StaggerGroup>
        {productsError && (
          <p role="status" className="mt-4 text-center text-sm text-charcoal-muted">
            Products could not be loaded. Please try again later.
          </p>
        )}
      </section>

      {/* ── Brand story (editorial split with parallax image) ──────── */}
      <section className="bg-beige-100 overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 grid md:grid-cols-2 gap-12 lg:gap-16 items-center">
          <Parallax distance={40} className="order-2 md:order-1">
            <div className="rounded-2xl overflow-hidden shadow-lift aspect-[4/5]">
              <img src={bakeryImage} alt="Fresh baking at the Seasons Cake kitchen" className="w-full h-full object-cover" loading="lazy" />
            </div>
          </Parallax>
          <div className="order-1 md:order-2">
            <SectionHeading eyebrow="Our Story" title="Small batches, honest ingredients." />
            <p className="mt-5 text-charcoal-soft leading-relaxed">
              Seasons Cake grew from a home oven and a family recipe for vanilla custard cake. Today we still bake
              in small batches, weigh every ingredient by hand, and never send out a cake we wouldn't serve at our
              own table.
            </p>
            <p className="mt-3 text-charcoal-soft leading-relaxed">
              Alongside our signature regulars, our pastry team designs one-of-a-kind celebration cakes and manages
              large supply orders for organisations and institutions — same kitchen, same standard.
            </p>
            <div className="mt-7 grid grid-cols-2 gap-3.5">
              {[
                { value: '100%', label: 'Fresh daily' },
                { value: '2', label: 'Bakery & Café' },
                { value: 'Custom', label: 'Made to order' },
                { value: '1', label: 'Standard: never compromise' },
              ].map((s, i) => (
                <Reveal key={s.label} delay={i * 0.08}>
                  <div className="bg-white rounded-xl border border-beige-200 p-4 shadow-soft">
                    <p className="font-display text-2xl font-semibold text-green-700">{s.value}</p>
                    <p className="mt-0.5 text-xs text-charcoal-muted leading-relaxed">{s.label}</p>
                  </div>
                </Reveal>
              ))}
            </div>
            <Reveal delay={0.3}>
              <Link to="/about" className="mt-7 inline-flex items-center gap-1.5 text-sm font-medium text-terra-600 hover:text-terra-700 group">
                Read our story <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ── Quality highlights ─────────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
        <SectionHeading eyebrow="Why Seasons Cake" title="Quality you can taste in every layer" center />
        <StaggerGroup className="mt-10 grid sm:grid-cols-3 gap-5 sm:gap-6">
          {[
            { icon: <Wheat className="w-6 h-6" />, title: 'Real ingredients', body: 'Butter, fresh milk, whole eggs and couverture chocolate — no shortcuts hiding in the crumb.' },
            { icon: <HeartHandshake className="w-6 h-6" />, title: 'Made to order', body: 'Custom cakes are designed with you, quoted clearly, and baked for your date — never pre-frozen.' },
            { icon: <Sparkles className="w-6 h-6" />, title: 'Built for occasions', body: 'From a single tart to three hundred custard cakes for a ministry reception, we scale with grace.' },
          ].map((f) => (
            <StaggerItem key={f.title}>
              <div className="bg-white rounded-card border border-beige-200 p-6 sm:p-7 shadow-soft h-full">
                <span className="w-11 h-11 rounded-full bg-green-50 text-green-700 flex items-center justify-center mb-4">{f.icon}</span>
                <h3 className="font-display text-lg font-semibold text-charcoal">{f.title}</h3>
                <p className="mt-2 text-sm text-charcoal-muted leading-relaxed">{f.body}</p>
              </div>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </section>

      {/* ── Visit Us (populated from Branch records via Website Content CMS) ─ */}
      {visibleBranches.length > 0 && (
        <section className="bg-beige-100/70 border-y border-beige-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
            <SectionHeading eyebrow="Visit Us" title="Find our branches" center />
            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5 max-w-4xl mx-auto">
              {visibleBranches.map((branch) => (
                <div
                  key={branch.id}
                  className="rounded-card bg-white border border-beige-200 p-6 shadow-soft space-y-3"
                >
                  <h3 className="font-display text-xl font-semibold text-green-900">{branch.name}</h3>
                  {branch.address && (
                    <p className="flex items-start gap-2.5 text-sm text-charcoal-soft">
                      <MapPin className="w-4 h-4 mt-0.5 text-terra-500 shrink-0" />
                      <span>{branch.address}</span>
                    </p>
                  )}
                  {branch.operatingHours && (
                    <p className="flex items-start gap-2.5 text-sm text-charcoal-soft">
                      <Clock className="w-4 h-4 mt-0.5 text-terra-500 shrink-0" />
                      <span>{branch.operatingHours}</span>
                    </p>
                  )}
                  {branch.phone && (
                    <p className="flex items-start gap-2.5 text-sm">
                      <Phone className="w-4 h-4 mt-0.5 text-terra-500 shrink-0" />
                      <a
                        href={`tel:${branch.phone.replace(/\s+/g, '')}`}
                        className="font-medium text-green-800 hover:text-green-700 underline underline-offset-4"
                      >
                        {branch.phone}
                      </a>
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Custom order CTA ───────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-terra-600 text-white">
        <Parallax distance={30} className="absolute inset-0 opacity-20">
          <img src={bakingImage} alt="" className="w-full h-full object-cover" loading="lazy" />
        </Parallax>
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 flex flex-col md:flex-row items-center justify-between gap-8">
          <Reveal className="max-w-lg">
            <h2 className="font-display text-display-md font-semibold text-balance leading-tight">Planning something special?</h2>
            <p className="mt-3 text-terra-100 leading-relaxed text-base sm:text-lg">
              Weddings, birthdays, corporate events, government receptions and bulk supply — tell us what you
              need and we'll prepare a quotation within one working day.
            </p>
          </Reveal>
          <Reveal delay={0.15} className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Link to="/custom-orders" className="inline-flex items-center justify-center gap-2 bg-white text-terra-700 hover:bg-cream-100 rounded-full px-7 h-12 font-medium transition-all hover:shadow-lift group">
              Start a Request <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            {primaryPhone && (
              <a
                href={`tel:${primaryPhone.replace(/\s+/g, '')}`}
                className="inline-flex items-center justify-center gap-2 border border-white/40 hover:bg-white/10 rounded-full px-7 h-12 font-medium transition-colors"
              >
                <Phone className="w-4 h-4" /> Call Us
              </a>
            )}
          </Reveal>
        </div>
      </section>

      {/* ── Testimonials ───────────────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
        <SectionHeading eyebrow="Kind Words" title="What our customers say" center />
        <StaggerGroup className="mt-10 grid md:grid-cols-3 gap-5 sm:gap-6">
          {[
            { quote: 'The vanilla custard cake tasted exactly like the one from my childhood. Our guests asked where it was from before the plates were cleared.', name: 'Adaeze N.', role: 'Birthday order' },
            { quote: 'They handled our end-of-year staff party for 200 people — punctual delivery, beautiful setup, and every tart was flawless.', name: 'Corporate client', role: 'Annual event catering' },
            { quote: 'Ordering a custom cake was effortless. Clear quotation, half deposit, and the finished cake was better than the sketch.', name: 'Blessing O.', role: 'Wedding cake' },
          ].map((t) => (
            <StaggerItem key={t.name}>
              <figure className="bg-white rounded-card border border-beige-200 p-6 sm:p-7 shadow-soft flex flex-col h-full">
                <Quote className="w-7 h-7 text-terra-300 mb-4" />
                <blockquote className="text-charcoal-soft leading-relaxed flex-1">{t.quote}</blockquote>
                <figcaption className="mt-5 pt-4 border-t border-beige-200 flex items-center gap-3">
                  <span className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center font-display font-semibold text-green-700">
                    {t.name.charAt(0)}
                  </span>
                  <div>
                    <p className="font-medium text-charcoal text-sm">{t.name}</p>
                    <p className="text-xs text-charcoal-muted">{t.role}</p>
                  </div>
                </figcaption>
              </figure>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </section>
    </div>
  );
}
