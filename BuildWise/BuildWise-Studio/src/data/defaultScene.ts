import type {
  BuildWiseSceneV1,
  FloorLevel,
  GardenSurfaceStyle,
  GardenZoneEntity,
  PBRMaterialConfig,
  PlotBounds,
  RoomEntity,
  WallEntity,
} from '../types/scene.ts';
import { cloneMaterial } from './catalog.ts';

export const DEFAULT_FLOOR_ID = 'floor_0';
export const SLAB_THICKNESS = 0.16;

export function getGardenMaterialForStyle(style: GardenSurfaceStyle): PBRMaterialConfig {
  switch (style) {
    case 'deck':
      return cloneMaterial('mat_garden_deck');
    case 'pavers':
      return cloneMaterial('mat_garden_pavers');
    case 'courtyard_gravel': {
      const m = cloneMaterial('mat_stone_travertine');
      m.name = 'Courtyard Gravel';
      m.color = '#C0B7A8';
      m.roughness = 0.94;
      m.tileScale = 1.9;
      return m;
    }
    case 'lawn':
    default:
      return cloneMaterial('mat_garden_lawn');
  }
}

/** Clamp a rectangular garden zone strictly inside the build plot boundary. */
export function clampGardenToPlot(
  plot: PlotBounds,
  centerX: number,
  centerZ: number,
  length: number,
  width: number
): { centerX: number; centerZ: number; length: number; width: number; clamped: boolean } {
  const maxL = Math.max(2, plot.width - 0.3);
  const maxW = Math.max(2, plot.depth - 0.3);
  const safeL = Math.min(Math.max(2, length), maxL);
  const safeW = Math.min(Math.max(2, width), maxW);

  const halfPlotW = plot.width / 2;
  const halfPlotD = plot.depth / 2;
  const minX = -halfPlotW + safeL / 2 + 0.15;
  const maxX = halfPlotW - safeL / 2 - 0.15;
  const minZ = -halfPlotD + safeW / 2 + 0.15;
  const maxZ = halfPlotD - safeW / 2 - 0.15;

  const safeX = Number(Math.max(minX, Math.min(maxX, centerX)).toFixed(3));
  const safeZ = Number(Math.max(minZ, Math.min(maxZ, centerZ)).toFixed(3));
  const clamped =
    Math.abs(safeX - centerX) > 0.005 ||
    Math.abs(safeZ - centerZ) > 0.005 ||
    Math.abs(safeL - length) > 0.005 ||
    Math.abs(safeW - width) > 0.005;

  return { centerX: safeX, centerZ: safeZ, length: safeL, width: safeW, clamped };
}

export interface PlotAreaStats {
  plotArea: number;
  builtArea: number;
  gardenArea: number;
  remainingArea: number;
  builtPercent: number;
  gardenPercent: number;
  coveragePercent: number;
}

/**
 * Calculates ground-level land allocation strictly from the plot bounds so homeowners
 * can balance built house footprint vs garden space without an architect.
 */
export function computePlotAreaStats(scene: BuildWiseSceneV1): PlotAreaStats {
  const plot = getPlotBounds(scene);
  const plotArea = plot.width * plot.depth;
  const floors = getSceneFloors(scene);
  const groundId = floors[0]?.id ?? DEFAULT_FLOOR_ID;

  // Count ground-floor footprint so stacked upper stories don't double-count land area
  const builtArea = scene.rooms
    .filter((r) => (r.floorId ?? groundId) === groundId)
    .reduce((sum, r) => sum + r.length * r.width, 0);

  const gardenArea = (scene.gardens ?? []).reduce((sum, g) => sum + g.length * g.width, 0);
  const remainingArea = Math.max(0, plotArea - builtArea - gardenArea);
  const builtPercent = plotArea > 0 ? Math.min(100, (builtArea / plotArea) * 100) : 0;
  const gardenPercent = plotArea > 0 ? Math.min(100 - builtPercent, (gardenArea / plotArea) * 100) : 0;
  const coveragePercent = plotArea > 0 ? ((builtArea + gardenArea) / plotArea) * 100 : 0;

  return {
    plotArea,
    builtArea,
    gardenArea,
    remainingArea,
    builtPercent,
    gardenPercent,
    coveragePercent,
  };
}

export function getSceneFloors(scene: BuildWiseSceneV1): FloorLevel[] {
  if (scene.floors && scene.floors.length > 0) {
    return [...scene.floors].sort((a, b) => a.index - b.index);
  }
  return [
    {
      id: DEFAULT_FLOOR_ID,
      name: 'Ground Floor',
      index: 0,
      elevation: 0,
      height: scene.rooms[0]?.wallHeight ?? 3.0,
    },
  ];
}

export function getFloorElevation(scene: BuildWiseSceneV1, floorId?: string): number {
  const floors = getSceneFloors(scene);
  if (!floorId) return floors[0]?.elevation ?? 0;
  return floors.find((f) => f.id === floorId)?.elevation ?? 0;
}

export function getPlotBounds(scene: BuildWiseSceneV1): PlotBounds {
  if (scene.plotBounds && scene.plotBounds.width >= 4 && scene.plotBounds.depth >= 4) {
    return scene.plotBounds;
  }
  // Auto-size plot cleanly around existing rooms if loaded from an older export
  let maxX = 7.5;
  let maxZ = 5.5;
  for (const r of scene.rooms) {
    maxX = Math.max(maxX, Math.abs(r.centerX) + r.length / 2 + 1.4);
    maxZ = Math.max(maxZ, Math.abs(r.centerZ) + r.width / 2 + 1.4);
  }
  return {
    width: Math.max(12, Math.ceil(maxX * 2)),
    depth: Math.max(10, Math.ceil(maxZ * 2)),
    margin: 0.4,
  };
}

/** Clamp a rectangular room center & size strictly inside the build plot boundary. */
export function clampRoomToPlot(
  plot: PlotBounds,
  centerX: number,
  centerZ: number,
  length: number,
  width: number
): { centerX: number; centerZ: number; length: number; width: number; clamped: boolean } {
  const maxL = Math.max(2, plot.width - 0.2);
  const maxW = Math.max(2, plot.depth - 0.2);
  const safeL = Math.min(Math.max(2, length), maxL);
  const safeW = Math.min(Math.max(2, width), maxW);

  const halfPlotW = plot.width / 2;
  const halfPlotD = plot.depth / 2;
  const minX = -halfPlotW + safeL / 2;
  const maxX = halfPlotW - safeL / 2;
  const minZ = -halfPlotD + safeW / 2;
  const maxZ = halfPlotD - safeW / 2;

  const safeX = Number(Math.max(minX, Math.min(maxX, centerX)).toFixed(3));
  const safeZ = Number(Math.max(minZ, Math.min(maxZ, centerZ)).toFixed(3));
  const clamped =
    Math.abs(safeX - centerX) > 0.005 ||
    Math.abs(safeZ - centerZ) > 0.005 ||
    Math.abs(safeL - length) > 0.005 ||
    Math.abs(safeW - width) > 0.005;

  return { centerX: safeX, centerZ: safeZ, length: safeL, width: safeW, clamped };
}

