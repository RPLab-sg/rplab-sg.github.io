import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import type { EditProps } from '../app/editing';
import { api, state, preview, resume, beforeLeave, transfer } from './documents';
import { Editor, type EditTarget } from './editor';
export const editing = true;
const Context = createContext<((props: EditProps) => void) | null>(null);
export function useEditing() {
  return !!useContext(Context);
}
export function Edit(props: EditProps) {
  const open = useContext(Context);
  if (!open) return null;
  return (
    <button
      type="button"
      data-entry={props.entry}
      className={
        'studio-btn studio-edit ' +
        (props.entry.includes('/') ? '' : 'studio-new ') +
        (props.entry === 'settings/hero' ? 'on-hero' : '')
      }
      onClick={() => open(props)}
    >
      {props.label.includes('추가') ? '＋ ' : ''}
      {props.label}
    </button>
  );
}
function statusText(key: string) {
  const row = state.docs[key];
  if (typeof row?.title === 'string') return row.title;
  return String((row?.title as { ko?: string })?.ko ?? (row?.name as { ko?: string })?.ko ?? key);
}
export function Studio({ children }: { children: ReactNode }) {
  const [current, open] = useState<EditTarget | null>(() =>
    resume
      ? {
          entry: resume.key,
          label: resume.label,
          index: resume.index,
          scope: resume.scope,
          source: resume,
        }
      : null,
  );
  const [readOnly, setReadOnly] = useState(false);
  const [menu, toggle] = useState(false);
  const [status, setStatus] = useState('');
  const { pathname } = useLocation();
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = barRef.current!;
    const nav = document.querySelector<HTMLElement>('#studio header')!;
    const root = document.documentElement.style;
    const measure = () => {
      root.setProperty('--studio-bar-height', bar.offsetHeight + 'px');
      root.setProperty('--sticky-height', bar.offsetHeight + nav.offsetHeight + 'px');
    };
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    observer.observe(nav);
    measure();
    return () => {
      observer.disconnect();
      root.removeProperty('--studio-bar-height');
      root.removeProperty('--sticky-height');
    };
  }, []);

  useEffect(() => {
    if (!location.hash.startsWith('#area-')) return;
    const area = document.getElementById(location.hash.slice(1));
    if (!area) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => area.scrollIntoView({ block: 'center' }));
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    document.documentElement.lang = pathname.startsWith('/en') ? 'en' : 'ko';
  }, [pathname]);
  useEffect(() => {
    if (!state.last) return;
    let timer: number,
      active = true;
    async function check() {
      try {
        const { state: s } = await api('status');
        if (active) {
          setStatus(s);
          if (s === '배포 중') timer = window.setTimeout(check, 10000);
        }
      } catch {
        setStatus('배포 확인 실패');
      }
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  const last = state.last;
  function restore() {
    if (!last?.previous) return;
    const label = '최근 변경 복원';
    open({
      entry: last.entry,
      label,
      source: {
        key: last.entry,
        version: last.version,
        label,
        index: 0,
        dirty: true,
        value: JSON.parse(last.previous),
      },
    });
    toggle(false);
  }
  function returnToEditor() {
    if (!preview) return;
    const query = transfer('edit', preview);
    window.removeEventListener('beforeunload', beforeLeave);
    location.replace(location.pathname + query + location.hash);
  }
  const alumni = Object.keys(state.docs).filter(
    (k) => k.startsWith('members/') && state.docs[k].role === 'alumni',
  );
  return (
    <Context.Provider value={preview || readOnly ? null : open}>
      <div className="studio-bar" ref={barRef}>
        <div className="container">
          {preview ? (
            <button className="studio-btn" onClick={returnToEditor}>
              편집으로 돌아가기
            </button>
          ) : (
            <button className="studio-btn" aria-expanded={menu} onClick={() => toggle(!menu)}>
              {readOnly ? '일반 화면' : '관리자 모드'} ▾
            </button>
          )}
          {!state.live && <span>로컬 전용</span>}
          <small role="status">{status}</small>
          {menu && (
            <div className="studio-menu">
              <button
                onClick={() => {
                  setReadOnly(!readOnly);
                  toggle(false);
                }}
              >
                {readOnly ? '관리자 모드 진입' : '일반 화면 보기'}
              </button>
              {!readOnly &&
                alumni.map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      open({ entry: k, label: '졸업생 수정' });
                      toggle(false);
                    }}
                  >
                    졸업생 ({statusText(k)})
                  </button>
                ))}
              {!readOnly && last?.previous && last.version === state.version && (
                <button onClick={restore}>최근 변경 복원 ({statusText(last.entry)})</button>
              )}
              <button
                onClick={async () => {
                  await api('logout', {});
                  location.replace(state.entry);
                }}
              >
                로그아웃
              </button>
            </div>
          )}
        </div>
      </div>
      {children}
      {current && <Editor target={current} close={() => open(null)} />}
    </Context.Provider>
  );
}
