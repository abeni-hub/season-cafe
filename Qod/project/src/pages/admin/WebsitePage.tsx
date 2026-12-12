import { useEffect, useState } from 'react';
import { Globe2, Save } from 'lucide-react';
import { Button, Card, Input, useToast } from '@/components/ui';
import { useI18n } from '@/admin/i18n';
import { AdminHeader } from '@/pages/admin/shared';
import { websiteApi } from '@/services/websiteApi';
import type { WebsiteInquiry, WebsiteSettings } from '@/types';

export function WebsitePage() {
  const { t } = useI18n();
  const toast = useToast();
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [inquiries, setInquiries] = useState<WebsiteInquiry[]>([]);
  const [tagline, setTagline] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([websiteApi.getSettings(), websiteApi.listInquiries()]).then(([website, entries]) => {
      if (!active) return;
      setSettings(website);
      setTagline(website.heroSubtitle);
      setInquiries(entries);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Website data could not be loaded.');
    });
    return () => { active = false; };
  }, []);

  const save = async () => {
    try {
      const updated = await websiteApi.updateSettings({ heroSubtitle: tagline.trim() });
      setSettings(updated);
      toast.push(t('action.save'), 'success');
    } catch (reason) {
      toast.push(reason instanceof Error ? reason.message : 'Website settings could not be saved.', 'error');
    }
  };

  return <div>
    <AdminHeader titleKey="website.title" subtitleKey="website.subtitle" />
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div className="grid lg:grid-cols-2 gap-6">
      <Card className="p-5">
        <div className="flex items-center gap-3"><Globe2 className="w-5 h-5 text-green-700" /><h2 className="font-display text-lg font-semibold">Business settings</h2></div>
        <div className="mt-5 space-y-4">
          <Input label="Hero headline" value={settings?.heroTitle ?? ''} readOnly />
          <Input label="Tagline" value={tagline} onChange={(event) => setTagline(event.target.value)} />
          <Button disabled={!settings} onClick={() => void save()} icon={<Save className="w-4 h-4" />}>{t('action.save')}</Button>
        </div>
      </Card>
      <Card className="p-5">
        <h2 className="font-display text-lg font-semibold">Contact enquiries ({inquiries.filter((item) => !item.handled).length})</h2>
        <p className="mt-1 text-sm text-charcoal-muted">Private enquiry details are available to authorized website staff only.</p>
        <div className="mt-4 space-y-2">
          {inquiries.length === 0 ? <p className="text-sm text-charcoal-muted">No website enquiries have been submitted.</p> : inquiries.slice(0, 5).map((inq) => <div key={inq.id} className="rounded-xl bg-beige-100 p-3 flex items-start justify-between gap-2"><div><p className="text-sm font-medium">{inq.name} · {inq.type.replace('_', ' ')}</p><p className="text-xs text-charcoal-muted mt-0.5">{inq.email}{inq.phone ? ` · ${inq.phone}` : ''}</p><p className="mt-1 text-xs text-charcoal-soft">{inq.message}</p></div><Button size="sm" variant="outline" onClick={() => void websiteApi.updateInquiry(inq.id, { handled: !inq.handled }).then((updated) => setInquiries((current) => current.map((item) => item.id === updated.id ? updated : item))).catch((reason: unknown) => toast.push(reason instanceof Error ? reason.message : 'Enquiry update failed.', 'error'))}>{inq.handled ? 'Reopen' : 'Mark Handled'}</Button></div>)}
        </div>
      </Card>
    </div>
  </div>;
}
