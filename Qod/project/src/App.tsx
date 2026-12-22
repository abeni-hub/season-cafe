import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom';
import { ToastProvider } from '@/components/ui';
import { PublicLayout } from '@/layouts/PublicLayout';
import { HomePage } from '@/pages/public/HomePage';
import { ProductsPage } from '@/pages/public/ProductsPage';
import { AboutPage } from '@/pages/public/AboutPage';
import { GalleryPage } from '@/pages/public/GalleryPage';
import { CustomOrdersPage } from '@/pages/public/CustomOrdersPage';
import { ContactPage } from '@/pages/public/ContactPage';
import { BmsLayout } from '@/layouts/BmsLayout';
import { DashboardPage } from '@/pages/bms/DashboardPage';
import { PosPage } from '@/pages/bms/PosPage';
import { OrdersPage } from '@/pages/bms/OrdersPage';
import { CustomersPage } from '@/pages/bms/CustomersPage';
import { ProductsManagePage } from '@/pages/bms/ProductsManagePage';
import { InventoryPage } from '@/pages/bms/InventoryPage';
import { ProductionPage } from '@/pages/bms/ProductionPage';
import { ActivityLogPage } from '@/pages/bms/ActivityLogPage';
import { FinancePage } from '@/pages/bms/FinancePage';
import { StaffPage } from '@/pages/bms/StaffPage';
import { ReportsPage } from '@/pages/bms/ReportsPage';
import { BranchesPage } from '@/pages/bms/BranchesPage';
import { ContentPage } from '@/pages/bms/ContentPage';
import { SettingsPage } from '@/pages/bms/SettingsPage';
import { BmsLoginPage } from '@/pages/bms/LoginPage';
import { BmsKitchenPage } from '@/pages/bms/KitchenPage';
import { BmsOrderDetailPage } from '@/pages/bms/OrderDetailPage';
import {
  AdminProviders,
  RequireAuth,
  RequirePermission,
  resolveDefaultPortalRoute,
  useAdminAuth,
} from '@/admin/auth';
import { AdminStoreBoundary } from '@/admin/store';
import { AdminLayout } from '@/layouts/AdminLayout';
import { LoginPage } from '@/pages/admin/LoginPage';
import { AdminDashboardPage } from '@/pages/admin/DashboardPage';
import { AdminPosPage } from '@/pages/admin/PosPage';
import { KitchenPage } from '@/pages/admin/KitchenPage';
import { AdminOrdersPage } from '@/pages/admin/OrdersPage';
import { AdminOrderDetailPage } from '@/pages/admin/OrderDetailPage';
import { AdminInventoryPage } from '@/pages/admin/InventoryPage';
import { EmployeesPage } from '@/pages/admin/EmployeesPage';
import { ReportsPage as AdminReportsPage } from '@/pages/admin/ReportsPage';
import { AdminProductsPage } from '@/pages/admin/ProductsPage';
import { AdminProductionPage } from '@/pages/admin/ProductionPage';
import { WebsitePage } from '@/pages/admin/WebsitePage';
import { AdminOperationsPage } from '@/pages/admin/OperationsPage';

function AdminLandingPage() {
  const { currentUser } = useAdminAuth();
  if (currentUser?.backendRole === 'inventory_staff') return <AdminInventoryPage />;
  if (currentUser?.role === 'cafe') return <AdminPosPage />;
  if (currentUser?.role === 'kitchen') return <KitchenPage />;
  return <AdminDashboardPage />;
}

function BmsLandingPage() {
  const { currentUser, hasPermission } = useAdminAuth();
  if (hasPermission('dashboard.view')) {
    return <DashboardPage />;
  }
  return <Navigate to={resolveDefaultPortalRoute(currentUser, '/bms')} replace />;
}

