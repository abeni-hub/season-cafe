import { HAS_REMOTE_API } from '@/config/brand';
import type { Product } from '@/types/domain';
import { apiRequest } from '../api/client';
import { synced } from '../api/session';
import {
  createProduct as demoCreateProduct,
  updateProduct as demoUpdateProduct,
  type ProductCreateInput,
  type ProductUpdate,
} from '../catalogService';

export * from '../catalogService';

export function createProduct(input: ProductCreateInput): Product | Promise<Product> {
  if (!HAS_REMOTE_API) return demoCreateProduct(input);
  return (async () => {
    const product = await apiRequest<Product>('/products/', {
      method: 'POST',
      body: input,
    });
    return synced(`Product ${product.name}`, product);
  })();
}

export function updateProduct(id: string, input: ProductUpdate): Product | Promise<Product> {
  if (!HAS_REMOTE_API) return demoUpdateProduct(id, input);
  return (async () => {
    const product = await apiRequest<Product>(`/products/${id}/update/`, {
      method: 'PATCH',
      body: input,
    });
    return synced(`${product.name}`, product);
  })();
}
