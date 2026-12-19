import type { Settings } from './settings';
const files = import.meta.glob('./content/*/*.json', { eager: true, import: 'default' });
export function collection(name: string) {
  return Object.fromEntries(
    Object.entries(files).filter(([k]) => k.startsWith('./content/' + name + '/')),
  );
}
export function settings<K extends keyof Settings>(name: K): Settings[K] {
  return files['./content/settings/' + name + '.json'] as Settings[K];
}
