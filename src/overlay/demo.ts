import type { WinRect } from '../engine/surfaces';

/**
 * Browser-only preview: paints a fake desktop with draggable "windows" so pet behaviour
 * (standing on windows, click-through regions, menus) can be tried without the Tauri shell.
 */
export function setupDemo(): () => WinRect[] {
  document.body.classList.add('demo');
  const specs = [
    { title: 'Notes.txt', x: 0.12, y: 0.35, w: 0.3, h: 0.35 },
    { title: 'Browser', x: 0.5, y: 0.2, w: 0.38, h: 0.5 },
  ];
  const els: HTMLElement[] = [];
  specs.forEach((s, i) => {
    const el = document.createElement('div');
    el.className = 'demo-window';
    el.dataset.id = String(i + 1);
    el.style.left = `${s.x * innerWidth}px`;
    el.style.top = `${s.y * innerHeight}px`;
    el.style.width = `${s.w * innerWidth}px`;
    el.style.height = `${s.h * innerHeight}px`;
    el.innerHTML = `<div class="demo-title">${s.title}</div>`;
    document.body.appendChild(el);
    els.push(el);

    const title = el.querySelector<HTMLElement>('.demo-title')!;
    title.addEventListener('pointerdown', (e) => {
      const ox = e.clientX - el.offsetLeft;
      const oy = e.clientY - el.offsetTop;
      title.setPointerCapture(e.pointerId);
      els.forEach((o) => (o.style.zIndex = o === el ? '2' : '1'));
      const move = (ev: PointerEvent) => {
        el.style.left = `${ev.clientX - ox}px`;
        el.style.top = `${ev.clientY - oy}px`;
      };
      const up = () => {
        title.removeEventListener('pointermove', move);
        title.removeEventListener('pointerup', up);
      };
      title.addEventListener('pointermove', move);
      title.addEventListener('pointerup', up);
    });
  });

  return () =>
    [...els]
      .sort((a, b) => Number(b.style.zIndex || 1) - Number(a.style.zIndex || 1))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { id: Number(el.dataset.id), x: r.left, y: r.top, width: r.width, height: r.height };
      });
}
