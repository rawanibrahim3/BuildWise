import type { BuildWiseSceneV1, RoomEntity, SceneObjectEntity, WallEntity, WallOpening } from '../types/scene';

/** The report sheet: the 3D view from above on the left, a dimensioned 2D plan on the right. */
export const SHEET = { W: 2400, H: 1500, half: 1200 };

type Scene = Pick<BuildWiseSceneV1, 'rooms' | 'walls' | 'objects'>;
type Ctx = CanvasRenderingContext2D;
const FONT = 'Arial, Helvetica, sans-serif';

const NAMES: [RegExp, string][] = [
  [/رئيسي|master/i, 'MASTER BEDROOM'], [/ضيوف.*حمام|حمام.*ضيوف/, 'GUEST WC'], [/مجلس|ضيوف/, 'GUEST MAJLIS'],
  [/حمام/, 'BATHROOM'], [/مطبخ/, 'KITCHEN'], [/(معيشة|ريسبشن|صالة).*سفرة/, 'LIVING & DINING'], [/معيشة|ريسبشن|صالة|صالون/, 'LIVING ROOM'],
  [/سفرة/, 'DINING'], [/نوم|أطفال|اطفال/, 'BEDROOM'], [/مكتب/, 'STUDY'], [/مدخل/, 'ENTRANCE'],
];
function englishName(name: string) {
  const found = NAMES.find(([re]) => re.test(name));
  if (!found) return name.toUpperCase();
  const n = name.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).match(/\d+/);
  return n ? `${found[1]} ${n[0]}` : found[1];
}

export function sheetBounds(rooms: RoomEntity[]) {
  return {
    x0: Math.min(...rooms.map((r) => r.centerX - r.length / 2)), x1: Math.max(...rooms.map((r) => r.centerX + r.length / 2)),
    z0: Math.min(...rooms.map((r) => r.centerZ - r.width / 2)), z1: Math.max(...rooms.map((r) => r.centerZ + r.width / 2)),
  };
}

