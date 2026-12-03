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
    width: 1200,
    height: 900,
    alt: 'Warm golden caramelized vanilla custard tarts arranged fresh on a pastry tray',
    category: 'Custard',
    note: 'Madagascar vanilla bean & crisp flaky crust',
  },
  {
    slug: 'chocolate-custard',
    artIndex: 1,
    src: '/assets/bakery/chocolate-custard.jpg',
    srcSmall: '/assets/bakery/chocolate-custard-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Choux pastries filled with rich chocolate pastry cream and cocoa glaze on white porcelain platters',
    category: 'Custard',
    note: 'Dark chocolate custard & cocoa glaze',
  },
  {
    slug: 'mocha',
    artIndex: 2,
    src: '/assets/bakery/mocha.jpg',
    srcSmall: '/assets/bakery/mocha-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Layered espresso chocolate ganache pastry topped with cocoa truffle beside a ceramic cup of coffee',
    category: 'Custard',
    note: 'Espresso infusion & dark chocolate ganache',
  },
  {
    slug: 'mille-feuille',
    artIndex: 3,
    src: '/assets/bakery/mille-feuille.jpg',
    srcSmall: '/assets/bakery/mille-feuille-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Crisp layered vanilla mille-feuille dusted with powdered sugar on a forest green ceramic plate',
    category: 'Pastry',
    note: 'Laminated butter pastry & diplomat cream',
  },
  {
    slug: 'cream-puffs',
    artIndex: 4,
    src: '/assets/bakery/cream-puffs.jpg',
    srcSmall: '/assets/bakery/cream-puffs-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Glazed artisanal French choux cream puffs arranged on patisserie display stands',
    category: 'Choux',
    note: 'Filled to order · box of six',
  },
  {
    slug: 'strawberry-tart',
    artIndex: 5,
    src: '/assets/bakery/strawberry-tart.jpg',
    srcSmall: '/assets/bakery/strawberry-tart-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Fluted golden shortcrust tart filled with pale vanilla custard and ripe sliced strawberries on sage linen',
    category: 'Fruit Tart',
    note: 'Seasonal berries & vanilla crème pâtissière',
  },
  {
    slug: 'chocolate-tart',
    artIndex: 6,
    src: '/assets/bakery/chocolate-tart.jpg',
    srcSmall: '/assets/bakery/chocolate-tart-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Bittersweet dark chocolate ganache tart with a clean cut slice served on pale stoneware',
    category: 'Ganache Tart',
    note: 'Bittersweet ganache & crisp cocoa shell',
  },
];

