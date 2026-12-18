import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { catalogApi, type CatalogCategory } from '@/services/catalogApi';
import type { Product } from '@/types';
import { ProductArt } from '@/components/shared/ProductArt';
import { Reveal, StaggerGroup, StaggerItem } from '@/components/shared/Motion';
import { Skeleton, EmptyState } from '@/components/ui';
import { Link } from 'react-router-dom';

export function ProductsPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [publicCategories, setPublicCategories] = useState<CatalogCategory[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [active, setActive] = useState<string>('all');

  useEffect(() => {
    let cancelled = false;
    void catalogApi.listPublicCategories()
      .then((rows) => { if (!cancelled) setPublicCategories(rows); })
      .catch(() => { if (!cancelled) setPublicCategories([]); });
    return () => { cancelled = true; };
  }, []);

  const categories: { key: string; label: string }[] = [
    { key: 'all', label: 'All' },
    ...publicCategories.map((c) => ({ key: c.slug, label: c.name })),
  ];

  useEffect(() => {
    let cancelled = false;
    setProducts(null);
    setLoadError(null);
    void catalogApi.listPublicProducts(active === 'all' ? undefined : { category__slug: active })
      .then((rows) => { if (!cancelled) setProducts(rows); })
      .catch((error: unknown) => {
        if (!cancelled) {
          setProducts([]);
          setLoadError(error instanceof Error ? error.message : 'Products could not be loaded.');
        }
      });
    return () => { cancelled = true; };
  }, [active]);

  const filtered = products;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-20">
      <Reveal className="text-center max-w-xl mx-auto mb-12">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-terra-500 mb-3">The Regulars</p>
        <h1 className="font-display text-display-lg font-semibold text-charcoal">Our Products</h1>
        <p className="mt-5 text-charcoal-muted leading-relaxed">
          Seven classics, baked fresh every morning. Available at our Café counter and Home Bakery —
          or order ahead for pickup and delivery.
        </p>
      </Reveal>

      <Reveal delay={0.15} className="flex flex-wrap justify-center gap-2 mb-12">
        {categories.map((c) => (
          <button
            key={c.key}
            onClick={() => setActive(c.key)}
            className={`px-5 py-2.5 rounded-full text-sm font-medium transition-all ${
              active === c.key ? 'bg-green-600 text-white shadow-soft' : 'bg-white border border-beige-300 text-charcoal-soft hover:bg-beige-100'
            }`}
          >
            {c.label}
          </button>
        ))}
      </Reveal>

      {!filtered ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-96 rounded-card" />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState title={loadError ? 'Products are unavailable right now' : 'No products in this category yet'} description={loadError ?? 'Check back soon — our bakers are always refining.'} />
      ) : (
        <StaggerGroup className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((p) => (
            <StaggerItem key={p.id}>
              <article className="group bg-white rounded-card border border-beige-200 shadow-soft hover:shadow-lift transition-all duration-300 overflow-hidden flex flex-col hover:-translate-y-1">
                <div className="overflow-hidden">
                  <ProductArt product={p} className="h-60 w-full" />
                </div>
                <div className="p-6 flex flex-col flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-display text-xl font-semibold text-charcoal">{p.name}</h2>
                    {!p.available && (
                      <span className="text-xs font-medium text-terra-600 bg-terra-50 border border-terra-200 rounded-full px-2.5 py-0.5 whitespace-nowrap">
                        Sold out today
                      </span>
                    )}
                  </div>
                  <p className="mt-2.5 text-sm text-charcoal-muted leading-relaxed flex-1">{p.description}</p>
                  <div className="mt-6 flex items-center justify-between">
                    <p className="font-display text-xl font-semibold text-green-700">
                      ETB {p.price.toLocaleString()}
                      <span className="text-xs font-body font-normal text-charcoal-muted"> · per piece</span>
                    </p>
                    <Link
                      to="/contact"
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-terra-600 hover:text-terra-700 group/btn"
                    >
                      Order <ArrowRight className="w-4 h-4 group-hover/btn:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>
                </div>
              </article>
            </StaggerItem>
          ))}
        </StaggerGroup>
      )}

      <Reveal delay={0.2} className="mt-16 bg-beige-100 rounded-2xl p-10 text-center">
        <h2 className="font-display text-2xl font-semibold text-charcoal">Looking for something one-of-a-kind?</h2>
        <p className="mt-3 text-charcoal-muted text-sm max-w-lg mx-auto leading-relaxed">
          Custom celebration cakes, corporate dessert tables and bulk institutional orders are quoted separately —
          tell us your date and quantity.
        </p>
        <Link
          to="/custom-orders"
          className="mt-6 inline-flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white rounded-full px-7 h-12 font-medium transition-all hover:shadow-lift group"
        >
          Request a Quotation <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </Reveal>
    </div>
  );
}
