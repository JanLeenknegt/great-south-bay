// The wind panel, once as HTML for the screen and once on a canvas for the saved picture.
// Both draw from the same model, so the picture matches what was on screen.

import { STRIP_START, STRIP_COLS } from './lib/plan.js';

const H = 110, PAD_L = 38, PAD_R = 10;
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const ICON = {
  wind: ['M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2'],
  dir: ['M3 11L22 2L13 21L11 13Z'],
  rain: ['M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z'],
  temp: ['M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z'],
  tide: ['M2 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0', 'M2 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0'],
  hour: ['M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0', 'M12 7V12L15 14'],
  ferry: ['M3 16l2 4h14l2-4z', 'M6 16V10h12v6', 'M10 10V6h4v4'],
};
const ROWS = [['dir', 'Wind direction', 3], ['rain', 'Rain', 24], ['temp', 'Temperature', 44], ['tide', 'Tide', 65], ['hour', 'Hour of day', 85], ['ferry', 'Ferry departures', 105]];
const ARROW = 'M7 2L7 17M2.5 6.5L7 2L11.5 6.5';
const FONT = 'Inter, system-ui, sans-serif';
const TEAL = '#0B5F69';   // every icon, arrow and rain dot, the same as the ferry times

/**
 * wx: windDay() result or null; tides: tideCols() result; going/back: ferry options for the arrows.
 * W is the inner width of the panel (338 on a 390px phone).
 */
export function panelModel({ wx, tides, going, back, W }) {
  const step = (W - PAD_L - PAD_R) / (STRIP_COLS - 1);
  const out = new Set(going.map((o) => o.col)), home = new Set(back.map((o) => o.col));
  let y = null;
  if (wx) {
    const top = Math.max(...wx.gust, 17) + 3;   // keeps the 10 and 20 lines in view on calm days
    // On light-wind days lift the zero line just enough for the numbers under the curve to fit.
    for (let base = 0; base <= 20; base++) {
      y = (v) => H - base - v * ((H - 7 - base) / top);
      if (wx.wind.every((v, i) => i % 4 || Math.round(y(v) + 5) + 15 <= H)) break;
    }
  }
  const line = (vals) => vals.map((v, i) => [PAD_L + (i / 4) * step, y(v)]);
  return {
    W, x2: W - PAD_R,
    grid: y ? [10, 20].map((v) => [v, y(v)]) : [],
    wind: y ? line(wx.wind) : [], gust: y ? line(wx.gust) : [],
    cols: Array.from({ length: STRIP_COLS }, (_, c) => {
      const h = STRIP_START + c, w = wx?.wind[c * 4], g = wx?.gust[c * 4], k = wx?.cols[c];
      return {
        x: PAD_L + c * step,
        label: `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`,
        wind: y ? { text: String(Math.round(w)), top: Math.round(y(w) + 5) } : null,
        gust: y ? { text: String(Math.round(g)), top: Math.max(0, Math.round(y(g) - 17)) } : null,
        rot: k?.from == null ? null : (k.from + 180) % 360,   // the arrow points the way the wind blows
        dir: k?.from == null ? '' : COMPASS[Math.round(k.from / 22.5) % 16],
        rain: !!k?.rain,
        temp: k?.temp == null ? '' : String(Math.round(k.temp)),
        tide: { H: '\u2191', L: '\u2193' }[tides[c]] ?? '',
        ferry: (out.has(c) ? '\u2192' : '') + (home.has(c) ? '\u2190' : ''),
      };
    }),
  };
}

