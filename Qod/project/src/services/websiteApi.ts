import { apiClient } from '@/services/http';
import type { PublicBranch, WebsiteBranch, WebsiteInquiry, WebsiteSettings } from '@/types';

interface WebsiteSettingsDto {
  hero_title: string;
  hero_subtitle: string;
  cafe_hours: string;
  home_bakery_note: string;
  featured_product_ids: string[];
  banner_text: string;
  logo_url?: string;
}

interface PublicBranchDto {
  id: string;
  name: string;
  name_am?: string;
  branch_type: string;
  address: string;
  phone: string;
  operating_hours: string;
}

interface WebsiteBranchDto extends PublicBranchDto {
  code: string;
  show_on_website: boolean;
  is_active: boolean;
}

interface WebsiteInquiryDto {
  id: string;
  name: string;
  email: string;
  phone: string;
  type: WebsiteInquiry['type'];
  message: string;
  order_reference?: string;
  handled: boolean;
  created_at: string;
}

const settingsFromDto = (dto: WebsiteSettingsDto): WebsiteSettings => ({
  heroTitle: dto.hero_title,
  heroSubtitle: dto.hero_subtitle,
  cafeHours: dto.cafe_hours,
  homeBakeryNote: dto.home_bakery_note,
  featuredProductIds: dto.featured_product_ids,
  bannerText: dto.banner_text,
  logoUrl: dto.logo_url || undefined,
});

const publicBranchFromDto = (dto: PublicBranchDto): PublicBranch => ({
  id: dto.id,
  name: dto.name,
  nameAm: dto.name_am || undefined,
  branchType: dto.branch_type,
  address: dto.address || '',
  phone: dto.phone || '',
  operatingHours: dto.operating_hours || '',
});

const websiteBranchFromDto = (dto: WebsiteBranchDto): WebsiteBranch => ({
  ...publicBranchFromDto(dto),
  code: dto.code,
  showOnWebsite: Boolean(dto.show_on_website),
  isActive: Boolean(dto.is_active),
});

const inquiryFromDto = (dto: WebsiteInquiryDto): WebsiteInquiry & { orderReference?: string } => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
  phone: dto.phone || undefined,
  type: dto.type,
  message: dto.message,
  orderReference: dto.order_reference || undefined,
  handled: dto.handled,
  createdAt: dto.created_at,
});

export const websiteApi = {
  async getSettings(): Promise<WebsiteSettings> {
    return settingsFromDto(await apiClient.get<WebsiteSettingsDto>('/website/settings/', { skipAuth: true }));
  },
  async updateSettings(patch: Partial<WebsiteSettings>): Promise<WebsiteSettings> {
    const dto = await apiClient.patch<WebsiteSettingsDto>('/website/settings/', {
      ...(patch.heroTitle !== undefined ? { hero_title: patch.heroTitle } : {}),
      ...(patch.heroSubtitle !== undefined ? { hero_subtitle: patch.heroSubtitle } : {}),
      ...(patch.cafeHours !== undefined ? { cafe_hours: patch.cafeHours } : {}),
      ...(patch.homeBakeryNote !== undefined ? { home_bakery_note: patch.homeBakeryNote } : {}),
      ...(patch.featuredProductIds !== undefined ? { featured_product_ids: patch.featuredProductIds } : {}),
      ...(patch.bannerText !== undefined ? { banner_text: patch.bannerText } : {}),
    });
    return settingsFromDto(dto);
  },
  async uploadLogo(file: File): Promise<WebsiteSettings> {
    const formData = new FormData();
    formData.append('logo', file);
    return settingsFromDto(await apiClient.post<WebsiteSettingsDto>('/website/settings/logo/', formData));
  },
  async removeLogo(): Promise<WebsiteSettings> {
    return settingsFromDto(await apiClient.delete<WebsiteSettingsDto>('/website/settings/logo/'));
  },
  async listPublicBranches(): Promise<PublicBranch[]> {
    const rows = await apiClient.getAllPages<PublicBranchDto>('/website/branches/', { skipAuth: true });
    return rows.map(publicBranchFromDto);
  },
  async listManagedBranches(): Promise<WebsiteBranch[]> {
    const rows = await apiClient.getAllPages<WebsiteBranchDto>('/website/manage/branches/');
    return rows.map(websiteBranchFromDto);
  },
  async updateManagedBranch(
    id: string,
    patch: Partial<Pick<WebsiteBranch, 'name' | 'nameAm' | 'address' | 'phone' | 'operatingHours' | 'showOnWebsite'>>
  ): Promise<WebsiteBranch> {
    const body: Record<string, unknown> = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.nameAm !== undefined) body.name_am = patch.nameAm;
    if (patch.address !== undefined) body.address = patch.address;
    if (patch.phone !== undefined) body.phone = patch.phone;
    if (patch.operatingHours !== undefined) body.operating_hours = patch.operatingHours;
    if (patch.showOnWebsite !== undefined) body.show_on_website = patch.showOnWebsite;
    return websiteBranchFromDto(await apiClient.patch<WebsiteBranchDto>(`/website/manage/branches/${id}/`, body));
  },
  async updateWebsiteProduct(
    id: string,
    patch: { description?: string; visibleOnWebsite?: boolean }
  ): Promise<{ id: string; description: string; visibleOnWebsite: boolean }> {
    const body: Record<string, unknown> = {};
    if (patch.description !== undefined) body.description = patch.description;
    if (patch.visibleOnWebsite !== undefined) body.visible_on_website = patch.visibleOnWebsite;
    const dto = await apiClient.patch<{ id: string; description: string; visible_on_website: boolean }>(
      `/website/manage/products/${id}/`,
      body
    );
    return { id: dto.id, description: dto.description, visibleOnWebsite: dto.visible_on_website };
  },
  async submitInquiry(
    input: Pick<WebsiteInquiry, 'name' | 'email' | 'phone' | 'type' | 'message'> & { branchId?: string }
  ): Promise<WebsiteInquiry & { orderReference?: string }> {
    const payload = {
      name: input.name,
      email: input.email,
      phone: input.phone,
      type: input.type,
      message: input.message,
      ...(input.branchId ? { branch_id: input.branchId } : {}),
    };
    const dto = await apiClient.post<WebsiteInquiryDto>('/website/inquiries/', payload, { skipAuth: true });
    return inquiryFromDto(dto);
  },
  async listInquiries(): Promise<WebsiteInquiry[]> {
    const rows = await apiClient.getAllPages<WebsiteInquiryDto>('/website/inquiries/');
    return rows.map(inquiryFromDto);
  },
  async updateInquiry(id: string, patch: Partial<Pick<WebsiteInquiry, 'handled' | 'message'>>): Promise<WebsiteInquiry> {
    const dto = await apiClient.patch<WebsiteInquiryDto>(`/website/inquiries/${id}/`, patch);
    return inquiryFromDto(dto);
  },
};
