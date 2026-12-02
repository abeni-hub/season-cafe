import { useI18n } from '@/i18n/I18nContext';

export function Money({ cents, compact }: { cents: number; compact?: boolean }) {
  const { money } = useI18n();
  return <>{money(cents, { compact })}</>;
}
