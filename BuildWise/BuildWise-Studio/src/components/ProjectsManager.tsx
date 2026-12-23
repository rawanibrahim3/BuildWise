import { useRef, useState } from 'react';
import { Copy, Download, FolderOpen, Plus, Trash2, Upload } from 'lucide-react';
import type { BuildWiseSceneV1, ProjectSummary } from '../types/scene.ts';

interface ProjectsManagerProps {
  projects: ProjectSummary[];
  activeProjectId: string;
  activeScene: BuildWiseSceneV1;
  onOpenProject: (id: string) => Promise<void>;
  onCreateProject: (params: {
    name: string;
    template: 'courtyard_villa' | 'blank_room';
    roomLength: number;
    roomWidth: number;
    wallHeight: number;
    wallThickness: number;
  }) => Promise<void>;
  onDuplicateProject: (id: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onImportSceneJson: (sceneJson: unknown) => Promise<void>;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function ProjectsManager({
  projects,
  activeProjectId,
  activeScene,
  onOpenProject,
  onCreateProject,
  onDuplicateProject,
  onDeleteProject,
  onImportSceneJson,
  onNotify,
}: ProjectsManagerProps) {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('New Architectural Residence');
  const [template, setTemplate] = useState<'blank_room' | 'courtyard_villa'>('blank_room');
  const [length, setLength] = useState(6.0);
  const [width, setWidth] = useState(5.0);
  const [height, setHeight] = useState(3.0);
  const [thickness, setThickness] = useState(0.2);
  const [creating, setCreating] = useState(false);

  const handleExportActive = () => {
    const blob = new Blob([JSON.stringify(activeScene, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeScene.projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}_scene.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    try {
      const parsed = JSON.parse(text);
      await onImportSceneJson(parsed);
    } catch {
      onNotify('Invalid JSON file. Please upload a BuildWiseSceneV1 export.', 'error');
    } finally {
      if (importRef.current) importRef.current.value = '';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0D11] p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Projects</h1>
            <p className="mt-1 text-sm text-[#8F98A8]">
              Create, duplicate, reopen, export, and import portable BuildWiseSceneV1 JSON architectural projects.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/export/project.zip"
              download="BuildWise_3D_Engine.zip"
              className="h-9 px-3.5 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Project (.zip)</span>
            </a>
            <button
              type="button"
              onClick={handleExportActive}
              className="h-9 px-3.5 bg-[#171C26] hover:bg-[#222938] border border-white/[0.1] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Scene JSON</span>
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="h-9 px-3.5 bg-[#171C26] hover:bg-[#222938] border border-white/[0.1] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Scene JSON</span>
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".json"
              onChange={(e) => handleFileImport(e.target.files?.[0])}
              className="hidden"
            />
          </div>
        </div>

        {/* New Project Builder */}
        <section className="border border-white/[0.08] bg-[#131720] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Create New Project</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <label className="lg:col-span-2 text-xs text-[#9AA4B4]">
              Project Name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full h-9 px-3 bg-[#0D1016] border border-white/[0.1] text-sm text-white"
              />
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Template
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as 'blank_room' | 'courtyard_villa')}
                className="mt-1 w-full h-9 px-2 bg-[#0D1016] border border-white/[0.1] text-xs text-white"
              >
                <option value="blank_room">Parametric Room</option>
                <option value="courtyard_villa">Furnished Villa Suite</option>
              </select>
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Length × Width (m)
              <div className="mt-1 flex gap-1">
                <input
                  type="number"
                  step={0.5}
                  min={2}
                  max={25}
                  value={length}
                  onChange={(e) => setLength(Number(e.target.value))}
                  className="w-1/2 h-9 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
                <input
                  type="number"
                  step={0.5}
                  min={2}
                  max={25}
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value))}
                  className="w-1/2 h-9 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
              </div>
            </label>
            <label className="text-xs text-[#9AA4B4]">
              Height / Wall (m)
              <div className="mt-1 flex gap-1">
                <input
                  type="number"
                  step={0.1}
                  min={2.2}
                  max={6}
                  value={height}
                  onChange={(e) => setHeight(Number(e.target.value))}
                  className="w-1/2 h-9 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
                <input
                  type="number"
                  step={0.02}
                  min={0.08}
                  max={0.5}
                  value={thickness}
                  onChange={(e) => setThickness(Number(e.target.value))}
                  className="w-1/2 h-9 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
              </div>
            </label>
            <button
              type="button"
              disabled={creating || !name.trim()}
              onClick={async () => {
                setCreating(true);
                await onCreateProject({
                  name: name.trim(),
                  template,
                  roomLength: length,
                  roomWidth: width,
                  wallHeight: height,
                  wallThickness: thickness,
                });
                setCreating(false);
              }}
              className="h-9 px-4 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creating ? 'Creating' : 'Create'}</span>
            </button>
          </div>
        </section>

        {/* Project Cards */}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((proj) => {
            const isActive = proj.id === activeProjectId;
            return (
              <div
                key={proj.id}
                className={`border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isActive
                    ? 'border-[#C9A36A]/70 bg-[#171C26]'
                    : 'border-white/[0.08] bg-[#131720]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-semibold text-white">{proj.name}</h3>
                    {isActive && (
                      <span className="text-[11px] font-medium text-[#E0C18B]">Open</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-[#8F98A8] leading-relaxed line-clamp-2">
                    {proj.description || 'Architectural 3D project'}
                  </p>
                  <div className="mt-3 font-mono-tabular text-[11px] text-[#7E8796]">
                    {proj.roomCount} rooms · {proj.wallCount} walls · {proj.objectCount} objects
                  </div>
                  <div className="mt-1 text-[11px] text-[#667085]">
                    Updated {new Date(proj.updatedAt).toLocaleString()}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => onOpenProject(proj.id)}
                    className="flex-1 h-8 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open in Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateProject(proj.id)}
                    className="h-8 w-8 bg-[#1D2432] hover:bg-[#283244] text-[#C5CCD6] flex items-center justify-center cursor-pointer"
                    title="Duplicate project"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={projects.length <= 1}
                    onClick={() => onDeleteProject(proj.id)}
                    className="h-8 w-8 bg-[#1D2432] hover:bg-red-500/20 text-[#8F98A8] hover:text-red-400 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                    title="Delete project"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
