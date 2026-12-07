import { useState } from 'react';
import { Camera } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Reveal } from '@/components/shared/Motion';

type Item = { id: string; title: string; category: 'signature' | 'custom' | 'events'; caption: string; image?: string };

const categories = [
  { key: 'all', label: 'All' },
  { key: 'signature', label: 'Signature Products' },
  { key: 'custom', label: 'Custom Cakes' },
  { key: 'events', label: 'Events & Catering' },
] as const;

const galleryImages = [
  'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1535141192574-5d4897c12636?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1565958011703-44f982938187?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1486427944299-d1955d23e34d?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1488477189194-7f321883c0c0?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1556910103-4c5fdd755233?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1517433670267-08b11f3065f8?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80',
];

const items: Item[] = [
  { id: 'g1', title: 'Vanilla Custard, fresh batch', category: 'signature', caption: 'Morning batch at the Home Bakery', image: galleryImages[0] },
  { id: 'g2', title: 'Two-tier celebration cake', category: 'custom', caption: 'Botanical finish, 50th birthday', image: galleryImages[1] },
  { id: 'g3', title: 'Dessert table, corporate event', category: 'events', caption: '120 guests, tarts and cream puffs', image: galleryImages[2] },
  { id: 'g4', title: 'Strawberry tarts, glazed', category: 'signature', caption: 'Seasonal strawberries, daily glaze', image: galleryImages[5] },
  { id: 'g5', title: 'Mille-feuille layers', category: 'signature', caption: 'Puff pastry, laminated in-house', image: galleryImages[4] },
  { id: 'g6', title: 'Ministry reception supply', category: 'events', caption: '450 custard cakes, institutional order', image: galleryImages[3] },
  { id: 'g7', title: 'Chocolate ganache tart', category: 'signature', caption: 'Couverture, sea salt finish', image: galleryImages[8] },
  { id: 'g8', title: 'Wedding cake consultation', category: 'custom', caption: 'Sketch to finished design', image: galleryImages[1] },
  { id: 'g9', title: 'Café counter display', category: 'events', caption: "Today's batch at the Café", image: galleryImages[7] },
];

export function GalleryPage() {
  const [active, setActive] = useState<(typeof categories)[number]['key']>('all');
  const [lightbox, setLightbox] = useState<Item | null>(null);
  const filtered = items.filter((i) => active === 'all' || i.category === active);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-20">
      <Reveal className="text-center max-w-xl mx-auto mb-12">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-terra-500 mb-3">Gallery</p>
        <h1 className="font-display text-display-lg font-semibold text-charcoal">From our kitchen</h1>
        <p className="mt-5 text-charcoal-muted leading-relaxed">
          A look at our baking, our custom work and the events we cater. Tap any image to view it larger.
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

      <motion.div layout className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        <AnimatePresence mode="popLayout">
          {filtered.map((item) => (
            <motion.figure
              key={item.id}
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.3 }}
              onClick={() => setLightbox(item)}
              className={`rounded-card overflow-hidden border border-beige-200 shadow-soft hover:shadow-lift transition-shadow cursor-pointer ${
                item.id === 'g1' || item.id === 'g6' ? 'sm:row-span-2' : ''
              } h-64 group`}
            >
              <div className="relative w-full h-full">
                {item.image ? (
                  <img src={item.image} alt={item.title} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
                ) : (
                  <div className="w-full h-full bg-beige-100 flex items-center justify-center">
                    <Camera className="w-8 h-8 text-charcoal-muted" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-charcoal/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-5">
                  <figcaption>
                    <p className="text-white font-medium text-sm">{item.title}</p>
                    <p className="text-white/70 text-xs mt-0.5">{item.caption}</p>
                  </figcaption>
                </div>
              </div>
            </motion.figure>
          ))}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence>
        {lightbox && (
          <motion.div
            className="fixed inset-0 z-50 bg-charcoal/90 backdrop-blur-sm flex items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(null)}
          >
            <motion.figure
              className="max-w-3xl w-full"
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
            >
              {lightbox.image && (
                <img src={lightbox.image} alt={lightbox.title} className="w-full max-h-[75vh] object-contain rounded-xl" />
              )}
              <figcaption className="mt-4 text-center">
                <p className="text-cream-100 font-medium">{lightbox.title}</p>
                <p className="text-cream-200/60 text-sm mt-1">{lightbox.caption}</p>
              </figcaption>
            </motion.figure>
            <button
              onClick={() => setLightbox(null)}
              className="absolute top-5 right-5 text-cream-100/80 hover:text-white text-sm"
              aria-label="Close"
            >
              Close ✕
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
