import { Link } from 'react-router-dom';
import { ArrowRight, Quote, Phone, Sparkles, Wheat, HeartHandshake } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { ProductArt } from '@/components/shared/ProductArt';
import { Reveal, StaggerGroup, StaggerItem, Parallax } from '@/components/shared/Motion';
import { catalogApi } from '@/services/catalogApi';
import { websiteApi } from '@/services/websiteApi';
import { useEffect, useState } from 'react';
import type { Product } from '@/types';
import type { WebsiteSettings } from '@/types';
import { Skeleton } from '@/components/ui';

const heroImage = 'https://images.pexels.com/photos/10507819/pexels-photo-10507819.jpeg?auto=compress&cs=tinysrgb&w=1600';
const bakeryImage = 'https://images.pexels.com/photos/40408087/pexels-photo-40408087.jpeg?auto=compress&cs=tinysrgb&w=1200';
const bakingImage = 'https://images.pexels.com/photos/9403582/pexels-photo-9403582.jpeg?auto=compress&cs=tinysrgb&w=1200';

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
  const [settingsError, setSettingsError] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    catalogApi.listPublicProducts().then(setProducts).catch(() => {
      setProductsError(true);
      setProducts([]);
    });
    websiteApi.getSettings().then(setSettings).catch(() => setSettingsError(true));
  }, []);

  const featuredProducts = products && settings?.featuredProductIds.length
    ? settings.featuredProductIds.map((id) => products.find((product) => product.id === id)).filter((product): product is Product => Boolean(product))
    : products?.slice(0, 7);

  return (
    <div>
      {/* ── Editorial hero ─────────────────────────────────────────── */}
      <section className="relative min-h-[92vh] flex items-end overflow-hidden bg-green-900">
        <div className="absolute inset-0">
          <motion.img
            src={heroImage}
            alt="Artisan bakery display"
            className="w-full h-full object-cover"
            initial={reduced ? false : { scale: 1.12 }}
            animate={{ scale: 1 }}
            transition={{ duration: 8, ease: 'easeOut' }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-green-900 via-green-900/70 to-green-900/30" />
          <div className="absolute inset-0 bg-gradient-to-r from-green-900/60 to-transparent" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pb-20 md:pb-28 w-full">
          <motion.div
            initial={reduced ? false : 'hidden'}
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.12, delayChildren: 0.2 } } }}
            className="max-w-2xl"
          >
            <motion.p
              variants={{ hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0 } }}
              className="text-xs font-semibold uppercase tracking-[0.3em] text-terra-300 mb-5"
            >
              Baked fresh, every season
            </motion.p>
            <motion.h1
              variants={{ hidden: { opacity: 0, y: 30 }, show: { opacity: 1, y: 0 } }}
              className="font-display text-[clamp(2.5rem,6vw,4.5rem)] font-semibold leading-[1.05] text-cream-100 text-balance"
            >
              {settings?.heroTitle || 'Custard cakes worth gathering around.'}
            </motion.h1>
            <motion.p
              variants={{ hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0 } }}
              className="mt-6 text-cream-200/90 text-lg leading-relaxed max-w-md"
            >
              {settings?.heroSubtitle || 'Seven classics perfected daily — and bespoke celebration cakes, corporate dessert tables and institutional supply, crafted with the same hand.'}
            </motion.p>
            <motion.div
              variants={{ hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0 } }}
              className="mt-9 flex flex-wrap gap-3"
            >
              <Link
                to="/products"
                className="group inline-flex items-center gap-2 bg-terra-500 hover:bg-terra-600 text-white rounded-full px-7 h-13 py-3.5 font-medium transition-all hover:shadow-lift"
              >
                See Our Products
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <Link
                to="/custom-orders"
                className="inline-flex items-center gap-2 border border-cream-100/30 backdrop-blur-sm bg-white/5 hover:bg-white/15 text-cream-100 rounded-full px-7 h-13 py-3.5 font-medium transition-colors"
              >
                Request a Custom Cake
              </Link>
            </motion.div>
          </motion.div>
        </div>

        <motion.div
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.2, duration: 0.8 }}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 hidden md:block"
        >
          <motion.div
            animate={reduced ? undefined : { y: [0, 8, 0] }}
            transition={{ repeat: Infinity, duration: 2, ease: 'easeInOut' }}
            className="w-px h-12 bg-gradient-to-b from-cream-100/60 to-transparent"
          />
        </motion.div>
      </section>

      {settings?.bannerText && (
        <aside className="bg-terra-50 border-y border-terra-100 px-4 py-3 text-center text-sm text-terra-800" aria-label="Announcement">
          {settings.bannerText}
        </aside>
      )}
      {settingsError && <p role="status" className="sr-only">Website content settings could not be loaded.</p>}

      {/* ── Seven products ─────────────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-24">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-12">
          <SectionHeading eyebrow="The Regulars" title="Our seven signature products" />
          <Reveal delay={0.15}>
            <Link to="/products" className="inline-flex items-center gap-1.5 text-sm font-medium text-green-700 hover:text-green-800 group">
              View all products <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </Reveal>
        </div>
        <StaggerGroup className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {(featuredProducts ?? Array.from({ length: 7 })).map((p, i) =>
            !p ? (
              <Skeleton key={i} className="h-80 rounded-card" />
            ) : (
              <StaggerItem key={p.id}>
                <Link
                  to="/products"
                  className="group block bg-white rounded-card border border-beige-200 shadow-soft hover:shadow-lift transition-all duration-300 overflow-hidden hover:-translate-y-1"
                >
                  <div className="overflow-hidden">
                    <ProductArt product={p} className="h-56 w-full" eager={i < 3} />
                  </div>
                  <div className="p-6">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-display text-xl font-semibold text-charcoal group-hover:text-green-700 transition-colors">{p.name}</h3>
                      <span className="font-display text-lg font-semibold text-green-700 whitespace-nowrap">
                        ETB {p.price.toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-charcoal-muted leading-relaxed line-clamp-2">{p.description}</p>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-terra-600 group-hover:text-terra-700">
                      View details <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </Link>
              </StaggerItem>
            )
          )}
        </StaggerGroup>
        {productsError && <p role="status" className="mt-4 text-center text-sm text-charcoal-muted">Products could not be loaded. Please try again later.</p>}
      </section>

      {/* ── Brand story (editorial split with parallax image) ──────── */}
      <section className="bg-beige-100 overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-24 grid md:grid-cols-2 gap-16 items-center">
          <Parallax distance={40} className="order-2 md:order-1">
            <div className="rounded-2xl overflow-hidden shadow-lift aspect-[4/5]">
              <img src={bakeryImage} alt="Fresh baking at the SEASON CAKE kitchen" className="w-full h-full object-cover" loading="lazy" />
            </div>
          </Parallax>
          <div className="order-1 md:order-2">
            <SectionHeading eyebrow="Our Story" title="Small batches, honest ingredients." />
            <p className="mt-6 text-charcoal-soft leading-relaxed text-[16px]">
              SEASON CAKE grew from a home oven and a family recipe for vanilla custard cake. Today we still bake
              in small batches, weigh every ingredient by hand, and never send out a cake we wouldn't serve at our
              own table.
            </p>
            <p className="mt-4 text-charcoal-soft leading-relaxed">
              Alongside our seven regulars, our pastry team designs one-of-a-kind celebration cakes and manages
              large supply orders for organisations and institutions — same kitchen, same standard.
            </p>
            <div className="mt-8 grid grid-cols-2 gap-4">
              {[
                { value: '7', label: 'Signature products' },
                { value: '100%', label: 'Fresh daily' },
                { value: '2', label: 'Bakery & Café' },
                { value: '1', label: 'Standard: never compromise' },
              ].map((s, i) => (
                <Reveal key={s.label} delay={i * 0.1}>
                  <div className="bg-white rounded-xl border border-beige-200 p-5 shadow-soft">
                    <p className="font-display text-3xl font-semibold text-green-700">{s.value}</p>
                    <p className="mt-1 text-xs text-charcoal-muted leading-relaxed">{s.label}</p>
                  </div>
                </Reveal>
              ))}
            </div>
            <Reveal delay={0.4}>
              <Link to="/about" className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-terra-600 hover:text-terra-700 group">
                Read our story <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ── Quality highlights ─────────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-24">
        <SectionHeading eyebrow="Why SEASON CAKE" title="Quality you can taste in every layer" center />
        <StaggerGroup className="mt-14 grid sm:grid-cols-3 gap-6">
          {[
            { icon: <Wheat className="w-6 h-6" />, title: 'Real ingredients', body: 'Butter, fresh milk, whole eggs and couverture chocolate — no shortcuts hiding in the crumb.' },
            { icon: <HeartHandshake className="w-6 h-6" />, title: 'Made to order', body: 'Custom cakes are designed with you, quoted clearly, and baked for your date — never pre-frozen.' },
            { icon: <Sparkles className="w-6 h-6" />, title: 'Built for occasions', body: 'From a single tart to three hundred custard cakes for a ministry reception, we scale with grace.' },
          ].map((f) => (
            <StaggerItem key={f.title}>
              <div className="bg-white rounded-card border border-beige-200 p-8 shadow-soft h-full">
                <span className="w-12 h-12 rounded-full bg-green-50 text-green-700 flex items-center justify-center mb-5">{f.icon}</span>
                <h3 className="font-display text-lg font-semibold text-charcoal">{f.title}</h3>
                <p className="mt-2.5 text-sm text-charcoal-muted leading-relaxed">{f.body}</p>
              </div>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </section>

      {/* ── Custom order CTA ───────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-terra-600 text-white">
        <Parallax distance={30} className="absolute inset-0 opacity-20">
          <img src={bakingImage} alt="" className="w-full h-full object-cover" loading="lazy" />
        </Parallax>
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-20 flex flex-col md:flex-row items-center justify-between gap-10">
          <Reveal className="max-w-lg">
            <h2 className="font-display text-display-md font-semibold text-balance leading-tight">Planning something special?</h2>
            <p className="mt-4 text-terra-100 leading-relaxed text-lg">
              Weddings, birthdays, corporate events, government receptions and bulk supply — tell us what you
              need and we'll prepare a quotation within one working day.
            </p>
          </Reveal>
          <Reveal delay={0.2} className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Link to="/custom-orders" className="inline-flex items-center justify-center gap-2 bg-white text-terra-700 hover:bg-cream-100 rounded-full px-7 h-12 font-medium transition-all hover:shadow-lift group">
              Start a Request <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            <a href="tel:+2340000000000" className="inline-flex items-center justify-center gap-2 border border-white/40 hover:bg-white/10 rounded-full px-7 h-12 font-medium transition-colors">
              <Phone className="w-4 h-4" /> Call Us
            </a>
          </Reveal>
        </div>
      </section>

      {/* ── Testimonials ───────────────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-24">
        <SectionHeading eyebrow="Kind Words" title="What our customers say" center />
        <p className="text-center text-xs text-charcoal-muted mt-3 uppercase tracking-wider">Demonstration content — sample testimonials</p>
        <StaggerGroup className="mt-12 grid md:grid-cols-3 gap-6">
          {[
            { quote: 'The vanilla custard cake tasted exactly like the one from my childhood. Our guests asked where it was from before the plates were cleared.', name: 'Adaeze N.', role: 'Birthday order' },
            { quote: 'They handled our end-of-year staff party for 200 people — punctual delivery, beautiful setup, and every tart was flawless.', name: 'Corporate client', role: 'Annual event catering' },
            { quote: 'Ordering a custom cake was effortless. Clear quotation, half deposit, and the finished cake was better than the sketch.', name: 'Blessing O.', role: 'Wedding cake' },
          ].map((t) => (
            <StaggerItem key={t.name}>
              <figure className="bg-white rounded-card border border-beige-200 p-8 shadow-soft flex flex-col h-full">
                <Quote className="w-8 h-8 text-terra-300 mb-5" />
                <blockquote className="text-charcoal-soft leading-relaxed flex-1">{t.quote}</blockquote>
                <figcaption className="mt-6 pt-5 border-t border-beige-200 flex items-center gap-3">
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
