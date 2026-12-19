import { useEffect, useRef, useState } from 'react';
import type { EditProps } from '../app/editing';
import { state, api, beforeLeave, collection, transfer, type Row, type Form } from './documents';
import { getLocaleFromPath, localizePath } from '@/i18n/locale';
import { newsCategoryLabels, outputTypeLabels } from '@/lib/labels';

function fitTextarea(field: HTMLTextAreaElement | null) {
  if (!field || CSS.supports('field-sizing', 'content')) return;
  const fit = () => {
    if (!field.clientWidth) return;
    field.style.height = 'auto';
    const border = field.offsetHeight - field.clientHeight;
    field.style.height = field.scrollHeight + border + 'px';
  };
  let width = 0;
  const observer = new ResizeObserver(() => {
    if (width === field.clientWidth) return;
    width = field.clientWidth;
    fit();
  });
  observer.observe(field);
  field.addEventListener('input', fit);
  return () => {
    observer.disconnect();
    field.removeEventListener('input', fit);
  };
}

function initial(entry: string) {
  const slug = crypto.randomUUID();
  const common = { slug, status: 'published' };
  const year = new Date().getFullYear();
  if (entry === 'members') return { ...common, role: 'undergraduate', joined: year };
  if (entry === 'outputs') return { ...common, type: 'collaboration', year, featured: false };
  return { ...common, category: 'notice', publishedAt: new Date().toISOString().slice(0, 10) };
}
function read(obj: Row, path: string): unknown {
  return path.split('.').reduce<unknown>((node, k) => (node as Row)?.[k], obj);
}
function patch(obj: Row, path: string, v: unknown) {
  const keys = path.split('.');
  let item = obj;
  for (const k of keys.slice(0, -1)) item = (item[k] ??= {}) as Row;
  const name = keys.at(-1)!;
  if (v === undefined) delete item[name];
  else item[name] = v;
}
function labels(items: Record<string, { ko: string }>) {
  return Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.ko]));
}
function schools(folder: string) {
  return Object.fromEntries(
    Object.values(collection(folder)).map((r) => [String(r.slug), String(read(r, 'name.ko'))]),
  );
}
function DeleteButton({
  label,
  question,
  disabled,
  onConfirm,
}: {
  label: string;
  question: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  return (
    <button
      type="button"
      className="studio-delete"
      disabled={disabled}
      onClick={() => {
        if (confirm(question)) onConfirm();
      }}
    >
      {label}
    </button>
  );
}

export type EditTarget = EditProps & { source?: Form };
export function Editor({ target, close }: { target: EditTarget; close: () => void }) {
  const [seed] = useState(() => initial(target.entry));
  const key = target.entry.includes('/') ? target.entry : target.entry + '/' + seed.slug;
  const { source, scope } = target;
  const base = state.docs[key];
  const profile = scope === 'profile' && key.startsWith('members/');
  const homeResearch = scope === 'homeResearch';
  const areaHash = homeResearch ? '#area-' + key.split('/')[1] : '';
  const [row, setRow] = useState<Row>(() => {
    const data = structuredClone(source?.value ?? base ?? seed);
    if (data.role === 'professor' && !data.position)
      data.position = {
        ko: '서강대학교 컴퓨터공학과 부교수',
        en: 'Associate Professor, Computer Science and Engineering, Sogang University',
      };
    if (key === 'settings/partners' && !source && target.index === (data.partners as Row[]).length)
      (data.partners as Row[]).push({
        id: crypto.randomUUID(),
        width: 176,
        height: 64,
        order: target.index + 1,
        name: { ko: '', en: '' },
      });
    if (!source && Array.isArray(data.images) && target.index === data.images.length)
      data.images.push({ alt: { ko: '', en: '' }, newTab: true });
    return data;
  });
  const [busy, pending] = useState(false);
  const [error, warn] = useState('');
  const [dirty, mark] = useState(source?.dirty ?? false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, selectIndex] = useState(target.index ?? 0);

  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (!dirty) return;
    window.addEventListener('beforeunload', beforeLeave);
    return () => window.removeEventListener('beforeunload', beforeLeave);
  }, [dirty]);
  function cancel() {
    if (!busy && (!dirty || confirm('저장하지 않은 변경사항을 버릴까요?'))) close();
  }
  function update(path: string, value: unknown) {
    mark(true);
    setRow((old) => {
      const next = structuredClone(old);
      patch(next, path, value);
      return next;
    });
  }
  const get = (path: string) => read(row, path);
  function text(
    path: string,
    label: string,
    kind: 'text' | 'number' | 'email' | 'lines' | 'long' = 'text',
    placeholder?: string,
  ) {
    const v = get(path);
    const value = Array.isArray(v) ? v.join('\n') : String(v ?? '');
    const change = (s: string) =>
      update(
        path,
        kind === 'number' ? (s ? Number(s) : undefined) : kind === 'lines' ? s.split('\n') : s,
      );
    return (
      <label>
        {label}
        {kind === 'long' || kind === 'lines' ? (
          <textarea
            ref={fitTextarea}
            rows={path.startsWith('body.') ? 6 : kind === 'long' ? 4 : 3}
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        ) : (
          <input
            type={kind}
            placeholder={placeholder}
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </label>
    );
  }
  function choice(path: string, label: string, opts: Record<string, string>) {
    return (
      <label>
        {label}
        <select
          value={String(get(path) ?? '')}
          onChange={(e) => update(path, e.target.value || undefined)}
        >
          <option value="">선택</option>
          {Object.entries(opts).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function check(path: string, label: string) {
    return (
      <label className="studio-check">
        <input
          type="checkbox"
          checked={!!get(path)}
          onChange={(e) => update(path, e.target.checked)}
        />
        {label}
      </label>
    );
  }
  function local(path: string, label: string, kind: 'text' | 'long' | 'lines' = 'text') {
    return (
      <div>
        {text(path + '.ko', label, kind)}
        <details>
          <summary>영문 (선택)</summary>
          {text(path + '.en', '영문 ' + label, kind)}
        </details>
      </div>
    );
  }
  function photo(path: string, alt?: string) {
    const src = get(path);
    return (
      <div className="studio-upload">
        {!!src && <img alt="선택한 사진" src={String(src)} />}
        <div className="studio-file-row">
          <label className="studio-file-picker">
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
            </svg>
            {src ? '파일 교체' : '파일 선택'}
            <input
              type="file"
              aria-describedby="studio-file-help"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.currentTarget.value = '';
                if (file.size > 8388608) return warn('8MB 이하만 등록 가능합니다.');
                pending(true);
                warn('');
                try {
                  update(path, (await api('image', file)).path);
                } catch (err) {
                  warn((err as Error).message);
                } finally {
                  pending(false);
                }
              }}
            />
          </label>
          <small id="studio-file-help">JPG, PNG, WebP (최대 8MB)</small>
        </div>
        {src && alt ? local(alt, '사진 설명') : null}
      </div>
    );
  }
  function group(path: string, title: string, fields: string[]) {
    const list = (get(path) ?? []) as Row[];
    return (
      <details>
        <summary>
          {title} ({list.length})
        </summary>
        {list.map((_, i) => (
          <section key={i}>
            {fields.map((k) => (
              <div key={k}>
                {local(
                  path + '.' + i + '.' + k,
                  (
                    { period: '기간', title: '항목', note: '비고', body: '내용' } as Record<
                      string,
                      string
                    >
                  )[k],
                  k === 'body' ? 'long' : 'text',
                )}
              </div>
            ))}
            <DeleteButton
              label={title + ' 삭제'}
              question={'이 ' + title + ' 항목을 삭제할까요?'}
              onConfirm={() =>
                update(
                  path,
                  list.filter((_, j) => j !== i),
                )
              }
            />
          </section>
        ))}
        <button type="button" onClick={() => update(path, [...list, {}])}>
          ＋ {title} 추가
        </button>
      </details>
    );
  }
  function arrayEditor(partners: boolean) {
    const field = partners ? 'partners' : 'images';
    const list = row[field] as Row[];
    const i = Math.min(index, list.length - 1);
    const p = field + '.' + i + '.';
    const move = (to: number) => {
      const next = list.slice();
      next.splice(to, 0, ...next.splice(i, 1));
      update(field, next);
      selectIndex(to);
    };
    return (
      <section>
        <h3>{partners ? '협력기관' : '연구 사진'}</h3>
        <div className="studio-strip">
          {list.map((_, j) => (
            <button key={j} type="button" aria-pressed={j === i} onClick={() => selectIndex(j)}>
              {j + 1}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              update(field, [
                ...list,
                partners
                  ? { id: crypto.randomUUID(), width: 176, height: 64, name: { ko: '', en: '' } }
                  : { alt: { ko: '', en: '' }, newTab: true },
              ]);
              selectIndex(list.length);
            }}
          >
            ＋ 추가
          </button>
        </div>
        {i >= 0 && (
          <>
            {partners ? (
              <>
                {photo(p + 'logo')}
                {local(p + 'name', '기관명')}
                {text(p + 'href', '홈페이지 URL')}
              </>
            ) : (
              <>
                {photo(p + 'src', p + 'alt')}
                {text(p + 'label', '관련 링크 이름')}
                {text(p + 'href', '관련 링크 URL')}
                {check(p + 'newTab', '새 탭에서 열기')}
              </>
            )}
            <div className="studio-strip">
              <button type="button" disabled={!i} onClick={() => move(i - 1)}>
                앞으로
              </button>
              <button type="button" disabled={i === list.length - 1} onClick={() => move(i + 1)}>
                뒤로
              </button>
              <DeleteButton
                label={partners ? '협력기관 삭제' : '사진 삭제'}
                question={partners ? '이 협력기관을 삭제할까요?' : '이 사진을 삭제할까요?'}
                disabled={!partners && list.length === 1}
                onConfirm={() => {
                  update(
                    field,
                    list.filter((_, j) => j !== i),
                  );
                  selectIndex(Math.max(0, i - 1));
                }}
              />
            </div>
          </>
        )}
      </section>
    );
  }
  function fields() {
    switch (key.split('/')[0]) {
      case 'news':
        return (
          <>
            {choice('category', '분류', labels(newsCategoryLabels))}
            {text('publishedAt', '게시일', 'text', 'YYYY 또는 YYYY-MM-DD')}
            {local('title', '제목')}
            {local('detail', '한 줄 설명')}
            {text('href', '관련 기사 링크')}
            {photo('cover.src', 'cover.alt')}
          </>
        );
      case 'outputs':
        return (
          <>
            {choice('type', '성과 유형', labels(outputTypeLabels))}
            {text('year', '연도', 'number')}
            {local('title', '제목')}
            {local('subtitle', '부제')}
            {local('description', '성과 설명', 'long')}
            {local('tag', '태그')}
            {local('shortTag', '짧은 태그')}
            {text('href', '관련 링크')}
            {photo('image.src', 'image.alt')}
            {check('featured', '주요 성과로 표시')}
            {!!row.featured && text('featuredOrder', '노출 순서', 'number')}
          </>
        );
      case 'members':
        return (
          <>
            {local('name', '이름')}
            {choice('role', '구분', {
              professor: '교수',
              phd: '박사과정',
              ms: '석사과정',
              undergraduate: '학부연구생',
              alumni: '졸업생',
            })}
            {photo('photo.src', 'photo.alt')}
            {row.role === 'professor' ? (
              <>
                {local('position', '소속 및 직위')}
                {text('email', '이메일', 'email')}
                {text('phone', '전화번호')}
                {local('office', '연구실')}
                {local('summary', '소개', 'long')}
                {local('keywords', '관심 분야', 'lines')}
                {local('detail.summary', '상세 소개', 'long')}
                {group('detail.research', '연구 분야', ['title', 'body'])}
                {['experience', 'education', 'activities'].map((k, i) => (
                  <div key={k}>
                    {group('detail.' + k, ['경력', '학력', '활동'][i], ['period', 'title', 'note'])}
                  </div>
                ))}
              </>
            ) : (
              <>
                {choice('school', '학교', schools('schools'))}
                {choice('education', '학과', schools('departments'))}
                {text('joined', '입학 연도', 'number')}
                {text('graduated', '졸업 연도', 'number')}
                {text('contactSlots.email', '이메일', 'email')}
                {text('contactSlots.github', 'GitHub 주소')}
              </>
            )}
          </>
        );
    }
    if (key === 'settings/hero')
      return (
        <>
          {photo('photo')}
          {text('title', '제목', 'long')}
          {text('affiliation', '소속 및 소개 문구', 'long')}
          {text('button', '버튼 문구')}
        </>
      );
    if (key === 'settings/contact')
      return (
        <>
          {text('email', '이메일', 'email')}
          {text('phone', '전화번호')}
          {text('street', '도로명 주소')}
          {text('building', '건물 및 호실')}
          {text('mapKo', '지도 검색어')}
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={
              'https://www.google.com/maps/search/?api=1&query=' +
              encodeURIComponent(String(row.mapKo))
            }
          >
            지도에서 확인 ↗
          </a>
          {text('addressEn', '영문 주소 (선택)', 'long')}
          {text('mapEn', '영문 지도 검색어 (선택)')}
          {local('join', '연구실 참여', 'long')}
          {local('industry', '산학 협력', 'long')}
        </>
      );
    if (key === 'settings/partners') return arrayEditor(true);
    return (
      <>
        {!homeResearch && arrayEditor(false)}
        {text('title', '연구 분야')}
        {local('summary', '소개', 'long')}
        {!homeResearch && (
          <>
            {local('keywords', '키워드', 'lines')}
            {local('body', '연구 내용', 'lines')}
          </>
        )}
      </>
    );
  }
  function deleteButton() {
    if (!base) return null;
    const remove = () => save('delete');
    switch (key.split('/')[0]) {
      case 'members': {
        const name = String(read(base, 'name.ko'));
        if (profile) {
          if (!base.detail) return null;
          return (
            <DeleteButton
              label="이력 삭제"
              question={name + ' 교수님의 전체 이력을 삭제할까요? 구성원 정보는 유지됩니다.'}
              onConfirm={remove}
            />
          );
        }
        const question = base.detail
          ? name + ' 구성원과 전체 이력을 함께 삭제할까요?'
          : name + ' 구성원을 삭제할까요?';
        return <DeleteButton label="구성원 삭제" question={question} onConfirm={remove} />;
      }
      case 'news':
        return (
          <DeleteButton label="소식 삭제" question="이 소식을 삭제할까요?" onConfirm={remove} />
        );
      case 'outputs':
        return (
          <DeleteButton label="성과 삭제" question="이 성과를 삭제할까요?" onConfirm={remove} />
        );
      default:
        return null;
    }
  }
  async function save(action: 'publish' | 'delete' | 'preview') {
    if (state.live && action === 'publish' && !confirm('공개 홈페이지에 게시할까요?')) return;
    const value = structuredClone(row);
    if (!state.live && 'drafts' in state && key.startsWith('news/') && !value.summary)
      value.summary = value.title;
    if (key === 'settings/partners')
      (value.partners as Row[]).forEach((item, i) => (item.order = i + 1));
    if (key.startsWith('members/') && value.role !== 'professor') delete value.position;
    if (key.startsWith('members/') && value.role !== 'professor' && value.contactSlots) {
      const slots = value.contactSlots as Row;
      for (const k of ['email', 'github']) if (!slots[k]) delete slots[k];
    }
    pending(true);
    warn('');
    try {
      const version = source?.version ?? state.version;
      const home = localizePath('/', getLocaleFromPath(location.pathname));
      let url = homeResearch ? home + areaHash : location.pathname;
      if (action === 'preview') {
        await api('validate', { key, version, value });
        const section = key.split('/')[0];
        const path =
          key === 'settings/contact'
            ? '/contact'
            : key === 'settings/hero' || key === 'settings/partners'
              ? '/'
              : section === 'settings'
                ? '/research'
                : section === 'members'
                  ? '/people'
                  : '/' + section;
        url =
          (homeResearch ? home : profile ? '/people/' + value.slug : path) +
          transfer('preview', { key, version, value, label: target.label, index, dirty, scope }) +
          areaHash;
      } else {
        let payload: Row | null = value;
        if (action === 'delete') {
          if (profile) {
            payload = { ...base };
            delete payload.detail;
          } else {
            payload = null;
          }
          if (profile || location.pathname.includes('/people/'))
            url = location.pathname.startsWith('/en/') ? '/en/people' : '/people';
        }
        await api('publish', { key, version, value: payload });
      }
      mark(false);
      dialog.current?.close();
      setTimeout(() => {
        if (homeResearch && action === 'publish') {
          history.replaceState(history.state, '', url);
          location.reload();
        } else location.replace(url);
      }, 60);
    } catch (err) {
      warn((err as Error).message);
      pending(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="studio-sheet"
      aria-label={target.label}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && e.clientX < dialog.current.getBoundingClientRect().left)
          cancel();
      }}
    >
      <header>
        <h2>{target.label}</h2>
        <button onClick={cancel} aria-label="닫기">
          ×
        </button>
      </header>
      <div className="studio-body">
        {key !== 'settings/hero' && (
          <p className="studio-hint">영문을 비우면 한국어로 표시됩니다.</p>
        )}
        <fieldset disabled={busy}>
          {fields()}
          {deleteButton()}
        </fieldset>
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} onClick={() => save('preview')}>
          미리보기
        </button>
        <button onClick={cancel}>취소</button>
        <button className="studio-primary" disabled={busy} onClick={() => save('publish')}>
          {busy ? '처리 중…' : state.live ? '게시하기' : '로컬 저장'}
        </button>
      </footer>
    </dialog>
  );
}
