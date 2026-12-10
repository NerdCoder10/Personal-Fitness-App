// Responsive SVG line chart with a crosshair tooltip, phase bands, and
// keyboard support. One y-axis only; pass separate charts for different units.

import { h, s, clear } from './dom.js';

function niceStep(range, target) {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
  return step * mag;
}

function ticks(min, max, target) {
  if (min === max) { min -= 1; max += 1; }
  const step = niceStep(max - min, target);
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const out = [];
  for (let v = start; v <= end + step / 2; v += step) out.push(Number(v.toFixed(10)));
  return { ticks: out, min: start, max: end };
}

/**
 * @param {HTMLElement} container
 * @param {object} o  { series, xFormat, yFormat, xTitle, yTitle, bands, height, label, tooltipTitle, yPad }
 */
export function lineChart(container, o) {
  container.classList.add('chart');
  const render = () => draw(container, o);
  render();
  if (container._ro) container._ro.disconnect();
  if ('ResizeObserver' in window) {
    let last = container.clientWidth;
    container._ro = new ResizeObserver(() => {
      if (Math.abs(container.clientWidth - last) > 4) { last = container.clientWidth; render(); }
    });
    container._ro.observe(container);
  }
}

function draw(container, o) {
  clear(container);
  const W = Math.max(300, container.clientWidth || 600);
  const H = o.height ?? (W < 500 ? 230 : 280);
  const m = { t: 14, r: 16, b: 34, l: 48 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const series = o.series.filter((x) => x.points && x.points.length);
  if (!series.length) { container.appendChild(h('p', { class: 'muted' }, 'No data yet.')); return; }

  const xs = series.flatMap((x) => x.points.map((p) => p.x));
  const ys = series.flatMap((x) => x.points.map((p) => p.y)).filter((v) => Number.isFinite(v));
  let xMin = Math.min(...xs), xMax = Math.max(...xs);
  if (xMin === xMax) xMax = xMin + 1;
  let yMin = Math.min(...ys), yMax = Math.max(...ys);
  const pad = (yMax - yMin) * (o.yPad ?? 0.08) || 1;
  const yt = ticks(yMin - pad, yMax + pad, H < 250 ? 4 : 5);
  yMin = yt.min; yMax = yt.max;
  const xt = ticks(xMin, xMax, W < 500 ? 4 : 8);

  const X = (v) => m.l + (v - xMin) / (xMax - xMin) * iw;
  const Y = (v) => m.t + (1 - (v - yMin) / (yMax - yMin)) * ih;

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.label || 'Chart' });

  // Phase bands (alternate shading) with labels.
  if (o.bands) {
    const g = s('g', null);
    o.bands.forEach((b, i) => {
      const x0 = X(Math.max(xMin, b.x0)), x1 = X(Math.min(xMax, b.x1));
      if (x1 - x0 < 1) return;
      if (i % 2 === 0) g.appendChild(s('rect', { class: 'band', x: x0, y: m.t, width: x1 - x0, height: ih }));
      if (x1 - x0 > 46 && b.label) g.appendChild(s('text', { class: 'band-label', x: x0 + 4, y: m.t + 11 }, b.label));
    });
    svg.appendChild(g);
  }

  const grid = s('g', { class: 'grid' });
  for (const t of yt.ticks) {
    grid.appendChild(s('line', { x1: m.l, x2: m.l + iw, y1: Y(t), y2: Y(t) }));
    grid.appendChild(s('text', { x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end', class: 'num' }, o.yFormat ? o.yFormat(t) : t));
  }
  svg.appendChild(grid);
  svg.appendChild(s('line', { class: 'axis', x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih }));
  for (const t of xt.ticks) {
    if (t < xMin || t > xMax) continue;
    svg.appendChild(s('text', { x: X(t), y: m.t + ih + 16, 'text-anchor': 'middle', class: 'num' }, o.xFormat ? o.xFormat(t) : t));
  }
  if (o.xTitle) svg.appendChild(s('text', { x: m.l + iw, y: H - 2, 'text-anchor': 'end' }, o.xTitle));
  if (o.yTitle) svg.appendChild(s('text', { x: 4, y: m.t - 2 }, o.yTitle));

  for (const sr of series) {
    const d = sr.points.filter((p) => Number.isFinite(p.y)).map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    svg.appendChild(s('path', {
      class: 'series', d, stroke: sr.color,
      'stroke-dasharray': sr.dash ? '6 5' : null,
      'stroke-width': sr.width ?? 2,
      opacity: sr.faded ? 0.55 : null,
    }));
    if (sr.dots) {
      for (const p of sr.points) svg.appendChild(s('circle', { cx: X(p.x), cy: Y(p.y), r: 3.5, fill: sr.color, stroke: 'var(--surface)', 'stroke-width': 2 }));
    }
  }

  // Crosshair + tooltip.
  const cross = s('line', { class: 'crosshair', x1: 0, x2: 0, y1: m.t, y2: m.t + ih, visibility: 'hidden' });
  const dotsG = s('g', null);
  svg.appendChild(cross);
  svg.appendChild(dotsG);
  const hit = s('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' });
  svg.appendChild(hit);
  container.appendChild(svg);

  const tip = h('div', { class: 'tooltip', hidden: true });
  container.appendChild(tip);

  const allX = [...new Set(xs)].sort((a, b) => a - b);
  let idx = -1;

  const nearest = (pts, x) => {
    let best = null, bd = Infinity;
    for (const p of pts) { const dd = Math.abs(p.x - x); if (dd < bd) { bd = dd; best = p; } }
    return best;
  };

  const show = (x) => {
    const px = X(x);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    clear(dotsG); clear(tip);
    tip.appendChild(h('div', { class: 't' }, o.tooltipTitle ? o.tooltipTitle(x) : (o.xFormat ? o.xFormat(x) : x)));
    for (const sr of series) {
      const p = nearest(sr.points, x);
      if (!p || Math.abs(p.x - x) > (xMax - xMin) * 0.03 + 0.5) continue;
      dotsG.appendChild(s('circle', { cx: X(p.x), cy: Y(p.y), r: 4.5, fill: sr.color, stroke: 'var(--surface)', 'stroke-width': 2 }));
      tip.appendChild(h('div', { class: 'row' },
        h('i', { class: 'key', style: { background: sr.color } }),
        h('b', null, o.yFormat ? o.yFormat(p.y, true) : p.y.toFixed(1)),
        h('span', null, sr.name),
        p.note ? h('span', null, ` · ${p.note}`) : null));
    }
    tip.hidden = false;
    const rect = container.getBoundingClientRect();
    const scale = rect.width / W;
    let left = px * scale + 12;
    if (left + tip.offsetWidth > rect.width) left = px * scale - tip.offsetWidth - 12;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${m.t * scale}px`;
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); clear(dotsG); tip.hidden = true; };

  const onMove = (ev) => {
    const rect = svg.getBoundingClientRect();
    const scale = W / rect.width;
    const px = (ev.clientX - rect.left) * scale;
    const x = xMin + (px - m.l) / iw * (xMax - xMin);
    const n = nearest(allX.map((v) => ({ x: v })), x);
    idx = allX.indexOf(n.x);
    show(n.x);
  };
  hit.addEventListener('pointermove', onMove);
  hit.addEventListener('pointerdown', onMove);
  hit.addEventListener('pointerleave', hide);

  container.tabIndex = 0;
  container.setAttribute('aria-label', `${o.label || 'Chart'}. Use left and right arrow keys to read values.`);
  container.onkeydown = (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    ev.preventDefault();
    idx = idx < 0 ? 0 : Math.max(0, Math.min(allX.length - 1, idx + (ev.key === 'ArrowRight' ? 1 : -1)));
    show(allX[idx]);
  };
  container.onblur = hide;
}

/** Legend row; items {name, color, kind: 'line'|'dash'|'box'}. */
export function legend(items) {
  return h('div', { class: 'legend' }, items.map((it) => h('span', null,
    h('i', { class: it.kind === 'dash' ? 'dash' : it.kind === 'box' ? '' : 'line', style: it.kind === 'dash' ? { color: it.color } : { background: it.color } }),
    it.name)));
}