/** `scene` must hold one floor only. `view3d` is a top-down render, 1200 × 1500. */
export function drawPlanSheet(ctx: Ctx, view3d: CanvasImageSource, scene: Scene, title: string) {
  const { W, H, half } = SHEET;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(view3d, 0, 0, half, H);
  ctx.fillStyle = '#141B33';
  ctx.fillRect(half - 5, 0, 10, H);

  const b = sheetBounds(scene.rooms);
  const w = b.x1 - b.x0, d = b.z1 - b.z0;
  const tags = openingSchedule(scene.walls);
  const tableH = tags.rows.length ? (tags.rows.length + 1) * ROW_H + 30 : 0; // room for the doors/windows table
  const s = Math.min((half - 240) / w, (H - 340 - tableH) / d); // pixels per metre
  const ox = half + (half - w * s) / 2 + 20, oy = (H - tableH - d * s) / 2 + 40;
  const X = (x: number) => ox + (x - b.x0) * s;
  const Y = (z: number) => oy + (z - b.z0) * s;

  // corridors: space inside the house that no room covers gets the same beige tiles
  for (const g of innerGaps(scene.rooms)) drawFloor(ctx, 'CORRIDOR', X(g.x0), Y(g.z0), (g.x1 - g.x0) * s, (g.z1 - g.z0) * s);
  for (const r of scene.rooms) {
    drawFloor(ctx, englishName(r.name), X(r.centerX - r.length / 2), Y(r.centerZ - r.width / 2), r.length * s, r.width * s);
  }
  for (const o of scene.objects) if (!o.hidden && o.position.y < 1.2 && o.position.x >= b.x0 && o.position.x <= b.x1 && o.position.z >= b.z0 && o.position.z <= b.z1) drawObject(ctx, o, X(o.position.x), Y(o.position.z), s);

  ctx.strokeStyle = '#030303';
  ctx.lineCap = 'square';
  for (const wall of scene.walls) {
    ctx.lineWidth = Math.max(wall.thickness * s, 7);
    line(ctx, X(wall.start.x), Y(wall.start.z), X(wall.end.x), Y(wall.end.z));
  }
  // openings after all walls, so two coincident walls are both cut
  ctx.lineCap = 'butt';
  for (const wall of scene.walls) for (const o of wall.openings) drawOpening(ctx, wall, o, X, Y, s);

  // each name stays in its room, moved just enough to sit on clear floor
  const furniture: Box[] = [], solid: Box[] = [];
  for (const o of scene.objects) {
    if (o.hidden || o.position.y >= 1.2) continue;
    const fw = o.baseDimensions.width * o.scale.x, fd = o.baseDimensions.depth * o.scale.z;
    const a = (o.rotation.y * Math.PI) / 180, c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a));
    const hx = ((fw * c + fd * n) / 2) * s, hy = ((fw * n + fd * c) / 2) * s;
    const box = { x0: X(o.position.x) - hx, x1: X(o.position.x) + hx, y0: Y(o.position.z) - hy, y1: Y(o.position.z) + hy };
    furniture.push(box);
    if (!/rug|carpet|سجاد/i.test(`${o.modelKey ?? ''} ${o.name}`)) solid.push(box); // text reads fine on a rug
  }
  const names: Box[] = [];
  for (const r of scene.rooms) {
    const name = englishName(r.name), size = `(${r.length.toFixed(2)}m x ${r.width.toFixed(2)}m)`;
    const max = r.length * s - 20;
    // smaller text or two lines, never squeezed letters
    let px = 23, lines = [name];
    const widest = () => { ctx.font = `700 ${px}px ${FONT}`; return Math.max(...lines.map((l) => ctx.measureText(l).width)); };
    while (px > 19 && widest() > max) px--;
    const words = name.split(' ');
    if (widest() > max && words.length > 1) {
      const cut = Math.ceil(words.length / 2);
      lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    }
    while (px > 16 && widest() > max) px--;
    const w2 = Math.min(max, Math.max(widest(), (px - 4) * size.length * 0.52)) / 2;
    const step = px + 4, h = step * (lines.length + 1);
    const roomTop = Y(r.centerZ - r.width / 2) + 14, roomBottom = Y(r.centerZ + r.width / 2) - 14;
    const midX = X(r.centerX), midY = Y(r.centerZ);
    const slackX = Math.max(0, max / 2 - w2), slackY = Math.max(0, (roomBottom - roomTop - h) / 2);
    let best = { x: midX, y: midY, cost: Infinity };
    for (let i = -6; i <= 6; i++) for (let j = -3; j <= 3; j++) {
      const x = midX + (slackX * j) / 3, y = midY + (slackY * i) / 6;
      const area = solid.reduce((sum, f) => sum + Math.max(0, Math.min(x + w2, f.x1) - Math.max(x - w2, f.x0))
        * Math.max(0, Math.min(y + h / 2, f.y1) - Math.max(y - h / 2, f.y0)), 0);
      const cost = area + Math.hypot(x - midX, y - midY) * 4;
      if (cost < best.cost) best = { x, y, cost };
    }
    const first = best.y - h / 2 + step / 2;
    lines.forEach((l, i) => label(ctx, l, best.x, first + i * step, `700 ${px}px ${FONT}`, undefined, false));
    label(ctx, size, best.x, first + lines.length * step, `400 ${px - 3}px ${FONT}`, max, false);
    names.push({ x0: best.x - w2, x1: best.x + w2, y0: best.y - h / 2, y1: best.y + h / 2 });
  }

  // the width of every door and window, in the clearest spot: away from names, other codes and furniture
  const placed: Box[] = [];
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  for (const { wall, o } of tags.marks) {
    const dx = wall.end.x - wall.start.x, dz = wall.end.z - wall.start.z, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const x = wall.start.x + ux * o.offset, z = wall.start.z + uz * o.offset;
    const inward = -uz * (cx - x) + ux * (cz - z) >= 0 ? 1 : -1;
    const along = (o.width * s) / 2;
    let best = { px: 0, py: 0, cost: Infinity };
    for (const side of [inward, -inward]) for (const away of [22, 44]) for (const slide of [0, -along, along, -along - 34, along + 34]) {
      const px = X(x) + ux * slide - uz * side * away, py = Y(z) + uz * slide + ux * side * away;
      const hw = Math.abs(uz) > 0.7 ? 11 : 24, hh = Math.abs(uz) > 0.7 ? 24 : 11; // upright beside side walls
      const tag = { x0: px - hw, x1: px + hw, y0: py - hh, y1: py + hh };
      const outside = px < X(b.x0) || px > X(b.x1) || py < Y(b.z0) || py > Y(b.z1);
      const cost = names.filter((n) => hits(tag, n)).length * 100 + placed.filter((n) => hits(tag, n)).length * 100
        + furniture.filter((n) => hits(tag, n)).length * 10 + (outside ? 25 : 0)
        + Math.abs(slide) / 100 + (away - 22) / 50 + (side === inward ? 0 : 1);
      if (cost < best.cost) best = { px, py, cost };
    }
    const { px, py } = best;
    const upright = Math.abs(uz) > 0.7;
    const hw = upright ? 11 : 24, hh = upright ? 24 : 11;
    placed.push({ x0: px - hw, x1: px + hw, y0: py - hh, y1: py + hh });
    ctx.save();
    ctx.translate(px, py);
    if (upright) ctx.rotate(-Math.PI / 2);
    label(ctx, o.width.toFixed(2), 0, 0, `400 19px ${FONT}`);
    ctx.restore();
  }

  // overall dimensions
  ctx.strokeStyle = '#1C1A18';
  ctx.lineWidth = 2;
  const top = oy - 55, left = ox - 55;
  line(ctx, X(b.x0), top, X(b.x1), top);
  line(ctx, left, Y(b.z0), left, Y(b.z1));
  for (const x of [b.x0, b.x1]) line(ctx, X(x), top - 14, X(x), top + 14);
  for (const z of [b.z0, b.z1]) line(ctx, left - 14, Y(z), left + 14, Y(z));
  label(ctx, `${w.toFixed(2)} m`, X((b.x0 + b.x1) / 2), top - 24, `600 30px ${FONT}`);
  ctx.save();
  ctx.translate(left - 24, Y((b.z0 + b.z1) / 2));
  ctx.rotate(-Math.PI / 2);
  label(ctx, `${d.toFixed(2)} m`, 0, 0, `600 30px ${FONT}`);
  ctx.restore();

  drawSchedule(ctx, tags.rows, H - 105 - (tableH - 30));
  label(ctx, title, half + half / 2, H - 60, `700 36px ${FONT}`, half - 100);
  ctx.restore();
}

