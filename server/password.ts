import { randomBytes } from 'node:crypto';
import { derive } from './derive.ts';
if (process.stdin.isTTY) throw Error('표준 입력으로 비밀번호를 전달하세요.');
let text = '';
for await (const chunk of process.stdin) text += chunk;
text = text.replace(/\r?\n$/, '');
if (text.length < 16 || text.length > 256) throw Error('16~256자로 입력하세요.');
const salt = randomBytes(16).toString('hex');
console.log(salt + ':' + (await derive(text, salt)).toString('hex'));
