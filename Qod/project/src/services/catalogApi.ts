import { apiClient } from '@/services/http';
import type { PriceHistoryEntry, Product, ProductVariant } from '@/types';

export interface CatalogCategory {
  id: string;
  slug: string;
  name: string;
  nameAm: string;
  displayOrder: number;
  active: boolean;
}

interface CategoryDto {
  id: string;
  slug: string;
  name: string;
  name_am: string;
  display_order?: number;
  is_active: boolean;
}

interface UnitDto {
  id: string;
  code: string;
  is_active: boolean;
}

interface VariantDto {
  id: string;
  sku: string;
  name: string;
  name_am: string;
  price_etb: string;
  prep_minutes: number | null;
  is_default: boolean;
  is_active: boolean;
}

interface ProductDto {
  id: string;
  code: string;
  category: { slug: string };
  unit: { code: string };
  name: string;
  name_am: string;
  description: string;
  base_price_etb: string;
  cost_per_unit_etb: string;
  prep_minutes: number;
  image_url: string;
  available: boolean;
  visible_on_website: boolean;
  is_active: boolean;
  variants: Array<{
    id: string;
    sku: string;
    name: string;
    name_am: string;
    price_etb: string;
    prep_minutes: number | null;
    is_default: boolean;
    is_active: boolean;
  }>;
}

interface PublicProductDto {
  id: string;
  name: string;
  name_am: string;
  description: string;
  price: string;
  prep_minutes: number;
  image_url: string;
  available: boolean;
  category: string;
}

interface PriceHistoryDto {
  id: string;
  product_id: string;
  old_price_etb: string;
  new_price_etb: string;
  changed_by_name: string;
  changed_at: string;
}

function mapCategory(row: CategoryDto): CatalogCategory {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameAm: row.name_am ?? '',
    displayOrder: row.display_order ?? 0,
    active: row.is_active ?? true,
  };
}

function slugifyCategoryName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 44);
  return base || `cat-${Date.now().toString(36)}`;
}

const amount = (value: string | number) => Number(value || 0);

function mapProduct(dto: ProductDto): Product {
  return {
    id: dto.id,
    name: dto.name,
    nameAm: dto.name_am || undefined,
    description: dto.description,
    price: amount(dto.base_price_etb),
    costPerUnit: amount(dto.cost_per_unit_etb),
    prepMinutes: dto.prep_minutes,
    imageUrl: dto.image_url || undefined,
    available: dto.available,
    visibleOnWebsite: dto.visible_on_website,
    category: dto.category.slug,
    isActive: dto.is_active,
    variants: dto.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      name: variant.name,
      nameAm: variant.name_am || undefined,
      price: amount(variant.price_etb),
      prepMinutes: variant.prep_minutes ?? undefined,
      isDefault: variant.is_default,
      isActive: variant.is_active,
    })),
  };
}

function mapPublicProduct(dto: PublicProductDto): Product {
  return {
    id: dto.id,
    name: dto.name,
    nameAm: dto.name_am || undefined,
    description: dto.description,
    price: amount(dto.price),
    costPerUnit: 0,
    prepMinutes: dto.prep_minutes,
    imageUrl: dto.image_url || undefined,
    available: dto.available,
    visibleOnWebsite: true,
    category: dto.category,
    isActive: true,
  };
}