const ROW_H = 30;

interface Box { x0: number; x1: number; y0: number; y1: number }
const hits = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

interface Row { code: string; kind: string; width: number; height: number; sill: number; count: number }

/** Openings of the same kind and size share a code: ب = door, ش = window. */
function openingSchedule(walls: WallEntity[]) {
  const rows: Row[] = [], marks: { wall: WallEntity; o: WallOpening; code: string }[] = [];
  const seen: [number, number][] = [];
  for (const wall of walls) {
    const dx = wall.end.x - wall.start.x, dz = wall.end.z - wall.start.z, len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    for (const o of wall.openings) {
      // two rooms can each have their own wall on the same line: count that opening once
      const x = wall.start.x + (dx / len) * o.offset, z = wall.start.z + (dz / len) * o.offset;
      if (seen.some(([a, c]) => Math.hypot(a - x, c - z) < 0.3)) continue;
      seen.push([x, z]);
      const kind = o.type === 'window' ? 'شباك' : 'باب';
      const sill = o.type === 'window' ? o.sillHeight : 0;
      let row = rows.find((r) => r.kind === kind && r.width.toFixed(2) === o.width.toFixed(2)
        && r.height.toFixed(2) === o.height.toFixed(2) && r.sill.toFixed(2) === sill.toFixed(2));
      if (!row) {
        const code = `${kind === 'شباك' ? 'ش' : 'ب'}${rows.filter((r) => r.kind === kind).length + 1}`;
        row = { code, kind, width: o.width, height: o.height, sill, count: 0 };
        rows.push(row);
      }
      row.count++;
      marks.push({ wall, o, code: row.code });
    }
  }
  rows.sort((a, b) => a.code.localeCompare(b.code, 'ar'));
  return { rows, marks };
}

