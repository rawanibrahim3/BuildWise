import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import multer from 'multer';
import dotenv from 'dotenv';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import type {
  AssetCategory,
  AssetReviewStatus,
  BuildWiseSceneV1,
  ImportedAssetRecord,
  ProjectRecord,
} from './src/types/scene.ts';
import { createBlankStudioScene, createStarterScene } from './src/data/defaultScene.ts';
import { UPLOADS_DIR, getDb, saveDb, syncProjectSummary } from './server/db.ts';
import {
  resolveSafePath,
  sanitizeFilename,
  sanitizeId,
  sha256Buffer,
  validateModelBuffer,
} from './server/security.ts';
import {
  getExternalSourcesRegistry,
  searchPolyHavenModels,
  searchSketchfabModels,
} from './server/assetCollector.ts';
import {
  getRenderJobFilePath,
  probeBlenderCapabilities,
  submitBlenderRenderJob,
} from './server/renderService.ts';
import { agentRoute } from './server/agentRoute.ts';

dotenv.config();

const execFileAsync = promisify(execFile);
const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

// File upload handler strictly confined to memory before validation
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const ASSET_CATEGORIES: [AssetCategory, ...AssetCategory[]] = [
  'sofas',
  'beds',
  'chairs',
  'tables',
  'wardrobes',
  'kitchen',
  'storage',
  'lighting',
  'curtains',
  'mirrors',
  'plants',
  'decor',
  'architecture',
];

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  template: z.enum(['courtyard_villa', 'blank_room']).optional(),
  roomLength: z.number().min(2).max(30).optional(),
  roomWidth: z.number().min(2).max(30).optional(),
  wallHeight: z.number().min(2).max(8).optional(),
  wallThickness: z.number().min(0.08).max(0.6).optional(),
});

const sceneSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  engine: z.literal('BuildWise3DEngine'),
  units: z.literal('meters'),
  projectId: z.string().min(1).max(100),
  projectName: z.string().min(1).max(160),
  description: z.string().max(1000).default(''),
  updatedAt: z.string(),
  rooms: z.array(z.any()),
  walls: z.array(z.any()),
  columns: z.array(z.any()),
  objects: z.array(z.any()),
  lighting: z.any(),
  camera: z.any(),
  cameraPresets: z.array(z.any()),
  renderSettings: z.any(),
});

// ---------------- Health & Metadata ----------------
app.post('/api/agent', agentRoute);

app.get('/api/health', async (_req, res) => {
  const blender = await probeBlenderCapabilities();
  const db = getDb();
  res.json({
    ok: true,
    engine: 'BuildWise 3D Engine',
    schemaVersion: '1.0.0',
    projectCount: db.projects.length,
    assetCount: db.assets.length,
    renderJobCount: db.renderJobs.length,
    blender,
  });
});

// ---------------- Projects API ----------------
app.get('/api/projects', (_req, res) => {
  const db = getDb();
  const summaries = db.projects
    .map(({ scene: _scene, ...summary }) => summary)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ projects: summaries });
});

app.get('/api/projects/:id', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid project ID.' });
  const db = getDb();
  const project = db.projects.find((p) => p.id === id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  res.json({ project });
});

app.post('/api/projects', (req, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid project payload.', details: parsed.error.flatten() });
  }
  const { name, description, template, roomLength, roomWidth, wallHeight, wallThickness } = parsed.data;
  const id = `proj_${crypto.randomBytes(5).toString('hex')}`;
  const scene =
    template === 'courtyard_villa'
      ? createStarterScene(id, name)
      : createBlankStudioScene(id, name, roomLength ?? 6.0, roomWidth ?? 5.0, wallHeight ?? 3.0, wallThickness ?? 0.2);
  if (description) scene.description = description;

  const now = new Date().toISOString();
  const record: ProjectRecord = {
    id,
    name: scene.projectName,
    description: scene.description,
    roomCount: scene.rooms.length,
    wallCount: scene.walls.length,
    objectCount: scene.objects.length,
    createdAt: now,
    updatedAt: now,
    thumbnailAccent: template === 'courtyard_villa' ? '#C89236' : '#64748B',
    scene,
  };

  const db = getDb();
  db.projects.unshift(record);
  saveDb(db);
  res.status(201).json({ project: record });
});

app.put('/api/projects/:id', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid project ID.' });

  const parsedScene = sceneSchema.safeParse(req.body?.scene);
  if (!parsedScene.success) {
    return res.status(400).json({ error: 'Invalid BuildWiseSceneV1 payload.', details: parsedScene.error.flatten() });
  }

  const db = getDb();
  const idx = db.projects.findIndex((p) => p.id === id);
  if (idx < 0) return res.status(404).json({ error: 'Project not found.' });

  const updated = syncProjectSummary(db.projects[idx], parsedScene.data as BuildWiseSceneV1);
  db.projects[idx] = updated;
  saveDb(db);
  res.json({ project: updated });
});

