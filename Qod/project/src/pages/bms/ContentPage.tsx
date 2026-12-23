import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Globe2, ImagePlus, Mail, Save, Trash2, Upload } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Switch, Tabs, Textarea, useToast } from '@/components/ui';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { ProductArt } from '@/components/shared/ProductArt';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { catalogApi } from '@/services/catalogApi';
import { extractErrorMessage } from '@/services/http';
import { websiteApi } from '@/services/websiteApi';
import { validateImageFile } from '@/utils/imageValidation';
import type { Product, WebsiteBranch, WebsiteInquiry, WebsiteSettings } from '@/types';

interface BranchDraft {
  name: string;
  address: string;
  phone: string;
  operatingHours: string;
  showOnWebsite: boolean;
}

export function ContentPage() {
  const { products, reloadProducts } = useAdminStore();
  const { t, formatEtb, productName } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('settings');
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [branches, setBranches] = useState<WebsiteBranch[]>([]);
  const [branchDrafts, setBranchDrafts] = useState<Record<string, BranchDraft>>({});
  const [savingBranchId, setSavingBranchId] = useState<string | null>(null);
  const [inquiries, setInquiries] = useState<WebsiteInquiry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [productDescDrafts, setProductDescDrafts] = useState<Record<string, string>>({});
  const [savingProductId, setSavingProductId] = useState<string | null>(null);
  const [photoBusyProductId, setPhotoBusyProductId] = useState<string | null>(null);

  const [heroTitle, setHeroTitle] = useState('');
  const [heroSubtitle, setHeroSubtitle] = useState('');
  const [cafeHours, setCafeHours] = useState('');
  const [homeBakeryNote, setHomeBakeryNote] = useState('');
  const [bannerText, setBannerText] = useState('');
  const [featuredProductIds, setFeaturedProductIds] = useState<string[]>([]);

  const syncBranchDrafts = (rows: WebsiteBranch[]) => {
    const drafts: Record<string, BranchDraft> = {};
    for (const row of rows) {
      drafts[row.id] = {
        name: row.name,
        address: row.address,
        phone: row.phone,
        operatingHours: row.operatingHours,
        showOnWebsite: row.showOnWebsite,
      };
    }
    setBranchDrafts(drafts);
  };

  useEffect(() => {
    let active = true;
    void Promise.all([
      websiteApi.getSettings(),
      websiteApi.listManagedBranches(),
      websiteApi.listInquiries(),
    ])
      .then(([loadedSettings, loadedBranches, loadedInquiries]) => {
        if (!active) return;
        setSettings(loadedSettings);
        setHeroTitle(loadedSettings.heroTitle);
        setHeroSubtitle(loadedSettings.heroSubtitle);
        setCafeHours(loadedSettings.cafeHours);
        setHomeBakeryNote(loadedSettings.homeBakeryNote);
        setBannerText(loadedSettings.bannerText);
        setFeaturedProductIds(loadedSettings.featuredProductIds);
        setBranches(loadedBranches);
        syncBranchDrafts(loadedBranches);
        setInquiries(loadedInquiries);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(extractErrorMessage(error, 'Website content could not be loaded.'));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setProductDescDrafts((prev) => {
      const next = { ...prev };
      for (const p of products) {
        if (next[p.id] === undefined) next[p.id] = p.description ?? '';
      }
      return next;
    });
  }, [products]);

  const openCount = inquiries.filter((i) => !i.handled).length;

  const saveSettings = async () => {
    setSaving(true);
    try {
      const saved = await websiteApi.updateSettings({
        heroTitle: heroTitle.trim(),
        heroSubtitle: heroSubtitle.trim(),
        cafeHours: cafeHours.trim(),
        homeBakeryNote: homeBakeryNote.trim(),
        bannerText: bannerText.trim(),
        featuredProductIds: featuredProductIds.filter((id) =>
          products.some((product) => product.id === id && product.visibleOnWebsite)
        ),
      });
      setSettings(saved);
      toast.push('Website settings saved and published.', 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Website settings could not be saved.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    const validationError = validateImageFile(file);
    if (validationError) {
      toast.push(validationError, 'error');
      return;
    }
    setLogoBusy(true);
    try {
      const updated = await websiteApi.uploadLogo(file);
      setSettings(updated);
      toast.push('Logo uploaded and published to the website.', 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Logo upload failed.'), 'error');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleLogoRemove = async () => {
    setLogoBusy(true);
    try {
      const updated = await websiteApi.removeLogo();
      setSettings(updated);
      toast.push('Custom logo removed. Default logo is now shown.', 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Could not remove logo.'), 'error');
    } finally {
      setLogoBusy(false);
    }
  };

  const saveBranch = async (branchId: string) => {
    const draft = branchDrafts[branchId];
    if (!draft) return;
    if (!draft.name.trim()) {
      toast.push('Branch name is required.', 'error');
      return;
    }
    setSavingBranchId(branchId);
    try {
      const updated = await websiteApi.updateManagedBranch(branchId, {
        name: draft.name.trim(),
        address: draft.address.trim(),
        phone: draft.phone.trim(),
        operatingHours: draft.operatingHours.trim(),
        showOnWebsite: draft.showOnWebsite,
      });
      setBranches((prev) => prev.map((b) => (b.id === branchId ? updated : b)));
      setBranchDrafts((prev) => ({
        ...prev,
        [branchId]: {
          name: updated.name,
          address: updated.address,
          phone: updated.phone,
          operatingHours: updated.operatingHours,
          showOnWebsite: updated.showOnWebsite,
        },
      }));
      toast.push(`${updated.name} updated on the website.`, 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Could not save branch details.'), 'error');
    } finally {
      setSavingBranchId(null);
    }
  };

  const saveProductDetails = async (product: Product, patch: { description?: string; visibleOnWebsite?: boolean }) => {
    setSavingProductId(product.id);
    try {
      await websiteApi.updateWebsiteProduct(product.id, patch);
      await reloadProducts();
      toast.push(`${productName(product)} updated on the website.`, 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Could not update product.'), 'error');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleProductPhotoUpload = async (product: Product, file: File | undefined) => {
    if (!file) return;
    const validationError = validateImageFile(file);
    if (validationError) {
      toast.push(validationError, 'error');
      return;
    }
    setPhotoBusyProductId(product.id);
    try {
      await catalogApi.uploadProductImage(product.id, file);
      await reloadProducts();
      toast.push(`Photo uploaded for ${productName(product)}.`, 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Product photo upload failed.'), 'error');
    } finally {
      setPhotoBusyProductId(null);
    }
  };

  const handleProductPhotoRemove = async (product: Product) => {
    setPhotoBusyProductId(product.id);
    try {
      await catalogApi.deleteProductImage(product.id);
      await reloadProducts();
      toast.push(`Photo removed from ${productName(product)}.`, 'success');
    } catch (error) {
      toast.push(extractErrorMessage(error, 'Could not remove product photo.'), 'error');
    } finally {
      setPhotoBusyProductId(null);
    }
  };

  const missingPhotoProducts = products.filter((p) => p.visibleOnWebsite && !p.imageUrl);

  return (
    <div>
      <PageHeader
        title={t('content.title')}
        subtitle="Manage your logo, branch contact details, product photos, descriptions, and homepage copy."
      />

      {loadError && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-800">
          {loadError}
        </p>
      )}

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'settings', label: 'Logo, Copy & Branches' },
            { id: 'products', label: `Products & Photos (${products.length})` },
            { id: 'inquiries', label: `Website Enquiries (${openCount} open)` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'settings' ? (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Logo Upload & Preview */}
            <Card className="p-5 sm:p-6 space-y-4">
              <CardHeader
                title="Website Logo"
                subtitle="Upload a JPG, PNG, or WEBP logo (max 5 MB). Transparent PNG recommended for the best look."
                action={<ImagePlus className="w-4 h-4 text-green-800" />}
              />
              <div className="flex flex-wrap items-center gap-5">
                <div className="w-24 h-24 rounded-2xl border border-beige-200 bg-cream-50 flex items-center justify-center overflow-hidden p-2 shrink-0">
                  <BrandLogo src={settings?.logoUrl} className="w-full h-full object-contain" />
                </div>
                <div className="space-y-2.5 flex-1 min-w-[200px]">
                  <p className="text-xs text-charcoal-muted">
                    {settings?.logoUrl
                      ? 'Custom logo uploaded and active on the public website.'
                      : 'Currently using the default logo image. Upload a new file to replace it.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-green-900 text-cream-100 hover:bg-green-800 px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      {logoBusy ? 'Uploading…' : settings?.logoUrl ? 'Replace Logo' : 'Upload Logo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        disabled={logoBusy}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleLogoUpload(file);
                        }}
                      />
                    </label>
                    {settings?.logoUrl && (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        disabled={logoBusy}
                        onClick={() => void handleLogoRemove()}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </Card>

            {/* Public Website Copy */}
            <Card className="p-5 sm:p-6 space-y-4">
              <CardHeader
                title="Homepage Copy"
                subtitle="Hero text and announcement banner shown on the public landing page."
                action={<Globe2 className="w-4 h-4 text-green-800" />}
              />
              <Input label="Hero Headline" value={heroTitle} onChange={(e) => setHeroTitle(e.target.value)} />
              <Textarea label="Hero Subtitle" rows={2} value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} />
              <Input label="Banner Announcement (optional)" value={bannerText} onChange={(e) => setBannerText(e.target.value)} />
              <Button icon={<Save className="w-4 h-4" />} onClick={() => void saveSettings()} disabled={saving || !settings}>
                {saving ? 'Saving…' : 'Save Copy'}
              </Button>
            </Card>
          </div>

          {/* Existing Branch Records for Visit Us / Footer */}
          <Card className="p-5 sm:p-6 space-y-4">
            <CardHeader
              title="Branches (Visit Us)"
              subtitle="Edit your existing Branch records shown on the public website. Empty fields are automatically hidden."
              action={<Building2 className="w-4 h-4 text-green-800" />}
            />
            {branches.length === 0 ? (
              <p className="text-sm text-charcoal-muted py-4">No active branches found. Create branches in the Branches page first.</p>
            ) : (
              <div className="space-y-4">
                {branches.map((branch) => {
                  const draft = branchDrafts[branch.id] ?? {
                    name: branch.name,
                    address: branch.address,
                    phone: branch.phone,
                    operatingHours: branch.operatingHours,
                    showOnWebsite: branch.showOnWebsite,
                  };
                  const isSaving = savingBranchId === branch.id;
                  return (
                    <div
                      key={branch.id}
                      className="rounded-xl border border-beige-200 bg-cream-50/50 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-display font-semibold text-charcoal">{branch.name}</span>
                          <Badge tone="neutral">{branch.code}</Badge>
                          <Badge tone={draft.showOnWebsite ? 'success' : 'warning'}>
                            {draft.showOnWebsite ? 'Shown on website' : 'Hidden'}
                          </Badge>
                        </div>
                        <Switch
                          checked={draft.showOnWebsite}
                          onChange={(checked) =>
                            setBranchDrafts((prev) => ({
                              ...prev,
                              [branch.id]: { ...draft, showOnWebsite: checked },
                            }))
                          }
                          label="Show on public site"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                        <Input
                          label="Branch Name"
                          value={draft.name}
                          onChange={(e) =>
                            setBranchDrafts((prev) => ({
                              ...prev,
                              [branch.id]: { ...draft, name: e.target.value },
                            }))
                          }
                        />
                        <Input
                          label="Address"
                          placeholder="e.g. Bole Medhanialem, Addis Ababa"
                          value={draft.address}
                          onChange={(e) =>
                            setBranchDrafts((prev) => ({
                              ...prev,
                              [branch.id]: { ...draft, address: e.target.value },
                            }))
                          }
                        />
                        <Input
                          label="Phone"
                          placeholder="e.g. +251 911 000 000"
                          value={draft.phone}
                          onChange={(e) =>
                            setBranchDrafts((prev) => ({
                              ...prev,
                              [branch.id]: { ...draft, phone: e.target.value },
                            }))
                          }
                        />
                        <Input
                          label="Opening Hours"
                          placeholder="e.g. Daily 8:00 AM – 8:00 PM"
                          value={draft.operatingHours}
                          onChange={(e) =>
                            setBranchDrafts((prev) => ({
                              ...prev,
                              [branch.id]: { ...draft, operatingHours: e.target.value },
                            }))
                          }
                        />
                      </div>

                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          icon={<Save className="w-3.5 h-3.5" />}
                          disabled={isSaving}
                          onClick={() => void saveBranch(branch.id)}
                        >
                          {isSaving ? 'Saving…' : 'Save Branch'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      ) : tab === 'products' ? (
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold text-charcoal">
                Product Photos &amp; Descriptions
              </h3>
              <p className="text-sm text-charcoal-muted mt-0.5">
                Upload JPG, PNG, or WEBP photos (max 5 MB) and edit each product’s public description.
              </p>
            </div>
            <Button
              size="sm"
              icon={<Save className="w-3.5 h-3.5" />}
              disabled={saving || !settings}
              onClick={() => void saveSettings()}
            >
              {saving ? 'Saving…' : 'Save Featured Selection'}
            </Button>
          </div>

          {missingPhotoProducts.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
              <strong>Products missing photos ({missingPhotoProducts.length}):</strong>{' '}
              {missingPhotoProducts.map((p) => productName(p)).join(', ')}. These show the neutral logo placeholder until you upload a photo.
            </div>
          )}

          <div className="divide-y divide-beige-100">
            {products.map((p) => {
              const descDraft = productDescDrafts[p.id] ?? p.description ?? '';
              const photoBusy = photoBusyProductId === p.id;
              const isSavingDesc = savingProductId === p.id;
              return (
                <div key={p.id} className="py-4 flex flex-col md:flex-row gap-4 items-start">
                  {/* Photo preview & actions */}
                  <div className="w-full md:w-44 shrink-0 space-y-2">
                    <div className="aspect-[4/3] w-full rounded-xl overflow-hidden border border-beige-200 bg-beige-100">
                      <ProductArt product={p} logoUrl={settings?.logoUrl} className="w-full h-full" />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <label className="inline-flex items-center justify-center gap-1 flex-1 rounded-lg border border-beige-300 bg-white hover:bg-beige-100 px-2.5 py-1.5 text-[11px] font-semibold text-charcoal cursor-pointer transition-colors">
                        <Upload className="w-3 h-3" />
                        {photoBusy ? 'Uploading…' : p.imageUrl ? 'Replace' : 'Upload Photo'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          disabled={photoBusy}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            void handleProductPhotoUpload(p, file);
                          }}
                        />
                      </label>
                      {p.imageUrl && (
                        <button
                          type="button"
                          disabled={photoBusy}
                          onClick={() => void handleProductPhotoRemove(p)}
                          aria-label={`Remove photo for ${productName(p)}`}
                          className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-white hover:bg-red-50 px-2 py-1.5 text-[11px] font-semibold text-red-700 transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Description & website visibility */}
                  <div className="flex-1 min-w-0 w-full space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-base font-semibold text-charcoal">{productName(p)}</p>
                        <p className="text-xs text-charcoal-muted">
                          {formatEtb(p.price)} · {p.available ? 'Available' : 'Sold out'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 text-xs text-charcoal-soft cursor-pointer">
                          <input
                            type="checkbox"
                            checked={featuredProductIds.includes(p.id)}
                            disabled={!p.visibleOnWebsite}
                            onChange={(event) =>
                              setFeaturedProductIds((current) =>
                                event.target.checked
                                  ? [...current, p.id]
                                  : current.filter((id) => id !== p.id)
                              )
                            }
                          />
                          Featured on Home
                        </label>
                        <Button
                          size="sm"
                          variant={p.visibleOnWebsite ? 'secondary' : 'outline'}
                          disabled={isSavingDesc}
                          onClick={() =>
                            void saveProductDetails(p, { visibleOnWebsite: !p.visibleOnWebsite })
                          }
                        >
                          {p.visibleOnWebsite ? 'Visible' : 'Hidden'}
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                      <div className="flex-1">
                        <Textarea
                          label="Public Description"
                          rows={2}
                          placeholder="Describe this product's flavor, texture, or ingredients…"
                          value={descDraft}
                          onChange={(e) =>
                            setProductDescDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />
                      </div>
                      <Button
                        size="sm"
                        icon={<Save className="w-3.5 h-3.5" />}
                        disabled={isSavingDesc}
                        onClick={() => void saveProductDetails(p, { description: descDraft.trim() })}
                        className="shrink-0"
                      >
                        {isSavingDesc ? 'Saving…' : 'Save'}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
            {products.length === 0 && (
              <p className="text-sm text-charcoal-muted py-6 text-center">No products in catalog yet.</p>
            )}
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {inquiries.length === 0 ? (
            <Card className="p-6 text-sm text-charcoal-muted">No website enquiries have been submitted.</Card>
          ) : (
            inquiries.map((inq) => (
              <Card key={inq.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Mail className="w-4 h-4 text-green-800" />
                      <h3 className="font-semibold text-charcoal">{inq.name}</h3>
                      <Badge tone={inq.handled ? 'success' : 'warning'}>
                        {inq.handled ? 'Handled' : 'Open'}
                      </Badge>
                      <Badge tone="neutral">{inq.type}</Badge>
                    </div>
                    <p className="text-xs text-charcoal-muted">
                      {inq.email}
                      {inq.phone ? ` · ${inq.phone}` : ''} · {dateTimeLabel(inq.createdAt)}
                    </p>
                    <p className="text-sm text-charcoal-soft pt-1 whitespace-pre-wrap">{inq.message}</p>
                  </div>
                  {!inq.handled && (
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      onClick={() => {
                        void websiteApi
                          .updateInquiry(inq.id, { handled: true })
                          .then((updated) => {
                            setInquiries((prev) => prev.map((row) => (row.id === inq.id ? updated : row)));
                            toast.push('Enquiry marked as handled.', 'success');
                          })
                          .catch((error) =>
                            toast.push(extractErrorMessage(error, 'Could not update enquiry.'), 'error')
                          );
                      }}
                    >
                      Mark Handled
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}
