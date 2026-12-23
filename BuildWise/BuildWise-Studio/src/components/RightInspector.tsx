import { useEffect, useState } from 'react';
import {
  Camera,
  Copy,
  Eye,
  EyeOff,
  Lightbulb,
  Lock,
  PanelRightClose,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  ARCHITECTURAL_SWATCHES,
  getStyleVariantsForCategory,
  MATERIAL_PRESETS,
  type FurnitureCatalogItem,
} from '../data/catalog.ts';
import { FurnitureThumb } from './FurnitureThumb.tsx';
import { getGardenMaterialForStyle } from '../data/defaultScene.ts';
import type {
  BuildWiseSceneV1,
  CameraPreset,
  DoorStyle,
  GardenSurfaceStyle,
  GardenZoneEntity,
  HdriPresetKey,
  LightingPresetKey,
  PBRMaterialConfig,
  RoomEntity,
  SceneObjectEntity,
  WallEntity,
  WallOpening,
  WindowStyle,
} from '../types/scene.ts';
import type { SelectionTarget } from '../engine/BuildWiseViewport.ts';

interface RightInspectorProps {
  scene: BuildWiseSceneV1;
  selection: SelectionTarget;
  onUpdateObject: (id: string, patch: Partial<SceneObjectEntity>) => void;
  onSwapObjectStyle: (id: string, item: FurnitureCatalogItem) => void;
  onApplyMaterialBulk: (
    scope: 'all_walls' | 'all_floors' | 'same_category_objects',
    mat: PBRMaterialConfig,
    category?: string
  ) => void;
  onDuplicateObject: (id: string) => void;
  onDeleteObject: (id: string) => void;
  onUpdateRoom: (id: string, patch: Partial<RoomEntity>, resizeWalls?: boolean) => void;
  onUpdateGarden: (id: string, patch: Partial<GardenZoneEntity>) => void;
  onDeleteGarden: (id: string) => void;
  onUpdateWall: (id: string, patch: Partial<WallEntity>) => void;
  onUpdateOpening: (wallId: string, openingId: string, patch: Partial<WallOpening>) => void;
  onDeleteOpening: (wallId: string, openingId: string) => void;
  onUpdateColumnMaterial: (id: string, mat: PBRMaterialConfig) => void;
  onDeleteColumn: (id: string) => void;
  onUpdateLighting: (patch: Partial<BuildWiseSceneV1['lighting']>) => void;
  onUpdateCameraFocal: (focalLength: number) => void;
  onApplyCameraPreset: (preset: CameraPreset) => void;
  onSaveCameraPreset: () => void;
  onClose: () => void;
  requestedTab?: 'props' | 'materials' | 'lighting';
  requestedTabToken?: number;
}

