import { cloneMaterial, FURNITURE_CATALOG, type FurnitureCatalogItem } from '../data/catalog.ts';
import {
  createRoomWalls,
  DEFAULT_FLOOR_ID,
  getGardenMaterialForStyle,
  getSceneFloors,
  SLAB_THICKNESS,
} from '../data/defaultScene.ts';
import type { SelectionTarget } from '../engine/BuildWiseViewport.ts';
import type { BuildWiseSceneV1, FloorLevel, RoomEntity, SceneObjectEntity } from '../types/scene.ts';

export interface AgentBrief {
  projectName: string;
  landLength: number;
  landWidth: number;
  floors: 1 | 2;
  bedrooms: number;
  bathrooms: number;
  office: boolean;
  dining?: boolean;
  secondKitchen?: boolean;
  ensuites?: number;
  wallColor: string;
  floorColor: string;
  furnitureColor: string;
  garden: 'none' | 'garden' | 'pool';
}

export type RoomKind = 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'office' | 'dining' | 'other';

export interface RoomSpec {
  name: string;
  kind: RoomKind;
  floor: number; // 0 = ground
  length?: number; // metres; when given it is used exactly
  width?: number;
  ensuite?: boolean; // private bathroom attached to this room
  ensuiteLength?: number; // its depth always matches the room
  wallColor?: string;
  floorColor?: string;
  furnitureColor?: string;
  furniture?: string[]; // catalog categories; omit for the default set of this kind
}

export interface AgentSpec {
  projectName: string;
  landLength: number;
  landWidth: number;
  floors: number;
  wallColor: string;
  floorColor: string;
  furnitureColor: string;
  garden: 'none' | 'garden' | 'pool';
  gardenDepth?: number; // metres taken from the land width
  rooms: RoomSpec[];
}

export function specFromBrief(b: AgentBrief): AgentSpec {
  const top = b.floors - 1;
  const rooms: RoomSpec[] = [
    { name: 'الصالة', kind: 'living', floor: 0 },
    { name: 'المطبخ', kind: 'kitchen', floor: 0 },
  ];
  if (b.secondKitchen && top > 0) rooms.push({ name: 'مطبخ فوق', kind: 'kitchen', floor: top });
  if (b.dining) rooms.push({ name: 'السفرة', kind: 'dining', floor: 0 });
  if (b.office) rooms.push({ name: 'المكتب', kind: 'office', floor: 0 });
  for (let i = 0; i < b.bedrooms; i++) {
    rooms.push({ name: `أوضة نوم ${i + 1}`, kind: 'bedroom', floor: top > 1 ? 1 + (i % top) : top, ensuite: i < (b.ensuites ?? 0) });
  }
  for (let i = 0; i < b.bathrooms; i++) {
    rooms.push({ name: `حمام ${i + 1}`, kind: 'bathroom', floor: i === 0 ? 0 : top });
  }
  const { projectName, landLength, landWidth, floors, wallColor, floorColor, furnitureColor, garden } = b;
  return { projectName, landLength, landWidth, floors, wallColor, floorColor, furnitureColor, garden, rooms };
}

export interface AgentStep {
  title: string;
  floorId: string;
  selection: SelectionTarget;
  apply: (scene: BuildWiseSceneV1) => BuildWiseSceneV1;
}

interface PlannedRoom extends RoomSpec {
  id: string;
  length0?: number;
  width0?: number;
  privateBath?: PlannedRoom;
  parent?: PlannedRoom;
  floorId: string;
  length: number; // along x
  width: number; // along z
  centerX: number;
  centerZ: number;
}

const SIZES: Record<RoomKind, [number, number]> = {
  living: [5.2, 4.4],
  kitchen: [3.6, 3.2],
  bedroom: [4.0, 3.6],
  bathroom: [2.6, 2.4],
  office: [3.2, 3.0],
  dining: [5.0, 4.0],
  other: [3.4, 3.0],
};
const ENSUITE_LENGTH = 2;
const bathLength = (r: RoomSpec) => (r.ensuite ? (r.ensuiteLength ?? ENSUITE_LENGTH) : 0);