app.post('/api/projects/:id/duplicate', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid project ID.' });

  const db = getDb();
  const source = db.projects.find((p) => p.id === id);
  if (!source) return res.status(404).json({ error: 'Project not found.' });

  const newId = `proj_${crypto.randomBytes(5).toString('hex')}`;
  const now = new Date().toISOString();
  const clonedScene = structuredClone(source.scene);
  clonedScene.projectId = newId;
  clonedScene.projectName = `${source.name} Copy`;
  clonedScene.updatedAt = now;

  const duplicate: ProjectRecord = {
    ...source,
    id: newId,
    name: clonedScene.projectName,
    createdAt: now,
    updatedAt: now,
    scene: clonedScene,
  };
  db.projects.unshift(duplicate);
  saveDb(db);
  res.status(201).json({ project: duplicate });
});

app.post('/api/projects/import', (req, res) => {
  const parsed = sceneSchema.safeParse(req.body?.scene ?? req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Uploaded JSON does not conform to BuildWiseSceneV1 schema.',
      details: parsed.error.flatten(),
    });
  }
  const id = `proj_${crypto.randomBytes(5).toString('hex')}`;
  const now = new Date().toISOString();
  const scene = parsed.data as BuildWiseSceneV1;
  scene.projectId = id;
  scene.updatedAt = now;

  const record: ProjectRecord = {
    id,
    name: scene.projectName,
    description: scene.description || 'Imported BuildWiseSceneV1 project.',
    roomCount: scene.rooms.length,
    wallCount: scene.walls.length,
    objectCount: scene.objects.length,
    createdAt: now,
    updatedAt: now,
    thumbnailAccent: '#4F7A65',
    scene,
  };
  const db = getDb();
  db.projects.unshift(record);
  saveDb(db);
  res.status(201).json({ project: record });
});

app.delete('/api/projects/:id', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid project ID.' });

  const db = getDb();
  const before = db.projects.length;
  db.projects = db.projects.filter((p) => p.id !== id);
  if (db.projects.length === before) return res.status(404).json({ error: 'Project not found.' });
  saveDb(db);
  res.json({ ok: true });
});

// ---------------- Assets & Automated Collector API ----------------
app.get('/api/assets', (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim().toLowerCase();
  const category = String(req.query.category || 'all');
  const status = String(req.query.status || 'all');
  const source = String(req.query.source || 'all');

  const assets = db.assets.filter((asset) => {
    if (category !== 'all' && asset.category !== category) return false;
    if (status !== 'all' && asset.status !== status) return false;
    if (source !== 'all' && asset.source !== source) return false;
    if (q) {
      const hay = [asset.name, asset.category, asset.author || '', asset.license, ...asset.tags]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  res.json({ assets });
});

app.post('/api/assets/upload', upload.single('model'), (req, res) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: 'No 3D model file attached (field name: "model").' });
  }

  const safeOriginal = sanitizeFilename(file.originalname);
  const validation = validateModelBuffer(safeOriginal, file.buffer);
  if (!validation.valid || !validation.format) {
    return res.status(400).json({
      error: validation.notes[0] || 'Invalid 3D model file.',
      validation,
    });
  }

  const hash = sha256Buffer(file.buffer);
  const db = getDb();
  const existing = db.assets.find((a) => a.sha256 === hash);
  if (existing) {
    return res.status(409).json({
      error: `Duplicate asset detected (matches "${existing.name}").`,
      duplicateOf: existing,
    });
  }

  const id = `ast_${crypto.randomBytes(6).toString('hex')}`;
  const storedName = `${id}_${safeOriginal}`;
  const diskPath = resolveSafePath(UPLOADS_DIR, storedName);
  fs.writeFileSync(diskPath, file.buffer);

  const rawCategory = String(req.body?.category || 'decor') as AssetCategory;
  const category = ASSET_CATEGORIES.includes(rawCategory) ? rawCategory : 'decor';
  const name = String(req.body?.name || safeOriginal.replace(/\.[^.]+$/, '')).trim().slice(0, 120);
  const license = String(req.body?.license || 'User-Provided / Verify License').trim().slice(0, 120);
  const author = String(req.body?.author || 'Imported').trim().slice(0, 120);
  const now = new Date().toISOString();

  const record: ImportedAssetRecord = {
    id,
    name: name || safeOriginal,
    category,
    format: validation.format,
    source: 'local_upload',
    author,
    license,
    status: 'pending',
    filePath: `/api/assets/${id}/file?f=${encodeURIComponent(storedName)}`,
    fileSizeBytes: file.size,
    sha256: hash,
    dimensions: validation.dimensions,
    polyCount: validation.polyCount,
    textureStatus: validation.textureStatus,
    validationPassed: true,
    validationNotes: validation.notes,
    tags: [category, validation.format, 'uploaded'],
    createdAt: now,
    updatedAt: now,
  };

  db.assets.unshift(record);
  saveDb(db);
  res.status(201).json({ asset: record });
});

