import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  ChefHat,
  Users,
  ClipboardList,
  CakeSlice,
  Boxes,
  CookingPot,
  Truck,
  Factory,
  Wallet,
  UserCog,
  BarChart3,
  Globe,
  ExternalLink,
  Menu,
  X,
  Bell,
  Volume2,
  VolumeX,
  LogOut,
  AlertTriangle,
} from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { useAdminAuth } from '@/admin/auth';
import { orderUrgency, useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import type { AdminNotification, AdminPermission } from '@/types';

interface NavItem {
  to: string;
  labelKey: string;
  icon: ReactNode;
  end?: boolean;
  permission?: AdminPermission;
  anyOf?: AdminPermission[];
  badge?: number;
}

export function BmsLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [popupNotif, setPopupNotif] = useState<AdminNotification | null>(null);
  const seenNotifIds = useRef<Set<string>>(new Set());
  const initializedSeen = useRef(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, hasPermission, hasAnyPermission, signOut } = useAdminAuth();
  const {
    orders,
    requests,
    handovers,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    soundEnabled,
    setSoundEnabled,
    playTestChime,
  } = useAdminStore();
  const { language, setLanguage, t } = useI18n();

  const role = currentUser?.role ?? 'cafe';

  const roleNotifications = notifications.filter(
    (n) => role === 'owner' || n.department === role
  );
  const unreadNotifications = roleNotifications.filter((n) => n.unread);

  useEffect(() => {
    if (!initializedSeen.current) {
      notifications.forEach((n) => seenNotifIds.current.add(n.id));
      initializedSeen.current = true;
      return;
    }
    const latestUnread = unreadNotifications.find((n) => !seenNotifIds.current.has(n.id));
    notifications.forEach((n) => seenNotifIds.current.add(n.id));
    if (latestUnread) {
      setPopupNotif(latestUnread);
      const timer = setTimeout(() => setPopupNotif(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notifications, unreadNotifications]);

  const activeKitchenCount = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'queued' || o.kitchenStatus === 'preparing' || o.kitchenStatus === 'ready')
  ).length;

  const urgentKitchenCount = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'queued' || o.kitchenStatus === 'preparing') &&
      orderUrgency(o) === 'urgent'
  ).length;

  const dispatchCount = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      (o.kitchenStatus === 'dispatched_to_shop' ||
        o.kitchenStatus === 'received_at_shop' ||
        o.kitchenStatus === 'out_for_delivery')
  ).length;

  const pendingHandoversCount = handovers.filter((h) => h.status === 'ready_for_shop').length;
  const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;

  const navGroups: { titleKey: string; items: NavItem[] }[] = [
    {
      titleKey: 'nav.group.operations',
      items: [
        { to: '/bms', labelKey: 'nav.dashboard', icon: <LayoutDashboard className="w-[18px] h-[18px]" />, end: true, permission: 'dashboard.view' },
        { to: '/bms/pos', labelKey: 'nav.pos', icon: <ShoppingCart className="w-[18px] h-[18px]" />, permission: 'pos.use', badge: dispatchCount },
        { to: '/bms/kitchen', labelKey: 'nav.kitchen', icon: <ChefHat className="w-[18px] h-[18px]" />, permission: 'kitchen.view', badge: activeKitchenCount },
        { to: '/bms/orders', labelKey: 'nav.orders', icon: <ClipboardList className="w-[18px] h-[18px]" />, permission: 'orders.view' },
        { to: '/bms/production', labelKey: 'nav.production', icon: <Factory className="w-[18px] h-[18px]" />, permission: 'production.view', badge: pendingHandoversCount },
      ],
    },
    {
      titleKey: 'nav.group.catalogue',
      items: [
        { to: '/bms/products', labelKey: 'nav.products', icon: <CakeSlice className="w-[18px] h-[18px]" />, permission: 'products.view' },
        { to: '/bms/inventory', labelKey: 'nav.inventory', icon: <Boxes className="w-[18px] h-[18px]" />, permission: 'inventory.view', badge: pendingRequestsCount },
        { to: '/bms/recipes', labelKey: 'nav.recipes', icon: <CookingPot className="w-[18px] h-[18px]" />, permission: 'recipes.manage' },
        { to: '/bms/purchasing', labelKey: 'nav.purchasing', icon: <Truck className="w-[18px] h-[18px]" />, permission: 'inventory.manage' },
      ],
    },
    {
      titleKey: 'nav.group.business',
      items: [
        { to: '/bms/customers', labelKey: 'nav.customers', icon: <Users className="w-[18px] h-[18px]" />, permission: 'customers.manage' },
        { to: '/bms/finance', labelKey: 'nav.finance', icon: <Wallet className="w-[18px] h-[18px]" />, anyOf: ['finance.view', 'payments.view', 'expenses.manage'] },
        { to: '/bms/reports', labelKey: 'nav.reports', icon: <BarChart3 className="w-[18px] h-[18px]" />, permission: 'reports.view' },
        { to: '/bms/staff', labelKey: 'nav.staff', icon: <UserCog className="w-[18px] h-[18px]" />, permission: 'employees.manage' },
        { to: '/bms/content', labelKey: 'nav.content', icon: <Globe className="w-[18px] h-[18px]" />, permission: 'website.manage' },
      ],
    },
  ];

  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.permission) return hasPermission(item.permission);
        if (item.anyOf) return hasAnyPermission(item.anyOf);
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);

  const handleSignOut = () => {
    signOut();
    navigate('/bms/login', { replace: true });
  };

  const sidebar = (
    <div className="h-full flex flex-col bg-green-900 text-cream-100">
      <div className="h-16 flex items-center gap-2.5 px-5 border-b border-green-800">
        <span className="w-9 h-9 rounded-full bg-cream-100 overflow-hidden flex items-center justify-center shrink-0">
          <BrandLogo className="w-full h-full" />
        </span>
        <div className="min-w-0">
          <p className="font-display text-sm font-semibold text-cream-100 leading-tight truncate">
            {t('brand.name').toUpperCase()}
          </p>
          <p className="text-[10px] uppercase tracking-[0.18em] text-cream-200/60 truncate">
            {t('brand.portal')}
          </p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6" aria-label="BMS navigation">
        {visibleGroups.map((group) => (
          <div key={group.titleKey}>
            <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-cream-200/50">
              {t(group.titleKey)}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                        isActive
                          ? 'bg-cream-100 text-green-800 font-semibold'
                          : 'text-cream-200/80 hover:bg-green-800 hover:text-cream-100'
                      }`
                    }
                  >
                    {item.icon}
                    <span className="flex-1 truncate">{t(item.labelKey)}</span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-white text-[11px] font-semibold">
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-green-800 space-y-1">
        <Link
          to="/"
          className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-cream-200/80 hover:bg-green-800 hover:text-cream-100 transition-colors"
        >
          <ExternalLink className="w-[18px] h-[18px]" /> {t('brand.viewWebsite')}
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-cream-200/80 hover:bg-green-800 hover:text-cream-100 transition-colors text-left"
        >
          <LogOut className="w-[18px] h-[18px]" /> {t('action.signOut')}
        </button>
        <p className="px-3 pt-2 text-[10px] text-cream-200/60 leading-relaxed truncate">
          {currentUser?.fullName} · {t(`role.${role}`)}
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cream-50 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebar}</aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-charcoal/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-72 animate-fade-up">{sidebar}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile header bar */}
        <header className="lg:hidden sticky top-0 z-40 h-14 bg-green-900 text-cream-100 flex items-center justify-between px-4">
          <button onClick={() => setMobileOpen(true)} aria-label="Open menu" className="p-2 -ml-2">
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
          <span className="font-display text-base font-semibold">{t('brand.name')}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'am' : 'en')}
              className="px-2 py-1 rounded-md text-xs font-semibold bg-green-800 text-cream-100"
            >
              {language === 'en' ? 'አማ' : 'EN'}
            </button>
            <Link to="/" aria-label="View public website" className="p-2 -mr-1">
              <ExternalLink className="w-5 h-5" />
            </Link>
          </div>
        </header>

        {/* Subtle desktop utility header preserving Bolt palette */}
        <div className="sticky top-0 z-30 bg-cream-50/90 backdrop-blur border-b border-beige-200 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-beige-300 bg-white px-2.5 py-1 font-medium text-charcoal-soft">
              <span className="w-1.5 h-1.5 rounded-full bg-green-600" />
              {t('location.home_bakery')} · {t('location.cafe')}
            </span>
            <span className="inline-flex items-center rounded-full border border-beige-300 bg-white px-2.5 py-1 font-semibold text-charcoal">
              {t('currency.code')}
            </span>
            {urgentKitchenCount > 0 && hasPermission('kitchen.view') && (
              <Link
                to="/bms/kitchen"
                className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {t('urgency.urgent')}: {urgentKitchenCount}
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2 relative">
            {/* Sound toggle */}
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? t('notification.sound') : t('notification.muted')}
              className="inline-flex items-center gap-1.5 rounded-full border border-beige-300 bg-white px-2.5 py-1 text-xs font-medium text-charcoal-soft hover:bg-beige-100 transition-colors"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-green-700" /> : <VolumeX className="w-3.5 h-3.5 text-charcoal-muted" />}
              <span className="hidden sm:inline">{soundEnabled ? t('notification.sound') : t('notification.muted')}</span>
            </button>

            {/* Notifications popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setBellOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-full border border-beige-300 bg-white px-2.5 py-1 text-xs font-medium text-charcoal hover:bg-beige-100 transition-colors"
                aria-label={t('notification.title')}
              >
                <Bell className="w-3.5 h-3.5 text-green-800" />
                {unreadNotifications.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-semibold">
                    {unreadNotifications.length}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-card bg-white border border-beige-200 shadow-lift z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-beige-200 bg-cream-50">
                    <p className="font-display text-sm font-semibold text-charcoal">
                      {t('notification.title')}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => playTestChime('normal')}
                        className="text-[11px] font-medium text-green-700 hover:underline"
                      >
                        {t('action.testAlert')}
                      </button>
                      {unreadNotifications.length > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead(role)}
                          className="text-[11px] font-medium text-charcoal-muted hover:text-charcoal"
                        >
                          {t('action.markRead')}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-beige-100">
                    {roleNotifications.slice(0, 12).map((n) => (
                      <button
                        type="button"
                        key={n.id}
                        onClick={() => {
                          markNotificationRead(n.id);
                          setBellOpen(false);
                          const route = n.targetRoute.replace(/^\/admin/, '/bms');
                          navigate(route);
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-cream-100/70 transition-colors ${
                          n.unread ? 'bg-gold-50/60' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-charcoal">{n.title}</span>
                          {n.unread && <span className="w-2 h-2 rounded-full bg-amber-600 shrink-0" />}
                        </div>
                        <p className="text-xs text-charcoal-muted mt-0.5 line-clamp-2">{n.message}</p>
                      </button>
                    ))}
                    {roleNotifications.length === 0 && (
                      <p className="p-4 text-xs text-charcoal-muted text-center">
                        {t('notification.empty')}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Bilingual switcher */}
            <div className="inline-flex rounded-full border border-beige-300 bg-white p-0.5">
              {(['en', 'am'] as const).map((langOption) => (
                <button
                  key={langOption}
                  type="button"
                  onClick={() => setLanguage(langOption)}
                  className={`px-2.5 h-6 rounded-full text-[11px] font-semibold transition-colors ${
                    language === langOption
                      ? 'bg-green-900 text-cream-100'
                      : 'text-charcoal-soft hover:bg-beige-100'
                  }`}
                >
                  {langOption === 'en' ? 'EN' : 'አማርኛ'}
                </button>
              ))}
            </div>

            <span className="hidden md:inline-flex items-center rounded-full bg-green-50 border border-green-200 px-2.5 py-1 text-xs font-semibold text-green-900">
              {t(`role.${role}`)}
            </span>
          </div>
        </div>

        {/* Floating live alert card for new cross-department notifications */}
        {popupNotif && (
          <div className="fixed bottom-4 left-4 lg:left-72 z-50 max-w-sm rounded-xl border border-amber-300 bg-white shadow-lift px-4 py-3 animate-fade-up">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-charcoal flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-amber-600" />
                  {popupNotif.title}
                </p>
                <p className="text-xs text-charcoal-muted mt-1">{popupNotif.message}</p>
              </div>
              <button
                type="button"
                onClick={() => setPopupNotif(null)}
                className="text-charcoal-muted hover:text-charcoal"
                aria-label="Close alert"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main key={location.pathname} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
