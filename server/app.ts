import Fastify from 'fastify';

import { readFileSync } from 'node:fs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { z } from 'zod';
import { Failure, asset, id, validate } from './validation.ts';
import type { Store } from './repository.ts';
import { derive } from './derive.ts';
export { derive };
export type Config = {
  db: DatabaseSync;
  store: Store;
  origin: string;
  entry: string;
  email: string;
  hash: string;
  live: boolean;
};
const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const limited = z.object({ email: z.string().max(254), password: z.string().max(256) });
const edit = z.strictObject({
  key: id,
  version: z.string().regex(/^[a-f0-9]{40,64}$/),
  value: z.record(z.string(), z.unknown()).nullable(),
});
export function server({ db, store, origin, entry, email, hash, live }: Config) {
  const url = new URL(origin);
  const secure = url.protocol === 'https:';
  if (
    origin !== url.origin ||
    (!secure && (origin !== 'http://127.0.0.1:' + url.port || live)) ||
    !/^\/(?:studio\/[a-z0-9-]{6,80}|admin-[a-f0-9]{36})$/.test(entry) ||
    !z.email().safeParse(email).success ||
    !/^([a-f0-9]{32}):([a-f0-9]{128})$/.test(hash)
  )
    throw Error('관리자 환경 설정 오류');
  const cookie = secure ? '__Host-rplab' : 'rplab-local';
  if (live && entry === '/studio/rp-7k42') throw Error('운영 전용 STUDIO_ENTRY 설정이 필요합니다.');
  const sessions = new Map<string, number>();
  const app = Fastify({
    logger: false,
    bodyLimit: 128 * 1024,
    requestTimeout: 30000,
    connectionTimeout: 30000,
  });
  db.exec(
    'CREATE TABLE IF NOT EXISTS media (path TEXT PRIMARY KEY, bytes BLOB, created INTEGER, published INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS audit (version TEXT PRIMARY KEY, entry TEXT, created INTEGER)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS revisions (version TEXT PRIMARY KEY, previous TEXT NOT NULL)',
  );
  let attempts: number[] = [],
    checking = false,
    busy = false;
  const session = (header = '') =>
    digest(
      header
        .split(/;\s*/)
        .find((c) => c.startsWith(cookie + '='))
        ?.slice(cookie.length + 1) ?? '',
    );
  const setCookie = (token: string, age: number) =>
    cookie +
    '=' +
    token +
    '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    age +
    (secure ? '; Secure' : '');
  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy':
        "default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-src https://www.google.com; connect-src 'self'; form-action 'self'; frame-ancestors 'none'",
    });
    if (req.headers.host !== url.host) throw new Failure('잘못된 호스트', 403);
    if (req.method === 'POST' && (req.headers.origin !== origin || req.headers['x-studio'] !== '1'))
      throw new Failure('잘못된 요청', 403);
    if (req.routeOptions.url === '/healthz') return;
    if ([entry, entry + '/login.js', entry + '/hero.webp'].includes(req.routeOptions.url ?? ''))
      return;
    if ((sessions.get(session(req.headers.cookie)) ?? 0) <= Date.now())
      throw new Failure('다시 로그인하세요.', 401);
  });
  app.setErrorHandler((err: Error & { statusCode?: number }, _, reply) => {
    const code =
      err instanceof Failure
        ? err.status
        : err instanceof z.ZodError
          ? 400
          : (err.statusCode ?? 500);
    reply.code(code).send({
      error:
        err instanceof Failure
          ? err.message
          : code === 413
            ? '파일이 너무 큽니다.'
            : code >= 500
              ? '요청을 처리하지 못했습니다. 새로고침 후 게시 상태를 확인하세요.'
              : '입력값을 확인하세요.',
    });
  });
  app.get('/healthz', async () => 'ok');
  app.get(entry + '/hero.webp', async (_, reply) =>
    reply.type('image/webp').send(readFileSync('public/images/home/hero-robot.webp')),
  );
  app.get(entry + '/login.js', async (_, reply) =>
    reply.type('application/javascript').send(readFileSync('studio/login.js')),
  );
  app.get(entry, async (_, reply) =>
    reply
      .type('text/html')
      .send(readFileSync('studio/login.html', 'utf8').replaceAll('ENTRY', entry)),
  );
  app.post(entry, { bodyLimit: 2048 }, async (req, reply) => {
    attempts = attempts.filter((t) => t > Date.now() - 60000);
    if (checking || attempts.length >= 6) throw new Failure('잠시 후 다시 시도하세요.', 429);
    attempts.push(Date.now());
    const form = limited.parse(req.body);
    checking = true;
    try {
      const [salt, expected] = hash.split(':');
      if (
        !timingSafeEqual(await derive(form.password, salt), Buffer.from(expected, 'hex')) ||
        form.email !== email
      )
        throw new Failure('로그인 정보를 확인하세요.', 401);
      const token = randomBytes(32).toString('hex');
      sessions.delete(session(req.headers.cookie));
      for (const [key, expiry] of sessions) if (expiry < Date.now()) sessions.delete(key);
      sessions.set(digest(token), Date.now() + 3600000);
      reply.header('Set-Cookie', setCookie(token, 3600));
      return { ok: true };
    } finally {
      checking = false;
    }
  });
  app.post('/api/logout', async (req, reply) => {
    sessions.delete(session(req.headers.cookie));
    reply.header('Set-Cookie', setCookie('', 0));
    return { ok: true };
  });
  app.get('/api/content', async () => {
    const { docs, version } = await store.read();
    const last = db
      .prepare(
        'SELECT audit.*,revisions.previous FROM audit LEFT JOIN revisions USING(version) ORDER BY created DESC LIMIT 1',
      )
      .get();
    return { docs, version, live, entry, last };
  });
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: 8 * 1024 * 1024 },
    (_, buf, done) => done(null, buf),
  );
  const hasLegacyDrafts = db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='drafts'")
    .get();
  const cleanUploads = db.prepare(
    'DELETE FROM media WHERE published=0 AND created<?' +
      (hasLegacyDrafts
        ? ' AND NOT EXISTS (SELECT 1 FROM drafts WHERE instr(drafts.body,media.path)>0)'
        : ''),
  );
  app.post('/api/image', { bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const bytes = req.body;
    if (
      !Buffer.isBuffer(bytes) ||
      !(
        bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
        bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
        (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
      )
    )
      throw new Failure('JPG, PNG, WebP만 등록할 수 있습니다.');
    if (busy) throw new Failure('처리 중입니다.', 409);
    busy = true;
    try {
      const image = sharp(bytes, { limitInputPixels: 24000000, failOn: 'warning' });
      const meta = await image.metadata();
      if (!['png', 'jpeg', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1) throw Error();
      const data = await image
        .rotate()
        .resize(2880, 1800, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 86 })
        .toBuffer();
      if (data.length > 2500000) throw Error();
      const path = '/images/uploads/' + digest(data) + '.webp';
      cleanUploads.run(Date.now() - 7 * 86400000);
      if (
        Number(db.prepare('SELECT sum(length(bytes)) as n FROM media WHERE published=0').get()?.n) >
        100000000
      )
        throw new Failure('임시 이미지 한도 초과');
      db.prepare('INSERT OR IGNORE INTO media(path,bytes,created) VALUES (?,?,?)').run(
        path,
        data,
        Date.now(),
      );
      return { path };
    } catch (e) {
      if (e instanceof Failure) throw e;
      throw new Failure('이미지 크기 또는 형식을 확인하세요.');
    } finally {
      busy = false;
    }
  });
  app.post('/api/validate', async (req) => {
    const { key, value } = edit.parse(req.body);
    const { docs } = await store.read();
    validate(key, value, docs);
    return { ok: true };
  });
  app.post('/api/publish', async (req) => {
    const input = edit.parse(req.body);
    if (busy) throw new Failure('다른 작업 처리 중입니다.', 409);
    busy = true;
    try {
      const { docs, version, images } = await store.read();
      if (input.version !== version)
        throw new Failure('콘텐츠가 변경되었습니다. 최신 내용을 다시 확인하세요.', 409);
      const { key, value } = input;
      if (value === null && (key.startsWith('settings/') || !docs[key]))
        throw new Failure('삭제할 수 없습니다.');
      const files = new Map<string, Buffer>();
      if (value)
        for (const src of validate(key, value, docs)) {
          if (images.has(src)) continue;
          const row = db.prepare('SELECT bytes FROM media WHERE path=?').get(src);
          if (!row) throw new Failure('사진을 다시 등록하세요.');
          files.set(src, Buffer.from(row.bytes as Uint8Array));
        }
      if ([...files.values()].reduce((n, b) => n + b.length, 0) > 6000000)
        throw new Failure('사진을 나누어 게시하세요.');
      const oid = await store.save({ key, value, files, version });
      db.prepare('INSERT OR REPLACE INTO audit VALUES (?,?,?)').run(oid, key, Date.now());
      if (docs[key])
        db.prepare('INSERT OR REPLACE INTO revisions VALUES (?,?)').run(
          oid,
          JSON.stringify(docs[key]),
        );
      else db.prepare('DELETE FROM revisions WHERE version=?').run(oid);
      db.exec(
        'DELETE FROM revisions WHERE version NOT IN (SELECT version FROM audit ORDER BY created DESC LIMIT 30)',
      );
      for (const path of files.keys())
        db.prepare('UPDATE media SET published=1 WHERE path=?').run(path);
      return { version: oid };
    } finally {
      busy = false;
    }
  });
  app.get('/api/status', async () => {
    const row = db.prepare('SELECT version FROM audit ORDER BY created DESC LIMIT 1').get();
    return { state: row ? await store.status(String(row.version)) : '' };
  });
  app.get('/assets/*', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (!/^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(path)) throw new Failure('잘못된 파일', 404);
    return reply
      .type(path.endsWith('.css') ? 'text/css' : 'application/javascript')
      .send(readFileSync('dist/studio' + path));
  });
  app.get('/images/*', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (!asset.test(path)) throw new Failure('사진 없음', 404);
    const row = db.prepare('SELECT bytes FROM media WHERE path=?').get(path);
    const bytes = row
      ? Buffer.from(row.bytes as Uint8Array)
      : live
        ? await store.image(path)
        : readFileSync('public' + path);
    if (!bytes) throw new Failure('사진 없음', 404);
    return reply
      .type('image/' + (path.split('.').pop() === 'jpg' ? 'jpeg' : path.split('.').pop()))
      .send(bytes);
  });
  app.get('/*', async (req, reply) => {
    if (
      !/^\/(?:en\/?)?(?:(?:people(?:\/[a-z0-9-]+)?|outputs|contact|news|research)\/?)?$/.test(
        req.url.split('?')[0],
      )
    )
      throw new Failure('페이지 없음', 404);
    return reply.type('text/html').send(readFileSync('dist/studio/index.html'));
  });
  return app;
}
