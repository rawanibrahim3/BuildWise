import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  BuildWiseViewport,
  type MeasurementReadout,
  type RoomLabelProjection,
  type SelectionTarget,
  type TransformMode,
  type ViewportViewMode,
  type WallDrawPreview,
  type WallLabelProjection, type HousePhoto } from '../engine/BuildWiseViewport.ts';
import { photosPdf } from './photosPdf';
import type {
  BuildWiseSceneV1,
  CameraPreset,
  FloorViewMode,
  LightingPresetKey,
  RoomEntity,
  SceneObjectEntity,
  Vector3Tuple,
} from '../types/scene.ts';
import { computePlotAreaStats, getPlotBounds, getSceneFloors } from '../data/defaultScene.ts';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  EyeOff,
  Footprints,
  Layers,
  Lock,
  Minus,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Sun,
  Sunset,
  Trash2,
  Unlock,
} from 'lucide-react';

export interface Viewport3DHandle {
  applyCameraPreset: (preset: CameraPreset) => void;
  fitAllRooms: (animate?: boolean) => void;
  setStandardView: (view: 'top' | 'front' | 'side' | 'iso') => void;
  zoomCamera: (factor: number) => void;
  enterRoom: (room: RoomEntity) => void;
  takePhotos: () => void;
  getCameraState: () => { position: Vector3Tuple; target: Vector3Tuple; focalLength: number } | null;
  captureSnapshot: (width?: number, height?: number) => string | null;
  resetMeasure: () => void;
  engine: () => BuildWiseViewport | null;
}

