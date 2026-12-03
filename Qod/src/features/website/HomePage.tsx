import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarDays,
  Clock,
  Leaf,
  Mail,
  MapPin,
  Phone,
  Quote,
  Sprout,
} from 'lucide-react';
import { BotanicalSprig } from '@/components/shared/ProductArt';
import { BakeryImage } from '@/components/shared/BakeryImage';
import { ProductMedia } from '@/components/shared/ProductMedia';
import { Money } from '@/components/shared/Money';
import { useDb } from '@/hooks/useStore';
import { BRAND, HAS_REMOTE_API } from '@/config/brand';
import { EDITORIAL_MEDIA, GALLERY_MEDIA, resolveProductMedia } from '@/config/media';
import { useGsapScope } from '@/lib/gsap';
import { ctaTapProps, hoverLiftProps } from '@/lib/motion';

const DEFAULT_EYEBROW = 'Botanical patisserie';
const DEFAULT_HERO_TITLE = 'Baked with the seasons';

const CLIENT_NOTES = [
  {
    quote:
      'Every box arrived still crisp — the mille-feuille layers held their crunch all afternoon, and the custard was delicately sweet without feeling heavy.',
    context: 'Afternoon Tea & Pastry Box Order',
    tag: 'Signature Counter Selection',
  },
  {
    quote:
      'From our initial sketch to the written quotation, planning a three-tier celebration cake felt effortless. The fresh floral finish was understated and timeless.',
    context: 'Celebration Host',
    tag: 'Custom Tiered Cake',
  },
  {
    quote:
      'Knowing there are seven focused bakes made fresh every morning makes stopping by the café counter part of our weekly routine.',
    context: 'Morning Café Regular',
    tag: 'Bakery & Café Counter',
  },
] as const;

export function ProductCard({ productId }: { productId: string }) {
  const db = useDb();
  const product = db.products.find((entry) => entry.id === productId);
  if (!product) return null;
  const meta = resolveProductMedia(product.slug, product.artIndex);

  return (
    <motion.div {...hoverLiftProps} className="h-full">
      <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-cream shadow-[0_10px_28px_-22px_rgba(48,76,43,0.28)] transition-all duration-300 hover:border-beige hover:shadow-soft">
        <Link to={`/products/${product.slug}`} className="relative block overflow-hidden">
          <ProductMedia
            slug={product.slug}
            artIndex={product.artIndex}
            imageUrl={product.imageUrl}
            name={product.name}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="aspect-[4/3] w-full"
            imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.04]"
          />
          <span className="absolute left-3.5 top-3.5 rounded-full border border-cream/30 bg-ink/60 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-cream backdrop-blur-sm">
            {meta.category}
          </span>
        </Link>
        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-2.5">
            <h3 className="font-display text-lg leading-snug text-forest-deep sm:text-xl">
              <Link to={`/products/${product.slug}`} className="transition-colors hover:text-forest">
                {product.name}
              </Link>
            </h3>
            <span className="shrink-0 rounded-full border border-clay/20 bg-clay-wash px-2.5 py-0.5 text-xs font-semibold text-clay-deep tabular-nums">
              <Money cents={product.priceCents} />
            </span>
          </div>
          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted">{product.tagline}</p>
          <div className="mt-auto flex items-center justify-between gap-3 border-t border-line/60 pt-4 text-[11px] font-bold uppercase tracking-[0.14em]">
            <Link
              to={`/products/${product.slug}`}
              className="inline-flex items-center gap-1.5 text-forest transition-colors hover:text-clay"
            >
              View Details
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-0.5" />
            </Link>
            <Link
              to={`/custom-orders?item=${encodeURIComponent(product.name)}`}
              className="text-muted transition-colors hover:text-forest-deep"
            >
              Order box
            </Link>
          </div>
        </div>
      </article>
    </motion.div>
  );
}

