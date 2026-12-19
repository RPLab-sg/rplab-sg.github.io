import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { server } from './app.ts';
import { localStore, githubStore } from './repository.ts';
process.umask(0o077);
const env = process.env;
const live = env.STUDIO_PUBLISH === 'github-main';
const root = join(homedir(), '.rplab-studio', live ? 'github' : 'sandbox');
mkdirSync(root, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(root, 'data.sqlite'));
const port = Number(env.STUDIO_PORT ?? 4180);
const origin = env.STUDIO_ORIGIN ?? 'http://127.0.0.1:' + port;
const entry = env.STUDIO_ENTRY ?? '/studio/rp-7k42';
const store = live ? githubStore(env) : localStore(db);
const app = server({
  db,
  store,
  live,
  origin,
  entry,
  email: env.STUDIO_EMAIL ?? '',
  hash: env.STUDIO_HASH ?? '',
});
const host = env.STUDIO_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1';
await app.listen({ host, port });
console.log(
  live ? 'GitHub main 게시 활성화' : '로컬 샌드박스 (GitHub 쓰기 없음)',
  origin.startsWith('https://') ? origin : origin + entry,
);
