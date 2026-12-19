import { z } from 'zod';
import { contentSchemas } from '../app/content/schema.ts';
import { prune } from '../app/content/prune.ts';
export class Failure extends Error {
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
  status: number;
}
export const keyPattern =
  /^(?:(?:news|members|outputs)\/[a-z0-9]+(?:-[a-z0-9]+)*|settings\/(?:hero|contact|partners|robotics|sensors|integrated-design))$/;
export const id = z.string().max(140).regex(keyPattern);
export const asset = /^\/images\/(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_.-]+\.(?:png|webp|jpg|jpeg)$/i;
const required = z.string().trim().min(1).max(4096);
const path = z.string().regex(asset);
const localized = z.strictObject({ ko: required, en: z.string().optional() });
const lines = z.strictObject({ ko: z.array(required).min(1), en: z.array(z.string()).optional() });
const order = z.number().int().min(1).max(500);
const axis = z.strictObject({
  id: required,
  title: required,
  order,
  summary: localized,
  keywords: lines,
  body: lines,
  images: z
    .array(
      z.strictObject({
        src: path,
        alt: localized,
        label: z.string().optional(),
        href: z.string().optional(),
        newTab: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(50),
});
export const settings = {
  hero: z.strictObject({ title: required, photo: path, affiliation: required, button: required }),
  contact: z.strictObject({
    email: z.email(),
    phone: required,
    street: required,
    building: required,
    addressEn: z.string().max(4096).optional(),
    mapKo: required,
    mapEn: z.string().max(4096).optional(),
    join: localized,
    industry: localized,
  }),
  partners: z.strictObject({
    partners: z
      .array(
        z.strictObject({
          id: required,
          order,
          name: localized,
          logo: path,
          width: order,
          height: order,
          href: z.string().optional(),
        }),
      )
      .max(60),
  }),
  robotics: axis,
  sensors: axis,
  'integrated-design': axis,
};
export type Documents = Record<string, unknown>;
function inspect(value: unknown, images: Set<string>, depth = 0) {
  if (depth > 14) throw new Failure('내용이 너무 복잡합니다.');
  if (!value || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    if (['constructor', 'prototype', '__proto__'].includes(k))
      throw new Failure('잘못된 속성입니다.');
    if ((k === 'href' || k === 'github') && v) {
      if (typeof v !== 'string' || !/^https:\/\/[^\s\\]+$|^\/people\/[a-z0-9-]+$/.test(v))
        throw new Failure('링크는 https:// 주소를 사용하세요.');
      if (!URL.canParse(v, 'https://rplab-sg.github.io')) throw new Failure('주소를 확인하세요.');
      const u = new URL(v, 'https://rplab-sg.github.io');
      if (u.username || u.password) throw new Failure('인증 정보가 포함된 링크입니다.');
    }
    if (['src', 'logo', 'photo'].includes(k) && typeof v === 'string') {
      if (!asset.test(v)) throw new Failure('이미지 경로 오류');
      images.add(v);
    }
    inspect(v, images, depth + 1);
  }
}
export function validate(key: string, value: unknown, docs: Documents) {
  id.parse(key);
  const [kind, slug] = key.split('/');
  const images = new Set<string>();
  inspect(value, images);
  const schema =
    kind === 'settings'
      ? settings[slug as keyof typeof settings]
      : contentSchemas[kind as 'members' | 'news' | 'outputs'];
  const result = schema.safeParse(kind === 'settings' ? value : prune(value));
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Failure(issue.path.join('.') + ' — ' + issue.message);
  }
  const v = value as Record<string, unknown>;
  if (kind === 'settings') {
    if (slug === 'partners') {
      const items = v.partners as { id: string; order: number }[];
      if (
        new Set(items.map((i) => i.id)).size !== items.length ||
        items.some((item, i) => item.order !== i + 1)
      )
        throw new Failure('협력기관 순서를 확인하세요.');
    }
    if (v.id && v.id !== slug) throw new Failure('연구 분야가 일치하지 않습니다.');
  } else {
    if (v.slug !== slug || v.status !== 'published') throw new Failure('게시 상태 또는 ID 오류');
    if (
      (v.school && !docs['schools/' + v.school]) ||
      (v.education && !docs['departments/' + v.education])
    )
      throw new Failure('학교와 학과를 확인하세요.');
    if (v.id !== undefined && v.id !== slug) throw new Failure('ID가 일치하지 않습니다.');
    if (
      kind === 'news' &&
      String(v.publishedAt).length !== 4 &&
      !z.iso.date().safeParse(v.publishedAt).success
    )
      throw new Failure('게시일을 확인하세요.');
  }
  return images;
}
