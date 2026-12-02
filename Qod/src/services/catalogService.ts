import type { Product, ProductCategory, ProductPriceHistory } from '@/types/domain';
import { getDb, mutateDb } from './demo/store';
import { AppError } from './errors';
import { requirePermission } from './guard';
import { requireNonEmpty } from './helpers';
import { nowIso } from '@/utils/date';
import { uid } from '@/utils/id';

export function listProducts(): Product[] {
  return [...getDb().products].sort((a, b) => a.sortOrder - b.sortOrder);
}

export function listPublishedProducts(): Product[] {
  return listProducts().filter((product) => product.isPublished && product.isActive !== false);
}

export function getProductById(id: string): Product | undefined {
  return getDb().products.find((product) => product.id === id);
}

export function getProductBySlug(slug: string): Product | undefined {
  return getDb().products.find((product) => product.slug === slug);
}

export function listProductPriceHistory(productId?: string): ProductPriceHistory[] {
  const history = getDb().priceHistory ?? [];
  const filtered = productId ? history.filter((h) => h.productId === productId) : history;
  return [...filtered].sort(
    (a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime(),
  );
}

export interface ProductCreateInput {
  name: string;
  category?: ProductCategory;
  unit?: string;
  tagline?: string;
  description?: string;
  imageUrl?: string;
  priceCents: number;
  prepMinutes?: number;
  isActive?: boolean;
  isPublished?: boolean;
  isAvailable?: boolean;
}

export function createProduct(input: ProductCreateInput): Product {
  const actor = requirePermission('products.manage');
  const name = requireNonEmpty(input.name, 'Product name is required.');
  if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
    throw new AppError('Selling price must be greater than zero.');
  }
  return mutateDb((draft) => {
    if (draft.products.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      throw new AppError(`Product "${name}" already exists.`);
    }
    const sortOrder = draft.products.length + 1;
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`;
    const product: Product = {
      id: uid('prod'),
      name,
      slug,
      category: input.category ?? 'cakes',
      unit: input.unit?.trim() || 'piece',
      tagline: input.tagline?.trim() || '',
      description: input.description?.trim() || '',
      imageUrl: input.imageUrl?.trim() || undefined,
      priceCents: input.priceCents,
      prepMinutes: Math.max(1, Math.round(input.prepMinutes ?? 30)),
      isActive: input.isActive ?? true,
      isPublished: input.isPublished ?? true,
      isAvailable: input.isAvailable ?? true,
      artIndex: sortOrder % 7,
      sortOrder,
    };
    draft.products.push(product);
    draft.inventoryItems.push({
      id: uid('fin'),
      sku: `FG-${String(sortOrder).padStart(3, '0')}`,
      name: product.name,
      kind: 'finished',
      unit: 'pcs',
      costPerUnitCents: 0,
      reorderLevel: 2,
      productId: product.id,
      isActive: product.isActive,
    });
    draft.activity.unshift({
      id: uid('act'),
      message: `Product ${product.name} created by ${actor.name}.`,
      actor: actor.name,
      createdAt: nowIso(),
    });
    return product;
  });
}

export interface ProductUpdate {
  name?: string;
  category?: ProductCategory;
  unit?: string;
  description?: string;
  tagline?: string;
  imageUrl?: string;
  priceCents?: number;
  prepMinutes?: number;
  priceChangeReason?: string;
  isActive?: boolean;
  isPublished?: boolean;
  isAvailable?: boolean;
}

export function updateProduct(id: string, input: ProductUpdate): Product {
  const actor = requirePermission('products.manage');
  return mutateDb((draft) => {
    const product = draft.products.find((entry) => entry.id === id);
    if (!product) throw new AppError('Product not found.');
    if (input.name !== undefined) {
      product.name = requireNonEmpty(input.name, 'Product name cannot be empty.');
    }
    if (input.category !== undefined) product.category = input.category;
    if (input.unit !== undefined) product.unit = input.unit.trim() || 'piece';
    if (input.description !== undefined) product.description = input.description.trim();
    if (input.tagline !== undefined) product.tagline = input.tagline.trim();
    if (input.imageUrl !== undefined) product.imageUrl = input.imageUrl.trim() || undefined;
    if (input.priceCents !== undefined) {
      if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
        throw new AppError('Price must be a positive amount.');
      }
      if (input.priceCents !== product.priceCents) {
        if (!draft.priceHistory) draft.priceHistory = [];
        draft.priceHistory.unshift({
          id: uid('ph'),
          productId: product.id,
          oldPriceCents: product.priceCents,
          newPriceCents: input.priceCents,
          changedBy: actor.name,
          reason: input.priceChangeReason?.trim() || 'Catalogue price update',
          changedAt: nowIso(),
        });
        product.priceCents = input.priceCents;
      }
    }
    if (input.prepMinutes !== undefined) {
      if (!Number.isFinite(input.prepMinutes) || input.prepMinutes < 1) {
        throw new AppError('Prep time must be at least 1 minute.');
      }
      product.prepMinutes = Math.round(input.prepMinutes);
    }
    if (input.isActive !== undefined) product.isActive = input.isActive;
    if (input.isPublished !== undefined) product.isPublished = input.isPublished;
    if (input.isAvailable !== undefined) product.isAvailable = input.isAvailable;

    draft.activity.unshift({
      id: uid('act'),
      message: `${product.name} updated by ${actor.name}.`,
      actor: actor.name,
      createdAt: nowIso(),
    });
    return product;
  });
}