/** Clamp an object position (accounting for half footprint) inside the build plot boundary. */
export function clampPointToPlot(
  plot: PlotBounds,
  x: number,
  z: number,
  padX = 0.25,
  padZ = 0.25
): { x: number; z: number; clamped: boolean } {
  const maxX = Math.max(0.5, plot.width / 2 - padX);
  const maxZ = Math.max(0.5, plot.depth / 2 - padZ);
  const sx = Number(Math.max(-maxX, Math.min(maxX, x)).toFixed(3));
  const sz = Number(Math.max(-maxZ, Math.min(maxZ, z)).toFixed(3));
  return { x: sx, z: sz, clamped: Math.abs(sx - x) > 0.005 || Math.abs(sz - z) > 0.005 };
}

export function createRoomWalls(
  room: Pick<RoomEntity, 'id' | 'name' | 'floorId' | 'centerX' | 'centerZ' | 'length' | 'width' | 'wallHeight' | 'wallThickness'>,
  wallMaterial = cloneMaterial('mat_plaster_warm_white')
): WallEntity[] {
  const halfL = room.length / 2;
  const halfW = room.width / 2;
  const x0 = Number((room.centerX - halfL).toFixed(3));
  const x1 = Number((room.centerX + halfL).toFixed(3));
  const z0 = Number((room.centerZ - halfW).toFixed(3));
  const z1 = Number((room.centerZ + halfW).toFixed(3));
  const fid = room.floorId ?? DEFAULT_FLOOR_ID;

  return [
    {
      id: `${room.id}_wall_n`,
      name: `${room.name} North Wall`,
      roomId: room.id,
      floorId: fid,
      start: { x: x0, z: z0 },
      end: { x: x1, z: z0 },
      height: room.wallHeight,
      thickness: room.wallThickness,
      material: { ...wallMaterial },
      openings: [],
    },
    {
      id: `${room.id}_wall_e`,
      name: `${room.name} East Wall`,
      roomId: room.id,
      floorId: fid,
      start: { x: x1, z: z0 },
      end: { x: x1, z: z1 },
      height: room.wallHeight,
      thickness: room.wallThickness,
      material: { ...wallMaterial },
      openings: [],
    },
    {
      id: `${room.id}_wall_s`,
      name: `${room.name} South Wall`,
      roomId: room.id,
      floorId: fid,
      start: { x: x1, z: z1 },
      end: { x: x0, z: z1 },
      height: room.wallHeight,
      thickness: room.wallThickness,
      material: { ...wallMaterial },
      openings: [],
    },
    {
      id: `${room.id}_wall_w`,
      name: `${room.name} West Wall`,
      roomId: room.id,
      floorId: fid,
      start: { x: x0, z: z1 },
      end: { x: x0, z: z0 },
      height: room.wallHeight,
      thickness: room.wallThickness,
      material: { ...wallMaterial },
      openings: [],
    },
  ];
}

