import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  LayoutDashboard,
  ShoppingCart,
  ChefHat,
  ClipboardList,
  CakeSlice,
  Boxes,
  Factory,
  Wallet,
  UserCog,
  BarChart3,
  Globe,
  Heart,
  ExternalLink,
  Menu,
  X,
  Bell,
  Volume2,
  VolumeX,
  LogOut,
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  Settings,
  User,
} from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { useAdminAuth } from '@/admin/auth';
import { orderUrgency, useAdminStore } from '@/admin/store';
import { useI18n } from '@/admin/i18n';
import { computeReminderDue } from '@/utils/ethiopianCalendar';
import type { AdminPermission } from '@/types';
import { coreApi, type CoreNotification, type NotificationPreferences } from '@/services/coreApi';

interface NavItem {
  to: string;
  labelKey: string;
  icon: ReactNode;
  end?: boolean;
  permission?: AdminPermission;
  anyOf?: AdminPermission[];
  badge?: number;
  badgeTooltip?: string;
}

export function BmsLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [railTooltip, setRailTooltip] = useState<{ label: string; top: number; left: number } | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number } | null>(null);
  const bellButtonRef = useRef<HTMLButtonElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const bellPopoverRef = useRef<HTMLDivElement>(null);
  const profilePopoverRef = useRef<HTMLDivElement>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const saved = window.localStorage.getItem('season-cake-bms-collapsed-groups');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [popupNotif, setPopupNotif] = useState<CoreNotification | null>(null);
  const [apiNotifications, setApiNotifications] = useState<CoreNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [preferencesError, setPreferencesError] = useState<string | null>(null);
  const [scanningAlerts, setScanningAlerts] = useState(false);
  const seenNotifIds = useRef<Set<string>>(new Set());
  const initializedSeen = useRef(false);
  const lastNotifScope = useRef<string | undefined>(undefined);
  const headerControlsRef = useRef<HTMLDivElement>(null);

  const openAnchoredPopover = (el: HTMLElement | null) => {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPopoverPos({
      top: Math.min(rect.bottom + 8, window.innerHeight - 120),
      right: Math.max(8, window.innerWidth - rect.right),
    });
  };

  useEffect(() => {
    if (!bellOpen && !profileOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (headerControlsRef.current?.contains(target)) return;
      if (bellPopoverRef.current?.contains(target)) return;
      if (profilePopoverRef.current?.contains(target)) return;
      setBellOpen(false);
      setProfileOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBellOpen(false);
        setProfileOpen(false);
      }
    };
    const handleScrollOrResize = () => {
      setBellOpen(false);
      setProfileOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [bellOpen, profileOpen]);

  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, hasPermission, hasAnyPermission, signOut } = useAdminAuth();
  const {
    orders,
    lowStock,
    handovers,
    reportReminders,
    branches,
    activeBranchId,
    setActiveBranch,
    soundEnabled,
    setSoundEnabled,
    playTestChime,
  } = useAdminStore();
  const { language, setLanguage, calendarFormat, setCalendarFormat, formatDate, t } = useI18n();

  const role = currentUser?.role ?? 'cafe';
  const roleLabel = currentUser?.backendRole
    ? t(`role.${currentUser.backendRole}`)
    : t(`role.${role}`);
  const assignedBranchId = currentUser?.branchId ?? branches[0]?.id;
  const hasGlobalBranchAccess = Boolean(currentUser?.hasGlobalBranchAccess);
  const canSwitchBranch = hasGlobalBranchAccess || branches.length > 1;

  useEffect(() => {
    if (!canSwitchBranch && assignedBranchId && activeBranchId === 'all') {
      setActiveBranch(assignedBranchId);
    }
  }, [canSwitchBranch, assignedBranchId, activeBranchId, setActiveBranch]);

  const roleNotifications = apiNotifications.map((notification) => ({
    ...notification,
    unread: !notification.is_read,
    targetRoute: notification.target_route,
  }));
  type BmsNotification = (typeof roleNotifications)[number];
  const unreadNotifications = roleNotifications.filter((notification) => notification.unread);

  useEffect(() => {
    if (!hasPermission('notifications.view')) {
      setApiNotifications([]);
      setNotificationsLoading(false);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        if (active) setNotificationsLoading(true);
        const rows = await coreApi.listNotifications(activeBranchId === 'all' ? undefined : activeBranchId);
        if (!active) return;
        const scope = activeBranchId === 'all' ? undefined : activeBranchId;
        if (!initializedSeen.current || lastNotifScope.current !== scope) {
          rows.forEach((row) => seenNotifIds.current.add(row.id));
          initializedSeen.current = true;
          lastNotifScope.current = scope;
        } else {
          const latestUnread = rows.find((row) => !row.is_read && !seenNotifIds.current.has(row.id));
          if (latestUnread) {
            setPopupNotif(latestUnread);
            window.setTimeout(() => setPopupNotif(null), 5000);
          }
          rows.forEach((row) => seenNotifIds.current.add(row.id));
        }
        setApiNotifications(rows);
        setNotificationsError(null);
      } catch (error) {
        if (active) setNotificationsError(error instanceof Error ? error.message : 'Notifications could not be loaded.');
      } finally {
        if (active) setNotificationsLoading(false);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [hasPermission, activeBranchId, currentUser?.id]);

  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    void coreApi.getNotificationPreferences().then((value) => {
      if (!active) return;
      setPreferences(value);
      setSoundEnabled(value.sound_enabled);
      setPreferencesError(null);
    }).catch((error: unknown) => {
      if (active) setPreferencesError(error instanceof Error ? error.message : 'Notification preferences could not be loaded.');
    });
    return () => { active = false; };
  }, [currentUser?.id, setSoundEnabled]);

  const savePreference = async (patch: Partial<NotificationPreferences>) => {
    try {
      const updated = await coreApi.updateNotificationPreferences(patch);
      setPreferences(updated);
      setSoundEnabled(updated.sound_enabled);
      setPreferencesError(null);
    } catch (error) {
      setPreferencesError(error instanceof Error ? error.message : 'Notification preference could not be saved.');
    }
  };

  const reloadNotifications = async () => {
    try {
      const rows = await coreApi.listNotifications(activeBranchId === 'all' ? undefined : activeBranchId);
      setApiNotifications(rows);
      setNotificationsError(null);
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : 'Notifications could not be loaded.');
    }
  };

  const markRead = async (id: string) => {
    try {
      await coreApi.markNotificationRead(id);
      setApiNotifications((current) => current.map((item) => item.id === id ? { ...item, is_read: true } : item));
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : 'Notification could not be marked as read.');
    }
  };

  const markAllRead = async () => {
    try {
      await coreApi.markAllNotificationsRead();
      setApiNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setNotificationsError(null);
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : 'Notifications could not be marked as read.');
    }
  };

  const scanAlerts = async () => {
    setScanningAlerts(true);
    try {
      await coreApi.scanOperationalAlerts(activeBranchId === 'all' ? undefined : activeBranchId);
      await reloadNotifications();
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : 'Operational alerts could not be refreshed.');
    } finally {
      setScanningAlerts(false);
    }
  };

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

  const scopedHandovers = handovers.filter(
    (h) =>
      activeBranchId === 'all' ||
      h.targetBranchId === activeBranchId ||
      h.sourceBranchId === activeBranchId
  );
  const readyHandoverCount = scopedHandovers.filter((h) => h.status === 'ready_for_shop').length;
  const requestedHandoverCount = scopedHandovers.filter((h) => h.status === 'requested').length;

  const dispatchCount =
    orders.filter(
      (o) =>
        o.status !== 'cancelled' &&
        (o.kitchenStatus === 'dispatched_to_shop' ||
          o.kitchenStatus === 'received_at_shop' ||
          o.kitchenStatus === 'out_for_delivery')
    ).length + readyHandoverCount;

  const pendingHandoversCount =
    role === 'kitchen'
      ? requestedHandoverCount
      : role === 'owner'
        ? readyHandoverCount + requestedHandoverCount
        : readyHandoverCount;
  const lowStockCount = [
    ...(lowStock?.rawMaterials ?? []),
    ...(lowStock?.finishedProducts ?? []),
  ].filter((row) => activeBranchId === 'all' || row.branchId === activeBranchId).length;
  const dueRemindersCount = reportReminders.filter((rem) => {
    if (!rem.active) return false;
    const due = computeReminderDue({
      cadence: rem.cadence,
      calendarType: rem.calendarType,
      dueDay: rem.dueDay,
      dueMonth: rem.dueMonth,
      oneTimeDate: rem.oneTimeDate,
      completedPeriodKeys: rem.completedPeriodKeys,
    });
    return due.daysUntilDue <= rem.leadDays;
  }).length;

  const navGroups: { titleKey: string; items: NavItem[] }[] = [
    {
      titleKey: 'nav.group.operations',
      items: [
        { to: '/bms', labelKey: 'nav.dashboard', icon: <LayoutDashboard className="w-[17px] h-[17px]" />, end: true, permission: 'dashboard.view' },
        { to: '/bms/pos', labelKey: 'nav.pos', icon: <ShoppingCart className="w-[17px] h-[17px]" />, permission: 'pos.use', badge: dispatchCount, badgeTooltip: t('nav.tooltip.pos') },
        { to: '/bms/kitchen', labelKey: 'nav.kitchen', icon: <ChefHat className="w-[17px] h-[17px]" />, permission: 'kitchen.view', badge: activeKitchenCount, badgeTooltip: t('nav.tooltip.kitchen') },
        { to: '/bms/orders', labelKey: 'nav.orders', icon: <ClipboardList className="w-[17px] h-[17px]" />, permission: 'orders.view' },
        { to: '/bms/customers', labelKey: 'nav.customers', icon: <Heart className="w-[17px] h-[17px]" />, anyOf: ['customers.manage', 'pos.use'] },
        { to: '/bms/production', labelKey: 'nav.production', icon: <Factory className="w-[17px] h-[17px]" />, permission: 'production.view', badge: pendingHandoversCount, badgeTooltip: t('nav.tooltip.production') },
      ],
    },
    {
      titleKey: 'nav.group.catalogue',
      items: [
        { to: '/bms/products', labelKey: 'nav.products', icon: <CakeSlice className="w-[17px] h-[17px]" />, permission: 'products.view' },
        { to: '/bms/inventory', labelKey: 'nav.inventory', icon: <Boxes className="w-[17px] h-[17px]" />, permission: 'inventory.view', badge: lowStockCount, badgeTooltip: t('nav.tooltip.inventory') },
      ],
    },
    {
      titleKey: 'nav.group.business',
      items: [
        { to: '/bms/finance', labelKey: 'nav.finance', icon: <Wallet className="w-[17px] h-[17px]" />, anyOf: ['finance.view', 'payments.view', 'expenses.manage'] },
        { to: '/bms/reports', labelKey: 'nav.reports', icon: <BarChart3 className="w-[17px] h-[17px]" />, permission: 'reports.view', badge: dueRemindersCount, badgeTooltip: t('nav.tooltip.reports') },
        { to: '/bms/branches', labelKey: 'nav.branches', icon: <Building2 className="w-[17px] h-[17px]" />, permission: 'employees.manage' },
        { to: '/bms/staff', labelKey: 'nav.staff', icon: <UserCog className="w-[17px] h-[17px]" />, permission: 'employees.manage' },
        { to: '/bms/content', labelKey: 'nav.content', icon: <Globe className="w-[17px] h-[17px]" />, permission: 'website.manage' },
        { to: '/bms/settings', labelKey: 'nav.settings', icon: <Settings className="w-[17px] h-[17px]" />, permission: 'employees.manage' },
      ],
    },
    {
      titleKey: 'nav.group.audit',
      items: [
        { to: '/bms/activity', labelKey: 'nav.activity', icon: <Activity className="w-[17px] h-[17px]" /> },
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

  const handleSignOut = async () => {
    await signOut();
    navigate('/bms/login', { replace: true });
  };

  const toggleGroup = (key: string) =>
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('season-cake-bms-collapsed-groups', JSON.stringify(next));
        } catch {
          // Ignore storage quota or private-mode errors
        }
      }
      return next;
    });

  const renderSidebar = (mode: 'full' | 'rail') => {
    const isRail = mode === 'rail';
    return (
      <div className="h-full flex flex-col bg-green-900 text-cream-100">
        <div
          className={`h-12 flex items-center border-b border-green-800 shrink-0 ${
            isRail ? 'justify-center px-2' : 'gap-2.5 px-3.5'
          }`}
        >
          <span className="w-7 h-7 rounded-full bg-cream-100 overflow-hidden flex items-center justify-center shrink-0">
            <BrandLogo className="w-full h-full" />
          </span>
          {!isRail && (
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold text-cream-100 leading-tight truncate">
                {t('brand.name').toUpperCase()}
              </p>
              <p className="text-[9.5px] uppercase tracking-[0.16em] text-cream-200/60 truncate">
                {t('brand.portal')}
              </p>
            </div>
          )}
        </div>

        <nav className={`sidebar-scroll flex-1 min-h-0 overflow-y-auto py-2.5 ${isRail ? 'px-1.5' : 'px-2.5'}`} aria-label="BMS navigation">
          {visibleGroups.map((group) => {
            const isCollapsed = !isRail && Boolean(collapsedGroups[group.titleKey]);
            return (
              <div key={group.titleKey} className={isRail ? 'mt-3 first:mt-0' : 'mt-5 first:mt-0'}>
                {isRail ? (
                  <div className="mx-2 mb-2 border-t border-green-800 first:hidden" aria-hidden="true" />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.titleKey)}
                    aria-expanded={!isCollapsed}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 mb-1.5 rounded-md text-[10px] font-semibold uppercase tracking-[0.14em] text-cream-200/55 hover:text-cream-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-cream-100/80 transition-colors"
                  >
                    <span>{t(group.titleKey)}</span>
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 opacity-70" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    )}
                  </button>
                )}
                {!isCollapsed && (
                  <ul className="space-y-1">
                    {group.items.map((item) => {
                      const label = t(item.labelKey);
                      const tooltipText =
                        typeof item.badge === 'number' && item.badge > 0
                          ? item.badgeTooltip
                            ? `${label} (${item.badge} — ${item.badgeTooltip})`
                            : `${label} (${item.badge})`
                          : label;
                      return (
                        <li key={item.to}>
                          <NavLink
                            to={item.to}
                            end={item.end}
                            title={isRail ? tooltipText : undefined}
                            aria-label={isRail ? tooltipText : undefined}
                            onClick={() => {
                              setMobileOpen(false);
                              setRailTooltip(null);
                            }}
                            onMouseEnter={
                              isRail
                                ? (e) => {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setRailTooltip({ label: tooltipText, top: rect.top + rect.height / 2, left: rect.right + 10 });
                                  }
                                : undefined
                            }
                            onMouseLeave={isRail ? () => setRailTooltip(null) : undefined}
                            onFocus={
                              isRail
                                ? (e) => {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setRailTooltip({ label: tooltipText, top: rect.top + rect.height / 2, left: rect.right + 10 });
                                  }
                                : undefined
                            }
                            onBlur={isRail ? () => setRailTooltip(null) : undefined}
                            className={({ isActive }) =>
                              `relative min-h-[44px] flex items-center rounded-lg text-[13.5px] leading-5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cream-100/80 ${
                                isRail ? 'justify-center px-0' : 'gap-2.5 px-3 py-2'
                              } ${
                                isActive
                                  ? 'bg-cream-100 text-green-800 font-semibold'
                                  : 'text-cream-200/85 hover:bg-green-800 hover:text-cream-100'
                              }`
                            }
                          >
                            {item.icon}
                            {!isRail && <span className="flex-1 truncate">{label}</span>}
                            {typeof item.badge === 'number' && item.badge > 0 && (
                              <span
                                title={item.badgeTooltip}
                                aria-label={item.badgeTooltip ? `${item.badge} — ${item.badgeTooltip}` : String(item.badge)}
                                className={
                                  isRail
                                    ? 'absolute top-1 right-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-semibold leading-none'
                                    : 'ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-white text-[11px] font-semibold shrink-0'
                                }
                              >
                                {item.badge}
                              </span>
                            )}
                          </NavLink>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <div className={`py-2 border-t border-green-800 space-y-1.5 shrink-0 ${isRail ? 'px-1.5' : 'px-2.5'}`}>
          {isRail ? (
            <div className="flex flex-col items-center gap-1">
              <span
                title={`${currentUser?.fullName || roleLabel} (${roleLabel})`}
                className="w-10 h-10 rounded-full bg-green-800 text-cream-100 flex items-center justify-center shrink-0"
              >
                <User className="w-4 h-4" />
              </span>
              <Link
                to="/"
                title={t('brand.viewWebsite')}
                aria-label={t('brand.viewWebsite')}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setRailTooltip({ label: t('brand.viewWebsite'), top: rect.top + rect.height / 2, left: rect.right + 10 });
                }}
                onMouseLeave={() => setRailTooltip(null)}
                className="w-11 h-11 flex items-center justify-center rounded-lg bg-green-800/50 text-cream-200/90 hover:bg-green-800 hover:text-cream-100 transition-colors"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                title={t('action.signOut')}
                aria-label={t('action.signOut')}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setRailTooltip({ label: t('action.signOut'), top: rect.top + rect.height / 2, left: rect.right + 10 });
                }}
                onMouseLeave={() => setRailTooltip(null)}
                className="w-11 h-11 flex items-center justify-center rounded-lg bg-green-800/50 text-cream-200/90 hover:bg-green-800 hover:text-cream-100 transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 px-1">
                <span className="w-6 h-6 rounded-full bg-green-800 text-cream-100 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-cream-100 leading-tight truncate">
                    {currentUser?.fullName || roleLabel}
                  </p>
                  <p className="text-[10px] text-cream-200/65 leading-tight truncate">{roleLabel}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Link
                  to="/"
                  title={t('brand.viewWebsite')}
                  className="min-h-[40px] flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-green-800/50 text-[11px] font-medium text-cream-200/90 hover:bg-green-800 hover:text-cream-100 transition-colors truncate"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Website</span>
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="min-h-[40px] flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-green-800/50 text-[11px] font-medium text-cream-200/90 hover:bg-green-800 hover:text-cream-100 transition-colors truncate"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t('action.signOut')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="h-dvh w-full bg-cream-50 flex overflow-hidden">
      {/* Tablet landscape icon rail (1024px - 1279px) */}
      <aside className="hidden lg:block xl:hidden w-16 shrink-0 h-full overflow-hidden">
        {renderSidebar('rail')}
      </aside>

      {/* Desktop sidebar (>= 1280px) */}
      <aside className="hidden xl:block w-64 shrink-0 h-full overflow-hidden">
        {renderSidebar('full')}
      </aside>

      {/* Mobile & tablet portrait drawer (< 1024px) */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-charcoal/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] animate-fade-up">
            {renderSidebar('full')}
          </aside>
        </div>
      )}

      {/* Portaled tooltip for tablet landscape icon rail */}
      {railTooltip && typeof document !== 'undefined' && createPortal(
        <div
          role="tooltip"
          style={{ top: railTooltip.top, left: railTooltip.left, transform: 'translateY(-50%)' }}
          className="fixed z-[80] pointer-events-none whitespace-nowrap rounded-lg bg-charcoal text-cream-100 px-2.5 py-1.5 text-xs font-medium shadow-lift"
        >
          {railTooltip.label}
        </div>,
        document.body
      )}

      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {/* Mobile header bar */}
        <header className="lg:hidden shrink-0 z-40 h-14 bg-green-900 text-cream-100 flex items-center justify-between px-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-cream-100"
          >
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
          <span className="font-display text-base font-semibold truncate">{t('brand.name')}</span>
          <Link
            to="/"
            aria-label={t('brand.viewWebsite')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-cream-100"
          >
            <ExternalLink className="w-5 h-5" />
          </Link>
        </header>

        {/* Top utility bar: keep Branch selector, Ethiopian date, and Notifications visible; preferences tucked into Profile/Settings menu */}
        <div className="shrink-0 z-30 bg-cream-50/95 backdrop-blur border-b border-beige-200 px-3 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            <div className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-beige-300 bg-white px-3 font-medium text-charcoal-soft max-w-full">
              <span className="w-1.5 h-1.5 rounded-full bg-green-600 shrink-0" />
              <select
                id="active-branch"
                name="activeBranch"
                aria-label="Active Branch"
                value={canSwitchBranch ? activeBranchId : (assignedBranchId ?? activeBranchId)}
                onChange={(e) => {
                  if (canSwitchBranch) setActiveBranch(e.target.value);
                }}
                disabled={!canSwitchBranch}
                className="bg-transparent text-xs font-medium text-charcoal focus:outline-none cursor-pointer disabled:cursor-not-allowed min-h-[40px] max-w-[180px] sm:max-w-none truncate"
              >
                {canSwitchBranch && (
                  <option value="all">
                    {hasGlobalBranchAccess ? t('branches.all') : 'All My Branches'}
                  </option>
                )}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <span className="hidden sm:inline-flex min-h-[44px] items-center rounded-full border border-beige-300 bg-white px-3 font-medium text-charcoal-soft tabular-nums">
              {formatDate(new Date())}
            </span>
            {urgentKitchenCount > 0 && hasPermission('kitchen.view') && (
              <Link
                to="/bms/kitchen"
                className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-red-50 border border-red-200 px-3 font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {t('urgency.urgent')}: {urgentKitchenCount}
              </Link>
            )}
          </div>

          <div ref={headerControlsRef} className="flex items-center gap-2 relative shrink-0">
            {/* Notifications popover */}
            <div className="relative">
              <button
                ref={bellButtonRef}
                type="button"
                onClick={() => {
                  if (bellOpen) {
                    setBellOpen(false);
                  } else {
                    openAnchoredPopover(bellButtonRef.current);
                    setBellOpen(true);
                    setProfileOpen(false);
                  }
                }}
                aria-expanded={bellOpen}
                aria-label={t('notification.title')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-beige-300 bg-white px-3 text-xs font-medium text-charcoal hover:bg-beige-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 transition-colors"
              >
                <Bell className="w-4 h-4 text-green-800" />
                {unreadNotifications.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-semibold">
                    {unreadNotifications.length}
                  </span>
                )}
              </button>

              {bellOpen && popoverPos && typeof document !== 'undefined' && (() => {
                const classifyNotif = (n: BmsNotification): 'critical' | 'orders' | 'stock' | 'production' | 'system' => {
                  if (n.urgency === 'urgent') return 'critical';
                  if (n.category === 'order') return 'orders';
                  if (n.category === 'production') return 'production';
                  if (n.category === 'system') return 'system';
                  return 'stock';
                };
                const grouped: { key: 'critical' | 'orders' | 'stock' | 'production' | 'system'; label: string; toneClass: string; items: BmsNotification[] }[] = [
                  {
                    key: 'critical' as const,
                    label: t('notif.group.critical'),
                    toneClass: 'text-red-800 bg-red-50/80 border-red-200',
                    items: roleNotifications.filter((n) => classifyNotif(n) === 'critical'),
                  },
                  {
                    key: 'orders' as const,
                    label: t('notif.group.orders'),
                    toneClass: 'text-amber-800 bg-gold-50/70 border-beige-200',
                    items: roleNotifications.filter((n) => classifyNotif(n) === 'orders'),
                  },
                  {
                    key: 'stock' as const,
                    label: t('notif.group.stock'),
                    toneClass: 'text-green-900 bg-cream-50 border-beige-200',
                    items: roleNotifications.filter((n) => classifyNotif(n) === 'stock'),
                  },
                  { key: 'production' as const, label: 'Production', toneClass: 'text-green-900 bg-green-50 border-green-200', items: roleNotifications.filter((n) => classifyNotif(n) === 'production') },
                  { key: 'system' as const, label: 'System', toneClass: 'text-charcoal bg-beige-100 border-beige-200', items: roleNotifications.filter((n) => classifyNotif(n) === 'system') },
                ].filter((g) => g.items.length > 0);

                return createPortal(
                  <div
                    ref={bellPopoverRef}
                    style={{ top: popoverPos.top, right: popoverPos.right }}
                    className="fixed w-[calc(100vw-16px)] max-w-sm rounded-card bg-white border border-beige-200 shadow-lift z-[80] overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-beige-200 bg-cream-50">
                      <p className="font-display text-sm font-semibold text-charcoal truncate">
                        {t('notification.title')} ({unreadNotifications.length})
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => playTestChime('normal')}
                          className="text-[11px] font-medium text-green-700 hover:underline whitespace-nowrap"
                        >
                          {t('action.testAlert')}
                        </button>
                        {hasAnyPermission(['reports.view', 'employees.manage']) && (
                          <button type="button" disabled={scanningAlerts} onClick={() => void scanAlerts()} className="text-[11px] font-medium text-green-800 hover:underline whitespace-nowrap disabled:opacity-50">
                            {scanningAlerts ? 'Checking…' : 'Refresh alerts'}
                          </button>
                        )}
                        {unreadNotifications.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void markAllRead()}
                            className="rounded-full border border-beige-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-charcoal hover:bg-beige-100 whitespace-nowrap"
                          >
                            {t('action.markRead')}
                          </button>
                        )}
                      </div>
                    </div>

                    {hasPermission('reports.view') && dueRemindersCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBellOpen(false);
                          navigate('/bms/reports?tab=reminders');
                        }}
                        className="w-full text-left px-4 py-2.5 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2 hover:bg-red-100/70"
                      >
                        <span className="text-xs font-semibold text-red-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                          {t('dashboard.alerts.compliance')} ({dueRemindersCount})
                        </span>
                        <span className="text-[11px] font-semibold text-red-800 underline shrink-0">
                          {t('dashboard.fileNow')}
                        </span>
                      </button>
                    )}

                    <div className="max-h-80 overflow-y-auto divide-y divide-beige-100">
                      {notificationsError && <p role="alert" className="p-3 text-xs text-red-700">{notificationsError}</p>}
                      {notificationsLoading && roleNotifications.length === 0 && <p className="p-4 text-xs text-charcoal-muted text-center">Loading notifications…</p>}
                      {grouped.map((grp) => {
                        const grpUnread = grp.items.filter((n) => n.unread).length;
                        return (
                          <div key={grp.key}>
                            <div
                              className={`px-4 py-1.5 border-y text-[10px] font-bold uppercase tracking-wider flex items-center justify-between ${grp.toneClass}`}
                            >
                              <span>{grp.label}</span>
                              <span>
                                {grpUnread > 0 ? `${grpUnread} / ${grp.items.length}` : grp.items.length}
                              </span>
                            </div>
                            <div className="divide-y divide-beige-100">
                              {grp.items.slice(0, 6).map((n) => (
                                <button
                                  type="button"
                                  key={n.id}
                                  onClick={() => {
                                    void markRead(n.id).then(() => setBellOpen(false));
                                    const route = n.targetRoute.replace(/^\/admin/, '/bms');
                                    navigate(route);
                                  }}
                                  className={`w-full text-left px-4 py-2.5 hover:bg-cream-100/70 transition-colors ${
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
                            </div>
                          </div>
                        );
                      })}
                      {!notificationsLoading && roleNotifications.length === 0 && !notificationsError && (
                        <p className="p-4 text-xs text-charcoal-muted text-center">
                          {t('notification.empty')}
                        </p>
                      )}
                    </div>
                  </div>,
                  document.body
                );
              })()}
            </div>

            {/* Profile & Settings dropdown (hosts Alert chime, EN/አማርኛ toggle, ETB currency, Settings link, and Sign out) */}
            <div className="relative">
              <button
                ref={profileButtonRef}
                type="button"
                onClick={() => {
                  if (profileOpen) {
                    setProfileOpen(false);
                  } else {
                    openAnchoredPopover(profileButtonRef.current);
                    setProfileOpen(true);
                    setBellOpen(false);
                  }
                }}
                aria-expanded={profileOpen}
                aria-label={t('profile.menuLabel')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-3 text-xs font-semibold text-green-900 hover:bg-green-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700 transition-colors"
              >
                <User className="w-4 h-4 text-green-800 shrink-0" />
                <span className="max-w-[110px] sm:max-w-[140px] truncate">{roleLabel}</span>
                <ChevronDown className="w-3.5 h-3.5 text-green-800 shrink-0" />
              </button>

              {profileOpen && popoverPos && typeof document !== 'undefined' && createPortal(
                <div
                  ref={profilePopoverRef}
                  style={{ top: popoverPos.top, right: popoverPos.right }}
                  className="fixed w-[calc(100vw-16px)] max-w-[18rem] max-h-[calc(100dvh-76px)] overflow-y-auto rounded-card bg-white border border-beige-200 shadow-lift z-[80]"
                >
                  <div className="px-4 py-3 border-b border-beige-200 bg-cream-50">
                    <p className="text-xs font-semibold text-charcoal truncate">
                      {currentUser?.fullName || roleLabel}
                    </p>
                    <p className="text-[11px] text-charcoal-muted truncate">{roleLabel}</p>
                  </div>

                  <div className="p-3 space-y-2.5 text-xs">
                    {/* Display Language */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-charcoal-soft font-medium">{t('profile.language')}</span>
                      <div className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5">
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
                    </div>

                    {/* Calendar Format */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-charcoal-soft font-medium">Calendar</span>
                      <div className="inline-flex rounded-full border border-beige-300 bg-cream-50 p-0.5">
                        {(['ethiopian', 'gregorian'] as const).map((calOption) => (
                          <button
                            key={calOption}
                            type="button"
                            onClick={() => setCalendarFormat(calOption)}
                            className={`px-2.5 h-6 rounded-full text-[11px] font-semibold transition-colors ${
                              calendarFormat === calOption
                                ? 'bg-green-900 text-cream-100'
                                : 'text-charcoal-soft hover:bg-beige-100'
                            }`}
                          >
                            {calOption === 'ethiopian' ? 'Ethiopian' : 'Gregorian'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Alert Chime toggle */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-charcoal-soft font-medium">{t('notification.sound')}</span>
                      <button
                        type="button"
                        disabled={!preferences}
                        onClick={() => void savePreference({ sound_enabled: !(preferences?.sound_enabled ?? soundEnabled) })}
                        className="inline-flex items-center gap-1.5 rounded-full border border-beige-300 bg-cream-50 px-2.5 py-1 text-[11px] font-semibold text-charcoal hover:bg-beige-100 transition-colors"
                      >
                        {(preferences?.sound_enabled ?? soundEnabled) ? (
                          <Volume2 className="w-3.5 h-3.5 text-green-700" />
                        ) : (
                          <VolumeX className="w-3.5 h-3.5 text-charcoal-muted" />
                        )}
                        {(preferences?.sound_enabled ?? soundEnabled) ? t('notification.sound') : t('notification.muted')}
                      </button>
                    </div>
                    {preferences && (['low_stock', 'order', 'production', 'system'] as const).map((category) => {
                      const field = ({ low_stock: 'enable_low_stock', order: 'enable_order', production: 'enable_production', system: 'enable_system' } as const)[category];
                      const label = ({ low_stock: 'Low-stock alerts', order: 'Order alerts', production: 'Production alerts', system: 'System alerts' } as const)[category];
                      return <label key={category} className="flex items-center justify-between gap-2 text-charcoal-soft"><span>{label}</span><input type="checkbox" checked={preferences[field]} onChange={(event) => void savePreference({ [field]: event.target.checked })} /></label>;
                    })}
                    {preferences && <label className="flex items-center justify-between gap-2 text-charcoal-soft"><span>Urgent alerts only</span><input type="checkbox" checked={preferences.urgent_only} onChange={(event) => void savePreference({ urgent_only: event.target.checked })} /></label>}
                    {preferencesError && <p role="alert" className="text-[11px] text-red-700">{preferencesError}</p>}

                    {/* Active currency */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-charcoal-soft font-medium">{t('profile.currency')}</span>
                      <span className="inline-flex items-center rounded-full border border-beige-200 bg-cream-50 px-2.5 py-0.5 font-semibold text-charcoal">
                        {t('currency.code')}
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-beige-200 p-1.5 space-y-0.5 bg-cream-50/40">
                    <Link
                      to="/bms/settings"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-charcoal hover:bg-beige-100 transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5 text-green-800" />
                      {t('nav.settings')}
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        handleSignOut();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-terra-600 hover:bg-red-50 transition-colors text-left"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      {t('action.signOut')}
                    </button>
                  </div>
                </div>,
                document.body
              )}
            </div>
          </div>
        </div>

        {/* Floating live alert card for new cross-department notifications */}
        {popupNotif && (
          <div className="fixed bottom-4 left-4 right-4 sm:right-auto lg:left-20 xl:left-72 z-50 max-w-sm rounded-xl border border-amber-300 bg-white shadow-lift px-4 py-3 animate-fade-up">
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

        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
          <div key={location.pathname} className="p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
