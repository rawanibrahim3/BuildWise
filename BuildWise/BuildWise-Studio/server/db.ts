import fs from 'node:fs';
import path from 'node:path';
import type {
  BuildWiseSceneV1,
  ImportedAssetRecord,
  ProjectRecord,
  RenderJobRecord,
} from '../src/types/scene.ts';
import { createStarterScene, createBlankStudioScene } from '../src/data/defaultScene.ts';
import { FURNITURE_CATALOG } from '../src/data/catalog.ts';
import { sha256Buffer } from './security.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const RENDERS_DIR = path.join(DATA_DIR, 'renders');
const DB_FILE = path.join(DATA_DIR, 'store.json');

export interface DatabaseSchema {
  version: number;
  projects: ProjectRecord[];
  assets: ImportedAssetRecord[];
  renderJobs: RenderJobRecord[];
}

function ensureDirectories() {
  for (const dir of [DATA_DIR, UPLOADS_DIR, RENDERS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function createInitialDb(): DatabaseSchema {
  const now = new Date().toISOString();
  const starterScene = createStarterScene('proj_villa_atelier', 'Atelier Courtyard Residence');
  const loftScene = createBlankStudioScene('proj_minimal_loft', 'Minimalist Concrete Loft', 7.2, 5.4, 3.4, 0.24);
  loftScene.description = 'Clean architectural concrete shell ready for custom room partitioning and glazing.';

  const seedProjects: ProjectRecord[] = [
    {
      id: starterScene.projectId,
      name: starterScene.projectName,
      description: starterScene.description,
      roomCount: starterScene.rooms.length,
      wallCount: starterScene.walls.length,
      objectCount: starterScene.objects.length,
      createdAt: now,
      updatedAt: now,
      thumbnailAccent: '#C89236',
      scene: starterScene,
    },
    {
      id: loftScene.projectId,
      name: loftScene.projectName,
      description: loftScene.description,
      roomCount: loftScene.rooms.length,
      wallCount: loftScene.walls.length,
      objectCount: loftScene.objects.length,
      createdAt: now,
      updatedAt: now,
      thumbnailAccent: '#64748B',
      scene: loftScene,
    },
  ];

  // Seed built-in procedural assets with transparent Apache-2.0 / BuildWise license documentation
  const seedAssets: ImportedAssetRecord[] = FURNITURE_CATALOG.map((item) => ({
    id: `proc_${item.key}`,
    name: item.name,
    category: item.category,
    format: 'procedural',
    source: 'open_source',
    sourceId: item.key,
    author: 'BuildWise 3D Procedural Library',
    license: 'CC0-1.0 / BuildWise Built-in',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    status: 'approved',
    fileSizeBytes: 0,
    sha256: sha256Buffer(Buffer.from(`buildwise_procedural_${item.key}`)).slice(0, 64),
    dimensions: { ...item.dimensions },
    polyCount: 1400,
    textureStatus: 'embedded',
    validationPassed: true,
    validationNotes: [
      'Procedural multi-part Three.js geometry with paired PBR CanvasTextures.',
      'Reconstructed natively in Blender Cycles via render_scene.py.',
    ],
    tags: [item.category, 'parametric', 'pbr', 'built-in'],
    createdAt: now,
    updatedAt: now,
  }));

  return {
    version: 1,
    projects: seedProjects,
    assets: seedAssets,
    renderJobs: [],
  };
}

let cachedDb: DatabaseSchema | null = null;

export function getDb(): DatabaseSchema {
  ensureDirectories();
  if (cachedDb) return cachedDb;

  if (!fs.existsSync(DB_FILE)) {
    cachedDb = createInitialDb();
    saveDb(cachedDb);
    return cachedDb;
  }

  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseSchema;
    if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.assets)) {
      throw new Error('Malformed database structure');
    }
    cachedDb = {
      version: parsed.version ?? 1,
      projects: parsed.projects,
      assets: parsed.assets,
      renderJobs: Array.isArray(parsed.renderJobs) ? parsed.renderJobs : [],
    };
    return cachedDb;
  } catch {
    cachedDb = createInitialDb();
    saveDb(cachedDb);
    return cachedDb;
  }
}

export function saveDb(db: DatabaseSchema): void {
  ensureDirectories();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  cachedDb = db;
}

export function syncProjectSummary(record: ProjectRecord, scene: BuildWiseSceneV1): ProjectRecord {
  const now = new Date().toISOString();
  return {
    ...record,
    name: scene.projectName || record.name,
    description: scene.description || record.description,
    roomCount: scene.rooms.length,
    wallCount: scene.walls.length,
    objectCount: scene.objects.length,
    updatedAt: now,
    scene: {
      ...scene,
      projectId: record.id,
      updatedAt: now,
    },
  };
}
