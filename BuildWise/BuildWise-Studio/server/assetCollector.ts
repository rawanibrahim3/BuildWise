import type { ExternalAssetSource } from '../src/types/scene.ts';
import { isAllowedExternalUrl } from './security.ts';

export interface ExternalSourceDescriptor {
  id: ExternalAssetSource;
  name: string;
  apiBaseUrl: string;
  licenseModel: string;
  authRequired: boolean;
  liveSearchAvailable: boolean;
  supportedFormats: string[];
  notes: string;
}

export function getExternalSourcesRegistry(): ExternalSourceDescriptor[] {
  const hasSketchfabToken = Boolean(process.env.SKETCHFAB_API_TOKEN);
  const hasBlenderKitKey = Boolean(process.env.BLENDERKIT_API_KEY);

  return [
    {
      id: 'poly_haven',
      name: 'Poly Haven Public API',
      apiBaseUrl: 'https://api.polyhaven.com',
      licenseModel: 'CC0-1.0 (Public Domain, Commercial Allowed)',
      authRequired: false,
      liveSearchAvailable: true,
      supportedFormats: ['GLTF', 'FBX', 'BLEND', 'HDR'],
      notes: 'Open public API requiring no token. Respects User-Agent attribution and downloads only explicitly CC0 files.',
    },
    {
      id: 'sketchfab',
      name: 'Sketchfab Data API v3',
      apiBaseUrl: 'https://api.sketchfab.com/v3',
      licenseModel: 'Per-model (CC-BY, CC0, Standard)',
      authRequired: true,
      liveSearchAvailable: true,
      supportedFormats: ['GLTF', 'GLB', 'USDZ'],
      notes: hasSketchfabToken
        ? 'SKETCHFAB_API_TOKEN configured server-side for downloadable CC model searches.'
        : 'Public search metadata accessible; set SKETCHFAB_API_TOKEN on the server to unlock permitted downloads.',
    },
    {
      id: 'blenderkit',
      name: 'BlenderKit Online Library',
      apiBaseUrl: 'https://www.blenderkit.com/api/v1',
      licenseModel: 'Royalty-Free / CC-BY (Plan-gated)',
      authRequired: true,
      liveSearchAvailable: hasBlenderKitKey,
      supportedFormats: ['BLEND', 'GLB'],
      notes: hasBlenderKitKey
        ? 'API key detected. Only free/plan-permitted assets may be indexed.'
        : 'Requires BLENDERKIT_API_KEY in server environment variables; never bypasses access controls.',
    },
    {
      id: 'cgtrader',
      name: 'CGTrader Marketplace',
      apiBaseUrl: 'Manual / Licensed Export Only',
      licenseModel: 'Royalty-Free Commercial / Editorial',
      authRequired: true,
      liveSearchAvailable: false,
      supportedFormats: ['FBX', 'OBJ', 'GLB'],
      notes: 'Commercial marketplace without open unauthenticated scraping. Import legally purchased files via local upload.',
    },
    {
      id: 'turbosquid',
      name: 'TurboSquid',
      apiBaseUrl: 'Manual / Licensed Export Only',
      licenseModel: 'Standard / Extended Commercial',
      authRequired: true,
      liveSearchAvailable: false,
      supportedFormats: ['FBX', 'OBJ', 'GLTF'],
      notes: 'Respects marketplace TOS — use Local Upload after purchasing/exporting licensed models.',
    },
    {
      id: 'kaggle',
      name: 'Kaggle 3D Datasets',
      apiBaseUrl: 'https://www.kaggle.com/api/v1',
      licenseModel: 'Dataset-specific (CC0, MIT, Research)',
      authRequired: true,
      liveSearchAvailable: false,
      supportedFormats: ['OBJ', 'GLB', 'PLY'],
      notes: 'Requires Kaggle API credentials. Download permitted dataset archives externally and batch import.',
    },
    {
      id: 'open_source',
      name: 'Open-Source 3D Repositories',
      apiBaseUrl: 'glTF-Sample-Assets / Kenney / Built-in',
      licenseModel: 'CC0-1.0 / CC-BY-4.0 / Apache-2.0',
      authRequired: false,
      liveSearchAvailable: true,
      supportedFormats: ['GLB', 'GLTF', 'OBJ'],
      notes: 'Built-in procedural catalog and Khronos/CC0 sample references stored with license URLs.',
    },
  ];
}

export interface ExternalAssetSearchResult {
  source: ExternalAssetSource;
  sourceId: string;
  name: string;
  category: string;
  author: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  thumbnailUrl?: string;
  downloadable: boolean;
  formats: string[];
  tags: string[];
}

