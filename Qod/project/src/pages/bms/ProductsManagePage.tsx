import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChefHat,
  CookingPot,
  Edit3,
  Eye,
  EyeOff,
  History,
  Info,
  Plus,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui';
import { ProductArt } from '@/components/shared/ProductArt';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { createIdempotencyKey, extractErrorMessage } from '@/services/http';
import { catalogApi, type CatalogCategory } from '@/services/catalogApi';
import { inventoryApi } from '@/services/inventoryApi';
import { productionApi, type RecipeRecord } from '@/services/productionApi';
import { validateImageFile } from '@/utils/imageValidation';
import type { Product } from '@/types';

interface ProductDraft {
  name: string;
  nameAm: string;
  description: string;
  price: string;
  prepMinutes: string;
  category: Product['category'];
  available: boolean;
  visibleOnWebsite: boolean;
}

interface RecipeDraftLine {
  materialId: string;
  quantity: string;
}

const emptyDraft: ProductDraft = {
  name: '',
  nameAm: '',
  description: '',
  price: '900',
  prepMinutes: '45',
  category: '',
  available: true,
  visibleOnWebsite: true,
};

export function ProductsManagePage() {
  const {
    products,
    priceHistory,
    productCategories,
    productsLoading,
    productsError,
    reloadProducts,
    reloadInventory,
    rawMaterials,
    inventoryStockRows,
    branches,
    activeBranchId,
    createProduct,
    updateProduct,
    deleteProduct,
    createProductCategory,
    updateProductCategory,
    deleteProductCategory,
  } = useAdminStore();
  const { currentUser, hasPermission } = useAdminAuth();
  const { language, t, formatEtb, productName } = useI18n();
  const toast = useToast();

  const isOwner = currentUser?.role === 'owner';
  const canManage = hasPermission('catalogue.manage');
  const canManageRecipes = hasPermission('recipes.manage');
  const canManageInventory = hasPermission('inventory.manage');
  const canProduce = hasPermission('production.manage') || hasPermission('batches.create');
  const canReadRecipes =
    canManageRecipes || hasPermission('production.view') || hasPermission('batches.view');

  const [recipes, setRecipes] = useState<RecipeRecord[]>([]);
  const reloadRecipes = async () => {
    if (!canReadRecipes) {
      setRecipes([]);
      return;
    }
    try {
      setRecipes(await productionApi.listRecipes());
    } catch {
      setRecipes([]);
    }
  };

  useEffect(() => {
    void reloadRecipes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canReadRecipes]);

  const recipesByProductId = useMemo(() => {
    const map = new Map<string, RecipeRecord>();
    for (const r of recipes) {
      if (!map.has(r.productId)) map.set(r.productId, r);
    }
    return map;
  }, [recipes]);

  // Create / Edit Modal + embedded Recipe builder state
  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);

  const [includeRecipe, setIncludeRecipe] = useState(false);
  const [yieldUnits, setYieldUnits] = useState('10');
  const [packagingCost, setPackagingCost] = useState('0');
  const [labourCost, setLabourCost] = useState('0');
  const [recipeLines, setRecipeLines] = useState<RecipeDraftLine[]>([]);
  const [openingBranchId, setOpeningBranchId] = useState('');
  const [openingStockQty, setOpeningStockQty] = useState('0');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);

  // Details & Make Modal state
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [makeBranchId, setMakeBranchId] = useState('');
  const [makeQty, setMakeQty] = useState('1');
  const [makeConsumeMaterials, setMakeConsumeMaterials] = useState(true);
  const [makeNote, setMakeNote] = useState('');
  const [makingBusy, setMakingBusy] = useState(false);
  const makeKeyRef = useRef<string | null>(null);

  // Owner-only Product Category manager state
  const [catFilter, setCatFilter] = useState<string>('all');
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [allCategories, setAllCategories] = useState<CatalogCategory[]>([]);
  const [catLoading, setCatLoading] = useState(false);
  const [catSaving, setCatSaving] = useState(false);
  const [editingCat, setEditingCat] = useState<CatalogCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [catNameAm, setCatNameAm] = useState('');
  const [catOrder, setCatOrder] = useState('0');

  const categoryBySlug = useMemo(() => {
    const map = new Map<string, CatalogCategory>();
    for (const c of productCategories) map.set(c.slug, c);
    return map;
  }, [productCategories]);

  const categoryLabel = (slug: string) => {
    const match = categoryBySlug.get(slug);
    if (!match) return slug || 'Uncategorized';
    return language === 'am' ? match.nameAm || match.name : match.name;
  };

  const loadAllCategories = async () => {
    setCatLoading(true);
    try {
      setAllCategories(await catalogApi.listCategories(false));
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Categories could not be loaded.'), 'error');
    } finally {
      setCatLoading(false);
    }
  };

  const openCategoryManager = () => {
    setEditingCat(null);
    setCatName('');
    setCatNameAm('');
    setCatOrder(String(productCategories.length + 1));
    setCatModalOpen(true);
    void loadAllCategories();
  };

  const startEditCategory = (cat: CatalogCategory) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatNameAm(cat.nameAm);
    setCatOrder(String(cat.displayOrder ?? 0));
  };

  const resetCategoryForm = () => {
    setEditingCat(null);
    setCatName('');
    setCatNameAm('');
    setCatOrder(String(allCategories.length + 1));
  };

  const saveCategorySafely = async () => {
    if (!catName.trim()) {
      toast.push('Category name is required.', 'error');
      return;
    }
    const orderVal = Math.max(0, Math.round(Number(catOrder) || 0));
    setCatSaving(true);
    try {
      if (editingCat) {
        const updated = await updateProductCategory(editingCat.id, {
          name: catName.trim(),
          nameAm: catNameAm.trim(),
          displayOrder: orderVal,
        });
        toast.push(`${updated.name} updated.`, 'success');
        resetCategoryForm();
      } else {
        const created = await createProductCategory({
          name: catName.trim(),
          nameAm: catNameAm.trim(),
          displayOrder: orderVal,
        });
        if (modalOpen) {
          setDraft((prev) => ({ ...prev, category: created.slug }));
        }
        toast.push(`${created.name} category added.`, 'success');
        resetCategoryForm();
      }
      await loadAllCategories();
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Category could not be saved.'), 'error');
    } finally {
      setCatSaving(false);
    }
  };

  const toggleCategoryActive = async (cat: CatalogCategory) => {
    try {
      const updated = await updateProductCategory(cat.id, { active: !cat.active });
      toast.push(`${updated.name} ${updated.active ? 'activated' : 'deactivated'}.`, 'success');
      await loadAllCategories();
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Could not update category status.'), 'error');
    }
  };

  const removeCategorySafely = async (cat: CatalogCategory) => {
    try {
      await deleteProductCategory(cat.id);
      toast.push(`${cat.name} deleted.`, 'success');
      if (editingCat?.id === cat.id) resetCategoryForm();
      await loadAllCategories();
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Could not delete category.'), 'error');
    }
  };

  const defaultBranchId = useMemo(() => {
    if (activeBranchId && activeBranchId !== 'all') return activeBranchId;
    return currentUser?.branchId ?? branches[0]?.id ?? '';
  }, [activeBranchId, currentUser?.branchId, branches]);

  const initBlankRecipeLine = () => {
    const firstMat = rawMaterials[0];
    return firstMat ? [{ materialId: firstMat.id, quantity: '1' }] : [];
  };

  const openCreate = () => {
    setEditing(null);
    setDraft({
      ...emptyDraft,
      category: productCategories[0]?.slug ?? '',
    });
    setIncludeRecipe(false);
    setYieldUnits('10');
    setPackagingCost('0');
    setLabourCost('0');
    setRecipeLines(initBlankRecipeLine());
    setOpeningBranchId(defaultBranchId);
    setOpeningStockQty('0');
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product, forceRecipeOpen = false) => {
    const existingRecipe = recipesByProductId.get(p.id);
    setEditing(p);
    setPhotoFile(null);
    setPhotoPreviewUrl(p.imageUrl ?? null);
    setDraft({
      name: p.name,
      nameAm: p.nameAm ?? '',
      description: p.description,
      price: String(p.price),
      prepMinutes: String(p.prepMinutes ?? 45),
      category: p.category,
      available: p.available,
      visibleOnWebsite: p.visibleOnWebsite,
    });
    if (existingRecipe) {
      setIncludeRecipe(true);
      setYieldUnits(String(existingRecipe.yieldUnits));
      setPackagingCost(String(existingRecipe.packagingCostPerUnit));
      setLabourCost(String(existingRecipe.labourCostPerUnit));
      setRecipeLines(
        existingRecipe.lines.map((line) => ({
          materialId: line.itemId,
          quantity: String(line.quantity),
        }))
      );
    } else {
      setIncludeRecipe(forceRecipeOpen);
      setYieldUnits('10');
      setPackagingCost('0');
      setLabourCost('0');
      setRecipeLines(initBlankRecipeLine());
    }
    setModalOpen(true);
  };

  const openDetails = (p: Product) => {
    const recipe = recipesByProductId.get(p.id);
    setDetailProduct(p);
    setMakeBranchId(defaultBranchId);
    setMakeQty(String(recipe?.yieldUnits ? Math.max(1, recipe.yieldUnits) : 1));
    setMakeConsumeMaterials(Boolean(recipe && recipe.lines.length > 0));
    setMakeNote('');
    makeKeyRef.current = null;
  };

  const addRecipeLine = () => {
    const unused = rawMaterials.find(
      (m) => !recipeLines.some((line) => line.materialId === m.id)
    );
    const fallback = unused ?? rawMaterials[0];
    if (!fallback) {
      toast.push('No raw materials available yet. Add raw materials under Inventory first.', 'error');
      return;
    }
    setRecipeLines((prev) => [...prev, { materialId: fallback.id, quantity: '1' }]);
  };

  const updateRecipeLine = (index: number, patch: Partial<RecipeDraftLine>) => {
    setRecipeLines((prev) =>
      prev.map((line, i) => (i === index ? { ...line, ...patch } : line))
    );
  };

  const removeRecipeLine = (index: number) => {
    setRecipeLines((prev) => prev.filter((_, i) => i !== index));
  };

  const estimatedUnitCost = useMemo(() => {
    const y = Math.max(0.001, Number(yieldUnits) || 1);
    const pack = Math.max(0, Number(packagingCost) || 0);
    const labour = Math.max(0, Number(labourCost) || 0);
    const batchIngCost = recipeLines.reduce((sum, line) => {
      const mat = rawMaterials.find((m) => m.id === line.materialId);
      const qty = Math.max(0, Number(line.quantity) || 0);
      return sum + (mat ? mat.unitCostEtb * qty : 0);
    }, 0);
    return batchIngCost / y + pack + labour;
  }, [yieldUnits, packagingCost, labourCost, recipeLines, rawMaterials]);

  const saveProductSafely = async () => {
    const price = Number(draft.price);
    const prepMinutes = Number(draft.prepMinutes);
    if (!draft.name.trim() || !Number.isFinite(price) || price <= 0) {
      toast.push('Product name and positive selling price are required.', 'error');
      return;
    }
    if (!draft.category) {
      toast.push('Select a product category first. Owner must create at least one category.', 'error');
      return;
    }

    const parsedYield = Number(yieldUnits);
    const parsedPack = Number(packagingCost || 0);
    const parsedLabour = Number(labourCost || 0);
    const parsedLines = recipeLines
      .map((line) => ({
        materialId: line.materialId,
        quantity: Number(line.quantity),
      }))
      .filter((line) => line.materialId && Number.isFinite(line.quantity) && line.quantity > 0);

    if (includeRecipe && canManageRecipes) {
      if (!Number.isFinite(parsedYield) || parsedYield <= 0) {
        toast.push('Recipe batch yield units must be greater than zero.', 'error');
        return;
      }
      if (parsedLines.length === 0) {
        toast.push('Add at least one raw material with a positive quantity, or turn off the recipe toggle.', 'error');
        return;
      }
    }

    setSavingProduct(true);
    try {
      let savedProduct: Product;
      if (editing) {
        await updateProduct(editing.id, {
          name: draft.name.trim(),
          nameAm: draft.nameAm.trim() || draft.name.trim(),
          description: draft.description.trim(),
          price,
          prepMinutes: Number.isFinite(prepMinutes) ? prepMinutes : 45,
          category: draft.category,
          available: draft.available,
          visibleOnWebsite: draft.visibleOnWebsite,
        });
        savedProduct = editing;
      } else {
        savedProduct = await createProduct({
          name: draft.name.trim(),
          nameAm: draft.nameAm.trim() || draft.name.trim(),
          description: draft.description.trim(),
          price,
          costPerUnit: 0,
          prepMinutes: Number.isFinite(prepMinutes) ? prepMinutes : 45,
          category: draft.category,
          available: draft.available,
          visibleOnWebsite: draft.visibleOnWebsite,
        });
        if (photoFile) {
          try {
            savedProduct = await catalogApi.uploadProductImage(savedProduct.id, photoFile);
          } catch (imgErr) {
            toast.push(
              `Product created, but photo upload failed: ${extractErrorMessage(imgErr, 'Upload failed.')}`,
              'warning'
            );
          }
        }
      }

      if (includeRecipe && canManageRecipes && parsedLines.length > 0) {
        const existingRecipe = editing ? recipesByProductId.get(editing.id) : undefined;
        const recipePayload = {
          yieldUnits: parsedYield,
          packagingCostPerUnit: Number.isFinite(parsedPack) ? parsedPack : 0,
          labourCostPerUnit: Number.isFinite(parsedLabour) ? parsedLabour : 0,
          lines: parsedLines,
        };
        if (existingRecipe) {
          await productionApi.updateRecipe(existingRecipe.id, recipePayload);
        } else {
          const variant =
            savedProduct.variants?.find((v) => v.isDefault && v.isActive) ??
            savedProduct.variants?.find((v) => v.isActive) ??
            savedProduct.variants?.[0];
          if (variant) {
            await productionApi.createRecipe({
              ...recipePayload,
              variantId: variant.id,
            });
          }
        }
        await reloadRecipes();
      }
      const parsedOpeningQty = Number(openingStockQty || 0);
      let openingStockNote = '';
      if (!editing && canManageInventory && openingBranchId && Number.isFinite(parsedOpeningQty) && parsedOpeningQty > 0) {
        const variant =
          savedProduct.variants?.find((v) => v.isDefault && v.isActive) ??
          savedProduct.variants?.find((v) => v.isActive) ??
          savedProduct.variants?.[0];
        if (variant) {
          try {
            await inventoryApi.adjustFinishedProduct({
              branchId: openingBranchId,
              productId: savedProduct.id,
              variantId: variant.id,
              quantityDelta: parsedOpeningQty,
              reason: 'opening_balance',
              note: 'Initial shelf stock on product creation',
            });
            const brName = branches.find((b) => b.id === openingBranchId)?.name ?? 'branch';
            openingStockNote = ` with ${parsedOpeningQty} stocked at ${brName}`;
          } catch (stockErr) {
            toast.push(
              `Product created, but opening stock could not be recorded: ${extractErrorMessage(stockErr, 'Adjustment failed.')}`,
              'warning'
            );
          }
        }
      }
      await Promise.all([reloadProducts(), reloadInventory()]);

      setModalOpen(false);
      toast.push(
        `${draft.name.trim()} ${editing ? 'updated' : `added to catalogue${openingStockNote}`}`,
        'success'
      );
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Catalog update failed.'), 'error');
    } finally {
      setSavingProduct(false);
    }
  };

  const updateProductSafely = async (id: string, patch: Partial<Product>, success: string) => {
    try {
      await updateProduct(id, patch);
      toast.push(success, 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Catalog update failed.'), 'error');
    }
  };

  const handleMakeSubmit = async () => {
    if (!detailProduct) return;
    const qty = Number(makeQty);
    const variant =
      detailProduct.variants?.find((v) => v.isDefault && v.isActive) ??
      detailProduct.variants?.find((v) => v.isActive) ??
      detailProduct.variants?.[0];
    if (!variant || !makeBranchId || !Number.isFinite(qty) || qty <= 0) {
      toast.push('Select a valid branch and positive make quantity.', 'error');
      return;
    }
    const recipe = recipesByProductId.get(detailProduct.id);
    const consumeRecipe = Boolean(makeConsumeMaterials && recipe && recipe.lines.length > 0);

    setMakingBusy(true);
    try {
      const idempotencyKey =
        makeKeyRef.current ?? (makeKeyRef.current = createIdempotencyKey());
      const batch = await productionApi.logCompleteBatch({
        branchId: makeBranchId,
        variantId: variant.id,
        plannedQuantity: qty,
        goodQuantity: qty,
        wastageQuantity: 0,
        consumeRecipe,
        notes: makeNote.trim() || `Made from product details (${detailProduct.name})`,
        idempotencyKey,
      });
      makeKeyRef.current = null;
      await Promise.all([reloadInventory(), reloadProducts()]);
      toast.push(
        consumeRecipe
          ? `${batch.reference}: Made ${qty} × ${productName(detailProduct)} and consumed recipe materials.`
          : `${batch.reference}: Recorded ${qty} × ${productName(detailProduct)} in stock.`,
        'success'
      );
      setDetailProduct(null);
    } catch (error) {
      toast.push(
        extractErrorMessage(error, 'Make batch failed. No stock was changed.'),
        'error'
      );
    } finally {
      setMakingBusy(false);
    }
  };

  const detailRecipe = detailProduct ? recipesByProductId.get(detailProduct.id) : undefined;
  const makeQuantityNum = Math.max(0, Number(makeQty) || 0);
  const rawStockByMaterial = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of inventoryStockRows) {
      if (row.kind === 'raw_material' && row.branchId === makeBranchId) {
        map.set(row.itemId, row.quantity);
      }
    }
    return map;
  }, [inventoryStockRows, makeBranchId]);

  const detailBranchStocks = useMemo(() => {
    if (!detailProduct) return [];
    return branches.map((br) => {
      const total = inventoryStockRows
        .filter(
          (row) =>
            row.kind === 'finished_product' &&
            row.branchId === br.id &&
            row.itemId === detailProduct.id
        )
        .reduce((sum, row) => sum + row.quantity, 0);
      return { branch: br, quantity: total };
    });
  }, [detailProduct, branches, inventoryStockRows]);

  const visibleProducts = useMemo(
    () =>
      catFilter === 'all'
        ? products
        : products.filter((p) => p.category === catFilter),
    [products, catFilter]
  );

  return (
    <div>
      <PageHeader
        title={t('products.title')}
        subtitle={t('products.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            {isOwner && (
              <Button variant="outline" icon={<Tag className="w-4 h-4" />} onClick={openCategoryManager}>
                Categories ({productCategories.length})
              </Button>
            )}
            {canManage && (
              <Button
                icon={<Plus className="w-4 h-4" />}
                disabled={productCategories.length === 0 && !isOwner}
                onClick={openCreate}
              >
                {t('products.addProduct')}
              </Button>
            )}
          </div>
        }
      />

      {productCategories.length === 0 && canManage && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-300 bg-gold-50/70 px-4 py-3 text-sm text-charcoal">
          <div>
            <p className="font-semibold">No product categories yet</p>
            <p className="text-xs text-charcoal-muted">
              {isOwner
                ? 'Create product categories (for example: Cakes, Pastries, Tarts) before adding products.'
                : 'Product categories must be filled by the Owner before adding new products.'}
            </p>
          </div>
          {isOwner && (
            <Button size="sm" icon={<Tag className="w-3.5 h-3.5" />} onClick={openCategoryManager}>
              Create Category
            </Button>
          )}
        </div>
      )}

      {productCategories.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-5">
          <button
            type="button"
            onClick={() => setCatFilter('all')}
            aria-pressed={catFilter === 'all'}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
              catFilter === 'all'
                ? 'bg-green-900 text-cream-100 border-green-900'
                : 'bg-white text-charcoal-soft border-beige-200 hover:bg-beige-100'
            }`}
          >
            {t('common.all')} ({products.length})
          </button>
          {productCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCatFilter(cat.slug)}
              aria-pressed={catFilter === cat.slug}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                catFilter === cat.slug
                  ? 'bg-green-900 text-cream-100 border-green-900'
                  : 'bg-white text-charcoal-soft border-beige-200 hover:bg-beige-100'
              }`}
            >
              {language === 'am' ? cat.nameAm || cat.name : cat.name}
            </button>
          ))}
        </div>
      )}

      {productsError && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {productsError}{' '}
          <Button size="sm" variant="outline" onClick={() => void reloadProducts()}>
            Retry
          </Button>
        </div>
      )}

      {productsLoading ? (
        <p className="py-10 text-center text-sm text-charcoal-muted">Loading catalog…</p>
      ) : visibleProducts.length === 0 && !productsError ? (
        <p className="py-10 text-center text-sm text-charcoal-muted">
          No products are available in this category yet.
        </p>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
        {visibleProducts.map((p) => {
          const recipe = recipesByProductId.get(p.id);
          const visibleBranches =
            activeBranchId === 'all'
              ? branches
              : branches.filter((br) => br.id === activeBranchId);
          const branchStockText = visibleBranches
            .map((br) => {
              const qty = inventoryStockRows
                .filter(
                  (row) =>
                    row.kind === 'finished_product' &&
                    row.branchId === br.id &&
                    row.itemId === p.id
                )
                .reduce((sum, row) => sum + row.quantity, 0);
              return `${br.name}: ${qty}`;
            })
            .join(' · ');

          return (
            <Card key={p.id} className="overflow-hidden flex flex-col hover:border-green-300 hover:shadow-card transition-all duration-150">
              <button
                type="button"
                onClick={() => openDetails(p)}
                className="aspect-[4/3] w-full shrink-0 overflow-hidden bg-beige-100 block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 cursor-pointer"
                aria-label={`View ${productName(p)} details`}
              >
                <ProductArt product={p} className="h-full w-full" />
              </button>
              <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openDetails(p)}
                      className="font-display text-lg font-semibold text-charcoal text-left hover:text-green-800 transition-colors cursor-pointer"
                    >
                      {productName(p)}
                    </button>
                    <Badge tone={p.available ? 'success' : 'danger'} dot>
                      {p.available ? 'Available' : 'Sold out'}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-sm text-charcoal-muted line-clamp-2">
                    {p.description}
                  </p>

                  <div className="rounded-lg bg-beige-100/80 px-3.5 py-2.5 mt-4 flex items-center justify-between">
                    <span className="text-xs text-charcoal-muted">Price</span>
                    <span className="font-semibold text-sm text-charcoal tabular-nums">
                      {formatEtb(p.price)}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-charcoal-muted">
                    <span>
                      {categoryLabel(p.category)} · {p.prepMinutes ?? 45}m prep ·{' '}
                      {p.visibleOnWebsite ? 'Shown on website' : 'Hidden on website'}
                    </span>
                    {recipe ? (
                      <Badge tone="brand">
                        Recipe ({recipe.lines.length} items)
                      </Badge>
                    ) : (
                      <Badge tone="neutral">No recipe</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-charcoal-soft tabular-nums">
                    {branchStockText || 'No branch stock recorded'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-beige-100">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Info className="w-3.5 h-3.5" />}
                    onClick={() => openDetails(p)}
                  >
                    Details{canProduce ? ' & Make' : ''}
                  </Button>
                  {canManage && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Edit3 className="w-3.5 h-3.5" />}
                        onClick={() => openEdit(p)}
                      >
                        {t('action.edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void updateProductSafely(
                            p.id,
                            { available: !p.available },
                            `${productName(p)} marked ${!p.available ? 'available' : 'sold out'}`
                          );
                        }}
                      >
                        {p.available ? 'Mark sold out' : 'Mark available'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={
                          p.visibleOnWebsite ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )
                        }
                        onClick={() => {
                          void updateProductSafely(
                            p.id,
                            { visibleOnWebsite: !p.visibleOnWebsite },
                            `${productName(p)} ${!p.visibleOnWebsite ? 'visible' : 'hidden'} on website`
                          );
                        }}
                      >
                        {p.visibleOnWebsite ? 'Hide' : 'Show'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void deleteProduct(p.id)
                            .then(() => toast.push(`${productName(p)} deactivated`, 'success'))
                            .catch((error) =>
                              toast.push(
                                extractErrorMessage(error, 'Could not deactivate product.'),
                                'error'
                              )
                            )
                        }
                      >
                        Deactivate
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {priceHistory.length > 0 && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader
            title={t('products.priceHistory')}
            action={<History className="w-4 h-4 text-charcoal-muted" />}
          />
          <div className="divide-y divide-beige-100">
            {priceHistory.slice(0, 10).map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span>
                  <strong className="text-charcoal">{entry.productName}</strong> changed from{' '}
                  <span className="text-charcoal-muted">{formatEtb(entry.oldPrice)}</span> to{' '}
                  <span className="font-semibold text-green-800">{formatEtb(entry.newPrice)}</span>
                </span>
                <span className="text-xs text-charcoal-muted">
                  {entry.changedBy} · {dateTimeLabel(entry.changedAt)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Product Details + Recipe + One-Click Make Modal */}
      <Modal
        open={Boolean(detailProduct)}
        onClose={() => setDetailProduct(null)}
        title={detailProduct ? productName(detailProduct) : 'Product Details'}
        subtitle={
          detailProduct
            ? `${detailProduct.category} · ${formatEtb(detailProduct.price)} · ${detailProduct.prepMinutes ?? 45}m prep`
            : undefined
        }
        size="lg"
        footer={
          <div className="flex flex-wrap items-center justify-between w-full gap-2">
            {canManage && detailProduct ? (
              <Button
                variant="outline"
                size="sm"
                icon={<Edit3 className="w-4 h-4" />}
                onClick={() => {
                  const target = detailProduct;
                  setDetailProduct(null);
                  openEdit(target, !recipesByProductId.get(target.id));
                }}
              >
                Edit Product &amp; Recipe
              </Button>
            ) : (
              <span />
            )}
            <Button variant="ghost" onClick={() => setDetailProduct(null)}>
              {t('action.close')}
            </Button>
          </div>
        }
      >
        {detailProduct && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-[180px_1fr] gap-4 items-start">
              <div className="h-36 w-full rounded-xl overflow-hidden bg-beige-100">
                <ProductArt product={detailProduct} className="h-full w-full" />
              </div>
              <div className="space-y-3">
                <p className="text-sm text-charcoal-soft leading-relaxed">
                  {detailProduct.description}
                </p>
                <div className="flex flex-wrap gap-2">
                  {detailBranchStocks.map(({ branch, quantity }) => (
                    <div
                      key={branch.id}
                      className="rounded-lg border border-beige-200 bg-cream-50 px-3 py-1.5 text-xs"
                    >
                      <span className="text-charcoal-muted">{branch.code}:</span>{' '}
                      <strong className={quantity <= 0 ? 'text-red-700' : 'text-charcoal'}>
                        {quantity}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Embedded Recipe & Cost Breakdown */}
            <div className="rounded-xl border border-beige-200 bg-cream-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-charcoal flex items-center gap-2">
                  <CookingPot className="w-4 h-4 text-green-800" />
                  Recipe &amp; Raw Materials
                </h3>
                {detailRecipe ? (
                  <span className="text-xs text-charcoal-muted">
                    Batch yield: <strong>{detailRecipe.yieldUnits}</strong> · Unit cost:{' '}
                    <strong>{formatEtb(detailRecipe.costing.computedUnitCost)}</strong> · Margin:{' '}
                    <strong className="text-green-800">
                      {formatEtb(detailRecipe.costing.margin)}
                    </strong>
                  </span>
                ) : (
                  canManageRecipes && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = detailProduct;
                        setDetailProduct(null);
                        openEdit(target, true);
                      }}
                    >
                      Add Recipe
                    </Button>
                  )
                )}
              </div>

              {detailRecipe ? (
                <div className="overflow-x-auto bg-white rounded-lg border border-beige-200">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-beige-200 bg-beige-100/60 text-left">
                        <th className="px-3.5 py-2 text-xs font-semibold text-charcoal-muted">
                          Raw Material
                        </th>
                        <th className="px-3.5 py-2 text-xs font-semibold text-charcoal-muted">
                          Batch Qty
                        </th>
                        <th className="px-3.5 py-2 text-xs font-semibold text-charcoal-muted">
                          Unit Cost
                        </th>
                        <th className="px-3.5 py-2 text-xs font-semibold text-charcoal-muted">
                          Cost
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-beige-100">
                      {detailRecipe.lines.map((line, i) => (
                        <tr key={i}>
                          <td className="px-3.5 py-2 font-medium text-charcoal">
                            {line.itemName}
                          </td>
                          <td className="px-3.5 py-2 tabular-nums">
                            {line.quantity} {line.unit}
                          </td>
                          <td className="px-3.5 py-2 text-charcoal-muted tabular-nums">
                            {formatEtb(line.unitCostEtb)}
                          </td>
                          <td className="px-3.5 py-2 font-semibold tabular-nums">
                            {formatEtb(line.unitCostEtb * line.quantity)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-charcoal-muted">
                  No recipe linked to this product yet. Add raw materials to deduct ingredients automatically when baking.
                </p>
              )}
            </div>

            {/* One-Click Make / Bake Section */}
            {canProduce && (
              <div className="rounded-xl border border-green-800/20 bg-green-50/40 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-charcoal flex items-center gap-2">
                      <ChefHat className="w-4 h-4 text-green-800" />
                      Make / Bake Batch
                    </h3>
                    <p className="text-xs text-charcoal-muted mt-0.5">
                      Creates a completed batch, adds finished units to the branch, and consumes raw materials when enabled.
                    </p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <Select
                    label="Branch"
                    value={makeBranchId}
                    onChange={(e) => setMakeBranchId(e.target.value)}
                  >
                    {branches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.name} ({br.code})
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Quantity to Make"
                    type="number"
                    min="1"
                    value={makeQty}
                    onChange={(e) => setMakeQty(e.target.value)}
                  />
                  <Input
                    label="Note (optional)"
                    placeholder="e.g. Morning batch"
                    value={makeNote}
                    onChange={(e) => setMakeNote(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                  {detailRecipe && detailRecipe.lines.length > 0 ? (
                    <Switch
                      checked={makeConsumeMaterials}
                      onChange={(checked) => setMakeConsumeMaterials(checked)}
                      label="Consume raw materials from branch stock"
                    />
                  ) : (
                    <span className="text-xs text-charcoal-muted">
                      Add a recipe first to auto-consume raw materials
                    </span>
                  )}
                  <Button
                    icon={<ChefHat className="w-4 h-4" />}
                    disabled={makingBusy || makeQuantityNum <= 0}
                    onClick={() => void handleMakeSubmit()}
                  >
                    {makingBusy ? 'Recording…' : `Make ${makeQuantityNum || 0} Units`}
                  </Button>
                </div>

                {detailRecipe && detailRecipe.lines.length > 0 && makeConsumeMaterials && makeQuantityNum > 0 && (
                  <div className="rounded-lg bg-white border border-beige-200 p-3 text-xs space-y-1">
                    <p className="font-semibold text-charcoal mb-1.5">
                      Estimated raw material usage for {makeQuantityNum} units:
                    </p>
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      {detailRecipe.lines.map((line) => {
                        const needed = (makeQuantityNum / Math.max(1, detailRecipe.yieldUnits)) * line.quantity;
                        const avail = rawStockByMaterial.get(line.itemId) ?? 0;
                        const short = needed > avail;
                        return (
                          <div
                            key={line.itemId}
                            className={`flex items-center justify-between px-2 py-1 rounded ${
                              short ? 'bg-red-50 text-red-800' : 'bg-cream-50 text-charcoal-soft'
                            }`}
                          >
                            <span>{line.itemName}</span>
                            <span className="font-semibold tabular-nums">
                              -{needed.toFixed(2)} {line.unit} (avail: {avail})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create / Edit Product + Embedded Recipe Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t('products.editProduct') : t('products.addProduct')}
        subtitle="Set product pricing, visibility, and optional raw material recipe."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button disabled={savingProduct} onClick={() => void saveProductSafely()}>
              {savingProduct ? 'Saving…' : editing ? t('action.save') : t('action.create')}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {/* Product Photo Upload */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-beige-200 bg-cream-50/70 p-3.5">
            <div className="w-24 aspect-[4/3] rounded-lg overflow-hidden border border-beige-200 bg-beige-100 shrink-0">
              {photoPreviewUrl ? (
                <img src={photoPreviewUrl} alt="Product preview" className="w-full h-full object-cover" />
              ) : (
                <ProductArt
                  product={
                    editing ?? {
                      id: 'preview',
                      name: draft.name || 'Product',
                      description: '',
                      price: 0,
                      costPerUnit: 0,
                      category: draft.category,
                      available: true,
                      visibleOnWebsite: true,
                    }
                  }
                  className="w-full h-full"
                />
              )}
            </div>
            <div className="space-y-1.5 flex-1 min-w-[180px]">
              <p className="text-sm font-semibold text-charcoal">Product Photo</p>
              <p className="text-xs text-charcoal-muted">JPG, PNG, or WEBP (max 5 MB). Used on POS and the public website.</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-beige-300 bg-white hover:bg-beige-100 px-3 py-1.5 text-xs font-semibold text-charcoal cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  {photoUploading ? 'Uploading…' : photoPreviewUrl ? 'Replace Photo' : 'Upload Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={photoUploading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const validationError = validateImageFile(file);
                      if (validationError) {
                        toast.push(validationError, 'error');
                        return;
                      }
                      if (editing) {
                        setPhotoUploading(true);
                        void catalogApi
                          .uploadProductImage(editing.id, file)
                          .then((updated) => {
                            setPhotoPreviewUrl(updated.imageUrl ?? null);
                            void reloadProducts();
                            toast.push(`Photo updated for ${updated.name}.`, 'success');
                          })
                          .catch((err) => toast.push(extractErrorMessage(err, 'Photo upload failed.'), 'error'))
                          .finally(() => setPhotoUploading(false));
                      } else {
                        setPhotoFile(file);
                        setPhotoPreviewUrl(URL.createObjectURL(file));
                      }
                    }}
                  />
                </label>
                {photoPreviewUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    disabled={photoUploading}
                    onClick={() => {
                      if (editing) {
                        setPhotoUploading(true);
                        void catalogApi
                          .deleteProductImage(editing.id)
                          .then(() => {
                            setPhotoPreviewUrl(null);
                            void reloadProducts();
                            toast.push('Product photo removed.', 'success');
                          })
                          .catch((err) => toast.push(extractErrorMessage(err, 'Could not remove photo.'), 'error'))
                          .finally(() => setPhotoUploading(false));
                      } else {
                        setPhotoFile(null);
                        setPhotoPreviewUrl(null);
                      }
                    }}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Input
              label="Product Name (EN)"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <Input
              label="Product Name (አማርኛ)"
              value={draft.nameAm}
              onChange={(e) => setDraft({ ...draft, nameAm: e.target.value })}
            />
            <Input
              label={`Selling Price (${t('currency.code')})`}
              type="number"
              min="1"
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: e.target.value })}
            />
            <div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Select
                    label="Category"
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value as Product['category'] })}
                    disabled={productCategories.length === 0}
                  >
                    {productCategories.length === 0 ? (
                      <option value="">No categories yet</option>
                    ) : (
                      productCategories.map((category) => (
                        <option key={category.id} value={category.slug}>
                          {category.name}
                        </option>
                      ))
                    )}
                  </Select>
                </div>
                {isOwner && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={openCategoryManager}
                    className="mb-0.5 shrink-0"
                  >
                    + Category
                  </Button>
                )}
              </div>
              {productCategories.length === 0 && (
                <p className="mt-1 text-[11px] text-amber-800">
                  {isOwner
                    ? 'Click "+ Category" to add your first category before saving this product.'
                    : 'No product categories exist yet. Only the Owner can add product categories.'}
                </p>
              )}
            </div>
            <div>
              <Input
                label="Kitchen Prep Time (minutes)"
                type="number"
                min="5"
                value={draft.prepMinutes}
                onChange={(e) => setDraft({ ...draft, prepMinutes: e.target.value })}
              />
              <p className="mt-1 text-[11px] text-charcoal-muted">
                Expected minutes the kitchen needs to bake or prepare custom/made-to-order requests (e.g. 45).
              </p>
            </div>
            <div className="sm:col-span-2">
              <Textarea
                label="Description"
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </div>
            <div className="flex items-center gap-3">
              <Switch
                checked={draft.available}
                onChange={(checked) => setDraft({ ...draft, available: checked })}
                label="Available for sale"
              />
            </div>
            <div className="flex items-center gap-3">
              <Switch
                checked={draft.visibleOnWebsite}
                onChange={(checked) => setDraft({ ...draft, visibleOnWebsite: checked })}
                label="Visible on public website"
              />
            </div>
          </div>

          {!editing && canManageInventory && branches.length > 0 && (
            <div className="rounded-xl border border-beige-200 bg-beige-100/40 p-4 space-y-3">
              <div>
                <p className="text-sm font-semibold text-charcoal">
                  Opening Shelf Stock (Optional)
                </p>
                <p className="text-xs text-charcoal-muted mt-0.5">
                  New products start at 0 stock (Out of stock on POS) until baked or stocked. Set an initial quantity here to sell right away on POS, or add stock anytime under Details &amp; Make or Inventory.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Select
                  label="Branch"
                  value={openingBranchId}
                  onChange={(e) => setOpeningBranchId(e.target.value)}
                >
                  {branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name} ({br.code})
                    </option>
                  ))}
                </Select>
                <Input
                  label="Opening Stock Quantity"
                  type="number"
                  min="0"
                  step="1"
                  value={openingStockQty}
                  onChange={(e) => setOpeningStockQty(e.target.value)}
                />
              </div>
            </div>
          )}

          {canManageRecipes && (
            <div className="rounded-xl border border-beige-200 bg-cream-50/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Switch
                  checked={includeRecipe}
                  onChange={(checked) => {
                    setIncludeRecipe(checked);
                    if (checked && recipeLines.length === 0) {
                      setRecipeLines(initBlankRecipeLine());
                    }
                  }}
                  label="Include recipe & raw materials for this product"
                />
                {includeRecipe && (
                  <span className="text-xs font-medium text-green-800">
                    Est. unit cost: {formatEtb(estimatedUnitCost)}
                  </span>
                )}
              </div>

              {includeRecipe && (
                <div className="space-y-4 pt-2 border-t border-beige-200">
                  <div className="grid sm:grid-cols-3 gap-3">
                    <Input
                      label="Batch Yield (units)"
                      type="number"
                      min="1"
                      step="1"
                      value={yieldUnits}
                      onChange={(e) => setYieldUnits(e.target.value)}
                    />
                    <Input
                      label="Packaging / unit (ETB)"
                      type="number"
                      min="0"
                      value={packagingCost}
                      onChange={(e) => setPackagingCost(e.target.value)}
                    />
                    <Input
                      label="Labour / unit (ETB)"
                      type="number"
                      min="0"
                      value={labourCost}
                      onChange={(e) => setLabourCost(e.target.value)}
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-charcoal">
                        Raw Materials Used per Batch
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Plus className="w-3.5 h-3.5" />}
                        onClick={addRecipeLine}
                      >
                        Add raw material
                      </Button>
                    </div>

                    {recipeLines.length === 0 && (
                      <p className="text-xs text-charcoal-muted py-2">
                        No raw materials selected yet. Click &ldquo;Add raw material&rdquo; to build the recipe.
                      </p>
                    )}

                    {recipeLines.map((line, index) => {
                      const mat = rawMaterials.find((m) => m.id === line.materialId);
                      return (
                        <div
                          key={`${line.materialId}-${index}`}
                          className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px_auto] gap-2 items-center rounded-lg border border-beige-200 bg-white p-2.5"
                        >
                          <Select
                            aria-label={`Raw material ${index + 1}`}
                            value={line.materialId}
                            onChange={(e) =>
                              updateRecipeLine(index, { materialId: e.target.value })
                            }
                          >
                            {rawMaterials.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.unit})
                              </option>
                            ))}
                          </Select>
                          <div className="flex items-center gap-1.5">
                            <Input
                              aria-label={`Quantity for ${mat?.name ?? 'material'}`}
                              type="number"
                              min="0.01"
                              step="0.1"
                              value={line.quantity}
                              onChange={(e) =>
                                updateRecipeLine(index, { quantity: e.target.value })
                              }
                            />
                            <span className="text-xs text-charcoal-muted shrink-0">
                              {mat?.unit ?? ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeRecipeLine(index)}
                            aria-label="Remove raw material"
                            className="p-2 rounded-lg text-charcoal-muted hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Owner-only Product Category Manager Modal */}
      {isOwner && (
        <Modal
          open={catModalOpen}
          onClose={() => setCatModalOpen(false)}
          title="Product Categories"
          subtitle="Categories are created and maintained by the Owner for products, POS, and storefront filters."
          size="md"
          footer={
            <Button variant="ghost" onClick={() => setCatModalOpen(false)}>
              Close
            </Button>
          }
        >
          <div className="space-y-5">
            <div className="rounded-xl border border-beige-200 bg-cream-50 p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted">
                {editingCat ? `Editing "${editingCat.name}"` : 'Add New Category'}
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <Input
                  label="Category Name (EN)"
                  placeholder="e.g. Custard Cakes"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                />
                <Input
                  label="Category Name (አማርኛ)"
                  placeholder="e.g. ካስተርድ ኬኮች"
                  value={catNameAm}
                  onChange={(e) => setCatNameAm(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="w-32">
                  <Input
                    label="Order"
                    type="number"
                    min="0"
                    value={catOrder}
                    onChange={(e) => setCatOrder(e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  {editingCat && (
                    <Button type="button" size="sm" variant="ghost" onClick={resetCategoryForm}>
                      Cancel Edit
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={catSaving || !catName.trim()}
                    onClick={() => void saveCategorySafely()}
                  >
                    {catSaving ? 'Saving…' : editingCat ? 'Save Category' : 'Add Category'}
                  </Button>
                </div>
              </div>
            </div>

            {catLoading ? (
              <p className="text-sm text-charcoal-muted py-4 text-center">Loading categories…</p>
            ) : allCategories.length === 0 ? (
              <p className="text-sm text-charcoal-muted py-4 text-center">
                No product categories added yet. Create your first one above.
              </p>
            ) : (
              <div className="divide-y divide-beige-100 rounded-xl border border-beige-200 bg-white">
                {allCategories.map((cat) => (
                  <div key={cat.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-charcoal">{cat.name}</span>
                        <Badge tone={cat.active ? 'success' : 'neutral'}>
                          {cat.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <p className="text-xs text-charcoal-muted">
                        {cat.nameAm ? `${cat.nameAm} · ` : ''}slug: {cat.slug} · order: {cat.displayOrder}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => startEditCategory(cat)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void toggleCategoryActive(cat)}
                      >
                        {cat.active ? 'Deactivate' : 'Activate'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void removeCategorySafely(cat)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
