import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Languages, Lock, Sparkles } from 'lucide-react';
import { Logo } from '@/components/shared/Logo';
import { BotanicalSprig } from '@/components/shared/ProductArt';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/hooks/useStore';
import { useI18n } from '@/i18n/I18nContext';
import { DEMO_PASSWORD, listDemoAccounts, login } from '@/services/live/authService';
import { BRAND, HAS_REMOTE_API } from '@/config/brand';
import { EDITORIAL_MEDIA } from '@/config/media';
import { EDITORIAL_EASE } from '@/lib/motion';
import { cn } from '@/utils/cn';

export function LoginPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { lang, setLang, roleName } = useI18n();

  const [email, setEmail] = useState(HAS_REMOTE_API ? '' : 'owner@seasonscake.demo');
  const [password, setPassword] = useState(HAS_REMOTE_API ? '' : DEMO_PASSWORD);
  const [submitting, setSubmitting] = useState(false);
  const accounts = listDemoAccounts();

  const from = (location.state as { from?: string } | null)?.from ?? '/admin';

  if (session) return <Navigate to={from} replace />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const employee = await login(email, password);
      toast.success(
        lang === 'am' ? `እንኳን ደህና መጡ፣ ${employee.name}።` : `Welcome back, ${employee.name}.`,
      );
      navigate(from, { replace: true });
    } catch (error) {
      toast.error(error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-forest-deep text-cream lg:block">
        <img
          src={EDITORIAL_MEDIA.cafeCounter.src}
          alt={EDITORIAL_MEDIA.cafeCounter.alt}
          className="absolute inset-0 h-full w-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-deep via-forest-deep/85 to-forest-deep/55" />
        <BotanicalSprig className="absolute right-8 top-10 h-52 w-40 opacity-25" />

        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center justify-between gap-4">
            <Logo invert />
            <img
              src={BRAND.logoPath}
              alt="Seasons Cake official logo mark"
              width={52}
              height={52}
              className="h-13 w-13 rounded-2xl border border-cream/20 object-cover shadow-soft"
            />
          </div>

          <div className="max-w-md">
            <p className="eyebrow text-clay-soft">
              {lang === 'am' ? 'የዳቦ ቤት እና ካፌ አስተዳደር' : 'Bakery & Café Operations'}
            </p>
            <h1 className="mt-4 font-display text-4xl leading-tight text-cream">
              {lang === 'am'
                ? 'ሽያጭ፣ ኩሽና እና ክምችት በአንድ ቦታ።'
                : 'POS, Kitchen Queue & Stock Handover in One Workspace.'}
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-cream/70">
              {lang === 'am'
                ? 'ቀጥታ የኩሽና ማንቂያዎች፣ የዕለት ግብዓት አጠቃቀም፣ የሱቅ ርክክብ ማረጋገጫ እና የትርፍ ሪፖርቶች።'
                : 'Live kitchen SLA alerts, daily ingredient withdrawals, Ready-for-Shop cashier confirmations, and profit reports.'}
            </p>
            <div className="mt-8 grid grid-cols-2 gap-3 text-xs">
              {(lang === 'am'
                ? [
                    'EN / አማርኛ ፈጣን ቋንቋ',
                    'የኩሽና ወረፋ ማንቂያ',
                    'የጥሬ ዕቃ ክትትል',
                    'የሱቅ ርክክብ ማረጋገጫ',
                  ]
                : [
                    'Instant EN / አማርኛ UI',
                    'Live Kitchen SLA Alerts',
                    'Daily Usage Deduction',
                    'Cashier Shop Handover',
                  ]
              ).map((item) => (
                <div
                  key={item}
                  className="flex items-start gap-2 rounded-xl border border-cream/10 bg-cream/5 px-3 py-2.5 text-cream/75"
                >
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-clay-soft" />
                  {item}
                </div>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-cream/45">
            {HAS_REMOTE_API
              ? 'Live Django + PostgreSQL workspace — role-based permissions enforced server-side.'
              : 'Demo environment — accounts and passwords are placeholders, not production credentials.'}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center px-5 py-12 sm:px-10">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EDITORIAL_EASE }}
          className="w-full max-w-md"
        >
          <div className="mb-8 flex items-center justify-between gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-forest"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {lang === 'am' ? 'ወደ ድረ-ገጽ ተመለስ' : 'Back to website'}
            </Link>

            <div className="inline-flex items-center rounded-full border border-line bg-cream p-0.5">
              <span className="pl-2 pr-1 text-muted">
                <Languages className="h-3.5 w-3.5" />
              </span>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors',
                  lang === 'en' ? 'bg-forest text-cream' : 'text-muted hover:text-ink',
                )}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('am')}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors',
                  lang === 'am' ? 'bg-forest text-cream' : 'text-muted hover:text-ink',
                )}
              >
                አማርኛ
              </button>
            </div>
          </div>

          <p className="eyebrow">Seasons Cake BMS</p>
          <h1 className="mt-2 font-display text-3xl text-forest-deep">
            {lang === 'am' ? 'ወደ ስርዓቱ ይግቡ' : 'Sign in to the workspace'}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {lang === 'am'
              ? 'እያንዳንዱ ሰራተኛ በሚናው መሰረት ይገባል።'
              : 'Role-aware access for cashiers, kitchen staff, storekeepers, and managers.'}
          </p>

          <form onSubmit={(event) => void submit(event)} className="mt-7 space-y-4">
            <Field label={lang === 'am' ? 'ኢሜይል' : 'Email'} htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Field label={lang === 'am' ? 'የይለፍ ቃል' : 'Password'} htmlFor="password">
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            <Button type="submit" className="w-full" size="lg" disabled={submitting}>
              <Lock className="h-4 w-4" />
              {submitting
                ? lang === 'am'
                  ? 'በመግባት ላይ…'
                  : 'Signing in…'
                : lang === 'am'
                  ? 'ግባ'
                  : 'Sign in'}
            </Button>
          </form>

          {!HAS_REMOTE_API && (
            <div className="mt-8 rounded-2xl border border-line bg-cream p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                {lang === 'am' ? 'የሙከራ መለያዎች' : 'Demo accounts'}
              </p>
              <p className="mt-1 text-xs text-muted">
                {lang === 'am' ? 'የሁሉም መለያዎች የይለፍ ቃል፡' : 'Password for all demo accounts:'}{' '}
                <span className="font-mono font-semibold text-ink">{DEMO_PASSWORD}</span>
              </p>
              <div className="mt-3 grid gap-1.5">
                {accounts.map((account) => (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() => {
                      setEmail(account.email);
                      setPassword(DEMO_PASSWORD);
                    }}
                    className={cn(
                      'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                      email === account.email
                        ? 'border-forest/30 bg-forest-wash text-forest-deep'
                        : 'border-line bg-paper/50 text-ink-soft hover:border-forest/20 hover:bg-paper',
                    )}
                  >
                    <span>
                      <span className="font-semibold">{roleName(account.role)}</span>
                      <span className="ml-2 text-muted">{account.email}</span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-50" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