interface Viewport3DProps {
  scene: BuildWiseSceneV1;
  activeFloorId: string;
  floorViewMode: FloorViewMode;
  onSelectFloor: (floorId: string) => void;
  onChangeFloorViewMode: (mode: FloorViewMode) => void;
  onAddFloor: (mode: 'duplicate' | 'blank') => void;
  selection: SelectionTarget;
  transformMode: TransformMode;
  viewMode: ViewportViewMode;
  wallDrawActive: boolean;
  snapEnabled: boolean;
  showGrid: boolean;
  showDimensions: boolean;
  measureActive: boolean;
  walkthroughMode: boolean;
  onToggleWalkthrough: () => void;
  hudHidden?: boolean;
  rightPanelOpen?: boolean;
  onSelect: (target: SelectionTarget) => void;
  onObjectTransform: (
    id: string,
    position: Vector3Tuple,
    rotation: Vector3Tuple,
    scale: Vector3Tuple
  ) => void;
  onWallDrawn: (start: { x: number; z: number }, end: { x: number; z: number }) => void;
  onCancelWallDraw: () => void;
  onSetLightingPreset?: (preset: LightingPresetKey) => void;
  onOpenMaterialsForSelection?: () => void;
  onQuickUpdateObject?: (id: string, patch: Partial<SceneObjectEntity>) => void;
  onQuickDuplicateObject?: (id: string) => void;
  onQuickDeleteObject?: (id: string) => void;
  onQuickDeleteWall?: (id: string) => void;
  onToggleRoomCeiling?: (id: string) => void;
  onEnterRoomQuick?: (room: RoomEntity) => void;
  onSwitchTo3D?: () => void;
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    scene,
    activeFloorId,
    floorViewMode,
    onSelectFloor,
    onChangeFloorViewMode,
    onAddFloor,
    selection,
    transformMode,
    viewMode,
    wallDrawActive,
    snapEnabled,
    showGrid,
    showDimensions,
    measureActive,
    walkthroughMode,
  onToggleWalkthrough,
    hudHidden = false,
    rightPanelOpen = true,
    onSelect,
    onObjectTransform,
    onWallDrawn,
    onCancelWallDraw,
    onSetLightingPreset,
    onOpenMaterialsForSelection,
    onQuickUpdateObject,
    onQuickDuplicateObject,
    onQuickDeleteObject,
    onQuickDeleteWall,
    onToggleRoomCeiling,
    onEnterRoomQuick,
    onSwitchTo3D,
  },
  ref
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BuildWiseViewport | null>(null);
  const onSelectRef = useRef(onSelect);
  const onTransformRef = useRef(onObjectTransform);
  const onWallDrawnRef = useRef(onWallDrawn);
  onSelectRef.current = onSelect;
  onTransformRef.current = onObjectTransform;
  onWallDrawnRef.current = onWallDrawn;

  const [roomLabels, setRoomLabels] = useState<RoomLabelProjection[]>([]);
  const [wallLabels, setWallLabels] = useState<WallLabelProjection[]>([]);
  const [wallPreview, setWallPreview] = useState<WallDrawPreview | null>(null);
  const [measure, setMeasure] = useState<MeasurementReadout | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const floors = getSceneFloors(scene);
  const plot = getPlotBounds(scene);
  const areaStats = computePlotAreaStats(scene);

  // Mount Three.js engine once inside isolated ref container
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const viewport = new BuildWiseViewport(el, {
      onSelect: (target) => onSelectRef.current(target),
      onObjectTransform: (id, pos, rot, scale) => onTransformRef.current(id, pos, rot, scale),
      onMeasureUpdate: (readout) => setMeasure(readout),
      onRoomLabels: (labels) => setRoomLabels(labels),
      onWallLabels: (labels) => setWallLabels(labels),
      onWallDrawn: (start, end) => onWallDrawnRef.current(start, end),
      onWallDrawPreview: (preview) => setWallPreview(preview),
      onContextLost: (lost) => setContextLost(lost),
    });
    engineRef.current = viewport;

    return () => {
      viewport.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync floor filter before scene geometry rebuild
  useEffect(() => {
    engineRef.current?.setFloorFilter(activeFloorId, floorViewMode);
  }, [activeFloorId, floorViewMode]);

  // Sync scene data
  useEffect(() => {
    engineRef.current?.syncScene(scene);
  }, [scene]);

  useEffect(() => {
    engineRef.current?.setSelection(selection);
  }, [selection]);

  useEffect(() => {
    engineRef.current?.setTransformMode(transformMode);
  }, [transformMode]);

  useEffect(() => {
    engineRef.current?.setSnapEnabled(snapEnabled);
  }, [snapEnabled]);

  useEffect(() => {
    engineRef.current?.setGridVisible(showGrid);
  }, [showGrid]);

  useEffect(() => {
    engineRef.current?.setDimensionsVisible(showDimensions);
  }, [showDimensions]);

  useEffect(() => {
    engineRef.current?.setMeasureActive(measureActive);
    if (!measureActive) setMeasure(null);
  }, [measureActive]);

  useEffect(() => {
    engineRef.current?.setViewMode(viewMode);
  }, [viewMode]);

  useEffect(() => {
    engineRef.current?.setWallDrawActive(wallDrawActive);
    if (!wallDrawActive) setWallPreview(null);
  }, [wallDrawActive]);

  useEffect(() => {
    engineRef.current?.setWalkthroughMode(walkthroughMode);
  }, [walkthroughMode]);

  const [shooting, setShooting] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [photos, setPhotos] = useState<HousePhoto[]>([]);
  const takePhotos = async () => {
    const engine = engineRef.current;
    if (!engine || shooting !== null) return;
    setPhotoError('');
    setShooting(0);
    try {
      setPhotos(await engine.takePhotos((r) => setShooting(Math.round(r * 100))));
    } catch (e) {
      setPhotoError((e as Error).message);
    } finally {
      setShooting(null);
    }
  };
  const savePhoto = (photo: HousePhoto, index: number) => {
    const bytes = Uint8Array.from(atob(photo.url.split(',')[1]), (ch) => ch.charCodeAt(0));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    a.download = `${index + 1}-${photo.title}.jpg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  const savePdf = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(photosPdf(scene.projectName, scene.rooms, photos));
    a.download = `${scene.projectName || 'house'}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  const enterHouse = () => {
    const ground = scene.floors?.[0]?.id;
    const here = scene.rooms.filter((r) => (r.floorId ?? ground) === activeFloorId);
    const pool = here.length ? here : scene.rooms;
    // start in the living room, otherwise the biggest room
    const room = pool.find((r) => /صالة|living/i.test(r.name)) ?? [...pool].sort((a, b) => b.length * b.width - a.length * a.width)[0];
    if (!room) return;
    if (!walkthroughMode) onToggleWalkthrough();
    onSelectFloor(room.floorId ?? activeFloorId);
    setTimeout(() => engineRef.current?.enterRoom(room), 60);
  };

  useImperativeHandle(ref, () => ({
    applyCameraPreset: (preset) => engineRef.current?.applyCameraPreset(preset),
    fitAllRooms: (animate = true) => engineRef.current?.fitAllRooms(animate),
    setStandardView: (view) => engineRef.current?.setStandardView(view),
    zoomCamera: (factor) => engineRef.current?.zoomCamera(factor),
    enterRoom: (room) => engineRef.current?.enterRoom(room),
    takePhotos: () => takePhotos(),
    getCameraState: () => engineRef.current?.getCameraState() ?? null,
    captureSnapshot: (width = 1600, height = 900) =>
      engineRef.current?.captureSnapshot(width, height) ?? null,
    engine: () => engineRef.current,
    resetMeasure: () => {
      engineRef.current?.setMeasureActive(false);
      setMeasure(null);
    },
  }));

  const selectedObj =
    selection?.type === 'object'
      ? scene.objects.find((o) => o.id === selection.id) ?? null
      : null;
  const selectedWall =
    selection?.type === 'wall'
      ? scene.walls.find((w) => w.id === selection.id) ?? null
      : null;
  const selectedRoom =
    selection?.type === 'room'
      ? scene.rooms.find((r) => r.id === selection.id) ?? null
      : null;
  const selectedCol =
    selection?.type === 'column'
      ? scene.columns.find((c) => c.id === selection.id) ?? null
      : null;
  const selectedGarden =
    selection?.type === 'garden'
      ? (scene.gardens ?? []).find((g) => g.id === selection.id) ?? null
      : null;

  const currentMood = scene.lighting.preset;
  const activeHint = wallDrawActive
    ? 'Click or tap floor to place wall points · Snap aligns angles · Esc finishes'
    : measureActive
      ? 'Click two surfaces in the scene to measure exact distance'
      : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#13171F]">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Projected 3D Room & Wall Dimension Labels */}
      {showDimensions && !walkthroughMode && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
          {roomLabels
            .filter((l) => l.visible)
            .map((label) => (
              <div
                key={label.id}
                style={{
                  transform: `translate(${Math.round(label.x)}px, ${Math.round(label.y)}px) translate(-50%, -50%)`,
                }}
                className="absolute top-0 left-0 px-2.5 py-1 bg-[#0C0F14]/92 border border-[#C9A36A]/30 text-[11px] leading-tight text-[#EEF0F4] whitespace-nowrap"
              >
                <span className="font-medium tracking-wide">{label.name}</span>
                <span className="hidden lg:contents">
                <span className="mx-1.5 text-[#7A8291]">·</span>
                <span className="font-mono-tabular text-[#D9B982]">{label.dimensions}</span>
                </span>
                <span className="mx-1.5 text-[#7A8291]">·</span>
                <span className="font-mono-tabular text-[#A9B5C4]">{label.areaSqm.toFixed(1)} m²</span>
              </div>
            ))}

          {wallLabels
            .filter((w) => w.visible)
            .map((wl) => (
              <div
                key={wl.id}
                style={{
                  transform: `translate(${Math.round(wl.x)}px, ${Math.round(wl.y)}px) translate(-50%, -50%)`,
                }}
                className="absolute top-0 left-0 px-1.5 py-0.5 bg-[#0A0D12]/90 border border-white/[0.15] font-mono-tabular text-[10px] text-[#E6C994] whitespace-nowrap"
              >
                {wl.lengthLabel}
              </div>
            ))}
        </div>
      )}

      {/* Calm Floating Floor Switcher & Land Summary (top-left of viewport) */}
      {!hudHidden && (
        <div className="hud absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5">
          <div className="bg-[#0D1015]/95 border border-white/[0.1] p-0.5 flex items-center gap-0.5 shadow-[0_6px_20px_rgba(0,0,0,0.3)]">
            <span className="px-1.5 text-[#C9A36A] flex items-center" title="Active Target Floor">
              <Layers className="w-3.5 h-3.5" />
            </span>
            {floors.map((f) => {
              const active = f.id === activeFloorId;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFloor(f.id)}
                  className={`h-7 px-2.5 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#C9A36A] text-[#0B0D11]'
                      : 'text-[#A9B1BE] hover:text-white hover:bg-white/[0.06]'
                  }`}
                  title={`Target ${f.name} · Elev ${f.elevation.toFixed(1)}m`}
                >
                  {f.index === 0 ? 'GF' : `L${f.index}`}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onAddFloor('duplicate')}
              className="h-7 px-2 text-[11px] text-[#D9B982] hover:bg-[#C9A36A]/15 flex items-center gap-1 whitespace-nowrap cursor-pointer"
              title="Add upper story"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          {floors.length > 1 && (
            <div className="bg-[#0D1015]/95 border border-white/[0.1] p-0.5 flex items-center gap-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ghost_below', label: 'Ghost' },
                  { id: 'active_only', label: 'Solo' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeFloorViewMode(m.id)}
                  className={`h-7 px-2 text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                    floorViewMode === m.id
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#8790A0] hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          <div className="hidden md:flex items-center gap-2 px-2.5 h-8 bg-[#0D1015]/92 border border-white/[0.08] font-mono-tabular text-[10px] text-[#A8B0BD] whitespace-nowrap">
            <span>
              Land <strong className="text-white font-medium">{areaStats.plotArea.toFixed(0)} m²</strong>
            </span>
            <span className="text-white/15">·</span>
            <span>
              Free <strong className="text-[#C9A36A] font-medium">{areaStats.remainingArea.toFixed(0)} m²</strong>
            </span>
            {viewMode === '2d' && <span className="text-[#D9B982]">· 2D</span>}
          </div>
        </div>
      )}

      {/* Single Slim Top-Right Atmosphere, Views & Zoom Bar */}
      {!hudHidden && !walkthroughMode && (
        <div
          className={`hud absolute right-3 !top-16 z-20 flex items-center bg-[#0D1015]/95 border border-white/[0.1] p-0.5 gap-0.5 shadow-[0_6px_20px_rgba(0,0,0,0.3)] transition-[top] duration-150 ${
            rightPanelOpen ? 'top-3' : 'top-12'
          }`}
        >
          {onSetLightingPreset && (
            <>
              {(
                [
                  { id: 'daylight', label: 'Day', icon: Sun },
                  { id: 'golden_hour', label: 'Golden', icon: Sunset },
                  { id: 'night', label: 'Night', icon: Moon },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active =
                  currentMood === m.id || (m.id === 'golden_hour' && currentMood === 'sunset');
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSetLightingPreset(m.id)}
                    className={`w-7 h-7 flex items-center justify-center cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#C9A36A] text-[#0B0D11]'
                        : 'text-[#A9B1BE] hover:text-white hover:bg-white/[0.06]'
                    }`}
                    title={`${m.label} lighting mood`}
                    aria-label={`${m.label} lighting mood`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
              <span className="h-4 w-px bg-white/[0.1] mx-0.5" />
            </>
          )}

          {(
            [
              { id: 'top', label: 'Top' },
              { id: 'iso', label: '3D' },
            ] as const
          ).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                if (viewMode === '2d' && v.id !== 'top') {
                  onSwitchTo3D?.();
                  setTimeout(() => engineRef.current?.setStandardView(v.id), 30);
                } else {
                  engineRef.current?.setStandardView(v.id);
                }
              }}
              className="h-7 px-2 text-[10px] font-medium text-[#A9B1BE] hover:text-white hover:bg-white/[0.08] whitespace-nowrap cursor-pointer transition-colors"
              title={`${v.label} view`}
            >
              {v.label}
            </button>
          ))}

          <span className="h-4 w-px bg-white/[0.1] mx-0.5" />

          <button
            type="button"
            onClick={() => engineRef.current?.zoomCamera(0.8)}
            className="w-6 h-7 flex items-center justify-center text-[#A9B1BE] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            title="Zoom In"
            aria-label="Zoom In"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.zoomCamera(1.25)}
            className="w-6 h-7 flex items-center justify-center text-[#A9B1BE] hover:text-white hover:bg-white/[0.08] cursor-pointer"
            title="Zoom Out"
            aria-label="Zoom Out"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Quick Context Action Bar above bottom toolbar */}
      {!hudHidden && !walkthroughMode && !wallDrawActive && !measureActive && selection && (
        <div className="absolute bottom-[150px] lg:bottom-[74px] left-1/2 -translate-x-1/2 z-20 max-w-[94vw] overflow-x-auto bg-[#0D1015]/96 border border-[#C9A36A]/40 px-2 py-1 flex items-center gap-1 shadow-[0_14px_34px_rgba(0,0,0,0.5)]">
          {selectedObj && (
            <>
              <div className="px-2 py-0.5 border-r border-white/[0.1] min-w-0 max-w-[160px] shrink-0">
                <div className="text-[11px] font-medium text-white truncate">{selectedObj.name}</div>
                <div className="font-mono-tabular text-[9px] text-[#C9A36A]">
                  {(selectedObj.baseDimensions.width * selectedObj.scale.x).toFixed(2)}×
                  {(selectedObj.baseDimensions.depth * selectedObj.scale.z).toFixed(2)} m
                  {selectedObj.locked ? ' · Locked' : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={selectedObj.locked}
                onClick={() =>
                  onQuickUpdateObject?.(selectedObj.id, {
                    rotation: {
                      ...selectedObj.rotation,
                      y: Number(((selectedObj.rotation.y + 90) % 360).toFixed(1)),
                    },
                  })
                }
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Rotate +90°"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span className="hidden sm:inline">+90°</span>
              </button>
              <button
                type="button"
                disabled={selectedObj.locked}
                onClick={() =>
                  onQuickUpdateObject?.(selectedObj.id, {
                    position: { ...selectedObj.position, y: 0 },
                  })
                }
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Snap to Floor (Y = 0)"
              >
                <ArrowDownToLine className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span className="hidden sm:inline">Floor</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenMaterialsForSelection?.()}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Edit Color & Material"
              >
                <Palette className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span className="hidden sm:inline">Color</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onQuickUpdateObject?.(selectedObj.id, { locked: !selectedObj.locked })
                }
                className={`h-7 px-2 text-[11px] hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  selectedObj.locked ? 'text-[#E5C896]' : 'text-[#D7DCE4] hover:text-white'
                }`}
                title={selectedObj.locked ? 'Unlock item' : 'Lock item position'}
              >
                {selectedObj.locked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onQuickUpdateObject?.(selectedObj.id, { hidden: true })}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Hide item (restore in Style tab)"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onQuickDuplicateObject?.(selectedObj.id)}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Duplicate item"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={selectedObj.locked}
                onClick={() => onQuickDeleteObject?.(selectedObj.id)}
                className="h-7 px-2 text-[11px] text-red-300 hover:text-red-200 hover:bg-red-500/15 disabled:opacity-35 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Delete item (Del)"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {selectedWall && (
            <>
              <div className="px-2 py-0.5 border-r border-white/[0.1] shrink-0">
                <div className="text-[11px] font-medium text-white truncate max-w-[140px]">
                  {selectedWall.name}
                </div>
                <div className="font-mono-tabular text-[9px] text-[#C9A36A]">
                  {Math.hypot(
                    selectedWall.end.x - selectedWall.start.x,
                    selectedWall.end.z - selectedWall.start.z
                  ).toFixed(2)}{' '}
                  m · H {selectedWall.height.toFixed(1)} m
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMaterialsForSelection?.()}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Wall Finish & Paint"
              >
                <Palette className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span>Finish</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickDeleteWall?.(selectedWall.id)}
                className="h-7 px-2 text-[11px] text-red-300 hover:text-red-200 hover:bg-red-500/15 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Delete wall (Del)"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </>
          )}

          {selectedRoom && (
            <>
              <div className="px-2 py-0.5 border-r border-white/[0.1] shrink-0">
                <div className="text-[11px] font-medium text-white truncate max-w-[140px]">
                  {selectedRoom.name}
                </div>
                <div className="font-mono-tabular text-[9px] text-[#C9A36A]">
                  {(selectedRoom.length * selectedRoom.width).toFixed(1)} m² ·{' '}
                  {selectedRoom.length.toFixed(1)}×{selectedRoom.width.toFixed(1)} m
                </div>
              </div>
              <button
                type="button"
                onClick={() => onEnterRoomQuick?.(selectedRoom)}
                className="h-7 px-2 text-[11px] text-[#E5C896] hover:text-white hover:bg-[#C9A36A]/15 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Step inside room walkthrough"
              >
                <Footprints className="w-3.5 h-3.5" />
                <span>Enter</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleRoomCeiling?.(selectedRoom.id)}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Toggle room ceiling slab"
              >
                <span>{selectedRoom.showCeiling ? 'Hide Ceiling' : 'Show Ceiling'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenMaterialsForSelection?.()}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                title="Floor & Ceiling Materials"
              >
                <Palette className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span>Style</span>
              </button>
            </>
          )}

          {(selectedCol || selectedGarden) && (
            <>
              <div className="px-2 py-0.5 border-r border-white/[0.1] shrink-0">
                <div className="text-[11px] font-medium text-white truncate max-w-[150px]">
                  {selectedCol?.name ?? selectedGarden?.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMaterialsForSelection?.()}
                className="h-7 px-2 text-[11px] text-[#D7DCE4] hover:text-white hover:bg-white/[0.08] flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span>Style</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Show contextual status hint only during active wall drawing or measuring */}
      {!hudHidden && !walkthroughMode && activeHint && (
        <div className="hidden lg:block pointer-events-none absolute bottom-3 left-3 z-10 px-2.5 py-1 bg-[#0B0E13]/92 border border-[#C9A36A]/35 text-[10px] text-[#E5C896] whitespace-nowrap">
          {activeHint}
        </div>
      )}

      {/* Active Freehand Wall Drawing HUD */}
      {wallDrawActive && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-[#0D1015]/96 border border-[#C9A36A]/55 text-xs text-[#EEF0F4] flex items-center gap-3">
          <span className="font-medium text-[#E5C896]">Draw Wall</span>
          {wallPreview?.hasStart ? (
            <span className="font-mono-tabular">
              {wallPreview.lengthMeters.toFixed(2)} m · {wallPreview.angleDeg.toFixed(0)}°
              {wallPreview.snappedToVertex && <span className="ml-1.5 text-[#4ADE80]">Snap</span>}
            </span>
          ) : (
            <span className="text-[#9FA8B8]">Tap or click start point on floor</span>
          )}
          <button
            type="button"
            onClick={() => engineRef.current?.cancelWallDrawChain()}
            className="text-[#B8C1CE] hover:text-white cursor-pointer"
          >
            Break Chain
          </button>
          <button
            type="button"
            onClick={onCancelWallDraw}
            className="text-[#D9B982] hover:text-white font-medium cursor-pointer"
          >
            Done (Esc)
          </button>
        </div>
      )}

      {/* Active Measurement Readout */}
      {measureActive && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-[#0D1015]/96 border border-[#C9A36A]/45 text-xs text-[#EEF0F4] flex items-center gap-3">
          <span>
            {measure
              ? `Distance: ${measure.distanceMeters.toFixed(3)} m`
              : 'Click two surfaces in 3D to measure'}
          </span>
          {measure && (
            <button
              type="button"
              onClick={() => {
                engineRef.current?.setMeasureActive(false);
                engineRef.current?.setMeasureActive(true);
                setMeasure(null);
              }}
              className="text-[#D9B982] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      )}

      {scene.rooms.length > 0 && (
        <div dir="rtl" className="absolute top-32 right-3 z-20 flex flex-col items-stretch gap-2 text-[12px] font-semibold">
          <button type="button" disabled={shooting !== null} onClick={walkthroughMode ? onToggleWalkthrough : enterHouse}
            className="px-4 py-2 rounded-full bg-[#C9A36A] text-[#0B0D11] shadow-lg disabled:opacity-50 cursor-pointer">
            {walkthroughMode ? 'اخرج من البيت' : 'ادخل البيت'}
          </button>
          <button type="button" disabled={shooting !== null} onClick={takePhotos}
            className="px-4 py-2 rounded-full bg-[#0D1015]/95 border border-white/15 text-[#F4F2EE] shadow-lg cursor-pointer">
            {shooting === null ? 'صور الأوض' : `بصوّر… ${shooting}%`}
          </button>
          {photoError && <p className="max-w-40 rounded-lg bg-[#0D1015]/95 px-3 py-2 font-normal text-red-300">{photoError}</p>}
        </div>
      )}

      {photos.length > 0 && (
        <div dir="rtl" role="dialog" aria-modal="true" aria-label="صور البيت" className="fixed inset-0 z-50 overflow-y-auto bg-[#0B0D11] p-4">
          <div className="mx-auto max-w-5xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[16px] font-semibold text-[#F4F2EE]">صور البيت</h2>
              <button type="button" onClick={savePdf} className="mr-auto ml-2 px-4 py-2 rounded-full border border-white/20 text-[#F4F2EE] text-[12px] font-semibold cursor-pointer">نزّل PDF</button>
              <button type="button" onClick={() => setPhotos([])} className="px-4 py-2 rounded-full bg-[#C9A36A] text-[#0B0D11] text-[12px] font-semibold cursor-pointer">ارجع للتصميم</button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {photos.map((p, i) => (
                <figure key={i} className="rounded-2xl overflow-hidden bg-[#141922]">
                  <img src={p.url} alt={`${p.title}، ${p.detail}`} className="w-full" />
                  <figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] text-[#E8E6E1]">
                    <span>{p.title} <span className="text-[#8E99AA]">{p.detail}</span></span>
                    <button type="button" onClick={() => savePhoto(p, i)} className="shrink-0 px-3 py-1.5 rounded-full border border-white/20 cursor-pointer">نزّلها</button>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Walkthrough Hint & Smooth D-Pad Navigation */}
      {walkthroughMode && (
        <div className="absolute bottom-10 lg:bottom-40 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2">
          <div className="px-3.5 py-1.5 bg-[#0D1015]/95 border border-[#C9A36A]/35 text-[11px] text-[#D7DCE4] whitespace-nowrap">
            <span dir="rtl">امشي بالأسهم أو WASD، اسحب بالماوس تبص حواليك، وShift للجري</span>
          </div>
          <div dir="ltr" className="grid grid-cols-3 gap-1.5">
            {([['ArrowUp', ArrowUp, 'col-start-2'], ['ArrowLeft', ArrowLeft, 'col-start-1'], ['ArrowDown', ArrowDown, ''], ['ArrowRight', ArrowRight, '']] as const).map(([code, Icon, pos]) => (
              <button key={code} type="button" aria-label={code}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); engineRef.current?.holdKey(code, true); }}
                onLostPointerCapture={() => engineRef.current?.holdKey(code, false)}
                className={`${pos} w-12 h-12 touch-none bg-[#0F131A]/95 border border-white/[0.12] flex items-center justify-center text-white active:bg-[#C9A36A] cursor-pointer`}>
                <Icon className="w-5 h-5" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B0D11]/95 text-center p-6">
          <div className="max-w-sm border border-white/10 bg-[#12161E] p-6">
            <h3 className="text-base font-semibold text-white">3D Viewport Suspended</h3>
            <p className="mt-2 text-sm text-[#98A2B3]">
              The graphics context was interrupted. Waiting for automatic recovery or reload the page to restore rendering.
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
