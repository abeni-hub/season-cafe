import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  BatchStatus,
  Expense,
  Language,
  MovementReason,
  OrderStatus,
  OrderType,
  PaymentMethod,
  Product,
  Role,
} from '@/types/domain';
import { useDb, useSession } from '@/hooks/useStore';
import { setMyLanguagePreference } from '@/services/employeeService';
import { formatCents } from '@/utils/money';
import {
  batchStatusLabel,
  expenseCategoryLabel,
  locationLabel,
  movementReasonLabel,
  orderStatusLabel,
  orderTypeLabel,
  paymentMethodLabel,
  roleLabel,
  translate,
  type TranslationKey,
} from './translations';

const LANG_STORAGE_KEY = 'seasons-cake.lang.v1';

interface I18nContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  toggleLang: () => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  money: (cents: number, opts?: { compact?: boolean }) => string;
  productName: (product?: Pick<Product, 'name' | 'nameAm'>) => string;
  productTagline: (product?: Pick<Product, 'tagline' | 'taglineAm'>) => string;
  locationName: (id: 'home_bakery' | 'cafe') => string;
  paymentMethodName: (method: PaymentMethod, lang?: Language) => string;
  roleName: (role: Role, lang?: Language) => string;
  orderStatusName: (status: OrderStatus, lang?: Language) => string;
  orderTypeName: (type: OrderType, lang?: Language) => string;
  batchStatusName: (status: BatchStatus, lang?: Language) => string;
  movementReasonName: (reason: MovementReason, lang?: Language) => string;
  expenseCategoryName: (cat: Expense['category'], lang?: Language) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readStoredLang(): Language | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    return raw === 'am' || raw === 'en' ? raw : null;
  } catch {
    return null;
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const db = useDb();
  const [lang, setLangState] = useState<Language>(() => {
    return readStoredLang() ?? session?.preferredLanguage ?? 'en';
  });

  useEffect(() => {
    if (session?.preferredLanguage && !readStoredLang()) {
      setLangState(session.preferredLanguage);
    }
  }, [session?.employeeId, session?.preferredLanguage]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LANG_STORAGE_KEY, next);
      }
    } catch {
      // ignore storage failure
    }
    setMyLanguagePreference(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'am' : 'en');
  }, [lang, setLang]);

  const value = useMemo<I18nContextValue>(() => {
    const currency = db.settings.currency || 'ETB';
    return {
      lang,
      setLang,
      toggleLang,
      t: (key, vars) => translate(lang, key, vars),
      money: (cents, opts) => formatCents(cents, currency, { ...opts, lang }),
      productName: (product) => {
        if (!product) return '';
        return lang === 'am' && product.nameAm ? product.nameAm : product.name;
      },
      productTagline: (product) => {
        if (!product) return '';
        return lang === 'am' && product.taglineAm ? product.taglineAm : product.tagline;
      },
      locationName: (id) => locationLabel(id, lang),
      paymentMethodName: (method, l = lang) => paymentMethodLabel(method, l),
      roleName: (role, l = lang) => roleLabel(role, l),
      orderStatusName: (status, l = lang) => orderStatusLabel(status, l),
      orderTypeName: (type, l = lang) => orderTypeLabel(type, l),
      batchStatusName: (status, l = lang) => batchStatusLabel(status, l),
      movementReasonName: (reason, l = lang) => movementReasonLabel(reason, l),
      expenseCategoryName: (cat, l = lang) => expenseCategoryLabel(cat, l),
    };
  }, [lang, setLang, toggleLang, db.settings.currency]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: 'en',
      setLang: () => {},
      toggleLang: () => {},
      t: (key, vars) => translate('en', key, vars),
      money: (cents, opts) => formatCents(cents, 'ETB', { ...opts, lang: 'en' }),
      productName: (product) => product?.name ?? '',
      productTagline: (product) => product?.tagline ?? '',
      locationName: (id) => locationLabel(id, 'en'),
      paymentMethodName: (method, l = 'en') => paymentMethodLabel(method, l),
      roleName: (role, l = 'en') => roleLabel(role, l),
      orderStatusName: (status, l = 'en') => orderStatusLabel(status, l),
      orderTypeName: (type, l = 'en') => orderTypeLabel(type, l),
      batchStatusName: (status, l = 'en') => batchStatusLabel(status, l),
      movementReasonName: (reason, l = 'en') => movementReasonLabel(reason, l),
      expenseCategoryName: (cat, l = 'en') => expenseCategoryLabel(cat, l),
    };
  }
  return ctx;
}
