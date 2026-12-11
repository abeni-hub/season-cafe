import { mapBranchSummary, type ApiBranchSummaryDto } from '@/services/authApi';
import { apiClient } from '@/services/http';
import type { Branch, BranchOperationalSettings, BranchSummary } from '@/types';

export interface ApiBranchOperationalSettingsDto {
  id: string;
  branch_id: string;
  branch_code: string;
  daily_target_etb: string;
  minimum_deposit_percent: string;
  max_staff_discount_percent: string;
  tax_rate_percent: string;
  prices_include_tax: boolean;
  allow_negative_stock: boolean;
  default_low_stock_threshold: string;
  operating_hours: string;
  enable_low_stock_alerts: boolean;
  enable_order_alerts: boolean;
  enable_production_alerts: boolean;
  notes: string;
}

export interface ApiBranchDto {
  id: string;
  code: string;
  name: string;
  name_am: string;
  branch_type: Branch['type'];
  address: string;
  phone: string;
  manager_name: string;
  manager_id: string | null;
  is_active: boolean;
  staff_count: number;
  operational_settings: ApiBranchOperationalSettingsDto | null;
  created_at: string;
  updated_at?: string;
}

export interface AuthorizedBranchesResult {
  allBranchesAccess: boolean;
  primaryBranchId: string | null;
  branches: BranchSummary[];
}

export function mapBranchOperationalSettings(
  raw: ApiBranchOperationalSettingsDto
): BranchOperationalSettings {
  return {
    id: raw.id,
    branchId: raw.branch_id,
    branchCode: raw.branch_code,
    dailyTargetEtb: Number(raw.daily_target_etb || 0),
    minimumDepositPercent: Number(raw.minimum_deposit_percent || 0),
    maxStaffDiscountPercent: Number(raw.max_staff_discount_percent || 0),
    taxRatePercent: Number(raw.tax_rate_percent || 0),
    pricesIncludeTax: Boolean(raw.prices_include_tax),
    allowNegativeStock: Boolean(raw.allow_negative_stock),
    defaultLowStockThreshold: Number(raw.default_low_stock_threshold || 0),
    operatingHours: raw.operating_hours || '',
    enableLowStockAlerts: Boolean(raw.enable_low_stock_alerts),
    enableOrderAlerts: Boolean(raw.enable_order_alerts),
    enableProductionAlerts: Boolean(raw.enable_production_alerts),
    notes: raw.notes || '',
  };
}

export function mapApiBranch(raw: ApiBranchDto): Branch {
  return {
    id: raw.id,
    name: raw.name,
    nameAm: raw.name_am || undefined,
    code: raw.code,
    type: raw.branch_type,
    address: raw.address || '',
    phone: raw.phone || undefined,
    managerName: raw.manager_name || undefined,
    managerId: raw.manager_id,
    staffCount: raw.staff_count,
    operationalSettings: raw.operational_settings
      ? mapBranchOperationalSettings(raw.operational_settings)
      : undefined,
    active: Boolean(raw.is_active),
    createdAt: raw.created_at,
  };
}

