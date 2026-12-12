/**
 * Liên kết sang cửa hàng toikhoe.vn — đặt sau nội dung y khoa, không nhắc tên sản phẩm.
 * Tắt mặc định: chỉ hiện khi SHOP_URL là địa chỉ HTTPS hợp lệ.
 */
import type { CategorySlug } from './categories';
import { env } from './env';

/** Chuyên mục không dẫn sang cửa hàng: tình huống khẩn cấp, dữ liệu rất nhạy cảm, bệnh cần cơ sở y tế. */
export const SHOP_EXCLUDED: readonly CategorySlug[] = ['so-cuu-cap-cuu', 'suc-khoe-tam-than', 'benh-truyen-nhiem'];

function shopOrigin(): string | null {
  try {
    const url = new URL(env('SHOP_URL'));
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

export const shopEnabled = () => shopOrigin() !== null;

/** Trả về null khi chưa cấu hình hoặc chuyên mục bị loại. Tham số UTM khớp với theme cửa hàng (xem docs/lien-ket-cua-hang.md). */
export function shopLink(category: string, articleSlug?: string): string | null {
  const origin = shopOrigin();
  if (!origin || (SHOP_EXCLUDED as readonly string[]).includes(category)) return null;
  const url = new URL('/pages/nhu-cau-suc-khoe', origin);
  url.searchParams.set('utm_source', 'toikhoe.net');
  url.searchParams.set('utm_medium', articleSlug ? 'bai-viet' : 'chuyen-muc');
  url.searchParams.set('utm_campaign', category);
  if (articleSlug) url.searchParams.set('utm_content', articleSlug);
  return url.toString();
}