export const defaultSize = (kind: RoomKind) => ({ length: SIZES[kind][0], width: SIZES[kind][1] });
const gardenDepthOf = (s: AgentSpec) =>
  // a sensible garden even on a very large plot
  s.garden === 'none' ? 0 : (s.gardenDepth ?? Math.min(10, Math.max(3, s.landWidth * 0.28)));

/** The house is kept compact and centred instead of being stretched along a big plot. */
function footprintLength(spec: AgentSpec, rooms: PlannedRoom[]) {
  let longest = 0;
  const perFloor = new Map<string, number>();
  for (const r of rooms) {
    const l = (r.length0 ?? SIZES[r.kind][0]) + bathLength(r);
    longest = Math.max(longest, l);
    perFloor.set(r.floorId, (perFloor.get(r.floorId) ?? 0) + l * (r.width0 ?? SIZES[r.kind][1]));
  }
  const side = Math.sqrt(Math.max(0, ...perFloor.values()) * 1.5);
  return Math.min(spec.landLength, Math.ceil(Math.max(longest, side)));
}

/** Area used on each floor against the land area. The garden counts on the ground floor. */
export function areaByFloor(spec: AgentSpec) {
  const land = spec.landLength * spec.landWidth;
  return Array.from({ length: spec.floors }, (_, floor) => {
    let used = floor === 0 ? gardenDepthOf(spec) * spec.landLength : 0;
    for (const r of spec.rooms) {
      if (Math.min(r.floor, spec.floors - 1) !== floor) continue;
      const d = defaultSize(r.kind);
      used += ((r.length ?? d.length) + bathLength(r)) * (r.width ?? d.width);
    }
    return { floor, used, land };
  });
}

const FURNITURE: Record<RoomKind, [string, number][]> = {
  living: [['sofas', 1], ['storage', 1], ['climate', 1]],
  kitchen: [['kitchen', 1]],
  bedroom: [['beds', 1], ['wardrobes', 1]],
  bathroom: [['bathroom', 2]],
  office: [['office', 2]],
  dining: [['tables', 1], ['climate', 1]],
  other: [],
};

const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
const paint = (id: string, color: string) => ({ ...cloneMaterial(id), color });

/** Row-by-row packing. Only default sizes shrink; sizes the client asked for stay exact. */
function pack(rooms: PlannedRoom[], areaL: number, areaW: number, zStart: number, split: boolean): boolean {
  for (let scale = 1; scale >= 0.6; scale -= 0.05) {
    let x = 0;
    let z = 0;
    let rowDepth = 0;
    let fits = true;
    let row: PlannedRoom[] = [];
    const closeRow = () => {
      for (const r of row) {
        if (r.width0 !== undefined) continue;
        r.width = Number(rowDepth.toFixed(2));
        r.centerZ = Number((zStart + z + r.width / 2).toFixed(3));
      }
      row = [];
    };
    for (const r of rooms) {
      const [l, w] = SIZES[r.kind];
      r.length = Number((r.length0 ?? l * scale).toFixed(2));
      r.width = Number((r.width0 ?? w * scale).toFixed(2));
      const span = r.length + bathLength(r);
      // a room placed after a private bathroom could only be reached through it, so start a new row
      if (x + span > areaL + 0.001 || (split && row[row.length - 1]?.ensuite)) {
        closeRow();
        x = 0;
        z += rowDepth;
        rowDepth = 0;
      }
      if (span > areaL + 0.001 || z + r.width > areaW + 0.001) {
        fits = false;
        break;
      }
      r.centerX = Number((-areaL / 2 + x + r.length / 2).toFixed(3));
      r.centerZ = Number((zStart + z + r.width / 2).toFixed(3));
      row.push(r);
      x += span;
      rowDepth = Math.max(rowDepth, r.width);
    }
    if (fits) {
      closeRow();
      return true;
    }
  }
  return false;
}

