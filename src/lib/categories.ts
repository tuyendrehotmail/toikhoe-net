export const CATEGORY_SLUGS = [
  'so-cuu-cap-cuu',
  'benh-khong-lay',
  'benh-truyen-nhiem',
  'ba-me-tre-em',
  'dinh-duong-loi-song',
  'suc-khoe-tam-than',
  'nguoi-cao-tuoi',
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
    short: 'Người cao tuổi',
    description: 'Phòng té ngã, dùng nhiều thuốc an toàn, chăm sóc người bệnh nằm lâu tại nhà.',
  },
];

export function getCategory(slug: string): Category | undefined {
  return CATEGORIES.find((c) => c.slug === slug);
}
