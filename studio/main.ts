import { load } from './documents';
async function start() {
  await load();
  await import('./router');
}
start().catch((e) => {
  document.getElementById('studio')!.textContent = e.message;
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