function planRooms(spec: AgentSpec, floorIds: string[]): PlannedRoom[] {
  return spec.rooms.map((r) => ({
    ...r,
    id: uid('room'),
    floorId: floorIds[Math.min(Math.max(0, r.floor), floorIds.length - 1)],
    length0: r.length,
    width0: r.width,
    length: 0,
    width: 0,
    centerX: 0,
    centerZ: 0,
  }));
}

/** The private bathroom sits flush against the +x side of its room, with the same depth. */
function ensuiteOf(r: PlannedRoom): PlannedRoom {
  return {
    id: uid('room'), kind: 'bathroom', name: `حمام ${r.name}`, floor: r.floor, floorId: r.floorId,
    length: bathLength(r), width: r.width,
    centerX: r.centerX + r.length / 2 + bathLength(r) / 2, centerZ: r.centerZ,
  };
}

type Side = 'n' | 's' | 'w' | 'e';

/** A door or window as a point on a straight wall line, so both coincident walls get cut. */
export interface Opening {
  type: 'door' | 'window';
  floorId: string;
  axis: 'x' | 'z'; // the direction the wall runs
  line: number; // its fixed coordinate
  at: number; // centre along the wall
  width: number;
  rooms: string[];
}

function edge(r: PlannedRoom, side: Side) {
  const x0 = r.centerX - r.length / 2, x1 = r.centerX + r.length / 2;
  const z0 = r.centerZ - r.width / 2, z1 = r.centerZ + r.width / 2;
  if (side === 'n') return { axis: 'x' as const, line: z0, from: x0, to: x1 };
  if (side === 's') return { axis: 'x' as const, line: z1, from: x0, to: x1 };
  if (side === 'w') return { axis: 'z' as const, line: x0, from: z0, to: z1 };
  return { axis: 'z' as const, line: x1, from: z0, to: z1 };
}
const SIDES: Side[] = ['n', 's', 'w', 'e'];
const OPPOSITE: Record<Side, Side> = { n: 's', s: 'n', w: 'e', e: 'w' };

/** The stretch two rooms share, if it is wide enough for a door. */
function shared(a: PlannedRoom, b: PlannedRoom) {
  for (const side of SIDES) {
    const p = edge(a, side), q = edge(b, OPPOSITE[side]);
    const from = Math.max(p.from, q.from), to = Math.min(p.to, q.to);
    if (Math.abs(p.line - q.line) < 0.05 && to - from >= 1.1) return { axis: p.axis, line: p.line, from, to };
  }
  return null;
}

const isExterior = (r: PlannedRoom, side: Side, floor: PlannedRoom[]) => {
  const p = edge(r, side);
  return floor.every((o) => {
    if (o === r) return true;
    const q = edge(o, OPPOSITE[side]);
    return Math.abs(p.line - q.line) > 0.05 || Math.min(p.to, q.to) - Math.max(p.from, q.from) < 0.05;
  });
};

/** Connects every room with doors (spanning tree), adds an entrance and one window per room. */
export function planOpenings(rooms: PlannedRoom[], groundId: string): Opening[] {
  const out: Opening[] = [];
  for (const floorId of new Set(rooms.map((r) => r.floorId))) {
    const floor = rooms.filter((r) => r.floorId === floorId);
    const main = floor.filter((r) => !r.parent);
    const make = (type: Opening['type'], e: { axis: 'x' | 'z'; line: number; from: number; to: number }, ids: string[]) =>
      out.push({
        type, floorId, axis: e.axis, line: e.line, at: (e.from + e.to) / 2,
        width: Math.min(type === 'door' ? 0.9 : 1.6, (e.to - e.from) * (type === 'door' ? 0.8 : 0.5)), rooms: ids,
      });

    const seen = new Set<PlannedRoom>();
    const queue: PlannedRoom[] = [];
    const visit = (r: PlannedRoom) => { seen.add(r); queue.push(r); };
    const order = [...main].sort((a, b) => Number(b.kind === 'living') - Number(a.kind === 'living'));
    for (const start of order) {
      if (seen.has(start)) continue;
      // ground floor: every separate group gets a way in from outside
      if (floorId === groundId) {
        const side = (['s', 'w', 'e', 'n'] as Side[]).find((x) => isExterior(start, x, floor));
        if (side) make('door', edge(start, side), [start.id]);
      }
      visit(start);
      while (queue.length) {
        // walk through bathrooms only when there is no other way
        const i = Math.max(0, queue.findIndex((r) => r.kind !== 'bathroom'));
        const [current] = queue.splice(i, 1);
        for (const next of main) {
          if (seen.has(next)) continue;
          const e = shared(current, next);
          if (e) { make('door', e, [current.id, next.id]); visit(next); }
        }
      }
    }
    for (const r of floor) {
      if (r.parent) {
        const e = shared(r.parent, r);
        if (e) make('door', e, [r.parent.id, r.id]);
      }
      const side = SIDES.find((x) => {
        const e = edge(r, x);
        return isExterior(r, x, floor) && !out.some((o) => o.floorId === floorId && o.axis === e.axis
          && Math.abs(o.line - e.line) < 0.05 && o.at > e.from && o.at < e.to);
      });
      if (side) make('window', edge(r, side), [r.id]);
    }
  }
  return out;
}

