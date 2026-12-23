import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'api.polyhaven.com',
  'dl.polyhaven.org',
  'cdn.polyhaven.com',
  'api.sketchfab.com',
]);

export const ALLOWED_MODEL_EXTENSIONS = new Set(['.glb', '.gltf', '.obj', '.fbx']);

export function sanitizeFilename(raw: string): string {
  const base = path.basename(raw || 'asset');
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

export function sanitizeId(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(raw)) return null;
  return raw;
}

/** Resolves a filename strictly inside baseDir using trailing path.sep boundary check. */
export function resolveSafePath(baseDir: string, relativeName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const safeName = path.basename(relativeName);
  const candidate = path.resolve(resolvedBase, safeName);
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path escapes allowed storage directory.');
  }
  return candidate;
}

/** Resolves a subdirectory + file strictly inside baseDir. */
export function resolveSafeNestedPath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, ...segments);
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    throw new Error('Nested path escapes allowed storage directory.');
  }
  return candidate;
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function isAllowedExternalUrl(rawUrl: string): { ok: boolean; url?: URL; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only HTTPS external URLs are permitted' };
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) {
    return { ok: false, reason: 'Loopback and local domains are blocked' };
  }

  if (net.isIP(host)) {
    return { ok: false, reason: 'Direct IP addresses are blocked' };
  }

  if (!ALLOWED_EXTERNAL_HOSTS.has(host)) {
    return { ok: false, reason: `Host "${host}" is not in the approved asset source allowlist` };
  }

  return { ok: true, url: parsed };
}

