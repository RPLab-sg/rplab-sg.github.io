import type { EditProps } from '../app/editing';
import type { Settings } from '../app/settings';
export type Row = Record<string, unknown>;
type Snapshot = {
  entry: string;
  live: boolean;
  version: string;
  docs: Record<string, Row>;
  last?: { entry: string; version: string; previous: string | null };
};
export let state: Snapshot;
export async function api(path: string, body?: unknown) {
  const upload = body instanceof File;
  const res = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'X-Studio': '1',
            'Content-Type': upload ? 'application/octet-stream' : 'application/json',
          },
          body: upload ? body : JSON.stringify(body),
        },
  );
  if (res.status === 401 && state) location.replace(state.entry);
  const data = await res.json();
  if (!res.ok) throw Error(data.error || '요청 처리 실패');
  return data;
}
export type Form = {
  key: string;
  value: Row;
  version: string;
  label: string;
  index: number;
  dirty: boolean;
  scope?: EditProps['scope'];
};
export let preview: Form | undefined;
export let resume: Form | undefined;
const transferKey = 'studio:transfer';

export function transfer(mode: 'preview' | 'edit', form: Form) {
  const token = crypto.randomUUID();
  sessionStorage.setItem(transferKey, JSON.stringify({ token, mode, form }));
  return '?transfer=' + token;
}

export function beforeLeave(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

export async function load() {
  const raw = sessionStorage.getItem(transferKey);
  sessionStorage.removeItem(transferKey);
  state = await api('content');
  const token = new URLSearchParams(location.search).get('transfer');
  if (!raw || !token) return;
  history.replaceState(history.state, '', location.pathname + location.hash);
  const handoff = JSON.parse(raw);
  if (handoff.token !== token) return;
  const form: Form = handoff.form;
  if (handoff.mode === 'edit') {
    resume = form;
    return;
  }
  const { key, version, value } = form;
  await api('validate', { key, version, value });
  state.docs[key] = value;
  preview = form;
  if (form.dirty) window.addEventListener('beforeunload', beforeLeave);
}
export function collection(name: string) {
  return Object.fromEntries(Object.entries(state.docs).filter(([k]) => k.startsWith(name + '/')));
}
export function settings<K extends keyof Settings>(key: K) {
  return state.docs['settings/' + key] as Settings[K];
}