interface Rect { x0: number; x1: number; z0: number; z1: number }
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

/** Space in front of each door that furniture must leave free. */
const doorClearance = (o: Opening): Rect => {
  const h = o.width / 2;
  return o.axis === 'x'
    ? { x0: o.at - h, x1: o.at + h, z0: o.line - 0.8, z1: o.line + 0.8 }
    : { x0: o.line - 0.8, x1: o.line + 0.8, z0: o.at - h, z1: o.at + h };
};

const roomRect = (r: PlannedRoom, inset = 0.12): Rect => ({
  x0: r.centerX - r.length / 2 + inset, x1: r.centerX + r.length / 2 - inset,
  z0: r.centerZ - r.width / 2 + inset, z1: r.centerZ + r.width / 2 - inset,
});

/** Finds a spot with the item's back to a wall, preferring the emptiest long wall. Models face +z at rotation 0. */
export function placeAgainstWall(r: PlannedRoom, dims: { width: number; depth: number }, taken: Rect[], corner = false) {
  const room = roomRect(r);
  const sides = ([['n', 0], ['s', 180], ['w', 90], ['e', -90]] as [Side, number][]).map(([side, rotation]) => {
    const e = edge(r, side);
    const strip: Rect = e.axis === 'x'
      ? { x0: e.from + 0.2, x1: e.to - 0.2, z0: e.line - 0.3, z1: e.line + 0.3 }
      : { x0: e.line - 0.3, x1: e.line + 0.3, z0: e.from + 0.2, z1: e.to - 0.2 };
    const busy = taken.filter((o) => overlaps(strip, o)).length;
    return { side, rotation, score: e.to - e.from - busy * 3 };
  }).sort((a, b) => b.score - a.score);
  for (const { side, rotation } of sides) {
    const along = side === 'n' || side === 's';
    const w = along ? dims.width : dims.depth;
    const d = along ? dims.depth : dims.width;
    const spanX = room.x1 - room.x0 - w, spanZ = room.z1 - room.z0 - d;
    if (spanX < 0 || spanZ < 0) continue;
    for (const t of corner ? [0, 1, 0.15, 0.85] : [0.5, 0.35, 0.65, 0.2, 0.8, 0, 1]) {
      const x0 = side === 'w' ? room.x0 : side === 'e' ? room.x1 - w : room.x0 + spanX * t;
      const z0 = side === 'n' ? room.z0 : side === 's' ? room.z1 - d : room.z0 + spanZ * t;
      const rect = { x0, x1: x0 + w, z0, z1: z0 + d };
      if (!taken.some((o) => overlaps(rect, o))) {
        taken.push(rect);
        return { x: x0 + w / 2, z: z0 + d / 2, rotation };
      }
    }
  }
  return null;
}

type Spot = { x: number; z: number; rotation: number };