function NotFound() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
      <p className="font-display text-6xl font-semibold text-green-700">404</p>
      <h1 className="mt-3 font-display text-2xl font-semibold text-charcoal">Page not found</h1>
      <p className="mt-2 text-charcoal-muted text-sm">The page you're looking for doesn't exist or has moved.</p>
      <Link to="/" className="mt-6 text-sm font-medium text-green-700 hover:text-green-800 underline underline-offset-4">
        Back to homepage
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          {/* Public website */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/custom-orders" element={<CustomOrdersPage />} />
            <Route path="/contact" element={<ContactPage />} />
          </Route>

          <Route path="/admin" element={<AdminProviders />}>
            <Route path="login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route element={<AdminStoreBoundary />}>
                <Route element={<AdminLayout />}>
                  <Route index element={<AdminLandingPage />} />
                  <Route element={<RequirePermission permission="pos.use" />}><Route path="pos" element={<AdminPosPage />} /></Route>
                  <Route element={<RequirePermission permission="kitchen.view" />}><Route path="kitchen" element={<KitchenPage />} /></Route>
                  <Route element={<RequirePermission permission="orders.view" />}><Route path="orders" element={<AdminOrdersPage />} /><Route path="orders/:orderId" element={<AdminOrderDetailPage />} /><Route path="custom-orders" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="inventory.view" />}><Route path="inventory" element={<AdminInventoryPage />} /><Route path="purchasing" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="products.view" />}><Route path="products" element={<AdminProductsPage />} /></Route>
                  <Route element={<RequirePermission permission="production.view" />}><Route path="production" element={<AdminProductionPage />} /></Route>
                  <Route element={<RequirePermission permission="customers.manage" />}><Route path="customers" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="payments.view" />}><Route path="payments" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="recipes.manage" />}><Route path="recipes" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="transfers.manage" />}><Route path="transfers" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="expenses.manage" />}><Route path="expenses" element={<AdminOperationsPage />} /></Route>
                  <Route element={<RequirePermission permission="reports.view" />}><Route path="reports" element={<AdminReportsPage />} /></Route>
                  <Route element={<RequirePermission permission="employees.manage" />}><Route path="employees" element={<EmployeesPage />} /></Route>
                  <Route element={<RequirePermission permission="website.manage" />}><Route path="website" element={<WebsitePage />} /></Route>
                </Route>
              </Route>
            </Route>
          </Route>

          {/* Unified Business Management System (Role-scoped Portal) */}
          <Route path="/bms" element={<AdminProviders />}>
            <Route path="login" element={<BmsLoginPage />} />
            <Route element={<RequireAuth loginPath="/bms/login" />}>
              <Route element={<AdminStoreBoundary />}>
                <Route element={<BmsLayout />}>
                  <Route index element={<BmsLandingPage />} />
                  <Route element={<RequirePermission permission="pos.use" />}><Route path="pos" element={<PosPage />} /></Route>
                  <Route element={<RequirePermission permission="kitchen.view" />}><Route path="kitchen" element={<BmsKitchenPage />} /></Route>
                  <Route element={<RequirePermission permission="orders.view" />}><Route path="orders" element={<OrdersPage />} /><Route path="orders/:orderId" element={<BmsOrderDetailPage />} /></Route>
                  <Route element={<RequirePermission anyOf={['customers.manage', 'pos.use']} />}><Route path="customers" element={<CustomersPage />} /></Route>
                  <Route element={<RequirePermission permission="production.view" />}><Route path="production" element={<ProductionPage />} /></Route>
                  <Route element={<RequirePermission permission="products.view" />}><Route path="products" element={<ProductsManagePage />} /></Route>
                  <Route element={<RequirePermission permission="inventory.view" />}><Route path="inventory" element={<InventoryPage />} /></Route>
                  <Route path="recipes" element={<Navigate to="/bms/products" replace />} />
                  <Route path="activity" element={<ActivityLogPage />} />
                  <Route element={<RequirePermission anyOf={['finance.view', 'payments.view', 'expenses.manage']} />}><Route path="finance" element={<FinancePage />} /></Route>
                  <Route element={<RequirePermission permission="reports.view" />}><Route path="reports" element={<ReportsPage />} /></Route>
                  <Route element={<RequirePermission permission="employees.manage" />}><Route path="branches" element={<BranchesPage />} /><Route path="staff" element={<StaffPage />} /></Route>
                  <Route element={<RequirePermission permission="website.manage" />}><Route path="content" element={<ContentPage />} /></Route>
                  <Route path="settings" element={<SettingsPage />} />
                </Route>
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  );
}