app.get('/api/assets/:id/file', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid asset ID.' });
  const db = getDb();
  const asset = db.assets.find((a) => a.id === id);
  if (!asset || !asset.filePath) return res.status(404).json({ error: 'Asset file not found.' });

  const requestedFile = String(req.query.f || '');
  const diskName = path.basename(requestedFile);
  if (!diskName.startsWith(`${id}_`)) {
    return res.status(403).json({ error: 'Access denied to requested filename.' });
  }
  const diskPath = resolveSafePath(UPLOADS_DIR, diskName);
  if (!fs.existsSync(diskPath)) return res.status(404).json({ error: 'File missing on disk.' });
  res.sendFile(diskPath);
});

app.patch('/api/assets/:id', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid asset ID.' });
  const db = getDb();
  const idx = db.assets.findIndex((a) => a.id === id);
  if (idx < 0) return res.status(404).json({ error: 'Asset not found.' });

  const schema = z.object({
    name: z.string().trim().min(1).max(120).optional(),
    category: z.enum(ASSET_CATEGORIES).optional(),
    status: z.enum(['approved', 'pending', 'rejected']).optional(),
    license: z.string().trim().max(120).optional(),
    tags: z.array(z.string().trim().max(40)).max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid asset update payload.' });

  const updated: ImportedAssetRecord = {
    ...db.assets[idx],
    ...parsed.data,
    status: (parsed.data.status ?? db.assets[idx].status) as AssetReviewStatus,
    updatedAt: new Date().toISOString(),
  };
  db.assets[idx] = updated;
  saveDb(db);
  res.json({ asset: updated });
});

app.delete('/api/assets/:id', (req, res) => {
  const id = sanitizeId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid asset ID.' });
  const db = getDb();
  const asset = db.assets.find((a) => a.id === id);
  if (!asset) return res.status(404).json({ error: 'Asset not found.' });
  if (asset.format === 'procedural') {
    return res.status(400).json({ error: 'Built-in procedural library assets cannot be deleted.' });
  }
  if (asset.filePath) {
    try {
      const url = new URL(asset.filePath, 'http://localhost');
      const f = url.searchParams.get('f');
      if (f && f.startsWith(`${id}_`)) {
        const diskPath = resolveSafePath(UPLOADS_DIR, f);
        if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
      }
    } catch {
      // ignore cleanup error
    }
  }
  db.assets = db.assets.filter((a) => a.id !== id);
  saveDb(db);
  res.json({ ok: true });
});

app.get('/api/collector/sources', (_req, res) => {
  res.json({ sources: getExternalSourcesRegistry() });
});

app.get('/api/collector/search', async (req, res) => {
  const source = String(req.query.source || 'poly_haven');
  const query = String(req.query.q || '').trim().slice(0, 80);

  if (source === 'poly_haven') {
    const out = await searchPolyHavenModels(query, 16);
    return res.json(out);
  }
  if (source === 'sketchfab') {
    const out = await searchSketchfabModels(query, 12);
    return res.json(out);
  }
  return res.status(400).json({
    ok: false,
    results: [],
    message: `Automated live search is disabled for "${source}" to respect API/TOS restrictions. Use local upload for licensed models.`,
  });
});

app.post('/api/collector/register-external', (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(1).max(120),
    category: z.enum(ASSET_CATEGORIES).default('decor'),
    source: z.enum(['poly_haven', 'sketchfab', 'blenderkit', 'open_source']),
    sourceId: z.string().trim().min(1).max(120),
    sourceUrl: z.string().url().max(300),
    author: z.string().trim().max(120).default('External Creator'),
    license: z.string().trim().min(1).max(120),
    licenseUrl: z.string().url().max(300).optional(),
    format: z.enum(['glb', 'gltf', 'obj', 'fbx']).default('gltf'),
    tags: z.array(z.string().max(40)).max(12).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid external asset metadata.' });
  }
  const db = getDb();
  const hash = sha256Buffer(Buffer.from(`${parsed.data.source}:${parsed.data.sourceId}`));
  const existing = db.assets.find((a) => a.sha256 === hash);
  if (existing) {
    return res.status(409).json({ error: `Already registered as "${existing.name}".`, duplicateOf: existing });
  }
  const now = new Date().toISOString();
  const record: ImportedAssetRecord = {
    id: `ext_${crypto.randomBytes(5).toString('hex')}`,
    name: parsed.data.name,
    category: parsed.data.category,
    format: parsed.data.format,
    source: parsed.data.source,
    sourceId: parsed.data.sourceId,
    sourceUrl: parsed.data.sourceUrl,
    author: parsed.data.author,
    license: parsed.data.license,
    licenseUrl: parsed.data.licenseUrl,
    status: 'pending',
    fileSizeBytes: 0,
    sha256: hash,
    dimensions: { width: 1, depth: 1, height: 1 },
    polyCount: 0,
    textureStatus: 'referenced',
    validationPassed: true,
    validationNotes: [
      `Indexed from ${parsed.data.source} (${parsed.data.license}).`,
      'Upload the downloaded GLB/GLTF/OBJ file under this record to enable direct viewport placement.',
    ],
    tags: parsed.data.tags,
    createdAt: now,
    updatedAt: now,
  };
  db.assets.unshift(record);
  saveDb(db);
  res.status(201).json({ asset: record });
});

