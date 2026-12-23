import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ASSET_CATEGORIES } from '../data/catalog.ts';
import type {
  AssetCategory,
  AssetReviewStatus,
  ImportedAssetRecord,
} from '../types/scene.ts';

interface SourceDescriptor {
  id: string;
  name: string;
  apiBaseUrl: string;
  licenseModel: string;
  authRequired: boolean;
  liveSearchAvailable: boolean;
  supportedFormats: string[];
  notes: string;
}

interface SearchResult {
  source: 'poly_haven' | 'sketchfab';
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

interface AssetDashboardProps {
  assets: ImportedAssetRecord[];
  onRefreshAssets: () => Promise<void>;
  onAddToScene: (asset: ImportedAssetRecord) => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function AssetDashboard({
  assets,
  onRefreshAssets,
  onAddToScene,
  onNotify,
}: AssetDashboardProps) {
  const [subTab, setSubTab] = useState<'library' | 'upload' | 'collector'>('library');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Upload form
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadCategory, setUploadCategory] = useState<AssetCategory>('chairs');
  const [uploadLicense, setUploadLicense] = useState('CC0-1.0 / Licensed');
  const [uploadAuthor, setUploadAuthor] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // External collector state
  const [sources, setSources] = useState<SourceDescriptor[]>([]);
  const [extSource, setExtSource] = useState<'poly_haven' | 'sketchfab'>('poly_haven');
  const [extQuery, setExtQuery] = useState('chair');
  const [extResults, setExtResults] = useState<SearchResult[]>([]);
  const [extLoading, setExtLoading] = useState(false);
  const [extMessage, setExtMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/collector/sources')
      .then((r) => r.json())
      .then((d) => setSources(d.sources || []))
      .catch(() => {});
  }, []);

