import {
  Box,
  ChevronDown,
  ChevronUp,
  Eye,
  Footprints,
  Grid,
  HelpCircle,
  Magnet,
  Map as MapIcon,
  Maximize,
  Maximize2,
  Minimize,
  MousePointer2,
  Move,
  PenTool,
  Redo2,
  RotateCw,
  Ruler,
  Save,
  Scan,
  SplitSquareHorizontal,
  Undo2,
} from 'lucide-react';
import type { TransformMode, ViewportViewMode } from '../engine/BuildWiseViewport.ts';
import type { CameraPreset } from '../types/scene.ts';

interface BottomToolbarProps {
  transformMode: TransformMode;
  onTransformMode: (mode: TransformMode) => void;
  viewMode: ViewportViewMode;
  onToggleViewMode: () => void;
  wallDrawActive: boolean;
  onToggleWallDraw: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showDimensions: boolean;
  onToggleDimensions: () => void;
  measureActive: boolean;
  onToggleMeasure: () => void;
  snapEnabled: boolean;
  onToggleSnap: () => void;
  walkthroughMode: boolean;
  onToggleWalkthrough: () => void;
  allCeilingsVisible: boolean;
  onToggleCeilings: () => void;
  onFitAllRooms: () => void;
  cameraPresets: CameraPreset[];
  onApplyCamera: (preset: CameraPreset) => void;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  hasBeforeSnapshot: boolean;
  onCompare: () => void;
  onOpenGuide: () => void;
  hudHidden: boolean;
  onToggleHud: () => void;
}

export function BottomToolbar({
  transformMode,
  onTransformMode,
  viewMode,
  onToggleViewMode,
  wallDrawActive,
  onToggleWallDraw,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  showGrid,
  onToggleGrid,
  showDimensions,
  onToggleDimensions,
  measureActive,
  onToggleMeasure,
  snapEnabled,
  onToggleSnap,
  walkthroughMode,
  onToggleWalkthrough,
  allCeilingsVisible,
  onToggleCeilings,
  onFitAllRooms,
  cameraPresets,
  onApplyCamera,
  dirty,
  saving,
  onSave,
  isFullscreen,
  onToggleFullscreen,
  hasBeforeSnapshot,
  onCompare,
  onOpenGuide,
  hudHidden,
  onToggleHud,
}: BottomToolbarProps) {
  const toolBtn = (active: boolean) =>
    `h-8 px-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
      active
        ? 'bg-[#C9A36A] text-[#0B0D11]'
        : 'text-[#B4BCC9] hover:text-white hover:bg-white/[0.06]'
    }`;

  return (
    <div className="hud absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center w-max max-w-[96%]">
      {/* Collapsible Cinema Mode Tab */}
      <button
        type="button"
        onClick={onToggleHud}
        className="px-3 py-0.5 bg-[#0D1015]/95 border border-b-0 border-white/[0.1] text-[10px] tracking-[0.04em] uppercase text-[#8D96A5] hover:text-white flex items-center gap-1 whitespace-nowrap cursor-pointer"
        title="Toggle controls (H)"
      >
        {hudHidden ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        <span>{hudHidden ? 'Show Studio' : 'Hide HUD'}</span>
      </button>

      {!hudHidden && (
        <div className="bg-[#0D1015]/96 border border-white/[0.1] px-2 py-1.5 flex flex-wrap justify-center items-center gap-1 max-w-full shadow-[0_14px_38px_rgba(0,0,0,0.42)]">
          {/* Transform tools */}
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/[0.07]">
            <button
              type="button"
              onClick={() => onTransformMode('select')}
              className={toolBtn(transformMode === 'select')}
              title="Select (V)"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onTransformMode('translate')}
              className={toolBtn(transformMode === 'translate')}
              title="Move (G)"
            >
              <Move className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onTransformMode('rotate')}
              className={toolBtn(transformMode === 'rotate')}
              title="Rotate (R)"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onTransformMode('scale')}
              className={toolBtn(transformMode === 'scale')}
              title="Resize / Scale (S)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 px-1.5 border-r border-white/[0.07]">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className="h-8 w-8 flex items-center justify-center text-[#B4BCC9] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              className="h-8 w-8 flex items-center justify-center text-[#B4BCC9] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              title="Redo (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Drafting & View Mode */}
          <div className="flex items-center gap-0.5 px-1.5 border-r border-white/[0.07]">
            <button
              type="button"
              onClick={onToggleWallDraw}
              className={toolBtn(wallDrawActive)}
              title="Draw Walls Freely (W) · Click/Tap points with Vertex & Grid Snap"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Draw Wall</span>
            </button>
            <button
              type="button"
              onClick={onToggleViewMode}
              className={toolBtn(viewMode === '2d')}
              title="Toggle 2D Architectural Plan / 3D View (P)"
            >
              {viewMode === '2d' ? <Box className="w-3.5 h-3.5" /> : <MapIcon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{viewMode === '2d' ? '3D' : '2D Plan'}</span>
            </button>
          </div>

          {/* View Aids */}
          <div className="flex flex-wrap justify-center items-center gap-0.5 px-1.5 border-r border-white/[0.07]">
            <button
              type="button"
              onClick={onFitAllRooms}
              className={toolBtn(false)}
              title="Fit All Rooms & Plot (F)"
            >
              <Scan className="w-3.5 h-3.5 text-[#D9B982]" />
              <span className="hidden sm:inline">Fit All</span>
            </button>
            <button type="button" onClick={onToggleGrid} className={toolBtn(showGrid)} title="Toggle Drafting Grid">
              <Grid className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onToggleSnap} className={toolBtn(snapEnabled)} title="Snap to Grid / Vertices / 15°">
              <Magnet className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onToggleMeasure} className={toolBtn(measureActive)} title="Measure Distance Between 2 Points">
              <Ruler className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onToggleDimensions} className={toolBtn(showDimensions)} title="Room & Wall Dimensions">
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Labels</span>
            </button>
            <button
              type="button"
              onClick={onToggleCeilings}
              className={toolBtn(allCeilingsVisible)}
              title="Toggle Room Ceilings"
            >
              <span>Ceiling</span>
            </button>
            <button
              type="button"
              onClick={onToggleWalkthrough}
              className={toolBtn(walkthroughMode)}
              title="First-Person Walkthrough (Arrow Keys / WASD)"
            >
              <Footprints className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Walk</span>
            </button>
            <button
              type="button"
              onClick={onCompare}
              className={toolBtn(hasBeforeSnapshot)}
              title={
                hasBeforeSnapshot
                  ? 'Compare saved Before snapshot vs current design'
                  : 'Save Before snapshot to compare changes later'
              }
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{hasBeforeSnapshot ? 'Compare' : 'Before'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenGuide}
              className={toolBtn(false)}
              title="Quick Guide & Shortcuts (?)"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#D9B982]" />
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              className={toolBtn(isFullscreen)}
              title="Toggle Fullscreen Editor"
            >
              {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Camera Presets */}
          <div className="hidden xl:flex items-center gap-0.5 px-1.5 border-r border-white/[0.07]">
            {cameraPresets.slice(0, 3).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyCamera(preset)}
                className="h-8 px-2 text-[11px] font-medium text-[#8F98A8] hover:text-white hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
              >
                {preset.name.replace('Architectural ', '').replace(' View', '')}
              </button>
            ))}
          </div>

          {/* Save */}
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className={`h-8 px-3 ml-0.5 flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              dirty
                ? 'bg-white/[0.12] text-white hover:bg-white/[0.18]'
                : 'text-[#8891A1] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving' : dirty ? 'Save*' : 'Saved'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
