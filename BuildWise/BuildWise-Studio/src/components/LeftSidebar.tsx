import { useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Columns,
  DoorOpen,
  Eye,
  Footprints,
  Home,
  Layers,
  PanelLeftClose,
  Plus,
  Search,
  Square,
  Trash2,
  Trees,
  X,
} from 'lucide-react';
import {
  ASSET_CATEGORIES,
  FURNITURE_CATALOG,
  type FurnitureCatalogItem,
} from '../data/catalog.ts';
import {
  computePlotAreaStats,
  DEFAULT_FLOOR_ID,
  getPlotBounds,
  getSceneFloors,
  type SmartHomeTemplateId,
} from '../data/defaultScene.ts';
import { FurnitureThumb } from './FurnitureThumb.tsx';
import type {
  AssetCategory,
  BuildWiseSceneV1,
  DoorStyle,
  GardenSurfaceStyle,
  ImportedAssetRecord,
  PlotBounds,
  RoomEntity,
  WindowStyle,
} from '../types/scene.ts';
import type { SelectionTarget } from '../engine/BuildWiseViewport.ts';

interface LeftSidebarProps {
  scene: BuildWiseSceneV1;
  activeFloorId: string;
  onSelectFloor: (floorId: string) => void;
  onAddFloor: (mode: 'duplicate' | 'blank') => void;
  onDeleteFloor: (floorId: string) => void;
  onUpdateFloorHeight: (floorId: string, height: number) => void;
  onUpdatePlotBounds: (plot: PlotBounds) => void;
  onEnterRoom: (room: RoomEntity) => void;
  importedAssets: ImportedAssetRecord[];
  selection: SelectionTarget;
  onSelect: (target: SelectionTarget) => void;
  onAddRoom: (params: {
    name: string;
    length: number;
    width: number;
    wallHeight: number;
    wallThickness: number;
    centerX: number;
    centerZ: number;
  }) => void;
  onAddWall: (params: {
    name: string;
    startX: number;
    startZ: number;
    endX: number;
    endZ: number;
    height: number;
    thickness: number;
    isPartition: boolean;
  }) => void;
  onAddColumn: (shape: 'circular' | 'rectangular') => void;
  onAddOpening: (
    wallId: string,
    type: 'door' | 'window',
    style: DoorStyle | WindowStyle,
    dims?: { width?: number; height?: number; sillHeight?: number }
  ) => void;
  onAddFurniture: (item: FurnitureCatalogItem) => void;
  onAddImportedAsset: (asset: ImportedAssetRecord) => void;
  onDeleteRoom: (roomId: string) => void;
  onDeleteWall: (wallId: string) => void;
  onAddGarden: (params: {
    name: string;
    length: number;
    width: number;
    surfaceStyle: GardenSurfaceStyle;
    hasHedgeBorder: boolean;
    hasPathway: boolean;
    hasPool: boolean;
  }) => void;
  onDeleteGarden: (gardenId: string) => void;
  onApplyHomeTemplate: (preset: SmartHomeTemplateId) => void;
  onClose: () => void;
}

