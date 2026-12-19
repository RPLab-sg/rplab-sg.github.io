import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { server, derive } from './app.ts';
import { localStore } from './repository.ts';
import { validate } from './validation.ts';
test('실제 콘텐츠와 이미지 참조 검증', async () => {
  const db = new DatabaseSync(':memory:');
  const { docs, images } = await localStore(db).read();
  for (const [key, v] of Object.entries(docs)) {
    if (/^(schools|departments)\//.test(key)) continue;
    for (const path of validate(key, v, docs)) assert(images.has(path), path);
  }
  db.close();
});
test('소식은 요약과 본문 없이도 등록할 수 있고 제목은 필수다', () => {
  const item = {
    slug: 'notice',
    status: 'published',
    category: 'notice',
    publishedAt: '2026-12-11',
    title: { ko: '연구실 소식' },
  };
  assert.doesNotThrow(() => validate('news/notice', item, {}));
  assert.throws(() => validate('news/notice', { ...item, title: undefined }, {}));
});
test('로컬 전용 인증, 원본 충돌, 이미지 처리, 게시 경계', async (t) => {
  const db = new DatabaseSync(':memory:');
  const store = localStore(db);
  const origin = 'http://127.0.0.1:4180',
    entry = '/studio/example',
    email = 'test@example.org';
  const salt = randomBytes(16).toString('hex'),
    password = randomBytes(24).toString('hex');
  const hash = salt + ':' + (await derive(password, salt)).toString('hex');
  const app = server({ db, store, origin, entry, email, hash, live: false });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const headers = { host: '127.0.0.1:4180', origin, 'x-studio': '1', cookie: '' };
  const post = (url: string, payload: object) =>
    app.inject({ method: 'POST', url, headers, payload });
  const health = await app.inject({ url: '/healthz', headers });
  assert.equal(health.statusCode, 200);
  assert.equal(health.body, 'ok');
  assert.equal((await app.inject({ url: '/healthz', headers: { host: 'other' } })).statusCode, 403);
  for (const url of ['/', '/api/content', '/images/home/hero-robot.webp', '/assets/foo.js'])
    assert.equal((await app.inject({ url, headers })).statusCode, 401);
  assert.equal((await post('/api/publish', {})).statusCode, 401);
  assert.equal((await post(entry, { email, password: 'wrong' })).statusCode, 401);
  const login = await post(entry, { email, password });
  assert.equal(login.statusCode, 200, login.body);
  assert.match(String(login.headers['set-cookie']), /HttpOnly; SameSite=Strict/);
  headers.cookie = String(login.headers['set-cookie']).split(';')[0];
  const { version, docs } = await store.read();
  const key = 'settings/hero',
    value = { ...(docs[key] as object), title: '새 제목' };
  const body = { key, value, version };
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/publish',
        headers: { ...headers, origin: 'https://example.com' },
        payload: body,
      })
    ).statusCode,
    403,
  );
  for (const entry of [
    { key: 'settings/../hero' },
    { key: 'members/../../file' },
    { key: 'settings/missing' },
    { value: null },
    { value: { ...value, photo: '/images/../private.jpg' } },
  ]) {
    assert.equal((await post('/api/publish', { ...body, ...entry })).statusCode, 400);
  }
  const upload = (payload: Buffer) =>
    app.inject({
      method: 'POST',
      url: '/api/image',
      headers: { ...headers, 'content-type': 'application/octet-stream' },
      payload,
    });
  assert.equal((await upload(Buffer.from('<svg/>'))).statusCode, 400);
  const img = await upload(
    await sharp({ create: { width: 12, height: 8, channels: 3, background: 'white' } })
      .png()
      .toBuffer(),
  );
  assert.equal(img.statusCode, 200, img.body);
  const { path } = img.json();
  assert.match(path, /^\/images\/uploads\/[a-f0-9]{64}\.webp$/);
  assert.equal((await app.inject({ url: path, headers })).statusCode, 200);
  assert.equal((await post('/api/draft', body)).statusCode, 404);
  assert.equal((await post('/api/validate', body)).statusCode, 200);
  assert.equal((await store.read()).version, version);
  const state = (await app.inject({ url: '/api/content', headers })).json();
  assert.equal(Object.hasOwn(state, 'drafts'), false);
  assert.deepEqual(state.docs[key], docs[key]);
  const changed = await post('/api/publish', { ...body, value: { ...value, photo: path } });
  assert.equal(changed.statusCode, 200, changed.body);
  const { last } = (await app.inject({ url: '/api/content', headers })).json();
  assert.equal(last.version, changed.json().version);
  assert.deepEqual(JSON.parse(last.previous), docs[key]);
  assert.equal((await post('/api/publish', body)).statusCode, 409);
  assert.equal((await post('/api/logout', {})).statusCode, 200);
  assert.equal((await post('/api/publish', body)).statusCode, 401);
});
test('GitHub 모의 요청으로 main 버전 조건과 단일 변경 묶음 검증', async () => {
  const { remoteStore } = await import('./repository.ts');
  const calls: { path: string; body: unknown }[] = [];
  const version = 'a'.repeat(40),
    oid = 'b'.repeat(40);
  const repository = remoteStore(async <T>(path: string, body?: unknown) => {
    calls.push({ path, body });
    return { data: { createCommitOnBranch: { commit: { oid } } } } as T;
  });
  const key = 'news/example',
    file = '/images/uploads/' + 'c'.repeat(64) + '.webp';
  const change = {
    key,
    version,
    value: { slug: 'example' },
    files: new Map([[file, Buffer.from('image')]]),
  };
  assert.equal(await repository.save(change), oid);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/graphql');
  const {
    variables: { input },
  } = calls[0].body as {
    variables: {
      input: {
        expectedHeadOid: string;
        branch: unknown;
        fileChanges: { additions: { path: string }[] };
      };
    };
  };
  assert.equal(input.expectedHeadOid, version);
  assert.deepEqual(input.branch, {
    repositoryNameWithOwner: 'RPLab-sg/rplab-sg.github.io',
    branchName: 'main',
  });
  assert.deepEqual(
    input.fileChanges.additions.map((f) => f.path),
    ['public' + file, 'app/content/news/example.json'],
  );
  await assert.rejects(repository.save({ ...change, key: '../package' }));
  await assert.rejects(repository.save({ ...change, files: new Map([['/bad', Buffer.from('')]]) }));
  assert.equal(calls.length, 1);
});
test('한국어 전용 콘텐츠와 빈 영문 번역은 한국어로 표시', async () => {
  const { pick } = await import('../app/i18n/locale.ts');
  const { schoolSchema, departmentSchema } = await import('../app/content/schema.ts');
  assert.equal(pick({ ko: '한국어' }, 'en'), '한국어');
  assert.equal(pick({ ko: '한국어', en: '  ' }, 'en'), '한국어');
  assert.equal(pick({ ko: '한국어', en: 'English' }, 'en'), 'English');
  assert.deepEqual(pick({ ko: ['본문'], en: ['  ', ''] }, 'en'), ['본문']);
  const db = new DatabaseSync(':memory:');
  try {
    const { docs } = await localStore(db).read();
    const korean = JSON.parse(
      JSON.stringify(docs, (k, v) => (['en', 'addressEn', 'mapEn'].includes(k) ? undefined : v)),
    );
    for (const [key, row] of Object.entries(korean)) {
      if (key.startsWith('schools/')) schoolSchema.parse(row);
      else if (key.startsWith('departments/')) departmentSchema.parse(row);
      else validate(key, row, korean);
    }
  } finally {
    db.close();
  }
});

