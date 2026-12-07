import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, LockKeyhole, Mail } from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { Button, Input, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { defaultRoute } from '@/layouts/AdminLayout';

export function LoginPage() {
  const { t } = useI18n();
  const { signIn } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [email, setEmail] = useState('owner@seasoncake.example');
  const [password, setPassword] = useState('owner123');
  const [working, setWorking] = useState(false);
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setWorking(true);
    const result = signIn(email, password);
    setWorking(false);
    if (!result.ok) return toast.push(result.reason === 'inactive' ? t('error.inactive') : t('error.invalidLogin'), 'error');
    const next = (location.state as { from?: string } | null)?.from;
    navigate(next || '/admin', { replace: true });
  };
  return <div className="min-h-screen bg-green-900 flex items-center justify-center px-4 py-10"><div className="w-full max-w-md bg-white rounded-2xl shadow-lift p-7 sm:p-9"><div className="flex items-center gap-3 mb-8"><span className="w-14 h-14 rounded-full overflow-hidden border border-beige-200"><BrandLogo className="w-full h-full" /></span><div><p className="font-display text-xl font-semibold text-charcoal">SEASON CAKE</p><p className="text-xs uppercase tracking-[0.2em] text-charcoal-muted">{t('brand.portal')}</p></div></div><h1 className="font-display text-3xl font-semibold text-charcoal">{t('login.title')}</h1><p className="mt-2 text-sm text-charcoal-muted">{t('login.subtitle')}</p><form onSubmit={submit} className="mt-7 space-y-4"><div><label className="block text-sm font-medium text-charcoal mb-1.5" htmlFor="admin-email"><span className="inline-flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" />{t('login.email')}</span></label><Input id="admin-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></div><div><label className="block text-sm font-medium text-charcoal mb-1.5" htmlFor="admin-password"><span className="inline-flex items-center gap-1.5"><LockKeyhole className="w-3.5 h-3.5" />{t('login.password')}</span></label><Input id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></div><Button type="submit" size="lg" className="w-full" disabled={working} icon={<ArrowRight className="w-4 h-4" />}>{working ? t('common.loading') : t('action.login')}</Button></form><div className="mt-6 rounded-xl bg-beige-100 p-4 text-xs text-charcoal-muted leading-relaxed"><p className="font-medium text-charcoal-soft">{t('login.demo')}</p><p className="mt-1">owner@seasoncake.example / owner123</p><p>kitchen@seasoncake.example / kitchen123</p><p>cafe@seasoncake.example / cafe123</p></div></div></div>;
}
