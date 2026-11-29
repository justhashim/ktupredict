// Remember the scheme a student picked, and mark it on later visits. Storage can throw (private mode), so every access is guarded.
const KEY = 'ktupredict-scheme';

const read = (): string | null => {
  try { return window.localStorage.getItem(KEY); } catch { return null; }
};
const write = (v: string): void => {
  try { window.localStorage.setItem(KEY, v); } catch { /* storage unavailable: nothing to remember */ }
};

const last = read();
document.querySelectorAll<HTMLElement>('[data-scheme]').forEach((el) => {
  const id = el.dataset.scheme ?? '';
  if (id === last) el.setAttribute('data-last', '');
  el.addEventListener('click', () => write(id));
});
document.querySelectorAll<HTMLInputElement>('input[name="scheme"]').forEach((r) => {
  if (last && r.value === last) r.checked = true;
  r.addEventListener('change', () => { if (r.checked) write(r.value); });
});