/** When no wall is free (many doors, a staircase), the piece may stand away from the walls. */
function placeFloating(r: PlannedRoom, dims: { width: number; depth: number }, taken: Rect[]): Spot | null {
  const room = roomRect(r);
  for (const rotation of [0, 180, 90, -90]) {
    const flat = Math.abs(rotation) !== 90;
    const w = flat ? dims.width : dims.depth, d = flat ? dims.depth : dims.width;
    for (const tz of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      for (const tx of [0.5, 0.3, 0.7, 0.15, 0.85]) {
        const x0 = room.x0 + (room.x1 - room.x0 - w) * tx, z0 = room.z0 + (room.z1 - room.z0 - d) * tz;
        const rect = { x0, x1: x0 + w, z0, z1: z0 + d };
        if (w > room.x1 - room.x0 || d > room.z1 - room.z0 || taken.some((o) => overlaps(rect, o))) continue;
        taken.push(rect);
        return { x: x0 + w / 2, z: z0 + d / 2, rotation };
      }
    }
  }
  return null;
}

/** A spot relative to another piece: `front` along the way it faces, `side` to its right. */
function besideSpot(
  r: PlannedRoom, anchor: Spot, dims: { width: number; depth: number }, front: number, side: number,
  turn: number, taken: Rect[], solid = true,
): Spot | null {
  const a = (anchor.rotation * Math.PI) / 180;
  const x = anchor.x + Math.sin(a) * front + Math.cos(a) * side;
  const z = anchor.z + Math.cos(a) * front - Math.sin(a) * side;
  const rotation = anchor.rotation + turn;
  const flat = Math.abs(rotation % 180) !== 90;
  const w = flat ? dims.width : dims.depth, d = flat ? dims.depth : dims.width;
  const rect = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  const room = roomRect(r, 0.08);
  if (rect.x0 < room.x0 || rect.x1 > room.x1 || rect.z0 < room.z0 || rect.z1 > room.z1) return null;
  if (solid) {
    if (taken.some((o) => overlaps(rect, o))) return null;
    taken.push(rect);
  }
  return { x, z, rotation };
}

function roomStep(r: PlannedRoom, spec: AgentSpec): AgentStep {
  return {
    title: `ببني ${r.name} (${r.length} × ${r.width} م)`,
    floorId: r.floorId,
    selection: { type: 'room', id: r.id },
    apply: (scene) => {
      const walls = createRoomWalls({
        id: r.id, name: r.name, floorId: r.floorId,
        centerX: r.centerX, centerZ: r.centerZ, length: r.length, width: r.width,
        wallHeight: 3, wallThickness: 0.18,
      }).map((w) => ({ ...w, material: paint('mat_plaster_warm_white', r.wallColor ?? spec.wallColor) }));
      const room: RoomEntity = {
        id: r.id, name: r.name, floorId: r.floorId,
        centerX: r.centerX, centerZ: r.centerZ, length: r.length, width: r.width,
        wallHeight: 3, wallThickness: 0.18,
        floorMaterial: paint('mat_wood_european_oak', r.floorColor ?? spec.floorColor),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: walls.map((w) => w.id),
      };
      return { ...scene, rooms: [...scene.rooms, room], walls: [...scene.walls, ...walls] };
    },
  };
}

function openingStep(o: Opening, rooms: PlannedRoom[]): AgentStep {
  const names = o.rooms.map((id) => rooms.find((r) => r.id === id)!.name).join(' و');
  const isDoor = o.type === 'door';
  return {
    title: `بفتح ${isDoor ? 'باب' : 'شباك'} في ${names}`,
    floorId: o.floorId,
    selection: { type: 'room', id: o.rooms[o.rooms.length - 1] },
    apply: (scene) => ({
      ...scene,
      walls: scene.walls.map((w) => {
        if (w.floorId !== o.floorId) return w;
        const fixed = o.axis === 'x' ? 'z' : 'x';
        if (Math.abs(w.start[fixed] - o.line) > 0.05 || Math.abs(w.end[fixed] - o.line) > 0.05) return w;
        const a = w.start[o.axis], b = w.end[o.axis];
        if (o.at - o.width / 2 < Math.min(a, b) - 0.01 || o.at + o.width / 2 > Math.max(a, b) + 0.01) return w;
        return {
          ...w,
          openings: [...w.openings, {
            id: uid('open'), wallId: w.id, type: o.type,
            style: isDoor ? ('single_panel' as const) : ('casement' as const),
            offset: Number(Math.abs(o.at - a).toFixed(2)),
            width: Number(o.width.toFixed(2)),
            height: isDoor ? 2.2 : 1.3,
            sillHeight: isDoor ? 0 : 0.9,
            frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
            panelMaterial: cloneMaterial(isDoor ? 'mat_wood_walnut' : 'mat_glass_clear'),
            swingAngle: 16,
            label: isDoor ? 'باب' : 'شباك',
          }],
        };
      }),
    }),
  };
}

