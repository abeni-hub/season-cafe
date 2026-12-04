export interface MediaAsset {
  src: string;
  srcSmall: string;
  width: number;
  height: number;
  alt: string;
}

export interface ProductMediaMeta extends MediaAsset {
  slug: string;
  artIndex: number;
  category: string;
  note: string;
}

export const PRODUCT_MEDIA: ProductMediaMeta[] = [
  {
    slug: 'vanilla-custard',
    artIndex: 0,
    src: '/assets/bakery/vanilla-custard.jpg',
    srcSmall: '/assets/bakery/vanilla-custard-sm.jpg',
    width: 800,
    height: 533,
    alt: 'Layered vanilla custard sponge slice topped with blackberries and blueberries on a porcelain plate beside fresh figs',
    category: 'Custard',
    note: 'Vanilla custard buttercream & seasonal berries',
  },
  {
    slug: 'chocolate-custard',
    artIndex: 1,
    src: '/assets/bakery/chocolate-custard.jpg',
    srcSmall: '/assets/bakery/chocolate-custard-sm.jpg',
    width: 853,
    height: 1280,
    alt: 'Fluted white ramekin filled with silky dark chocolate custard lifted on a tasting spoon',
    category: 'Custard',
    note: 'Silky dark cocoa custard & rich velvety finish',
  },
  {
    slug: 'mocha',
    artIndex: 2,
    src: '/assets/bakery/mocha.jpg',
    srcSmall: '/assets/bakery/mocha-sm.jpg',
    width: 1280,
    height: 852,
    alt: 'Espresso-soaked cocoa layer cake topped with whipped mocha cream and cocoa dust beside an espresso cup',
    category: 'Custard',
    note: 'Espresso infusion & whipped mocha cream',
  },
  {
    slug: 'mille-feuille',
    artIndex: 3,
    src: '/assets/bakery/mille-feuille.jpg',
    srcSmall: '/assets/bakery/mille-feuille-sm.jpg',
    width: 1280,
    height: 1277,
    alt: 'Layered sponge and poppy-seed patisserie slice finished with feathered dark and white chocolate glaze',
    category: 'Pastry',
    note: 'Layered cream, poppy sponge & marbled glaze',
  },
  {
    slug: 'cream-puffs',
    artIndex: 4,
    src: '/assets/bakery/cream-puffs.jpg',
    srcSmall: '/assets/bakery/cream-puffs-sm.jpg',
    width: 1280,
    height: 852,
    alt: 'Golden baked French choux cream puffs arranged fresh on a white ceramic platter',
    category: 'Choux',
    note: 'Filled to order · box of six',
  },
  {
    slug: 'strawberry-tart',
    artIndex: 5,
    src: '/assets/bakery/strawberry-tart.jpg',
    srcSmall: '/assets/bakery/strawberry-tart-sm.jpg',
    width: 800,
    height: 533,
    alt: 'Fluted golden tartlet piped with whipped cream, dark chocolate drizzle, and fresh raspberry on slate',
    category: 'Fruit Tart',
    note: 'Whipped cream, dark drizzle & fresh red berry',
  },
  {
    slug: 'chocolate-tart',
    artIndex: 6,
    src: '/assets/bakery/chocolate-tart.jpg',
    srcSmall: '/assets/bakery/chocolate-tart-sm.jpg',
    width: 800,
    height: 532,
    alt: 'Three shortcrust dark chocolate ganache tartlets topped with fresh raspberries and mint on a white plate',
    category: 'Ganache Tart',
    note: 'Bittersweet ganache & crisp shortcrust shell',
  },
];

export const EDITORIAL_MEDIA = {
  hero: {
    src: '/assets/bakery/hero-patisserie.jpg',
    srcSmall: '/assets/bakery/hero-patisserie-sm.jpg',
    width: 800,
    height: 531,
    alt: 'White frosted celebration cake with amber caramel drip, macarons, marshmallows, and eucalyptus on a pedestal stand',
  },
  brandCraft: {
    src: '/assets/bakery/brand-craft.jpg',
    srcSmall: '/assets/bakery/brand-craft-sm.jpg',
    width: 800,
    height: 533,
    alt: 'Multi-layer naked cocoa sponge cake filled with vanilla buttercream and fresh figs and berries on a wooden cake stand',
  },
  customCelebration: {
    src: '/assets/bakery/custom-celebration.jpg',
    srcSmall: '/assets/bakery/custom-celebration-sm.jpg',
    width: 800,
    height: 472,
    alt: 'Two-tier white cream celebration cake with dark chocolate drip, fresh berries, and botanical leaves on a pedestal',
  },
  cafeCounter: {
    src: '/assets/bakery/cafe-counter.jpg',
    srcSmall: '/assets/bakery/cafe-counter-sm.jpg',
    width: 1280,
    height: 852,
    alt: 'Layered espresso pastry slice plated beside a porcelain cup of coffee on a woven café cloth',
  },
  giftPackaging: {
    src: '/assets/bakery/gift-packaging.jpg',
    srcSmall: '/assets/bakery/gift-packaging-sm.jpg',
    width: 800,
    height: 574,
    alt: 'Cream-frosted celebration cake edged with cocoa crumbs and crowned with strawberries, blueberries, and macarons',
  },
} as const satisfies Record<string, MediaAsset>;

