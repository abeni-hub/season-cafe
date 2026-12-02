import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  BellRing,
  Cake,
  CheckCheck,
  ClipboardList,
  ExternalLink,
  Flame,
  Globe2,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShoppingCart,
  UserCog,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Logo } from '@/components/shared/Logo';
import { useToast } from '@/components/ui/toast';
import { DemoBadge } from '@/components/shared/StatusPills';
import { useDb, useSession } from '@/hooks/useStore';
import { defaultLandingRoute, userHasPermission, type Permission } from '@/config/permissions';
import { logout } from '@/services/live/authService';
import { refreshRemoteSnapshot } from '@/services/api/session';
import {
  listDepartmentNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/services/live/notificationService';
import { kitchenQueueStats } from '@/services/kitchenService';
import { cn } from '@/utils/cn';
import { HAS_REMOTE_API } from '@/config/brand';
import { fadeInVariants } from '@/lib/motion';
import { useI18n } from '@/i18n/I18nContext';
import type { TranslationKey } from '@/i18n/translations';
import { isSoundEnabled, playQueueAlertSound, setSoundEnabled } from '@/utils/sound';

interface NavItem {
  to: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  permission: Permission;
  anyOf?: Permission[];
  end?: boolean;
  badgeType?: 'kitchen' | 'handover' | 'store';
}

interface NavSection {
  titleKey: TranslationKey;
  items: NavItem[];
}

const sections: NavSection[] = [
  {
    titleKey: 'nav.overview',
    items: [
      { to: '/admin', labelKey: 'nav.dashboard', icon: LayoutDashboard, permission: 'dashboard.view', end: true },
      { to: '/admin/pos', labelKey: 'nav.pos', icon: ShoppingCart, permission: 'pos.use', badgeType: 'handover' },
      {
        to: '/admin/kitchen',
        labelKey: 'nav.kitchen',
        icon: Flame,
        permission: 'kitchen.manage',
        anyOf: ['kitchen.manage', 'kitchen.view'],
        badgeType: 'kitchen',
      },
      { to: '/admin/orders', labelKey: 'nav.orders', icon: ClipboardList, permission: 'orders.view' },
    ],
  },
  {
    titleKey: 'nav.operations',
    items: [
      {
        to: '/admin/inventory',
        labelKey: 'nav.inventory',
        icon: Package,
        permission: 'inventory.view',
        anyOf: ['inventory.view', 'batches.view', 'material_requests.issue'],
        badgeType: 'store',
      },
      {
        to: '/admin/products',
        labelKey: 'nav.catalogue',
        icon: Cake,
        permission: 'products.view',
        anyOf: ['products.manage', 'products.view'],
      },
    ],
  },
  {
    titleKey: 'nav.admin',
    items: [
      { to: '/admin/reports', labelKey: 'nav.reports', icon: BarChart3, permission: 'reports.view' },
      {
        to: '/admin/employees',
        labelKey: 'nav.users',
        icon: UserCog,
        permission: 'employees.manage',
        anyOf: ['employees.manage', 'permissions.manage'],
      },
      { to: '/admin/website', labelKey: 'nav.website', icon: Globe2, permission: 'cms.manage' },
    ],
  },
];

export function BmsLayout() {
  const [open, setOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [popupDismissed, setPopupDismissed] = useState(false);

  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const db = useDb();
  const toast = useToast();
  const { lang, setLang, t, roleName, locationName } = useI18n();

  const canViewFinance = userHasPermission(session, 'finance.view');
  const canKitchen = userHasPermission(session, 'kitchen.manage');
  const canShopReceive = userHasPermission(session, 'orders.receive_dispatch');
  const canStore = userHasPermission(session, 'material_requests.issue') || userHasPermission(session, 'inventory.manage');

  const kStats = kitchenQueueStats(nowTick);
  const pendingMaterialReqs = (db.materialRequests ?? []).filter((r) => r.status === 'pending').length;
  const incomingDispatches =
    kStats.sentToShop +
    db.batches.filter((b) => b.handoverStatus === 'dispatched_to_shop').length;
  const notifications = listDepartmentNotifications(session);
  const unreadNotifs = notifications.filter((n) => !n.isRead);

  // Live SLA clock + near-real-time remote polling every 15s
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTick(Date.now());
      if (HAS_REMOTE_API && session) {
        void refreshRemoteSnapshot().catch(() => {});
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, [session]);

  // Trigger pop-up + sound for role-relevant live department updates
  const prevKitchenRef = useRef({
    total: kStats.totalActive,
    urgent: kStats.urgent,
    sentToShop: incomingDispatches,
    reqs: pendingMaterialReqs,
    unread: unreadNotifs.length,
  });
  useEffect(() => {
    const prev = prevKitchenRef.current;
    if (canKitchen && kStats.totalActive > prev.total) {
      setPopupDismissed(false);
      playQueueAlertSound('new');
      toast.push(
        lang === 'am' ? 'አዲስ ትዕዛዝ ወደ ኩሽና ገብቷል!' : 'New order received by Kitchen!',
        'info',
      );
    } else if (canShopReceive && incomingDispatches > prev.sentToShop) {
      setPopupDismissed(false);
      playQueueAlertSound('new');
      toast.push(t('alert.shopIncomingTitle', { count: incomingDispatches }), 'info');
    } else if (canStore && pendingMaterialReqs > prev.reqs) {
      setPopupDismissed(false);
      playQueueAlertSound('new');
      toast.push(`${pendingMaterialReqs} pending mass material request(s) for Store`, 'info');
    } else if (canKitchen && kStats.urgent > prev.urgent) {
      setPopupDismissed(false);
      playQueueAlertSound('urgent');
    } else if (unreadNotifs.length > prev.unread) {
      playQueueAlertSound('new');
    }
    prevKitchenRef.current = {
      total: kStats.totalActive,
      urgent: kStats.urgent,
      sentToShop: incomingDispatches,
      reqs: pendingMaterialReqs,
      unread: unreadNotifs.length,
    };
  }, [
    canKitchen,
    canShopReceive,
    canStore,
    kStats.totalActive,
    kStats.urgent,
    incomingDispatches,
    pendingMaterialReqs,
    unreadNotifs.length,
    lang,
    toast,
    t,
  ]);

  useEffect(() => {
    setOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playQueueAlertSound('new');
  };

  const signOut = async () => {
    try {
      await logout();
    } catch (error) {
      toast.error(error);
    }
    navigate('/admin/login');
  };

  const navSections = sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (!session) return false;
        const checks = item.anyOf ?? [item.permission];
        return checks.some((p) => userHasPermission(session, p));
      }),
    }))
    .filter((section) => section.items.length > 0);

  const activeNav = navSections
    .flatMap((section) =>
      section.items.map((item) => ({ ...item, sectionKey: section.titleKey })),
    )
    .find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
    );

  const handleOpenNotif = async (id: string, targetRoute?: string) => {
    try {
      await markNotificationRead(id);
    } catch {
      // ignore error during nav
    }
    setNotifOpen(false);
    if (targetRoute) navigate(targetRoute);
  };

  return (
    <div className="min-h-screen bg-paper">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-cream/10 bg-forest-deep text-cream transition-transform duration-200 lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between border-b border-cream/10 px-6 py-5">
          <Logo invert to={defaultLandingRoute(session)} compact />
          <button
            type="button"
            className="rounded-lg p-1.5 text-cream/60 hover:bg-cream/10 lg:hidden"
            onClick={() => setOpen(false)}
            aria-label={t('common.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="no-scrollbar flex-1 overflow-y-auto px-3 py-4" aria-label="BMS navigation">
          {navSections.map((section) => (
            <div key={section.titleKey} className="mb-5">
              <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[0.26em] text-cream/60">
                {t(section.titleKey)}
              </p>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const badgeCount =
                    item.badgeType === 'kitchen'
                      ? kStats.totalActive
                      : item.badgeType === 'handover'
                        ? incomingDispatches
                        : item.badgeType === 'store'
                          ? pendingMaterialReqs
                          : 0;
                  const urgent = item.badgeType === 'kitchen' && kStats.urgent > 0;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        onClick={() => setOpen(false)}
                        className={({ isActive }) =>
                          cn(
                            'group flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors',
                            isActive
                              ? 'bg-cream/12 text-cream shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                              : 'text-cream/65 hover:bg-cream/5 hover:text-cream',
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <span
                              className={cn(
                                'h-1.5 w-1.5 rounded-full transition-colors',
                                isActive ? 'bg-clay-soft' : 'bg-transparent',
                              )}
                            />
                            <item.icon
                              className={cn(
                                'h-4 w-4 shrink-0',
                                isActive ? 'text-cream' : 'text-cream/60',
                              )}
                            />
                            <span className="flex-1 truncate">{t(item.labelKey)}</span>
                            {badgeCount > 0 && (
                              <span
                                className={cn(
                                  'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                                  urgent
                                    ? 'animate-pulse bg-[#c94032] text-white'
                                    : 'bg-clay/90 text-cream',
                                )}
                              >
                                {badgeCount}
                              </span>
                            )}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-cream/10 p-4">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-cream/60 transition-colors hover:bg-cream/5 hover:text-cream"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t('layout.viewWebsite')}
          </Link>
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-cream/10 bg-cream/5 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-cream">{session?.name}</p>
              <p className="text-[10px] uppercase tracking-[0.14em] text-cream/65">
                {session ? roleName(session.role) : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg p-1.5 text-cream/55 transition-colors hover:bg-cream/10 hover:text-cream"
              aria-label={t('layout.signOut')}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <AnimatePresence>
        {open && (
          <motion.button
            type="button"
            aria-label="Close menu overlay"
            variants={fadeInVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed inset-0 z-40 bg-forest-deep/45 backdrop-blur-[1px] lg:hidden"
            onClick={() => setOpen(false)}
          />
        )}
      </AnimatePresence>

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                className="rounded-lg border border-line bg-cream p-2 text-forest lg:hidden"
                onClick={() => setOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              {activeNav && (
                <div className="hidden items-center gap-2 text-xs text-muted md:flex">
                  <span className="font-semibold uppercase tracking-[0.12em] text-muted/80">
                    {t(activeNav.sectionKey)}
                  </span>
                  <span className="text-line">/</span>
                  <span className="font-semibold text-forest-deep">{t(activeNav.labelKey)}</span>
                </div>
              )}
              <div className="hidden items-center gap-1.5 text-[11px] font-medium text-muted xl:flex">
                <span className="rounded-full border border-line bg-cream px-2.5 py-1">
                  {locationName('home_bakery')}
                </span>
                <span className="rounded-full border border-line bg-cream px-2.5 py-1">
                  {locationName('cafe')}
                </span>
                <span className="rounded-full border border-line bg-cream px-2.5 py-1 font-semibold text-forest-deep">
                  {lang === 'am' ? 'ETB / ብር' : db.settings.currency}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {canKitchen && kStats.urgent > 0 && (
                <Link
                  to="/admin/kitchen"
                  className="hidden items-center gap-1.5 rounded-full border border-[#e7c3b8] bg-[#f6e3dd] px-3 py-1 text-[11px] font-bold text-[#8d2f24] transition-colors hover:bg-[#efd3ca] sm:inline-flex"
                >
                  <BellRing className="h-3.5 w-3.5 animate-bounce" />
                  <span>{kStats.urgent} {t('kitchen.sla.urgent')}</span>
                </Link>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  className={cn(
                    'relative inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                    unreadNotifs.length > 0
                      ? 'border-clay/40 bg-clay-wash text-clay-deep hover:bg-clay-wash/80'
                      : 'border-line bg-cream text-muted hover:text-ink',
                  )}
                  aria-label="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {unreadNotifs.length > 0 && (
                    <span className="rounded-full bg-clay px-1.5 py-0.5 text-[10px] font-bold leading-none text-cream tabular-nums">
                      {unreadNotifs.length}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-line bg-cream shadow-lift z-50">
                    <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
                      <span className="text-xs font-bold text-forest-deep">
                        Notifications ({unreadNotifs.length} unread)
                      </span>
                      {unreadNotifs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest hover:underline"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 divide-y divide-line overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-center text-xs text-muted">No notifications yet.</p>
                      ) : (
                        notifications.slice(0, 15).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => void handleOpenNotif(n.id, n.targetRoute)}
                            className={cn(
                              'block w-full px-3.5 py-2.5 text-left transition-colors hover:bg-paper',
                              !n.isRead && 'bg-clay-wash/35',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-forest-deep">
                                {n.title}
                              </span>
                              <span className="text-[10px] uppercase tracking-wide text-muted">
                                {n.senderDepartment}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted">{n.message}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleSound}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  soundOn
                    ? 'border-forest/20 bg-forest-wash text-forest-deep hover:bg-forest-wash/80'
                    : 'border-line bg-cream text-muted hover:text-ink',
                )}
                title={soundOn ? t('layout.soundOn') : t('layout.soundMuted')}
              >
                {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">
                  {soundOn ? t('layout.soundOn') : t('layout.soundMuted')}
                </span>
              </button>

              <div
                className="inline-flex items-center rounded-full border border-line bg-cream p-0.5 shadow-sm"
                role="group"
                aria-label="Language switcher"
              >
                <span className="hidden pl-2 pr-1 text-muted sm:inline-flex">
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

              {!canViewFinance && (
                <span className="hidden rounded-full border border-line bg-cream px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted md:block">
                  {t('layout.limitedView')}
                </span>
              )}
              <DemoBadge />
            </div>
          </div>
        </header>

        {/* Floating Live Operations Pop-Up Alert (Scoped Strictly to Role) */}
        <AnimatePresence>
          {((canKitchen && kStats.urgent > 0 && !location.pathname.startsWith('/admin/kitchen')) ||
            (canShopReceive && incomingDispatches > 0 && !location.pathname.startsWith('/admin/pos')) ||
            (canStore && pendingMaterialReqs > 0 && !location.pathname.startsWith('/admin/inventory'))) &&
            !popupDismissed && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                className="no-print fixed bottom-5 right-5 z-40 flex max-w-sm items-start gap-3 rounded-2xl border border-[#e7c3b8] bg-cream p-4 shadow-lift"
                role="alert"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f6e3dd] text-[#8d2f24]">
                  <BellRing className="h-4 w-4 animate-bounce" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#8d2f24]">
                    {canShopReceive && incomingDispatches > 0
                      ? t('alert.shopIncomingTitle', { count: incomingDispatches })
                      : canStore && pendingMaterialReqs > 0
                        ? `${pendingMaterialReqs} pending mass material request(s)`
                        : t('dash.alert.urgentTitle', { count: kStats.urgent })}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    {canShopReceive && incomingDispatches > 0
                      ? 'Confirm Shop Receipt for ready Kitchen dispatches.'
                      : canStore && pendingMaterialReqs > 0
                        ? 'Review & issue FIFO batches to Kitchen.'
                        : t('dash.alert.activeTitle', { count: kStats.totalActive })}
                  </p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <Link
                      to={
                        canShopReceive && incomingDispatches > 0
                          ? '/admin/pos'
                          : canStore && pendingMaterialReqs > 0
                            ? '/admin/inventory'
                            : '/admin/kitchen'
                      }
                      className="rounded-lg bg-[#8d2f24] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#74241b]"
                    >
                      {t('dash.alert.cta')}
                    </Link>
                    <button
                      type="button"
                      onClick={() => setPopupDismissed(true)}
                      className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-muted hover:text-ink"
                    >
                      {t('common.close')}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
        </AnimatePresence>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
          <p className="no-print mt-10 border-t border-line pt-4 text-[11px] leading-relaxed text-muted">
            {HAS_REMOTE_API ? t('layout.liveFooter') : t('layout.demoFooter')}
          </p>
        </main>
      </div>
    </div>
  );
}