function furnitureStep(
  item: FurnitureCatalogItem, color: string, floorId: string, where: string, x: number, z: number, turn: number,
): AgentStep {
  const id = uid('obj');
  const obj: SceneObjectEntity = {
    id, name: item.name, floorId, category: item.category, sourceType: 'procedural', modelKey: item.key,
    position: { x: Number(x.toFixed(2)), y: item.key === 'ac_split_unit' ? 2.38 : 0, z: Number(z.toFixed(2)) },
    rotation: { x: 0, y: turn, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    baseDimensions: { ...item.dimensions },
    primaryMaterial: paint(item.defaultPrimaryId, color),
    secondaryMaterial: cloneMaterial(item.defaultSecondaryId),
    accentMaterial: item.defaultAccentId ? cloneMaterial(item.defaultAccentId) : undefined,
  };
  return {
    title: `بحط ${item.name} في ${where}`,
    floorId,
    selection: { type: 'object', id },
    apply: (scene) => ({ ...scene, objects: [...scene.objects, obj] }),
  };
}

export function buildPlan(
  spec: AgentSpec,
  current: BuildWiseSceneV1,
): { steps: AgentStep[]; skipped: string[] } | { error: string } {
  const base = getSceneFloors(current)[0];
  const groundId = base?.id ?? DEFAULT_FLOOR_ID;
  const gardenDepth = gardenDepthOf(spec);
  const over = areaByFloor(spec).find((f) => f.used > f.land + 0.01);
  if (over) {
    return { error: `المساحة المطلوبة (${over.used.toFixed(1)} م²) أكبر من الأرض (${over.land.toFixed(1)} م²).` };
  }
  if (spec.rooms.some((r) => [r.length, r.width, r.ensuiteLength].some((v) => v !== undefined && !(v >= 1.5)))) {
    return { error: 'أقل مقاس لأي ضلع 1.5 متر.' };
  }
  if (spec.garden !== 'none' && !(gardenDepth >= 1.5)) return { error: 'عمق الجنينة أقل حاجة 1.5 متر.' };

  const count = Math.min(3, Math.max(1, Math.round(spec.floors)));
  const names = ['Ground Floor', 'First Floor', 'Second Floor'];
  const floors: FloorLevel[] = Array.from({ length: count }, (_, i) => ({
    id: i === 0 ? groundId : uid('floor'), name: names[i], index: i,
    elevation: i * (3 + SLAB_THICKNESS), height: 3,
  }));

  const rooms = planRooms(spec, floors.map((f) => f.id));
  const areaW = spec.landWidth - gardenDepth;
  const packAll = (areaL: number) => floors.every((floor) => {
    const onFloor = rooms.filter((r) => r.floorId === floor.id);
    const deepestFirst = () => [...onFloor].sort((a, b) => (b.width0 ?? SIZES[b.kind][1]) - (a.width0 ?? SIZES[a.kind][1]));
    return [true, false].some((split) => pack(onFloor, areaL, areaW, 0, split) || pack(deepestFirst(), areaL, areaW, 0, split));
  });
  let areaL = footprintLength(spec, rooms);
  if (!packAll(areaL)) {
    areaL = spec.landLength;
    if (!packAll(areaL)) {
      return { error: 'الأرض مش مكفية الطلبات دي بالمقاسات دي. كبّر الأرض، قلّل الأوض، أو زوّد دور.' };
    }
  }
  // centre the house and its garden on the plot
  const houseDepth = Math.max(0, ...rooms.map((r) => r.centerZ + r.width / 2));
  const top = -(houseDepth + gardenDepth) / 2;
  for (const r of rooms) r.centerZ = Number((r.centerZ + top).toFixed(3));
  for (const r of [...rooms]) {
    if (!r.ensuite) continue;
    const bath = ensuiteOf(r);
    bath.parent = r;
    r.privateBath = bath;
    rooms.splice(rooms.indexOf(r) + 1, 0, bath);
  }

  const steps: AgentStep[] = [
    {
      title: `بجهّز أرض ${spec.landLength} × ${spec.landWidth} م`,
      floorId: groundId,
      selection: null,
      apply: (scene) => ({
        ...scene,
        projectName: spec.projectName,
        plotBounds: { width: spec.landLength, depth: spec.landWidth, margin: 0 },
        floors,
        rooms: [], walls: [], columns: [], objects: [], gardens: [],
      }),
    },
  ];

  for (const r of rooms) steps.push(roomStep(r, spec));
  const openings = planOpenings(rooms, groundId);
  for (const o of openings) steps.push(openingStep(o, rooms));

  const skipped: string[] = [];
  for (const r of rooms) {
    const reachable = openings.some((o) => o.type === 'door' && o.rooms.includes(r.id));
    if (!reachable) skipped.push(`مالقيتش مكان لباب في ${r.name}، قرّب المقاسات من اللي جنبها`);
  }
  const taken = new Map<string, Rect[]>(
    floors.map((f) => [f.id, openings.filter((o) => o.floorId === f.id && o.type === 'door').map(doorClearance)]),
  );
  const add = (r: PlannedRoom, item: FurnitureCatalogItem, spot: Spot) => {
    steps.push(furnitureStep(item, r.furnitureColor ?? spec.furnitureColor, r.floorId, r.name, spot.x, spot.z, spot.rotation));
    return { item, spot };
  };
  const byKey = (key: string) => FURNITURE_CATALOG.find((i) => i.key === key);
  const put = (r: PlannedRoom, items: FurnitureCatalogItem[], label: string, corner = false) => {
    // try each candidate until one fits, so small rooms get the smaller model
    for (const item of items) {
      const spot = placeAgainstWall(r, item.dimensions, taken.get(r.floorId)!, corner);
      if (spot) return add(r, item, spot);
    }
    // a living room without somewhere to sit is not finished
    if (items[0]?.category === 'sofas') {
      for (const item of [...items].sort((a, b) => a.dimensions.width - b.dimensions.width).concat(byKey('chair_lounge') ?? [])) {
        const spot = placeFloating(r, item.dimensions, taken.get(r.floorId)!);
        if (spot) return add(r, item, spot);
      }
    }
    if (label) skipped.push(`${label} مالقاش مكان في ${r.name}`);
    return null;
  };

  /** The pieces that make a room feel finished, placed around the main item. */
  const decorate = (r: PlannedRoom, placed: { item: FurnitureCatalogItem; spot: Spot }[]) => {
    const used = taken.get(r.floorId)!;
    const near = (anchor: { item: FurnitureCatalogItem; spot: Spot }, key: string, front: number, side: number, turn = 0, solid = true) => {
      const item = byKey(key);
      if (!item) return;
      const spot = besideSpot(r, anchor.spot, item.dimensions, front, side, turn, used, solid);
      if (spot) add(r, item, spot);
    };
    const extra = (key: string) => {
      const item = byKey(key);
      if (item) put(r, [item], '', true);
    };
    const find = (category: string) => placed.find((p) => p.item.category === category);
    const sofa = find('sofas'), bed = find('beds'), desk = find('office'), kitchen = find('kitchen');
    if (sofa) {
      const d = sofa.item.dimensions.depth / 2;
      near(sofa, 'decor_area_rug', d + 0.5, 0, 0, false);
      near(sofa, 'table_coffee_travertine', d + 0.75, 0);
    }
    if (bed) {
      const side = bed.item.dimensions.width / 2 + 0.3;
      const back = -bed.item.dimensions.depth / 2 + 0.3;
      near(bed, 'table_side_round', back, side);
      near(bed, 'table_side_round', back, -side);
    }
    if (desk) near(desk, 'office_chair_ergonomic', desk.item.dimensions.depth / 2 + 0.4, 0, 180);
    if (desk) extra('storage_bookshelf');
    if (kitchen && !r.furniture) extra('kitchen_fridge_french');
    if (r.kind === 'bathroom' && !r.furniture) extra('bath_toilet_modern');
    if (r.kind === 'living' || r.kind === 'bedroom' || r.kind === 'office') extra('plant_fiddle_leaf');
  };

  // a stair run on every floor that has another one above it
  const stairs = FURNITURE_CATALOG.filter((i) => i.key === 'arch_floating_stairs');
  for (const floor of floors.slice(0, -1)) {
    const onFloor = rooms.filter((r) => r.floorId === floor.id && !r.parent && r.kind !== 'bathroom');
    const host = onFloor.find((r) => r.kind === 'living') ?? onFloor[0];
    if (host && stairs.length) put(host, stairs, 'السلم', true);
  }

  const chair = FURNITURE_CATALOG.find((i) => i.key === 'chair_dining');
  const table = FURNITURE_CATALOG.find((i) => i.key === 'table_dining_oak');
  for (const r of rooms) {
    if (r.kind === 'dining' && table && chair && r.length >= 3 && r.width >= 2.8) {
      const color = r.furnitureColor ?? spec.furnitureColor;
      const add = (item: FurnitureCatalogItem, dx: number, dz: number, turn: number) =>
        steps.push(furnitureStep(item, color, r.floorId, r.name, r.centerX + dx, r.centerZ + dz, turn));
      add(table, 0, 0, 0);
      for (const dx of [-0.55, 0.55]) {
        add(chair, dx, -0.8, 0);
        add(chair, dx, 0.8, 180);
      }
      taken.get(r.floorId)!.push({ x0: r.centerX - 1.2, x1: r.centerX + 1.2, z0: r.centerZ - 1.15, z1: r.centerZ + 1.15 });
    }
    const wanted: [string, number][] = r.furniture ? r.furniture.map((c) => [c, 1]) : FURNITURE[r.kind];
    const placed: { item: FurnitureCatalogItem; spot: Spot }[] = [];
    for (const [category, count] of wanted) {
      // the dining table is already placed with its chairs above
      if (r.kind === 'dining' && category === 'tables' && r.length >= 3 && r.width >= 2.8) continue;
      // the desk chair goes in front of the desk, not against a wall
      const items = FURNITURE_CATALOG.filter((i) => i.category === category && i.key !== 'office_chair_ergonomic');
      const n = category === 'office' ? Math.min(count, 1) : count;
      for (let k = 0; k < Math.min(n, items.length); k++) {
        const got = put(r, items.slice(k), items[k].name);
        if (got) placed.push(got);
      }
    }
    decorate(r, placed);
  }

  if (spec.garden !== 'none') {
    const id = uid('garden');
    const depth = gardenDepth;
    const centerZ = top + houseDepth + depth / 2 + 0.15;
    steps.push({
      title: spec.garden === 'pool' ? 'بعمل الجنينة وحمام السباحة' : 'بعمل الجنينة',
      floorId: groundId,
      selection: { type: 'garden', id },
      apply: (scene) => ({
        ...scene,
        gardens: [{
          id, name: 'الجنينة', centerX: 0, centerZ, length: Math.min(spec.landLength, Math.max(areaL, 8)), width: depth,
          surfaceStyle: 'lawn', surfaceMaterial: getGardenMaterialForStyle('lawn'),
          hasHedgeBorder: true, hasPathway: true, hasPool: spec.garden === 'pool',
        }],
      }),
    });
  }

  return { steps, skipped };
}
