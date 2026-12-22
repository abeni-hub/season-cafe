import { NavLink, Link, Outlet, useLocation } from 'react-router-dom';
import { Phone, MapPin, Clock, ArrowRight, Menu, X } from 'lucide-react';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrandLogo } from '@/components/shared/BrandLogo';
import { websiteApi } from '@/services/websiteApi';
import type { PublicBranch, WebsiteSettings } from '@/types';

const nav = [
  { to: '/', label: 'Home' },
  { to: '/products', label: 'Products' },
  { to: '/about', label: 'About Us' },
  { to: '/gallery', label: 'Gallery' },
  { to: '/custom-orders', label: 'Custom Orders' },
  { to: '/contact', label: 'Contact Us' },
];

export function PublicLayout() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    void websiteApi.getSettings().then((data) => {
      if (active) setSettings(data);
    }).catch(() => undefined);
    void websiteApi.listPublicBranches().then((rows) => {
      if (active) setBranches(rows);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const branchesWithInfo = branches.filter(
    (b) => b.address.trim() || b.phone.trim() || b.operatingHours.trim()
  );

  return (
    <div className="min-h-screen flex flex-col bg-cream-50">
      <header
        className={`sticky top-0 z-40 transition-all duration-300 ${
          scrolled ? 'bg-cream-50/95 backdrop-blur-md shadow-soft border-b border-beige-200/70' : 'bg-cream-50/95 backdrop-blur'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label="Seasons Cake home">
            <BrandLogo src={settings?.logoUrl} blendOnLight className="h-12 w-12 sm:h-14 sm:w-14" />
            <span className="font-display text-xl sm:text-2xl font-semibold text-green-900 tracking-tight whitespace-nowrap">
              Seasons Cake
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `px-3.5 py-2 rounded-full text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-green-700 text-white'
                      : 'text-charcoal-soft hover:bg-beige-100 hover:text-charcoal'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/custom-orders"
              className="hidden sm:inline-flex items-center gap-1.5 text-sm font-semibold bg-terra-500 hover:bg-terra-600 text-white rounded-full px-5 py-2.5 transition-colors shadow-soft whitespace-nowrap"
            >
              Order Now <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-beige-100 text-charcoal"
              aria-label="Open menu"
            >
              <Menu className="w-6 h-6" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-50 bg-charcoal/50 backdrop-blur-sm lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              className="fixed right-0 top-0 h-full w-72 bg-cream-50 z-50 lg:hidden shadow-lift flex flex-col"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            >
              <div className="flex items-center justify-between px-5 h-20 border-b border-beige-200">
                <div className="flex items-center gap-2">
                  <BrandLogo src={settings?.logoUrl} blendOnLight className="h-10 w-10" />
                  <span className="font-display text-lg font-semibold text-green-900">Seasons Cake</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-2 rounded-lg hover:bg-beige-100"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Mobile navigation">
                {nav.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) =>
                      `block px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                        isActive ? 'bg-green-700 text-white' : 'text-charcoal-soft hover:bg-beige-100'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
                <hr className="my-3 border-beige-200" />
                <Link
                  to="/custom-orders"
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold bg-terra-500 text-white hover:bg-terra-600 transition-colors"
                >
                  Order Now <ArrowRight className="w-4 h-4" />
                </Link>
              </nav>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="bg-green-900 text-cream-100 mt-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="flex items-center gap-3 mb-4">
              <BrandLogo src={settings?.logoUrl} className="h-12 w-12" light />
              <span className="font-display text-xl font-semibold text-cream-100">Seasons Cake</span>
            </div>
            <p className="text-sm text-cream-200/75 leading-relaxed max-w-xs">
              Hand-finished custard cakes, pastries and tarts — baked fresh daily in small batches.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-cream-200/60 mb-4">Visit Us</h3>
            {branchesWithInfo.length > 0 ? (
              <div className="space-y-4 text-sm">
                {branchesWithInfo.map((branch) => (
                  <div key={branch.id} className="space-y-1.5">
                    <p className="font-semibold text-cream-100">{branch.name}</p>
                    {branch.address && (
                      <p className="flex gap-2 text-cream-200/80">
                        <MapPin className="w-4 h-4 mt-0.5 text-terra-300 shrink-0" />
                        <span>{branch.address}</span>
                      </p>
                    )}
                    {branch.phone && (
                      <p className="flex gap-2">
                        <Phone className="w-4 h-4 mt-0.5 text-terra-300 shrink-0" />
                        <a
                          href={`tel:${branch.phone.replace(/\s+/g, '')}`}
                          className="text-cream-200/80 hover:text-white transition-colors"
                        >
                          {branch.phone}
                        </a>
                      </p>
                    )}
                    {branch.operatingHours && (
                      <p className="flex gap-2 text-cream-200/80">
                        <Clock className="w-4 h-4 mt-0.5 text-terra-300 shrink-0" />
                        <span>{branch.operatingHours}</span>
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-cream-200/70">
                <Link to="/contact" className="underline underline-offset-4 hover:text-white">
                  Contact us
                </Link>{' '}
                for branch locations and hours.
              </p>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-cream-200/60 mb-4">Explore</h3>
            <ul className="space-y-2.5 text-sm">
              {nav.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="text-cream-200/80 hover:text-white transition-colors">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-cream-200/60 mb-4">For Business</h3>
            <ul className="space-y-2.5 text-sm">
              <li className="text-cream-200/80">Custom celebration cakes</li>
              <li className="text-cream-200/80">Corporate dessert tables</li>
              <li className="text-cream-200/80">Government &amp; institutional supply</li>
              <li className="text-cream-200/80">Bulk orders</li>
            </ul>
            <Link
              to="/bms"
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-cream-100 border border-cream-100/25 rounded-full px-4 py-2 hover:bg-white/10 transition-colors"
            >
              Staff Portal <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
        <div className="border-t border-green-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row justify-between gap-2 text-xs text-cream-200/55">
            <p>© {new Date().getFullYear()} Seasons Cake. All rights reserved.</p>
            <p>Custom cakes · Corporate &amp; institutional orders · Bulk supply</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