export async function searchPolyHavenModels(
  query: string,
  limit = 16
): Promise<{ ok: boolean; results: ExternalAssetSearchResult[]; message?: string }> {
  const endpoint = 'https://api.polyhaven.com/assets?t=models';
  const check = isAllowedExternalUrl(endpoint);
  if (!check.ok || !check.url) {
    return { ok: false, results: [], message: check.reason };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(check.url.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BuildWise3DEngine/1.0 (https://github.com/buildwise-3d-engine)',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) {
      return {
        ok: false,
        results: [],
        message: `Poly Haven API returned HTTP ${res.status}`,
      };
    }

    const payload = (await res.json()) as Record<
      string,
      {
        name?: string;
        categories?: string[];
        tags?: string[];
        authors?: Record<string, string>;
        download_count?: number;
      }
    >;

    const q = query.trim().toLowerCase();
    const entries = Object.entries(payload).filter(([id, meta]) => {
      if (!q) return true;
      const haystack = [
        id,
        meta.name || '',
        ...(meta.categories || []),
        ...(meta.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    entries.sort((a, b) => (b[1].download_count || 0) - (a[1].download_count || 0));

    const results: ExternalAssetSearchResult[] = entries.slice(0, limit).map(([id, meta]) => {
      const authors = meta.authors ? Object.keys(meta.authors).join(', ') : 'Poly Haven';
      const primaryCat = meta.categories?.[0] || 'decor';
      return {
        source: 'poly_haven',
        sourceId: id,
        name: meta.name || id.replace(/_/g, ' '),
        category: mapPolyHavenCategory(primaryCat),
        author: authors,
        license: 'CC0-1.0',
        licenseUrl: 'https://polyhaven.com/license',
        sourceUrl: `https://polyhaven.com/a/${encodeURIComponent(id)}`,
        thumbnailUrl: `https://cdn.polyhaven.com/asset_img/thumbs/${encodeURIComponent(id)}.png?width=256`,
        downloadable: true,
        formats: ['gltf', 'fbx', 'blend'],
        tags: [...(meta.categories || []), ...(meta.tags || []).slice(0, 5)],
      };
    });

    return { ok: true, results };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      results: [],
      message:
        err instanceof Error
          ? `Unable to reach Poly Haven API (${err.message}). Local upload remains fully active.`
          : 'Network error contacting Poly Haven API.',
    };
  }
}

export async function searchSketchfabModels(
  query: string,
  limit = 12
): Promise<{ ok: boolean; results: ExternalAssetSearchResult[]; message?: string }> {
  const q = encodeURIComponent(query.trim() || 'modern furniture');
  const endpoint = `https://api.sketchfab.com/v3/search?type=models&downloadable=true&q=${q}&count=${Math.min(limit, 24)}`;
  const check = isAllowedExternalUrl(endpoint);
  if (!check.ok || !check.url) {
    return { ok: false, results: [], message: check.reason };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'BuildWise3DEngine/1.0',
  };
  if (process.env.SKETCHFAB_API_TOKEN) {
    headers.Authorization = `Token ${process.env.SKETCHFAB_API_TOKEN}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(check.url.toString(), { signal: controller.signal, headers });
    clearTimeout(timer);
    if (!res.ok) {
      return {
        ok: false,
        results: [],
        message: `Sketchfab API returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      results?: Array<{
        uid: string;
        name: string;
        viewerUrl: string;
        user?: { displayName?: string; username?: string };
        license?: { label?: string; url?: string };
        tags?: Array<{ name: string }>;
        thumbnails?: { images?: Array<{ url: string; width: number }> };
      }>;
    };

    const results: ExternalAssetSearchResult[] = (data.results || []).map((item) => {
      const thumb = item.thumbnails?.images?.sort((a, b) => a.width - b.width)?.[1]?.url;
      return {
        source: 'sketchfab',
        sourceId: item.uid,
        name: item.name,
        category: 'decor',
        author: item.user?.displayName || item.user?.username || 'Sketchfab Creator',
        license: item.license?.label || 'Check Source License',
        licenseUrl: item.license?.url || item.viewerUrl,
        sourceUrl: item.viewerUrl,
        thumbnailUrl: thumb,
        downloadable: Boolean(process.env.SKETCHFAB_API_TOKEN),
        formats: ['gltf', 'glb'],
        tags: (item.tags || []).map((t) => t.name).slice(0, 5),
      };
    });

    return { ok: true, results };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      results: [],
      message:
        err instanceof Error
          ? `Unable to reach Sketchfab API (${err.message}).`
          : 'Network error contacting Sketchfab API.',
    };
  }
}

function mapPolyHavenCategory(cat: string): string {
  const c = cat.toLowerCase();
  if (c.includes('seat') || c.includes('sofa') || c.includes('couch')) return 'sofas';
  if (c.includes('chair')) return 'chairs';
  if (c.includes('table') || c.includes('desk')) return 'tables';
  if (c.includes('bed')) return 'beds';
  if (c.includes('plant') || c.includes('flora') || c.includes('nature')) return 'plants';
  if (c.includes('light') || c.includes('lamp')) return 'lighting';
  if (c.includes('kitchen') || c.includes('food')) return 'kitchen';
  if (c.includes('shelf') || c.includes('storage') || c.includes('cabinet')) return 'storage';
  return 'decor';
}
