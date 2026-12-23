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
  const s = Math.min((half - 240) / w, (H - 340) / d); // pixels per metre
  const ox = half + (half - w * s) / 2 + 20, oy = (H - d * s) / 2 + 40;
  const X = (x: number) => ox + (x - b.x0) * s;
  const Y = (z: number) => oy + (z - b.z0) * s;

  // corridors: space inside the house that no room covers gets the same beige tiles
  for (const g of innerGaps(scene.rooms)) drawFloor(ctx, 'CORRIDOR', X(g.x0), Y(g.z0), (g.x1 - g.x0) * s, (g.z1 - g.z0) * s);
  for (const r of scene.rooms) {
    drawFloor(ctx, englishName(r.name), X(r.centerX - r.length / 2), Y(r.centerZ - r.width / 2), r.length * s, r.width * s);
  }
  for (const o of scene.objects) if (!o.hidden && o.position.y < 1.2) drawObject(ctx, o, X(o.position.x), Y(o.position.z), s);

  ctx.strokeStyle = '#030303';
  ctx.lineCap = 'square';
  for (const wall of scene.walls) {
    ctx.lineWidth = Math.max(wall.thickness * s, 7);
    line(ctx, X(wall.start.x), Y(wall.start.z), X(wall.end.x), Y(wall.end.z));
  }
  // openings after all walls, so two coincident walls are both cut
  ctx.lineCap = 'butt';
  for (const wall of scene.walls) for (const o of wall.openings) drawOpening(ctx, wall, o, X, Y, s);

  for (const r of scene.rooms) {
    const size = `(${r.length.toFixed(2)}m x ${r.width.toFixed(2)}m)`;
    const max = r.length * s - 16;
    label(ctx, englishName(r.name), X(r.centerX), Y(r.centerZ) - 15, `700 ${r.length * s < 200 ? 19 : 27}px ${FONT}`, max);
    label(ctx, size, X(r.centerX), Y(r.centerZ) + 19, `${r.length * s < 200 ? 17 : 23}px ${FONT}`, max);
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

  label(ctx, title, half + half / 2, H - 60, `700 36px ${FONT}`, half - 100);
  ctx.restore();
}

/** Smooth flat floors in the reference picture's colours: beige in wet rooms and passages, wood colour elsewhere. */
function drawFloor(ctx: Ctx, type: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = /BATHROOM|WC/.test(type) ? '#D3CDBB' : /KITCHEN|ENTRANCE|CORRIDOR/.test(type) ? '#E3DAC7' : '#C39669';
  ctx.fillRect(x, y, w, h);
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

function label(ctx: Ctx, text: string, x: number, y: number, font: string, max?: number) {
  ctx.font = font;
  ctx.direction = /[\u0600-\u06FF]/.test(text) ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.strokeText(text, x, y, max);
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