/** Right-to-left table of sizes (metres) under the plan. */
function drawSchedule(ctx: Ctx, rows: Row[], top: number) {
  if (!rows.length) return;
  const widths = [150, 170, 170, 230, 110];
  const table = [['النوع', 'العرض (م)', 'الارتفاع (م)', 'الجلسة عن الأرض (م)', 'العدد'],
    ...rows.map((r) => [r.kind, r.width.toFixed(2), r.height.toFixed(2), r.kind === 'شباك' ? r.sill.toFixed(2) : '-', String(r.count)])];
  const right = SHEET.half + (SHEET.half + widths.reduce((a, b) => a + b, 0)) / 2;
  table.forEach((cells, i) => {
    let x = right;
    cells.forEach((text, j) => {
      x -= widths[j];
      ctx.fillStyle = i ? '#ffffff' : '#EDE8DF';
      ctx.fillRect(x, top + i * ROW_H, widths[j], ROW_H);
      ctx.strokeStyle = '#1C1A18';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, top + i * ROW_H, widths[j], ROW_H);
      label(ctx, text, x + widths[j] / 2, top + i * ROW_H + ROW_H / 2 + 1, `${i ? 400 : 700} 20px ${FONT}`, widths[j] - 10);
    });
  });
}

/** Plain satin floors, no lines: warm wood colour in dry rooms, pale in wet rooms and passages, with a soft shine. */
function drawFloor(ctx: Ctx, type: string, x: number, y: number, w: number, h: number) {
  const tiled = /BATHROOM|WC|KITCHEN|ENTRANCE|CORRIDOR/.test(type);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = tiled ? '#E8E0D1' : '#B9824F';
  ctx.fillRect(x, y, w, h);
  const shine = ctx.createLinearGradient(x, y, x + w, y + h);
  for (const [at, a] of [[0, 0.04], [0.32, 0.22], [0.5, 0.02], [0.72, 0.13], [1, 0]]) shine.addColorStop(at, `rgba(255,248,232,${a})`);
  ctx.fillStyle = shine;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

/** Uncovered cells that can't be reached from outside the house. */
function innerGaps(rooms: RoomEntity[]) {
  const boxes = rooms.map((r) => sheetBounds([r]));
  const edges = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 100) / 100))].sort((a, b) => a - b);
  const xs = edges(boxes.flatMap((b) => [b.x0, b.x1])), zs = edges(boxes.flatMap((b) => [b.z0, b.z1]));
  const nx = xs.length - 1, nz = zs.length - 1;
  const covered = (i: number, j: number) => {
    const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2;
    return boxes.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
  };
  const outside = new Set<string>();
  const visit = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz || outside.has(`${i},${j}`) || covered(i, j)) return;
    outside.add(`${i},${j}`);
    visit(i + 1, j); visit(i - 1, j); visit(i, j + 1); visit(i, j - 1);
  };
  for (let i = 0; i < nx; i++) { visit(i, 0); visit(i, nz - 1); }
  for (let j = 0; j < nz; j++) { visit(0, j); visit(nx - 1, j); }
  const gaps: { x0: number; x1: number; z0: number; z1: number }[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (!covered(i, j) && !outside.has(`${i},${j}`)) gaps.push({ x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] });
  }
  return gaps;
}

function line(ctx: Ctx, x0: number, y0: number, x1: number, y1: number) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function label(ctx: Ctx, text: string, x: number, y: number, font: string, max?: number, halo = true) {
  ctx.font = font;
  ctx.direction = /[\u0600-\u06FF]/.test(text) ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  if (halo) ctx.strokeText(text, x, y, max);
  ctx.fillStyle = '#14100A';
  ctx.fillText(text, x, y, max);
}

