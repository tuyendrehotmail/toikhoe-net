export const CATEGORY_SLUGS = [
  'so-cuu-cap-cuu',
  'benh-khong-lay',
  'benh-truyen-nhiem',
  'ba-me-tre-em',
  'dinh-duong-loi-song',
  'suc-khoe-tam-than',
  'nguoi-cao-tuoi',
  'y-hoc-co-truyen',
] as const;

export type CategorySlug = (typeof CATEGORY_SLUGS)[number];

export interface Category {
  slug: CategorySlug;
  name: string;
  short: string;
  description: string;
}

export const CATEGORIES: readonly Category[] = [
  {
    slug: 'so-cuu-cap-cuu',
    name: 'Sơ cứu & Cấp cứu',
    short: 'Sơ cứu',
    description: 'Việc cần làm trong những phút đầu tiên khi bị bỏng, chảy máu, ngất, đột quỵ và các tình huống khẩn cấp khác.',
  },
  {
    slug: 'benh-khong-lay',
    name: 'Bệnh không lây nhiễm',
    short: 'Bệnh mạn tính',
    description: 'Tăng huyết áp, đái tháo đường, bệnh tim mạch: theo dõi tại nhà, dùng thuốc đúng hẹn và phòng biến chứng.',
  },
  {
    slug: 'benh-truyen-nhiem',
    name: 'Bệnh truyền nhiễm & Tiêm chủng',
    short: 'Truyền nhiễm',
    description: 'Sốt xuất huyết, cúm, tay chân miệng, lao: nhận biết sớm, chăm sóc tại nhà và lịch tiêm chủng.',
  },
  {
    slug: 'ba-me-tre-em',
    name: 'Sức khỏe bà mẹ & trẻ em',
    short: 'Mẹ & bé',
    description: 'Mang thai an toàn, nuôi con bằng sữa mẹ, chăm sóc trẻ sốt, tiêu chảy, theo dõi tăng trưởng.',
  },
  {
    slug: 'dinh-duong-loi-song',
    name: 'Dinh dưỡng & Lối sống',
    short: 'Dinh dưỡng',
    description: 'Bữa ăn gia đình lành mạnh, giảm muối, giảm đường, vận động và ngủ đủ.',
  },
  {
    slug: 'suc-khoe-tam-than',
    name: 'Sức khỏe tâm thần',
    short: 'Tâm thần',
    description: 'Căng thẳng, lo âu, trầm cảm: nhận biết, tự chăm sóc và cách đồng hành cùng người thân.',
  },
  {
    slug: 'nguoi-cao-tuoi',
    name: 'Chăm sóc người cao tuổi',
    short: 'Cao tuổi',
    description: 'Phòng té ngã, dùng nhiều thuốc an toàn, chăm sóc người bệnh nằm lâu tại nhà.',
  },
  {
    slug: 'y-hoc-co-truyen',
    name: 'Y học cổ truyền',
    short: 'Đông y',
    description: 'Món ăn, bài thuốc dân gian trong bữa ăn hằng ngày hỗ trợ người bệnh mạn tính — dùng kèm, không thay thuốc bác sĩ kê.',
  },
];

/** Màu nhận diện từng chuyên mục: luôn đi kèm biểu tượng và tên bằng chữ (không truyền nghĩa chỉ bằng màu).
 *  fg trên bg đều ≥ 5.4:1, fg trên nền trắng ≥ 6.2:1. Đỏ chỉ dành cho Sơ cứu & Cấp cứu. */
export const CATEGORY_TONES: Record<CategorySlug, { fg: string; bg: string }> = {
  'so-cuu-cap-cuu': { fg: '#A4161A', bg: '#FBE9E7' },
  'benh-khong-lay': { fg: '#17558E', bg: '#E3EEF9' },
  'benh-truyen-nhiem': { fg: '#5E3A9E', bg: '#EFE9F8' },
  'ba-me-tre-em': { fg: '#A3285F', bg: '#FBE8F1' },
  'dinh-duong-loi-song': { fg: '#A04500', bg: '#FDEDE1' },
  'suc-khoe-tam-than': { fg: '#00676F', bg: '#DDF2F3' },
  'nguoi-cao-tuoi': { fg: '#7A5400', bg: '#F8EFD6' },
  'y-hoc-co-truyen': { fg: '#3F6212', bg: '#EAF2DC' },
};

/** Biến CSS --cat-fg / --cat-bg để gắn vào style="" của khối biểu tượng. */
export function toneStyle(slug: string): string {
  const t = CATEGORY_TONES[slug as CategorySlug] ?? { fg: 'var(--leaf)', bg: 'var(--leaf-tint)' };
  return `--cat-fg:${t.fg};--cat-bg:${t.bg}`;
}

export function getCategory(slug: string): Category | undefined {
  return CATEGORIES.find((c) => c.slug === slug);
}
