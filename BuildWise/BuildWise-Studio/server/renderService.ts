import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { BuildWiseSceneV1, RenderJobRecord } from '../src/types/scene.ts';
import { RENDERS_DIR, getDb, saveDb } from './db.ts';
import { resolveSafeNestedPath, sanitizeId } from './security.ts';

const execFileAsync = promisify(execFile);

export const BLENDER_SCRIPT_PATH = path.resolve(process.cwd(), 'blender', 'render_scene.py');

export interface BlenderCapabilities {
  available: boolean;
  binaryPath: string;
  version: string | null;
  workerUrlConfigured: boolean;
  reason: string;
}

export async function probeBlenderCapabilities(): Promise<BlenderCapabilities> {
  const binaryPath = process.env.BLENDER_PATH || 'blender';
  const workerUrlConfigured = Boolean(process.env.RENDER_WORKER_URL);

  try {
    const { stdout } = await execFileAsync(binaryPath, ['--version'], {
      timeout: 5000,
      windowsHide: true,
    });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim() || 'Blender';
    return {
      available: true,
      binaryPath,
      version: firstLine,
      workerUrlConfigured,
      reason: `Detected ${firstLine}. Cycles path tracing ready.`,
    };
  } catch {
    return {
      available: false,
      binaryPath,
      version: null,
      workerUrlConfigured,
      reason:
        'Blender binary is not installed in this hosting container. Render jobs package the verified BuildWiseSceneV1 JSON + render_scene.py script for execution on a Blender Cycles worker.',
    };
  }
}

export async function submitBlenderRenderJob(scene: BuildWiseSceneV1): Promise<RenderJobRecord> {
  const jobId = `rnd_${crypto.randomBytes(6).toString('hex')}`;
  const jobDir = resolveSafeNestedPath(RENDERS_DIR, jobId);
  fs.mkdirSync(jobDir, { recursive: true });

  const scenePath = path.join(jobDir, 'scene.json');
  const scriptCopyPath = path.join(jobDir, 'render_scene.py');
  const outputPath = path.join(jobDir, 'render.png');

  fs.writeFileSync(scenePath, JSON.stringify(scene, null, 2), 'utf8');
  if (fs.existsSync(BLENDER_SCRIPT_PATH)) {
    fs.copyFileSync(BLENDER_SCRIPT_PATH, scriptCopyPath);
  } else {
    fs.writeFileSync(scriptCopyPath, '# render_scene.py missing on host\n', 'utf8');
  }

  const caps = await probeBlenderCapabilities();
  const createdAt = new Date().toISOString();

  const job: RenderJobRecord = {
    id: jobId,
    projectId: scene.projectId,
    projectName: scene.projectName,
    stage: 'blender_cycles',
    status: caps.available ? 'rendering' : 'blender_unavailable',
    createdAt,
    settings: { ...scene.renderSettings },
    camera: { ...scene.camera },
    blenderVersion: caps.version ?? undefined,
    sceneBundleUrl: `/api/render/jobs/${jobId}/scene.json`,
    pythonScriptUrl: `/api/render/jobs/${jobId}/render_scene.py`,
    logs: [
      `[${createdAt}] Exported BuildWiseSceneV1 JSON (${scene.rooms.length} rooms, ${scene.walls.length} walls, ${scene.objects.length} objects).`,
      `[${createdAt}] Resolution: ${scene.renderSettings.width}×${scene.renderSettings.height} · ${scene.renderSettings.samples} samples · ${scene.renderSettings.colorManagement} (${scene.renderSettings.look}).`,
    ],
  };

  if (!caps.available) {
    job.logs.push(
      `[${createdAt}] ${caps.reason}`,
      `[${createdAt}] Run locally: blender --background --python render_scene.py -- --scene scene.json --output render.png`
    );
    const db = getDb();
    db.renderJobs.unshift(job);
    saveDb(db);
    return job;
  }

  // Persist initial rendering job state
  const db = getDb();
  db.renderJobs.unshift(job);
  saveDb(db);

  // Run Blender Cycles asynchronously via execFile (no shell)
  try {
    const { stdout, stderr } = await execFileAsync(
      caps.binaryPath,
      [
        '--background',
        '--python',
        scriptCopyPath,
        '--',
        '--scene',
        scenePath,
        '--output',
        outputPath,
      ],
      { timeout: 180000, maxBuffer: 10 * 1024 * 1024 }
    );
    job.status = fs.existsSync(outputPath) ? 'completed' : 'failed';
    job.completedAt = new Date().toISOString();
    if (fs.existsSync(outputPath)) {
      job.imageUrl = `/api/render/jobs/${jobId}/image`;
      job.logs.push(`[${job.completedAt}] Cycles render completed successfully.`);
    } else {
      job.error = 'Blender exited without producing render.png.';
    }
    if (stdout) job.logs.push(...stdout.split(/\r?\n/).slice(-12).filter(Boolean));
    if (stderr) job.logs.push(...stderr.split(/\r?\n/).slice(-8).filter(Boolean));
  } catch (err) {
    job.status = 'failed';
    job.completedAt = new Date().toISOString();
    job.error = err instanceof Error ? err.message : 'Blender execution failed.';
    job.logs.push(`[${job.completedAt}] ERROR: ${job.error}`);
  }

  const nextDb = getDb();
  const idx = nextDb.renderJobs.findIndex((j) => j.id === jobId);
  if (idx >= 0) nextDb.renderJobs[idx] = job;
  saveDb(nextDb);

  return job;
}

export function getRenderJobFilePath(
  rawJobId: string,
  filename: 'scene.json' | 'render_scene.py' | 'render.png'
): string | null {
  const safeId = sanitizeId(rawJobId);
  if (!safeId) return null;
  const filePath = resolveSafeNestedPath(RENDERS_DIR, safeId, filename);
  return fs.existsSync(filePath) ? filePath : null;
}