export const EDITORIAL_MEDIA = {
  hero: {
    src: '/assets/bakery/hero-patisserie.jpg',
    srcSmall: '/assets/bakery/hero-patisserie-sm.jpg',
    width: 1440,
    height: 960,
    alt: 'Artisan wooden and marble patisserie display counter stocked with fresh fruit tarts, cakes, and pastries',
  },
  brandCraft: {
    src: '/assets/bakery/brand-craft.jpg',
    srcSmall: '/assets/bakery/brand-craft-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Pastry baker kneading floured dough by hand on a natural oak workbench',
  },
  customCelebration: {
    src: '/assets/bakery/custom-celebration.jpg',
    srcSmall: '/assets/bakery/custom-celebration-sm.jpg',
    width: 960,
    height: 1200,
    alt: 'Tiered ivory celebration cake accented with fresh white botanical blooms on a warm walnut table',
  },
  cafeCounter: {
    src: '/assets/bakery/cafe-counter.jpg',
    srcSmall: '/assets/bakery/cafe-counter-sm.jpg',
    width: 1440,
    height: 900,
    alt: 'Flaky golden sesame croissant paired with a ceramic coffee cup in soft morning window light',
  },
  giftPackaging: {
    src: '/assets/bakery/gift-packaging.jpg',
    srcSmall: '/assets/bakery/gift-packaging-sm.jpg',
    width: 1200,
    height: 900,
    alt: 'Hand-tied parchment wrapped butter croissants accented with fresh lavender and rosemary on wood',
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
    id: 'gal-croissants',
    category: 'craft',
    label: 'Morning lamination tray',
    asset: {
      src: '/assets/bakery/gallery-morning-croissants.jpg',
      srcSmall: '/assets/bakery/gallery-morning-croissants-sm.jpg',
      width: 1440,
      height: 900,
      alt: 'Rows of freshly baked flaky butter croissants cooling on parchment paper',
    },
    fallbackCaption: 'Flaky laminated butter pastry pulled warm from the deck oven.',
  },
  {
    id: 'gal-berry-patisserie',
    category: 'counter',
    label: 'Seasonal berry brioche',
    asset: {
      src: '/assets/bakery/gallery-berry-patisserie.jpg',
      srcSmall: '/assets/bakery/gallery-berry-patisserie-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Sugar-crusted laminated pastry filled with cream and fresh berries on handmade stoneware',
    },
    fallbackCaption: 'Seasonal berry pastries served alongside almond croissants.',
  },
  {
    id: 'gal-celebration-berries',
    category: 'celebration',
    label: 'Tiered berry celebration',
    asset: {
      src: '/assets/bakery/gallery-celebration-berries.jpg',
      srcSmall: '/assets/bakery/gallery-celebration-berries-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Three-tier smooth white cream cake decorated with strawberries, blueberries, and mint leaves',
    },
    fallbackCaption: 'Multi-tier botanical celebration cakes finished with fresh berries.',
  },
  {
    id: 'gal-fruit-tartlet',
    category: 'counter',
    label: 'Glazed berry tartlet',
    asset: {
      src: '/assets/bakery/gallery-fruit-tartlet.jpg',
      srcSmall: '/assets/bakery/gallery-fruit-tartlet-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Crisp sablé fruit tartlet topped with glossy raspberries and blueberries on oak wood',
    },
    fallbackCaption: 'Shortcrust pastry shells glazed to preserve peak berry brightness.',
  },
  {
    id: 'gal-glazed-napoleon',
    category: 'counter',
    label: 'Marbled Napoleon glaze',
    asset: {
      src: '/assets/bakery/gallery-glazed-napoleon.jpg',
      srcSmall: '/assets/bakery/gallery-glazed-napoleon-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Classic crisp mille-feuille topped with feathered cocoa and white fondant icing',
    },
    fallbackCaption: 'Traditional hand-feathered fondant glaze over crisp puff pastry.',
  },
  {
    id: 'gal-choux-oven',
    category: 'craft',
    label: 'Freshly baked choux',
    asset: {
      src: '/assets/bakery/gallery-choux-oven.jpg',
      srcSmall: '/assets/bakery/gallery-choux-oven-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Tray of airy golden baked choux pastry puffs resting on parchment paper',
    },
    fallbackCaption: 'Golden hollow choux shells cooled before piping to order.',
  },
  {
    id: 'gal-espresso-dome',
    category: 'craft',
    label: 'Morning café pairing',
    asset: {
      src: '/assets/bakery/gallery-espresso-dome.jpg',
      srcSmall: '/assets/bakery/gallery-espresso-dome-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Ceramic cup of rosette latte beside a chocolate pastry on a marble café table',
    },
    fallbackCaption: 'Specialty coffee poured alongside counter patisserie on marble.',
  },
  {
    id: 'gal-cocoa-tiramisu',
    category: 'celebration',
    label: 'Cocoa espresso plate',
    asset: {
      src: '/assets/bakery/gallery-cocoa-tiramisu.jpg',
      srcSmall: '/assets/bakery/gallery-cocoa-tiramisu-sm.jpg',
      width: 1200,
      height: 900,
      alt: 'Layered espresso pastry dusted generously with cocoa powder on a square ceramic plate',
    },
    fallbackCaption: 'Delicate espresso and dark cocoa finishes plated to order.',
  },
];

export function resolveProductMedia(slug?: string, artIndex?: number): ProductMediaMeta {
  const bySlug = slug ? PRODUCT_MEDIA.find((item) => item.slug === slug) : undefined;
  if (bySlug) return bySlug;
  const idx = typeof artIndex === 'number' ? Math.abs(artIndex) % PRODUCT_MEDIA.length : 0;
  return PRODUCT_MEDIA[idx];
}
