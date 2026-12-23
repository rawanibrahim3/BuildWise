import { useEffect, useState } from 'react';
import { Camera, Download, FileCode2, Server } from 'lucide-react';
import type { BuildWiseSceneV1, RenderJobRecord, RenderSettings } from '../types/scene.ts';

interface BlenderCaps {
  available: boolean;
  binaryPath: string;
  version: string | null;
  workerUrlConfigured: boolean;
  reason: string;
}

interface RenderStudioProps {
  scene: BuildWiseSceneV1;
  onUpdateRenderSettings: (patch: Partial<RenderSettings>) => void;
  onCaptureStageASnapshot: (width: number, height: number) => string | null;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function RenderStudio({
  scene,
  onUpdateRenderSettings,
  onCaptureStageASnapshot,
  onNotify,
}: RenderStudioProps) {
  const [caps, setCaps] = useState<BlenderCaps | null>(null);
  const [jobs, setJobs] = useState<RenderJobRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [stageAPreview, setStageAPreview] = useState<string | null>(null);
  const [snapRes, setSnapRes] = useState<'1280x720' | '1920x1080' | '2560x1440'>('1920x1080');

  const fetchRenderState = async () => {
    try {
      const [cRes, jRes] = await Promise.all([
        fetch('/api/render/capabilities'),
        fetch('/api/render/jobs'),
      ]);
      if (cRes.ok) setCaps(await cRes.json());
      if (jRes.ok) {
        const jData = await jRes.json();
        setJobs(jData.jobs || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchRenderState();
  }, []);

  const handleCaptureStageA = () => {
    const [w, h] = snapRes.split('x').map(Number);
    const dataUrl = onCaptureStageASnapshot(w, h);
    if (!dataUrl) {
      onNotify('Open the Studio viewport first to capture a live frame.', 'error');
      return;
    }
    setStageAPreview(dataUrl);
    onNotify(`Captured Stage A real-time WebGL frame (${w}×${h}).`);
  };

  const handleSubmitCyclesJob = async () => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Could not submit render job.', 'error');
      } else {
        const job: RenderJobRecord = data.job;
        setJobs((prev) => [job, ...prev]);
        if (job.status === 'blender_unavailable') {
          onNotify(
            'Exported Cycles bundle (scene.json + render_scene.py). Blender is not installed on this host.',
            'info'
          );
        } else if (job.status === 'completed') {
          onNotify('Blender Cycles render completed.');
        } else {
          onNotify(`Render job status: ${job.status}`);
        }
      }
    } catch {
      onNotify('Network error submitting render job.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const rs = scene.renderSettings;

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0D11] p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="pb-5 border-b border-white/[0.08]">
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Two-Stage Rendering Pipeline
          </h1>
          <p className="mt-1 text-sm text-[#8F98A8]">
            Stage A captures instant real-time PBR WebGL views. Stage B reconstructs the exact BuildWiseSceneV1 geometry, materials, and lighting in Blender Cycles with AgX color management.
          </p>
        </div>

        {/* Stage A: Real-Time WebGL Snapshot */}
        <section className="grid lg:grid-cols-12 gap-6 border border-white/[0.08] bg-[#131720] p-6">
          <div className="lg:col-span-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Stage A · Real-Time WebGL Capture
              </h2>
              <p className="mt-1 text-xs text-[#8F98A8]">
                Direct high-resolution capture of the active Three.js physically based preview. Clearly distinguished from path-traced Cycles output.
              </p>
            </div>
            <label className="block text-xs text-[#9AA4B4]">
              Capture Resolution
              <select
                value={snapRes}
                onChange={(e) => setSnapRes(e.target.value as '1280x720' | '1920x1080' | '2560x1440')}
                className="mt-1 w-full h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
              >
                <option value="1280x720">1280 × 720 (HD)</option>
                <option value="1920x1080">1920 × 1080 (Full HD)</option>
                <option value="2560x1440">2560 × 1440 (QHD)</option>
              </select>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCaptureStageA}
                className="h-9 px-4 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Capture Live Frame</span>
              </button>
              {stageAPreview && (
                <a
                  href={stageAPreview}
                  download={`${scene.projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}_stageA_${snapRes}.png`}
                  className="h-9 px-3.5 bg-[#1C2330] hover:bg-[#273041] border border-white/[0.1] text-xs text-white flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PNG</span>
                </a>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#0B0E13] border border-white/[0.08] aspect-video flex items-center justify-center overflow-hidden">
            {stageAPreview ? (
              <img
                src={stageAPreview}
                alt="Stage A Real-Time WebGL Snapshot"
                className="w-full h-full object-contain"
              />
            ) : (
              <p className="text-xs text-[#6E7789] px-6 text-center">
                No snapshot captured yet. Click Capture Live Frame to export the current Three.js PBR viewport.
              </p>
            )}
          </div>
        </section>

        {/* Stage B: Blender Cycles */}
        <section className="border border-white/[0.08] bg-[#131720] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
            <div>
              <h2 className="text-base font-semibold text-white">
                Stage B · Blender Cycles Path-Tracing Engine
              </h2>
              <p className="mt-1 text-xs text-[#8F98A8]">
                {caps
                  ? caps.available
                    ? `Host ready: ${caps.version}`
                    : caps.reason
                  : 'Checking host Blender Cycles availability...'}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#E0C18B] shrink-0">
              <Server className="w-3.5 h-3.5" />
              <span>{caps?.available ? 'Cycles Online' : 'Export Bundle Mode'}</span>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="text-xs text-[#9AA4B4]">
              Resolution Width (px)
              <input
                type="number"
                step={160}
                min={640}
                max={7680}
                value={rs.width}
                onChange={(e) => onUpdateRenderSettings({ width: Number(e.target.value) })}
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-sm text-white"
              />
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Resolution Height (px)
              <input
                type="number"
                step={90}
                min={360}
                max={4320}
                value={rs.height}
                onChange={(e) => onUpdateRenderSettings({ height: Number(e.target.value) })}
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-sm text-white"
              />
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Path Tracing Samples
              <input
                type="number"
                step={32}
                min={16}
                max={4096}
                value={rs.samples}
                onChange={(e) => onUpdateRenderSettings({ samples: Number(e.target.value) })}
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-sm text-white"
              />
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Denoiser
              <select
                value={rs.denoiser}
                onChange={(e) =>
                  onUpdateRenderSettings({ denoiser: e.target.value as RenderSettings['denoiser'] })
                }
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] text-xs text-white"
              >
                <option value="OPENIMAGEDENOISE">OpenImageDenoise (CPU/GPU)</option>
                <option value="OPTIX">NVIDIA OptiX</option>
                <option value="NONE">None</option>
              </select>
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Color Management
              <select
                value={rs.colorManagement}
                onChange={(e) =>
                  onUpdateRenderSettings({
                    colorManagement: e.target.value as RenderSettings['colorManagement'],
                  })
                }
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] text-xs text-white"
              >
                <option value="AgX">AgX (Recommended)</option>
                <option value="Filmic">Filmic</option>
                <option value="Standard">Standard</option>
              </select>
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Contrast Look
              <select
                value={rs.look}
                onChange={(e) =>
                  onUpdateRenderSettings({ look: e.target.value as RenderSettings['look'] })
                }
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] text-xs text-white"
              >
                <option value="AgX - Medium High Contrast">AgX - Medium High Contrast</option>
                <option value="AgX - High Contrast">AgX - High Contrast</option>
                <option value="AgX - Base Contrast">AgX - Base Contrast</option>
                <option value="None">None</option>
              </select>
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Max GI Bounces
              <input
                type="number"
                min={2}
                max={32}
                value={rs.maxBounces}
                onChange={(e) => onUpdateRenderSettings({ maxBounces: Number(e.target.value) })}
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-sm text-white"
              />
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Exposure (EV)
              <input
                type="number"
                step={0.1}
                min={-4}
                max={4}
                value={rs.exposureEV}
                onChange={(e) => onUpdateRenderSettings({ exposureEV: Number(e.target.value) })}
                className="mt-1 w-full h-9 px-2.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-sm text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitCyclesJob}
              className="h-9 px-5 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              {submitting
                ? 'Preparing Scene Bundle...'
                : caps?.available
                  ? 'Render with Blender Cycles'
                  : 'Export Cycles Render Bundle'}
            </button>
            <span className="font-mono-tabular text-[11px] text-[#7E8796]">
              CLI: blender --background --python render_scene.py -- --scene scene.json --output render.png
            </span>
          </div>
        </section>

        {/* Render Jobs History */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Render Jobs ({jobs.length})</h2>
          {jobs.length === 0 ? (
            <div className="border border-white/[0.08] bg-[#131720] p-6 text-xs text-[#808A9B]">
              No Blender Cycles jobs submitted yet. Submit a job above to generate the exported scene package or render when Blender is available.
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="border border-white/[0.08] bg-[#131720] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-white">{job.projectName}</span>
                      <span className="mx-2 text-[#667085]">·</span>
                      <span className="font-mono-tabular text-xs text-[#E0C18B]">{job.id}</span>
                      <span className="mx-2 text-[#667085]">·</span>
                      <span className="text-xs text-[#9AA4B4]">
                        {job.status === 'blender_unavailable'
                          ? 'Requires Blender worker (bundle ready)'
                          : job.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={job.sceneBundleUrl}
                        className="px-2.5 py-1 bg-[#1D2432] hover:bg-[#283244] text-[11px] text-white flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>scene.json</span>
                      </a>
                      <a
                        href={job.pythonScriptUrl}
                        className="px-2.5 py-1 bg-[#1D2432] hover:bg-[#283244] text-[11px] text-white flex items-center gap-1"
                      >
                        <FileCode2 className="w-3 h-3" />
                        <span>render_scene.py</span>
                      </a>
                      {job.imageUrl && (
                        <a
                          href={job.imageUrl}
                          download={`${job.id}.png`}
                          className="px-2.5 py-1 bg-[#C9A36A] text-[#0B0D11] font-semibold text-[11px]"
                        >
                          Download Render
                        </a>
                      )}
                    </div>
                  </div>
                  {job.imageUrl && (
                    <img
                      src={job.imageUrl}
                      alt={`Cycles Render ${job.id}`}
                      className="max-h-[420px] border border-white/[0.08]"
                    />
                  )}
                  <pre className="bg-[#0B0E13] border border-white/[0.06] p-2.5 font-mono-tabular text-[11px] text-[#8F98A8] overflow-x-auto leading-relaxed">
                    {job.logs.join('\n')}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