function drawOpening(ctx: Ctx, wall: WallEntity, o: WallOpening, X: (x: number) => number, Y: (z: number) => number, s: number) {
  const dx = wall.end.x - wall.start.x, dz = wall.end.z - wall.start.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return;
  const t = Math.max(wall.thickness * s, 7), ow = o.width * s;
  ctx.save();
  ctx.translate(X(wall.start.x + (dx / len) * o.offset), Y(wall.start.z + (dz / len) * o.offset));
  ctx.rotate(Math.atan2(dz, dx));
  ctx.fillStyle = o.type === 'window' ? '#ffffff' : '#E3DAC7';
  ctx.fillRect(-ow / 2, -t / 2 - 1, ow, t + 2);
  ctx.strokeStyle = '#1C1A18';
  ctx.lineWidth = 2;
  if (o.type === 'window') {
    ctx.strokeRect(-ow / 2, -t / 2, ow, t);
    line(ctx, -ow / 2, 0, ow / 2, 0);
  } else if (o.type === 'door') {
    line(ctx, -ow / 2, 0, -ow / 2, ow);
    ctx.beginPath();
    ctx.arc(-ow / 2, 0, ow, 0, Math.PI / 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Furniture symbols. Models face +z at rotation 0, so their back is at -z. */
function drawObject(ctx: Ctx, o: SceneObjectEntity, x: number, y: number, s: number) {
  const w = o.baseDimensions.width * o.scale.x * s, d = o.baseDimensions.depth * o.scale.z * s;
  const kind = `${o.modelKey ?? ''} ${o.name}`.toLowerCase();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((-o.rotation.y * Math.PI) / 180);
  ctx.strokeStyle = '#3F3A33';
  ctx.lineWidth = 2;
  const box = (bx: number, by: number, bw: number, bh: number, fill = '#FEFEFE', radius = 8) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, Math.max(0, Math.min(radius, bw / 2, bh / 2)));
    ctx.fill();
    ctx.stroke();
  };
  const oval = (cx: number, cy: number, rx: number, ry: number, fill = '#FEFEFE') => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  const chair = (cx: number, cy: number, size: number, turn: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(turn);
    box(-size / 2, -size / 2, size, size);
    box(-size / 2, -size / 2, size, size * 0.22, '#E9E4DA', 4);
    ctx.restore();
  };

  // kitchen and bathroom fittings stand on a darker beige than the room's floor
  const wet = /toilet|مرحاض|bath_tub|bathtub|بانيو|shower|دش|vanity|basin|sink|حوض|kitchen|fridge|تلاجة/.test(kind);
  if (wet) {
    const pad = 0.08 * s;
    ctx.fillStyle = 'rgba(105,85,50,0.18)'; // a shade darker than whichever floor is below
    ctx.fillRect(-w / 2 - pad, -d / 2 - pad, w + pad * 2, d + pad * 2);
  }

  if (/toilet|مرحاض/.test(kind)) {
    box(-w / 2, -d / 2, w, d * 0.28, '#FEFEFE', 4);
    oval(0, d * 0.14, w * 0.4, d * 0.35);
    oval(0, d * 0.16, w * 0.24, d * 0.22, '#DDEAF0');
  } else if (/bath_tub|bathtub|بانيو/.test(kind)) {
    box(-w / 2, -d / 2, w, d, '#FEFEFE', 10);
    box(-w / 2 + 7, -d / 2 + 7, w - 14, d - 14, '#DDEAF0', Math.min(w, d) / 2);
    oval(-w / 2 + 22, 0, 4, 4, '#8C969C');
  } else if (/shower|دش/.test(kind)) {
    box(-w / 2, -d / 2, w, d, '#DDEAF0', 4);
    line(ctx, -w / 2, -d / 2, w / 2, d / 2);
    line(ctx, w / 2, -d / 2, -w / 2, d / 2);
    oval(0, 0, 6, 6, '#8C969C');
  } else if (/vanity|basin|sink_|حوض/.test(kind)) {
    box(-w / 2, -d / 2, w, d, '#CFC2AA', 4);
    for (const cx of /double/.test(kind) ? [-w * 0.24, w * 0.24] : [0]) {
      oval(cx, d * 0.06, Math.min(w * 0.18, d * 0.42), d * 0.3, '#DDEAF0');
      oval(cx, -d * 0.32, 3, 3, '#8C969C');
    }
  } else if (/kitchen_cabinet|kitchen_island/.test(kind)) {
    box(-w / 2, -d / 2, w, d, '#CFC2AA', 3);
    // sink (two bowls) on one side, four-ring hob on the other
    box(-w * 0.42, -d * 0.3, w * 0.13, d * 0.6, '#D5DCE0', 6);
    box(-w * 0.27, -d * 0.3, w * 0.13, d * 0.6, '#D5DCE0', 6);
    box(w * 0.1, -d * 0.36, w * 0.3, d * 0.72, '#2F2C29', 4);
    for (const cx of [w * 0.175, w * 0.325]) for (const cy of [-d * 0.17, d * 0.17]) oval(cx, cy, d * 0.11, d * 0.11, '#9A958D');
  } else if (/fridge|تلاجة/.test(kind)) {
    box(-w / 2, -d / 2, w, d, '#D9DEE1', 4);
    line(ctx, 0, -d / 2, 0, d / 2);
  } else if (/table_dining_round/.test(kind)) {
    const r = Math.min(w, d) / 2, c = 0.45 * s;
    for (let a = 0; a < 4; a++) chair(Math.sin((a * Math.PI) / 2) * (r + c * 0.25), -Math.cos((a * Math.PI) / 2) * (r + c * 0.25), c, (a * Math.PI) / 2);
    oval(0, 0, r, r, '#F3EEE4');
  } else if (/bed_|bed /.test(kind)) {
    box(-w / 2, -d / 2, w, d, '#FEFEFE', 6);
    box(-w / 2, -d / 2, w, d * 0.07, '#8A6A48', 3); // headboard
    const pillows = w / s > 1.3 ? [-w * 0.43, w * 0.05] : [-w * 0.3];
    for (const px of pillows) box(px, -d * 0.39, w / s > 1.3 ? w * 0.38 : w * 0.6, d * 0.17);
    box(-w / 2, -d * 0.14, w, d * 0.64, '#E4DCCD', 6); // blanket
    box(-w / 2, -d * 0.14, w, d * 0.09, '#F6F2EA', 2); // fold
  } else if (/sofa|armchair|lounge/.test(kind)) {
    box(-w / 2, -d / 2, w, d);
    box(-w / 2, -d / 2, w, d * 0.28, '#EDE8DF');
    box(-w / 2, -d / 2, w * 0.1, d, '#EDE8DF');
    box(w * 0.4, -d / 2, w * 0.1, d, '#EDE8DF');
    const seats = Math.max(1, Math.round((w * 0.8) / s / 0.7));
    for (let i = 1; i < seats; i++) line(ctx, -w * 0.4 + (w * 0.8 * i) / seats, -d * 0.22, -w * 0.4 + (w * 0.8 * i) / seats, d / 2);
  } else if (/chair/.test(kind)) {
    chair(0, 0, Math.min(w, d), 0);
  } else if (/round|plant|vase/.test(kind)) {
    oval(0, 0, w / 2, d / 2, /plant/.test(kind) ? '#8FAF7E' : '#FEFEFE');
  } else {
    box(-w / 2, -d / 2, w, d, /table/.test(kind) ? '#F3EEE4' : '#FEFEFE', 5);
    if (/wardrobe|bookshelf/.test(kind)) for (let i = -w / 2 + 14; i < w / 2; i += 14) line(ctx, i, -d / 2, i, d / 2);
  }
  ctx.restore();
}