export const branchesApi = {
  async listBranches(includeInactive = true): Promise<Branch[]> {
    const items = await apiClient.getAllPages<ApiBranchDto>('/branches/', {
      query: includeInactive ? { include_inactive: true } : undefined,
    });
    return items.map(mapApiBranch);
  },

  async listAuthorizedBranches(): Promise<AuthorizedBranchesResult> {
    const dto = await apiClient.get<{
      all_branches_access: boolean;
      primary_branch_id: string | null;
      branches: ApiBranchSummaryDto[];
    }>('/accounts/authorized-branches/');
    return {
      allBranchesAccess: Boolean(dto.all_branches_access),
      primaryBranchId: dto.primary_branch_id,
      branches: (dto.branches || []).map(mapBranchSummary),
    };
  },

  async createBranch(input: {
    code: string;
    name: string;
    nameAm?: string;
    type: Branch['type'];
    address?: string;
    phone?: string;
    managerName?: string;
    managerId?: string | null;
    active?: boolean;
  }): Promise<Branch> {
    const dto = await apiClient.post<ApiBranchDto>('/branches/', {
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      name_am: (input.nameAm ?? '').trim(),
      branch_type: input.type,
      address: (input.address ?? '').trim(),
      phone: (input.phone ?? '').trim(),
      manager_name: (input.managerName ?? '').trim(),
      manager_id: input.managerId ?? null,
      is_active: input.active ?? true,
    });
    return mapApiBranch(dto);
  },

  async updateBranch(
    id: string,
    patch: Partial<{
      code: string;
      name: string;
      nameAm: string;
      type: Branch['type'];
      address: string;
      phone: string;
      managerName: string;
      managerId: string | null;
      active: boolean;
    }>
  ): Promise<Branch> {
    const payload: Record<string, unknown> = {};
    if (patch.code !== undefined) payload.code = patch.code.trim().toUpperCase();
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.nameAm !== undefined) payload.name_am = patch.nameAm.trim();
    if (patch.type !== undefined) payload.branch_type = patch.type;
    if (patch.address !== undefined) payload.address = patch.address.trim();
    if (patch.phone !== undefined) payload.phone = patch.phone.trim();
    if (patch.managerName !== undefined) payload.manager_name = patch.managerName.trim();
    if (patch.managerId !== undefined) payload.manager_id = patch.managerId;
    if (patch.active !== undefined) payload.is_active = patch.active;

    const dto = await apiClient.patch<ApiBranchDto>(`/branches/${id}/`, payload);
    return mapApiBranch(dto);
  },

  async getBranchSettings(branchId: string): Promise<BranchOperationalSettings> {
    const dto = await apiClient.get<ApiBranchOperationalSettingsDto>(
      `/branches/${branchId}/settings/`
    );
    return mapBranchOperationalSettings(dto);
  },

  async updateBranchSettings(
    branchId: string,
    patch: Partial<{
      dailyTargetEtb: number;
      minimumDepositPercent: number;
      maxStaffDiscountPercent: number;
      taxRatePercent: number;
      pricesIncludeTax: boolean;
      allowNegativeStock: boolean;
      defaultLowStockThreshold: number;
      operatingHours: string;
      enableLowStockAlerts: boolean;
      enableOrderAlerts: boolean;
      enableProductionAlerts: boolean;
      notes: string;
    }>
  ): Promise<BranchOperationalSettings> {
    const payload: Record<string, unknown> = {};
    if (patch.dailyTargetEtb !== undefined) {
      payload.daily_target_etb = patch.dailyTargetEtb.toFixed(2);
    }
    if (patch.minimumDepositPercent !== undefined) {
      payload.minimum_deposit_percent = patch.minimumDepositPercent.toFixed(2);
    }
    if (patch.maxStaffDiscountPercent !== undefined) {
      payload.max_staff_discount_percent = patch.maxStaffDiscountPercent.toFixed(2);
    }
    if (patch.taxRatePercent !== undefined) {
      payload.tax_rate_percent = patch.taxRatePercent.toFixed(2);
    }
    if (patch.pricesIncludeTax !== undefined) {
      payload.prices_include_tax = patch.pricesIncludeTax;
    }
    if (patch.allowNegativeStock !== undefined) {
      payload.allow_negative_stock = patch.allowNegativeStock;
    }
    if (patch.defaultLowStockThreshold !== undefined) {
      payload.default_low_stock_threshold = patch.defaultLowStockThreshold.toFixed(3);
    }
    if (patch.operatingHours !== undefined) {
      payload.operating_hours = patch.operatingHours;
    }
    if (patch.enableLowStockAlerts !== undefined) {
      payload.enable_low_stock_alerts = patch.enableLowStockAlerts;
    }
    if (patch.enableOrderAlerts !== undefined) {
      payload.enable_order_alerts = patch.enableOrderAlerts;
    }
    if (patch.enableProductionAlerts !== undefined) {
      payload.enable_production_alerts = patch.enableProductionAlerts;
    }
    if (patch.notes !== undefined) {
      payload.notes = patch.notes;
    }

    const dto = await apiClient.patch<ApiBranchOperationalSettingsDto>(
      `/branches/${branchId}/settings/`,
      payload
    );
    return mapBranchOperationalSettings(dto);
  },
};
