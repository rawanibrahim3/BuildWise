import { HouseTools } from './components/HouseTools.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import { TopNav, type WorkspaceView } from './components/TopNav.tsx';
import { Viewport3D, type Viewport3DHandle } from './components/Viewport3D.tsx';
import { LeftSidebar } from './components/LeftSidebar.tsx';
import { RightInspector } from './components/RightInspector.tsx';
import { BottomToolbar } from './components/BottomToolbar.tsx';
import { AssetDashboard } from './components/AssetDashboard.tsx';
import { ProjectsManager } from './components/ProjectsManager.tsx';
import { RenderStudio } from './components/RenderStudio.tsx';
import { QuickGuideModal } from './components/QuickGuideModal.tsx';
import { CompareOverlay } from './components/CompareOverlay.tsx';
import { AgentPanel } from './agent/AgentPanel.tsx';
import { ModeChooser } from './agent/ModeChooser.tsx';
import { useAgentRunner } from './agent/useAgentRunner.ts';
import { buildPlan, type AgentSpec, type AgentStep } from './agent/buildPlan.ts';
import { useSceneStore } from './store/useSceneStore.ts';
import { cloneMaterial, FURNITURE_CATALOG, type FurnitureCatalogItem } from './data/catalog.ts';
import {
  clampGardenToPlot,
  clampPointToPlot,
  clampRoomToPlot,
  computePlotAreaStats,
  createRoomWalls,
  createSmartHomeTemplate,
  DEFAULT_FLOOR_ID,
  getGardenMaterialForStyle,
  getPlotBounds,
  getSceneFloors,
  SLAB_THICKNESS,
  type SmartHomeTemplateId,
} from './data/defaultScene.ts';
import type { SelectionTarget, TransformMode, ViewportViewMode } from './engine/BuildWiseViewport.ts';
import type {
  DoorStyle,
  FloorLevel,
  FloorViewMode,
  GardenSurfaceStyle,
  GardenZoneEntity,
  ImportedAssetRecord,
  PBRMaterialConfig,
  PlotBounds,
  ProjectSummary,
  RoomEntity,
  SceneObjectEntity,
  WindowStyle,
} from './types/scene.ts';

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function recomputeElevations(floors: FloorLevel[]): FloorLevel[] {
  const sorted = [...floors].sort((a, b) => a.index - b.index);
  let y = 0;
  return sorted.map((fl, i) => {
    const next = { ...fl, index: i, elevation: Number(y.toFixed(3)) };
    y += fl.height + SLAB_THICKNESS;
    return next;
  });
}

