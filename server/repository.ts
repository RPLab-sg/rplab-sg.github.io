import { createAppAuth } from '@octokit/auth-app';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { Failure, asset, keyPattern, type Documents } from './validation.ts';
export type Snapshot = { version: string; docs: Documents; images: Set<string> };
export type Change = { key: string; value: unknown; files: Map<string, Buffer>; version: string };
export interface Store {
  read(): Promise<Snapshot>;
  save(change: Change): Promise<string>;
  status(version: string): Promise<string>;
  image(src: string): Promise<Buffer | undefined>;
}
const readable = (k: string) => keyPattern.test(k) || /^(schools|departments)\/[a-z0-9-]+$/.test(k);
export function localStore(db: DatabaseSync): Store {
  db.exec('CREATE TABLE IF NOT EXISTS sandbox (id TEXT PRIMARY KEY, body TEXT)');
  async function read() {
    const docs: Documents = {};
    for (const folder of ['news', 'members', 'outputs', 'settings', 'schools', 'departments']) {
      for (const name of readdirSync('app/content/' + folder).sort()) {
        const key = folder + '/' + name.replace(/\.json$/, '');
        if (readable(key) && name.endsWith('.json'))
          docs[key] = JSON.parse(readFileSync('app/content/' + key + '.json', 'utf8'));
      }
    }
    for (const row of db.prepare('SELECT * FROM sandbox').all()) {
      if (row.body === null) delete docs[String(row.id)];
      else docs[String(row.id)] = JSON.parse(String(row.body));
    }
    const images = new Set(
      readdirSync('public/images', { recursive: true, encoding: 'utf8' }).map(
        (f) => '/images/' + f,
      ),
    );
    return {
      docs,
      images,
      version: createHash('sha256').update(JSON.stringify(docs)).digest('hex'),
    };
  }
  return {
    read,
    async save(c) {
      if ((await read()).version !== c.version)
        throw new Failure('새로고침 후 다시 시도하세요.', 409);
      db.prepare('INSERT OR REPLACE INTO sandbox VALUES (?,?)').run(
        c.key,
        c.value === null ? null : JSON.stringify(c.value),
      );
      return (await read()).version;
    },
    async status() {
      return '로컬 미리보기만 변경됨';
    },
    async image() {
      return undefined;
    },
  };
}
const repo = 'RPLab-sg/rplab-sg.github.io';
const prefix = '/repos/' + repo;
type RequestGitHub = <T>(path: string, body?: unknown) => Promise<T>;
export function githubStore(env: NodeJS.ProcessEnv): Store {
  const auth = createAppAuth({
    appId: env.APP_ID!,
    installationId: env.INSTALLATION_ID!,
    privateKey: readFileSync(env.APP_KEY_FILE!, 'utf8'),
  });
  async function request<T>(path: string, body?: unknown): Promise<T> {
    const { token } = await auth({ type: 'installation' });
    const res = await fetch('https://api.github.com' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw new Failure('GitHub 연결 실패 (' + res.status + ')', 502);
    return (await res.json()) as T;
  }
  return remoteStore(request);
}
export function remoteStore(request: RequestGitHub): Store {
  let cache: Snapshot | undefined;
  let blobs = new Map<string, string>();
  let documents = new Map<string, unknown>();
  async function readDocuments(ids: Set<string>) {
    const next = new Map<string, unknown>();
    const missing: string[] = [];
    for (const sha of ids) {
      if (documents.has(sha)) next.set(sha, documents.get(sha));
      else missing.push(sha);
    }
    for (let start = 0; start < missing.length; start += 50) {
      const batch = missing.slice(start, start + 50);
      const fields = batch.map(
        (sha, i) =>
          'doc' + i + ':object(oid:' + JSON.stringify(sha) + '){... on Blob {text isTruncated}}',
      );
      const [owner, name] = repo.split('/');
      const result = await request<{
        data?: {
          repository?: Record<string, { text: string | null; isTruncated: boolean } | null>;
        };
        errors?: unknown;
      }>('/graphql', {
        query:
          'query Content($owner:String!,$name:String!){repository(owner:$owner,name:$name){' +
          fields.join(' ') +
          '}}',
        variables: { owner, name },
      });
      for (const [i, sha] of batch.entries()) {
        const file = result.data?.repository?.['doc' + i];
        if (result.errors || !file?.text || file.isTruncated)
          throw new Failure('GitHub 콘텐츠를 모두 읽지 못했습니다.', 502);
        next.set(sha, JSON.parse(file.text));
      }
    }
    return next;
  }
  const blob = async (sha: string) =>
    Buffer.from(
      (await request<{ content: string }>(prefix + '/git/blobs/' + sha)).content,
      'base64',
    );
  async function read() {
    const { sha } = await request<{ sha: string }>(prefix + '/commits/main');
    if (cache?.version === sha) return cache;
    const data = await request<{
      tree: { path: string; sha: string; mode: string }[];
      truncated: boolean;
    }>(prefix + '/git/trees/' + sha + '?recursive=1');
    if (data.truncated) throw new Failure('저장소 전체를 읽지 못했습니다.');
    const paths = new Map<string, string>();
    const nextBlobs = new Map<string, string>();
    for (const file of data.tree) {
      if (file.mode !== '100644') continue;
      const src = file.path.slice(6);
      if (file.path.startsWith('public/') && asset.test(src)) {
        nextBlobs.set(src, file.sha);
      }
      const key = file.path.match(/^app\/content\/(.+)\.json$/)?.[1];
      if (key && readable(key)) paths.set(key, file.sha);
    }
    const next = await readDocuments(new Set(paths.values()));
    const docs: Documents = {};
    for (const [key, id] of paths) docs[key] = next.get(id);
    if (!docs['settings/hero'] || !docs['settings/contact'])
      throw new Failure('main 콘텐츠 이전이 필요합니다.');
    documents = next;
    blobs = nextBlobs;
    cache = { docs, version: sha, images: new Set(blobs.keys()) };
    return cache;
  }
  return {
    read,
    async image(src) {
      const sha = blobs.get(src);
      return sha ? blob(sha) : undefined;
    },
    async save({ version, key, value, files }) {
      if (
        !keyPattern.test(key) ||
        [...files.keys()].some((src) => !/^\/images\/uploads\/[0-9a-f]{64}\.webp$/.test(src))
      )
        throw new Failure('허용되지 않은 파일입니다.');
      const path = 'app/content/' + key + '.json';
      const additions = Array.from(files, ([src, buf]) => ({
        path: 'public' + src,
        contents: buf.toString('base64'),
      }));
      if (value !== null)
        additions.push({
          path,
          contents: Buffer.from(JSON.stringify(value, null, 2) + '\n').toString('base64'),
        });
      const query =
        'mutation Publish($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input:$input) { commit { oid } } }';
      const input = {
        branch: { repositoryNameWithOwner: repo, branchName: 'main' },
        expectedHeadOid: version,
        message: { headline: '[CMS] ' + key + (value === null ? ' 삭제' : ' 업데이트') },
        fileChanges: { additions, deletions: value === null ? [{ path }] : [] },
      };
      const result = await request<{
        data?: { createCommitOnBranch?: { commit: { oid: string } } };
        errors?: unknown;
      }>('/graphql', { query, variables: { input } });
      const oid = result.data?.createCommitOnBranch?.commit.oid;
      if (!oid || result.errors)
        throw new Failure('게시를 확인하지 못했습니다. 최신 변경과 저장소 권한을 확인하세요.', 409);
      cache = undefined;
      return oid;
    },
    async status(version) {
      const getRun = async (sha: string) =>
        (
          await request<{ workflow_runs: { conclusion: string | null }[] }>(
            prefix + '/actions/workflows/deploy.yml/runs?head_sha=' + sha,
          )
        ).workflow_runs[0];
      const run = await getRun(version);
      if (run?.conclusion === 'cancelled') {
        const head = (await read()).version;
        if (head !== version && (await getRun(head))?.conclusion === 'success')
          return '최신 버전 배포 완료';
        return '배포가 취소되었습니다. 최신 배포를 확인하세요.';
      }
      return !run?.conclusion
        ? '배포 중'
        : run.conclusion === 'success'
          ? '배포 완료'
          : '배포에 실패했습니다. GitHub Actions를 확인하세요.';
    },
  };
}
