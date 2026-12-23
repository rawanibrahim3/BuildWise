import * as THREE from 'three';
import type { BuildWiseSceneV1 } from '../types/scene.ts';

import { getPlotBounds } from '../data/defaultScene.ts';

export const ENTRY_H = 0.6;

/** House footprint and the x of its front (max z) door. */
export function frontOf(scene: BuildWiseSceneV1) {
  const xs = scene.walls.flatMap((w) => [w.start.x, w.end.x]), zs = scene.walls.flatMap((w) => [w.start.z, w.end.z]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  let door = (x0 + x1) / 2;
  for (const w of scene.walls) {
    if (Math.abs(w.start.z - z1) > 0.3 || Math.abs(w.end.z - z1) > 0.3) continue;
    const o = w.openings.find((o) => o.type !== 'window');
    if (o) door = w.start.x + Math.sign(w.end.x - w.start.x) * o.offset;
  }
  return { x0, x1, z0, z1, door };
}

export type FacadeStyle = 'none' | 'modern' | 'classic' | 'arabic';
const PAL = { modern: ['#3b3f45', '#9a6b43'], classic: ['#a94f36', '#efe6d2'], arabic: ['#d8bd8f', '#8a5a34'] };

/** Roof and facade trim around the top floor's footprint. */
export function buildFacade(scene: BuildWiseSceneV1, style: FacadeStyle, steps = false): THREE.Group {
  const g = new THREE.Group();
  if (!scene.walls.length) return g;
  const [main, trim] = PAL[style === 'none' ? 'modern' : style].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide }));
  const xs = scene.walls.flatMap((w) => [w.start.x, w.end.x]), zs = scene.walls.flatMap((w) => [w.start.z, w.end.z]);
  const x0 = Math.min(...xs) - 0.15, x1 = Math.max(...xs) + 0.15, z0 = Math.min(...zs) - 0.15, z1 = Math.max(...zs) + 0.15;
  const L = x1 - x0, W = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const elev = new Map((scene.floors ?? []).map((f) => [f.id, f.elevation]));
  const top = Math.max(...scene.walls.map((w) => (elev.get(w.floorId ?? '') ?? 0) + w.height));
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m = trim) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  };
  // ceiling over every room that has no room above it
  const first = scene.floors?.[0]?.id ?? '';
  for (const r of scene.rooms) {
    const y = elev.get(r.floorId ?? first) ?? 0;
    if (scene.rooms.some((o) => (elev.get(o.floorId ?? first) ?? 0) > y + 1
      && Math.abs(o.centerX - r.centerX) < o.length / 2 && Math.abs(o.centerZ - r.centerZ) < o.width / 2)) continue;
    const h = Math.max(2.7, ...scene.walls.filter((w) => r.wallIds.includes(w.id)).map((w) => w.height));
    box(r.length + 0.2, 0.14, r.width + 0.2, r.centerX, y + h + 0.07, r.centerZ, main);
    const c = g.children[g.children.length - 1];
    c.castShadow = false;
    c.name = 'ceiling';
  }
  // the plot's own fence, with a gate in front of the door
  const plot = getPlotBounds(scene), f = frontOf(scene), base = steps ? -ENTRY_H : 0;
  const px0 = -plot.width / 2, px1 = plot.width / 2;
  const pz0 = -plot.depth / 2, pz1 = plot.depth / 2;
  const fence = (a: number, b: number, c: number, d: number) => {
    if (b - a > 0.05 || d - c > 0.05) box(Math.max(0.15, b - a), 0.8, Math.max(0.15, d - c), (a + b) / 2, base + 0.4, (c + d) / 2);
  };
  fence(px0, px1, pz0, pz0); fence(px0, px0, pz0, pz1); fence(px1, px1, pz0, pz1);
  fence(px0, f.door - 1.2, pz1, pz1); fence(f.door + 1.2, px1, pz1, pz1);
  if (steps) {
    box(L, ENTRY_H - 0.02, W, cx, -ENTRY_H / 2 - 0.01, cz);
    for (let i = 0; i < 4; i++) box(1.8, ENTRY_H - i * 0.15, 0.3, f.door, -ENTRY_H + (ENTRY_H - i * 0.15) / 2, f.z1 + 0.15 + i * 0.3);
  }
  if (style === 'none') return g;
  const ring = (y: number, h: number, t: number, m = trim) => {
    for (const z of [z0, z1]) box(L + t, h, t, cx, y, z, m);
    for (const x of [x0, x1]) box(t, h, W + t, x, y, cz, m);
  };
  for (const x of [x0, x1]) for (const z of [z0, z1]) box(0.35, top, 0.35, x, top / 2, z);
  for (const y of elev.values()) if (y > 0) ring(y, 0.22, 0.34);
  if (style === 'classic') {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), main);
    roof.scale.set(L + 0.8, 1.8, W + 0.8); roof.position.set(cx, top + 0.9, cz); g.add(roof);
    ring(top, 0.2, 0.55);
  } else {
    ring(top + 0.45, 0.6, 0.2, main);
    if (style === 'arabic') for (let x = x0; x <= x1; x += 0.8) for (const z of [z0, z1]) box(0.4, 0.3, 0.22, x, top + 0.9, z);
    else ring(top + 0.8, 0.1, 0.3);
  }
  return g;
}