// ---------------- Blender Cycles Rendering API ----------------
app.get('/api/render/capabilities', async (_req, res) => {
  const caps = await probeBlenderCapabilities();
  res.json(caps);
});

app.get('/api/render/jobs', (_req, res) => {
  const db = getDb();
  res.json({ jobs: db.renderJobs });
});

app.post('/api/render', async (req, res) => {
  const parsed = sceneSchema.safeParse(req.body?.scene);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid BuildWiseSceneV1 payload.', details: parsed.error.flatten() });
  }
  try {
    const job = await submitBlenderRenderJob(parsed.data as BuildWiseSceneV1);
    res.status(201).json({ job });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Render submission failed.' });
  }
});

app.get('/api/render/jobs/:id/scene.json', (req, res) => {
  const filePath = getRenderJobFilePath(req.params.id, 'scene.json');
  if (!filePath) return res.status(404).json({ error: 'Scene bundle not found.' });
  res.download(filePath, `${sanitizeId(req.params.id)}_scene.json`);
});

app.get('/api/render/jobs/:id/render_scene.py', (req, res) => {
  const filePath = getRenderJobFilePath(req.params.id, 'render_scene.py');
  if (!filePath) return res.status(404).json({ error: 'Blender script not found.' });
  res.download(filePath, 'render_scene.py');
});

app.get('/api/render/jobs/:id/image', (req, res) => {
  const filePath = getRenderJobFilePath(req.params.id, 'render.png');
  if (!filePath) return res.status(404).json({ error: 'Rendered image not found.' });
  res.sendFile(filePath);
});

// ---------------- Full Project Archive Export ----------------
app.get('/api/export/project.zip', async (_req, res) => {
  const rootDir = process.cwd();
  const tmpZip = path.join(os.tmpdir(), `BuildWise_3D_Engine_${crypto.randomBytes(6).toString('hex')}.zip`);

  // Strictly allowlisted source files & directories (never includes .env, node_modules, dist, .git, or private uploads)
  const pyScript = `
import os, sys, zipfile
root = sys.argv[1]
out_zip = sys.argv[2]
allowed_files = [
    ".env.example", ".gitignore", "README.md", "index.html", "metadata.json",
    "package.json", "tsconfig.json", "vite.config.ts", "server.ts"
]
allowed_dirs = ["src", "server", "blender", "db", "docs"]
prefix = "BuildWise_3D_Engine"
with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
    for rel in allowed_files:
        full = os.path.join(root, rel)
        if os.path.isfile(full):
            zf.write(full, os.path.join(prefix, rel))
    for d in allowed_dirs:
        full_dir = os.path.join(root, d)
        if not os.path.isdir(full_dir):
            continue
        for dirpath, dirnames, filenames in os.walk(full_dir):
            dirnames[:] = [dn for dn in dirnames if dn not in ("node_modules", "__pycache__", ".git")]
            for fn in filenames:
                if fn.endswith(".pyc"):
                    continue
                fp = os.path.join(dirpath, fn)
                arc = os.path.join(prefix, os.path.relpath(fp, root))
                zf.write(fp, arc)
`;

  try {
    await execFileAsync('python3', ['-c', pyScript, rootDir, tmpZip], { timeout: 20000 });
    res.download(tmpZip, 'BuildWise_3D_Engine.zip', (err) => {
      try {
        if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
      } catch {
        // ignore cleanup error
      }
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to stream project archive.' });
      }
    });
  } catch (err) {
    try {
      if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
    } catch {
      // ignore
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate project zip archive.',
    });
  }
});

// ---------------- Vite Dev / Static Prod ----------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[BuildWise 3D Engine] Server running at http://localhost:${PORT}`);
  });
}

startServer();