export function createStarterScene(
  projectId = 'proj_villa_atelier',
  projectName = 'Atelier Courtyard Residence'
): BuildWiseSceneV1 {
  const livingId = 'room_living';
  const diningId = 'room_dining';

  const livingFloor = cloneMaterial('mat_wood_herringbone');
  const diningFloor = cloneMaterial('mat_stone_travertine');
  const ceilingMat = cloneMaterial('mat_plaster_warm_white');
  ceilingMat.color = '#F2F0EC';
  ceilingMat.roughness = 0.92;

  const plasterWall = cloneMaterial('mat_plaster_warm_white');
  const darkBronzeFrame = cloneMaterial('mat_metal_blackened_steel');
  const oakDoor = cloneMaterial('mat_wood_walnut');
  const clearGlass = cloneMaterial('mat_glass_clear');

  // Living Room: x in [-5.2, 1.2], z in [-2.6, 2.6] (6.4 x 5.2 m)
  // Dining/Kitchen: x in [1.2, 6.0], z in [-2.6, 2.6] (4.8 x 5.2 m)
  const walls: WallEntity[] = [
    // Exterior North Wall (Living) with large panoramic window
    {
      id: 'wall_ext_north_living',
      name: 'Living North Facade',
      roomId: livingId,
      start: { x: -5.2, z: -2.6 },
      end: { x: 1.2, z: -2.6 },
      height: 3.0,
      thickness: 0.22,
      material: { ...plasterWall },
      openings: [
        {
          id: 'open_living_panoramic',
          wallId: 'wall_ext_north_living',
          type: 'window',
          style: 'panoramic_fixed',
          offset: 3.2,
          width: 3.6,
          height: 2.35,
          sillHeight: 0.35,
          frameMaterial: { ...darkBronzeFrame },
          panelMaterial: { ...clearGlass },
          label: 'Panoramic Garden Window',
        },
      ],
    },
    // Exterior North Wall (Dining/Kitchen) with casement window
    {
      id: 'wall_ext_north_dining',
      name: 'Kitchen North Facade',
      roomId: diningId,
      start: { x: 1.2, z: -2.6 },
      end: { x: 6.0, z: -2.6 },
      height: 3.0,
      thickness: 0.22,
      material: { ...plasterWall },
      openings: [
        {
          id: 'open_kitchen_window',
          wallId: 'wall_ext_north_dining',
          type: 'window',
          style: 'casement',
          offset: 2.4,
          width: 1.8,
          height: 1.35,
          sillHeight: 1.05,
          frameMaterial: { ...darkBronzeFrame },
          panelMaterial: { ...clearGlass },
          label: 'Kitchen Casement Window',
        },
      ],
    },
    // Exterior West Wall (Living) with French patio doors
    {
      id: 'wall_ext_west_living',
      name: 'Living West Gallery Wall',
      roomId: livingId,
      start: { x: -5.2, z: 2.6 },
      end: { x: -5.2, z: -2.6 },
      height: 3.0,
      thickness: 0.22,
      material: { ...plasterWall },
      openings: [
        {
          id: 'open_patio_french',
          wallId: 'wall_ext_west_living',
          type: 'door',
          style: 'double_french',
          offset: 2.6,
          width: 1.8,
          height: 2.4,
          sillHeight: 0,
          frameMaterial: { ...darkBronzeFrame },
          panelMaterial: { ...clearGlass },
          swingAngle: 22,
          label: 'Terrace French Doors',
        },
      ],
    },
    // Exterior East Wall (Dining) with entry door
    {
      id: 'wall_ext_east_dining',
      name: 'Dining East Wall',
      roomId: diningId,
      start: { x: 6.0, z: -2.6 },
      end: { x: 6.0, z: 2.6 },
      height: 3.0,
      thickness: 0.22,
      material: { ...cloneMaterial('mat_stone_travertine') },
      openings: [
        {
          id: 'open_entry_door',
          wallId: 'wall_ext_east_dining',
          type: 'door',
          style: 'single_panel',
          offset: 3.9,
          width: 0.96,
          height: 2.25,
          sillHeight: 0,
          frameMaterial: { ...darkBronzeFrame },
          panelMaterial: { ...oakDoor },
          swingAngle: 18,
          label: 'Entry Timber Door',
        },
      ],
    },
    // Shared Interior Partition between Living & Dining (with wide architectural doorway)
    {
      id: 'wall_int_partition',
      name: 'Living–Dining Partition',
      roomId: livingId,
      start: { x: 1.2, z: -2.6 },
      end: { x: 1.2, z: 2.6 },
      height: 3.0,
      thickness: 0.16,
      isPartition: true,
      material: { ...cloneMaterial('mat_plaster_warm_white'), color: '#E3DED6' },
      openings: [
        {
          id: 'open_interior_portal',
          wallId: 'wall_int_partition',
          type: 'door',
          style: 'glass_pivot',
          offset: 2.7,
          width: 2.1,
          height: 2.45,
          sillHeight: 0,
          frameMaterial: { ...darkBronzeFrame },
          panelMaterial: { ...clearGlass },
          swingAngle: 0,
          label: 'Open Glass Portal',
        },
      ],
    },
  ];

  // Low South Cutaway/Sill walls omitted on front side for crisp architectural dollhouse visibility;
  // users can add/close full South enclosure anytime with 1 click in Rooms & Build!
  const rooms: RoomEntity[] = [
    {
      id: livingId,
      name: 'Living Lounge',
      centerX: -2.0,
      centerZ: 0,
      length: 6.4,
      width: 5.2,
      wallHeight: 3.0,
      wallThickness: 0.22,
      floorMaterial: livingFloor,
      ceilingMaterial: { ...ceilingMat },
      showCeiling: false,
      wallIds: ['wall_ext_north_living', 'wall_ext_west_living', 'wall_int_partition'],
    },
    {
      id: diningId,
      name: 'Dining & Kitchen',
      centerX: 3.6,
      centerZ: 0,
      length: 4.8,
      width: 5.2,
      wallHeight: 3.0,
      wallThickness: 0.22,
      floorMaterial: diningFloor,
      ceilingMaterial: { ...ceilingMat },
      showCeiling: false,
      wallIds: ['wall_ext_north_dining', 'wall_ext_east_dining', 'wall_int_partition'],
    },
  ];

  return {
    schemaVersion: '1.0.0',
    engine: 'BuildWise3DEngine',
    units: 'meters',
    projectId,
    projectName,
    description:
      'Open-plan living lounge and travertine dining kitchen suite with panoramic glazing, French doors, and curated contemporary furniture.',
    updatedAt: new Date().toISOString(),
    plotBounds: {
      width: 16.0,
      depth: 13.0,
      margin: 0.4,
    },
    floors: [
      {
        id: DEFAULT_FLOOR_ID,
        name: 'Ground Floor',
        index: 0,
        elevation: 0,
        height: 3.0,
      },
    ],
    gardens: [
      {
        id: 'garden_front_courtyard',
        name: 'Front Courtyard Garden',
        centerX: 0.4,
        centerZ: 4.5,
        length: 11.2,
        width: 3.6,
        surfaceStyle: 'lawn',
        surfaceMaterial: getGardenMaterialForStyle('lawn'),
        hasHedgeBorder: true,
        hasPathway: true,
        hasPool: false,
      },
    ],
    rooms,
    walls,
    columns: [
      {
        id: 'col_architectural_01',
        name: 'Travertine Column',
        shape: 'circular',
        position: { x: 1.2, y: 0, z: 2.35 },
        width: 0.34,
        depth: 0.34,
        height: 3.0,
        material: cloneMaterial('mat_stone_travertine'),
      },
    ],
    objects: [
      {
        id: 'obj_rug_living',
        name: 'Living Area Wool Rug',
        category: 'decor',
        sourceType: 'procedural',
        modelKey: 'decor_area_rug',
        position: { x: -2.05, y: 0.005, z: 0.1 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1.15, y: 1, z: 1.1 },
        baseDimensions: { width: 3.2, depth: 2.4, height: 0.02 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_paint_mineral_grey'),
      },
      {
        id: 'obj_sofa_main',
        name: 'L-Shape Sectional Sofa',
        category: 'sofas',
        sourceType: 'procedural',
        modelKey: 'sofa_sectional',
        position: { x: -2.25, y: 0, z: -0.75 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 2.95, depth: 1.75, height: 0.78 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_wood_walnut'),
        accentMaterial: cloneMaterial('mat_fabric_charcoal'),
      },
      {
        id: 'obj_coffee_table',
        name: 'Travertine Coffee Table',
        category: 'tables',
        sourceType: 'procedural',
        modelKey: 'table_coffee_travertine',
        position: { x: -1.85, y: 0, z: 0.6 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.35, depth: 0.75, height: 0.36 },
        primaryMaterial: cloneMaterial('mat_stone_travertine'),
        secondaryMaterial: cloneMaterial('mat_stone_travertine'),
      },
      {
        id: 'obj_vase_trio',
        name: 'Travertine Vase Trio',
        category: 'decor',
        sourceType: 'procedural',
        modelKey: 'decor_vase_trio',
        position: { x: -1.78, y: 0.36, z: 0.56 },
        rotation: { x: 0, y: 18, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.44, depth: 0.24, height: 0.34 },
        primaryMaterial: cloneMaterial('mat_stone_travertine'),
        secondaryMaterial: cloneMaterial('mat_ceramic_porcelain'),
        accentMaterial: cloneMaterial('mat_wood_walnut'),
      },
      {
        id: 'obj_lounge_chair',
        name: 'Cognac Lounge Chair',
        category: 'chairs',
        sourceType: 'procedural',
        modelKey: 'chair_lounge',
        position: { x: -3.85, y: 0, z: 0.95 },
        rotation: { x: 0, y: 52, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.78, depth: 0.82, height: 0.74 },
        primaryMaterial: cloneMaterial('mat_leather_cognac'),
        secondaryMaterial: cloneMaterial('mat_wood_walnut'),
      },
      {
        id: 'obj_side_table',
        name: 'Carrara Side Table',
        category: 'tables',
        sourceType: 'procedural',
        modelKey: 'table_side_round',
        position: { x: -0.35, y: 0, z: -0.85 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.48, depth: 0.48, height: 0.52 },
        primaryMaterial: cloneMaterial('mat_marble_carrara'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_arc_lamp',
        name: 'Brass Arc Floor Lamp',
        category: 'lighting',
        sourceType: 'procedural',
        modelKey: 'light_floor_arc',
        position: { x: -4.25, y: 0, z: -1.4 },
        rotation: { x: 0, y: -38, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.15, depth: 0.42, height: 1.88 },
        primaryMaterial: cloneMaterial('mat_metal_brass'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
        accentMaterial: cloneMaterial('mat_marble_carrara'),
      },
      {
        id: 'obj_credenza',
        name: 'Walnut Media Credenza',
        category: 'storage',
        sourceType: 'procedural',
        modelKey: 'storage_credenza',
        position: { x: 0.85, y: 0, z: -1.1 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 0.82, y: 1, z: 1 },
        baseDimensions: { width: 2.1, depth: 0.48, height: 0.66 },
        primaryMaterial: cloneMaterial('mat_wood_walnut'),
        secondaryMaterial: cloneMaterial('mat_marble_carrara'),
        accentMaterial: cloneMaterial('mat_metal_blackened_steel'),
      },
      {
        id: 'obj_curtains_north',
        name: 'Living Sheer Linen Drapery',
        category: 'curtains',
        sourceType: 'procedural',
        modelKey: 'curtain_drapery',
        position: { x: -2.0, y: 0, z: -2.32 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1.5, y: 1.0, z: 1 },
        baseDimensions: { width: 2.6, depth: 0.16, height: 2.75 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_plant_corner',
        name: 'Fiddle-Leaf Fig Tree',
        category: 'plants',
        sourceType: 'procedural',
        modelKey: 'plant_fiddle_leaf',
        position: { x: 0.45, y: 0, z: 1.85 },
        rotation: { x: 0, y: 25, z: 0 },
        scale: { x: 1.08, y: 1.08, z: 1.08 },
        baseDimensions: { width: 0.72, depth: 0.72, height: 1.55 },
        primaryMaterial: cloneMaterial('mat_ceramic_porcelain'),
        secondaryMaterial: cloneMaterial('mat_wood_walnut'),
      },
      {
        id: 'obj_mirror_living',
        name: 'Arched Brass Floor Mirror',
        category: 'mirrors',
        sourceType: 'procedural',
        modelKey: 'mirror_arched_brass',
        position: { x: -4.98, y: 0, z: 1.95 },
        rotation: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.92, depth: 0.08, height: 2.0 },
        primaryMaterial: cloneMaterial('mat_metal_brass'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
      },
      {
        id: 'obj_ac_living_split',
        name: 'Living Wall-Mount Split AC',
        category: 'climate',
        sourceType: 'procedural',
        modelKey: 'ac_split_unit',
        position: { x: 0.99, y: 2.38, z: -1.78 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.06, depth: 0.24, height: 0.31 },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
      },
      {
        id: 'obj_art_east',
        name: 'Relief Plaster Artwork',
        category: 'decor',
        sourceType: 'procedural',
        modelKey: 'decor_wall_art',
        position: { x: 5.83, y: 1.65, z: -0.5 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1.1, y: 1.1, z: 1 },
        baseDimensions: { width: 1.4, depth: 0.06, height: 1.0 },
        primaryMaterial: cloneMaterial('mat_wood_european_oak'),
        secondaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        accentMaterial: cloneMaterial('mat_paint_mineral_grey'),
      },
      // Dining & Kitchen Suite
      {
        id: 'obj_kitchen_run',
        name: 'Walnut & Carrara Kitchen Run',
        category: 'kitchen',
        sourceType: 'procedural',
        modelKey: 'kitchen_cabinet_run',
        position: { x: 3.6, y: 0, z: -2.1 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1.25, y: 1, z: 1 },
        baseDimensions: { width: 2.6, depth: 0.7, height: 0.92 },
        primaryMaterial: cloneMaterial('mat_wood_walnut'),
        secondaryMaterial: cloneMaterial('mat_marble_carrara'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_dining_table',
        name: 'European Oak Dining Table',
        category: 'tables',
        sourceType: 'procedural',
        modelKey: 'table_dining_oak',
        position: { x: 3.55, y: 0, z: 0.45 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 2.2, depth: 1.0, height: 0.75 },
        primaryMaterial: cloneMaterial('mat_wood_european_oak'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
      },
      {
        id: 'obj_dining_chair_1',
        name: 'Dining Chair North A',
        category: 'chairs',
        sourceType: 'procedural',
        modelKey: 'chair_dining',
        position: { x: 2.95, y: 0, z: -0.22 },
        rotation: { x: 0, y: 8, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.54, depth: 0.54, height: 0.79 },
        primaryMaterial: cloneMaterial('mat_wood_european_oak'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
      },
      {
        id: 'obj_dining_chair_2',
        name: 'Dining Chair North B',
        category: 'chairs',
        sourceType: 'procedural',
        modelKey: 'chair_dining',
        position: { x: 4.15, y: 0, z: -0.22 },
        rotation: { x: 0, y: -6, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.54, depth: 0.54, height: 0.79 },
        primaryMaterial: cloneMaterial('mat_wood_european_oak'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
      },
      {
        id: 'obj_dining_chair_3',
        name: 'Dining Chair South A',
        category: 'chairs',
        sourceType: 'procedural',
        modelKey: 'chair_dining',
        position: { x: 2.95, y: 0, z: 1.12 },
        rotation: { x: 0, y: 174, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.54, depth: 0.54, height: 0.79 },
        primaryMaterial: cloneMaterial('mat_wood_european_oak'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
      },
      {
        id: 'obj_dining_chair_4',
        name: 'Dining Chair South B',
        category: 'chairs',
        sourceType: 'procedural',
        modelKey: 'chair_dining',
        position: { x: 4.15, y: 0, z: 1.12 },
        rotation: { x: 0, y: -172, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.54, depth: 0.54, height: 0.79 },
        primaryMaterial: cloneMaterial('mat_wood_european_oak'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
      },
      {
        id: 'obj_pendant_dining',
        name: 'Linear Brass Pendant',
        category: 'lighting',
        sourceType: 'procedural',
        modelKey: 'light_pendant_brass',
        position: { x: 3.55, y: 2.1, z: 0.45 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.35, depth: 0.24, height: 0.78 },
        primaryMaterial: cloneMaterial('mat_metal_brass'),
        secondaryMaterial: cloneMaterial('mat_plaster_warm_white'),
      },
      // Starter Courtyard Garden furnishings
      {
        id: 'obj_garden_olive',
        name: 'Mediterranean Olive Tree',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_olive_tree',
        position: { x: -3.6, y: 0, z: 4.35 },
        rotation: { x: 0, y: 20, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.85, depth: 1.85, height: 2.65 },
        primaryMaterial: cloneMaterial('mat_stone_travertine'),
        secondaryMaterial: cloneMaterial('mat_wood_walnut'),
      },
      {
        id: 'obj_garden_pergola',
        name: 'Louvered Garden Pergola',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_pergola_lounge',
        position: { x: 3.55, y: 0, z: 4.55 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 3.4, depth: 2.8, height: 2.65 },
        primaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
        secondaryMaterial: cloneMaterial('mat_garden_deck'),
      },
      {
        id: 'obj_garden_sofa',
        name: 'Teak Patio Lounge Sofa',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_outdoor_sofa',
        position: { x: 3.55, y: 0, z: 4.45 },
        rotation: { x: 0, y: 180, z: 0 },
        scale: { x: 0.95, y: 1, z: 1 },
        baseDimensions: { width: 2.2, depth: 0.95, height: 0.74 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_garden_deck'),
        accentMaterial: cloneMaterial('mat_velvet_emerald'),
      },
      {
        id: 'obj_garden_bollards',
        name: 'Warm Garden Bollards (Set of 3)',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_bollard_lights',
        position: { x: -1.15, y: 0, z: 4.5 },
        rotation: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 2.4, depth: 0.25, height: 0.68 },
        primaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
      },
    ],
    lighting: {
      preset: 'daylight',
      sunAzimuth: 138,
      sunElevation: 42,
      sunIntensity: 2.6,
      ambientIntensity: 0.65,
      hdriPreset: 'sky_clear',
      exposure: 1.12,
      whiteBalance: 5600,
      fogEnabled: true,
      interiorLights: [
        {
          id: 'lgt_living_softbox',
          name: 'Living Ceiling Softbox',
          type: 'area',
          position: { x: -2.0, y: 2.85, z: 0 },
          target: { x: -2.0, y: 0, z: 0 },
          intensity: 18,
          colorTemperature: 4000,
          width: 2.4,
          height: 1.6,
          enabled: true,
        },
        {
          id: 'lgt_dining_pendant',
          name: 'Dining Pendant Warm Glow',
          type: 'point',
          position: { x: 3.55, y: 1.98, z: 0.45 },
          intensity: 12,
          colorTemperature: 2900,
          enabled: true,
        },
      ],
    },
    camera: {
      position: { x: -6.5, y: 5.2, z: 8.8 },
      target: { x: 0.2, y: 0.9, z: -0.2 },
      focalLength: 32,
    },
    cameraPresets: [
      {
        id: 'cam_hero',
        name: 'Architectural Hero',
        position: { x: -6.5, y: 5.2, z: 8.8 },
        target: { x: 0.2, y: 0.9, z: -0.2 },
        focalLength: 32,
      },
      {
        id: 'cam_living_eye',
        name: 'Living Eye-Level',
        position: { x: -4.5, y: 1.55, z: 2.2 },
        target: { x: -1.6, y: 1.0, z: -0.8 },
        focalLength: 24,
      },
      {
        id: 'cam_dining_eye',
        name: 'Dining Perspective',
        position: { x: 1.85, y: 1.6, z: 2.35 },
        target: { x: 3.8, y: 0.95, z: -0.85 },
        focalLength: 28,
      },
      {
        id: 'cam_plan',
        name: 'Top Plan View',
        position: { x: 0.4, y: 14.5, z: 0.2 },
        target: { x: 0.4, y: 0, z: 0 },
        focalLength: 38,
      },
    ],
    renderSettings: {
      width: 1920,
      height: 1080,
      samples: 256,
      denoiser: 'OPENIMAGEDENOISE',
      colorManagement: 'AgX',
      look: 'AgX - Medium High Contrast',
      maxBounces: 8,
      useGpu: true,
      exposureEV: 0.0,
      whiteBalanceKelvin: 5600,
    },
  };
}

export function createBlankStudioScene(
  projectId: string,
  projectName: string,
  length = 6.0,
  width = 5.0,
  height = 3.0,
  thickness = 0.2
): BuildWiseSceneV1 {
  const roomId = 'room_main';
  const walls = createRoomWalls({
    id: roomId,
    name: 'Main Studio',
    centerX: 0,
    centerZ: 0,
    length,
    width,
    wallHeight: height,
    wallThickness: thickness,
  });

  // Leave south wall omitted by default? No, keep all 4 walls and add a window + door so user sees real geometric openings immediately
  walls[0].openings.push({
    id: 'open_main_win',
    wallId: walls[0].id,
    type: 'window',
    style: 'sliding_modern',
    offset: length / 2,
    width: Math.min(2.2, length * 0.45),
    height: 1.5,
    sillHeight: 0.9,
    frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
    panelMaterial: cloneMaterial('mat_glass_clear'),
    label: 'North Window',
  });
  walls[1].openings.push({
    id: 'open_main_door',
    wallId: walls[1].id,
    type: 'door',
    style: 'single_panel',
    offset: width / 2,
    width: 0.95,
    height: 2.2,
    sillHeight: 0,
    frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
    panelMaterial: cloneMaterial('mat_wood_walnut'),
    swingAngle: 15,
    label: 'Entry Door',
  });

  return {
    schemaVersion: '1.0.0',
    engine: 'BuildWise3DEngine',
    units: 'meters',
    projectId,
    projectName,
    description: 'Custom parametric architectural room starting layout.',
    updatedAt: new Date().toISOString(),
    plotBounds: {
      width: Math.max(10, Math.ceil(length + 4)),
      depth: Math.max(8, Math.ceil(width + 4)),
      margin: 0.4,
    },
    floors: [
      {
        id: DEFAULT_FLOOR_ID,
        name: 'Ground Floor',
        index: 0,
        elevation: 0,
        height,
      },
    ],
    rooms: [
      {
        id: roomId,
        name: 'Main Studio',
        floorId: DEFAULT_FLOOR_ID,
        centerX: 0,
        centerZ: 0,
        length,
        width,
        wallHeight: height,
        wallThickness: thickness,
        floorMaterial: cloneMaterial('mat_wood_european_oak'),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: walls.map((w) => w.id),
      },
    ],
    walls,
    columns: [],
    objects: [],
    lighting: {
      preset: 'daylight',
      sunAzimuth: 130,
      sunElevation: 45,
      sunIntensity: 2.5,
      ambientIntensity: 0.65,
      hdriPreset: 'sky_clear',
      exposure: 1.1,
      whiteBalance: 5600,
      fogEnabled: true,
      interiorLights: [
        {
          id: 'lgt_main_area',
          name: 'Ceiling Softbox',
          type: 'area',
          position: { x: 0, y: height - 0.15, z: 0 },
          target: { x: 0, y: 0, z: 0 },
          intensity: 16,
          colorTemperature: 4200,
          width: 2.0,
          height: 1.5,
          enabled: true,
        },
      ],
    },
    camera: {
      position: { x: -length * 0.9, y: height * 1.9, z: width * 1.6 },
      target: { x: 0, y: 0.9, z: 0 },
      focalLength: 32,
    },
    cameraPresets: [
      {
        id: 'cam_overview',
        name: 'Overview',
        position: { x: -length * 0.9, y: height * 1.9, z: width * 1.6 },
        target: { x: 0, y: 0.9, z: 0 },
        focalLength: 32,
      },
      {
        id: 'cam_interior',
        name: 'Interior Eye-Level',
        position: { x: -length * 0.35, y: 1.55, z: width * 0.35 },
        target: { x: length * 0.15, y: 1.0, z: -width * 0.25 },
        focalLength: 24,
      },
      {
        id: 'cam_plan',
        name: 'Top Plan View',
        position: { x: 0, y: Math.max(length, width) * 1.8, z: 0.05 },
        target: { x: 0, y: 0, z: 0 },
        focalLength: 40,
      },
    ],
    renderSettings: {
      width: 1920,
      height: 1080,
      samples: 256,
      denoiser: 'OPENIMAGEDENOISE',
      colorManagement: 'AgX',
      look: 'AgX - Medium High Contrast',
      maxBounces: 8,
      useGpu: true,
      exposureEV: 0.0,
      whiteBalanceKelvin: 5600,
    },
  };
}

export type SmartHomeTemplateId = 'courtyard_villa' | 'two_story_pool' | 'garden_apartment';

/**
 * Generates complete, realistic, architect-free starter homes with balanced plot & garden ratios.
 */
export function createSmartHomeTemplate(preset: SmartHomeTemplateId): BuildWiseSceneV1 {
  const stamp = Date.now().toString(36).slice(-5);

  if (preset === 'courtyard_villa') {
    return createStarterScene(`proj_villa_${stamp}`, 'Courtyard Garden Villa');
  }

  if (preset === 'two_story_pool') {
    const base = createStarterScene(`proj_pool_villa_${stamp}`, '2-Story Pool Villa');
    const upperFloorId = 'floor_1';
    const elev = 3.16;

    base.description =
      'Two-story contemporary residence featuring a private swimming pool garden, upper master suite with en-suite spa bathroom, walk-in dressing room, cantilevered glass balcony, custom arched/circular/bay windows, and split AC units.';
    base.plotBounds = { width: 17.0, depth: 14.0, margin: 0.4 };

    // Upgrade garden to include a real sunken swimming pool
    base.gardens = [
      {
        id: 'garden_pool_terrace',
        name: 'Pool & Lawn Garden',
        centerX: 0.4,
        centerZ: 4.8,
        length: 12.6,
        width: 4.0,
        surfaceStyle: 'lawn',
        surfaceMaterial: getGardenMaterialForStyle('lawn'),
        hasHedgeBorder: true,
        hasPathway: true,
        hasPool: true,
        poolLength: 5.4,
        poolWidth: 2.5,
      },
    ];

    // Replace pergola area with twin loungers and Italian cypress framing
    base.objects = base.objects.filter(
      (o) => o.id !== 'obj_garden_pergola' && o.id !== 'obj_garden_sofa'
    );
    base.objects.push(
      {
        id: 'obj_pool_lounger_1',
        name: 'Poolside Resort Lounger A',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_sun_lounger',
        position: { x: 5.7, y: 0, z: 4.15 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.82, depth: 2.05, height: 0.68 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_garden_deck'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_pool_lounger_2',
        name: 'Poolside Resort Lounger B',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_sun_lounger',
        position: { x: 5.7, y: 0, z: 5.35 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.82, depth: 2.05, height: 0.68 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_garden_deck'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_cypress_gate',
        name: 'Italian Cypress Pair',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_cypress_pair',
        position: { x: -4.95, y: 0, z: 5.9 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.45, depth: 0.72, height: 2.9 },
        primaryMaterial: cloneMaterial('mat_stone_travertine'),
        secondaryMaterial: cloneMaterial('mat_garden_lawn'),
      }
    );

    // Add stacked First Floor with Master Bedroom & Study
    base.floors = [
      ...base.floors!,
      {
        id: upperFloorId,
        name: 'First Floor',
        index: 1,
        elevation: elev,
        height: 2.9,
      },
    ];

    // Master Suite Bedroom (x in [-5.6, 0.8], z in [-2.6, 2.6])
    const masterId = 'room_master_upper';
    const masterWalls = createRoomWalls({
      id: masterId,
      name: 'Master Suite',
      floorId: upperFloorId,
      centerX: -2.4,
      centerZ: 0,
      length: 6.4,
      width: 5.2,
      wallHeight: 2.9,
      wallThickness: 0.2,
    });
    // Omit south wall for cutaway facing the cantilevered glass balcony
    const keptMasterWalls = masterWalls.filter((w) => !w.id.endsWith('_wall_s'));
    keptMasterWalls[0].openings.push({
      id: 'open_master_arch_win',
      wallId: keptMasterWalls[0].id,
      type: 'window',
      style: 'arched_mullion',
      offset: 3.2,
      width: 2.2,
      height: 2.15,
      sillHeight: 0.45,
      frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
      panelMaterial: cloneMaterial('mat_glass_clear'),
      label: 'Arched Garden Window',
    });
    // Door from Master Suite east wall into En-Suite Bathroom
    const masterEastWall = keptMasterWalls.find((w) => w.id.endsWith('_wall_e'))!;
    masterEastWall.openings.push({
      id: 'open_master_to_bath',
      wallId: masterEastWall.id,
      type: 'door',
      style: 'frosted_glass',
      offset: 4.1,
      width: 0.92,
      height: 2.24,
      sillHeight: 0,
      frameMaterial: cloneMaterial('mat_metal_brass'),
      panelMaterial: cloneMaterial('mat_glass_frosted'),
      swingAngle: 12,
      label: 'Frosted Privacy Bath Door',
    });

    // En-Suite Master Bathroom (x in [0.8, 4.0], z in [-2.6, 2.6])
    const bathId = 'room_master_bath';
    const bathWalls = createRoomWalls({
      id: bathId,
      name: 'En-Suite Bathroom',
      floorId: upperFloorId,
      centerX: 2.4,
      centerZ: 0,
      length: 3.2,
      width: 5.2,
      wallHeight: 2.9,
      wallThickness: 0.2,
    });
    // Share west wall with Master Suite and omit south wall for cutaway clarity
    const keptBathWalls = bathWalls.filter(
      (w) => !w.id.endsWith('_wall_s') && !w.id.endsWith('_wall_w')
    );
    keptBathWalls[0].openings.push({
      id: 'open_bath_round_win',
      wallId: keptBathWalls[0].id,
      type: 'window',
      style: 'circular_porthole',
      offset: 1.6,
      width: 1.05,
      height: 1.05,
      sillHeight: 1.35,
      frameMaterial: cloneMaterial('mat_metal_brass'),
      panelMaterial: cloneMaterial('mat_glass_clear'),
      label: 'Circular Spa Window',
    });
    const bathEastWall = keptBathWalls.find((w) => w.id.endsWith('_wall_e'))!;
    bathEastWall.openings.push({
      id: 'open_bath_to_dressing',
      wallId: bathEastWall.id,
      type: 'door',
      style: 'frosted_glass',
      offset: 4.1,
      width: 0.92,
      height: 2.24,
      sillHeight: 0,
      frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
      panelMaterial: cloneMaterial('mat_glass_frosted'),
      swingAngle: 0,
      label: 'Dressing Frosted Glass Door',
    });

    // Walk-In Dressing Room (x in [4.0, 7.6], z in [-2.6, 2.6])
    const dressingId = 'room_master_dressing';
    const dressingWalls = createRoomWalls({
      id: dressingId,
      name: 'Walk-In Dressing Room',
      floorId: upperFloorId,
      centerX: 5.8,
      centerZ: 0,
      length: 3.6,
      width: 5.2,
      wallHeight: 2.9,
      wallThickness: 0.2,
    });
    // Share west wall with Bathroom and omit south wall for cutaway clarity
    const keptDressingWalls = dressingWalls.filter(
      (w) => !w.id.endsWith('_wall_s') && !w.id.endsWith('_wall_w')
    );
    keptDressingWalls[0].openings.push({
      id: 'open_dressing_bay_win',
      wallId: keptDressingWalls[0].id,
      type: 'window',
      style: 'bay_window',
      offset: 1.5,
      width: 1.45,
      height: 1.6,
      sillHeight: 0.65,
      frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
      panelMaterial: cloneMaterial('mat_glass_clear'),
      label: 'Dressing Bay Window',
    });

    base.rooms.push(
      {
        id: masterId,
        name: 'Master Suite',
        floorId: upperFloorId,
        centerX: -2.4,
        centerZ: 0,
        length: 6.4,
        width: 5.2,
        wallHeight: 2.9,
        wallThickness: 0.2,
        floorMaterial: cloneMaterial('mat_wood_european_oak'),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: keptMasterWalls.map((w) => w.id),
      },
      {
        id: bathId,
        name: 'En-Suite Bathroom',
        floorId: upperFloorId,
        centerX: 2.4,
        centerZ: 0,
        length: 3.2,
        width: 5.2,
        wallHeight: 2.9,
        wallThickness: 0.2,
        floorMaterial: cloneMaterial('mat_marble_carrara'),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: [masterEastWall.id, ...keptBathWalls.map((w) => w.id)],
      },
      {
        id: dressingId,
        name: 'Walk-In Dressing Room',
        floorId: upperFloorId,
        centerX: 5.8,
        centerZ: 0,
        length: 3.6,
        width: 5.2,
        wallHeight: 2.9,
        wallThickness: 0.2,
        floorMaterial: cloneMaterial('mat_wood_herringbone'),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: [bathEastWall.id, ...keptDressingWalls.map((w) => w.id)],
      }
    );
    base.walls.push(...keptMasterWalls, ...keptBathWalls, ...keptDressingWalls);

    base.objects.push(
      // Master Suite Bedroom Furnishings
      {
        id: 'obj_upper_canopy_bed',
        name: 'Architectural Canopy Bed',
        floorId: upperFloorId,
        category: 'beds',
        sourceType: 'procedural',
        modelKey: 'bed_canopy_modern',
        position: { x: -2.4, y: 0, z: -0.95 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.92, depth: 2.22, height: 2.15 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
        accentMaterial: cloneMaterial('mat_wood_walnut'),
      },
      {
        id: 'obj_upper_armchair',
        name: 'Emerald Barrel Armchair',
        floorId: upperFloorId,
        category: 'chairs',
        sourceType: 'procedural',
        modelKey: 'chair_armchair_velvet',
        position: { x: -0.5, y: 0, z: 0.85 },
        rotation: { x: 0, y: -38, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.84, depth: 0.82, height: 0.76 },
        primaryMaterial: cloneMaterial('mat_velvet_emerald'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_upper_chandelier',
        name: 'Sculptural Ring Chandelier',
        floorId: upperFloorId,
        category: 'lighting',
        sourceType: 'procedural',
        modelKey: 'light_chandelier_rings',
        position: { x: -2.4, y: 2.25, z: 0.35 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.1, depth: 1.1, height: 0.92 },
        primaryMaterial: cloneMaterial('mat_metal_brass'),
        secondaryMaterial: cloneMaterial('mat_plaster_warm_white'),
      },
      {
        id: 'obj_upper_master_ac',
        name: 'Master Split AC Unit',
        floorId: upperFloorId,
        category: 'climate',
        sourceType: 'procedural',
        modelKey: 'ac_split_unit',
        position: { x: -5.36, y: 2.38, z: -1.1 },
        rotation: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.06, depth: 0.24, height: 0.31 },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
      },
      // Cantilevered Upper-Floor Glass Balcony overlooking the pool garden
      {
        id: 'obj_upper_balcony',
        name: 'Master Glass Balcony',
        floorId: upperFloorId,
        category: 'architecture',
        sourceType: 'procedural',
        modelKey: 'arch_balcony_glass',
        position: { x: -2.4, y: 0, z: 3.4 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 4.6, depth: 1.6, height: 1.22 },
        primaryMaterial: cloneMaterial('mat_garden_pavers'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
        accentMaterial: cloneMaterial('mat_glass_clear'),
      },
      // En-Suite Master Bathroom Fixtures
      {
        id: 'obj_bath_tub',
        name: 'Freestanding Soaking Tub',
        floorId: upperFloorId,
        category: 'bathroom',
        sourceType: 'procedural',
        modelKey: 'bath_tub_freestanding',
        position: { x: 2.4, y: 0, z: -1.65 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.72, depth: 0.85, height: 0.86 },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
        accentMaterial: cloneMaterial('mat_wood_walnut'),
      },
      {
        id: 'obj_bath_shower',
        name: 'Frosted Glass Walk-In Rain Shower',
        floorId: upperFloorId,
        category: 'bathroom',
        sourceType: 'procedural',
        modelKey: 'bath_shower_glass',
        position: { x: 1.48, y: 0, z: -0.1 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.22, depth: 1.12, height: 2.22 },
        primaryMaterial: cloneMaterial('mat_glass_frosted'),
        secondaryMaterial: cloneMaterial('mat_marble_carrara'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_bath_vanity',
        name: 'Double Marble Vanity & Mirrors',
        floorId: upperFloorId,
        category: 'bathroom',
        sourceType: 'procedural',
        modelKey: 'bath_vanity_double',
        position: { x: 3.62, y: 0, z: -0.35 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.82, depth: 0.56, height: 1.82 },
        primaryMaterial: cloneMaterial('mat_wood_walnut'),
        secondaryMaterial: cloneMaterial('mat_marble_carrara'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_bath_toilet',
        name: 'Wall-Hung Modern Toilet',
        floorId: upperFloorId,
        category: 'bathroom',
        sourceType: 'procedural',
        modelKey: 'bath_toilet_modern',
        position: { x: 3.55, y: 0, z: 2.05 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.46, depth: 0.7, height: 1.12 },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        secondaryMaterial: cloneMaterial('mat_stone_travertine'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_bath_towel_rail',
        name: 'Heated Brass Towel Rack',
        floorId: upperFloorId,
        category: 'bathroom',
        sourceType: 'procedural',
        modelKey: 'bath_towel_rail',
        position: { x: 3.55, y: 0, z: -2.42 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.56, depth: 0.14, height: 1.48 },
        primaryMaterial: cloneMaterial('mat_metal_brass'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
      },
      // Walk-In Dressing Room Furnishings
      {
        id: 'obj_dressing_closet',
        name: 'L-Shape Walk-In Closet System',
        floorId: upperFloorId,
        category: 'dressing',
        sourceType: 'procedural',
        modelKey: 'dressing_closet_lshape',
        position: { x: 6.92, y: 0, z: 0.45 },
        rotation: { x: 0, y: -90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 3.1, depth: 1.45, height: 2.35 },
        primaryMaterial: cloneMaterial('mat_wood_walnut'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_dressing_island',
        name: 'Glass-Top Jewelry Island',
        floorId: upperFloorId,
        category: 'dressing',
        sourceType: 'procedural',
        modelKey: 'dressing_island_glass',
        position: { x: 5.55, y: 0, z: 0.25 },
        rotation: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.44, depth: 0.84, height: 0.82 },
        primaryMaterial: cloneMaterial('mat_wood_walnut'),
        secondaryMaterial: cloneMaterial('mat_fabric_boucle'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      },
      {
        id: 'obj_dressing_vanity',
        name: 'Lit Makeup Vanity & Stool',
        floorId: upperFloorId,
        category: 'dressing',
        sourceType: 'procedural',
        modelKey: 'dressing_vanity_desk',
        position: { x: 4.48, y: 0, z: -0.65 },
        rotation: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.25, depth: 0.82, height: 1.65 },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
        accentMaterial: cloneMaterial('mat_fabric_boucle'),
      },
      {
        id: 'obj_dressing_ac_tower',
        name: 'Floor-Standing Tower AC',
        floorId: upperFloorId,
        category: 'climate',
        sourceType: 'procedural',
        modelKey: 'ac_tower_modern',
        position: { x: 7.12, y: 0, z: 2.18 },
        rotation: { x: 0, y: -45, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 0.48, depth: 0.4, height: 1.82 },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
        secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
        accentMaterial: cloneMaterial('mat_metal_brass'),
      }
    );

    base.camera = {
      position: { x: -9.5, y: 8.2, z: 13.8 },
      target: { x: 0.2, y: 2.1, z: 1.2 },
      focalLength: 30,
    };
    return base;
  }

  // 'garden_apartment': Cozy compact plot with living/dining, bedroom, and private stone terrace garden
  const livingId = 'room_apt_living';
  const bedId = 'room_apt_bed';
  const livingWalls = createRoomWalls({
    id: livingId,
    name: 'Living & Kitchen',
    floorId: DEFAULT_FLOOR_ID,
    centerX: -2.1,
    centerZ: -1.4,
    length: 5.4,
    width: 4.8,
    wallHeight: 2.9,
    wallThickness: 0.18,
  }).filter((w) => !w.id.endsWith('_wall_s'));

  livingWalls[0].openings.push({
    id: 'open_apt_win',
    wallId: livingWalls[0].id,
    type: 'window',
    style: 'panoramic_fixed',
    offset: 2.7,
    width: 2.6,
    height: 1.9,
    sillHeight: 0.5,
    frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
    panelMaterial: cloneMaterial('mat_glass_clear'),
    label: 'Living Panoramic Window',
  });

  const bedWalls = createRoomWalls({
    id: bedId,
    name: 'Private Bedroom',
    floorId: DEFAULT_FLOOR_ID,
    centerX: 2.6,
    centerZ: -1.4,
    length: 4.0,
    width: 4.8,
    wallHeight: 2.9,
    wallThickness: 0.18,
  }).filter((w) => !w.id.endsWith('_wall_s') && !w.id.endsWith('_wall_w'));

  bedWalls[0].openings.push({
    id: 'open_apt_bed_win',
    wallId: bedWalls[0].id,
    type: 'window',
    style: 'casement',
    offset: 2.0,
    width: 1.6,
    height: 1.35,
    sillHeight: 0.9,
    frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
    panelMaterial: cloneMaterial('mat_glass_clear'),
    label: 'Bedroom Window',
  });

  return {
    schemaVersion: '1.0.0',
    engine: 'BuildWise3DEngine',
    units: 'meters',
    projectId: `proj_apt_${stamp}`,
    projectName: 'Compact Garden Apartment',
    description:
      'Efficient 1-story apartment floorplan with curved cloud sofa, waterfall kitchen island, bedroom suite, and private stone paver patio garden.',
    updatedAt: new Date().toISOString(),
    plotBounds: { width: 11.4, depth: 10.2, margin: 0.4 },
    floors: [
      {
        id: DEFAULT_FLOOR_ID,
        name: 'Ground Floor',
        index: 0,
        elevation: 0,
        height: 2.9,
      },
    ],
    gardens: [
      {
        id: 'garden_apt_patio',
        name: 'Private Patio Garden',
        centerX: -0.1,
        centerZ: 2.65,
        length: 9.4,
        width: 3.1,
        surfaceStyle: 'pavers',
        surfaceMaterial: getGardenMaterialForStyle('pavers'),
        hasHedgeBorder: true,
        hasPathway: false,
        hasPool: false,
      },
    ],
    rooms: [
      {
        id: livingId,
        name: 'Living & Kitchen',
        floorId: DEFAULT_FLOOR_ID,
        centerX: -2.1,
        centerZ: -1.4,
        length: 5.4,
        width: 4.8,
        wallHeight: 2.9,
        wallThickness: 0.18,
        floorMaterial: cloneMaterial('mat_wood_herringbone'),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: livingWalls.map((w) => w.id),
      },
      {
        id: bedId,
        name: 'Private Bedroom',
        floorId: DEFAULT_FLOOR_ID,
        centerX: 2.6,
        centerZ: -1.4,
        length: 4.0,
        width: 4.8,
        wallHeight: 2.9,
        wallThickness: 0.18,
        floorMaterial: cloneMaterial('mat_wood_european_oak'),
        ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
        showCeiling: false,
        wallIds: bedWalls.map((w) => w.id),
      },
    ],
    walls: [...livingWalls, ...bedWalls],
    columns: [],
    objects: [
      {
        id: 'obj_apt_sofa',
        name: 'Curved Cloud Bouclé Sofa',
        category: 'sofas',
        sourceType: 'procedural',
        modelKey: 'sofa_curved_boucle',
        position: { x: -2.3, y: 0, z: -2.4 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 0.9, y: 1, z: 0.9 },
        baseDimensions: { width: 2.65, depth: 1.15, height: 0.78 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_metal_brass'),
        accentMaterial: cloneMaterial('mat_velvet_emerald'),
      },
      {
        id: 'obj_apt_island',
        name: 'Waterfall Island & Bar Stools',
        category: 'kitchen',
        sourceType: 'procedural',
        modelKey: 'kitchen_island_bar',
        position: { x: -1.9, y: 0, z: -0.2 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 0.92, y: 1, z: 0.92 },
        baseDimensions: { width: 2.4, depth: 1.15, height: 0.94 },
        primaryMaterial: cloneMaterial('mat_wood_walnut'),
        secondaryMaterial: cloneMaterial('mat_marble_carrara'),
        accentMaterial: cloneMaterial('mat_leather_cognac'),
      },
      {
        id: 'obj_apt_bed',
        name: 'Upholstered King Bed',
        category: 'beds',
        sourceType: 'procedural',
        modelKey: 'bed_platform_queen',
        position: { x: 2.65, y: 0, z: -2.2 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 0.9, y: 1, z: 0.9 },
        baseDimensions: { width: 2.1, depth: 2.25, height: 1.15 },
        primaryMaterial: cloneMaterial('mat_fabric_boucle'),
        secondaryMaterial: cloneMaterial('mat_wood_european_oak'),
      },
      {
        id: 'obj_apt_planter',
        name: 'Raised Stone Planter Bed',
        category: 'garden',
        sourceType: 'procedural',
        modelKey: 'garden_planter_box',
        position: { x: -2.8, y: 0, z: 3.3 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { width: 1.9, depth: 0.62, height: 0.78 },
        primaryMaterial: cloneMaterial('mat_stone_travertine'),
        secondaryMaterial: cloneMaterial('mat_garden_lawn'),
      },
      {
        id: 'obj_apt_round_table',
        name: 'Round Marble Dining Table',
        category: 'tables',
        sourceType: 'procedural',
        modelKey: 'table_dining_round_marble',
        position: { x: 2.2, y: 0, z: 2.6 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 0.85, y: 1, z: 0.85 },
        baseDimensions: { width: 1.45, depth: 1.45, height: 0.75 },
        primaryMaterial: cloneMaterial('mat_marble_carrara'),
        secondaryMaterial: cloneMaterial('mat_wood_walnut'),
      },
    ],
    lighting: {
      preset: 'golden_hour',
      sunAzimuth: 148,
      sunElevation: 38,
      sunIntensity: 2.5,
      ambientIntensity: 0.7,
      hdriPreset: 'sky_golden',
      exposure: 1.1,
      whiteBalance: 5400,
      fogEnabled: true,
      interiorLights: [
        {
          id: 'lgt_apt_soft',
          name: 'Living Ceiling Softbox',
          type: 'area',
          position: { x: -2.1, y: 2.75, z: -1.4 },
          target: { x: -2.1, y: 0, z: -1.4 },
          intensity: 16,
          colorTemperature: 3800,
          width: 2.0,
          height: 1.5,
          enabled: true,
        },
      ],
    },
    camera: {
      position: { x: -6.8, y: 6.2, z: 9.2 },
      target: { x: 0.1, y: 0.8, z: 0.3 },
      focalLength: 30,
    },
    cameraPresets: [
      {
        id: 'cam_apt_hero',
        name: 'Patio Overview',
        position: { x: -6.8, y: 6.2, z: 9.2 },
        target: { x: 0.1, y: 0.8, z: 0.3 },
        focalLength: 30,
      },
      {
        id: 'cam_apt_plan',
        name: 'Top Plan View',
        position: { x: 0, y: 15.5, z: 0.2 },
        target: { x: 0, y: 0, z: 0.3 },
        focalLength: 38,
      },
    ],
    renderSettings: {
      width: 1920,
      height: 1080,
      samples: 256,
      denoiser: 'OPENIMAGEDENOISE',
      colorManagement: 'AgX',
      look: 'AgX - Medium High Contrast',
      maxBounces: 8,
      useGpu: true,
      exposureEV: 0.0,
      whiteBalanceKelvin: 5400,
    },
  };
}
