export type MaterialCategory =
  | 'paint'
  | 'wood'
  | 'marble'
  | 'stone'
  | 'ceramic'
  | 'metal'
  | 'glass'
  | 'fabric'
  | 'leather'
  | 'concrete'
  | 'plaster';

export interface PBRMaterialConfig {
  id: string;
  name: string;
  category: MaterialCategory;
  color: string; // Hex e.g. "#EAE6DF"
  roughness: number; // 0..1
  metalness: number; // 0..1
  normalScale: number; // 0..2
  displacementScale: number; // 0..0.1
  transmission: number; // 0..1
  ior: number; // 1.0..2.5
  opacity: number; // 0..1
  tileScale: number; // UV repeat per meter
  texturePattern:
    | 'solid'
    | 'wood_plank'
    | 'wood_herringbone'
    | 'marble_carrara'
    | 'travertine'
    | 'ceramic_tile'
    | 'concrete'
    | 'brushed_metal'
    | 'linen_fabric'
    | 'leather_grain'
    | 'plaster'
    | 'brick'
    | 'grass'
    | 'water'
    | 'pavers';
  emissive?: string;
  emissiveIntensity?: number;
}

export interface Vector3Tuple {
  x: number;
  y: number;
  z: number;
}

export type OpeningType = 'door' | 'window';

export type DoorStyle =
  | 'single_panel'
  | 'flush_modern'
  | 'double_french'
  | 'glass_pivot'
  | 'frosted_glass';

export type WindowStyle =
  | 'casement'
  | 'sliding_modern'
  | 'panoramic_fixed'
  | 'arched_mullion'
  | 'circular_porthole'
  | 'bay_window';

export interface WallOpening {
  id: string;
  wallId: string;
  type: OpeningType;
  style: DoorStyle | WindowStyle;
  /** Distance along wall center-axis from wall start point (meters) */
  offset: number;
  /** Width of opening (meters) */
  width: number;
  /** Height of opening (meters) */
  height: number;
  /** Height from floor Y=0 to bottom of opening (0 for doors, e.g. 0.9 for windows) */
  sillHeight: number;
  frameMaterial?: PBRMaterialConfig;
  panelMaterial?: PBRMaterialConfig;
  swingAngle?: number; // degrees for doors (visual only)
  label?: string;
}

export interface PlotBounds {
  width: number; // total buildable width along X (meters)
  depth: number; // total buildable depth along Z (meters)
  margin: number; // setback margin visualization inside plot (meters)
}

export interface FloorLevel {
  id: string;
  name: string;
  index: number; // 0 = Ground, 1 = First Floor, etc.
  elevation: number; // world Y elevation of finished floor top surface (meters)
  height: number; // clear ceiling height (meters)
}

export type FloorViewMode = 'all' | 'active_only' | 'ghost_below';

export interface WallEntity {
  id: string;
  name: string;
  roomId?: string;
  floorId?: string;
  start: { x: number; z: number };
  end: { x: number; z: number };
  height: number; // meters
  thickness: number; // meters
  isPartition?: boolean;
  material: PBRMaterialConfig;
  exteriorMaterial?: PBRMaterialConfig;
  openings: WallOpening[];
}

export interface RoomEntity {
  id: string;
  name: string;
  floorId?: string;
  centerX: number; // meters
  centerZ: number; // meters
  length: number; // along X axis (meters)
  width: number; // along Z axis (meters)
  wallHeight: number; // meters
  wallThickness: number; // meters
  floorMaterial: PBRMaterialConfig;
  ceilingMaterial: PBRMaterialConfig;
  showCeiling: boolean;
  wallIds: string[];
}

export interface ColumnEntity {
  id: string;
  name: string;
  floorId?: string;
  shape: 'rectangular' | 'circular';
  position: Vector3Tuple;
  width: number; // meters (diameter if circular)
  depth: number; // meters
  height: number; // meters
  material: PBRMaterialConfig;
}

export type GardenSurfaceStyle = 'lawn' | 'deck' | 'pavers' | 'courtyard_gravel';