export const catalogApi = {
  async listProducts(filters: {
    search?: string; category__slug?: string; available?: boolean; visible_on_website?: boolean; is_active?: boolean;
  } = {}): Promise<Product[]> {
    const rows = await apiClient.getAllPages<ProductDto>('/catalog/products/', {
      query: { is_active: true, ...filters },
    });
    return rows.map(mapProduct);
  },

  async getProduct(id: string): Promise<Product> {
    return mapProduct(await apiClient.get<ProductDto>(`/catalog/products/${id}/`));
  },

  async listPublicProducts(query?: { search?: string; category__slug?: string }): Promise<Product[]> {
    const rows = await apiClient.getAllPages<PublicProductDto>('/website/products/', {
      skipAuth: true,
      query,
    });
    return rows.map(mapPublicProduct);
  },

  async listPublicCategories(): Promise<CatalogCategory[]> {
    const rows = await apiClient.getAllPages<CategoryDto>('/website/categories/', {
      skipAuth: true,
    });
    return rows.map((row) => mapCategory({ ...row, is_active: true }));
  },

  async listCategories(activeOnly = true): Promise<CatalogCategory[]> {
    const rows = await apiClient.getAllPages<CategoryDto>('/catalog/categories/', {
      query: activeOnly ? { is_active: true } : undefined,
    });
    return rows.map(mapCategory);
  },

  async createCategory(input: {
    name: string;
    nameAm?: string;
    slug?: string;
    displayOrder?: number;
  }): Promise<CatalogCategory> {
    const row = await apiClient.post<CategoryDto>('/catalog/categories/', {
      name: input.name.trim(),
      name_am: input.nameAm?.trim() ?? '',
      slug: input.slug?.trim() || slugifyCategoryName(input.name),
      display_order: input.displayOrder ?? 0,
      is_active: true,
    });
    return mapCategory(row);
  },

  async updateCategory(
    id: string,
    patch: Partial<{ name: string; nameAm: string; displayOrder: number; active: boolean }>
  ): Promise<CatalogCategory> {
    const body: Record<string, unknown> = {};
    if (patch.name !== undefined) body.name = patch.name.trim();
    if (patch.nameAm !== undefined) body.name_am = patch.nameAm.trim();
    if (patch.displayOrder !== undefined) body.display_order = patch.displayOrder;
    if (patch.active !== undefined) body.is_active = patch.active;
    const row = await apiClient.patch<CategoryDto>(`/catalog/categories/${id}/`, body);
    return mapCategory(row);
  },

  async deleteCategory(id: string): Promise<void> {
    await apiClient.delete(`/catalog/categories/${id}/`);
  },

  async listUnits(): Promise<Array<{ id: string; code: string; active: boolean }>> {
    const rows = await apiClient.getAllPages<UnitDto>('/catalog/units/', { query: { is_active: true } });
    return rows.map((row) => ({ id: row.id, code: row.code, active: row.is_active }));
  },

  async listVariants(filters: { product_id?: string; is_active?: boolean } = {}): Promise<ProductVariant[]> {
    const rows = await apiClient.getAllPages<VariantDto>('/catalog/variants/', { query: filters });
    return rows.map((row) => ({
      id: row.id, sku: row.sku, name: row.name, nameAm: row.name_am || undefined,
      price: amount(row.price_etb), prepMinutes: row.prep_minutes ?? undefined,
      isDefault: row.is_default, isActive: row.is_active,
    }));
  },

  async createVariant(input: {
    productId: string; sku: string; name: string; nameAm?: string; price: number;
    prepMinutes?: number; isDefault?: boolean;
  }): Promise<ProductVariant> {
    const row = await apiClient.post<VariantDto & { product_id: string }>(`/catalog/variants/`, {
      product_id: input.productId, sku: input.sku, name: input.name, name_am: input.nameAm ?? '',
      price_etb: input.price.toFixed(2), prep_minutes: input.prepMinutes ?? null,
      is_default: input.isDefault ?? false, is_active: true,
    });
    return {
      id: row.id, sku: row.sku, name: row.name, nameAm: row.name_am || undefined,
      price: amount(row.price_etb), prepMinutes: row.prep_minutes ?? undefined,
      isDefault: row.is_default, isActive: row.is_active,
    };
  },

  async updateVariant(id: string, patch: Partial<{
    sku: string; name: string; nameAm: string; price: number; prepMinutes: number | null;
    isDefault: boolean; isActive: boolean;
  }>): Promise<ProductVariant> {
    const body: Record<string, unknown> = {};
    if (patch.sku !== undefined) body.sku = patch.sku;
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.nameAm !== undefined) body.name_am = patch.nameAm;
    if (patch.price !== undefined) body.price_etb = patch.price.toFixed(2);
    if (patch.prepMinutes !== undefined) body.prep_minutes = patch.prepMinutes;
    if (patch.isDefault !== undefined) body.is_default = patch.isDefault;
    if (patch.isActive !== undefined) body.is_active = patch.isActive;
    const row = await apiClient.patch<VariantDto>(`/catalog/variants/${id}/`, body);
    return {
      id: row.id, sku: row.sku, name: row.name, nameAm: row.name_am || undefined,
      price: amount(row.price_etb), prepMinutes: row.prep_minutes ?? undefined,
      isDefault: row.is_default, isActive: row.is_active,
    };
  },

  async createProduct(input: Omit<Product, 'id'>): Promise<Product> {
    const [categories, initialUnits] = await Promise.all([
      this.listCategories(),
      apiClient.getAllPages<UnitDto>('/catalog/units/', { query: { is_active: true } }),
    ]);
    const category = categories.find((item) => item.slug === input.category);
    if (!category) throw new Error('Create and select an active product category first.');
    let unit = initialUnits.find((item) => item.code.toLowerCase() === 'pcs') ?? initialUnits[0];
    if (!unit) {
      unit = await apiClient.post<UnitDto>('/catalog/units/', {
        code: 'pcs',
        name: 'Pieces',
        is_fractional: false,
        is_active: true,
      });
    }
    const slug = input.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
    const code = slug || `prod-${Date.now().toString(36)}`;
    const dto = await apiClient.post<ProductDto>('/catalog/products/', {
      code,
      category_id: category.id,
      unit_id: unit.id,
      name: input.name,
      name_am: input.nameAm ?? '',
      description: input.description,
      base_price_etb: input.price.toFixed(2),
      prep_minutes: input.prepMinutes ?? 45,
      image_url: input.imageUrl ?? '',
      available: input.available,
      visible_on_website: input.visibleOnWebsite,
      is_active: true,
    });
    return mapProduct(dto);
  },

  async updateProduct(id: string, current: Product, patch: Partial<Product>): Promise<Product> {
    const body: Record<string, unknown> = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.nameAm !== undefined) body.name_am = patch.nameAm ?? '';
    if (patch.description !== undefined) body.description = patch.description;
    if (patch.price !== undefined) body.base_price_etb = patch.price.toFixed(2);
    if (patch.prepMinutes !== undefined) body.prep_minutes = patch.prepMinutes;
    if (patch.imageUrl !== undefined) body.image_url = patch.imageUrl ?? '';
    if (patch.available !== undefined) body.available = patch.available;
    if (patch.visibleOnWebsite !== undefined) body.visible_on_website = patch.visibleOnWebsite;
    if (patch.isActive !== undefined) body.is_active = patch.isActive;
    if (patch.category !== undefined && patch.category !== current.category) {
      const category = (await this.listCategories()).find((item) => item.slug === patch.category);
      if (!category) throw new Error('Select an active product category.');
      body.category_id = category.id;
    }
    return mapProduct(await apiClient.patch<ProductDto>(`/catalog/products/${id}/`, body));
  },

  async deactivateProduct(id: string, current: Product): Promise<Product> {
    return this.updateProduct(id, current, { isActive: false, available: false, visibleOnWebsite: false });
  },

  async uploadProductImage(id: string, file: File): Promise<Product> {
    const formData = new FormData();
    formData.append('image', file);
    return mapProduct(await apiClient.post<ProductDto>(`/catalog/products/${id}/image/`, formData));
  },

  async deleteProductImage(id: string): Promise<Product> {
    return mapProduct(await apiClient.delete<ProductDto>(`/catalog/products/${id}/image/`));
  },

  async listPriceHistory(productId: string): Promise<PriceHistoryEntry[]> {
    const rows = await apiClient.getAllPages<PriceHistoryDto>(`/catalog/products/${productId}/price-history/`);
    return rows.map((row) => ({
      id: row.id,
      productId: row.product_id,
      productName: '',
      oldPrice: amount(row.old_price_etb),
      newPrice: amount(row.new_price_etb),
      changedBy: row.changed_by_name,
      changedAt: row.changed_at,
    }));
  },
};
