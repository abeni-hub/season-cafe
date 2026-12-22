import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, LockKeyhole, Mail } from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { Button, Input, Spinner, useToast } from '@/components/ui';
import { resolveDefaultPortalRoute, useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';

export function LoginPage() {
  const { t } = useI18n();
  const { currentUser, isHydrating, signIn } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [working, setWorking] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  if (isHydrating) {
    return (
      <div className="min-h-screen bg-green-900 flex items-center justify-center">
        <Spinner className="w-7 h-7 text-cream-100" />
      </div>
    );
  }

  if (currentUser) {
    return <Navigate to={resolveDefaultPortalRoute(currentUser, '/admin')} replace />;
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setWorking(true);
    try {
      const result = await signIn(email, password);
      if (!result.ok) {
        const msg =
          result.error ||
          (result.reason === 'inactive' ? t('error.inactive') : t('error.invalidLogin'));
        setErrorMessage(msg);
        toast.push(msg, 'error');
        return;
      }
      const next = (location.state as { from?: string } | null)?.from;
      navigate(
        next && next !== '/admin/login' ? next : resolveDefaultPortalRoute(result.user, '/admin'),
        { replace: true }
      );
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="min-h-screen bg-green-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lift p-7 sm:p-9">
        <div className="flex items-center gap-3 mb-8">
          <span className="w-14 h-14 rounded-full overflow-hidden border border-beige-200">
            <BrandLogo className="w-full h-full" />
          </span>
          <div>
            <p className="font-display text-xl font-semibold text-charcoal">SEASONS CAKE</p>
            <p className="text-xs uppercase tracking-[0.2em] text-charcoal-muted">
              {t('brand.portal')}
            </p>
          </div>
        </div>
        <h1 className="font-display text-3xl font-semibold text-charcoal">{t('login.title')}</h1>
        <p className="mt-2 text-sm text-charcoal-muted">{t('login.subtitle')}</p>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={submit} className="mt-7 space-y-4">
          <div>
            <label className="block text-sm font-medium text-charcoal mb-1.5" htmlFor="admin-email">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                {t('login.email')}
              </span>
            </label>
            <Input
              id="admin-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div>
            <label
              className="block text-sm font-medium text-charcoal mb-1.5"
              htmlFor="admin-password"
            >
              <span className="inline-flex items-center gap-1.5">
                <LockKeyhole className="w-3.5 h-3.5" />
                {t('login.password')}
              </span>
            </label>
            <Input
              id="admin-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={working}
            icon={working ? <Spinner className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          >
            {working ? t('common.loading') : t('action.login')}
          </Button>
        </form>
      </div>
    </div>
  );
}
