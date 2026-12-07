import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { Button, Card, Input, useToast } from '@/components/ui';
import { defaultPortalRoute, useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import type { AdminRole } from '@/types';

const demoAccounts: { role: AdminRole; email: string; password: string }[] = [
  { role: 'owner', email: 'owner@seasoncake.example', password: 'owner123' },
  { role: 'kitchen', email: 'kitchen@seasoncake.example', password: 'kitchen123' },
  { role: 'cafe', email: 'cafe@seasoncake.example', password: 'cafe123' },
];

export function BmsLoginPage() {
  const { currentUser, signIn } = useAdminAuth();
  const { language, setLanguage, t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('owner@seasoncake.example');
  const [password, setPassword] = useState('owner123');

  if (currentUser) {
    return <Navigate to={defaultPortalRoute(currentUser.role, '/bms')} replace />;
  }

  const doSignIn = (targetEmail: string, targetPassword: string, expectedRole?: AdminRole) => {
    const res = signIn(targetEmail, targetPassword);
    if (!res.ok) {
      toast.push(
        res.reason === 'inactive' ? t('error.inactive') : t('error.invalidLogin'),
        'error'
      );
      return;
    }
    const role: AdminRole =
      expectedRole ??
      (targetEmail.includes('kitchen')
        ? 'kitchen'
        : targetEmail.includes('cafe')
          ? 'cafe'
          : 'owner');
    navigate(defaultPortalRoute(role, '/bms'), { replace: true });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    doSignIn(email, password);
  };

  return (
    <div className="min-h-screen bg-cream-50 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-charcoal-muted hover:text-charcoal"
          >
            <ArrowLeft className="w-4 h-4" /> {t('brand.viewWebsite')}
          </Link>
          <div className="inline-flex rounded-full border border-beige-300 bg-white p-0.5">
            {(['en', 'am'] as const).map((langOption) => (
              <button
                key={langOption}
                type="button"
                onClick={() => setLanguage(langOption)}
                className={`px-3 h-7 rounded-full text-xs font-semibold transition-colors ${
                  language === langOption
                    ? 'bg-green-900 text-cream-100'
                    : 'text-charcoal-soft hover:bg-beige-100'
                }`}
              >
                {langOption === 'en' ? 'EN' : 'አማርኛ'}
              </button>
            ))}
          </div>
        </div>

        <Card className="p-6 sm:p-8 shadow-soft border border-beige-200">
          <div className="flex items-center gap-3 mb-6">
            <span className="w-11 h-11 rounded-full bg-cream-100 border border-beige-200 overflow-hidden flex items-center justify-center shrink-0">
              <BrandLogo className="w-full h-full" />
            </span>
            <div>
              <h1 className="font-display text-xl font-semibold text-charcoal">
                {t('login.title')}
              </h1>
              <p className="text-xs text-charcoal-muted mt-0.5">{t('login.subtitle')}</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label={t('login.email')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label={t('login.password')}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <Button type="submit" className="w-full" size="lg" icon={<KeyRound className="w-4 h-4" />}>
              {t('action.login')}
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-beige-200">
            <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-muted mb-3 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-green-700" /> {t('login.demo')}
            </p>
            <div className="grid gap-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.role}
                  type="button"
                  onClick={() => doSignIn(acc.email, acc.password, acc.role)}
                  className="flex items-center justify-between rounded-xl border border-beige-200 bg-cream-50 px-3.5 py-2.5 text-left hover:bg-beige-100 transition-colors"
                >
                  <div>
                    <p className="text-sm font-medium text-charcoal">{t(`role.${acc.role}`)}</p>
                    <p className="text-[11px] text-charcoal-muted">{acc.email}</p>
                  </div>
                  <span className="text-xs font-semibold text-green-800">{t('action.login')} →</span>
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
