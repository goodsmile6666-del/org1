export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export const number = n => n == null ? '—' : Number(n).toLocaleString('ko-KR');
export const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
export const option = (value, label, selected) => '<option value="' + esc(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + esc(label) + '</option>';
export const button = (action, label, style='secondary', glyph='') => '<button type="button" class="btn ' + style + '" data-action="' + action + '">' + (glyph ? icon(glyph) : '') + esc(label) + '</button>';
export const empty = message => '<div class="empty">' + esc(message) + '</div>';
export const stages = r => [...(r.reviews || [])].sort((a,b) => a.round-b.round);
export const roundLabel = n => Number(n) === 2 ? '재검토(2차)' : n + '차 검토';
export const statusText = r => r.reviews?.length ? roundLabel(stages(r).at(-1).round) : '검토 대기';

let toastTimer;
export function toast(message) {
  const host = document.querySelector('#toast');
  clearTimeout(toastTimer); host.textContent = message;
  toastTimer = setTimeout(() => { host.textContent = ''; }, 5500);
}
export function modal(title, body, footer='') {
  const el = document.querySelector('#modal');
  el.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + esc(title) + '</h2><button type="button" class="btn ghost" data-action="close" aria-label="닫기">' + icon('close') + '</button></header>' + body + footer;
  el.setAttribute('aria-labelledby','dialog-title');
  if (!el.open) el.showModal();
  el.scrollTop = 0;
  return el;
}
export function errorMessage(error) {
  return error?.message || String(error);
}
