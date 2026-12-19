import { scrypt } from 'node:crypto';

export function derive(password: string, salt: string) {
  return new Promise<Buffer>((ok, fail) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, hash) =>
      err ? fail(err) : ok(hash),
    ),
  );
}
