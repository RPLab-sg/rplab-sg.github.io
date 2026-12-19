import { settings } from '@/documents';
import type { Locale, Localized } from '@/i18n/locale';
import { pick } from '@/i18n/locale';

export const contact = settings('contact');
const address = {
  ko: contact.street + '\n' + contact.building,
  en: contact.addressEn?.trim() ?? '',
};
const addressOneLine = {
  ko: address.ko.replaceAll('\n', ' '),
  en: address.en.replaceAll('\n', ', '),
};
export const site = {
  name: 'RPLab',
  fullName: 'Robot Platform Laboratory',
  description: {
    ko: '로봇, 센서, 융합 설계를 연구하는 서강대학교 컴퓨터공학과 RPLab입니다.',
    en: 'RPLab at Sogang University researches robotics, sensors and integrated design.',
  } satisfies Localized,
  email: contact.email,
  phone: contact.phone,
  address,
  addressOneLine,
  mapQuery: { ko: contact.mapKo, en: contact.mapEn ?? '' },
} as const;

export function mapEmbedUrl(locale: Locale): string {
  const params = new URLSearchParams({
    q: pick(site.mapQuery, locale),
    hl: locale,
    z: '17',
    output: 'embed',
  });
  return `https://www.google.com/maps?${params.toString()}`;
}

export function pageMeta(title: string | undefined, locale: Locale) {
  const pageTitle = title ? `${title} | ${site.name}` : `${site.name} | ${site.fullName}`;
  const description = pick(site.description, locale);
  return [
    { title: pageTitle },
    { name: 'description', content: description },
    { property: 'og:title', content: pageTitle },
    { property: 'og:description', content: description },
    { property: 'og:type', content: 'website' },
    { property: 'og:locale', content: locale === 'ko' ? 'ko_KR' : 'en_US' },
  ];
}