  const filteredAssets = assets.filter((a) => {
    if (catFilter !== 'all' && a.category !== catFilter) return false;
    if (statusFilter !== 'all' && a.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${a.name} ${a.category} ${a.license} ${a.source} ${a.author || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleUpload = async () => {
    if (!selectedFile) {
      onNotify('Select a .glb, .gltf, .obj, or .fbx file first.', 'error');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('model', selectedFile);
      form.append('name', uploadName.trim() || selectedFile.name.replace(/\.[^.]+$/, ''));
      form.append('category', uploadCategory);
      form.append('license', uploadLicense.trim() || 'User-Provided');
      form.append('author', uploadAuthor.trim() || 'Imported');

      const res = await fetch('/api/assets/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Upload validation failed.', 'error');
      } else {
        onNotify(`Imported "${data.asset.name}" into review queue.`);
        setSelectedFile(null);
        setUploadName('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        await onRefreshAssets();
        setSubTab('library');
      }
    } catch {
      onNotify('Network error uploading model.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateStatus = async (id: string, status: AssetReviewStatus) => {
    const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onNotify(`Asset marked as ${status}.`);
      await onRefreshAssets();
    } else {
      onNotify('Could not update asset status.', 'error');
    }
  };

  const handleDeleteAsset = async (id: string) => {
    const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify('Asset deleted.');
      await onRefreshAssets();
    } else {
      const data = await res.json().catch(() => ({}));
      onNotify(data.error || 'Could not delete asset.', 'error');
    }
  };

  const handleExternalSearch = async () => {
    setExtLoading(true);
    setExtMessage(null);
    setExtResults([]);
    try {
      const res = await fetch(
        `/api/collector/search?source=${encodeURIComponent(extSource)}&q=${encodeURIComponent(extQuery)}`
      );
      const data = await res.json();
      if (data.ok) {
        setExtResults(data.results || []);
        if ((data.results || []).length === 0) {
          setExtMessage('No models matched that query.');
        }
      } else {
        setExtMessage(data.message || 'External repository query unavailable.');
      }
    } catch {
      setExtMessage('Unable to contact asset collector backend.');
    } finally {
      setExtLoading(false);
    }
  };

  const handleRegisterExternal = async (item: SearchResult) => {
    const res = await fetch('/api/collector/register-external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: item.name,
        category: ASSET_CATEGORIES.some((c) => c.id === item.category) ? item.category : 'decor',
        source: item.source,
        sourceId: item.sourceId,
        sourceUrl: item.sourceUrl,
        author: item.author,
        license: item.license,
        licenseUrl: item.licenseUrl,
        format: item.formats[0] === 'obj' ? 'obj' : item.formats[0] === 'fbx' ? 'fbx' : 'gltf',
        tags: item.tags,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onNotify(`Indexed "${item.name}" (${item.license}) into review queue.`);
      await onRefreshAssets();
    } else {
      onNotify(data.error || 'Could not register asset.', 'error');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0D11] p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Asset Management &amp; Collector
            </h1>
            <p className="mt-1 text-sm text-[#8F98A8]">
              Import GLB/GLTF/OBJ/FBX models, verify file integrity and licenses, and query compliant public 3D repositories.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#141821] border border-white/[0.08] shrink-0">
            {(
              [
                ['library', 'Library & Review'],
                ['upload', 'Import 3D File'],
                ['collector', 'External Sources'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  subTab === id ? 'bg-[#C9A36A] text-[#0B0D11]' : 'text-[#9DA7B6] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'library' && (
          <div className="space-y-4">
            {/* Search & filters */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#7E8796]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, license, source, or category..."
                  className="w-full h-9 pl-9 pr-3 bg-[#141821] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#C9A36A]"
                />
              </div>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="h-9 px-3 bg-[#141821] border border-white/[0.1] text-xs text-[#E6E9EF]"
              >
                <option value="all">All Categories</option>
                {ASSET_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-3 bg-[#141821] border border-white/[0.1] text-xs text-[#E6E9EF]"
              >
                <option value="all">All Statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending Review</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>

            {/* Clean horizontal table */}
            <div className="overflow-x-auto border border-white/[0.08] bg-[#131720]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8590A2]">
                    <th className="py-3 px-4 font-medium">Asset</th>
                    <th className="py-3 px-3 font-medium">Category</th>
                    <th className="py-3 px-3 font-medium">Format</th>
                    <th className="py-3 px-3 font-medium">Dimensions (m)</th>
                    <th className="py-3 px-3 font-medium">Source &amp; License</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredAssets.map((asset) => (
                    <tr key={asset.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{asset.name}</div>
                        <div className="text-[11px] text-[#788296] truncate max-w-[260px]">
                          {asset.author || 'Unknown'} · {asset.textureStatus}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[#B9C1CE] capitalize">{asset.category}</td>
                      <td className="py-3 px-3 font-mono-tabular text-[#E0C18B] uppercase">
                        {asset.format}
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-[#9AA4B4]">
                        {asset.dimensions.width.toFixed(2)}×{asset.dimensions.depth.toFixed(2)}×
                        {asset.dimensions.height.toFixed(2)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-[#C5CCD6]">{asset.license}</div>
                        <div className="text-[11px] text-[#788296]">{asset.source}</div>
                      </td>
                      <td className="py-3 px-3 capitalize text-[#C5CCD6]">{asset.status}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {asset.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(asset.id, 'approved')}
                              className="p-1.5 bg-[#1C2431] hover:bg-emerald-600/30 text-[#C5CCD6] hover:text-emerald-300 cursor-pointer"
                              title="Approve asset"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {asset.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(asset.id, 'rejected')}
                              className="p-1.5 bg-[#1C2431] hover:bg-red-600/30 text-[#C5CCD6] hover:text-red-300 cursor-pointer"
                              title="Reject asset"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {(asset.format === 'procedural' || (asset.filePath && asset.status === 'approved')) && (
                            <button
                              type="button"
                              onClick={() => onAddToScene(asset)}
                              className="px-2.5 py-1 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Place</span>
                            </button>
                          )}
                          {asset.format !== 'procedural' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAsset(asset.id)}
                              className="p-1.5 bg-[#1C2431] hover:bg-red-500/20 text-[#8F98A8] hover:text-red-400 cursor-pointer"
                              title="Delete asset"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {subTab === 'upload' && (
          <div className="max-w-2xl border border-white/[0.08] bg-[#131720] p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-white">Upload &amp; Validate 3D Asset</h2>
              <p className="mt-1 text-xs text-[#8F98A8]">
                Supports GLB, GLTF, OBJ, and FBX (max 50 MB). Server validates file signature, bounding box dimensions, texture availability, and SHA-256 duplicates.
              </p>
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="border border-dashed border-white/20 bg-[#0D1016] hover:border-[#C9A36A] p-8 text-center cursor-pointer transition-colors"
            >
              <Upload className="w-6 h-6 mx-auto text-[#C9A36A]" />
              <div className="mt-2 text-sm text-white font-medium">
                {selectedFile ? selectedFile.name : 'Click to choose a .glb, .gltf, .obj, or .fbx file'}
              </div>
              <div className="mt-1 text-xs text-[#7E8796]">
                {selectedFile
                  ? `${(selectedFile.size / 1024).toFixed(1)} KB ready for validation`
                  : 'Never accepts 2D images as substitutes for 3D geometry.'}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".glb,.gltf,.obj,.fbx"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setSelectedFile(f);
                  if (f && !uploadName) setUploadName(f.name.replace(/\.[^.]+$/, ''));
                }}
                className="hidden"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="text-xs text-[#9AA4B4]">
                Asset Name
                <input
                  type="text"
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder="Nordic Oak Armchair"
                  className="mt-1 w-full h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
                />
              </label>
              <label className="text-xs text-[#9AA4B4]">
                Category
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value as AssetCategory)}
                  className="mt-1 w-full h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
                >
                  {ASSET_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[#9AA4B4]">
                License
                <input
                  type="text"
                  value={uploadLicense}
                  onChange={(e) => setUploadLicense(e.target.value)}
                  placeholder="CC0-1.0 / CC-BY-4.0"
                  className="mt-1 w-full h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
                />
              </label>
              <label className="text-xs text-[#9AA4B4]">
                Author / Source
                <input
                  type="text"
                  value={uploadAuthor}
                  onChange={(e) => setUploadAuthor(e.target.value)}
                  placeholder="Creator or Studio Name"
                  className="mt-1 w-full h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading || !selectedFile}
              className="h-9 px-5 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-sm font-semibold disabled:opacity-40 cursor-pointer"
            >
              {uploading ? 'Validating & Importing...' : 'Validate & Import Asset'}
            </button>
          </div>
        )}

        {subTab === 'collector' && (
          <div className="space-y-6">
            {/* Live Compliant Search */}
            <div className="border border-white/[0.08] bg-[#131720] p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={extSource}
                  onChange={(e) => setExtSource(e.target.value as 'poly_haven' | 'sketchfab')}
                  className="h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-xs text-white"
                >
                  <option value="poly_haven">Poly Haven (CC0 Public API)</option>
                  <option value="sketchfab">Sketchfab Data API v3</option>
                </select>
                <input
                  type="text"
                  value={extQuery}
                  onChange={(e) => setExtQuery(e.target.value)}
                  placeholder="Search models (e.g. chair, sofa, lamp, plant)..."
                  className="flex-1 min-w-[200px] h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
                />
                <button
                  type="button"
                  onClick={handleExternalSearch}
                  disabled={extLoading}
                  className="h-9 px-4 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-xs font-semibold cursor-pointer disabled:opacity-40"
                >
                  {extLoading ? 'Searching...' : 'Search Repository'}
                </button>
              </div>

              {extMessage && (
                <p className="text-xs text-[#C5CCD6] border border-white/[0.08] bg-[#0D1016] px-3 py-2.5">
                  {extMessage}
                </p>
              )}

              {extResults.length > 0 && (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                  {extResults.map((item) => (
                    <div
                      key={`${item.source}:${item.sourceId}`}
                      className="border border-white/[0.08] bg-[#171C26] p-3.5 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-medium text-white leading-snug">{item.name}</h3>
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[#8F98A8] hover:text-white shrink-0"
                            title="Open source page"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                        <p className="mt-1 text-[11px] text-[#8F98A8]">
                          {item.author} · {item.license} · {item.formats.join('/').toUpperCase()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRegisterExternal(item)}
                        className="w-full h-8 bg-[#222938] hover:bg-[#C9A36A] hover:text-[#0B0D11] text-xs font-medium text-white transition-colors cursor-pointer"
                      >
                        Add Metadata to Review Queue
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Repository Compliance Matrix */}
            <div className="border border-white/[0.08] bg-[#131720] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8590A2]">
                    <th className="py-3 px-4 font-medium">Repository</th>
                    <th className="py-3 px-3 font-medium">License Model</th>
                    <th className="py-3 px-3 font-medium">Formats</th>
                    <th className="py-3 px-3 font-medium">API Status</th>
                    <th className="py-3 px-4 font-medium">Compliance Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {sources.map((src) => (
                    <tr key={src.id}>
                      <td className="py-3 px-4 font-medium text-white">{src.name}</td>
                      <td className="py-3 px-3 text-[#C5CCD6]">{src.licenseModel}</td>
                      <td className="py-3 px-3 font-mono-tabular text-[#E0C18B]">
                        {src.supportedFormats.join(', ')}
                      </td>
                      <td className="py-3 px-3 text-[#9AA4B4]">
                        {src.liveSearchAvailable ? 'Live search active' : 'Manual licensed import'}
                      </td>
                      <td className="py-3 px-4 text-[#8590A2] max-w-sm">{src.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