export type GalleryCategory = 'all' | 'counter' | 'craft' | 'celebration';

export interface GalleryItem {
  id: string;
  category: Exclude<GalleryCategory, 'all'>;
  label: string;
  asset: MediaAsset;
  fallbackCaption: string;
}

export const GALLERY_MEDIA: GalleryItem[] = [
  {
    id: 'gal-chocolate-mousse',
    category: 'counter',
    label: 'Whipped cocoa raspberry cake',
    asset: {
      src: '/assets/bakery/gallery-chocolate-mousse.jpg',
      srcSmall: '/assets/bakery/gallery-chocolate-mousse-sm.jpg',
      width: 800,
      height: 524,
      alt: 'Multi-layer dark chocolate mousse cake slice with piped chocolate peaks and fresh raspberries',
    },
    fallbackCaption: 'Layered dark cocoa sponge and whipped chocolate mousse finished with fresh raspberries.',
  },
  {
    id: 'gal-coconut-vanilla',
    category: 'counter',
    label: 'Snowed vanilla sponge slice',
    asset: {
      src: '/assets/bakery/gallery-coconut-vanilla.jpg',
      srcSmall: '/assets/bakery/gallery-coconut-vanilla-sm.jpg',
      width: 1280,
      height: 852,
      alt: 'Three-layer vanilla sponge cake filled with light cream and dusted with grated coconut beside tea',
    },
    fallbackCaption: 'Three-layer vanilla sponge finished with whipped cream and shaved coconut.',
  },
  {
    id: 'gal-vanilla-custard-bowl',
    category: 'craft',
    label: 'Vanilla bean custard batch',
    asset: {
      src: '/assets/bakery/gallery-vanilla-custard-bowl.jpg',
      srcSmall: '/assets/bakery/gallery-vanilla-custard-bowl-sm.jpg',
      width: 851,
      height: 1280,
      alt: 'Bowls of velvety yellow vanilla bean custard garnished with whole vanilla pods, strawberries, and blueberries',
    },
    fallbackCaption: 'Slow-infused vanilla bean pastry custard set fresh before filling shells.',
  },
  {
    id: 'gal-choux-cream',
    category: 'craft',
    label: 'Sugar-dusted cream puff',
    asset: {
      src: '/assets/bakery/gallery-choux-cream.jpg',
      srcSmall: '/assets/bakery/gallery-choux-cream-sm.jpg',
      width: 1280,
      height: 1280,
      alt: 'Split golden choux pastry puff filled with whipped vanilla cream and dusted with powdered sugar',
    },
    fallbackCaption: 'Crisp choux shells split and piped generously with whipped vanilla cream.',
  },
  {
    id: 'gal-red-velvet',
    category: 'celebration',
    label: 'Crimson velvet celebration tier',
    asset: {
      src: '/assets/bakery/gallery-red-velvet.jpg',
      srcSmall: '/assets/bakery/gallery-red-velvet-sm.jpg',
      width: 800,
      height: 533,
      alt: 'Layered red velvet celebration cake slice with cream cheese piping beside blush floral styling',
    },
    fallbackCaption: 'Bespoke velvet celebration tiers plated with cream cheese swirls and fresh blooms.',
  },
];

export function resolveProductMedia(slug?: string, artIndex?: number): ProductMediaMeta {
  const bySlug = slug ? PRODUCT_MEDIA.find((item) => item.slug === slug) : undefined;
  if (bySlug) return bySlug;
  const idx = typeof artIndex === 'number' ? Math.abs(artIndex) % PRODUCT_MEDIA.length : 0;
  return PRODUCT_MEDIA[idx];
}
