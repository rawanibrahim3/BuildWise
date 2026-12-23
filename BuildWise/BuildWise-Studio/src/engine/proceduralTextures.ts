import * as THREE from 'three';
import type { PBRMaterialConfig } from '../types/scene.ts';

type TextureSet = {
  map: THREE.CanvasTexture | null;
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
};

const textureCache = new Map<string, TextureSet>();

function seededNoise(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function buildNormalFromHeight(height: Float32Array, size: number, strength = 2.0): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz) || 1;

      const i = (y * size + x) * 4;
      data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createProceduralSet(pattern: PBRMaterialConfig['texturePattern'], maxAnisotropy: number): TextureSet {
  const cacheKey = `${pattern}_${maxAnisotropy}`;
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;

  if (pattern === 'solid') {
    const empty: TextureSet = { map: null, normalMap: null, roughnessMap: null };
    textureCache.set(cacheKey, empty);
    return empty;
  }

  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  const height = new Float32Array(size * size);

  if (pattern === 'wood_plank') {
    ctx.fillStyle = '#d9d9d9';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#808080';
    rctx.fillRect(0, 0, size, size);

    const planks = 6;
    const plankH = size / planks;
    for (let p = 0; p < planks; p++) {
      const shade = 205 + Math.round((seededNoise(p, 2, 11) - 0.5) * 34);
      const y0 = Math.floor(p * plankH);
      ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.96)}, ${Math.round(shade * 0.9)})`;
      ctx.fillRect(0, y0, size, Math.ceil(plankH));

      // Subtle grain streaks
      for (let g = 0; g < 36; g++) {
        const gy = y0 + seededNoise(g, p, 3) * plankH;
        const alpha = 0.04 + seededNoise(p, g, 7) * 0.07;
        ctx.strokeStyle = `rgba(60, 42, 24, ${alpha})`;
        ctx.lineWidth = 1 + seededNoise(g, p, 13) * 1.4;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(
          size * 0.33,
          gy + (seededNoise(g, 1, p) - 0.5) * 5,
          size * 0.66,
          gy + (seededNoise(g, 2, p) - 0.5) * 5,
          size,
          gy
        );
        ctx.stroke();
      }
      // Joint groove
      ctx.fillStyle = 'rgba(40, 28, 18, 0.32)';
      ctx.fillRect(0, y0, size, 2);
      const vJoint = Math.floor(seededNoise(p, 9, 21) * size);
      ctx.fillRect(vJoint, y0, 2, plankH);

      const roughVal = 145 + Math.round((seededNoise(p, 4, 31) - 0.5) * 35);
      rctx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rctx.fillRect(0, y0, size, plankH);
      rctx.fillStyle = '#d8d8d8';
      rctx.fillRect(0, y0, size, 2);

      for (let y = y0; y < Math.min(size, y0 + Math.ceil(plankH)); y++) {
        for (let x = 0; x < size; x++) {
          const groove = y - y0 < 2 || Math.abs(x - vJoint) < 2 ? -0.45 : 0;
          const fiber = Math.sin((y + seededNoise(Math.floor(x / 16), y, p) * 2) * 0.85) * 0.06;
          height[y * size + x] = 0.5 + fiber + groove;
        }
      }
    }
  } else if (pattern === 'wood_herringbone') {
    ctx.fillStyle = '#c8c0b4';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#929292';
    rctx.fillRect(0, 0, size, size);

    const tile = size / 4;
    for (let row = -2; row < 8; row++) {
      for (let col = -2; col < 8; col++) {
        const isEven = (row + col) % 2 === 0;
        const shade = 198 + Math.round((seededNoise(col, row, 5) - 0.5) * 44);
        ctx.save();
        ctx.translate(col * tile, row * tile);
        ctx.rotate(isEven ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.94)}, ${Math.round(shade * 0.86)})`;
        ctx.fillRect(0, 0, tile * 1.4, tile * 0.5);
        ctx.strokeStyle = 'rgba(42,30,18,0.28)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0, 0, tile * 1.4, tile * 0.5);
        ctx.restore();

        rctx.save();
        rctx.translate(col * tile, row * tile);
        rctx.rotate(isEven ? Math.PI / 4 : -Math.PI / 4);
        const rv = 135 + Math.round((seededNoise(row, col, 9) - 0.5) * 40);
        rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rctx.fillRect(0, 0, tile * 1.4, tile * 0.5);
        rctx.restore();
      }
    }
    const imgData = ctx.getImageData(0, 0, size, size).data;
    for (let i = 0; i < size * size; i++) {
      height[i] = imgData[i * 4] / 255;
    }
  } else if (pattern === 'marble_carrara') {
    ctx.fillStyle = '#f2f1ef';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#383838';
    rctx.fillRect(0, 0, size, size);

    for (let v = 0; v < 14; v++) {
      ctx.strokeStyle = `rgba(110, 114, 122, ${0.08 + seededNoise(v, 3, 2) * 0.2})`;
      ctx.lineWidth = 0.8 + seededNoise(v, 7, 1) * 3.8;
      ctx.beginPath();
      let x = -10;
      let y = seededNoise(v, 1, 9) * size;
      ctx.moveTo(x, y);
      while (x < size + 20) {
        x += 22;
        y += (seededNoise(x, v, 4) - 0.42) * 26;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const imgData = ctx.getImageData(0, 0, size, size).data;
    for (let i = 0; i < size * size; i++) {
      height[i] = imgData[i * 4] / 255;
    }
  } else if (pattern === 'travertine' || pattern === 'concrete' || pattern === 'plaster') {
    const img = ctx.createImageData(size, size);
    const rimg = rctx.createImageData(size, size);
    const base = pattern === 'travertine' ? 215 : pattern === 'concrete' ? 196 : 238;
    const amp = pattern === 'travertine' ? 28 : pattern === 'concrete' ? 32 : 12;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const stretch = pattern === 'travertine' ? 0.08 : 0.22;
        const n1 = Math.sin(y * stretch + seededNoise(Math.floor(x / 12), Math.floor(y / 6), 3) * 1.4);
        const n2 = seededNoise(Math.floor(x / 3), Math.floor(y / 3), 17) - 0.5;
        const pit =
          pattern === 'travertine' && seededNoise(Math.floor(x / 6), Math.floor(y / 2), 29) > 0.94
            ? -0.35
            : 0;
        const val = base + (n1 * 0.45 + n2 * 0.8 + pit) * amp;
        const idx = (y * size + x) * 4;
        const c = Math.max(120, Math.min(252, Math.round(val)));
        img.data[idx] = c;
        img.data[idx + 1] = c;
        img.data[idx + 2] = c;
        img.data[idx + 3] = 255;

        const rv = Math.max(90, Math.min(248, Math.round(180 + n2 * 50 - pit * 80)));
        rimg.data[idx] = rv;
        rimg.data[idx + 1] = rv;
        rimg.data[idx + 2] = rv;
        rimg.data[idx + 3] = 255;

        height[y * size + x] = Math.max(0, Math.min(1, 0.5 + n2 * 0.25 + pit));
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
  } else if (pattern === 'ceramic_tile') {
    ctx.fillStyle = '#e5e6e8';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#707070';
    rctx.fillRect(0, 0, size, size);
    const step = size / 4;
    for (let ry = 0; ry < 4; ry++) {
      for (let cx = 0; cx < 4; cx++) {
        const s = 224 + Math.round((seededNoise(cx, ry, 8) - 0.5) * 18);
        ctx.fillStyle = `rgb(${s},${s},${s})`;
        ctx.fillRect(cx * step + 2, ry * step + 2, step - 4, step - 4);
      }
    }
    ctx.strokeStyle = 'rgba(80,82,86,0.45)';
    ctx.lineWidth = 3;
    for (let k = 0; k <= 4; k++) {
      const p = k * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const grout = x % step < 3 || y % step < 3;
        height[y * size + x] = grout ? 0.15 : 0.85;
      }
    }
  } else if (pattern === 'brushed_metal') {
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#606060';
    rctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      const lineVal = 200 + Math.round((seededNoise(y, 1, 55) - 0.5) * 42);
      ctx.fillStyle = `rgb(${lineVal},${lineVal},${lineVal})`;
      ctx.fillRect(0, y, size, 1);
      const rv = 70 + Math.round((seededNoise(y, 2, 13) - 0.5) * 32);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(0, y, size, 1);
      for (let x = 0; x < size; x++) {
        height[y * size + x] = 0.5 + (seededNoise(y, Math.floor(x / 64), 41) - 0.5) * 0.18;
      }
    }
  } else if (pattern === 'linen_fabric' || pattern === 'leather_grain') {
    const img = ctx.createImageData(size, size);
    const rimg = rctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let h = 0.5;
        if (pattern === 'linen_fabric') {
          const warp = Math.sin(x * 1.4) * 0.5 + 0.5;
          const weft = Math.sin(y * 1.4) * 0.5 + 0.5;
          h = ((x + y) % 4 < 2 ? warp : weft) * 0.6 + seededNoise(x, y, 6) * 0.25;
        } else {
          const cell = seededNoise(Math.floor(x / 5), Math.floor(y / 5), 19);
          h = cell * 0.55 + Math.sin(x * 0.35 + cell * 4) * 0.12 + 0.25;
        }
        const v = Math.round(188 + h * 58);
        const idx = (y * size + x) * 4;
        img.data[idx] = v;
        img.data[idx + 1] = v;
        img.data[idx + 2] = v;
        img.data[idx + 3] = 255;

        const rv = Math.round(pattern === 'linen_fabric' ? 215 + h * 30 : 120 + (1 - h) * 70);
        rimg.data[idx] = rv;
        rimg.data[idx + 1] = rv;
        rimg.data[idx + 2] = rv;
        rimg.data[idx + 3] = 255;
        height[y * size + x] = h;
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
  } else if (pattern === 'brick') {
    ctx.fillStyle = '#d4d0c8';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#e0e0e0';
    rctx.fillRect(0, 0, size, size);
    const bh = 32;
    const bw = 64;
    for (let row = 0; row < size / bh; row++) {
      const offset = row % 2 === 0 ? 0 : bw / 2;
      for (let col = -1; col < size / bw + 1; col++) {
        const s = 185 + Math.round((seededNoise(col, row, 22) - 0.5) * 45);
        ctx.fillStyle = `rgb(${s},${s - 4},${s - 8})`;
        ctx.fillRect(col * bw + offset + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const row = Math.floor(y / bh);
        const offset = row % 2 === 0 ? 0 : bw / 2;
        const mortar = y % bh < 3 || (x + offset) % bw < 3;
        height[y * size + x] = mortar ? 0.15 : 0.8 + seededNoise(x, y, 5) * 0.12;
      }
    }
  } else if (pattern === 'grass') {
    const img = ctx.createImageData(size, size);
    const rimg = rctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const blade = seededNoise(x, y, 47);
        const clump = Math.sin(x * 0.14 + seededNoise(Math.floor(x / 8), Math.floor(y / 8), 3) * 2.5) * 0.5 + 0.5;
        const patch = seededNoise(Math.floor(x / 12), Math.floor(y / 12), 19);
        const lum = 0.72 + blade * 0.22 + clump * 0.12 - patch * 0.1;
        const idx = (y * size + x) * 4;
        // Neutral-warm brightness map tinted cleanly by user color (defaults to lush sage/lawn green)
        img.data[idx] = Math.min(255, Math.round(lum * 222));
        img.data[idx + 1] = Math.min(255, Math.round(lum * 246));
        img.data[idx + 2] = Math.min(255, Math.round(lum * 214));
        img.data[idx + 3] = 255;

        const rv = Math.min(250, Math.max(195, Math.round(215 + blade * 30)));
        rimg.data[idx] = rv;
        rimg.data[idx + 1] = rv;
        rimg.data[idx + 2] = rv;
        rimg.data[idx + 3] = 255;

        height[y * size + x] = 0.25 + blade * 0.55 + clump * 0.2;
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
  } else if (pattern === 'water') {
    const img = ctx.createImageData(size, size);
    const rimg = rctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const w1 = Math.sin((x + y * 0.6) * 0.14);
        const w2 = Math.cos((x * 0.7 - y) * 0.18);
        const caustic = Math.pow(Math.abs(w1 * w2), 0.7);
        const idx = (y * size + x) * 4;
        const v = Math.min(255, Math.round(188 + caustic * 66));
        img.data[idx] = Math.round(v * 0.88);
        img.data[idx + 1] = Math.round(v * 0.98);
        img.data[idx + 2] = v;
        img.data[idx + 3] = 255;
        rimg.data[idx] = 20;
        rimg.data[idx + 1] = 20;
        rimg.data[idx + 2] = 20;
        rimg.data[idx + 3] = 255;
        height[y * size + x] = 0.5 + (w1 + w2) * 0.22;
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
  } else if (pattern === 'pavers') {
    ctx.fillStyle = '#5a5f64';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#d4d4d4';
    rctx.fillRect(0, 0, size, size);
    const rows = 4;
    const cols = 4;
    const pw = size / cols;
    const ph = size / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : pw / 2;
      for (let c = -1; c <= cols; c++) {
        const shade = 208 + Math.round((seededNoise(c, r, 63) - 0.5) * 30);
        ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 8})`;
        ctx.fillRect(c * pw + off + 3, r * ph + 3, pw - 6, ph - 6);
        const rv = 160 + Math.round((seededNoise(r, c, 91) - 0.5) * 35);
        rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rctx.fillRect(c * pw + off + 3, r * ph + 3, pw - 6, ph - 6);
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.floor(y / ph);
        const off = r % 2 === 0 ? 0 : pw / 2;
        const joint = y % ph < 3 || (x + off) % pw < 3;
        height[y * size + x] = joint ? 0.12 : 0.85 + (seededNoise(x, y, 7) - 0.5) * 0.08;
      }
    }
  }

  const normalCanvas = buildNormalFromHeight(height, size, 2.2);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAnisotropy;

  const set: TextureSet = { map, normalMap, roughnessMap };
  textureCache.set(cacheKey, set);
  return set;
}

export function createThreeMaterial(
  cfg: PBRMaterialConfig,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  uvRepeatX = 1,
  uvRepeatY = 1
): THREE.MeshPhysicalMaterial {
  const isGlass = cfg.category === 'glass' || cfg.transmission > 0.2;
  const isFrostedGlass =
    cfg.category === 'glass' && (cfg.id?.includes('frosted') || cfg.roughness >= 0.28 || (cfg.opacity ?? 1) >= 0.72);
  const set = createProceduralSet(cfg.texturePattern, maxAnisotropy);

  const cloneWithRepeat = (tex: THREE.CanvasTexture | null): THREE.CanvasTexture | null => {
    if (!tex) return null;
    const c = tex.clone();
    c.needsUpdate = true;
    const s = Math.max(0.1, cfg.tileScale || 1);
    c.repeat.set(Math.max(0.25, uvRepeatX * s), Math.max(0.25, uvRepeatY * s));
    return c;
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.color || '#DCD9D2'),
    roughness: isFrostedGlass
      ? Math.max(0.42, cfg.roughness)
      : isGlass
        ? Math.min(cfg.roughness, 0.08)
        : cfg.roughness,
    metalness: cfg.metalness,
    ior: cfg.ior ?? 1.5,
    map: cloneWithRepeat(set.map),
    normalMap: cloneWithRepeat(set.normalMap),
    normalScale: new THREE.Vector2(cfg.normalScale ?? 0.35, cfg.normalScale ?? 0.35),
    roughnessMap: set.roughnessMap ? cloneWithRepeat(set.roughnessMap) : null,
    side: THREE.FrontSide,
  });

  if (isFrostedGlass) {
    // True satin acid-etched privacy glass: softly diffuses light without allowing clear sightlines
    mat.transmission = isSoftwareGl ? 0 : Math.min(0.16, cfg.transmission ?? 0.12);
    mat.thickness = 0.04;
    mat.transparent = true;
    mat.opacity = Math.max(0.86, cfg.opacity ?? 0.9);
    mat.depthWrite = true;
    mat.clearcoat = 0.22;
    mat.clearcoatRoughness = 0.36;
    mat.sheen = 0.3;
    mat.sheenRoughness = 0.5;
    mat.sheenColor = new THREE.Color('#F5F9FB');
  } else if (isGlass) {
    mat.transmission = isSoftwareGl ? 0 : Math.min(0.95, cfg.transmission || 0.9);
    mat.thickness = 0.08;
    mat.transparent = true;
    mat.opacity = isSoftwareGl ? 0.32 : Math.max(0.25, cfg.opacity ?? 0.92);
    mat.depthWrite = false;
    mat.clearcoat = 1.0;
    mat.clearcoatRoughness = 0.04;
  } else if (cfg.category === 'metal') {
    mat.anisotropy = isSoftwareGl ? 0 : 0.7;
    mat.envMapIntensity = 1.25;
  } else if (cfg.category === 'marble') {
    mat.clearcoat = 0.45;
    mat.clearcoatRoughness = 0.14;
  } else if (cfg.category === 'fabric') {
    mat.sheen = 0.45;
    mat.sheenRoughness = 0.75;
    mat.sheenColor = new THREE.Color(cfg.color).offsetHSL(0, 0, 0.08);
  } else if (cfg.texturePattern === 'water') {
    mat.roughness = 0.06;
    mat.metalness = 0.05;
    mat.transparent = true;
    mat.opacity = 0.78;
    mat.clearcoat = 1.0;
    mat.clearcoatRoughness = 0.04;
    mat.envMapIntensity = 1.4;
  } else if (cfg.category === 'leather') {
    mat.clearcoat = 0.18;
    mat.clearcoatRoughness = 0.45;
  }

  if (cfg.emissive && (cfg.emissiveIntensity ?? 0) > 0) {
    mat.emissive = new THREE.Color(cfg.emissive);
    mat.emissiveIntensity = cfg.emissiveIntensity ?? 1;
  }

  return mat;
}

export function disposeProceduralTextureCache(): void {
  textureCache.forEach((set) => {
    set.map?.dispose();
    set.normalMap?.dispose();
    set.roughnessMap?.dispose();
  });
  textureCache.clear();
}
