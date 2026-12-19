import { get } from 'node:http';

const origin = new URL(process.env.STUDIO_ORIGIN!);
const request = get(
  {
    hostname: '127.0.0.1',
    port: 4180,
    path: process.env.STUDIO_ENTRY!,
    headers: { Host: origin.host },
    timeout: 3000,
  },
  (response) => {
    let body = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => (body += chunk));
    response.on('end', () => {
      process.exitCode = response.statusCode === 200 && body.includes('name="password"') ? 0 : 1;
    });
  },
);
request.on('timeout', () => request.destroy());
request.on('error', () => {
  process.exitCode = 1;
});
