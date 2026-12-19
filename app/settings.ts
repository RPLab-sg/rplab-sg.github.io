import type { Partner, ResearchAxis } from './content/types';
export type Settings = {
  hero: typeof import('./content/settings/hero.json');
  contact: Omit<typeof import('./content/settings/contact.json'), 'addressEn' | 'mapEn'> & {
    addressEn?: string;
    mapEn?: string;
  };
  partners: { partners: Partner[] };
  robotics: ResearchAxis;
  sensors: ResearchAxis;
  'integrated-design': ResearchAxis;
};
