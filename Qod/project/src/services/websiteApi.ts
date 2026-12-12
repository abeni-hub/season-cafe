import { apiClient } from '@/services/http';
import type { WebsiteInquiry, WebsiteSettings } from '@/types';

interface WebsiteSettingsDto {
  hero_title: string;
  hero_subtitle: string;
  cafe_hours: string;
  home_bakery_note: string;
  featured_product_ids: string[];
  banner_text: string;
}

interface WebsiteInquiryDto {
  id: string;
  name: string;
  email: string;
  phone: string;
  type: WebsiteInquiry['type'];
  message: string;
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
});

const inquiryFromDto = (dto: WebsiteInquiryDto): WebsiteInquiry => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
  phone: dto.phone || undefined,
  type: dto.type,
  message: dto.message,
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
  async submitInquiry(input: Pick<WebsiteInquiry, 'name' | 'email' | 'phone' | 'type' | 'message'>): Promise<WebsiteInquiry> {
    const dto = await apiClient.post<WebsiteInquiryDto>('/website/inquiries/', input, { skipAuth: true });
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
