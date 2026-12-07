import { useLocation } from 'react-router-dom';
import { OrdersPage } from '@/pages/bms/OrdersPage';
import { PurchasingPage } from '@/pages/bms/PurchasingPage';
import { CustomersPage } from '@/pages/bms/CustomersPage';
import { FinancePage } from '@/pages/bms/FinancePage';
import { RecipesPage } from '@/pages/bms/RecipesPage';
import { InventoryPage } from '@/pages/bms/InventoryPage';

export function AdminOperationsPage() {
  const location = useLocation();
  if (location.pathname.endsWith('/custom-orders')) return <OrdersPage />;
  if (location.pathname.endsWith('/purchasing')) return <PurchasingPage />;
  if (location.pathname.endsWith('/customers')) return <CustomersPage />;
  if (location.pathname.endsWith('/recipes')) return <RecipesPage />;
  if (location.pathname.endsWith('/transfers')) return <InventoryPage />;
  return <FinancePage />;
}