export interface GardenZoneEntity {
  id: string;
  name: string;
  centerX: number; // meters
  centerZ: number; // meters
  length: number; // X meters
  width: number; // Z meters
  surfaceStyle: GardenSurfaceStyle;
  surfaceMaterial: PBRMaterialConfig;
  hasHedgeBorder: boolean;
  hasPathway: boolean;
  hasPool: boolean;
  poolLength?: number;
  poolWidth?: number;
}

export type AssetCategory =
  | 'sofas'
  | 'beds'
  | 'chairs'
  | 'tables'
  | 'office'
  | 'wardrobes'
  | 'kitchen'
  | 'bathroom'
  | 'dressing'
  | 'climate'
  | 'storage'
  | 'lighting'
  | 'curtains'
  | 'mirrors'
  | 'plants'
  | 'decor'
  | 'architecture'
  | 'garden';

export type FurnitureModelKey =
  | 'sofa_sectional'
  | 'sofa_modern_3seat'
  | 'sofa_curved_boucle'
  | 'bed_platform_queen'
  | 'bed_canopy_modern'
  | 'chair_lounge'
  | 'chair_dining'
  | 'chair_armchair_velvet'
  | 'table_dining_oak'
  | 'table_dining_round_marble'
  | 'table_coffee_travertine'
  | 'table_side_round'
  | 'wardrobe_fluted'
  | 'wardrobe_glass_boutique'
  | 'kitchen_cabinet_run'
  | 'kitchen_island_bar'
  | 'storage_credenza'
  | 'storage_bookshelf'
  | 'light_pendant_brass'
  | 'light_floor_arc'
  | 'light_chandelier_rings'
  | 'curtain_drapery'
  | 'mirror_arched_brass'
  | 'plant_fiddle_leaf'
  | 'decor_vase_trio'
  | 'decor_wall_art'
  | 'decor_area_rug'
  | 'arch_floating_stairs'
  | 'arch_skylight_frame'
  | 'arch_balcony_glass'
  | 'garden_olive_tree'
  | 'garden_cypress_pair'
  | 'garden_pergola_lounge'
  | 'garden_outdoor_sofa'
  | 'garden_sun_lounger'
  | 'garden_planter_box'
  | 'garden_bollard_lights'
  | 'bath_tub_freestanding'
  | 'bath_vanity_double'
  | 'bath_shower_glass'
  | 'bath_toilet_modern'
  | 'bath_towel_rail'
  | 'dressing_closet_lshape'
  | 'dressing_island_glass'
  | 'dressing_vanity_desk'
  | 'ac_split_unit'
  | 'ac_tower_modern'
  | 'office_desk_executive'
  | 'office_chair_ergonomic'
  | 'kitchen_fridge_french'
  | 'light_wall_sconce'
  | 'storage_entry_console'
  | 'decor_fireplace_modern';

export interface SceneObjectEntity {
  id: string;
  name: string;
  category: AssetCategory;
  floorId?: string;
  sourceType: 'procedural' | 'external_glb' | 'external_obj' | 'external_fbx';
  modelKey?: FurnitureModelKey;
  externalAssetId?: string;
  externalModelUrl?: string;
  position: Vector3Tuple; // Y=0 sits flush on its floor level
  rotation: Vector3Tuple; // degrees
  scale: Vector3Tuple; // multiplier preserving proportions
  /** Nominal base dimensions at scale=1 (meters) */
  baseDimensions: { width: number; depth: number; height: number };
  primaryMaterial: PBRMaterialConfig;
  secondaryMaterial?: PBRMaterialConfig;
  accentMaterial?: PBRMaterialConfig;
  locked?: boolean;
  hidden?: boolean;
}

export type LightingPresetKey = 'daylight' | 'golden_hour' | 'sunset' | 'night';

export type HdriPresetKey =
  | 'studio_neutral'
  | 'sky_clear'
  | 'sky_overcast'
  | 'sky_golden'
  | 'interior_loft'
  | 'night_city';