test('IP HTTPS 로그인과 호스트 검증', async (t) => {
  const db = new DatabaseSync(':memory:');
  const origin = 'https://192.0.2.22';
  const entry = '/admin-' + randomBytes(18).toString('hex');
  const salt = randomBytes(16).toString('hex');
  const password = randomBytes(20).toString('hex');
  const email = 'admin@example.org';
  const hash = salt + ':' + (await derive(password, salt)).toString('hex');
  const app = server({ db, store: localStore(db), origin, entry, email, hash, live: false });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const headers = { host: new URL(origin).host, origin, 'x-studio': '1' };
  const form = await app.inject({ url: entry, headers });
  assert.equal(form.statusCode, 200);
  assert.match(form.body, /name="password"/);
  assert.equal((await app.inject({ url: entry + '/login.js', headers })).statusCode, 200);
  for (const url of ['/', '/admin', '/studio/rp-7k42', '/api/content']) {
    const response = await app.inject({ url, headers });
    assert.equal(response.statusCode, 401);
    assert.equal(response.body.includes(entry), false);
  }
  assert.equal(
    (await app.inject({ url: entry, headers: { host: 'other.example' } })).statusCode,
    403,
  );
  const login = (source: string) =>
    app.inject({
      method: 'POST',
      url: entry,
      headers: { ...headers, origin: source },
      payload: { email, password },
    });
  assert.equal((await login('https://other.example')).statusCode, 403);
  const session = await login(origin);
  assert.equal(session.statusCode, 200);
  assert.match(
    String(session.headers['set-cookie']),
    /^__Host-rplab=.*HttpOnly; SameSite=Strict; Max-Age=3600; Secure/,
  );
  const authenticated = { ...headers, cookie: String(session.headers['set-cookie']).split(';')[0] };
  const content = () => app.inject({ url: '/api/content', headers: authenticated });
  assert.equal((await content()).statusCode, 200);
  const logout = await app.inject({ method: 'POST', url: '/api/logout', headers: authenticated });
  assert.equal(logout.statusCode, 200);
  assert.equal((await content()).statusCode, 401);
});
