import { useState } from 'react';
import { CheckCircle2, Globe2, Mail, RotateCcw, Save } from 'lucide-react';
import { PageHeader, DemoBanner, dateTimeLabel } from '@/components/bms/shared';
import { Badge, Button, Card, CardHeader, Input, Tabs, Textarea, useToast } from '@/components/ui';
import { useAdminStore } from '@/admin/store';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';

export function ContentPage() {
  const {
    websiteSettings,
    products,
    inquiries,
    updateWebsiteSettings,
    updateProduct,
    markInquiryHandled,
    resetDemoData,
  } = useAdminStore();
  const { resetDemoAccounts } = useAdminAuth();
  const { t, formatEtb, productName } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('settings');
  const [heroTitle, setHeroTitle] = useState(websiteSettings.heroTitle);
  const [heroSubtitle, setHeroSubtitle] = useState(websiteSettings.heroSubtitle);
  const [cafeHours, setCafeHours] = useState(websiteSettings.cafeHours);
  const [homeBakeryNote, setHomeBakeryNote] = useState(websiteSettings.homeBakeryNote);
  const [bannerText, setBannerText] = useState(websiteSettings.bannerText);

  const openCount = inquiries.filter((i) => !i.handled).length;

  const saveSettings = () => {
    updateWebsiteSettings({
      heroTitle: heroTitle.trim(),
      heroSubtitle: heroSubtitle.trim(),
      cafeHours: cafeHours.trim(),
      homeBakeryNote: homeBakeryNote.trim(),
      bannerText: bannerText.trim(),
    });
    toast.push('Website settings saved to localStorage', 'success');
  };

  const handleResetAll = () => {
    resetDemoData();
    resetDemoAccounts();
    toast.push('All demo data and accounts restored to defaults.', 'info');
  };

  return (
    <div>
      <PageHeader
        title={t('content.title')}
        subtitle={t('content.subtitle')}
        actions={
          <Button variant="outline" size="sm" icon={<RotateCcw className="w-4 h-4" />} onClick={handleResetAll}>
            {t('action.resetDemo')}
          </Button>
        }
      />
      <DemoBanner />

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
              subtitle="Persisted configuration for hero copy, hours, and announcements."
              action={<Globe2 className="w-4 h-4 text-green-800" />}
            />
            <Input label="Hero Headline" value={heroTitle} onChange={(e) => setHeroTitle(e.target.value)} />
            <Textarea label="Hero Subtitle" rows={3} value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} />
            <Input label="Café Operating Hours" value={cafeHours} onChange={(e) => setCafeHours(e.target.value)} />
            <Textarea label="Home Bakery Fulfilment Note" rows={2} value={homeBakeryNote} onChange={(e) => setHomeBakeryNote(e.target.value)} />
            <Input label="Banner Announcement" value={bannerText} onChange={(e) => setBannerText(e.target.value)} />
            <Button icon={<Save className="w-4 h-4" />} onClick={saveSettings}>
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
                  <Button
                    size="sm"
                    variant={p.visibleOnWebsite ? 'secondary' : 'outline'}
                    onClick={() => {
                      updateProduct(p.id, { visibleOnWebsite: !p.visibleOnWebsite });
                      toast.push(
                        `${productName(p)} ${!p.visibleOnWebsite ? 'shown' : 'hidden'} on website`,
                        'info'
                      );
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
          {inquiries.map((inq) => (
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
                    markInquiryHandled(inq.id, !inq.handled);
                    toast.push(inq.handled ? 'Enquiry reopened' : 'Enquiry marked handled', 'success');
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