export interface InteriorLightEntity {
  id: string;
  name: string;
  type: 'area' | 'point' | 'spot';
  position: Vector3Tuple;
  target?: Vector3Tuple;
  intensity: number; // watts-equivalent / candela scaled
  colorTemperature: number; // Kelvin e.g. 2700..6500
  width?: number; // for area lights
  height?: number;
  enabled: boolean;
}

export interface LightingSettings {
  preset: LightingPresetKey;
  sunAzimuth: number; // 0..360 degrees
  sunElevation: number; // 2..85 degrees
  sunIntensity: number; // 0..8
  ambientIntensity: number; // 0..2
  hdriPreset: HdriPresetKey;
  exposure: number; // EV-like multiplier 0.4..2.5
  whiteBalance: number; // Kelvin 2500..9000
  interiorLights: InteriorLightEntity[];
  fogEnabled: boolean;
}

export interface CameraPreset {
  id: string;
  name: string;
  position: Vector3Tuple;
  target: Vector3Tuple;
  focalLength: number; // mm (full-frame 36mm sensor equivalent)
}

export interface CameraSettings {
  position: Vector3Tuple;
  target: Vector3Tuple;
  focalLength: number; // mm (18..85)
}

export interface RenderSettings {
  width: number;
  height: number;
  samples: number;
  denoiser: 'OPENIMAGEDENOISE' | 'OPTIX' | 'NONE';
  colorManagement: 'AgX' | 'Filmic' | 'Standard';
  look: 'None' | 'AgX - Medium High Contrast' | 'AgX - High Contrast' | 'AgX - Base Contrast';
  maxBounces: number;
  useGpu: boolean;
  exposureEV: number;
  whiteBalanceKelvin: number;
}

export interface BuildWiseSceneV1 {
  schemaVersion: '1.0.0';
  engine: 'BuildWise3DEngine';
  units: 'meters';
  projectId: string;
  projectName: string;
  description: string;
  updatedAt: string;
  plotBounds?: PlotBounds;
  floors?: FloorLevel[];
  gardens?: GardenZoneEntity[];
  rooms: RoomEntity[];
  walls: WallEntity[];
  columns: ColumnEntity[];
  objects: SceneObjectEntity[];
  lighting: LightingSettings;
  camera: CameraSettings;
  cameraPresets: CameraPreset[];
  renderSettings: RenderSettings;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  roomCount: number;
  wallCount: number;
  objectCount: number;
  updatedAt: string;
  createdAt: string;
  thumbnailAccent: string;
}

export interface ProjectRecord extends ProjectSummary {
  scene: BuildWiseSceneV1;
}

export type ExternalAssetSource =
  | 'local_upload'
  | 'poly_haven'
  | 'sketchfab'
  | 'blenderkit'
  | 'cgtrader'
  | 'turbosquid'
  | 'kaggle'
  | 'open_source';

export type AssetReviewStatus = 'approved' | 'pending' | 'rejected';

export interface ImportedAssetRecord {
  id: string;
  name: string;
  category: AssetCategory;
  format: 'glb' | 'gltf' | 'obj' | 'fbx' | 'procedural';
  source: ExternalAssetSource;
  sourceId?: string;
  sourceUrl?: string;
  author?: string;
  license: string;
  licenseUrl?: string;
  status: AssetReviewStatus;
  filePath?: string; // server-relative download URL /api/assets/:id/file
  fileSizeBytes: number;
  sha256: string;
  dimensions: { width: number; depth: number; height: number };
  polyCount: number;
  textureStatus: 'embedded' | 'referenced' | 'none' | 'missing_warnings';
  validationPassed: boolean;
  validationNotes: string[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface RenderJobRecord {
  id: string;
  projectId: string;
  projectName: string;
  stage: 'blender_cycles';
  status:
    | 'queued'
    | 'rendering'
    | 'completed'
    | 'failed'
    | 'blender_unavailable';
  createdAt: string;
  completedAt?: string;
  settings: RenderSettings;
  camera: CameraSettings;
  blenderVersion?: string;
  imageUrl?: string;
  sceneBundleUrl: string;
  pythonScriptUrl: string;
  logs: string[];
  error?: string;
}
