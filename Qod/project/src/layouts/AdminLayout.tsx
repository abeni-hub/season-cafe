import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { Bell, BellRing, Boxes, ClipboardList, ExternalLink, Globe2, LayoutDashboard, Menu, Package, PanelLeftClose, ShoppingCart, Store, Users, X, ChefHat, BarChart3 } from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { Badge, useToast } from '@/components/ui';
import { useAdminAuth } from '@/admin/auth';
import { useI18n } from '@/admin/i18n';
import { useAdminStore, orderUrgency } from '@/admin/store';
import type { AdminPermission, AdminRole } from '@/types';

interface NavItem { to: string; labelKey: string; icon: React.ReactNode; permission: AdminPermission; end?: boolean; badge?: boolean; }
const navGroups: { key: string; items: NavItem[] }[] = [
  { key: 'nav.overview', items: [
    { to: '/admin', labelKey: 'nav.dashboard', icon: <LayoutDashboard className="w-[18px] h-[18px]" />, permission: 'dashboard.view', end: true },
    { to: '/admin/pos', labelKey: 'nav.pos', icon: <ShoppingCart className="w-[18px] h-[18px]" />, permission: 'pos.use', badge: true },
    { to: '/admin/kitchen', labelKey: 'nav.kitchen', icon: <ChefHat className="w-[18px] h-[18px]" />, permission: 'kitchen.view', badge: true },
    { to: '/admin/orders', labelKey: 'nav.orders', icon: <ClipboardList className="w-[18px] h-[18px]" />, permission: 'orders.view' },
  ] },
  { key: 'nav.operations', items: [
    { to: '/admin/inventory', labelKey: 'nav.inventory', icon: <Boxes className="w-[18px] h-[18px]" />, permission: 'inventory.view', badge: true },
    { to: '/admin/products', labelKey: 'nav.products', icon: <Package className="w-[18px] h-[18px]" />, permission: 'products.view' },
  ] },
  { key: 'nav.admin', items: [
    { to: '/admin/reports', labelKey: 'nav.reports', icon: <BarChart3 className="w-[18px] h-[18px]" />, permission: 'reports.view' },
    { to: '/admin/employees', labelKey: 'nav.employees', icon: <Users className="w-[18px] h-[18px]" />, permission: 'employees.manage' },
    { to: '/admin/website', labelKey: 'nav.website', icon: <Globe2 className="w-[18px] h-[18px]" />, permission: 'website.manage' },
  ] },
];

function defaultRoute(role: AdminRole) { return role === 'owner' ? '/admin' : role === 'kitchen' ? '/admin/kitchen' : '/admin/pos'; }