export default function App() {
  const {
    scene,
    commitScene,
    loadScene,
    undo,
    redo,
    canUndo,
    canRedo,
    dirty,
    saving,
    saveProject,
    toast,
    showToast,
  } = useSceneStore();

  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const clipboardRef = useRef<SceneObjectEntity | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('studio');
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [viewMode, setViewMode] = useState<ViewportViewMode>('3d');
  const [wallDrawActive, setWallDrawActive] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [measureActive, setMeasureActive] = useState(false);
  const [walkthroughMode, setWalkthroughMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [beforeSnapshot, setBeforeSnapshot] = useState<string | null>(null);
  const [afterSnapshot, setAfterSnapshot] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [hudHidden, setHudHidden] = useState(() => window.innerWidth < 640);

  // Multi-floor navigation state
  const [activeFloorId, setActiveFloorId] = useState<string>(DEFAULT_FLOOR_ID);
  const [floorViewMode, setFloorViewMode] = useState<FloorViewMode>('all');

  // Collapsible rails — open left cleanly on desktop, keep right closed initially so the 3D scene breathes
  const [leftOpen, setLeftOpen] = useState(() => window.innerWidth >= 1024);
  const [rightOpen, setRightOpen] = useState(false);
  const [inspectorTabReq, setInspectorTabReq] = useState<
    { tab: 'props' | 'materials' | 'lighting'; token: number } | undefined
  >(undefined);

  // Server-backed collections
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [assets, setAssets] = useState<ImportedAssetRecord[]>([]);

  const refreshProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects');
      if (res.ok) {
        const data = await res.json();
        setProjects(data.projects || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshAssets = useCallback(async () => {
    try {
      const res = await fetch('/api/assets');
      if (res.ok) {
        const data = await res.json();
        setAssets(data.assets || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshProjects();
    refreshAssets();
  }, [refreshProjects, refreshAssets]);

  // Keep activeFloorId valid when switching projects or deleting floors
  useEffect(() => {
    const floors = getSceneFloors(scene);
    if (!floors.some((f) => f.id === activeFloorId)) {
      setActiveFloorId(floors[0]?.id ?? DEFAULT_FLOOR_ID);
    }
  }, [scene, activeFloorId]);

  // Sync browser fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => setIsFullscreen(false));
      setIsFullscreen(false);
    } else {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        el.requestFullscreen()
          .then(() => setIsFullscreen(true))
          .catch(() => {
            // Fallback inside restricted iframe: expand editor viewport cleanly by collapsing rails
            setIsFullscreen((prev) => {
              const next = !prev;
              setLeftOpen(!next);
              setRightOpen(!next);
              return next;
            });
          });
      } else {
        setIsFullscreen((prev) => {
          const next = !prev;
          setLeftOpen(!next);
          setRightOpen(!next);
          return next;
        });
      }
    }
  }, []);

  const handleWallDrawn = useCallback(
    (start: { x: number; z: number }, end: { x: number; z: number }) => {
      const plot = getPlotBounds(scene);
      const safeStart = clampPointToPlot(plot, start.x, start.z, 0.12, 0.12);
      const safeEnd = clampPointToPlot(plot, end.x, end.z, 0.12, 0.12);
      const len = Math.hypot(safeEnd.x - safeStart.x, safeEnd.z - safeStart.z);
      if (len < 0.35) return;
      const newWallId = uid('wall');
      commitScene((prev) => {
        const floors = getSceneFloors(prev);
        const activeFl = floors.find((f) => f.id === activeFloorId) ?? floors[0];
        return {
          ...prev,
          walls: [
            ...prev.walls,
            {
              id: newWallId,
              name: `Drawn Wall ${prev.walls.length + 1}`,
              floorId: activeFloorId,
              start: { x: safeStart.x, z: safeStart.z },
              end: { x: safeEnd.x, z: safeEnd.z },
              height: activeFl?.height ?? 2.9,
              thickness: 0.18,
              isPartition: true,
              material: cloneMaterial('mat_plaster_warm_white'),
              openings: [],
            },
          ],
        };
      });
      const floorLabel = getSceneFloors(scene).find((f) => f.id === activeFloorId)?.name ?? 'active floor';
      showToast(
        safeStart.clamped || safeEnd.clamped
          ? `Wall added on ${floorLabel} (${len.toFixed(2)} m) — kept inside land boundary.`
          : `Wall added on ${floorLabel} (${len.toFixed(2)} m).`
      );
    },
    [scene, activeFloorId, commitScene, showToast]
  );

  // AI agent mode: the user picks who designs, then watches the agent step by step
  const [designMode, setDesignMode] = useState<'choose' | 'manual' | 'agent'>('choose');
  const sceneBeforeAgentRef = useRef(scene);

  const handleAgentStep = useCallback((step: AgentStep) => {
    setActiveFloorId(step.floorId);
    setSelection(step.selection);
    setTimeout(() => viewportRef.current?.fitAllRooms(true), 80);
  }, []);
  const agent = useAgentRunner({ commitScene, onStep: handleAgentStep });

  const handleAgentBuild = (spec: AgentSpec, onSkipped: (items: string[]) => void) => {
    const plan = buildPlan(spec, scene);
    if ('error' in plan) return plan.error;
    // keep the original design as the restore point across follow-up requests
    if (agent.status === 'idle') sceneBeforeAgentRef.current = scene;
    setActiveView('studio');
    setViewMode('3d');
    setFloorViewMode('all');
    setWalkthroughMode(false);
    onSkipped(plan.skipped);
    agent.start(plan.steps);
    return null;
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveProject();
        return;
      }
      if (activeView !== 'studio') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (selection?.type === 'object') {
          const target = scene.objects.find((o) => o.id === selection.id);
          if (target) {
            clipboardRef.current = structuredClone(target);
            showToast(`Copied "${target.name}"`);
          }
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        const clip = clipboardRef.current;
        if (clip) {
          const plot = getPlotBounds(scene);
          const pos = clampPointToPlot(plot, clip.position.x + 0.65, clip.position.z + 0.35, 0.35, 0.35);
          const newId = uid('obj');
          const pasted: SceneObjectEntity = {
            ...structuredClone(clip),
            id: newId,
            name: `${clip.name} Copy`,
            floorId: activeFloorId,
            locked: false,
            hidden: false,
            position: { ...clip.position, x: pos.x, z: pos.z },
          };
          clipboardRef.current = pasted;
          commitScene((prev) => ({ ...prev, objects: [...prev.objects, pasted] }));
          setSelection({ type: 'object', id: newId });
          showToast(`Pasted "${clip.name}"`);
        }
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'v':
          setWallDrawActive(false);
          setTransformMode('select');
          break;
        case 'g':
          setWallDrawActive(false);
          setTransformMode('translate');
          break;
        case 'r':
          setWallDrawActive(false);
          setTransformMode('rotate');
          break;
        case 's':
          if (!walkthroughMode) {
            setWallDrawActive(false);
            setTransformMode('scale');
          }
          break;
        case 'w':
          if (!walkthroughMode) {
            setMeasureActive(false);
            setWallDrawActive((prev) => !prev);
          }
          break;
        case 'p':
          setViewMode((prev) => (prev === '3d' ? '2d' : '3d'));
          break;
        case 'f':
          viewportRef.current?.fitAllRooms(true);
          break;
        case 'h':
          setHudHidden((prev) => !prev);
          break;
        case 'escape':
          setSelection(null);
          setMeasureActive(false);
          setWallDrawActive(false);
          setWalkthroughMode(false);
          break;
        case 'delete':
        case 'backspace':
          if (selection?.type === 'object') {
            const target = scene.objects.find((o) => o.id === selection.id);
            if (target?.locked) {
              showToast('Object is locked — unlock it first to delete.', 'error');
              return;
            }
            commitScene((prev) => ({
              ...prev,
              objects: prev.objects.filter((o) => o.id !== selection.id),
            }));
            setSelection(null);
          } else if (selection?.type === 'wall') {
            commitScene((prev) => ({
              ...prev,
              walls: prev.walls.filter((w) => w.id !== selection.id),
            }));
            setSelection(null);
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, activeFloorId, scene, selection, walkthroughMode, undo, redo, saveProject, commitScene, showToast]);

  // Multi-Floor actions
  const handleAddFloor = useCallback(
    (mode: 'duplicate' | 'blank') => {
      const currentFloors = getSceneFloors(scene);
      const topFloor = currentFloors[currentFloors.length - 1];
      const nextIndex = currentFloors.length;
      const newFloorId = uid('floor');
      const newFloorName =
        nextIndex === 1 ? 'First Floor' : nextIndex === 2 ? 'Second Floor' : `Level ${nextIndex}`;
      const newHeight = topFloor?.height ?? 3.0;
      const newElevation = Number(
        ((topFloor?.elevation ?? 0) + (topFloor?.height ?? 3.0) + SLAB_THICKNESS).toFixed(3)
      );

      commitScene((prev) => {
        const baseFloors = getSceneFloors(prev);
        const newFloor: FloorLevel = {
          id: newFloorId,
          name: newFloorName,
          index: nextIndex,
          elevation: newElevation,
          height: newHeight,
        };

        if (mode === 'duplicate') {
          const sourceFloorId = activeFloorId;
          const roomIdMap = new Map<string, string>();
          const wallIdMap = new Map<string, string>();

          const srcRooms = prev.rooms.filter(
            (r) => (r.floorId ?? baseFloors[0].id) === sourceFloorId
          );
          const srcWalls = prev.walls.filter(
            (w) => (w.floorId ?? baseFloors[0].id) === sourceFloorId
          );
          const srcCols = prev.columns.filter(
            (c) => (c.floorId ?? baseFloors[0].id) === sourceFloorId
          );
          const srcObjs = prev.objects.filter(
            (o) => (o.floorId ?? baseFloors[0].id) === sourceFloorId
          );

          srcRooms.forEach((r) => roomIdMap.set(r.id, uid('room')));
          srcWalls.forEach((w) => wallIdMap.set(w.id, uid('wall')));

          const clonedWalls = srcWalls.map((w) => {
            const newWallId = wallIdMap.get(w.id)!;
            return {
              ...structuredClone(w),
              id: newWallId,
              floorId: newFloorId,
              roomId: w.roomId ? roomIdMap.get(w.roomId) : undefined,
              openings: w.openings.map((op) => ({
                ...structuredClone(op),
                id: uid('open'),
                wallId: newWallId,
              })),
            };
          });

          const clonedRooms = srcRooms.map((r) => ({
            ...structuredClone(r),
            id: roomIdMap.get(r.id)!,
            floorId: newFloorId,
            wallIds: r.wallIds.map((wid) => wallIdMap.get(wid) ?? wid),
          }));

          const clonedCols = srcCols.map((c) => ({
            ...structuredClone(c),
            id: uid('col'),
            floorId: newFloorId,
          }));

          const clonedObjs = srcObjs.map((o) => ({
            ...structuredClone(o),
            id: uid('obj'),
            floorId: newFloorId,
          }));

          return {
            ...prev,
            floors: [...baseFloors, newFloor],
            rooms: [...prev.rooms, ...clonedRooms],
            walls: [...prev.walls, ...clonedWalls],
            columns: [...prev.columns, ...clonedCols],
            objects: [
              ...prev.objects,
              ...clonedObjs,
              // Auto-attach a cantilevered glass balcony when adding an upper floor
              {
                id: uid('obj'),
                name: `${newFloorName} Glass Balcony`,
                floorId: newFloorId,
                category: 'architecture',
                sourceType: 'procedural',
                modelKey: 'arch_balcony_glass',
                position: { x: -1.8, y: 0, z: 3.35 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                baseDimensions: { width: 4.6, depth: 1.6, height: 1.22 },
                primaryMaterial: cloneMaterial('mat_garden_pavers'),
                secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
                accentMaterial: cloneMaterial('mat_glass_clear'),
              },
            ],
          };
        }

        // Blank floor: create a clean starter room strictly within plot bounds
        const plot = getPlotBounds(prev);
        const blankLen = Math.min(8.0, plot.width - 1.2);
        const blankWid = Math.min(5.2, plot.depth - 1.2);
        const blankRoomId = uid('room');
        const blankWalls = createRoomWalls({
          id: blankRoomId,
          name: `${newFloorName} Suite`,
          floorId: newFloorId,
          centerX: 0,
          centerZ: 0,
          length: blankLen,
          width: blankWid,
          wallHeight: newHeight,
          wallThickness: 0.2,
        });
        blankWalls[0].openings.push({
          id: uid('open'),
          wallId: blankWalls[0].id,
          type: 'window',
          style: 'panoramic_fixed',
          offset: blankLen / 2,
          width: Math.min(3.2, blankLen * 0.45),
          height: 2.1,
          sillHeight: 0.4,
          frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
          panelMaterial: cloneMaterial('mat_glass_clear'),
          label: 'Upper Panoramic Window',
        });

        return {
          ...prev,
          floors: [...baseFloors, newFloor],
          rooms: [
            ...prev.rooms,
            {
              id: blankRoomId,
              name: `${newFloorName} Suite`,
              floorId: newFloorId,
              centerX: 0,
              centerZ: 0,
              length: blankLen,
              width: blankWid,
              wallHeight: newHeight,
              wallThickness: 0.2,
              floorMaterial: cloneMaterial('mat_wood_european_oak'),
              ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
              showCeiling: false,
              wallIds: blankWalls.map((w) => w.id),
            },
          ],
          walls: [...prev.walls, ...blankWalls],
          objects: [
            ...prev.objects,
            {
              id: uid('obj'),
              name: `${newFloorName} Glass Balcony`,
              floorId: newFloorId,
              category: 'architecture',
              sourceType: 'procedural',
              modelKey: 'arch_balcony_glass',
              position: { x: 0, y: 0, z: blankWid / 2 + 0.8 },
              rotation: { x: 0, y: 0, z: 0 },
              scale: { x: 1, y: 1, z: 1 },
              baseDimensions: { width: 4.6, depth: 1.6, height: 1.22 },
              primaryMaterial: cloneMaterial('mat_garden_pavers'),
              secondaryMaterial: cloneMaterial('mat_metal_blackened_steel'),
              accentMaterial: cloneMaterial('mat_glass_clear'),
            },
          ],
        };
      });

      setActiveFloorId(newFloorId);
      setFloorViewMode('all');
      setSelection(null);
      setTimeout(() => viewportRef.current?.fitAllRooms(true), 60);
      showToast(`Added ${newFloorName} above at ${newElevation.toFixed(2)} m.`);
    },
    [scene, activeFloorId, commitScene, showToast]
  );

  const handleDeleteFloor = useCallback(
    (floorId: string) => {
      const floors = getSceneFloors(scene);
      const target = floors.find((f) => f.id === floorId);
      if (!target || target.index === 0) return;

      commitScene((prev) => {
        const remainingFloors = recomputeElevations(
          getSceneFloors(prev).filter((f) => f.id !== floorId)
        );
        return {
          ...prev,
          floors: remainingFloors,
          rooms: prev.rooms.filter((r) => r.floorId !== floorId),
          walls: prev.walls.filter((w) => w.floorId !== floorId),
          columns: prev.columns.filter((c) => c.floorId !== floorId),
          objects: prev.objects.filter((o) => o.floorId !== floorId),
        };
      });
      setActiveFloorId(floors[0].id);
      setSelection(null);
      setTimeout(() => viewportRef.current?.fitAllRooms(true), 60);
      showToast(`Removed ${target.name}.`);
    },
    [scene, commitScene, showToast]
  );

  const handleUpdateFloorHeight = useCallback(
    (floorId: string, height: number) => {
      commitScene((prev) => {
        const updated = recomputeElevations(
          getSceneFloors(prev).map((f) => (f.id === floorId ? { ...f, height } : f))
        );
        return {
          ...prev,
          floors: updated,
          rooms: prev.rooms.map((r) =>
            (r.floorId ?? updated[0].id) === floorId ? { ...r, wallHeight: height } : r
          ),
          walls: prev.walls.map((w) =>
            (w.floorId ?? updated[0].id) === floorId ? { ...w, height } : w
          ),
        };
      });
    },
    [commitScene]
  );

  const handleUpdatePlotBounds = useCallback(
    (plot: PlotBounds) => {
      commitScene((prev) => ({
        ...prev,
        plotBounds: plot,
        rooms: prev.rooms.map((r) => {
          const c = clampRoomToPlot(plot, r.centerX, r.centerZ, r.length, r.width);
          return {
            ...r,
            centerX: c.centerX,
            centerZ: c.centerZ,
            length: c.length,
            width: c.width,
          };
        }),
        gardens: (prev.gardens ?? []).map((g) => {
          const c = clampGardenToPlot(plot, g.centerX, g.centerZ, g.length, g.width);
          return {
            ...g,
            centerX: c.centerX,
            centerZ: c.centerZ,
            length: c.length,
            width: c.width,
          };
        }),
        objects: prev.objects.map((o) => {
          const c = clampPointToPlot(plot, o.position.x, o.position.z, 0.35, 0.35);
          return { ...o, position: { ...o.position, x: c.x, z: c.z } };
        }),
      }));
      setTimeout(() => viewportRef.current?.fitAllRooms(true), 60);
    },
    [commitScene]
  );

  const handleAddGarden = useCallback(
    (params: {
      name: string;
      length: number;
      width: number;
      surfaceStyle: GardenSurfaceStyle;
      hasHedgeBorder: boolean;
      hasPathway: boolean;
      hasPool: boolean;
    }) => {
      const plot = getPlotBounds(scene);
      const areaStats = computePlotAreaStats(scene);
      const requestedArea = params.length * params.width;
      if (requestedArea > areaStats.remainingArea + 0.5) {
        showToast(
          `Not enough land area left: ${areaStats.remainingArea.toFixed(0)} m² free (need ${requestedArea.toFixed(0)} m²). Reduce garden size or expand Total Land Area.`,
          'error'
        );
        return;
      }
      const existingGardens = scene.gardens ?? [];
      // Place neatly along the open front zone inside the plot bounds
      const targetZ = existingGardens.length === 0 ? plot.depth / 2 - params.width / 2 - 0.35 : -plot.depth / 2 + params.width / 2 + 0.35;
      const clamped = clampGardenToPlot(plot, 0, targetZ, params.length, params.width);
      const id = uid('garden');
      const newGarden: GardenZoneEntity = {
        id,
        name: params.name,
        centerX: clamped.centerX,
        centerZ: clamped.centerZ,
        length: clamped.length,
        width: clamped.width,
        surfaceStyle: params.surfaceStyle,
        surfaceMaterial: getGardenMaterialForStyle(params.surfaceStyle),
        hasHedgeBorder: params.hasHedgeBorder,
        hasPathway: params.hasPathway,
        hasPool: params.hasPool,
      };
      commitScene((prev) => ({
        ...prev,
        gardens: [...(prev.gardens ?? []), newGarden],
      }));
      setSelection({ type: 'garden', id });
      setTimeout(() => viewportRef.current?.fitAllRooms(true), 60);
      showToast(
        `Added "${params.name}" (${(clamped.length * clamped.width).toFixed(0)} m²)${params.hasPool ? ' with swimming pool' : ''}.`
      );
    },
    [scene, commitScene, showToast]
  );

  const handleUpdateGarden = useCallback(
    (id: string, patch: Partial<GardenZoneEntity>) => {
      commitScene((prev) => {
        const plot = getPlotBounds(prev);
        return {
          ...prev,
          gardens: (prev.gardens ?? []).map((g) => {
            if (g.id !== id) return g;
            const merged = { ...g, ...patch };
            const clamped = clampGardenToPlot(
              plot,
              merged.centerX,
              merged.centerZ,
              merged.length,
              merged.width
            );
            return {
              ...merged,
              centerX: clamped.centerX,
              centerZ: clamped.centerZ,
              length: clamped.length,
              width: clamped.width,
            };
          }),
        };
      });
    },
    [commitScene]
  );

  const handleDeleteGarden = useCallback(
    (gardenId: string) => {
      commitScene((prev) => ({
        ...prev,
        gardens: (prev.gardens ?? []).filter((g) => g.id !== gardenId),
      }));
      setSelection(null);
      showToast('Garden zone removed.');
    },
    [commitScene, showToast]
  );

  const handleApplyHomeTemplate = useCallback(
    (preset: SmartHomeTemplateId) => {
      const nextScene = createSmartHomeTemplate(preset);
      loadScene(nextScene);
      setActiveFloorId(nextScene.floors?.[0]?.id ?? DEFAULT_FLOOR_ID);
      setFloorViewMode('all');
      setSelection(null);
      setTimeout(() => viewportRef.current?.fitAllRooms(true), 60);
      showToast(`Loaded "${nextScene.projectName}" ready-made layout.`);
    },
    [loadScene, showToast]
  );

  const handleEnterRoom = useCallback(
    (room: RoomEntity) => {
      const floors = getSceneFloors(scene);
      setActiveFloorId(room.floorId ?? floors[0]?.id ?? DEFAULT_FLOOR_ID);
      setWalkthroughMode(true);
      setTimeout(() => viewportRef.current?.enterRoom(room), 40);
      showToast(`Inside "${room.name}" — glide smoothly with Arrow keys or WASD.`);
    },
    [scene, showToast]
  );

  // Scene mutations strictly clamped inside plot bounds
  const handleAddRoom = useCallback(
    (params: {
      name: string;
      length: number;
      width: number;
      wallHeight: number;
      wallThickness: number;
      centerX: number;
      centerZ: number;
    }) => {
      const plot = getPlotBounds(scene);
      const floors = getSceneFloors(scene);
      const groundFloorId = floors[0]?.id ?? DEFAULT_FLOOR_ID;
      const targetFloor = floors.find((f) => f.id === activeFloorId) ?? floors[0];
      const isGroundFloor = (targetFloor?.id ?? groundFloorId) === groundFloorId;
      const clamped = clampRoomToPlot(
        plot,
        params.centerX,
        params.centerZ,
        params.length,
        params.width
      );
      const areaStats = computePlotAreaStats(scene);
      const roomArea = clamped.length * clamped.width;
      if (isGroundFloor && roomArea > areaStats.remainingArea + 0.5) {
        showToast(
          `Exceeds Total Land Area: only ${areaStats.remainingArea.toFixed(0)} m² free on Ground Floor (room needs ${roomArea.toFixed(0)} m²). Shrink room, place on an upper floor, or increase Land Area.`,
          'error'
        );
        return;
      }
      const roomId = uid('room');
      const newWalls = createRoomWalls({
        id: roomId,
        name: params.name,
        floorId: activeFloorId,
        centerX: clamped.centerX,
        centerZ: clamped.centerZ,
        length: clamped.length,
        width: clamped.width,
        wallHeight: params.wallHeight,
        wallThickness: params.wallThickness,
      });
      newWalls[3].openings.push({
        id: uid('open'),
        wallId: newWalls[3].id,
        type: 'door',
        style: 'single_panel',
        offset: clamped.width / 2,
        width: 0.95,
        height: 2.2,
        sillHeight: 0,
        frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
        panelMaterial: cloneMaterial('mat_wood_walnut'),
        swingAngle: 18,
        label: 'Connecting Door',
      });
      newWalls[0].openings.push({
        id: uid('open'),
        wallId: newWalls[0].id,
        type: 'window',
        style: 'casement',
        offset: clamped.length / 2,
        width: Math.min(1.8, clamped.length * 0.45),
        height: 1.4,
        sillHeight: 0.9,
        frameMaterial: cloneMaterial('mat_metal_blackened_steel'),
        panelMaterial: cloneMaterial('mat_glass_clear'),
        label: 'Room Window',
      });
      commitScene((prev) => ({
        ...prev,
        rooms: [
          ...prev.rooms,
          {
            id: roomId,
            name: params.name,
            floorId: activeFloorId,
            centerX: clamped.centerX,
            centerZ: clamped.centerZ,
            length: clamped.length,
            width: clamped.width,
            wallHeight: params.wallHeight,
            wallThickness: params.wallThickness,
            floorMaterial: cloneMaterial('mat_wood_european_oak'),
            ceilingMaterial: cloneMaterial('mat_plaster_warm_white'),
            showCeiling: false,
            wallIds: newWalls.map((w) => w.id),
          },
        ],
        walls: [...prev.walls, ...newWalls],
      }));
      setSelection({ type: 'room', id: roomId });
      setTimeout(() => viewportRef.current?.fitAllRooms(true), 60);
      showToast(
        clamped.clamped
          ? `Added "${params.name}" to ${targetFloor?.name ?? 'floor'} (${clamped.length.toFixed(1)}×${clamped.width.toFixed(1)} m) clamped inside land boundary.`
          : `Added "${params.name}" to ${targetFloor?.name ?? 'floor'} (${clamped.length.toFixed(1)}×${clamped.width.toFixed(1)} m).`
      );
    },
    [scene, activeFloorId, commitScene, showToast]
  );

  const handleAddWall = useCallback(
    (params: {
      name: string;
      startX: number;
      startZ: number;
      endX: number;
      endZ: number;
      height: number;
      thickness: number;
      isPartition: boolean;
    }) => {
      const plot = getPlotBounds(scene);
      const s = clampPointToPlot(plot, params.startX, params.startZ, 0.1, 0.1);
      const e = clampPointToPlot(plot, params.endX, params.endZ, 0.1, 0.1);
      const id = uid('wall');
      commitScene((prev) => ({
        ...prev,
        walls: [
          ...prev.walls,
          {
            id,
            name: params.name,
            floorId: activeFloorId,
            start: { x: s.x, z: s.z },
            end: { x: e.x, z: e.z },
            height: params.height,
            thickness: params.thickness,
            isPartition: params.isPartition,
            material: cloneMaterial('mat_plaster_warm_white'),
            openings: [],
          },
        ],
      }));
      setSelection({ type: 'wall', id });
      showToast(`Added ${params.name}.`);
    },
    [scene, activeFloorId, commitScene, showToast]
  );

  const handleAddColumn = useCallback(
    (shape: 'circular' | 'rectangular') => {
      const id = uid('col');
      commitScene((prev) => ({
        ...prev,
        columns: [
          ...prev.columns,
          {
            id,
            name: shape === 'circular' ? 'Round Column' : 'Square Column',
            floorId: activeFloorId,
            shape,
            position: { x: 0, y: 0, z: 1.5 },
            width: 0.34,
            depth: 0.34,
            height: prev.rooms[0]?.wallHeight ?? 3.0,
            material: cloneMaterial('mat_stone_travertine'),
          },
        ],
      }));
      setSelection({ type: 'column', id });
      showToast(`Added ${shape} architectural column.`);
    },
    [activeFloorId, commitScene, showToast]
  );

  const handleAddOpening = useCallback(
    (
      wallId: string,
      type: 'door' | 'window',
      style: DoorStyle | WindowStyle,
      dims?: { width?: number; height?: number; sillHeight?: number }
    ) => {
      const openId = uid('open');
      commitScene((prev) => ({
        ...prev,
        walls: prev.walls.map((w) => {
          if (w.id !== wallId) return w;
          const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
          const count = w.openings.length;
          const rawWidth =
            dims?.width ??
            (type === 'door'
              ? style === 'double_french'
                ? Math.min(1.6, len * 0.45)
                : 0.96
              : style === 'panoramic_fixed'
                ? Math.min(2.4, len * 0.5)
                : 1.3);
          const width = Math.min(Math.max(0.5, len - 0.3), rawWidth);
          const rawHeight =
            dims?.height ??
            (type === 'door'
              ? Math.min(2.25, w.height - 0.25)
              : style === 'panoramic_fixed'
                ? Math.min(2.1, w.height - 0.55)
                : 1.3);
          const height = Math.min(w.height - 0.2, Math.max(0.5, rawHeight));
          const sillHeight =
            type === 'door'
              ? 0
              : Math.min(
                  Math.max(0, w.height - height - 0.1),
                  dims?.sillHeight ?? (style === 'panoramic_fixed' ? 0.35 : 0.9)
                );
          const offset = Math.min(
            len - width / 2 - 0.2,
            Math.max(width / 2 + 0.2, len * 0.5 + (count % 2 === 0 ? 0 : 0.9))
          );
          return {
            ...w,
            openings: [
              ...w.openings,
              {
                id: openId,
                wallId: w.id,
                type,
                style,
                offset: Number(offset.toFixed(2)),
                width: Number(width.toFixed(2)),
                height: Number(height.toFixed(2)),
                sillHeight: Number(sillHeight.toFixed(2)),
                frameMaterial: cloneMaterial(
                  style === 'frosted_glass' ? 'mat_metal_brass' : 'mat_metal_blackened_steel'
                ),
                panelMaterial: cloneMaterial(
                  style === 'frosted_glass'
                    ? 'mat_glass_frosted'
                    : type === 'window' || style === 'double_french' || style === 'glass_pivot'
                      ? 'mat_glass_clear'
                      : 'mat_wood_walnut'
                ),
                swingAngle: 16,
                label: type === 'door' ? 'New Door' : `Window (${style.replace(/_/g, ' ')})`,
              },
            ],
          };
        }),
      }));
      setSelection({ type: 'opening', id: openId, wallId });
      showToast(`Cut geometric ${type} opening into wall.`);
    },
    [commitScene, showToast]
  );

  const handleAddFurniture = useCallback(
    (item: FurnitureCatalogItem) => {
      const plot = getPlotBounds(scene);
      const isGardenItem = item.category === 'garden';
      const targetGarden = isGardenItem ? (scene.gardens ?? [])[0] : undefined;
      const room =
        scene.rooms.find((r) => (r.floorId ?? DEFAULT_FLOOR_ID) === activeFloorId) ??
        scene.rooms[0];

      let rawX: number;
      let rawZ: number;
      if (targetGarden) {
        rawX = targetGarden.centerX + (Math.random() - 0.5) * Math.max(0.6, targetGarden.length - 2.0);
        rawZ = targetGarden.centerZ + (Math.random() - 0.5) * Math.max(0.5, targetGarden.width - 1.4);
      } else {
        rawX = (room?.centerX ?? 0) + (Math.random() - 0.5) * 1.4;
        rawZ = (room?.centerZ ?? 0) + (Math.random() - 0.5) * 1.2;
      }

      const pos = clampPointToPlot(plot, rawX, rawZ, 0.35, 0.35);
      const targetFloorId = isGardenItem
        ? (getSceneFloors(scene)[0]?.id ?? DEFAULT_FLOOR_ID)
        : activeFloorId;
      const id = uid('obj');
      const newObj: SceneObjectEntity = {
        id,
        name: item.name,
        floorId: targetFloorId,
        category: item.category,
        sourceType: 'procedural',
        modelKey: item.key,
        position: {
          x: pos.x,
          y:
            item.key === 'ac_split_unit'
              ? 2.38
              : item.key === 'light_pendant_brass' || item.key === 'light_chandelier_rings'
                ? 2.15
                : item.key === 'light_wall_sconce'
                  ? 1.65
                  : item.key === 'decor_wall_art'
                    ? 1.55
                    : 0,
          z: pos.z,
        },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { ...item.dimensions },
        primaryMaterial: cloneMaterial(item.defaultPrimaryId),
        secondaryMaterial: cloneMaterial(item.defaultSecondaryId),
        accentMaterial: item.defaultAccentId ? cloneMaterial(item.defaultAccentId) : undefined,
      };
      commitScene((prev) => ({ ...prev, objects: [...prev.objects, newObj] }));
      setSelection({ type: 'object', id });
      setActiveView('studio');
      showToast(
        targetGarden
          ? `Placed ${item.name} in ${targetGarden.name}.`
          : `Placed ${item.name} in scene.`
      );
    },
    [scene, activeFloorId, commitScene, showToast]
  );

  const handleSwapObjectStyle = useCallback(
    (id: string, item: FurnitureCatalogItem) => {
      commitScene((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === id
            ? {
                ...o,
                name: item.name,
                modelKey: item.key,
                baseDimensions: { ...item.dimensions },
              }
            : o
        ),
      }));
      showToast(`Swapped style to ${item.name}.`);
    },
    [commitScene, showToast]
  );

  const handleApplyMaterialBulk = useCallback(
    (
      scope: 'all_walls' | 'all_floors' | 'same_category_objects',
      mat: PBRMaterialConfig,
      category?: string
    ) => {
      commitScene((prev) => {
        if (scope === 'all_walls') {
          return {
            ...prev,
            walls: prev.walls.map((w) => ({ ...w, material: { ...mat } })),
          };
        }
        if (scope === 'all_floors') {
          return {
            ...prev,
            rooms: prev.rooms.map((r) => ({ ...r, floorMaterial: { ...mat } })),
          };
        }
        return {
          ...prev,
          objects: prev.objects.map((o) =>
            o.category === category ? { ...o, primaryMaterial: { ...mat } } : o
          ),
        };
      });
      showToast(
        scope === 'all_walls'
          ? 'Applied finish to all walls.'
          : scope === 'all_floors'
            ? 'Applied finish to all floors.'
            : `Applied finish to all ${category} items.`
      );
    },
    [commitScene, showToast]
  );

  const handleAddImportedAsset = useCallback(
    (asset: ImportedAssetRecord) => {
      if (asset.format === 'procedural') {
        const match = FURNITURE_CATALOG.find((c) => c.key === asset.sourceId);
        if (match) handleAddFurniture(match);
        return;
      }
      if (!asset.filePath) {
        showToast('Upload the 3D file for this asset record before placing.', 'error');
        return;
      }
      const id = uid('obj');
      const sourceType =
        asset.format === 'obj'
          ? 'external_obj'
          : asset.format === 'fbx'
            ? 'external_fbx'
            : 'external_glb';
      const newObj: SceneObjectEntity = {
        id,
        name: asset.name,
        floorId: activeFloorId,
        category: asset.category,
        sourceType,
        externalAssetId: asset.id,
        externalModelUrl: asset.filePath,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        baseDimensions: { ...asset.dimensions },
        primaryMaterial: cloneMaterial('mat_plaster_warm_white'),
      };
      commitScene((prev) => ({ ...prev, objects: [...prev.objects, newObj] }));
      setSelection({ type: 'object', id });
      setActiveView('studio');
      showToast(`Placed imported asset "${asset.name}".`);
    },
    [activeFloorId, commitScene, handleAddFurniture, showToast]
  );

  const allCeilingsVisible = scene.rooms.length > 0 && scene.rooms.every((r) => r.showCeiling);
  const headerAreaStats = computePlotAreaStats(scene);

  return (
    <div className="w-screen h-screen flex flex-col overflow-hidden bg-[#0B0D11] text-[#EEF0F4]">
      <TopNav
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenRender={() => setActiveView('render')}
        projectName={scene.projectName}
        builtAreaSqm={headerAreaStats.builtArea}
        dirty={dirty}
      />

      <main className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Studio Workspace stays mounted so WebGL context & snapshots persist smoothly */}
        <div
          className={`flex-1 min-h-0 flex-col lg:flex-row relative overflow-hidden ${
            activeView === 'studio' ? 'flex' : 'hidden'
          } ${(leftOpen || rightOpen) && !hudHidden ? 'panel-open' : ''}`}
        >
          {/* Left collapsible rail */}
          {leftOpen && !hudHidden && designMode !== 'agent' && (
            <div className="z-20 order-last lg:order-none h-[55%] lg:h-full shrink-0 border-t border-white/[0.12] lg:border-0">
              <LeftSidebar
                scene={scene}
                activeFloorId={activeFloorId}
                onSelectFloor={setActiveFloorId}
                onAddFloor={handleAddFloor}
                onDeleteFloor={handleDeleteFloor}
                onUpdateFloorHeight={handleUpdateFloorHeight}
                onUpdatePlotBounds={handleUpdatePlotBounds}
                onEnterRoom={handleEnterRoom}
                importedAssets={assets}
                selection={selection}
                onSelect={setSelection}
                onAddRoom={handleAddRoom}
                onAddWall={handleAddWall}
                onAddColumn={handleAddColumn}
                onAddOpening={handleAddOpening}
                onAddFurniture={handleAddFurniture}
                onAddImportedAsset={handleAddImportedAsset}
                onDeleteRoom={(roomId) => {
                  commitScene((prev) => {
                    const rm = prev.rooms.find((r) => r.id === roomId);
                    const wallSet = new Set(rm?.wallIds || []);
                    return {
                      ...prev,
                      rooms: prev.rooms.filter((r) => r.id !== roomId),
                      walls: prev.walls.filter((w) => !wallSet.has(w.id)),
                    };
                  });
                  setSelection(null);
                }}
                onDeleteWall={(wallId) => {
                  commitScene((prev) => ({
                    ...prev,
                    walls: prev.walls.filter((w) => w.id !== wallId),
                  }));
                  setSelection(null);
                }}
                onAddGarden={handleAddGarden}
                onDeleteGarden={handleDeleteGarden}
                onApplyHomeTemplate={handleApplyHomeTemplate}
                onClose={() => setLeftOpen(false)}
              />
            </div>
          )}

          {/* Central 3D Viewport */}
          <div className="flex-1 min-w-0 min-h-0 lg:h-full relative">
            <Viewport3D
              ref={viewportRef}
              scene={scene}
              activeFloorId={activeFloorId}
              floorViewMode={floorViewMode}
              onSelectFloor={setActiveFloorId}
              onChangeFloorViewMode={setFloorViewMode}
              onAddFloor={handleAddFloor}
              selection={selection}
              transformMode={transformMode}
              viewMode={viewMode}
              wallDrawActive={wallDrawActive}
              snapEnabled={snapEnabled}
              showGrid={showGrid}
              showDimensions={showDimensions}
              measureActive={measureActive}
              walkthroughMode={walkthroughMode}
              onToggleWalkthrough={() => {
                setWallDrawActive(false);
                setViewMode('3d');
                setWalkthroughMode((v) => !v);
              }}
              hudHidden={hudHidden}
              rightPanelOpen={rightOpen}
              onSelect={setSelection}
              onWallDrawn={handleWallDrawn}
              onCancelWallDraw={() => setWallDrawActive(false)}
              onSwitchTo3D={() => setViewMode('3d')}
              onSetLightingPreset={(preset) =>
                commitScene((prev) => ({
                  ...prev,
                  lighting: { ...prev.lighting, preset },
                }))
              }
              onOpenMaterialsForSelection={() => {
                setRightOpen(true);
                setInspectorTabReq((prev) => ({
                  tab: 'materials',
                  token: (prev?.token ?? 0) + 1,
                }));
              }}
              onQuickUpdateObject={(id, patch) => {
                if (patch.hidden && selection?.type === 'object' && selection.id === id) {
                  setSelection(null);
                }
                commitScene((prev) => ({
                  ...prev,
                  objects: prev.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)),
                }));
              }}
              onQuickDuplicateObject={(id) => {
                const target = scene.objects.find((o) => o.id === id);
                if (!target) return;
                const plot = getPlotBounds(scene);
                const pos = clampPointToPlot(plot, target.position.x + 0.6, target.position.z, 0.35, 0.35);
                const newId = uid('obj');
                const copy: SceneObjectEntity = {
                  ...structuredClone(target),
                  id: newId,
                  name: `${target.name} Copy`,
                  locked: false,
                  hidden: false,
                  position: { ...target.position, x: pos.x, z: pos.z },
                };
                commitScene((prev) => ({ ...prev, objects: [...prev.objects, copy] }));
                setSelection({ type: 'object', id: newId });
                showToast(`Duplicated "${target.name}".`);
              }}
              onQuickDeleteObject={(id) => {
                const target = scene.objects.find((o) => o.id === id);
                if (target?.locked) {
                  showToast('Object is locked — unlock it first.', 'error');
                  return;
                }
                commitScene((prev) => ({
                  ...prev,
                  objects: prev.objects.filter((o) => o.id !== id),
                }));
                setSelection(null);
              }}
              onQuickDeleteWall={(id) => {
                commitScene((prev) => ({
                  ...prev,
                  walls: prev.walls.filter((w) => w.id !== id),
                }));
                setSelection(null);
              }}
              onToggleRoomCeiling={(id) => {
                commitScene((prev) => ({
                  ...prev,
                  rooms: prev.rooms.map((r) =>
                    r.id === id ? { ...r, showCeiling: !r.showCeiling } : r
                  ),
                }));
              }}
              onEnterRoomQuick={handleEnterRoom}
              onObjectTransform={(id, position, rotation, scale) => {
                commitScene((prev) => {
                  const plot = getPlotBounds(prev);
                  const clamped = clampPointToPlot(plot, position.x, position.z, 0.35, 0.35);
                  return {
                    ...prev,
                    objects: prev.objects.map((o) =>
                      o.id === id
                        ? { ...o, position: { ...position, x: clamped.x, z: clamped.z }, rotation, scale }
                        : o
                    ),
                  };
                });
              }}
            />

            {/* Minimal rail reopen buttons when collapsed */}
            {!leftOpen && !hudHidden && designMode !== 'agent' && (
              <button
                type="button"
                onClick={() => setLeftOpen(true)}
                className="hud absolute top-14 lg:top-auto lg:bottom-20 left-3 z-20 px-2.5 py-1.5 bg-[#0D1015]/95 border border-white/[0.12] text-xs text-[#D5DCE6] hover:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <PanelLeftOpen className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span>Build</span>
              </button>
            )}
            {!rightOpen && !hudHidden && (
              <button
                type="button"
                onClick={() => setRightOpen(true)}
                className="hud absolute top-3 right-3 z-20 px-2.5 py-1.5 bg-[#0D1015]/95 border border-white/[0.12] text-xs text-[#D5DCE6] hover:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <PanelRightOpen className="w-3.5 h-3.5 text-[#C9A36A]" />
                <span>Style</span>
              </button>
            )}

            <HouseTools viewport={viewportRef} />
            <BottomToolbar
              transformMode={transformMode}
              onTransformMode={(m) => {
                setWallDrawActive(false);
                setTransformMode(m);
              }}
              viewMode={viewMode}
              onToggleViewMode={() => setViewMode((v) => (v === '3d' ? '2d' : '3d'))}
              wallDrawActive={wallDrawActive}
              onToggleWallDraw={() => {
                setMeasureActive(false);
                setWallDrawActive((v) => !v);
              }}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={undo}
              onRedo={redo}
              showGrid={showGrid}
              onToggleGrid={() => setShowGrid((v) => !v)}
              showDimensions={showDimensions}
              onToggleDimensions={() => setShowDimensions((v) => !v)}
              measureActive={measureActive}
              onToggleMeasure={() => {
                setWallDrawActive(false);
                setMeasureActive((v) => !v);
              }}
              snapEnabled={snapEnabled}
              onToggleSnap={() => setSnapEnabled((v) => !v)}
              walkthroughMode={walkthroughMode}
              onToggleWalkthrough={() => {
                setWallDrawActive(false);
                setViewMode('3d');
                setWalkthroughMode((v) => !v);
              }}
              allCeilingsVisible={allCeilingsVisible}
              onToggleCeilings={() => {
                const next = !allCeilingsVisible;
                commitScene((prev) => ({
                  ...prev,
                  rooms: prev.rooms.map((r) => ({ ...r, showCeiling: next })),
                }));
              }}
              onFitAllRooms={() => {
                if (viewMode === '2d') setViewMode('3d');
                else viewportRef.current?.fitAllRooms(true);
              }}
              cameraPresets={scene.cameraPresets}
              onApplyCamera={(preset) => {
                setViewMode('3d');
                viewportRef.current?.applyCameraPreset(preset);
              }}
              dirty={dirty}
              saving={saving}
              onSave={saveProject}
              isFullscreen={isFullscreen}
              onToggleFullscreen={handleToggleFullscreen}
              hasBeforeSnapshot={Boolean(beforeSnapshot)}
              onCompare={() => {
                const snap = viewportRef.current?.captureSnapshot(1280, 720);
                if (!snap) return;
                if (!beforeSnapshot) {
                  setBeforeSnapshot(snap);
                  showToast('Saved "Before" snapshot. Edit your design, then click Compare.');
                } else {
                  setAfterSnapshot(snap);
                  setCompareOpen(true);
                }
              }}
              onOpenGuide={() => setGuideOpen(true)}
              hudHidden={hudHidden}
              onToggleHud={() => setHudHidden((v) => !v)}
            />
          </div>

          {/* AI agent panel: replaces the left rail while the agent works */}
          {designMode === 'agent' && (
            <div className="z-20 h-[55%] lg:h-full shrink-0 order-last lg:order-first">
              <AgentPanel
                runner={agent}
                onTakePhotos={() => viewportRef.current?.takePhotos()}
                onEnterHouse={() => {
                  const room = scene.rooms.find((r) => /صالة|living/i.test(r.name)) ?? scene.rooms[0];
                  if (room) handleEnterRoom(room);
                }}
                onBuild={handleAgentBuild}
                onRestore={() => {
                  commitScene(() => sceneBeforeAgentRef.current);
                  setSelection(null);
                  setTimeout(() => viewportRef.current?.fitAllRooms(true), 80);
                }}
                onClose={() => setDesignMode('manual')}
              />
            </div>
          )}

          {designMode === 'manual' && activeView === 'studio' && (
            <button
              type="button"
              onClick={() => setDesignMode('agent')}
              className="absolute top-56 right-3 rounded-full z-20 px-3 py-1.5 bg-[#C9A36A] text-[#0B0D11] text-[12px] font-semibold cursor-pointer"
            >
              خلي الـ Agent يصمم
            </button>
          )}

          {/* Right collapsible inspector */}
          {rightOpen && !hudHidden && (
            <div className="z-20 h-[55%] lg:h-full shrink-0 border-t border-white/[0.12] lg:border-0">
              <RightInspector
                scene={scene}
                selection={selection}
                requestedTab={inspectorTabReq?.tab}
                requestedTabToken={inspectorTabReq?.token}
                onUpdateObject={(id, patch) => {
                  if (patch.hidden && selection?.type === 'object' && selection.id === id) {
                    setSelection(null);
                  }
                  commitScene((prev) => {
                    const plot = getPlotBounds(prev);
                    return {
                      ...prev,
                      objects: prev.objects.map((o) => {
                        if (o.id !== id) return o;
                        const merged = { ...o, ...patch };
                        const c = clampPointToPlot(plot, merged.position.x, merged.position.z, 0.25, 0.25);
                        return { ...merged, position: { ...merged.position, x: c.x, z: c.z } };
                      }),
                    };
                  });
                }}
                onSwapObjectStyle={handleSwapObjectStyle}
                onApplyMaterialBulk={handleApplyMaterialBulk}
                onDuplicateObject={(id) => {
                  const target = scene.objects.find((o) => o.id === id);
                  if (!target) return;
                  const plot = getPlotBounds(scene);
                  const pos = clampPointToPlot(plot, target.position.x + 0.6, target.position.z, 0.35, 0.35);
                  const newId = uid('obj');
                  const copy: SceneObjectEntity = {
                    ...structuredClone(target),
                    id: newId,
                    name: `${target.name} Copy`,
                    position: { ...target.position, x: pos.x, z: pos.z },
                  };
                  commitScene((prev) => ({ ...prev, objects: [...prev.objects, copy] }));
                  setSelection({ type: 'object', id: newId });
                }}
                onDeleteObject={(id) => {
                  commitScene((prev) => ({
                    ...prev,
                    objects: prev.objects.filter((o) => o.id !== id),
                  }));
                  setSelection(null);
                }}
                onUpdateRoom={(id, patch, resizeWalls) => {
                  commitScene((prev) => {
                    const existing = prev.rooms.find((r) => r.id === id);
                    if (!existing) return prev;
                    const plot = getPlotBounds(prev);
                    const raw = { ...existing, ...patch };
                    const clamped = clampRoomToPlot(plot, raw.centerX, raw.centerZ, raw.length, raw.width);
                    const updatedRoom = {
                      ...raw,
                      centerX: clamped.centerX,
                      centerZ: clamped.centerZ,
                      length: clamped.length,
                      width: clamped.width,
                    };
                    let nextWalls = prev.walls;
                    if (resizeWalls) {
                      nextWalls = prev.walls.map((w) => {
                        if (w.roomId !== id) return w;
                        return {
                          ...w,
                          height: updatedRoom.wallHeight,
                          thickness: updatedRoom.wallThickness,
                        };
                      });
                    }
                    return {
                      ...prev,
                      rooms: prev.rooms.map((r) => (r.id === id ? updatedRoom : r)),
                      walls: nextWalls,
                    };
                  });
                }}
                onUpdateGarden={handleUpdateGarden}
                onDeleteGarden={handleDeleteGarden}
                onUpdateWall={(id, patch) =>
                  commitScene((prev) => ({
                    ...prev,
                    walls: prev.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
                  }))
                }
                onUpdateOpening={(wallId, openingId, patch) =>
                  commitScene((prev) => ({
                    ...prev,
                    walls: prev.walls.map((w) =>
                      w.id === wallId
                        ? {
                            ...w,
                            openings: w.openings.map((o) =>
                              o.id === openingId ? { ...o, ...patch } : o
                            ),
                          }
                        : w
                    ),
                  }))
                }
                onDeleteOpening={(wallId, openingId) => {
                  commitScene((prev) => ({
                    ...prev,
                    walls: prev.walls.map((w) =>
                      w.id === wallId
                        ? { ...w, openings: w.openings.filter((o) => o.id !== openingId) }
                        : w
                    ),
                  }));
                  setSelection({ type: 'wall', id: wallId });
                }}
                onUpdateColumnMaterial={(id, mat) =>
                  commitScene((prev) => ({
                    ...prev,
                    columns: prev.columns.map((c) => (c.id === id ? { ...c, material: mat } : c)),
                  }))
                }
                onDeleteColumn={(id) => {
                  commitScene((prev) => ({
                    ...prev,
                    columns: prev.columns.filter((c) => c.id !== id),
                  }));
                  setSelection(null);
                }}
                onUpdateLighting={(patch) =>
                  commitScene((prev) => ({
                    ...prev,
                    lighting: { ...prev.lighting, ...patch },
                  }))
                }
                onUpdateCameraFocal={(focalLength) =>
                  commitScene((prev) => ({
                    ...prev,
                    camera: { ...prev.camera, focalLength },
                  }))
                }
                onApplyCameraPreset={(preset) => viewportRef.current?.applyCameraPreset(preset)}
                onSaveCameraPreset={() => {
                  const cam = viewportRef.current?.getCameraState();
                  if (!cam) return;
                  const preset = {
                    id: uid('cam'),
                    name: `View ${scene.cameraPresets.length + 1}`,
                    ...cam,
                  };
                  commitScene((prev) => ({
                    ...prev,
                    cameraPresets: [...prev.cameraPresets, preset],
                  }));
                  showToast(`Saved camera preset "${preset.name}".`);
                }}
                onClose={() => setRightOpen(false)}
              />
            </div>
          )}
        </div>

        {/* Asset Management Dashboard */}
        {activeView === 'assets' && (
          <AssetDashboard
            assets={assets}
            onRefreshAssets={refreshAssets}
            onAddToScene={handleAddImportedAsset}
            onNotify={showToast}
          />
        )}

        {/* Projects Manager */}
        {activeView === 'projects' && (
          <ProjectsManager
            projects={projects}
            activeProjectId={scene.projectId}
            activeScene={scene}
            onNotify={showToast}
            onOpenProject={async (id) => {
              const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
              if (res.ok) {
                const data = await res.json();
                loadScene(data.project.scene, data.project.updatedAt);
                const fls = getSceneFloors(data.project.scene);
                setActiveFloorId(fls[0]?.id ?? DEFAULT_FLOOR_ID);
                setFloorViewMode('all');
                setSelection(null);
                setActiveView('studio');
                setTimeout(() => viewportRef.current?.fitAllRooms(false), 60);
                showToast(`Opened "${data.project.name}".`);
              }
            }}
            onCreateProject={async (params) => {
              const res = await fetch('/api/projects', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(params),
              });
              if (res.ok) {
                const data = await res.json();
                loadScene(data.project.scene, data.project.updatedAt);
                const fls = getSceneFloors(data.project.scene);
                setActiveFloorId(fls[0]?.id ?? DEFAULT_FLOOR_ID);
                setFloorViewMode('all');
                setSelection(null);
                await refreshProjects();
                setActiveView('studio');
                setTimeout(() => viewportRef.current?.fitAllRooms(false), 60);
                showToast(`Created "${data.project.name}".`);
              }
            }}
            onDuplicateProject={async (id) => {
              const res = await fetch(`/api/projects/${encodeURIComponent(id)}/duplicate`, {
                method: 'POST',
              });
              if (res.ok) {
                await refreshProjects();
                showToast('Project duplicated.');
              }
            }}
            onDeleteProject={async (id) => {
              const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
                method: 'DELETE',
              });
              if (res.ok) {
                await refreshProjects();
                showToast('Project deleted.');
              }
            }}
            onImportSceneJson={async (sceneJson) => {
              const res = await fetch('/api/projects/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scene: sceneJson }),
              });
              const data = await res.json();
              if (res.ok) {
                loadScene(data.project.scene, data.project.updatedAt);
                await refreshProjects();
                setActiveView('studio');
                setTimeout(() => viewportRef.current?.fitAllRooms(false), 60);
                showToast(`Imported "${data.project.name}".`);
              } else {
                showToast(data.error || 'Scene JSON validation failed.', 'error');
              }
            }}
          />
        )}

        {/* Two-Stage Rendering Console */}
        {activeView === 'render' && (
          <RenderStudio
            scene={scene}
            onUpdateRenderSettings={(patch) =>
              commitScene((prev) => ({
                ...prev,
                renderSettings: { ...prev.renderSettings, ...patch },
              }))
            }
            onCaptureStageASnapshot={(w, h) => viewportRef.current?.captureSnapshot(w, h) ?? null}
            onNotify={showToast}
          />
        )}

        {designMode === 'choose' && (
          <ModeChooser
            onPickAgent={() => setDesignMode('agent')}
            onPickManual={() => setDesignMode('manual')}
          />
        )}

        {/* Client Quick Guide Modal */}
        {guideOpen && <QuickGuideModal onClose={() => setGuideOpen(false)} />}

        {/* Real Before / After Snapshot Comparison Slider */}
        {compareOpen && beforeSnapshot && afterSnapshot && (
          <CompareOverlay
            beforeUrl={beforeSnapshot}
            afterUrl={afterSnapshot}
            onRecaptureBefore={() => {
              const snap = viewportRef.current?.captureSnapshot(1280, 720);
              if (snap) {
                setBeforeSnapshot(snap);
                setAfterSnapshot(snap);
                showToast('Updated "Before" baseline snapshot.');
              }
            }}
            onClose={() => setCompareOpen(false)}
          />
        )}

        {/* Subtle non-blocking toast */}
        {toast && (
          <div
            className={`fixed bottom-16 right-4 z-50 px-3.5 py-2 border text-xs font-medium shadow-[0_8px_24px_rgba(0,0,0,0.4)] ${
              toast.type === 'error'
                ? 'bg-[#2B1618] border-red-500/40 text-red-200'
                : 'bg-[#10141B] border-[#C9A36A]/45 text-[#F2F0EC]'
            }`}
          >
            {toast.message}
          </div>
        )}
      </main>
    </div>
  );
}