/** Engineer-style plan at a true scale (A4/A3 paper), opened for printing. */
export function printPlan(scene: BuildWiseSceneV1, floorId: string, view = ''): { html: string; paper: string } | null {
  const first = scene.floors?.[0]?.id ?? floorId;
  const on = (id?: string) => (id ?? first) === floorId;
  const walls = scene.walls.filter((w) => on(w.floorId));
  if (!walls.length) return null;
  const xs = walls.flatMap((w) => [w.start.x, w.end.x]), zs = walls.flatMap((w) => [w.start.z, w.end.z]);
  const t = walls[0].thickness / 2;
  const x0 = Math.min(...xs) - t, x1 = Math.max(...xs) + t, z0 = Math.min(...zs) - t, z1 = Math.max(...zs) + t;
  const L = x1 - x0, W = z1 - z0, m = 1.2;
  const fits = (s: number, a: number, b: number) => (L + 2 * m) * 1000 / s <= a && (W + 2 * m) * 1000 / s <= b;
  const scale = [50, 75, 100, 125, 150, 200, 250, 500].find((s) => fits(s, 277, 180) || fits(s, 190, 267)) ?? 1000;
  const paper = fits(scale, 277, 180) ? 'A4 landscape' : 'A4 portrait';
  const line = (a: number[], b: number[], w: number, c = '#111') =>
    `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${c}" stroke-width="${w}"/>`;
  const text = (x: number, y: number, s: string, size = 0.22, rot = 0) =>
    `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" transform="rotate(${rot} ${x} ${y})">${s.replace(/[<&]/g, '')}</text>`;
  let svg = '';
  const onFloor = scene.rooms.filter((r) => on(r.floorId));
  for (const r of onFloor) {
    const wet = /bath|kitchen|wc|toilet|حمام|مطبخ/i.test(r.name);
    svg += `<rect x="${r.centerX - r.length / 2}" y="${r.centerZ - r.width / 2}" width="${r.length}" height="${r.width}" fill="${wet ? '#e9e2d3' : '#c8955c'}"/>`;
    // floor boards or tiles
    for (let x = r.centerX - r.length / 2 + 0.3; x < r.centerX + r.length / 2; x += wet ? 0.4 : 0.25)
      svg += line([x, r.centerZ - r.width / 2], [x, r.centerZ + r.width / 2], 0.008, wet ? '#cfc6b3' : '#b07f49');
  }
  for (const o of scene.objects.filter((o) => on(o.floorId) && scene.rooms.some((r) => on(r.floorId)
    && Math.abs(o.position.x - r.centerX) <= r.length / 2 && Math.abs(o.position.z - r.centerZ) <= r.width / 2))) {
    const w = o.baseDimensions.width * o.scale.x, d = o.baseDimensions.depth * o.scale.z;
    const key = String(o.modelKey ?? o.name).toLowerCase();
    const box = (x: number, y: number, bw: number, bd: number, fill = '#fff', rx = 0.05) =>
      `<rect x="${x}" y="${y}" width="${bw}" height="${bd}" rx="${rx}" fill="${fill}" stroke="#333" stroke-width="0.02"/>`;
    let s = box(-w / 2, -d / 2, w, d);
    if (/bed/.test(key)) s += box(-w * 0.4, -d * 0.45, w * 0.35, d * 0.2) + box(w * 0.05, -d * 0.45, w * 0.35, d * 0.2) + box(-w / 2, -d * 0.15, w, d * 0.65, '#d9d2c5');
    else if (/sofa|arm|chair/.test(key)) s += box(-w / 2, -d / 2, w, d * 0.28, '#e4ded2') + box(-w / 2, -d / 2, Math.min(0.18, w / 4), d, '#e4ded2') + box(w / 2 - Math.min(0.18, w / 4), -d / 2, Math.min(0.18, w / 4), d, '#e4ded2');
    else if (/toilet|sink|basin|tub|bath/.test(key)) s += box(-w * 0.35, -d * 0.3, w * 0.7, d * 0.65, '#eef4f7', Math.min(w, d) * 0.3);
    svg += `<g transform="translate(${o.position.x} ${o.position.z}) rotate(${-o.rotation.y})">${s}</g>`;
  }
  for (const w of walls) svg += line([w.start.x, w.start.z], [w.end.x, w.end.z], w.thickness);
  for (const w of walls) {
    const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z) || 1;
    const u = [(w.end.x - w.start.x) / len, (w.end.z - w.start.z) / len];
    for (const o of w.openings) {
      const at = (d: number, side = 0) => [w.start.x + u[0] * d - u[1] * side, w.start.z + u[1] * d + u[0] * side];
      const a = at(o.offset - o.width / 2), b = at(o.offset + o.width / 2);
      svg += line(a, b, w.thickness + 0.02, '#fff');
      if (o.type === 'window') svg += [-t, 0, t].map((s) => line(at(o.offset - o.width / 2, s), at(o.offset + o.width / 2, s), 0.02)).join('');
      else {
        const e = at(o.offset - o.width / 2, o.width);
        svg += line(a, e, 0.04) + `<path d="M${e} A${o.width} ${o.width} 0 0 0 ${b}" fill="none" stroke="#111" stroke-width="0.015"/>`;
      }
    }
  }
  for (const r of scene.rooms.filter((r) => on(r.floorId)))
    svg += text(r.centerX, r.centerZ, r.name) + text(r.centerX, r.centerZ + 0.3, `(${r.length.toFixed(2)}m x ${r.width.toFixed(2)}m)`, 0.18);
  const dy = z0 - 0.6, dx = x0 - 0.6;
  svg += line([x0, dy], [x1, dy], 0.015) + line([dx, z0], [dx, z1], 0.015)
    + [x0, x1].map((x) => line([x, dy - 0.15], [x, dy + 0.15], 0.02)).join('')
    + [z0, z1].map((z) => line([dx - 0.15, z], [dx + 0.15, z], 0.02)).join('')
    + text((x0 + x1) / 2, dy - 0.1, `${L.toFixed(2)} m`) + text(dx - 0.1, (z0 + z1) / 2, `${W.toFixed(2)} m`, 0.22, -90);
  const level = scene.floors?.find((f) => f.id === floorId)?.index ?? 0;
  const title = ['الدور الأرضي', 'الدور الأول', 'الدور التاني'][level] ?? `الدور ${level}`;
  return { paper, html: `<section><h3 dir="rtl">${title}</h3><main>${view ? `<img src="${view}">` : ''}
<svg width="${(L + 2 * m) * 1000 / scale}mm" height="${(W + 2 * m) * 1000 / scale}mm" viewBox="${x0 - m} ${z0 - m} ${L + 2 * m} ${W + 2 * m}">${svg}</svg></main>
<div>Scale 1:${scale} — اطبعي بحجم 100%</div></section>` };
}

export function openSheets(sheets: { html: string; paper: string }[]): boolean {
  const win = sheets.length ? window.open('', '_blank') : null;
  if (!win) return false;
  win.document.write(`<meta charset="utf-8"><style>@page{size:A4 landscape;margin:8mm}body{margin:0;font-family:Arial;font-weight:bold;text-align:center}section{break-after:page}main{display:flex;gap:6mm;align-items:center;justify-content:center}img{width:125mm}</style>` + sheets.map((s) => s.html).join(''));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
  return true;
}