export function AdminLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { currentUser, hasPermission, signOut } = useAdminAuth();
  const { t, lang, setLang } = useI18n();
  const { orders, requests, notifications, markNotificationRead, markAllNotificationsRead, soundEnabled: soundOn, setSoundEnabled: setSoundOn } = useAdminStore();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const unread = notifications.filter((item) => item.department === currentUser?.role && item.unread).length;
  const urgentOrders = orders.filter((order) => order.kitchenStatus && ['queued', 'preparing'].includes(order.kitchenStatus) && orderUrgency(order) === 'urgent');
  const pendingRequests = requests.filter((request) => request.status === 'pending').length;
  const badgeCount = (item: NavItem) => item.to === '/admin/pos' ? orders.filter((order) => order.kitchenStatus === 'dispatched_to_shop').length : item.to === '/admin/kitchen' ? orders.filter((order) => order.kitchenStatus === 'queued' || order.kitchenStatus === 'preparing').length : item.to === '/admin/inventory' ? pendingRequests : 0;

  useEffect(() => {
    if (!currentUser || unread === 0) return;
    const latest = notifications.find((item) => item.department === currentUser.role && item.unread);
    if (latest) toast.push(latest.message, latest.urgency === 'urgent' ? 'error' : 'info');
    const timer = window.setInterval(() => { if (latest) toast.push(latest.message, latest.urgency === 'urgent' ? 'error' : 'info'); }, 15000);
    return () => window.clearInterval(timer);
  }, [currentUser, notifications, toast, unread]);

  const sidebar = (
    <div className="h-full flex flex-col bg-green-900 text-cream-100">
      <div className="h-16 flex items-center gap-2.5 px-5 border-b border-green-800">
        <span className="w-9 h-9 rounded-full bg-cream-100 overflow-hidden flex items-center justify-center"><BrandLogo className="w-full h-full" /></span>
        <div className="leading-tight"><p className="font-display font-semibold tracking-wide">SEASON CAKE</p><p className="text-[10px] uppercase tracking-[0.2em] text-cream-200/70">{t('brand.portal')}</p></div>
        <button type="button" onClick={() => setMobileOpen(false)} className="ml-auto lg:hidden p-1" aria-label={t('action.close')}><X className="w-5 h-5" /></button>
      </div>
      <nav className="flex-1 overflow-y-auto thin-scroll py-4 px-3 space-y-5" aria-label={t('brand.portal')}>
        {navGroups.map((group) => {
          const visible = group.items.filter((item) => hasPermission(item.permission));
          if (!visible.length) return null;
          return <div key={group.key}><p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-cream-200/50">{t(group.key)}</p><ul className="space-y-0.5">{visible.map((item) => { const count = item.badge ? badgeCount(item) : 0; return <li key={item.to}><NavLink to={item.to} end={item.end} onClick={() => setMobileOpen(false)} className={({ isActive }) => `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${isActive ? 'bg-cream-100 text-green-800 font-semibold' : 'text-cream-200/80 hover:bg-green-800 hover:text-cream-100'}`}>{item.icon}<span className="flex-1">{t(item.labelKey)}</span>{count > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-terra-500 text-white text-[10px] flex items-center justify-center">{count}</span>}</NavLink></li>; })}</ul></div>;
        })}
      </nav>
      <div className="p-3 border-t border-green-800 space-y-2">
        <Link to="/" className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-cream-200/80 hover:bg-green-800 hover:text-cream-100 transition-colors"><ExternalLink className="w-[18px] h-[18px]" /> {t('brand.portal')}</Link>
        <button type="button" onClick={() => { signOut(); navigate('/admin/login'); }} className="w-full text-left px-3 py-2 rounded-lg text-sm text-cream-200/80 hover:bg-green-800 hover:text-cream-100">{t('action.signOut')}</button>
        <p className="px-3 pt-1 text-[10px] text-cream-200/50 leading-relaxed">{currentUser?.fullName} · {t(`role.${currentUser?.role}`)}</p>
      </div>
    </div>
  );

  const locationBadges = <div className="hidden xl:flex items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 text-green-800 px-3 py-1 text-xs font-medium"><Store className="w-3.5 h-3.5" />{t('location.home_bakery')}</span><span className="inline-flex items-center gap-1.5 rounded-full bg-terra-50 text-terra-700 px-3 py-1 text-xs font-medium"><Store className="w-3.5 h-3.5" />{t('location.cafe')}</span></div>;

  return <div className="min-h-screen flex bg-cream-50"><aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebar}</aside>{mobileOpen && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-charcoal/50" onClick={() => setMobileOpen(false)} /><aside className="absolute left-0 top-0 h-full w-72 animate-fade-up">{sidebar}</aside></div>}<div className="flex-1 min-w-0 flex flex-col"><header className="sticky top-0 z-40 min-h-14 bg-white border-b border-beige-200 flex items-center gap-3 px-4 sm:px-6"><button type="button" onClick={() => setMobileOpen(true)} className="lg:hidden p-2 -ml-2" aria-label={t('brand.portal')}><Menu className="w-5 h-5" /></button><div className="lg:hidden flex items-center gap-2"><BrandLogo className="h-8 w-8 rounded-full" /><span className="font-display font-semibold text-sm">SEASON CAKE</span></div><div className="hidden lg:block flex-1">{locationBadges}</div><div className="ml-auto flex items-center gap-2">{locationBadges}<span className="hidden sm:inline-flex rounded-full bg-beige-100 px-3 py-1 text-xs font-semibold text-charcoal-soft">{lang === 'am' ? 'ብር' : 'ETB'}</span>{urgentOrders.length > 0 && <button type="button" onClick={() => navigate('/admin/kitchen')} className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-terra-50 text-terra-700 px-3 py-1 text-xs font-semibold"><BellRing className="w-3.5 h-3.5" />{t('urgency.urgent')} · {urgentOrders.length}</button>}<div className="relative"><button type="button" onClick={() => setNotificationsOpen((open) => !open)} className="relative p-2 rounded-lg hover:bg-beige-100" aria-label={t('notification.title')}><Bell className="w-5 h-5 text-charcoal-soft" />{unread > 0 && <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-terra-500 text-white text-[9px] flex items-center justify-center">{unread}</span>}</button>{notificationsOpen && <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white border border-beige-200 rounded-xl shadow-lift p-3"><div className="flex justify-between items-center mb-2"><p className="text-sm font-semibold">{t('notification.title')}</p><button type="button" onClick={() => currentUser && markAllNotificationsRead(currentUser.role)} className="text-[11px] text-green-700">{t('action.markRead')}</button></div>{notifications.filter((item) => item.department === currentUser?.role).slice(0, 5).map((item) => <button type="button" key={item.id} onClick={() => { markNotificationRead(item.id); setNotificationsOpen(false); navigate(item.targetRoute); }} className={`w-full text-left rounded-lg p-2.5 mb-1 ${item.unread ? 'bg-beige-100' : 'bg-white'}`}><p className="text-xs font-semibold">{item.title}</p><p className="text-xs text-charcoal-muted mt-0.5">{item.message}</p></button>)}{notifications.filter((item) => item.department === currentUser?.role).length === 0 && <p className="text-xs text-charcoal-muted py-3 text-center">{t('notification.empty')}</p>}</div>}</div><button type="button" onClick={() => setSoundOn(!soundOn)} className="hidden sm:inline-flex text-xs text-charcoal-muted hover:text-charcoal">{soundOn ? t('notification.sound') : t('notification.muted')}</button><button type="button" onClick={() => setLang(lang === 'en' ? 'am' : 'en')} className="rounded-lg border border-beige-300 px-2.5 py-1.5 text-xs font-semibold text-charcoal-soft hover:bg-beige-100">{lang === 'en' ? 'EN | አማርኛ' : 'አማርኛ | EN'}</button></div></header><main key={location.pathname} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto"><Outlet /></main></div></div>;
}

export { defaultRoute };
