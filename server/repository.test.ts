import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remoteStore } from './repository.ts';

test('콘텐츠를 묶어 읽고 변경된 파일만 갱신한다', async () => {
  let version = 'first';
  let truncated = false;
  const batches: string[][] = [];
  let trees = 0;
  const repo = remoteStore(async <T>(path: string, body?: unknown) => {
    if (path.endsWith('/commits/main')) return { sha: version } as T;
    if (path.includes('/git/trees/')) {
      trees++;
      const file = (path: string, sha: string) => ({ path, sha, mode: '100644' });
      return {
        truncated: false,
        tree: [
          file('app/content/settings/hero.json', version),
          file('app/content/settings/contact.json', 'contact'),
          file('app/content/private.json', 'ignore'),
          ...(version === 'first'
            ? [
                file('app/content/news/example.json', 'news'),
                file('public/images/news/example.webp', 'photo'),
              ]
            : []),
        ],
      } as T;
    }
    assert.equal(path, '/graphql');
    const { query } = body as { query: string };
    const matches = [...query.matchAll(/(doc\d+):object\(oid:"([^"]+)"\)/g)];
    batches.push(matches.map((m) => m[2]));
    const repository = Object.fromEntries(
      matches.map(([, alias, id]) => [
        alias,
        { text: JSON.stringify({ id }), isTruncated: truncated },
      ]),
    );
    return { data: { repository } } as T;
  });
  const first = await repo.read();
  assert.deepEqual(first.docs['settings/hero'], { id: 'first' });
  assert.equal(await repo.read(), first);
  assert.equal(trees, 1);
  assert.deepEqual(batches, [['first', 'contact', 'news']]);
  version = 'second';
  truncated = true;
  await assert.rejects(repo.read(), /모두 읽지 못했습니다/);
  truncated = false;
  const next = await repo.read();
  assert.deepEqual(batches.slice(1), [['second'], ['second']]);
  assert.deepEqual(next.docs, {
    'settings/hero': { id: 'second' },
    'settings/contact': { id: 'contact' },
  });
  assert.equal(next.images.size, 0);
  assert.equal(await repo.image('/images/news/example.webp'), undefined);
});
