import { apiClient } from '@/services/http';

export interface LoyaltyCustomer {
  id: string;
  branchId?: string;
  branchName?: string;
  customerType: 'individual' | 'organization' | 'government' | 'bulk';
  name: string;
  organizationName: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  outstandingBalanceEtb: number;
  totalOrders: number;
  isLoyal: boolean;
  loyaltyVisits: number;
  totalVisits: number;
  loyaltyRewardsGiven: number;
  lastRewardedAt?: string;
  isActive: boolean;
  createdAt: string;
}

interface CustomerDto {
  id: string;
  branch_id?: string | null;
  branch?: { id: string; name: string } | null;
  customer_type: LoyaltyCustomer['customerType'];
  name: string;
  organization_name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  outstanding_balance_etb: string;
  total_orders: number;
  is_loyal?: boolean;
  loyalty_visits?: number;
  total_visits?: number;
  loyalty_rewards_given?: number;
  last_rewarded_at?: string | null;
  is_active: boolean;
  created_at: string;
}

function mapCustomer(dto: CustomerDto): LoyaltyCustomer {
  const totalOrders = Number(dto.total_orders ?? 0);
  const loyaltyVisits = Number(dto.loyalty_visits ?? 0);
  return {
    id: dto.id,
    branchId: dto.branch_id ?? dto.branch?.id ?? undefined,
    branchName: dto.branch?.name ?? undefined,
    customerType: dto.customer_type,
    name: dto.name,
    organizationName: dto.organization_name ?? '',
    email: dto.email ?? '',
    phone: dto.phone ?? '',
    address: dto.address ?? '',
    notes: dto.notes ?? '',
    outstandingBalanceEtb: Number(dto.outstanding_balance_etb ?? 0),
    totalOrders,
    isLoyal: Boolean(dto.is_loyal),
    loyaltyVisits,
    totalVisits: dto.total_visits !== undefined ? Number(dto.total_visits) : totalOrders + loyaltyVisits,
    loyaltyRewardsGiven: Number(dto.loyalty_rewards_given ?? 0),
    lastRewardedAt: dto.last_rewarded_at ?? undefined,
    isActive: Boolean(dto.is_active),
    createdAt: dto.created_at,
  };
}

export const customersApi = {
  async list(filters: { branchId?: string; search?: string; isLoyal?: boolean } = {}): Promise<LoyaltyCustomer[]> {
    const query: Record<string, string | number | boolean | undefined> = {};
    if (filters.branchId && filters.branchId !== 'all') query.branch_id = filters.branchId;
    if (filters.search?.trim()) query.search = filters.search.trim();
    if (filters.isLoyal !== undefined) query.is_loyal = filters.isLoyal;
    const rows = await apiClient.getAllPages<CustomerDto>('/orders/customers/', { query });
    return rows.map(mapCustomer);
  },

  async create(input: {
    branchId?: string;
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
    customerType?: LoyaltyCustomer['customerType'];
    isLoyal?: boolean;
    loyaltyVisits?: number;
  }): Promise<LoyaltyCustomer> {
    const dto = await apiClient.post<CustomerDto>('/orders/customers/', {
      ...(input.branchId ? { branch_id: input.branchId } : {}),
      customer_type: input.customerType ?? 'individual',
      name: input.name.trim(),
      phone: input.phone?.trim() ?? '',
      email: input.email?.trim() ?? '',
      address: input.address?.trim() ?? '',
      notes: input.notes?.trim() ?? '',
      is_loyal: input.isLoyal ?? true,
      loyalty_visits: input.loyaltyVisits ?? 0,
      is_active: true,
    });
    return mapCustomer(dto);
  },

  async update(
    id: string,
    patch: Partial<{
      branchId: string | null;
      name: string;
      phone: string;
      email: string;
      address: string;
      notes: string;
      customerType: LoyaltyCustomer['customerType'];
      isLoyal: boolean;
      loyaltyVisits: number;
      isActive: boolean;
    }>
  ): Promise<LoyaltyCustomer> {
    const body: Record<string, unknown> = {};
    if (patch.branchId !== undefined) body.branch_id = patch.branchId;
    if (patch.name !== undefined) body.name = patch.name.trim();
    if (patch.phone !== undefined) body.phone = patch.phone.trim();
    if (patch.email !== undefined) body.email = patch.email.trim();
    if (patch.address !== undefined) body.address = patch.address.trim();
    if (patch.notes !== undefined) body.notes = patch.notes.trim();
    if (patch.customerType !== undefined) body.customer_type = patch.customerType;
    if (patch.isLoyal !== undefined) body.is_loyal = patch.isLoyal;
    if (patch.loyaltyVisits !== undefined) body.loyalty_visits = Math.max(0, Math.round(patch.loyaltyVisits));
    if (patch.isActive !== undefined) body.is_active = patch.isActive;
    return mapCustomer(await apiClient.patch<CustomerDto>(`/orders/customers/${id}/`, body));
  },

  async recordVisit(id: string): Promise<LoyaltyCustomer> {
    return mapCustomer(await apiClient.post<CustomerDto>(`/orders/customers/${id}/record-visit/`));
  },

  async grantReward(id: string): Promise<LoyaltyCustomer> {
    return mapCustomer(await apiClient.post<CustomerDto>(`/orders/customers/${id}/grant-reward/`));
  },
};