const svg = (paths, size, extra = '', color = TEAL, w = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}>${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`;

export function panelHtml(m, { asOf = '', empty = '' } = {}) {
  const pts = (l) => l.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const cell = (c, cls, body, attrs = '') => `<div class="${cls}" ${attrs}>${body}</div>`;
  const ferryName = { '\u2192': 'Ferry out', '\u2190': 'Ferry back', '\u2192\u2190': 'Ferries out and back' };
  return `<div class="card panel">
    <div class="panel-head"><span class="unit">${svg(ICON.wind, 16, 'role="img" aria-label="Wind"')}knots</span><span class="asof">${asOf}</span></div>
    <div class="graph">
      ${m.grid.length ? `<svg width="${m.W}" height="${H}" aria-hidden="true">
        ${m.grid.map(([, y]) => `<line x1="${PAD_L}" x2="${m.x2}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#DCE5E3"/>`).join('')}
        <polyline points="${pts(m.gust)}" fill="none" stroke="#5694CA" stroke-width="2.5" stroke-dasharray="6 4" stroke-linejoin="round" stroke-linecap="round"/>
        <polyline points="${pts(m.wind)}" fill="none" stroke="#0B7A85" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>
        ${m.grid.map(([v, y]) => `<div class="axis" style="top:${Math.round(y - 7)}px">${v}</div>`).join('')}
        ${m.cols.map((c) => `<div class="num gust" style="left:${(c.x - 14).toFixed(1)}px;top:${c.gust.top}px"><span class="sr">Gust </span>${c.gust.text}</div><div class="num wind" style="left:${(c.x - 14).toFixed(1)}px;top:${c.wind.top}px"><span class="sr">Wind </span>${c.wind.text}</div>`).join('')}`
    : `<div class="graph-empty">${empty}</div>`}
    </div>
    <div class="strip">
      ${ROWS.map(([k, label, top]) => svg(ICON[k], 16, `role="img" aria-label="${label}" style="top:${top}px"`)).join('')}
      ${m.cols.map((c) => `<div class="col" style="left:${(c.x - 14).toFixed(1)}px">
        ${cell(c, 'r-dir', c.rot === null ? '' : `<svg role="img" aria-label="Wind from ${c.dir}" width="14" height="18" viewBox="0 0 14 18" style="transform:rotate(${c.rot}deg)"><path d="${ARROW}" fill="none" stroke="${TEAL}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`)}
        ${cell(c, 'r-rain', c.rain ? '<span class="dot" role="img" aria-label="Rain likely"></span>' : '')}
        ${cell(c, 'r-temp', c.temp)}
        ${cell(c, 'r-tide', c.tide, c.tide ? `role="img" aria-label="${c.tide === '\u2191' ? 'High tide' : 'Low tide'}"` : '')}
        ${cell(c, 'r-hour', c.label)}
        ${cell(c, 'r-ferry', c.ferry, c.ferry ? `role="img" aria-label="${ferryName[c.ferry]}" style="font-size:${c.ferry.length > 1 ? 12 : 16}px"` : '')}
      </div>`).join('')}
    </div></div>`;
}

// ------------------------------------------------------------------ the saved picture

/** Draws the picture 390 wide at 3x: title, date, wind panel, session card. */
export async function drawPicture({ date, model: m, session }) {
  await Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(`${w} 14px Inter`))).catch(() => {});
  const S = 3, WIDTH = 390, canvas = document.createElement('canvas'), g = canvas.getContext('2d');
  const font = (size, weight) => { g.font = `${weight} ${size}px ${FONT}`; };

  // Wrap the session answers first: they decide the height.
  const wide = (s) => g.measureText(s).width > 238;
  const wrap = (text) => {
    const lines = [''];
    for (let word of text.split(/\s+/)) {
      const next = (lines.at(-1) + ' ' + word).trim();
      if (!wide(next)) { lines[lines.length - 1] = next; continue; }
      if (lines.at(-1)) lines.push('');
      while (wide(word)) {   // a word longer than a line, such as a web address
        let n = word.length;
        while (n > 1 && wide(word.slice(0, n))) n--;
        lines.splice(-1, 1, word.slice(0, n), '');
        word = word.slice(n);
      }
      lines[lines.length - 1] = word;
    }
    return lines;
  };
  const sessionTop = 20 + 52 + 8 + 288 + 8, PAD = 7;
  const layout = (keepBreaks) => {
    const rows = session.map(([k, v]) => {
      const style = k === 'Notes' ? { size: 15, weight: 500, lh: 19 } : { size: 16, weight: 600, lh: 20 };
      font(style.size, style.weight);
      return { k, ...style, lines: (keepBreaks ? v.split(/\n+/) : [v]).filter((s) => s.trim()).flatMap((s) => wrap(s.trim())) };
    });
    return { rows, sessionH: 12 + 19 + rows.reduce((h, r) => h + 1 + 2 * PAD + r.lines.length * r.lh, 0) + 5 };
  };
  // One phone screen is 390x844. Line breaks typed in the notes are given up if they would make it longer.
  const SCREEN = 844, heightOf = (l) => Math.ceil(sessionTop + l.sessionH + 16);
  let fitted = layout(true);
  if (heightOf(fitted) > SCREEN) fitted = layout(false);
  const { rows, sessionH } = fitted, HEIGHT = heightOf(fitted);
  canvas.width = WIDTH * S; canvas.height = HEIGHT * S;
  g.scale(S, S);
  g.lineCap = g.lineJoin = 'round';

  // Text placed the way CSS places it: centred in a line box of height `lh` starting at `top`.
  const text = (s, x, top, lh, size, weight, color, { align = 'left', spacing = 0, halo = false } = {}) => {
    font(size, weight);
    g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
    if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`;
    const y = top + (lh - 1.21 * size) / 2 + 0.969 * size;
    if (halo) { g.strokeStyle = '#FFFFFF'; g.lineWidth = 3; g.strokeText(s, x, y); }
    g.fillText(s, x, y);
  };
  const card = (y, h) => { g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(14, y, WIDTH - 28, h, 14); g.fill(); };
  const strokes = (paths, x, y, scale, color, width) => {
    g.save(); g.translate(x, y); g.scale(scale, scale);
    g.strokeStyle = color; g.lineWidth = width;
    paths.forEach((d) => g.stroke(new Path2D(d)));
    g.restore();
  };

  g.fillStyle = '#EEF3F2'; g.fillRect(0, 0, WIDTH, HEIGHT);
  text('Great South Bay', 18, 20, 31, 26, 700, '#14201F', { spacing: -0.26 });
  text(date, 18, 53, 18, 15, 500, '#3F524F');

  // wind panel
  const px = 26, top = 80;
  card(top, 288);
  strokes(ICON.wind, px, top + 12, 16 / 24, TEAL, 2);
  text('knots', px + 22, top + 12, 16, 11, 400, '#3F524F');
  const gy = top + 36, sy = gy + H + 8;
  for (const [v, y] of m.grid) {
    g.strokeStyle = '#DCE5E3'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(px + PAD_L, gy + y); g.lineTo(px + m.x2, gy + y); g.stroke();
    text(String(v), px, gy + Math.round(y - 7), 13.3, 11, 400, '#3F524F');
  }
  const poly = (pts, color, width, dash) => {
    if (!pts.length) return;
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath();
    pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](px + x, gy + y));
    g.stroke(); g.setLineDash([]);
  };
  poly(m.gust, '#5694CA', 2.5, [6, 4]);
  poly(m.wind, '#0B7A85', 3, []);
  for (const [k, , y] of ROWS) strokes(ICON[k], px, sy + y, 16 / 24, TEAL, 2);
  const mid = { align: 'center' };
  for (const c of m.cols) {
    const x = px + c.x;
    if (c.gust) text(c.gust.text, x, gy + c.gust.top, 15, 12, 700, '#3A78A8', { ...mid, halo: true });
    if (c.wind) text(c.wind.text, x, gy + c.wind.top, 15, 12, 700, '#0B5F69', { ...mid, halo: true });
    if (c.rot !== null) {
      g.save(); g.translate(x, sy + 11); g.rotate((c.rot * Math.PI) / 180);
      strokes([ARROW], -7, -9, 1, TEAL, 2);
      g.restore();
    }
    if (c.rain) { g.fillStyle = TEAL; g.beginPath(); g.arc(x, sy + 32, 4.5, 0, 7); g.fill(); }
    text(c.temp, x, sy + 42, 20, 12, 400, '#14201F', mid);
    text(c.tide, x, sy + 62, 22, 16, 700, TEAL, mid);
    text(c.label, x, sy + 84, 18, 11, 600, '#3F524F', mid);
    text(c.ferry, x, sy + 102, 22, c.ferry.length > 1 ? 12 : 16, 700, TEAL, mid);
  }

  // session card
  card(sessionTop, sessionH);
  const caps = (s, y, lh) => text(s.toUpperCase(), 28, y, lh, 12, 700, '#3F524F', { spacing: 0.48 });
  caps('Session', sessionTop + 12, 15);
  let y = sessionTop + 31;
  for (const { k, lines, size, weight, lh } of rows) {
    g.fillStyle = '#E6EEEC'; g.fillRect(28, y, WIDTH - 56, 1);
    caps(k, y + 1 + PAD + 1, lh);
    lines.forEach((l, i) => text(l, 124, y + 1 + PAD + i * lh, lh, size, weight, '#14201F'));
    y += 1 + 2 * PAD + lines.length * lh;
  }
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not make the picture'))), 'image/png'));
}