export function validateModelBuffer(
  filename: string,
  buffer: Buffer
): {
  valid: boolean;
  format: 'glb' | 'gltf' | 'obj' | 'fbx' | null;
  polyCount: number;
  dimensions: { width: number; depth: number; height: number };
  textureStatus: 'embedded' | 'referenced' | 'none' | 'missing_warnings';
  notes: string[];
} {
  const ext = path.extname(filename).toLowerCase();
  const notes: string[] = [];

  if (!ALLOWED_MODEL_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      format: null,
      polyCount: 0,
      dimensions: { width: 1, depth: 1, height: 1 },
      textureStatus: 'none',
      notes: [`Unsupported extension "${ext}". Supported: .glb, .gltf, .obj, .fbx`],
    };
  }

  if (buffer.length < 16) {
    return {
      valid: false,
      format: ext.slice(1) as 'glb' | 'gltf' | 'obj' | 'fbx',
      polyCount: 0,
      dimensions: { width: 1, depth: 1, height: 1 },
      textureStatus: 'none',
      notes: ['File is too small to contain valid 3D geometry.'],
    };
  }

  if (ext === '.glb') {
    const magic = buffer.subarray(0, 4).toString('ascii');
    const version = buffer.readUInt32LE(4);
    const declaredLen = buffer.readUInt32LE(8);
    if (magic !== 'glTF') {
      return {
        valid: false,
        format: 'glb',
        polyCount: 0,
        dimensions: { width: 1, depth: 1, height: 1 },
        textureStatus: 'none',
        notes: ['Invalid GLB magic header (expected "glTF").'],
      };
    }
    if (version !== 2) {
      notes.push(`GLB version ${version} detected (v2 recommended).`);
    }
    if (declaredLen !== buffer.length) {
      notes.push(`Header length (${declaredLen}B) differs from uploaded bytes (${buffer.length}B).`);
    }
    let polyCount = 0;
    let textureStatus: 'embedded' | 'referenced' | 'none' | 'missing_warnings' = 'none';
    let dimensions = { width: 1, depth: 1, height: 1 };

    // Try reading GLB JSON chunk (chunk 0)
    if (buffer.length > 20) {
      const jsonLen = buffer.readUInt32LE(12);
      const jsonType = buffer.readUInt32LE(16);
      if (jsonType === 0x4e4f534a && 20 + jsonLen <= buffer.length) {
        try {
          const jsonText = buffer.subarray(20, 20 + jsonLen).toString('utf8');
          const gltf = JSON.parse(jsonText);
          const meshes = Array.isArray(gltf.meshes) ? gltf.meshes : [];
          const accessors = Array.isArray(gltf.accessors) ? gltf.accessors : [];
          let minX = Infinity, maxX = -Infinity;
          let minY = Infinity, maxY = -Infinity;
          let minZ = Infinity, maxZ = -Infinity;

          for (const mesh of meshes) {
            for (const prim of mesh.primitives || []) {
              if (typeof prim.indices === 'number' && accessors[prim.indices]?.count) {
                polyCount += Math.round(accessors[prim.indices].count / 3);
              }
              const posIdx = prim.attributes?.POSITION;
              const acc = typeof posIdx === 'number' ? accessors[posIdx] : null;
              if (acc?.min?.length === 3 && acc?.max?.length === 3) {
                minX = Math.min(minX, acc.min[0]);
                minY = Math.min(minY, acc.min[1]);
                minZ = Math.min(minZ, acc.min[2]);
                maxX = Math.max(maxX, acc.max[0]);
                maxY = Math.max(maxY, acc.max[1]);
                maxZ = Math.max(maxZ, acc.max[2]);
              }
            }
          }
          if (Number.isFinite(minX) && Number.isFinite(maxX)) {
            dimensions = {
              width: Number(Math.max(0.05, maxX - minX).toFixed(3)),
              height: Number(Math.max(0.05, maxY - minY).toFixed(3)),
              depth: Number(Math.max(0.05, maxZ - minZ).toFixed(3)),
            };
          }
          const images = Array.isArray(gltf.images) ? gltf.images : [];
          if (images.some((img: { bufferView?: number }) => typeof img.bufferView === 'number')) {
            textureStatus = 'embedded';
          } else if (images.some((img: { uri?: string }) => typeof img.uri === 'string')) {
            textureStatus = 'missing_warnings';
            notes.push('External image URIs referenced inside GLB; ensure bundled textures exist.');
          }
          notes.push(`Validated GLB v${version}: ${meshes.length} mesh(es), ~${polyCount} triangles.`);
        } catch {
          notes.push('GLB binary header valid; JSON chunk could not be fully inspected.');
        }
      }
    }

    return { valid: true, format: 'glb', polyCount, dimensions, textureStatus, notes };
  }

  if (ext === '.gltf') {
    try {
      const gltf = JSON.parse(buffer.toString('utf8'));
      if (!gltf.asset?.version) {
        return {
          valid: false,
          format: 'gltf',
          polyCount: 0,
          dimensions: { width: 1, depth: 1, height: 1 },
          textureStatus: 'none',
          notes: ['GLTF missing required asset.version field.'],
        };
      }
      const meshes = Array.isArray(gltf.meshes) ? gltf.meshes.length : 0;
      const images = Array.isArray(gltf.images) ? gltf.images : [];
      const hasExternalUri = images.some(
        (img: { uri?: string }) => typeof img.uri === 'string' && !img.uri.startsWith('data:')
      );
      const textureStatus =
        images.length === 0 ? 'none' : hasExternalUri ? 'missing_warnings' : 'embedded';
      if (hasExternalUri) {
        notes.push('GLTF references external texture files; prefer self-contained GLB for portability.');
      }
      notes.push(`Validated GLTF v${gltf.asset.version} with ${meshes} mesh(es).`);
      return {
        valid: true,
        format: 'gltf',
        polyCount: meshes * 200,
        dimensions: { width: 1, depth: 1, height: 1 },
        textureStatus,
        notes,
      };
    } catch {
      return {
        valid: false,
        format: 'gltf',
        polyCount: 0,
        dimensions: { width: 1, depth: 1, height: 1 },
        textureStatus: 'none',
        notes: ['Invalid JSON syntax in GLTF file.'],
      };
    }
  }

  if (ext === '.obj') {
    const text = buffer.toString('utf8');
    const lines = text.split(/\r?\n/);
    let vCount = 0;
    let fCount = 0;
    let hasMtl = false;
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.startsWith('v ')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 4) {
          const x = Number(parts[1]);
          const y = Number(parts[2]);
          const z = Number(parts[3]);
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            vCount++;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
          }
        }
      } else if (line.startsWith('f ')) {
        fCount++;
      } else if (line.startsWith('mtllib ')) {
        hasMtl = true;
      }
    }

    if (vCount === 0 || fCount === 0) {
      return {
        valid: false,
        format: 'obj',
        polyCount: 0,
        dimensions: { width: 1, depth: 1, height: 1 },
        textureStatus: 'none',
        notes: ['OBJ file contains no valid vertices (v) or faces (f).'],
      };
    }
    const dimensions = {
      width: Number(Math.max(0.05, maxX - minX).toFixed(3)),
      height: Number(Math.max(0.05, maxY - minY).toFixed(3)),
      depth: Number(Math.max(0.05, maxZ - minZ).toFixed(3)),
    };
    if (hasMtl) {
      notes.push('References external .mtl material library; default PBR material applied if absent.');
    }
    notes.push(`Validated OBJ: ${vCount} vertices, ${fCount} faces.`);
    return {
      valid: true,
      format: 'obj',
      polyCount: fCount,
      dimensions,
      textureStatus: hasMtl ? 'referenced' : 'none',
      notes,
    };
  }

  // FBX header verification (binary "Kaydara FBX Binary" or ASCII comment header)
  const head = buffer.subarray(0, 64).toString('utf8');
  const isBinaryFbx = head.startsWith('Kaydara FBX Binary');
  const isAsciiFbx = head.includes('FBXHeaderExtension') || head.trimStart().startsWith('; FBX');
  if (!isBinaryFbx && !isAsciiFbx) {
    return {
      valid: false,
      format: 'fbx',
      polyCount: 0,
      dimensions: { width: 1, depth: 1, height: 1 },
      textureStatus: 'none',
      notes: ['File does not match Binary or ASCII FBX signature.'],
    };
  }
  notes.push(`Validated ${isBinaryFbx ? 'Binary' : 'ASCII'} FBX signature. Conversion to GLB recommended for optimal Cycles & WebGL parity.`);
  return {
    valid: true,
    format: 'fbx',
    polyCount: 0,
    dimensions: { width: 1, depth: 1, height: 1 },
    textureStatus: 'referenced',
    notes,
  };
}