export function LeftSidebar({
  scene,
  activeFloorId,
  onSelectFloor,
  onAddFloor,
  onDeleteFloor,
  onUpdateFloorHeight,
  onUpdatePlotBounds,
  onEnterRoom,
  importedAssets,
  selection,
  onSelect,
  onAddRoom,
  onAddWall,
  onAddColumn,
  onAddOpening,
  onAddFurniture,
  onAddImportedAsset,
  onDeleteRoom,
  onDeleteWall,
  onAddGarden,
  onDeleteGarden,
  onApplyHomeTemplate,
  onClose,
}: LeftSidebarProps) {
  const [tab, setTab] = useState<'build' | 'library'>('build');
  const [openSection, setOpenSection] = useState<
    'land' | 'room' | 'openings' | 'garden' | 'layouts' | 'partitions' | 'list'
  >('land');
  const [category, setCategory] = useState<AssetCategory | 'all' | 'imported'>('all');
  const [search, setSearch] = useState('');
  const [previewItem, setPreviewItem] = useState<FurnitureCatalogItem | null>(null);

  // Parametric Room creation form
  const [roomName, setRoomName] = useState('Master Suite');
  const [roomLen, setRoomLen] = useState(4.6);
  const [roomWid, setRoomWid] = useState(4.0);
  const [roomH, setRoomH] = useState(3.0);
  const [roomT, setRoomT] = useState(0.2);

  // Garden Zone Builder form
  const [gardenName, setGardenName] = useState('Side Lawn & Pool');
  const [gardenLen, setGardenLen] = useState(8.0);
  const [gardenWid, setGardenWid] = useState(3.4);
  const [gardenStyle, setGardenStyle] = useState<GardenSurfaceStyle>('lawn');
  const [gardenPool, setGardenPool] = useState(false);
  const [gardenHedge, setGardenHedge] = useState(true);
  const [gardenPath, setGardenPath] = useState(true);

  // Custom Partition Wall form
  const [wallName, setWallName] = useState('Interior Partition');
  const [wallLen, setWallLen] = useState(2.8);
  const [wallThick, setWallThick] = useState(0.14);

  // Custom Opening (Window / Door) shape & dimensions builder
  const [openType, setOpenType] = useState<'window' | 'door'>('window');
  const [winStyle, setWinStyle] = useState<WindowStyle>('panoramic_fixed');
  const [doorStyle, setDoorStyle] = useState<DoorStyle>('single_panel');
  const [openW, setOpenW] = useState(2.0);
  const [openH, setOpenH] = useState(1.5);
  const [openSill, setOpenSill] = useState(0.85);

  const floors = getSceneFloors(scene);
  const plot = getPlotBounds(scene);
  const areaStats = useMemo(() => computePlotAreaStats(scene), [scene]);
  const gardens = scene.gardens ?? [];
  const floorRooms = scene.rooms.filter(
    (r) => (r.floorId ?? floors[0]?.id ?? DEFAULT_FLOOR_ID) === activeFloorId
  );
  const floorWalls = scene.walls.filter(
    (w) => (w.floorId ?? floors[0]?.id ?? DEFAULT_FLOOR_ID) === activeFloorId
  );

  // Opening target selector
  const defaultWallId =
    selection?.type === 'wall'
      ? selection.id
      : selection?.type === 'opening'
        ? selection.wallId
        : floorWalls[0]?.id ?? scene.walls[0]?.id ?? '';

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FURNITURE_CATALOG.filter((item) => {
      if (category === 'imported') return false;
      if (category !== 'all' && item.category !== category) return false;
      if (q && !`${item.name} ${item.category} ${item.description}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [category, search]);

  const approvedUploadedAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return importedAssets.filter((a) => {
      if (a.format === 'procedural' || !a.filePath) return false;
      if (a.status !== 'approved') return false;
      if (category !== 'all' && category !== 'imported' && a.category !== category) return false;
      if (q && !`${a.name} ${a.category} ${a.license}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [importedAssets, category, search]);

  const handleCreateRoom = () => {
    const maxX = floorRooms.reduce((m, r) => Math.max(m, r.centerX + r.length / 2), -plot.width / 2 + 0.5);
    let targetCenterX = maxX + roomLen / 2;
    let targetCenterZ = 0;
    // Wrap onto next row inside plot if reaching right boundary
    if (targetCenterX + roomLen / 2 > plot.width / 2 - 0.1) {
      targetCenterX = 0;
      targetCenterZ = Math.min(plot.depth / 2 - roomWid / 2 - 0.1, 2.0);
    }
    onAddRoom({
      name: roomName.trim() || `Room ${scene.rooms.length + 1}`,
      length: Math.max(2, Math.min(plot.width - 0.2, roomLen)),
      width: Math.max(2, Math.min(plot.depth - 0.2, roomWid)),
      wallHeight: Math.max(2.2, Math.min(6, roomH)),
      wallThickness: Math.max(0.08, Math.min(0.5, roomT)),
      centerX: Number(targetCenterX.toFixed(2)),
      centerZ: Number(targetCenterZ.toFixed(2)),
    });
  };

  const activeFloorObj = floors.find((f) => f.id === activeFloorId) ?? floors[0];
  const isGroundTarget = (activeFloorObj?.index ?? 0) === 0;
  const requestedRoomArea = Math.max(0, roomLen * roomWid);
  const exceedsGroundBudget = isGroundTarget && requestedRoomArea > areaStats.remainingArea + 0.5;
  const requestedGardenArea = Math.max(0, gardenLen * gardenWid);
  const exceedsGardenBudget = requestedGardenArea > areaStats.remainingArea + 0.5;

  const toggleSection = (
    key: 'land' | 'room' | 'openings' | 'garden' | 'layouts' | 'partitions' | 'list'
  ) => setOpenSection((prev) => (prev === key ? 'list' : key));

  return (
    <aside className="w-full lg:w-[292px] shrink-0 h-full bg-[#0D1015] border-r border-white/[0.08] flex flex-col select-none">
      {/* Rail Tabs */}
      <div className="h-11 shrink-0 border-b border-white/[0.07] flex items-center justify-between px-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('build')}
            className={`px-3 py-1.5 text-[11px] uppercase tracking-[0.04em] font-medium whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'build'
                ? 'bg-[#C9A36A]/18 text-[#E5C896]'
                : 'text-[#848E9F] hover:text-white'
            }`}
          >
            Build
          </button>
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`px-3 py-1.5 text-[11px] uppercase tracking-[0.04em] font-medium whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'library'
                ? 'bg-[#C9A36A]/18 text-[#E5C896]'
                : 'text-[#848E9F] hover:text-white'
            }`}
          >
            Furniture
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 flex items-center justify-center text-[#788294] hover:text-white cursor-pointer"
          title="Collapse panel"
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Persistent Target Floor Bar so user always knows where new rooms & items go */}
      <div className="shrink-0 px-3.5 py-2.5 bg-[#090B0F] border-b border-white/[0.07]">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] uppercase tracking-[0.05em] text-[#8E98AA] flex items-center gap-1">
            <Layers className="w-3 h-3 text-[#C9A36A]" />
            <span>Adding To Floor</span>
          </span>
          <span className="font-mono-tabular text-[10px] text-[#C9A36A]">
            {activeFloorObj?.name ?? 'Ground Floor'}
          </span>
        </div>
        <div className="flex items-center gap-1 overflow-x-auto">
          {floors.map((fl) => {
            const active = fl.id === activeFloorId;
            return (
              <button
                key={fl.id}
                type="button"
                onClick={() => onSelectFloor(fl.id)}
                className={`h-6 px-2.5 text-[10px] font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#C9A36A] border-[#C9A36A] text-[#0B0D11]'
                    : 'bg-[#12161E] border-white/[0.08] text-[#A9B1BE] hover:text-white'
                }`}
              >
                {fl.index === 0 ? 'GF' : `L${fl.index}`}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onAddFloor('duplicate')}
            className="h-6 px-2 text-[10px] text-[#D9B982] bg-[#12161E] border border-[#C9A36A]/35 hover:bg-[#C9A36A]/15 whitespace-nowrap shrink-0 flex items-center gap-0.5 cursor-pointer"
            title="Add new upper floor"
          >
            <Plus className="w-3 h-3" />
            <span>New</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
        {tab === 'build' ? (
          <>
            {/* 1. Land Area & Floors (Default Open) */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('land')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF]">
                  Land Area &amp; Stories
                </span>
                <span className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-[#C9A36A]">
                  <span>{areaStats.plotArea.toFixed(0)} m²</span>
                  {openSection === 'land' ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                  )}
                </span>
              </button>
              {openSection === 'land' && (
                <div className="px-3 pb-3 pt-1 space-y-3 border-t border-white/[0.06]">
                  {/* Direct Total Land Area Input */}
                  <label className="block text-[10px] text-[#9AA4B4]">
                    Total Land Area (m²) — strict limit
                    <input
                      type="number"
                      step={5}
                      min={36}
                      max={1000000}
                      value={Math.round(plot.width * plot.depth)}
                      onChange={(e) => {
                        const targetArea = Math.max(36, Math.min(1_000_000, Number(e.target.value) || 120));
                        const ratio = plot.width / Math.max(1, plot.depth);
                        const nextDepth = Math.max(6, Math.min(1000, Math.sqrt(targetArea / ratio)));
                        const nextWidth = Math.max(6, Math.min(1000, targetArea / nextDepth));
                        onUpdatePlotBounds({
                          ...plot,
                          width: Number(nextWidth.toFixed(1)),
                          depth: Number(nextDepth.toFixed(1)),
                        });
                      }}
                      className="mt-1 w-full h-8 px-2.5 bg-[#090B0F] border border-[#C9A36A]/45 font-mono-tabular text-[13px] text-white focus:outline-none focus:border-[#C9A36A]"
                    />
                  </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#848E9F]">
                  Plot Width (m)
                  <input
                    type="number"
                    step={0.5}
                    min={6}
                    max={1000}
                    value={plot.width}
                    onChange={(e) =>
                      onUpdatePlotBounds({
                        ...plot,
                        width: Math.max(6, Math.min(1000, Number(e.target.value) || 12)),
                      })
                    }
                    className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                  />
                </label>
                <label className="text-[10px] text-[#848E9F]">
                  Plot Depth (m)
                  <input
                    type="number"
                    step={0.5}
                    min={6}
                    max={1000}
                    value={plot.depth}
                    onChange={(e) =>
                      onUpdatePlotBounds({
                        ...plot,
                        depth: Math.max(6, Math.min(1000, Number(e.target.value) || 10)),
                      })
                    }
                    className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                  />
                </label>
              </div>
              <p className="mt-1.5 text-[10px] text-[#6E7788] leading-snug">
                All rooms, gardens, and furniture stay strictly framed inside this brass lot perimeter.
              </p>

              {/* Live Area Balance Breakdown (Architect-Free Planning) */}
              <div className="mt-3 p-2.5 bg-[#12161E] border border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.04em] text-[#A9B2C0]">
                  <span>Plot Allocation</span>
                  <span className="font-mono-tabular text-[#E5C896]">
                    {Math.min(100, areaStats.coveragePercent).toFixed(0)}% used
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#090B0F] overflow-hidden flex">
                  <div
                    className="h-full bg-[#C9A36A] transition-all duration-200"
                    style={{ width: `${areaStats.builtPercent}%` }}
                    title={`Built House: ${areaStats.builtArea.toFixed(1)} m²`}
                  />
                  <div
                    className="h-full bg-[#5F8D57] transition-all duration-200"
                    style={{ width: `${areaStats.gardenPercent}%` }}
                    title={`Garden: ${areaStats.gardenArea.toFixed(1)} m²`}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono-tabular">
                  <div>
                    <div className="flex items-center gap-1 text-[#848E9F]">
                      <span className="w-1.5 h-1.5 bg-[#C9A36A] shrink-0" />
                      <span>House</span>
                    </div>
                    <div className="text-white font-medium mt-0.5">{areaStats.builtArea.toFixed(0)} m²</div>
                  </div>
                  <div>
                    <div className="flex items-center gap-1 text-[#848E9F]">
                      <span className="w-1.5 h-1.5 bg-[#5F8D57] shrink-0" />
                      <span>Garden</span>
                    </div>
                    <div className="text-white font-medium mt-0.5">{areaStats.gardenArea.toFixed(0)} m²</div>
                  </div>
                  <div>
                    <div className="text-[#848E9F]">Free</div>
                    <div className="text-[#A8B4C4] font-medium mt-0.5">{areaStats.remainingArea.toFixed(0)} m²</div>
                  </div>
                </div>
              </div>

              {/* Compact Building Stories Manager */}
              <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.04em] text-[#8E98AA]">
                  <span>Stories ({floors.length})</span>
                  <span>Height (m)</span>
                </div>
                {[...floors].reverse().map((fl) => {
                  const isActive = fl.id === activeFloorId;
                  return (
                    <div
                      key={fl.id}
                      onClick={() => onSelectFloor(fl.id)}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 border cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#C9A36A]/15 border-[#C9A36A]/45 text-white'
                          : 'bg-[#0C0F14] border-white/[0.06] text-[#A9B2C0] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium truncate">{fl.name}</div>
                        <div className="font-mono-tabular text-[9px] text-[#7D8798]">
                          Elev {fl.elevation.toFixed(1)} m
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          step={0.1}
                          min={2.4}
                          max={5.5}
                          value={fl.height}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateFloorHeight(
                              fl.id,
                              Math.max(2.4, Math.min(5.5, Number(e.target.value) || 3.0))
                            )
                          }
                          title="Floor ceiling height (m)"
                          className="w-11 h-6 px-1 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[10px] text-white text-center focus:outline-none focus:border-[#C9A36A]"
                        />
                        {fl.index > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteFloor(fl.id);
                            }}
                            className="p-1 text-[#7D8798] hover:text-red-400 cursor-pointer"
                            title="Delete upper floor"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onAddFloor('duplicate')}
                    className="h-7 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-[10px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Copy Upper</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddFloor('blank')}
                    className="h-7 bg-[#151A22] hover:bg-[#1E2531] border border-white/[0.1] text-[#E6E9EF] text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3 text-[#C9A36A]" />
                    <span>Blank Floor</span>
                  </button>
                </div>
              </div>
                </div>
              )}
            </section>

            {/* 2. Add Room to Target Floor */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('room')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF]">
                  Add Room
                </span>
                <span className="flex items-center gap-1.5 text-[10px] text-[#A9B1BE]">
                  <span>{activeFloorObj?.index === 0 ? 'GF' : `L${activeFloorObj?.index ?? 0}`}</span>
                  {openSection === 'room' ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#C9A36A]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                  )}
                </span>
              </button>
              {openSection === 'room' && (
                <div className="px-3 pb-3 pt-2 border-t border-white/[0.06]">
                  <div className="flex flex-wrap gap-1 mb-2.5">
                    {[
                      { label: 'Master', name: 'Master Suite', l: 4.8, w: 4.2, h: 3.0, t: 0.2 },
                      { label: 'Bathroom', name: 'Master Bathroom', l: 2.8, w: 2.4, h: 2.9, t: 0.16 },
                      { label: 'Dressing', name: 'Walk-In Dressing', l: 3.2, w: 2.4, h: 2.9, t: 0.16 },
                      { label: 'Bedroom', name: 'Bedroom', l: 3.8, w: 3.6, h: 2.9, t: 0.18 },
                      { label: 'Living', name: 'Living Lounge', l: 5.8, w: 4.6, h: 3.1, t: 0.22 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setRoomName(p.name);
                          setRoomLen(p.l);
                          setRoomWid(p.w);
                          setRoomH(p.h);
                          setRoomT(p.t);
                        }}
                        className="px-2 py-1 bg-[#12161E] hover:bg-[#1E2532] border border-white/[0.09] hover:border-[#C9A36A]/50 text-[10px] text-[#D5DCE6] cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="Room name"
                      className="w-full h-8 px-2.5 bg-[#090B0F] border border-white/[0.1] text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[10px] text-[#848E9F]">
                        Length (m)
                        <input
                          type="number"
                          step={0.1}
                          min={2}
                          max={plot.width}
                          value={roomLen}
                          onChange={(e) => setRoomLen(Number(e.target.value))}
                          className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                        />
                      </label>
                      <label className="text-[10px] text-[#848E9F]">
                        Width (m)
                        <input
                          type="number"
                          step={0.1}
                          min={2}
                          max={plot.depth}
                          value={roomWid}
                          onChange={(e) => setRoomWid(Number(e.target.value))}
                          className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                        />
                      </label>
                      <label className="text-[10px] text-[#848E9F]">
                        Height (m)
                        <input
                          type="number"
                          step={0.1}
                          min={2.2}
                          max={6}
                          value={roomH}
                          onChange={(e) => setRoomH(Number(e.target.value))}
                          className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                        />
                      </label>
                      <label className="text-[10px] text-[#848E9F]">
                        Thick (m)
                        <input
                          type="number"
                          step={0.02}
                          min={0.08}
                          max={0.5}
                          value={roomT}
                          onChange={(e) => setRoomT(Number(e.target.value))}
                          className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                        />
                      </label>
                    </div>
                    {exceedsGroundBudget && (
                      <p className="text-[10px] text-red-300 bg-red-500/10 border border-red-500/30 px-2 py-1.5 leading-snug">
                        Needs {requestedRoomArea.toFixed(0)} m², only {areaStats.remainingArea.toFixed(0)} m² free on Ground Floor.
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleCreateRoom}
                      className="w-full h-8 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        Add to {activeFloorObj?.name ?? 'Floor'} ({requestedRoomArea.toFixed(0)} m²)
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 3. Windows & Doors Builder (Frosted Privacy Glass included) */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('openings')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF] flex items-center gap-1.5">
                  <DoorOpen className="w-3.5 h-3.5 text-[#C9A36A]" />
                  <span>Doors &amp; Windows</span>
                </span>
                {openSection === 'openings' ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#C9A36A]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                )}
              </button>
              {openSection === 'openings' && (
                <div className="px-3 pb-3 pt-2 border-t border-white/[0.06]">
                  <p className="text-[10px] text-[#7D8798] mb-2 truncate">
                    Wall: {scene.walls.find((w) => w.id === defaultWallId)?.name ?? 'select a wall'}
                  </p>
                  <div className="grid grid-cols-2 gap-1 bg-[#090B0F] p-1 border border-white/[0.08] mb-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenType('window');
                        setOpenW(2.0);
                        setOpenH(1.5);
                        setOpenSill(0.85);
                      }}
                      className={`py-1 text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                        openType === 'window'
                          ? 'bg-[#C9A36A]/20 text-[#E5C896] font-medium'
                          : 'text-[#848E9F] hover:text-white'
                      }`}
                    >
                      <Square className="w-3 h-3" />
                      <span>Window</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenType('door');
                        setOpenW(doorStyle === 'double_french' || doorStyle === 'glass_pivot' ? 1.6 : 0.96);
                        setOpenH(2.25);
                        setOpenSill(0);
                      }}
                      className={`py-1 text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                        openType === 'door'
                          ? 'bg-[#C9A36A]/20 text-[#E5C896] font-medium'
                          : 'text-[#848E9F] hover:text-white'
                      }`}
                    >
                      <DoorOpen className="w-3 h-3" />
                      <span>Door</span>
                    </button>
                  </div>
                  <div className="space-y-2">
                    {openType === 'window' ? (
                      <select
                        value={winStyle}
                        onChange={(e) => {
                          const next = e.target.value as WindowStyle;
                          setWinStyle(next);
                          if (next === 'circular_porthole') {
                            setOpenW(1.2); setOpenH(1.2); setOpenSill(1.0);
                          } else if (next === 'panoramic_fixed') {
                            setOpenW(2.8); setOpenH(2.1); setOpenSill(0.4);
                          } else if (next === 'arched_mullion') {
                            setOpenW(1.4); setOpenH(2.0); setOpenSill(0.5);
                          } else if (next === 'bay_window') {
                            setOpenW(2.2); setOpenH(1.6); setOpenSill(0.65);
                          } else {
                            setOpenW(1.5); setOpenH(1.4); setOpenSill(0.9);
                          }
                        }}
                        className="w-full h-8 px-2 bg-[#090B0F] border border-white/[0.1] text-[11px] text-[#E6E9EF] focus:outline-none focus:border-[#C9A36A]"
                      >
                        <option value="panoramic_fixed">Panoramic Floor-to-Ceiling</option>
                        <option value="casement">Classic Casement</option>
                        <option value="sliding_modern">Modern Sliding</option>
                        <option value="arched_mullion">Arched Top Window</option>
                        <option value="circular_porthole">Circular Round Window</option>
                        <option value="bay_window">Projecting Bay Window</option>
                      </select>
                    ) : (
                      <select
                        value={doorStyle}
                        onChange={(e) => {
                          const next = e.target.value as DoorStyle;
                          setDoorStyle(next);
                          setOpenW(next === 'double_french' || next === 'glass_pivot' ? 1.6 : 0.92);
                        }}
                        className="w-full h-8 px-2 bg-[#090B0F] border border-white/[0.1] text-[11px] text-[#E6E9EF] focus:outline-none focus:border-[#C9A36A]"
                      >
                        <option value="frosted_glass">Frosted Privacy Glass (Bath)</option>
                        <option value="single_panel">Single Panel Timber</option>
                        <option value="double_french">Double French Glass</option>
                        <option value="glass_pivot">Architectural Glass Pivot</option>
                        <option value="flush_modern">Flush Modern Door</option>
                      </select>
                    )}
                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="text-[10px] text-[#848E9F]">
                        W (m)
                        <input
                          type="number" step={0.1} min={0.5} max={6.0} value={openW}
                          onChange={(e) => setOpenW(Math.max(0.5, Number(e.target.value) || 1.2))}
                          className="mt-0.5 w-full h-7 px-1.5 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                        />
                      </label>
                      <label className="text-[10px] text-[#848E9F]">
                        H (m)
                        <input
                          type="number" step={0.1} min={0.5} max={3.5} value={openH}
                          onChange={(e) => setOpenH(Math.max(0.5, Number(e.target.value) || 1.2))}
                          className="mt-0.5 w-full h-7 px-1.5 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                        />
                      </label>
                      <label className="text-[10px] text-[#848E9F]">
                        Sill (m)
                        <input
                          type="number" step={0.1} min={0} max={2.2} disabled={openType === 'door'}
                          value={openType === 'door' ? 0 : openSill}
                          onChange={(e) => setOpenSill(Math.max(0, Number(e.target.value) || 0))}
                          className="mt-0.5 w-full h-7 px-1.5 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[11px] text-white disabled:opacity-45"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={!defaultWallId}
                      onClick={() =>
                        onAddOpening(
                          defaultWallId,
                          openType,
                          openType === 'window' ? winStyle : doorStyle,
                          { width: openW, height: openH, sillHeight: openType === 'door' ? 0 : openSill }
                        )
                      }
                      className="w-full h-8 bg-[#141922] hover:bg-[#1D2432] border border-[#C9A36A]/45 text-[11px] text-[#E5C896] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Cut {openType === 'window' ? 'Window' : 'Door'} into Wall</span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 4. Garden & Pool Zone */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('garden')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF] flex items-center gap-1.5">
                  <Trees className="w-3.5 h-3.5 text-[#7CA872]" />
                  <span>Garden &amp; Pool</span>
                </span>
                {openSection === 'garden' ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#C9A36A]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                )}
              </button>
              {openSection === 'garden' && (
                <div className="px-3 pb-3 pt-2 border-t border-white/[0.06] space-y-2">
                  <input
                    type="text"
                    value={gardenName}
                    onChange={(e) => setGardenName(e.target.value)}
                    placeholder="Garden name"
                    className="w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] text-[#848E9F]">
                      Length (m)
                      <input
                        type="number" step={0.5} min={2} max={plot.width} value={gardenLen}
                        onChange={(e) => setGardenLen(Math.max(2, Number(e.target.value) || 4))}
                        className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                      />
                    </label>
                    <label className="text-[10px] text-[#848E9F]">
                      Width (m)
                      <input
                        type="number" step={0.5} min={2} max={plot.depth} value={gardenWid}
                        onChange={(e) => setGardenWid(Math.max(2, Number(e.target.value) || 3))}
                        className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                      />
                    </label>
                  </div>
                  <select
                    value={gardenStyle}
                    onChange={(e) => setGardenStyle(e.target.value as GardenSurfaceStyle)}
                    className="w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] text-[11px] text-[#E6E9EF] focus:outline-none focus:border-[#C9A36A]"
                  >
                    <option value="lawn">Natural Grass Lawn</option>
                    <option value="deck">Teak Outdoor Deck</option>
                    <option value="pavers">Travertine Stone Pavers</option>
                    <option value="courtyard_gravel">Architectural Gravel</option>
                  </select>
                  <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[10px] text-[#C5CCD6] pt-0.5">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={gardenPool} onChange={(e) => setGardenPool(e.target.checked)} className="accent-[#3DA5B8]" />
                      <span>Pool</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={gardenHedge} onChange={(e) => setGardenHedge(e.target.checked)} className="accent-[#5F8D57]" />
                      <span>Hedge</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={gardenPath} onChange={(e) => setGardenPath(e.target.checked)} className="accent-[#C9A36A]" />
                      <span>Pathway</span>
                    </label>
                  </div>
                  {exceedsGardenBudget && (
                    <p className="text-[10px] text-red-300 bg-red-500/10 border border-red-500/30 px-2 py-1 leading-snug">
                      Needs {requestedGardenArea.toFixed(0)} m², only {areaStats.remainingArea.toFixed(0)} m² free.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onAddGarden({
                        name: gardenName.trim() || `Garden ${gardens.length + 1}`,
                        length: gardenLen,
                        width: gardenWid,
                        surfaceStyle: gardenStyle,
                        hasHedgeBorder: gardenHedge,
                        hasPathway: gardenPath,
                        hasPool: gardenPool,
                      })
                    }
                    className="w-full h-8 bg-[#162118] hover:bg-[#1E2E21] border border-[#5F8D57]/55 text-[#B9DEB2] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add {requestedGardenArea.toFixed(0)} m² Garden</span>
                  </button>
                </div>
              )}
            </section>

            {/* 5. Ready Home Templates */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('layouts')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF] flex items-center gap-1.5">
                  <Home className="w-3.5 h-3.5 text-[#C9A36A]" />
                  <span>Ready Home Layouts</span>
                </span>
                {openSection === 'layouts' ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#C9A36A]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                )}
              </button>
              {openSection === 'layouts' && (
                <div className="px-3 pb-3 pt-2 border-t border-white/[0.06] grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onApplyHomeTemplate('two_story_pool')}
                    className="w-full text-left px-2.5 py-2 bg-[#12161E] hover:bg-[#1A212D] border border-[#C9A36A]/35 hover:border-[#C9A36A]/65 transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-medium text-[#EEF0F4]">2-Story Pool Villa</div>
                    <div className="text-[10px] text-[#7D8798]">238 m² · Master Spa Bath, Frosted Door, Balcony &amp; Pool</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyHomeTemplate('courtyard_villa')}
                    className="w-full text-left px-2.5 py-2 bg-[#12161E] hover:bg-[#1A212D] border border-white/[0.07] hover:border-[#C9A36A]/45 transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-medium text-[#EEF0F4]">Courtyard Villa</div>
                    <div className="text-[10px] text-[#7D8798]">208 m² · Living, Kitchen &amp; Lawn Garden</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyHomeTemplate('garden_apartment')}
                    className="w-full text-left px-2.5 py-2 bg-[#12161E] hover:bg-[#1A212D] border border-white/[0.07] hover:border-[#C9A36A]/45 transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-medium text-[#EEF0F4]">Garden Apartment</div>
                    <div className="text-[10px] text-[#7D8798]">116 m² · Compact Plan &amp; Patio</div>
                  </button>
                </div>
              )}
            </section>

            {/* 6. Partitions & Columns */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('partitions')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF] flex items-center gap-1.5">
                  <Columns className="w-3.5 h-3.5 text-[#C9A36A]" />
                  <span>Partitions &amp; Columns</span>
                </span>
                {openSection === 'partitions' ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#C9A36A]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                )}
              </button>
              {openSection === 'partitions' && (
                <div className="px-3 pb-3 pt-2 border-t border-white/[0.06] space-y-2">
                  <input
                    type="text"
                    value={wallName}
                    onChange={(e) => setWallName(e.target.value)}
                    className="w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] text-[#848E9F]">
                      Length (m)
                      <input
                        type="number" step={0.1} min={0.6} max={plot.width} value={wallLen}
                        onChange={(e) => setWallLen(Number(e.target.value))}
                        className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                      />
                    </label>
                    <label className="text-[10px] text-[#848E9F]">
                      Thick (m)
                      <input
                        type="number" step={0.02} min={0.08} max={0.45} value={wallThick}
                        onChange={(e) => setWallThick(Number(e.target.value))}
                        className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onAddWall({
                        name: wallName.trim() || 'Partition Wall',
                        startX: -wallLen / 2,
                        startZ: 0.4,
                        endX: wallLen / 2,
                        endZ: 0.4,
                        height: roomH,
                        thickness: wallThick,
                        isPartition: true,
                      })
                    }
                    className="w-full h-8 bg-[#141922] hover:bg-[#1D2432] border border-white/[0.08] text-[11px] text-[#E6E9EF] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#C9A36A]" />
                    <span>Add Wall to {activeFloorObj?.index === 0 ? 'GF' : `L${activeFloorObj?.index ?? 0}`}</span>
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAddColumn('circular')}
                      className="h-8 bg-[#141922] hover:bg-[#1D2432] border border-white/[0.07] text-[11px] text-[#E6E9EF] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Columns className="w-3.5 h-3.5" />
                      <span>Round Col</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddColumn('rectangular')}
                      className="h-8 bg-[#141922] hover:bg-[#1D2432] border border-white/[0.07] text-[11px] text-[#E6E9EF] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>Square Col</span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 7. Rooms & Walls Hierarchy on Selected Floor */}
            <section className="border border-white/[0.07] bg-[#10141B]">
              <button
                type="button"
                onClick={() => toggleSection('list')}
                className="w-full px-3 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#E6E9EF]">
                  On {activeFloorObj?.index === 0 ? 'GF' : `L${activeFloorObj?.index ?? 0}`} ({floorRooms.length} rooms)
                </span>
                {openSection === 'list' ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#C9A36A]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#7D8798]" />
                )}
              </button>
              {openSection === 'list' && (
                <div className="px-3 pb-3 pt-2 border-t border-white/[0.06]">
                  <div className="space-y-1">
                    {floorRooms.map((room) => {
                      const selected = selection?.type === 'room' && selection.id === room.id;
                      return (
                        <div
                          key={room.id}
                          onClick={() => onSelect({ type: 'room', id: room.id })}
                          className={`group flex items-center justify-between px-2 py-1.5 border text-[12px] cursor-pointer transition-colors ${
                            selected
                              ? 'bg-[#C9A36A]/18 border-[#C9A36A]/45 text-white'
                              : 'border-transparent text-[#B5BECB] hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{room.name}</div>
                            <div className="font-mono-tabular text-[10px] text-[#7A8496]">
                              {(room.length * room.width).toFixed(0)} m² · {room.length.toFixed(1)}×{room.width.toFixed(1)} m
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEnterRoom(room);
                              }}
                              className="p-1.5 text-[#D9B982] hover:bg-[#C9A36A]/20 cursor-pointer"
                              title="Walk inside room"
                            >
                              <Footprints className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteRoom(room.id);
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1 text-[#8B95A5] hover:text-red-400 cursor-pointer"
                              title="Delete room"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {floorRooms.length === 0 && (
                      <p className="text-[11px] text-[#6E7788] py-2">No rooms on this floor yet.</p>
                    )}
                  </div>

                  {floorWalls.length > 0 && (
                    <>
                      <h4 className="text-[10px] uppercase tracking-[0.04em] text-[#8E98AA] mt-3 mb-1.5">
                        Walls ({floorWalls.length})
                      </h4>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {floorWalls.map((wall) => {
                          const selected = selection?.type === 'wall' && selection.id === wall.id;
                          const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
                          return (
                            <div
                              key={wall.id}
                              onClick={() => onSelect({ type: 'wall', id: wall.id })}
                              className={`group flex items-center justify-between px-2 py-1 border text-[11px] cursor-pointer ${
                                selected
                                  ? 'bg-[#C9A36A]/18 border-[#C9A36A]/45 text-white'
                                  : 'border-transparent text-[#B5BECB] hover:bg-white/[0.04]'
                              }`}
                            >
                              <span className="truncate">{wall.name} · {len.toFixed(1)}m</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteWall(wall.id);
                                }}
                                className="opacity-0 group-hover:opacity-100 p-1 text-[#8B95A5] hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {gardens.length > 0 && (
                    <>
                      <h4 className="text-[10px] uppercase tracking-[0.04em] text-[#8E98AA] mt-3 mb-1.5">
                        Gardens ({gardens.length})
                      </h4>
                      <div className="space-y-1">
                        {gardens.map((g) => {
                          const selected = selection?.type === 'garden' && selection.id === g.id;
                          return (
                            <div
                              key={g.id}
                              onClick={() => onSelect({ type: 'garden', id: g.id })}
                              className={`group flex items-center justify-between px-2 py-1 border text-[11px] cursor-pointer ${
                                selected
                                  ? 'bg-[#5F8D57]/20 border-[#5F8D57]/55 text-white'
                                  : 'border-transparent text-[#B5BECB] hover:bg-white/[0.04]'
                              }`}
                            >
                              <span className="truncate">
                                {g.name} · {(g.length * g.width).toFixed(0)} m²
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteGarden(g.id);
                                }}
                                className="opacity-0 group-hover:opacity-100 p-1 text-[#8B95A5] hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          </>
        ) : (
          /* Visual Categorized Furniture & Asset Library with SVG Shape Previews */
          <div className="space-y-3">
            <p className="text-[10px] text-[#9AA4B4] px-0.5">
              Tap any piece to place on <strong className="text-[#E5C896]">{activeFloorObj?.name ?? 'Ground Floor'}</strong> (outdoor items go to the Garden).
            </p>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#788294]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search sofas, beds, garden..."
                className="w-full h-8 pl-8 pr-2.5 bg-[#090B0F] border border-white/[0.1] text-[12px] text-white focus:outline-none focus:border-[#C9A36A]"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'sofas', label: 'Sofas' },
                  { id: 'beds', label: 'Beds' },
                  { id: 'office', label: 'Office' },
                  { id: 'bathroom', label: 'Bath' },
                  { id: 'dressing', label: 'Dressing' },
                  { id: 'kitchen', label: 'Kitchen' },
                  { id: 'garden', label: 'Garden' },
                  { id: 'climate', label: 'AC' },
                ] as const
              ).map((chip) => {
                const active = category === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setCategory(chip.id)}
                    className={`h-6 px-2 text-[10px] font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#C9A36A] border-[#C9A36A] text-[#0B0D11]'
                        : 'bg-[#12161E] border-white/[0.08] text-[#A9B1BE] hover:text-white hover:border-white/[0.2]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AssetCategory | 'all' | 'imported')}
              className="w-full h-8 px-2 bg-[#090B0F] border border-white/[0.1] text-[12px] text-[#E6E9EF] focus:outline-none focus:border-[#C9A36A]"
            >
              <option value="all">
                All Styles ({FURNITURE_CATALOG.length + approvedUploadedAssets.length})
              </option>
              <option value="imported">
                Uploaded 3D Models ({approvedUploadedAssets.length})
              </option>
              {ASSET_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>

            <div className="space-y-2">
              {approvedUploadedAssets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onAddImportedAsset(asset)}
                  className="w-full text-left p-2.5 bg-[#12161E] hover:bg-[#19202C] border border-white/[0.08] hover:border-[#C9A36A]/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12px] font-medium text-white leading-tight">
                      {asset.name}
                    </span>
                    <span className="text-[10px] text-[#D9B982] uppercase shrink-0">
                      {asset.format}
                    </span>
                  </div>
                  <div className="mt-1 font-mono-tabular text-[10px] text-[#7E8899]">
                    {asset.dimensions.width.toFixed(2)}×{asset.dimensions.depth.toFixed(2)}×
                    {asset.dimensions.height.toFixed(2)} m · {asset.license}
                  </div>
                </button>
              ))}

              <div className="grid grid-cols-2 gap-2">
                {filteredCatalog.map((item) => (
                  <div
                    key={item.key}
                    onClick={() => onAddFurniture(item)}
                    className="group relative bg-[#12161E] hover:bg-[#181E28] border border-white/[0.07] hover:border-[#C9A36A]/55 p-1.5 flex flex-col transition-colors cursor-pointer"
                    title={`${item.name} — ${item.description}`}
                  >
                    <div className="relative w-full h-[68px] bg-[#0A0D12] border border-white/[0.05] flex items-center justify-center overflow-hidden">
                      <FurnitureThumb modelKey={item.key} className="w-[82px] h-[56px]" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewItem(item);
                        }}
                        className="absolute top-1 right-1 w-5 h-5 bg-[#0D1015]/92 border border-white/[0.1] flex items-center justify-center text-[#9AA4B4] hover:text-[#E5C896] hover:border-[#C9A36A]/50 cursor-pointer"
                        title="Preview model details & dimensions"
                        aria-label={`Preview ${item.name}`}
                      >
                        <Eye className="w-3 h-3" />
                      </button>
                      <span className="absolute bottom-1 right-1 w-4 h-4 bg-[#C9A36A]/90 text-[#0B0D11] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Plus className="w-3 h-3" />
                      </span>
                    </div>
                    <div className="mt-1.5 min-w-0">
                      <div className="text-[11px] font-medium text-[#EEF0F4] truncate leading-snug">
                        {item.name}
                      </div>
                      <div className="mt-0.5 font-mono-tabular text-[9px] text-[#7E8899] flex items-center justify-between">
                        <span>
                          {item.dimensions.width.toFixed(1)}×{item.dimensions.depth.toFixed(1)} m
                        </span>
                        <span className="text-[#A9B1BE] uppercase text-[8px]">3D</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {filteredCatalog.length === 0 && approvedUploadedAssets.length === 0 && (
                <p className="text-[12px] text-[#7E8796] py-6 text-center">
                  No matching assets found. Import custom 3D files in the Assets tab.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Model Preview Modal before adding to room */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-[#05070A]/80 flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-sm bg-[#0D1015] border border-[#C9A36A]/40 shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-[13px] font-semibold text-white truncate">{previewItem.name}</h3>
                <p className="text-[10px] text-[#C9A36A] uppercase tracking-[0.04em]">
                  {previewItem.category} · BuildWise Studio 3D
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="w-7 h-7 flex items-center justify-center text-[#9AA4B4] hover:text-white cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 bg-[#090B0F] flex items-center justify-center border-b border-white/[0.06]">
              <FurnitureThumb modelKey={previewItem.key} className="w-44 h-28" />
            </div>
            <div className="p-4 space-y-3">
              <p className="text-[12px] text-[#B5BECB] leading-relaxed">{previewItem.description}</p>
              <div className="grid grid-cols-3 gap-2 text-center bg-[#12161E] border border-white/[0.07] p-2">
                <div>
                  <div className="text-[9px] uppercase text-[#7E8796]">Width</div>
                  <div className="font-mono-tabular text-[12px] text-white">
                    {previewItem.dimensions.width.toFixed(2)} m
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase text-[#7E8796]">Depth</div>
                  <div className="font-mono-tabular text-[12px] text-white">
                    {previewItem.dimensions.depth.toFixed(2)} m
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase text-[#7E8796]">Height</div>
                  <div className="font-mono-tabular text-[12px] text-white">
                    {previewItem.dimensions.height.toFixed(2)} m
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="px-3 py-1.5 bg-[#161B24] hover:bg-[#202736] text-[11px] text-[#C5CCD6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAddFurniture(previewItem);
                    setPreviewItem(null);
                  }}
                  className="px-4 py-1.5 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add to Room</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
