const form = document.querySelector('form');
form.onsubmit = async (event) => {
  event.preventDefault();
  const btn = form.querySelector('button');
  btn.disabled = true;
  try {
    const r = await fetch(location.pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    if (r.ok) location.replace('/');
    else form.querySelector('output').textContent = (await r.json()).error;
  } catch {
    form.querySelector('output').textContent = '서버에 연결할 수 없습니다.';
  } finally {
    btn.disabled = false;
  }
};
