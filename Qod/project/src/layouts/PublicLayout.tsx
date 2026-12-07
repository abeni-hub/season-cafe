import { NavLink, Link, Outlet, useLocation } from 'react-router-dom';
import { Phone, MapPin, Clock, ArrowRight, Menu, X } from 'lucide-react';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrandLogo } from '@/components/shared/BrandLogo';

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
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-cream-50">
      <header className={`sticky top-0 z-40 transition-all duration-300 ${scrolled ? 'bg-cream-50/95 backdrop-blur-md shadow-soft' : 'bg-cream-50/80 backdrop-blur'}`}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-18 py-3 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center" aria-label="SEASON CAKE home">
            <BrandLogo className="h-10 w-auto" />
          </Link>
          <nav className="hidden md:flex items-center gap-1" aria-label="Main navigation">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    isActive ? 'bg-green-600 text-white' : 'text-charcoal-soft hover:bg-beige-100 hover:text-charcoal'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link
              to="/bms"
              className="hidden lg:inline-flex items-center gap-1.5 text-sm font-medium text-green-700 border border-green-200 rounded-full px-4 py-2 hover:bg-green-50 transition-colors"
            >
              Staff Portal <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-2 rounded-lg hover:bg-beige-100 text-charcoal"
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
              className="fixed inset-0 z-50 bg-charcoal/50 backdrop-blur-sm md:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              className="fixed right-0 top-0 h-full w-72 bg-cream-50 z-50 md:hidden shadow-lift flex flex-col"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            >
              <div className="flex items-center justify-between px-5 h-18 border-b border-beige-200">
                <BrandLogo className="h-9 w-auto" />
                <button onClick={() => setMobileOpen(false)} className="p-2 rounded-lg hover:bg-beige-100" aria-label="Close menu">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-4 space-y-1" aria-label="Mobile navigation">
                {nav.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) =>
                      `block px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                        isActive ? 'bg-green-600 text-white' : 'text-charcoal-soft hover:bg-beige-100'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
                <hr className="my-3 border-beige-200" />
                <Link to="/bms" className="block px-4 py-3 rounded-xl text-sm font-medium text-green-700 border border-green-200 hover:bg-green-50">
                  Staff Portal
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
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 grid gap-12 md:grid-cols-4">
          <div className="md:col-span-1">
            <div className="mb-4">
              <BrandLogo className="h-10 w-auto" light />
            </div>
            <p className="text-sm text-cream-200/70 leading-relaxed max-w-xs">
              Hand-finished custard cakes, pastries and tarts — baked fresh daily in small batches.
            </p>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-cream-200/60 mb-5">Visit Us</h3>
            <ul className="space-y-3.5 text-sm">
              <li className="flex gap-2.5"><MapPin className="w-4 h-4 mt-0.5 text-terra-300 shrink-0" /><span className="text-cream-200/80">Bakery address available on request — contact us for directions</span></li>
              <li className="flex gap-2.5"><Phone className="w-4 h-4 mt-0.5 text-terra-300 shrink-0" /><a href="tel:+2340000000000" className="text-cream-200/80 hover:text-white transition-colors">+234 000 000 0000</a></li>
              <li className="flex gap-2.5"><Clock className="w-4 h-4 mt-0.5 text-terra-300 shrink-0" /><span className="text-cream-200/80">Mon–Sat 8:00–19:00 · Sun 12:00–18:00</span></li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-cream-200/60 mb-5">Explore</h3>
            <ul className="space-y-3 text-sm">
              {nav.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="text-cream-200/80 hover:text-white transition-colors">{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-cream-200/60 mb-5">For Business</h3>
            <ul className="space-y-3 text-sm">
              <li className="text-cream-200/80">Custom celebration cakes</li>
              <li className="text-cream-200/80">Corporate dessert tables</li>
              <li className="text-cream-200/80">Government & institutional supply</li>
              <li className="text-cream-200/80">Bulk orders</li>
            </ul>
          </div>
        </div>
        <div className="border-t border-green-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row justify-between gap-2 text-xs text-cream-200/50">
            <p>© {new Date().getFullYear()} SEASON CAKE. All rights reserved.</p>
            <p>Custom cakes · Corporate & institutional orders · Bulk supply</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