const LIGHTING_PRESETS: { id: LightingPresetKey; label: string }[] = [
  { id: 'daylight', label: 'Daylight' },
  { id: 'golden_hour', label: 'Golden' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
];

const HDRI_OPTIONS: { id: HdriPresetKey; label: string }[] = [
  { id: 'sky_clear', label: 'Clear Sky HDRI' },
  { id: 'sky_overcast', label: 'Overcast Soft HDRI' },
  { id: 'sky_golden', label: 'Golden Horizon HDRI' },
  { id: 'studio_neutral', label: 'Neutral Studio Softbox' },
  { id: 'interior_loft', label: 'Architectural Loft' },
  { id: 'night_city', label: 'Night Exterior' },
];

export function RightInspector({
  scene,
  selection,
  onUpdateObject,
  onSwapObjectStyle,
  onApplyMaterialBulk,
  onDuplicateObject,
  onDeleteObject,
  onUpdateRoom,
  onUpdateGarden,
  onDeleteGarden,
  onUpdateWall,
  onUpdateOpening,
  onDeleteOpening,
  onUpdateColumnMaterial,
  onDeleteColumn,
  onUpdateLighting,
  onUpdateCameraFocal,
  onApplyCameraPreset,
  onSaveCameraPreset,
  onClose,
  requestedTab,
  requestedTabToken,
}: RightInspectorProps) {
  const [tab, setTab] = useState<'props' | 'materials' | 'lighting'>('props');
  const [materialSlot, setMaterialSlot] = useState<'primary' | 'secondary' | 'accent'>('primary');
  const [roomSurfaceSlot, setRoomSurfaceSlot] = useState<'floor' | 'ceiling'>('floor');
  const [hexDraft, setHexDraft] = useState('');

  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab, requestedTabToken]);

  const selectedObj =
    selection?.type === 'object' ? scene.objects.find((o) => o.id === selection.id) : undefined;
  const selectedRoom =
    selection?.type === 'room' ? scene.rooms.find((r) => r.id === selection.id) : undefined;
  const selectedGarden =
    selection?.type === 'garden'
      ? (scene.gardens ?? []).find((g) => g.id === selection.id)
      : undefined;
  const selectedWall =
    selection?.type === 'wall' ? scene.walls.find((w) => w.id === selection.id) : undefined;
  const selectedOpeningWall =
    selection?.type === 'opening' ? scene.walls.find((w) => w.id === selection.wallId) : undefined;
  const selectedOpening =
    selection?.type === 'opening'
      ? selectedOpeningWall?.openings.find((o) => o.id === selection.id)
      : undefined;
  const selectedCol =
    selection?.type === 'column' ? scene.columns.find((c) => c.id === selection.id) : undefined;

  // Determine active PBR material being edited
  let activeMaterial: PBRMaterialConfig | undefined;
  let applyMaterial: ((next: PBRMaterialConfig) => void) | undefined;
  let targetLabel = 'Nothing selected';

  if (selectedObj) {
    targetLabel = selectedObj.name;
    activeMaterial =
      materialSlot === 'primary'
        ? selectedObj.primaryMaterial
        : materialSlot === 'secondary'
          ? selectedObj.secondaryMaterial ?? selectedObj.primaryMaterial
          : selectedObj.accentMaterial ?? selectedObj.primaryMaterial;
    applyMaterial = (next) => {
      if (materialSlot === 'primary') onUpdateObject(selectedObj.id, { primaryMaterial: next });
      else if (materialSlot === 'secondary')
        onUpdateObject(selectedObj.id, { secondaryMaterial: next });
      else onUpdateObject(selectedObj.id, { accentMaterial: next });
    };
  } else if (selectedWall) {
    targetLabel = selectedWall.name;
    activeMaterial = selectedWall.material;
    applyMaterial = (next) => onUpdateWall(selectedWall.id, { material: next });
  } else if (selectedRoom) {
    targetLabel = `${selectedRoom.name} (${roomSurfaceSlot})`;
    activeMaterial =
      roomSurfaceSlot === 'floor' ? selectedRoom.floorMaterial : selectedRoom.ceilingMaterial;
    applyMaterial = (next) =>
      onUpdateRoom(
        selectedRoom.id,
        roomSurfaceSlot === 'floor' ? { floorMaterial: next } : { ceilingMaterial: next }
      );
  } else if (selectedOpening && selectedOpeningWall) {
    targetLabel = selectedOpening.label || `${selectedOpening.type} opening`;
    activeMaterial =
      materialSlot === 'primary'
        ? selectedOpening.frameMaterial ?? MATERIAL_PRESETS[11]
        : selectedOpening.panelMaterial ?? MATERIAL_PRESETS[12];
    applyMaterial = (next) =>
      onUpdateOpening(
        selectedOpeningWall.id,
        selectedOpening.id,
        materialSlot === 'primary' ? { frameMaterial: next } : { panelMaterial: next }
      );
  } else if (selectedCol) {
    targetLabel = selectedCol.name;
    activeMaterial = selectedCol.material;
    applyMaterial = (next) => onUpdateColumnMaterial(selectedCol.id, next);
  } else if (selectedGarden) {
    targetLabel = `${selectedGarden.name} (surface)`;
    activeMaterial = selectedGarden.surfaceMaterial;
    applyMaterial = (next) => onUpdateGarden(selectedGarden.id, { surfaceMaterial: next });
  }

  useEffect(() => {
    if (activeMaterial?.color) {
      setHexDraft(activeMaterial.color.toUpperCase());
    }
  }, [activeMaterial?.color]);

  return (
    <aside className="w-full lg:w-[296px] shrink-0 h-full bg-[#0D1015] border-l border-white/[0.07] flex flex-col select-none">
      {/* Header tabs */}
      <div className="h-11 shrink-0 border-b border-white/[0.07] flex items-center justify-between px-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('props')}
            className={`px-2 py-1.5 text-[11px] uppercase tracking-[0.04em] font-medium whitespace-nowrap cursor-pointer ${
              tab === 'props' ? 'bg-[#C9A36A]/15 text-[#E5C896]' : 'text-[#848E9F] hover:text-white'
            }`}
          >
            Style
          </button>
          <button
            type="button"
            onClick={() => setTab('materials')}
            className={`px-2 py-1.5 text-[11px] uppercase tracking-[0.04em] font-medium whitespace-nowrap cursor-pointer ${
              tab === 'materials'
                ? 'bg-[#C9A36A]/15 text-[#E5C896]'
                : 'text-[#848E9F] hover:text-white'
            }`}
          >
            Colors
          </button>
          <button
            type="button"
            onClick={() => setTab('lighting')}
            className={`px-2 py-1.5 text-[11px] uppercase tracking-[0.04em] font-medium whitespace-nowrap cursor-pointer ${
              tab === 'lighting'
                ? 'bg-[#C9A36A]/15 text-[#E5C896]'
                : 'text-[#848E9F] hover:text-white'
            }`}
          >
            Light
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 flex items-center justify-center text-[#788294] hover:text-white cursor-pointer"
          title="Collapse inspector"
        >
          <PanelRightClose className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {tab === 'props' && (
          <>
            {selectedObj && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-semibold text-white truncate">
                      {selectedObj.name}
                    </h3>
                    <p className="text-[11px] text-[#808A9B]">
                      {selectedObj.category} · {selectedObj.sourceType}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateObject(selectedObj.id, { locked: !selectedObj.locked })}
                      className={`p-1.5 cursor-pointer ${
                        selectedObj.locked
                          ? 'bg-[#C9A36A] text-[#0B0D11]'
                          : 'bg-[#1A202B] hover:bg-[#252E3D] text-[#C5CCD6]'
                      }`}
                      title={selectedObj.locked ? 'Unlock object' : 'Lock object position & scale'}
                    >
                      {selectedObj.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateObject(selectedObj.id, { hidden: true })}
                      className="p-1.5 bg-[#1A202B] hover:bg-[#252E3D] text-[#C5CCD6] cursor-pointer"
                      title="Hide object from viewport"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateObject(selectedObj.id)}
                      className="p-1.5 bg-[#1A202B] hover:bg-[#252E3D] text-[#C5CCD6] cursor-pointer"
                      title="Duplicate object (Ctrl+C / Ctrl+V)"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteObject(selectedObj.id)}
                      className="p-1.5 bg-[#1A202B] hover:bg-red-500/20 text-[#C5CCD6] hover:text-red-400 cursor-pointer"
                      title="Delete object (Delete)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {selectedObj.locked && (
                  <div className="px-2.5 py-1.5 bg-[#161B24] border border-[#C9A36A]/35 text-[11px] text-[#D7BE8E] flex items-center justify-between">
                    <span>Object locked against accidental move</span>
                    <button
                      type="button"
                      onClick={() => onUpdateObject(selectedObj.id, { locked: false })}
                      className="underline hover:text-white cursor-pointer"
                    >
                      Unlock
                    </button>
                  </div>
                )}

                {/* Furniture Shape / Style Variant Switcher */}
                {selectedObj.sourceType === 'procedural' && (() => {
                  const variants = getStyleVariantsForCategory(selectedObj.category);
                  if (variants.length <= 1) return null;
                  return (
                    <section className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                      <h4 className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#C9A36A]">
                        Swap Shape / Style
                      </h4>
                      <div className="grid grid-cols-2 gap-1.5">
                        {variants.map((variant) => {
                          const isCurrent = variant.key === selectedObj.modelKey;
                          return (
                            <button
                              key={variant.key}
                              type="button"
                              onClick={() => onSwapObjectStyle(selectedObj.id, variant)}
                              className={`p-1.5 border text-left transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#C9A36A]/18 border-[#C9A36A] text-white'
                                  : 'bg-[#12161E] border-white/[0.08] text-[#B5BECB] hover:border-[#C9A36A]/45'
                              }`}
                            >
                              <div className="h-9 flex items-center justify-center bg-[#090B0F] mb-1">
                                <FurnitureThumb modelKey={variant.key} className="w-12 h-8" />
                              </div>
                              <div className="text-[10px] font-medium truncate">{variant.name}</div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })()}

                {/* Position */}
                <section className="space-y-1.5">
                  <h4 className="text-[11px] font-medium text-[#9AA4B4]">Position (meters)</h4>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <label key={axis} className="text-[10px] text-[#788296] uppercase">
                        {axis}
                        <input
                          type="number"
                          step={0.05}
                          value={selectedObj.position[axis]}
                          onChange={(e) =>
                            onUpdateObject(selectedObj.id, {
                              position: {
                                ...selectedObj.position,
                                [axis]: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-0.5 w-full h-7 px-1.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-1 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(selectedObj.locked)}
                      onClick={() =>
                        onUpdateObject(selectedObj.id, {
                          position: { ...selectedObj.position, y: 0 },
                        })
                      }
                      className="h-6 bg-[#131822] hover:bg-[#1E2635] border border-white/[0.08] text-[10px] text-[#C8D0DC] disabled:opacity-40 cursor-pointer"
                      title="Snap object flush onto floor Y=0"
                    >
                      Floor
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedObj.locked)}
                      onClick={() =>
                        onUpdateObject(selectedObj.id, {
                          position: { x: 0, y: selectedObj.position.y, z: 0 },
                        })
                      }
                      className="h-6 bg-[#131822] hover:bg-[#1E2635] border border-white/[0.08] text-[10px] text-[#C8D0DC] disabled:opacity-40 cursor-pointer"
                      title="Center on plot X=0, Z=0"
                    >
                      Center
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedObj.locked)}
                      onClick={() =>
                        onUpdateObject(selectedObj.id, {
                          rotation: {
                            ...selectedObj.rotation,
                            y: (selectedObj.rotation.y + 90) % 360,
                          },
                        })
                      }
                      className="h-6 bg-[#131822] hover:bg-[#1E2635] border border-white/[0.08] text-[10px] text-[#D9B982] disabled:opacity-40 cursor-pointer"
                      title="Rotate 90 degrees clockwise"
                    >
                      +90°
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedObj.locked)}
                      onClick={() =>
                        onUpdateObject(selectedObj.id, {
                          scale: { x: 1, y: 1, z: 1 },
                        })
                      }
                      className="h-6 bg-[#131822] hover:bg-[#1E2635] border border-white/[0.08] text-[10px] text-[#C8D0DC] disabled:opacity-40 cursor-pointer"
                      title="Reset proportions to original size"
                    >
                      1:1
                    </button>
                  </div>
                </section>

                {/* Rotation */}
                <section className="space-y-1.5">
                  <h4 className="text-[11px] font-medium text-[#9AA4B4]">Rotation (degrees)</h4>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <label key={axis} className="text-[10px] text-[#788296] uppercase">
                        {axis}
                        <input
                          type="number"
                          step={5}
                          value={selectedObj.rotation[axis]}
                          onChange={(e) =>
                            onUpdateObject(selectedObj.id, {
                              rotation: {
                                ...selectedObj.rotation,
                                [axis]: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-0.5 w-full h-7 px-1.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                        />
                      </label>
                    ))}
                  </div>
                </section>

                {/* Dimensions (updates scale preserving proportion or per-axis) */}
                <section className="space-y-1.5">
                  <h4 className="text-[11px] font-medium text-[#9AA4B4]">Dimensions (meters)</h4>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="text-[10px] text-[#788296]">
                      Width
                      <input
                        type="number"
                        step={0.05}
                        min={0.1}
                        value={Number((selectedObj.baseDimensions.width * selectedObj.scale.x).toFixed(2))}
                        onChange={(e) => {
                          const targetW = Math.max(0.1, Number(e.target.value));
                          const ratio = targetW / selectedObj.baseDimensions.width;
                          onUpdateObject(selectedObj.id, {
                            scale: { ...selectedObj.scale, x: Number(ratio.toFixed(3)) },
                          });
                        }}
                        className="mt-0.5 w-full h-7 px-1.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    </label>
                    <label className="text-[10px] text-[#788296]">
                      Depth
                      <input
                        type="number"
                        step={0.05}
                        min={0.1}
                        value={Number((selectedObj.baseDimensions.depth * selectedObj.scale.z).toFixed(2))}
                        onChange={(e) => {
                          const targetD = Math.max(0.1, Number(e.target.value));
                          const ratio = targetD / selectedObj.baseDimensions.depth;
                          onUpdateObject(selectedObj.id, {
                            scale: { ...selectedObj.scale, z: Number(ratio.toFixed(3)) },
                          });
                        }}
                        className="mt-0.5 w-full h-7 px-1.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    </label>
                    <label className="text-[10px] text-[#788296]">
                      Height
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        value={Number((selectedObj.baseDimensions.height * selectedObj.scale.y).toFixed(2))}
                        onChange={(e) => {
                          const targetH = Math.max(0.05, Number(e.target.value));
                          const ratio = targetH / selectedObj.baseDimensions.height;
                          onUpdateObject(selectedObj.id, {
                            scale: { ...selectedObj.scale, y: Number(ratio.toFixed(3)) },
                          });
                        }}
                        className="mt-0.5 w-full h-7 px-1.5 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    </label>
                  </div>
                  <label className="block pt-2 text-[11px] text-[#8F98A8]">
                    Uniform Proportional Scale ({selectedObj.scale.x.toFixed(2)}×)
                    <input
                      type="range"
                      min={0.4}
                      max={2.4}
                      step={0.05}
                      value={selectedObj.scale.x}
                      onChange={(e) => {
                        const s = Number(e.target.value);
                        onUpdateObject(selectedObj.id, { scale: { x: s, y: s, z: s } });
                      }}
                      className="bw-slider mt-1.5"
                    />
                  </label>
                </section>
              </div>
            )}

            {selectedRoom && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[13px] font-semibold text-white">{selectedRoom.name}</h3>
                  <p className="text-[11px] text-[#808A9B]">
                    Parametric Room · {(selectedRoom.length * selectedRoom.width).toFixed(1)} m²
                  </p>
                </div>
                <input
                  type="text"
                  value={selectedRoom.name}
                  onChange={(e) => onUpdateRoom(selectedRoom.id, { name: e.target.value })}
                  className="w-full h-8 px-2 bg-[#0D1016] border border-white/[0.1] text-[12px] text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[#8F98A8]">
                    Length (m)
                    <input
                      type="number"
                      step={0.2}
                      min={2}
                      max={25}
                      value={selectedRoom.length}
                      onChange={(e) =>
                        onUpdateRoom(selectedRoom.id, { length: Math.max(2, Number(e.target.value)) }, true)
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Width (m)
                    <input
                      type="number"
                      step={0.2}
                      min={2}
                      max={25}
                      value={selectedRoom.width}
                      onChange={(e) =>
                        onUpdateRoom(selectedRoom.id, { width: Math.max(2, Number(e.target.value)) }, true)
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Wall Height (m)
                    <input
                      type="number"
                      step={0.1}
                      min={2.2}
                      max={6}
                      value={selectedRoom.wallHeight}
                      onChange={(e) =>
                        onUpdateRoom(selectedRoom.id, { wallHeight: Math.max(2.2, Number(e.target.value)) }, true)
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Thickness (m)
                    <input
                      type="number"
                      step={0.02}
                      min={0.08}
                      max={0.5}
                      value={selectedRoom.wallThickness}
                      onChange={(e) =>
                        onUpdateRoom(selectedRoom.id, { wallThickness: Math.max(0.08, Number(e.target.value)) }, true)
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-[12px] text-[#C5CCD6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedRoom.showCeiling}
                    onChange={(e) => onUpdateRoom(selectedRoom.id, { showCeiling: e.target.checked })}
                    className="accent-[#C89236]"
                  />
                  <span>Show Ceiling Slab</span>
                </label>
              </div>
            )}

            {selectedGarden && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-semibold text-white">{selectedGarden.name}</h3>
                    <p className="text-[11px] text-[#7CA872]">
                      Garden Zone · {(selectedGarden.length * selectedGarden.width).toFixed(1)} m²
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteGarden(selectedGarden.id)}
                    className="p-1.5 bg-[#1A202B] hover:bg-red-500/20 text-[#C5CCD6] hover:text-red-400 cursor-pointer"
                    title="Delete garden"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={selectedGarden.name}
                  onChange={(e) => onUpdateGarden(selectedGarden.id, { name: e.target.value })}
                  className="w-full h-8 px-2 bg-[#0D1016] border border-white/[0.1] text-[12px] text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[#8F98A8]">
                    Length (m)
                    <input
                      type="number"
                      step={0.5}
                      min={2}
                      max={38}
                      value={selectedGarden.length}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, {
                          length: Math.max(2, Number(e.target.value) || 2),
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Width (m)
                    <input
                      type="number"
                      step={0.5}
                      min={2}
                      max={38}
                      value={selectedGarden.width}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, {
                          width: Math.max(2, Number(e.target.value) || 2),
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Center X (m)
                    <input
                      type="number"
                      step={0.25}
                      value={selectedGarden.centerX}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, {
                          centerX: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Center Z (m)
                    <input
                      type="number"
                      step={0.25}
                      value={selectedGarden.centerZ}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, {
                          centerZ: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                </div>
                <label className="block text-[11px] text-[#8F98A8]">
                  Ground Finish
                  <select
                    value={selectedGarden.surfaceStyle}
                    onChange={(e) => {
                      const nextStyle = e.target.value as GardenSurfaceStyle;
                      onUpdateGarden(selectedGarden.id, {
                        surfaceStyle: nextStyle,
                        surfaceMaterial: getGardenMaterialForStyle(nextStyle),
                      });
                    }}
                    className="mt-1 w-full h-8 px-2 bg-[#0D1016] border border-white/[0.1] text-[12px] text-white"
                  >
                    <option value="lawn">Natural Grass Lawn</option>
                    <option value="deck">Teak Outdoor Deck</option>
                    <option value="pavers">Travertine Stone Pavers</option>
                    <option value="courtyard_gravel">Architectural Gravel</option>
                  </select>
                </label>
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-[12px] text-[#C5CCD6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedGarden.hasHedgeBorder}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, { hasHedgeBorder: e.target.checked })
                      }
                      className="accent-[#5F8D57]"
                    />
                    <span>Manicured Boxwood Hedge</span>
                  </label>
                  <label className="flex items-center gap-2 text-[12px] text-[#C5CCD6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedGarden.hasPathway}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, { hasPathway: e.target.checked })
                      }
                      className="accent-[#C9A36A]"
                    />
                    <span>Stepping-Stone Pathway</span>
                  </label>
                  <label className="flex items-center gap-2 text-[12px] text-[#C5CCD6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedGarden.hasPool}
                      onChange={(e) =>
                        onUpdateGarden(selectedGarden.id, { hasPool: e.target.checked })
                      }
                      className="accent-[#3DA5B8]"
                    />
                    <span>Sunken Swimming Pool</span>
                  </label>
                </div>
                {selectedGarden.hasPool && (
                  <div className="grid grid-cols-2 gap-2 p-2 bg-[#12161E] border border-white/[0.07]">
                    <label className="text-[10px] text-[#8F98A8]">
                      Pool Length (m)
                      <input
                        type="number"
                        step={0.2}
                        min={2.2}
                        max={Math.max(2.2, selectedGarden.length - 1.2)}
                        value={selectedGarden.poolLength ?? Math.min(5.2, selectedGarden.length * 0.48)}
                        onChange={(e) =>
                          onUpdateGarden(selectedGarden.id, {
                            poolLength: Math.max(2.2, Number(e.target.value) || 3),
                          })
                        }
                        className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    </label>
                    <label className="text-[10px] text-[#8F98A8]">
                      Pool Width (m)
                      <input
                        type="number"
                        step={0.2}
                        min={1.8}
                        max={Math.max(1.8, selectedGarden.width - 1.0)}
                        value={selectedGarden.poolWidth ?? Math.min(2.8, selectedGarden.width * 0.64)}
                        onChange={(e) =>
                          onUpdateGarden(selectedGarden.id, {
                            poolWidth: Math.max(1.8, Number(e.target.value) || 2),
                          })
                        }
                        className="mt-1 w-full h-7 px-2 bg-[#090B0F] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {selectedWall && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[13px] font-semibold text-white">{selectedWall.name}</h3>
                  <p className="text-[11px] text-[#808A9B]">
                    Length {Math.hypot(selectedWall.end.x - selectedWall.start.x, selectedWall.end.z - selectedWall.start.z).toFixed(2)} m · {selectedWall.openings.length} opening(s)
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[#8F98A8]">
                    Height (m)
                    <input
                      type="number"
                      step={0.1}
                      min={1.0}
                      max={7.0}
                      value={selectedWall.height}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, { height: Math.max(1.0, Number(e.target.value)) })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Thickness (m)
                    <input
                      type="number"
                      step={0.02}
                      min={0.08}
                      max={0.6}
                      value={selectedWall.thickness}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, { thickness: Math.max(0.08, Number(e.target.value)) })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                </div>
                {selectedWall.openings.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                    <h4 className="text-[11px] font-medium text-[#9AA4B4]">Geometric Openings</h4>
                    {selectedWall.openings.map((op) => (
                      <div key={op.id} className="p-2 bg-[#171C26] border border-white/[0.07] space-y-2">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-white font-medium">{op.label || op.type}</span>
                          <button
                            type="button"
                            onClick={() => onDeleteOpening(selectedWall.id, op.id)}
                            className="text-[#8B95A5] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-[11px]">
                          <label className="text-[#808A9B]">
                            W (m)
                            <input
                              type="number"
                              step={0.1}
                              value={op.width}
                              onChange={(e) =>
                                onUpdateOpening(selectedWall.id, op.id, { width: Math.max(0.5, Number(e.target.value)) })
                              }
                              className="w-full h-6 px-1.5 bg-[#0D1016] border border-white/[0.1] text-white"
                            />
                          </label>
                          <label className="text-[#808A9B]">
                            H (m)
                            <input
                              type="number"
                              step={0.1}
                              value={op.height}
                              onChange={(e) =>
                                onUpdateOpening(selectedWall.id, op.id, { height: Math.max(0.5, Number(e.target.value)) })
                              }
                              className="w-full h-6 px-1.5 bg-[#0D1016] border border-white/[0.1] text-white"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {selectedOpening && selectedOpeningWall && (
              <div className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-[13px] font-semibold text-white">
                      {selectedOpening.label || `${selectedOpening.type} opening`}
                    </h3>
                    <p className="text-[11px] text-[#808A9B]">
                      Inside {selectedOpeningWall.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteOpening(selectedOpeningWall.id, selectedOpening.id)}
                    className="p-1.5 bg-[#1A202B] hover:bg-red-500/20 text-[#C5CCD6] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <label className="block text-[11px] text-[#8F98A8]">
                  Style
                  <select
                    value={selectedOpening.style}
                    onChange={(e) =>
                      onUpdateOpening(selectedOpeningWall.id, selectedOpening.id, {
                        style: e.target.value as DoorStyle | WindowStyle,
                      })
                    }
                    className="mt-1 w-full h-8 px-2 bg-[#0D1016] border border-white/[0.1] text-[12px] text-white"
                  >
                    {selectedOpening.type === 'door' ? (
                      <>
                        <option value="single_panel">Single Panel Timber</option>
                        <option value="flush_modern">Flush Modern</option>
                        <option value="frosted_glass">Frosted Privacy Glass</option>
                        <option value="double_french">Double French Glass</option>
                        <option value="glass_pivot">Architectural Glass Pivot</option>
                      </>
                    ) : (
                      <>
                        <option value="panoramic_fixed">Panoramic Fixed</option>
                        <option value="casement">Casement Window</option>
                        <option value="sliding_modern">Sliding Modern</option>
                        <option value="arched_mullion">Arched Top Window</option>
                        <option value="circular_porthole">Circular Round Window</option>
                        <option value="bay_window">Projecting Bay Window</option>
                      </>
                    )}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[#8F98A8]">
                    Width (m)
                    <input
                      type="number"
                      step={0.1}
                      min={0.5}
                      value={selectedOpening.width}
                      onChange={(e) =>
                        onUpdateOpening(selectedOpeningWall.id, selectedOpening.id, {
                          width: Math.max(0.5, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Height (m)
                    <input
                      type="number"
                      step={0.1}
                      min={0.5}
                      value={selectedOpening.height}
                      onChange={(e) =>
                        onUpdateOpening(selectedOpeningWall.id, selectedOpening.id, {
                          height: Math.max(0.5, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Offset (m)
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      value={selectedOpening.offset}
                      onChange={(e) =>
                        onUpdateOpening(selectedOpeningWall.id, selectedOpening.id, {
                          offset: Math.max(0.3, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                  <label className="text-[11px] text-[#8F98A8]">
                    Sill (m)
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      value={selectedOpening.sillHeight}
                      onChange={(e) =>
                        onUpdateOpening(selectedOpeningWall.id, selectedOpening.id, {
                          sillHeight: Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full h-7 px-2 bg-[#0D1016] border border-white/[0.1] font-mono-tabular text-[12px] text-white"
                    />
                  </label>
                </div>
              </div>
            )}

            {selectedCol && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-white">{selectedCol.name}</h3>
                  <button
                    type="button"
                    onClick={() => onDeleteColumn(selectedCol.id)}
                    className="p-1.5 bg-[#1A202B] hover:bg-red-500/20 text-[#C5CCD6] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[12px] text-[#8F98A8]">
                  Shape: {selectedCol.shape} · {selectedCol.width.toFixed(2)} m · H {selectedCol.height.toFixed(2)} m
                </p>
              </div>
            )}

            {!selection && (
              <div className="py-6 space-y-4">
                <div className="text-center space-y-2">
                  <p className="text-[12px] text-[#9AA4B4]">
                    Click any room floor, garden, wall, door, window, column, or piece of furniture in the 3D viewport to edit its exact dimensions and transform.
                  </p>
                  <p className="font-mono-tabular text-[11px] text-[#6E7789]">
                    {scene.rooms.length} rooms · {(scene.gardens ?? []).length} gardens · {scene.walls.length} walls · {scene.objects.length} objects
                  </p>
                </div>

                {scene.objects.some((o) => o.hidden) && (
                  <section className="pt-3 border-t border-white/[0.08] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#C9A36A]">
                        Hidden Objects ({scene.objects.filter((o) => o.hidden).length})
                      </h4>
                      <button
                        type="button"
                        onClick={() =>
                          scene.objects
                            .filter((o) => o.hidden)
                            .forEach((o) => onUpdateObject(o.id, { hidden: false }))
                        }
                        className="text-[10px] text-[#D9B982] hover:text-white cursor-pointer"
                      >
                        Show All
                      </button>
                    </div>
                    <div className="space-y-1">
                      {scene.objects
                        .filter((o) => o.hidden)
                        .map((o) => (
                          <div
                            key={o.id}
                            className="flex items-center justify-between px-2 py-1.5 bg-[#12161E] border border-white/[0.06] text-[11px] text-[#C5CCD6]"
                          >
                            <span className="truncate">{o.name}</span>
                            <button
                              type="button"
                              onClick={() => onUpdateObject(o.id, { hidden: false })}
                              className="p-1 text-[#C9A36A] hover:text-white cursor-pointer shrink-0"
                              title="Unhide object"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'materials' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-[12px] font-semibold text-white truncate">{targetLabel}</h3>
              <p className="text-[11px] text-[#808A9B]">Full PBR material &amp; unrestricted color editor</p>
            </div>

            {selectedObj && (
              <div className="grid grid-cols-3 gap-1 bg-[#0D1016] p-1 border border-white/[0.08]">
                {(['primary', 'secondary', 'accent'] as const).map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setMaterialSlot(slot)}
                    className={`py-1 text-[11px] capitalize cursor-pointer ${
                      materialSlot === slot ? 'bg-[#C89236] text-[#0F1217] font-semibold' : 'text-[#8F98A8]'
                    }`}
                  >
                    {slot}
                  </button>
                ))}
              </div>
            )}

            {selectedRoom && (
              <div className="grid grid-cols-2 gap-1 bg-[#0D1016] p-1 border border-white/[0.08]">
                {(['floor', 'ceiling'] as const).map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setRoomSurfaceSlot(slot)}
                    className={`py-1 text-[11px] capitalize cursor-pointer ${
                      roomSurfaceSlot === slot ? 'bg-[#C89236] text-[#0F1217] font-semibold' : 'text-[#8F98A8]'
                    }`}
                  >
                    {slot}
                  </button>
                ))}
              </div>
            )}

            {selectedOpening && (
              <div className="grid grid-cols-2 gap-1 bg-[#0D1016] p-1 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setMaterialSlot('primary')}
                  className={`py-1 text-[11px] cursor-pointer ${
                    materialSlot === 'primary' ? 'bg-[#C89236] text-[#0F1217] font-semibold' : 'text-[#8F98A8]'
                  }`}
                >
                  Frame
                </button>
                <button
                  type="button"
                  onClick={() => setMaterialSlot('secondary')}
                  className={`py-1 text-[11px] cursor-pointer ${
                    materialSlot !== 'primary' ? 'bg-[#C89236] text-[#0F1217] font-semibold' : 'text-[#8F98A8]'
                  }`}
                >
                  Panel / Glass
                </button>
              </div>
            )}

            {activeMaterial && applyMaterial ? (
              <>
                {/* Unrestricted custom color wheel + direct HEX input */}
                <div className="p-2.5 bg-[#12161E] border border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-[0.04em] text-[#E6E9EF] font-medium">
                      Custom Color
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={hexDraft}
                        maxLength={7}
                        onChange={(e) => {
                          const raw = e.target.value.toUpperCase();
                          const withHash = raw.startsWith('#') ? raw : `#${raw}`;
                          setHexDraft(withHash);
                          if (/^#[0-9A-F]{6}$/.test(withHash)) {
                            applyMaterial!({ ...activeMaterial!, color: withHash });
                          }
                        }}
                        onBlur={() => {
                          if (!/^#[0-9A-F]{6}$/.test(hexDraft)) {
                            setHexDraft(activeMaterial!.color.toUpperCase());
                          }
                        }}
                        className="w-[74px] h-7 px-1.5 bg-[#090B0F] border border-white/[0.12] font-mono-tabular text-[11px] text-white text-center focus:outline-none focus:border-[#C9A36A]"
                        aria-label="Hex color code"
                      />
                      <input
                        type="color"
                        value={activeMaterial.color}
                        onChange={(e) => applyMaterial!({ ...activeMaterial!, color: e.target.value })}
                        className="bw-color-picker w-8 h-7"
                        aria-label="Pick any color"
                      />
                    </div>
                  </div>

                  {/* Curated Architectural Quick-Pick Palette */}
                  <div className="grid grid-cols-8 gap-1">
                    {ARCHITECTURAL_SWATCHES.map((sw) => {
                      const active = activeMaterial!.color.toLowerCase() === sw.hex.toLowerCase();
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.name}
                          onClick={() => applyMaterial!({ ...activeMaterial!, color: sw.hex })}
                          className={`h-5 w-full border transition-transform hover:scale-110 cursor-pointer ${
                            active ? 'border-[#C9A36A] ring-1 ring-[#C9A36A]' : 'border-white/15'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                          aria-label={sw.name}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* One-click Bulk Harmony Actions */}
                <div className="grid grid-cols-2 gap-1.5">
                  {selectedWall && (
                    <button
                      type="button"
                      onClick={() => onApplyMaterialBulk('all_walls', activeMaterial!)}
                      className="col-span-2 h-7 bg-[#151A22] hover:bg-[#1F2734] border border-[#C9A36A]/35 text-[11px] text-[#E5C896] cursor-pointer"
                    >
                      Apply Finish to All Walls
                    </button>
                  )}
                  {selectedRoom && roomSurfaceSlot === 'floor' && (
                    <button
                      type="button"
                      onClick={() => onApplyMaterialBulk('all_floors', activeMaterial!)}
                      className="col-span-2 h-7 bg-[#151A22] hover:bg-[#1F2734] border border-[#C9A36A]/35 text-[11px] text-[#E5C896] cursor-pointer"
                    >
                      Apply Finish to All Floors
                    </button>
                  )}
                  {selectedObj && (
                    <button
                      type="button"
                      onClick={() =>
                        onApplyMaterialBulk(
                          'same_category_objects',
                          activeMaterial!,
                          selectedObj.category
                        )
                      }
                      className="col-span-2 h-7 bg-[#151A22] hover:bg-[#1F2734] border border-[#C9A36A]/35 text-[11px] text-[#E5C896] cursor-pointer"
                    >
                      Apply to All {selectedObj.category}
                    </button>
                  )}
                </div>

                {/* Physical Material Sliders */}
                <div className="space-y-3">
                  <label className="block text-[11px] text-[#9AA4B4]">
                    <div className="flex justify-between">
                      <span>Roughness</span>
                      <span className="font-mono-tabular text-white">{activeMaterial.roughness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={activeMaterial.roughness}
                      onChange={(e) =>
                        applyMaterial!({ ...activeMaterial!, roughness: Number(e.target.value) })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>

                  <label className="block text-[11px] text-[#9AA4B4]">
                    <div className="flex justify-between">
                      <span>Metallic</span>
                      <span className="font-mono-tabular text-white">{activeMaterial.metalness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={activeMaterial.metalness}
                      onChange={(e) =>
                        applyMaterial!({ ...activeMaterial!, metalness: Number(e.target.value) })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>

                  <label className="block text-[11px] text-[#9AA4B4]">
                    <div className="flex justify-between">
                      <span>Normal Strength</span>
                      <span className="font-mono-tabular text-white">{activeMaterial.normalScale.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.8}
                      step={0.05}
                      value={activeMaterial.normalScale}
                      onChange={(e) =>
                        applyMaterial!({ ...activeMaterial!, normalScale: Number(e.target.value) })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>

                  <label className="block text-[11px] text-[#9AA4B4]">
                    <div className="flex justify-between">
                      <span>UV Tile Scale</span>
                      <span className="font-mono-tabular text-white">{activeMaterial.tileScale.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.1}
                      value={activeMaterial.tileScale}
                      onChange={(e) =>
                        applyMaterial!({ ...activeMaterial!, tileScale: Number(e.target.value) })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>

                  <label className="block text-[11px] text-[#9AA4B4]">
                    <div className="flex justify-between">
                      <span>Glass Transmission</span>
                      <span className="font-mono-tabular text-white">{activeMaterial.transmission.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.98}
                      step={0.02}
                      value={activeMaterial.transmission}
                      onChange={(e) =>
                        applyMaterial!({
                          ...activeMaterial!,
                          transmission: Number(e.target.value),
                          category: Number(e.target.value) > 0.25 ? 'glass' : activeMaterial!.category,
                        })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>
                </div>

                {/* PBR Library Swatches */}
                <div className="pt-3 border-t border-white/[0.08]">
                  <h4 className="text-[11px] font-medium text-[#9AA4B4] mb-2">
                    Surface Finish Presets
                  </h4>
                  <div className="grid grid-cols-2 gap-1.5">
                    {MATERIAL_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyMaterial!({ ...preset })}
                        className="p-1.5 bg-[#171C26] hover:bg-[#222938] border border-white/[0.07] text-left flex items-center gap-2 cursor-pointer"
                      >
                        <span
                          className="w-4 h-4 shrink-0 border border-white/20"
                          style={{ backgroundColor: preset.color }}
                        />
                        <span className="text-[10px] text-[#D5DCE6] truncate">{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <p className="text-[12px] text-[#8B95A5] py-4">
                Select any wall, floor, furniture item, column, door, or window to customize its color and PBR shaders.
              </p>
            )}
          </div>
        )}

        {tab === 'lighting' && (
          <div className="space-y-5">
            {/* Environment Mood */}
            <section>
              <h3 className="text-[12px] font-semibold text-white mb-2">Lighting Mood</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {LIGHTING_PRESETS.map((lp) => (
                  <button
                    key={lp.id}
                    type="button"
                    onClick={() => onUpdateLighting({ preset: lp.id })}
                    className={`h-8 text-[12px] font-medium cursor-pointer border ${
                      scene.lighting.preset === lp.id
                        ? 'bg-[#C9A36A] border-[#C9A36A] text-[#0B0D11]'
                        : 'bg-[#12161E] border-white/[0.08] text-[#C5CCD6] hover:text-white'
                    }`}
                  >
                    {lp.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Sun & Exposure */}
            <section className="space-y-3 pt-3 border-t border-white/[0.08]">
              <h3 className="text-[12px] font-semibold text-white">Sun &amp; Exposure</h3>

              <label className="block text-[11px] text-[#9AA4B4]">
                <div className="flex justify-between">
                  <span>Sun Azimuth</span>
                  <span className="font-mono-tabular text-white">{scene.lighting.sunAzimuth}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  value={scene.lighting.sunAzimuth}
                  onChange={(e) => onUpdateLighting({ sunAzimuth: Number(e.target.value) })}
                  className="bw-slider mt-1"
                />
              </label>

              <label className="block text-[11px] text-[#9AA4B4]">
                <div className="flex justify-between">
                  <span>Sun Elevation</span>
                  <span className="font-mono-tabular text-white">{scene.lighting.sunElevation}°</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={85}
                  value={scene.lighting.sunElevation}
                  onChange={(e) => onUpdateLighting({ sunElevation: Number(e.target.value) })}
                  className="bw-slider mt-1"
                />
              </label>

              <label className="block text-[11px] text-[#9AA4B4]">
                <div className="flex justify-between">
                  <span>Sun Intensity</span>
                  <span className="font-mono-tabular text-white">{scene.lighting.sunIntensity.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={6}
                  step={0.1}
                  value={scene.lighting.sunIntensity}
                  onChange={(e) => onUpdateLighting({ sunIntensity: Number(e.target.value) })}
                  className="bw-slider mt-1"
                />
              </label>

              <label className="block text-[11px] text-[#9AA4B4]">
                <div className="flex justify-between">
                  <span>Exposure</span>
                  <span className="font-mono-tabular text-white">{scene.lighting.exposure.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={scene.lighting.exposure}
                  onChange={(e) => onUpdateLighting({ exposure: Number(e.target.value) })}
                  className="bw-slider mt-1"
                />
              </label>

              <label className="block text-[11px] text-[#9AA4B4]">
                <div className="flex justify-between">
                  <span>White Balance</span>
                  <span className="font-mono-tabular text-white">{scene.lighting.whiteBalance} K</span>
                </div>
                <input
                  type="range"
                  min={2800}
                  max={8500}
                  step={100}
                  value={scene.lighting.whiteBalance}
                  onChange={(e) => onUpdateLighting({ whiteBalance: Number(e.target.value) })}
                  className="bw-slider mt-1"
                />
              </label>

              <label className="block text-[11px] text-[#9AA4B4]">
                HDRI Environment (Cycles)
                <select
                  value={scene.lighting.hdriPreset}
                  onChange={(e) => onUpdateLighting({ hdriPreset: e.target.value as HdriPresetKey })}
                  className="mt-1 w-full h-8 px-2 bg-[#0D1016] border border-white/[0.1] text-[12px] text-white"
                >
                  {HDRI_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            {/* Interior Lights */}
            <section className="space-y-2.5 pt-3 border-t border-white/[0.08]">
              <h3 className="text-[12px] font-semibold text-white flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-[#D9AD62]" />
                <span>Interior Lights</span>
              </h3>
              {scene.lighting.interiorLights.map((lgt) => (
                <div key={lgt.id} className="p-2.5 bg-[#171C26] border border-white/[0.07] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] text-white font-medium truncate">{lgt.name}</span>
                    <input
                      type="checkbox"
                      checked={lgt.enabled}
                      onChange={(e) =>
                        onUpdateLighting({
                          interiorLights: scene.lighting.interiorLights.map((item) =>
                            item.id === lgt.id ? { ...item, enabled: e.target.checked } : item
                          ),
                        })
                      }
                      className="accent-[#C89236]"
                    />
                  </div>
                  <label className="block text-[10px] text-[#8F98A8]">
                    Intensity ({lgt.intensity.toFixed(0)})
                    <input
                      type="range"
                      min={0}
                      max={40}
                      step={1}
                      value={lgt.intensity}
                      onChange={(e) =>
                        onUpdateLighting({
                          interiorLights: scene.lighting.interiorLights.map((item) =>
                            item.id === lgt.id ? { ...item, intensity: Number(e.target.value) } : item
                          ),
                        })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>
                  <label className="block text-[10px] text-[#8F98A8]">
                    Color Temp ({lgt.colorTemperature} K)
                    <input
                      type="range"
                      min={2200}
                      max={6500}
                      step={100}
                      value={lgt.colorTemperature}
                      onChange={(e) =>
                        onUpdateLighting({
                          interiorLights: scene.lighting.interiorLights.map((item) =>
                            item.id === lgt.id
                              ? { ...item, colorTemperature: Number(e.target.value) }
                              : item
                          ),
                        })
                      }
                      className="bw-slider mt-1"
                    />
                  </label>
                </div>
              ))}
            </section>

            {/* Camera Controls */}
            <section className="space-y-3 pt-3 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <h3 className="text-[12px] font-semibold text-white flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#D9AD62]" />
                  <span>Architectural Camera</span>
                </h3>
                <button
                  type="button"
                  onClick={onSaveCameraPreset}
                  className="text-[11px] text-[#D9AD62] hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Save View</span>
                </button>
              </div>
              <label className="block text-[11px] text-[#9AA4B4]">
                <div className="flex justify-between">
                  <span>Focal Length</span>
                  <span className="font-mono-tabular text-white">{scene.camera.focalLength.toFixed(0)} mm</span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={70}
                  step={1}
                  value={scene.camera.focalLength}
                  onChange={(e) => onUpdateCameraFocal(Number(e.target.value))}
                  className="bw-slider mt-1"
                />
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {scene.cameraPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyCameraPreset(preset)}
                    className="px-2 py-1.5 bg-[#171C26] hover:bg-[#222938] border border-white/[0.08] text-[11px] text-[#D5DCE6] text-left truncate cursor-pointer"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}
