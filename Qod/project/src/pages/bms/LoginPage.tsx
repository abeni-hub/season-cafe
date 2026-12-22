import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, KeyRound, MailCheck } from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { Button, Card, Input, Modal, Spinner, useToast } from '@/components/ui';
import { canAccessPortalRoute, resolveDefaultPortalRoute, useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { extractErrorMessage } from '@/services/http';

export function BmsLoginPage() {
  const { currentUser, isHydrating, signIn, requestPasswordReset, confirmPasswordReset } =
    useAdminAuth();
  const { language, setLanguage, t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [working, setWorking] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const [resetOpen, setResetOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetWorking, setResetWorking] = useState(false);
  const [resetMessage, setResetMessage] = useState('');
  const [resetError, setResetError] = useState('');

  if (isHydrating) {
    return (
      <div className="min-h-screen bg-cream-50 flex items-center justify-center">
        <Spinner className="w-7 h-7 text-green-700" />
      </div>
    );
  }

  if (currentUser) {
    const nextPath = (location.state as { from?: string } | null)?.from;
    const safeTarget =
      nextPath && canAccessPortalRoute(currentUser, nextPath)
        ? nextPath
        : resolveDefaultPortalRoute(currentUser, '/bms');
    return <Navigate to={safeTarget} replace />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage('');
    setWorking(true);
    try {
      const res = await signIn(email, password);
      if (!res.ok) {
        const msg =
          res.error ||
          (res.reason === 'inactive' ? t('error.inactive') : t('error.invalidLogin'));
        setErrorMessage(msg);
        toast.push(msg, 'error');
        return;
      }
      const nextPath = (location.state as { from?: string } | null)?.from;
      const safeTarget =
        nextPath && canAccessPortalRoute(res.user, nextPath)
          ? nextPath
          : resolveDefaultPortalRoute(res.user, '/bms');
      navigate(safeTarget, { replace: true });
    } finally {
      setWorking(false);
    }
  };

  const handleResetRequest = async (event: FormEvent) => {
    event.preventDefault();
    setResetError('');
    setResetMessage('');
    setResetWorking(true);
    try {
      const res = await requestPasswordReset(resetEmail);
      setResetMessage(
        res.reset_token
          ? `${res.detail} Token: ${res.reset_token}`
          : res.detail
      );
      if (res.reset_token) {
        setResetToken(res.reset_token);
      }
      setResetStep('confirm');
    } catch (err) {
      setResetError(extractErrorMessage(err, 'Unable to send reset request.'));
    } finally {
      setResetWorking(false);
    }
  };

  const handleResetConfirm = async (event: FormEvent) => {
    event.preventDefault();
    setResetError('');
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetWorking(true);
    try {
      const res = await confirmPasswordReset({
        token: resetToken,
        newPassword,
        confirmPassword,
      });
      toast.push(res.detail || 'Password reset successfully.', 'success');
      setResetOpen(false);
      setResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setResetMessage('');
    } catch (err) {
      setResetError(extractErrorMessage(err, 'Unable to reset password.'));
    } finally {
      setResetWorking(false);
    }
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

          {errorMessage && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label={t('login.email')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@seasoncake.example"
              autoComplete="email"
              required
            />
            <Input
              label={t('login.password')}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <Button
              type="submit"
              className="w-full"
              size="lg"
              disabled={working}
              icon={working ? <Spinner className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
            >
              {working ? t('common.loading') : t('action.login')}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-between text-xs text-charcoal-muted">
            <button
              type="button"
              onClick={() => {
                setResetEmail(email);
                setResetStep('request');
                setResetError('');
                setResetMessage('');
                setResetOpen(true);
              }}
              className="font-medium text-green-800 hover:underline"
            >
              Forgot or reset password?
            </button>
            <span>JWT secured · Multi-branch ERP</span>
          </div>
        </Card>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title={resetStep === 'request' ? 'Request Password Reset' : 'Confirm Password Reset'}
        subtitle="Use your registered Seasons Cake ERP account email."
      >
        {resetError && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {resetError}
          </div>
        )}
        {resetMessage && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
            <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-all">{resetMessage}</span>
          </div>
        )}

        {resetStep === 'request' ? (
          <form onSubmit={handleResetRequest} className="space-y-4">
            <Input
              label="Account Email"
              type="email"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              required
            />
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setResetStep('confirm')}
                className="text-xs text-green-800 hover:underline"
              >
                Already have a reset token?
              </button>
              <Button type="submit" disabled={resetWorking}>
                {resetWorking ? 'Sending...' : 'Request Reset'}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleResetConfirm} className="space-y-4">
            <Input
              label="Reset Token"
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              required
            />
            <Input
              label="New Password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              required
            />
            <Input
              label="Confirm New Password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              minLength={8}
              required
            />
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setResetStep('request')}
                className="text-xs text-charcoal-muted hover:underline"
              >
                Back to request
              </button>
              <Button type="submit" disabled={resetWorking}>
                {resetWorking ? 'Updating...' : 'Set New Password'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