export function HomePage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const db = useDb();
  const { siteContent, settings, products } = db;
  const published = products
    .filter((product) => product.isPublished)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const topRowProducts = published.slice(0, 3);
  const secondRowProducts = published.slice(3);
  const homeGallery = GALLERY_MEDIA.slice(0, 4);

  const heroEyebrow =
    !siteContent.heroEyebrow || siteContent.heroEyebrow === DEFAULT_EYEBROW
      ? 'ARTISAN PATISSERIE'
      : siteContent.heroEyebrow;

  const heroTitle =
    !siteContent.heroTitle || siteContent.heroTitle === DEFAULT_HERO_TITLE
      ? 'A little sweetness, made with the seasons.'
      : siteContent.heroTitle;

  useGsapScope(
    rootRef,
    ({ gsap, reduced }) => {
      if (reduced) return;

      const heroTl = gsap.timeline({
        defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
      });
      heroTl
        .from('[data-hero-reveal]', {
          y: 22,
          opacity: 0,
          duration: 0.7,
          stagger: 0.08,
        })
        .from(
          '[data-hero-media]',
          {
            y: 16,
            scale: 0.98,
            opacity: 0,
            duration: 0.8,
          },
          '-=0.45',
        );

      gsap.from('[data-pillar]', {
        y: 18,
        opacity: 0,
        duration: 0.55,
        stagger: 0.1,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-pillars]',
          start: 'top 88%',
          once: true,
        },
      });

      gsap.from('[data-featured-card]', {
        y: 22,
        opacity: 0,
        duration: 0.62,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-featured-grid]',
          start: 'top 86%',
          once: true,
        },
      });

      gsap.from('[data-story-block]', {
        y: 22,
        opacity: 0,
        duration: 0.72,
        stagger: 0.12,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-story-section]',
          start: 'top 84%',
          once: true,
        },
      });

      gsap.from('[data-gallery-tile]', {
        y: 20,
        opacity: 0,
        duration: 0.6,
        stagger: 0.09,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-gallery-grid]',
          start: 'top 86%',
          once: true,
        },
      });

      gsap.from('[data-custom-block]', {
        y: 22,
        opacity: 0,
        duration: 0.68,
        stagger: 0.12,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-custom-section]',
          start: 'top 84%',
          once: true,
        },
      });

      gsap.from('[data-testimonial-card]', {
        y: 20,
        opacity: 0,
        duration: 0.6,
        stagger: 0.1,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-testimonial-section]',
          start: 'top 86%',
          once: true,
        },
      });

      gsap.from('[data-location-block]', {
        y: 20,
        opacity: 0,
        duration: 0.62,
        stagger: 0.12,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '[data-location-section]',
          start: 'top 86%',
          once: true,
        },
      });
    },
    [published.length],
  );

  return (
    <div ref={rootRef}>
      {/* 2. Hero Section */}
      <section data-hero-section className="relative overflow-hidden">
        <BotanicalSprig className="pointer-events-none absolute -left-16 top-20 hidden h-72 w-52 opacity-25 lg:block" />
        <div className="container-page grid items-center gap-10 py-12 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14 lg:py-20">
          <div>
            <p data-hero-reveal className="eyebrow">
              {heroEyebrow}
            </p>
            <h1
              data-hero-reveal
              className="mt-4 max-w-xl text-balance font-display text-4xl leading-[1.06] tracking-tight text-forest-deep sm:text-5xl lg:text-[3.55rem]"
            >
              {heroTitle}
            </h1>
            <p data-hero-reveal className="mt-5 max-w-lg text-base leading-relaxed text-ink-soft/90">
              {siteContent.heroLead}
            </p>
            <div data-hero-reveal className="mt-8 flex flex-wrap items-center gap-3.5">
              <motion.div {...ctaTapProps}>
                <Link
                  to="/products"
                  className="inline-flex items-center gap-2 rounded-xl bg-forest px-6 py-3.5 text-sm font-semibold text-cream shadow-sm transition-colors hover:bg-forest-deep"
                >
                  Explore Our Collection
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </motion.div>
              <motion.div {...ctaTapProps}>
                <Link
                  to="/custom-orders"
                  className="inline-flex items-center gap-2 rounded-xl border border-forest/30 bg-cream/80 px-6 py-3.5 text-sm font-semibold text-forest transition-colors hover:bg-forest-wash"
                >
                  Order a Custom Cake
                </Link>
              </motion.div>
            </div>
            <dl
              data-hero-reveal
              className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6 text-sm sm:gap-6"
            >
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Daily menu
                </dt>
                <dd className="mt-1 font-display text-base text-forest-deep sm:text-lg">
                  Seven bakes
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Service
                </dt>
                <dd className="mt-1 font-display text-base text-forest-deep sm:text-lg">
                  Bakery · Café
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Celebrations
                </dt>
                <dd className="mt-1 font-display text-base text-forest-deep sm:text-lg">
                  Custom quoted
                </dd>
              </div>
            </dl>
          </div>

          <div data-hero-media className="mx-auto w-full max-w-2xl">
            <div className="overflow-hidden rounded-[1.75rem] border border-line bg-cream shadow-lift">
              <BakeryImage
                src={EDITORIAL_MEDIA.hero.src}
                srcSmall={EDITORIAL_MEDIA.hero.srcSmall}
                width={EDITORIAL_MEDIA.hero.width}
                height={EDITORIAL_MEDIA.hero.height}
                alt={EDITORIAL_MEDIA.hero.alt}
                sizes="(max-width: 1024px) 100vw, 52vw"
                priority
                className="aspect-[16/11] w-full"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. Bakery Highlights */}
      <section className="border-y border-line bg-cream/80">
        <div data-pillars className="container-page grid gap-8 py-11 sm:grid-cols-3">
          {[
            {
              icon: Sprout,
              title: 'Small-batch morning bakes',
              copy: 'Seven signature pastries made in measured morning batches — never an overstretched menu.',
            },
            {
              icon: Leaf,
              title: 'Seasonal pantry & cream',
              copy: 'Ripe orchard fruit follows the harvest, pastry cream is whipped to order, and lamination stays crisp.',
            },
            {
              icon: CalendarDays,
              title: 'Tailored celebrations',
              copy: 'Tiered wedding, milestone, and corporate pastry boxes prepared to written brief and quotation.',
            },
          ].map((value) => (
            <div key={value.title} data-pillar className="flex gap-4">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-forest-wash text-forest">
                <value.icon className="h-4 w-4" />
              </span>
              <div>
                <p className="font-display text-base text-forest-deep">{value.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{value.copy}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Signature Products (7 Regular Counter Items) */}
      <section className="container-page py-16 lg:py-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Signature Patisserie</p>
            <h2 className="mt-2 font-display text-3xl text-forest-deep sm:text-4xl">
              Seven bakes, one standard.
            </h2>
            <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-muted">
              Our permanent daily counter collection — vanilla and chocolate custards, layered
              mille-feuille, choux puffs, and seasonal tarts crafted fresh each morning.
            </p>
          </div>
          <Link to="/products" className="link-underline">
            Explore Full Menu <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div data-featured-grid className="mt-10 space-y-6">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {topRowProducts.map((product) => (
              <div key={product.id} data-featured-card className="h-full">
                <ProductCard productId={product.id} />
              </div>
            ))}
          </div>

          {secondRowProducts.length > 0 && (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {secondRowProducts.map((product) => (
                <div key={product.id} data-featured-card className="h-full">
                  <ProductCard productId={product.id} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 5. About Seasons Cake */}
      <section data-story-section className="border-y border-line bg-cream/70 py-16 lg:py-24">
        <div className="container-page grid items-center gap-12 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16">
          <div data-story-block className="space-y-4">
            <div className="overflow-hidden rounded-[1.75rem] border border-line bg-cream shadow-soft">
              <BakeryImage
                src={EDITORIAL_MEDIA.brandCraft.src}
                srcSmall={EDITORIAL_MEDIA.brandCraft.srcSmall}
                width={EDITORIAL_MEDIA.brandCraft.width}
                height={EDITORIAL_MEDIA.brandCraft.height}
                alt={EDITORIAL_MEDIA.brandCraft.alt}
                sizes="(max-width: 1024px) 100vw, 48vw"
                className="aspect-[4/3] w-full"
              />
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-line bg-paper/90 px-4 py-3.5">
              <img
                src={BRAND.logoPath}
                alt="Seasons Cake official emblem"
                width={52}
                height={52}
                loading="lazy"
                className="h-13 w-13 shrink-0 rounded-xl border border-line object-cover"
              />
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-clay">
                  House Standard
                </p>
                <p className="mt-0.5 font-display text-base text-forest-deep">
                  Handcrafted at our Home Bakery
                </p>
                <p className="text-xs text-muted">
                  Warm botanical packaging &amp; daily pastry bench
                </p>
              </div>
            </div>
          </div>

          <div data-story-block>
            <p className="eyebrow">About Seasons Cake</p>
            <h2 className="mt-2.5 text-balance font-display text-3xl leading-tight text-forest-deep sm:text-4xl">
              {siteContent.aboutTitle}
            </h2>
            <p className="mt-4 text-base leading-relaxed text-ink-soft/90">{siteContent.aboutLead}</p>
            <p className="mt-4 text-sm leading-relaxed text-muted">{siteContent.aboutBody}</p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <motion.div {...ctaTapProps}>
                <Link
                  to="/about"
                  className="inline-flex items-center gap-2 rounded-xl border border-forest/30 bg-cream px-5 py-2.5 text-sm font-semibold text-forest transition-colors hover:bg-forest-wash"
                >
                  Read our story
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </motion.div>
              <Link to="/gallery" className="link-underline">
                Visit the gallery <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Product Photography Gallery */}
      <section className="container-page py-16 lg:py-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">From the kitchen &amp; counter</p>
            <h2 className="mt-2 font-display text-3xl text-forest-deep sm:text-4xl">
              Morning light, layered craft.
            </h2>
          </div>
          <Link to="/gallery" className="link-underline">
            Explore full gallery <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div data-gallery-grid className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {homeGallery.map((tile, index) => (
            <Link
              key={tile.id}
              to="/gallery"
              data-gallery-tile
              className={`group flex flex-col overflow-hidden rounded-2xl border border-line bg-cream shadow-[0_8px_24px_-20px_rgba(48,76,43,0.28)] transition-shadow hover:shadow-soft ${
                index === 0 ? 'sm:col-span-2' : ''
              }`}
            >
              <BakeryImage
                src={tile.asset.src}
                srcSmall={tile.asset.srcSmall}
                width={tile.asset.width}
                height={tile.asset.height}
                alt={tile.asset.alt}
                sizes={index === 0 ? '(max-width: 1024px) 100vw, 50vw' : '(max-width: 1024px) 50vw, 25vw'}
                className={index === 0 ? 'aspect-[16/10] w-full' : 'aspect-[4/3] w-full flex-1'}
                imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.04]"
              />
              <div className="flex items-center justify-between gap-2 border-t border-line/70 bg-cream px-4 py-3">
                <p className="text-xs font-semibold text-forest-deep">{tile.label}</p>
                <span className="text-[10px] uppercase tracking-[0.14em] text-muted">
                  {tile.category}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 7. Custom Cake Ordering Section */}
      <section data-custom-section className="relative overflow-hidden bg-forest-deep text-cream">
        <BotanicalSprig className="pointer-events-none absolute -right-10 bottom-0 h-80 w-60 opacity-15" />
        <div className="container-page grid items-center gap-12 py-16 lg:grid-cols-[1fr_1fr] lg:py-24">
          <div data-custom-block>
            <p className="eyebrow text-clay-soft">Custom &amp; corporate orders</p>
            <h2 className="mt-3 max-w-lg text-balance font-display text-4xl leading-tight text-cream">
              A cake for the occasion, quoted properly.
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-cream/80">
              {siteContent.customOrderNote}
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-cream/85">
              {[
                'Custom celebration cakes & botanical tiered designs',
                'Flavor pairing consultations with seasonal fruit & creams',
                'Reference image review & written quotation before baking',
              ].map((item) => (
                <li key={item} className="flex items-center gap-2.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-clay-soft" />
                  {item}
                </li>
              ))}
            </ul>
            <motion.div {...ctaTapProps} className="mt-8 inline-block">
              <Link
                to="/custom-orders"
                className="inline-flex items-center gap-2 rounded-xl bg-clay-warm px-6 py-3.5 text-sm font-semibold text-cream shadow-sm transition-colors hover:bg-clay-deep"
              >
                Order a Custom Cake <ArrowRight className="h-4 w-4" />
              </Link>
            </motion.div>
          </div>

          <div
            data-custom-block
            className="grid grid-cols-1 items-end gap-5 sm:grid-cols-[1.15fr_0.85fr]"
          >
            <div className="overflow-hidden rounded-3xl border border-cream/15 bg-forest">
              <BakeryImage
                src={EDITORIAL_MEDIA.customCelebration.src}
                srcSmall={EDITORIAL_MEDIA.customCelebration.srcSmall}
                width={EDITORIAL_MEDIA.customCelebration.width}
                height={EDITORIAL_MEDIA.customCelebration.height}
                alt={EDITORIAL_MEDIA.customCelebration.alt}
                sizes="(max-width: 1024px) 60vw, 28vw"
                className="aspect-[3/4] w-full"
              />
              <p className="border-t border-cream/10 bg-forest-deep/85 px-4 py-2.5 text-[11px] font-medium text-cream/85">
                Bespoke celebration tiers
              </p>
            </div>
            <div className="overflow-hidden rounded-2xl border border-cream/15 bg-forest">
              <BakeryImage
                src={EDITORIAL_MEDIA.giftPackaging.src}
                srcSmall={EDITORIAL_MEDIA.giftPackaging.srcSmall}
                width={EDITORIAL_MEDIA.giftPackaging.width}
                height={EDITORIAL_MEDIA.giftPackaging.height}
                alt={EDITORIAL_MEDIA.giftPackaging.alt}
                sizes="(max-width: 1024px) 40vw, 20vw"
                className="aspect-[4/3] w-full"
              />
              <p className="border-t border-cream/10 bg-forest-deep/85 px-3.5 py-2.5 text-[11px] font-medium text-cream/85">
                Event &amp; pastry gifting boxes
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Customer Testimonials & Patisserie Notes */}
      <section data-testimonial-section className="border-b border-line bg-paper-deep/45 py-16 lg:py-24">
        <div className="container-page">
          <div className="mx-auto max-w-2xl text-center">
            <p className="eyebrow">Kind words from tables &amp; events</p>
            <h2 className="mt-2 font-display text-3xl text-forest-deep sm:text-4xl">
              Made for mornings and milestones alike.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">
              Illustrative client experiences reflecting how our counter pastries and bespoke cakes are served.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {CLIENT_NOTES.map((entry) => (
              <blockquote
                key={entry.context}
                data-testimonial-card
                className="flex h-full flex-col justify-between rounded-2xl border border-line bg-cream p-6 shadow-[0_10px_24px_-20px_rgba(48,76,43,0.22)]"
              >
                <div>
                  <Quote className="h-5 w-5 text-clay-warm/75" />
                  <p className="mt-4 font-display text-base leading-relaxed text-forest-deep">
                    &ldquo;{entry.quote}&rdquo;
                  </p>
                </div>
                <footer className="mt-6 border-t border-line/70 pt-4">
                  <p className="text-xs font-semibold text-ink-soft">{entry.context}</p>
                  <p className="mt-0.5 text-[11px] uppercase tracking-[0.14em] text-clay">
                    {entry.tag}
                  </p>
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      </section>

      {/* 9. Contact Information & Location */}
      <section data-location-section className="container-page py-16 lg:py-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Visit or write to us</p>
            <h2 className="mt-2 font-display text-3xl text-forest-deep sm:text-4xl">
              Two counters, one kitchen standard.
            </h2>
          </div>
          <Link to="/contact" className="link-underline">
            View contact details &amp; send a note <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid items-stretch gap-6 lg:grid-cols-[1.08fr_0.92fr]">
          <div
            data-location-block
            className="overflow-hidden rounded-3xl border border-line bg-cream shadow-soft"
          >
            <BakeryImage
              src={EDITORIAL_MEDIA.cafeCounter.src}
              srcSmall={EDITORIAL_MEDIA.cafeCounter.srcSmall}
              width={EDITORIAL_MEDIA.cafeCounter.width}
              height={EDITORIAL_MEDIA.cafeCounter.height}
              alt={EDITORIAL_MEDIA.cafeCounter.alt}
              sizes="(max-width: 1024px) 100vw, 54vw"
              className="aspect-[16/10] h-full w-full"
            />
          </div>

          <div data-location-block className="flex flex-col justify-between gap-4">
            {settings.locations.map((location) => (
              <div
                key={location.id}
                className="card flex flex-1 items-start gap-4 p-6 transition-colors hover:border-beige"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-clay-wash text-clay-deep">
                  <MapPin className="h-5 w-5" />
                </span>
                <div>
                  <p className="eyebrow">{location.kind}</p>
                  <p className="mt-1 font-display text-2xl text-forest-deep">{location.name}</p>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    {siteContent.contactAddress && location.id === 'cafe'
                      ? siteContent.contactAddress
                      : 'Location details and counter hours update here whenever published in the bakery workspace.'}
                  </p>
                </div>
              </div>
            ))}

            <div className="card grid gap-3 p-5 text-xs text-ink-soft sm:grid-cols-3">
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                <div>
                  <p className="font-semibold text-forest-deep">Hours</p>
                  <p className="mt-0.5 text-muted">
                    {siteContent.openingHours || 'Published by the bakery'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                <div>
                  <p className="font-semibold text-forest-deep">Telephone</p>
                  <p className="mt-0.5 text-muted">
                    {siteContent.contactPhone || 'On request'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                <div>
                  <p className="font-semibold text-forest-deep">Email</p>
                  <p className="mt-0.5 truncate text-muted">
                    {siteContent.contactEmail || 'Via enquiry form'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
