import { useEffect, useState } from 'react';
import { CheckCircle2, Globe2, Mail, Save } from 'lucide-react';
import { PageHeader, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Tabs, Textarea, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { websiteApi } from '@/services/websiteApi';
import type { WebsiteInquiry, WebsiteSettings } from '@/types';

export function ContentPage() {
  const {
    products,
    updateProduct,
  } = useAdminStore();
  const { t, formatEtb, productName } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('settings');
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [inquiries, setInquiries] = useState<WebsiteInquiry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [heroTitle, setHeroTitle] = useState('');
  const [heroSubtitle, setHeroSubtitle] = useState('');
  const [cafeHours, setCafeHours] = useState('');
  const [homeBakeryNote, setHomeBakeryNote] = useState('');
  const [bannerText, setBannerText] = useState('');
  const [featuredProductIds, setFeaturedProductIds] = useState<string[]>([]);

  const reload = () => Promise.all([websiteApi.getSettings(), websiteApi.listInquiries()]);
  useEffect(() => {
    let active = true;
    void reload().then(([loadedSettings, loadedInquiries]) => {
      if (!active) return;
      setSettings(loadedSettings);
      setHeroTitle(loadedSettings.heroTitle);
      setHeroSubtitle(loadedSettings.heroSubtitle);
      setCafeHours(loadedSettings.cafeHours);
      setHomeBakeryNote(loadedSettings.homeBakeryNote);
      setBannerText(loadedSettings.bannerText);
      setFeaturedProductIds(loadedSettings.featuredProductIds);
      setInquiries(loadedInquiries);
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : 'Website settings could not be loaded.');
    });
    return () => { active = false; };
  }, []);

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
      featuredProductIds: featuredProductIds.filter((id) => products.some((product) => product.id === id && product.visibleOnWebsite)),
      });
      setSettings(saved);
      toast.push('Website settings saved.', 'success');
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'Website settings could not be saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('content.title')}
        subtitle={t('content.subtitle')}
      />

      {loadError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{loadError}</p>}

      <div className="mb-6">
        <Tabs
          tabs={[
            { id: 'settings', label: 'Website Copy & Catalogue' },
            { id: 'inquiries', label: `Website Enquiries (${openCount} open)` },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'settings' ? (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <CardHeader
              title="Public Website Settings"
              subtitle="Public content managed by authorized website staff."
              action={<Globe2 className="w-4 h-4 text-green-800" />}
            />
            <Input label="Hero Headline" value={heroTitle} onChange={(e) => setHeroTitle(e.target.value)} />
            <Textarea label="Hero Subtitle" rows={3} value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} />
            <Input label="Café Operating Hours" value={cafeHours} onChange={(e) => setCafeHours(e.target.value)} />
            <Textarea label="Home Bakery Fulfilment Note" rows={2} value={homeBakeryNote} onChange={(e) => setHomeBakeryNote(e.target.value)} />
            <Input label="Banner Announcement" value={bannerText} onChange={(e) => setBannerText(e.target.value)} />
            <Button icon={<Save className="w-4 h-4" />} onClick={() => void saveSettings()} disabled={saving || !settings}>
              {t('action.save')}
            </Button>
          </Card>

          <Card className="p-6">
            <CardHeader
              title="Website Catalogue Visibility"
              subtitle="Products toggled Visible appear directly on the public website Products page."
            />
            <div className="divide-y divide-beige-100 mt-3">
              {products.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-charcoal">{productName(p)}</p>
                    <p className="text-xs text-charcoal-muted">
                      {formatEtb(p.price)} · {p.available ? 'In stock status: Available' : 'Sold out'}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-charcoal-muted">
                    <input type="checkbox" checked={featuredProductIds.includes(p.id)} disabled={!p.visibleOnWebsite} onChange={(event) => setFeaturedProductIds((current) => event.target.checked ? [...current, p.id] : current.filter((id) => id !== p.id))} />
                    Featured
                  </label>
                  <Button
                    size="sm"
                    variant={p.visibleOnWebsite ? 'secondary' : 'outline'}
                    onClick={() => {
                      void updateProduct(p.id, { visibleOnWebsite: !p.visibleOnWebsite })
                        .then(() => toast.push(`${productName(p)} ${!p.visibleOnWebsite ? 'shown' : 'hidden'} on website`, 'success'))
                        .catch((error: unknown) => toast.push(error instanceof Error ? error.message : 'Catalog update failed.', 'error'));
                    }}
                  >
                    {p.visibleOnWebsite ? 'Visible' : 'Hidden'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          {inquiries.length === 0 ? <Card className="p-6 text-sm text-charcoal-muted">No website enquiries have been submitted.</Card> : inquiries.map((inq) => (
            <Card key={inq.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-green-800" />
                    <h3 className="font-semibold text-charcoal">{inq.name}</h3>
                    <Badge tone="brand">{inq.type.replace('_', ' ')}</Badge>
                    <Badge tone={inq.handled ? 'success' : 'warning'} dot>
                      {inq.handled ? 'Handled' : 'New'}
                    </Badge>
                  </div>
                  <p className="text-xs text-charcoal-muted">
                    {[inq.email, inq.phone].filter(Boolean).join(' · ')} · {dateTimeLabel(inq.createdAt)}
                  </p>
                  <p className="text-sm text-charcoal-soft pt-2">{inq.message}</p>
                </div>
                <Button
                  size="sm"
                  variant={inq.handled ? 'ghost' : 'outline'}
                  icon={<CheckCircle2 className="w-4 h-4" />}
                  onClick={() => {
                    void websiteApi.updateInquiry(inq.id, { handled: !inq.handled }).then((updated) => {
                      setInquiries((current) => current.map((item) => item.id === updated.id ? updated : item));
                      toast.push(updated.handled ? 'Enquiry marked handled' : 'Enquiry reopened', 'success');
                    }).catch((error: unknown) => toast.push(error instanceof Error ? error.message : 'Enquiry update failed.', 'error'));
                  }}
                >
                  {inq.handled ? 'Reopen' : 'Mark Handled'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
