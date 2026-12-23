import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type {
  BuildWiseSceneV1,
  CameraPreset,
  FloorViewMode,
  LightingSettings,
  RoomEntity,
  Vector3Tuple,
} from '../types/scene.ts';
import {
  buildColumnMesh,
  buildGardenZoneMesh,
  buildPlotBoundaryMesh,
  buildRoomMesh,
  buildWallMesh,
} from './geometryBuilder.ts';
import { buildFurnitureGroup, loadExternalModelGroup } from './furnitureLibrary.ts';
import {
  clampPointToPlot,
  DEFAULT_FLOOR_ID,
  getFloorElevation,
  getPlotBounds,
  getSceneFloors,
} from '../data/defaultScene.ts';

export type SelectionTarget =
  | { type: 'object'; id: string }
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string; wallId: string }
  | { type: 'room'; id: string }
  | { type: 'garden'; id: string }
  | { type: 'column'; id: string }
  | null;

export type TransformMode = 'select' | 'translate' | 'rotate' | 'scale';

export type ViewportViewMode = '3d' | '2d';

export interface MeasurementReadout {
  start: Vector3Tuple;
  end: Vector3Tuple;
  distanceMeters: number;
}

export interface RoomLabelProjection {
  id: string;
  name: string;
  dimensions: string;
  areaSqm: number;
  x: number;
  y: number;
  visible: boolean;
}

export interface WallLabelProjection {
  id: string;
  lengthLabel: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface WallDrawPreview {
  hasStart: boolean;
  start?: { x: number; z: number };
  current?: { x: number; z: number };
  lengthMeters: number;
  angleDeg: number;
  snappedToVertex: boolean;
}

export interface ViewportCallbacks {
  onSelect: (target: SelectionTarget) => void;
  onObjectTransform: (
    id: string,
    position: Vector3Tuple,
    rotation: Vector3Tuple,
    scale: Vector3Tuple
  ) => void;
  onMeasureUpdate: (readout: MeasurementReadout | null) => void;
  onRoomLabels: (labels: RoomLabelProjection[]) => void;
  onWallLabels?: (labels: WallLabelProjection[]) => void;
  onWallDrawn?: (start: { x: number; z: number }, end: { x: number; z: number }) => void;
  onWallDrawPreview?: (preview: WallDrawPreview | null) => void;
  onContextLost: (lost: boolean) => void;
}

// Reusable scratch math helpers (zero GC inside render loop)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _v3Dir = new THREE.Vector3();
const _v3Right = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function kelvinToColor(kelvin: number): THREE.Color {
  const temp = THREE.MathUtils.clamp(kelvin, 1500, 12000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }
  return new THREE.Color(
    THREE.MathUtils.clamp(r / 255, 0, 1),
    THREE.MathUtils.clamp(g / 255, 0, 1),
    THREE.MathUtils.clamp(b / 255, 0, 1)
  );
}

function focalLengthToVerticalFov(focalLengthMm: number, aspect = 16 / 9): number {
  // 36mm full-frame horizontal sensor width
  const sensorHeight = 36 / Math.max(0.75, aspect);
  const rad = 2 * Math.atan(sensorHeight / (2 * Math.max(14, focalLengthMm)));
  return THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(rad), 20, 88);
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.LineSegments) {
      child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!m) continue;
        // Dispose cloned texture instances cleanly
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        m.dispose();
      }
    }
  });
}

import { buildFacade, frontOf, ENTRY_H, printPlan, openSheets, type FacadeStyle } from './houseExtras.ts';

const WALK_FOV = 74;

export interface HousePhoto { title: string; detail: string; url: string; plan?: boolean }

import { drawPlanSheet, sheetBounds, SHEET } from './planSheet';

export class BuildWiseViewport {
  private container: HTMLElement;
  private callbacks: ViewportCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private orbitControls: OrbitControls;
  private transformControls: TransformControls;
  private isSoftwareGl: boolean;
  private maxAnisotropy: number;

  // Scene hierarchy groups
  private plotGroup = new THREE.Group();
  private gardensGroup = new THREE.Group();
  private roomsGroup = new THREE.Group();
  private wallsGroup = new THREE.Group();
  private columnsGroup = new THREE.Group();
  private objectsGroup = new THREE.Group();
  private interiorLightsGroup = new THREE.Group();
  private helpersGroup = new THREE.Group();
  private selectionBoxHelper: THREE.BoxHelper | null = null;

  // Lighting rig
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private gridHelper: THREE.GridHelper;
  private groundPlane: THREE.Mesh;

  // Measurement tool
  private measureActive = false;
  private measurePoints: THREE.Vector3[] = [];
  private measureGroup = new THREE.Group();

  // Interactive freehand wall draw tool
  private wallDrawActive = false;
  private wallDrawStart: { x: number; z: number } | null = null;
  private wallDrawGroup = new THREE.Group();
  private wallDrawRayPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // State
  private currentScene: BuildWiseSceneV1 | null = null;
  private currentProjectId: string | null = null;
  private hasAutoFitInitial = false;
  private activeFloorId: string = DEFAULT_FLOOR_ID;
  private floorViewMode: FloorViewMode = 'all';
  private viewMode: ViewportViewMode = '3d';
  private currentSelection: SelectionTarget = null;
  private transformMode: TransformMode = 'translate';
  private snapEnabled = true;
  private walkthroughMode = false;
  private facade: FacadeStyle = 'none';
  private facadeGroup = new THREE.Group();
  private onStair: string | null = null;
  private entrySteps = false;
  private recording = false;
  private labelTimer = 0;
  private fogBase = 0.017;
  private showGrid = true;
  private showDimensions = true;
  private isDraggingGizmo = false;
  private pointerDownPos = { x: 0, y: 0 };

  // Camera damping transitions
  private transitionGoal: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private lastTickTime = 0;

  // Smooth Walkthrough & Arrow-Key navigation controls
  private walkKeys = new Set<string>();
  private walkYaw = 0;
  private walkPitch = 0;
  private walkVelForward = 0;
  private walkVelStrafe = 0;
  private walkVelYaw = 0;
  private orbitVelForward = 0;
  private orbitVelStrafe = 0;
  private walkDragging = false;
  private walkLastPointer = { x: 0, y: 0 };
  private navLoopId = 0;

  // Render-on-demand pacing
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private destroyed = false;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;

  constructor(container: HTMLElement, callbacks: ViewportCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(200, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.25));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // the house is static most of the time: redraw shadows only when something changes
    this.renderer.shadowMap.autoUpdate = false;
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
    }

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#C9D5E3');
    this.scene.fog = new THREE.FogExp2('#C9D5E3', 0.018);

    // Mandatory studio environment map for PBR reflections on metal/glass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      focalLengthToVerticalFov(32, width / height),
      width / height,
      0.1,
      6000
    );
    this.camera.position.set(-6.5, 5.2, 8.8);

    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.enableDamping = !this.isSoftwareGl;
    this.orbitControls.dampingFactor = 0.07;
    this.orbitControls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.orbitControls.minDistance = 0.8;
    this.orbitControls.maxDistance = 48;
    this.orbitControls.target.set(0.2, 0.9, -0.2);

    this.orbitControls.addEventListener('start', () => {
      this.transitionGoal = null;
    });
    this.orbitControls.addEventListener('change', () => {
      this.requestRender();
    });

    // Transform gizmo
    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.setSize(0.72);
    this.transformControls.setTranslationSnap(0.1);
    this.transformControls.setRotationSnap(THREE.MathUtils.degToRad(15));
    this.transformControls.setScaleSnap(0.05);

    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.isDraggingGizmo = Boolean(event.value);
      this.orbitControls.enabled = !this.isDraggingGizmo && !this.walkthroughMode;
      if (!event.value && this.currentSelection?.type === 'object') {
        const objGroup = this.objectsGroup.getObjectByName(`object_${this.currentSelection.id}`);
        if (objGroup && this.currentScene) {
          const objEntity = this.currentScene.objects.find((o) => o.id === this.currentSelection?.id);
          const elev = getFloorElevation(this.currentScene, objEntity?.floorId);
          const plot = getPlotBounds(this.currentScene);
          const clamped = clampPointToPlot(plot, objGroup.position.x, objGroup.position.z, 0.35, 0.35);
          objGroup.position.x = clamped.x;
          objGroup.position.z = clamped.z;
          this.callbacks.onObjectTransform(
            this.currentSelection.id,
            {
              x: clamped.x,
              y: Number(Math.max(0, objGroup.position.y - elev).toFixed(3)),
              z: clamped.z,
            },
            {
              x: Number(THREE.MathUtils.radToDeg(objGroup.rotation.x).toFixed(1)),
              y: Number(THREE.MathUtils.radToDeg(objGroup.rotation.y).toFixed(1)),
              z: Number(THREE.MathUtils.radToDeg(objGroup.rotation.z).toFixed(1)),
            },
            {
              x: Number(THREE.MathUtils.clamp(objGroup.scale.x, 0.2, 5).toFixed(3)),
              y: Number(THREE.MathUtils.clamp(objGroup.scale.y, 0.2, 5).toFixed(3)),
              z: Number(THREE.MathUtils.clamp(objGroup.scale.z, 0.2, 5).toFixed(3)),
            }
          );
        }
      }
      this.requestRender();
    });

    this.transformControls.addEventListener('objectChange', () => {
      if (this.selectionBoxHelper) this.selectionBoxHelper.update();
      this.renderer.shadowMap.needsUpdate = true;
      this.requestRender();
    });

    this.scene.add(this.transformControls.getHelper());

    // Add 3-point warm/cool architectural lighting rig
    this.hemiLight = new THREE.HemisphereLight('#DCE8F7', '#5E5346', 0.85);
    this.hemiLight.position.set(0, 25, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#FFF3DC', 2.6);
    this.sunLight.position.set(12, 16, 10);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1536, 1536);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 52;
    const d = 14;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#B8D0EC', 0.55);
    this.rimLight.position.set(-14, 9, -12);
    this.scene.add(this.rimLight);

    // Exterior architectural site ground horizon & drafting grid
    const siteGeo = new THREE.PlaneGeometry(160, 160);
    const siteMat = new THREE.MeshStandardMaterial({
      color: '#B6C0CC',
      roughness: 0.96,
      metalness: 0.0,
    });
    this.groundPlane = new THREE.Mesh(siteGeo, siteMat);
    this.groundPlane.rotation.x = -Math.PI / 2;
    this.groundPlane.position.y = -0.22;
    this.groundPlane.receiveShadow = true;
    this.scene.add(this.groundPlane);

    this.gridHelper = new THREE.GridHelper(32, 32, '#6A788B', '#8E99A7');
    this.gridHelper.position.y = -0.21;
    const gMats = Array.isArray(this.gridHelper.material)
      ? this.gridHelper.material
      : [this.gridHelper.material];
    gMats.forEach((gm) => {
      gm.transparent = true;
      gm.opacity = 0.36;
      gm.depthWrite = false;
    });
    this.scene.add(this.gridHelper);

    this.scene.add(this.plotGroup);
    this.scene.add(this.facadeGroup);
    this.scene.add(this.gardensGroup);
    this.scene.add(this.roomsGroup);
    this.scene.add(this.wallsGroup);
    this.scene.add(this.columnsGroup);
    this.scene.add(this.objectsGroup);
    this.scene.add(this.interiorLightsGroup);
    this.scene.add(this.helpersGroup);
    this.scene.add(this.measureGroup);
    this.scene.add(this.wallDrawGroup);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event bindings
    this.boundPointerDown = (e) => this.handlePointerDown(e);
    this.boundPointerMove = (e) => this.handlePointerMove(e);
    this.boundPointerUp = (e) => this.handlePointerUp(e);
    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundContextLost = (e) => {
      e.preventDefault();
      this.callbacks.onContextLost(true);
    };
    this.boundContextRestored = () => {
      this.callbacks.onContextLost(false);
      this.requestRender();
    };

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    canvas.addEventListener('webglcontextlost', this.boundContextLost);
    canvas.addEventListener('webglcontextrestored', this.boundContextRestored);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.startNavLoop();
    this.requestRender();
  }

  private handleResize(): void {
    if (this.destroyed || this.recording) return;
    const w = Math.max(100, this.container.clientWidth);
    const h = Math.max(100, this.container.clientHeight);
    this.camera.aspect = w / h;
    if (this.currentScene && !this.walkthroughMode) {
      this.camera.fov = focalLengthToVerticalFov(this.currentScene.camera.focalLength, w / h);
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.requestRender();
  }

  public setFloorFilter(floorId: string, viewMode: FloorViewMode): void {
    this.activeFloorId = floorId;
    this.floorViewMode = viewMode;
    if (this.currentScene) {
      this.rebuildGeometry(this.currentScene);
      this.syncSelectionVisual();
      if (this.walkthroughMode) this.camera.position.y = this.getActiveFloorElevation() + 1.62;
      this.requestRender();
    }
  }

  public syncScene(sceneData: BuildWiseSceneV1): void {
    const projectChanged = this.currentProjectId !== sceneData.projectId;
    this.currentProjectId = sceneData.projectId;
    this.currentScene = sceneData;

    const floors = getSceneFloors(sceneData);
    if (!floors.some((f) => f.id === this.activeFloorId)) {
      this.activeFloorId = floors[0]?.id ?? DEFAULT_FLOOR_ID;
    }

    this.rebuildGeometry(sceneData);
    this.applyLighting(sceneData.lighting);
    const w = Math.max(100, this.container.clientWidth);
    const h = Math.max(100, this.container.clientHeight);
    this.camera.fov = this.walkthroughMode ? WALK_FOV : focalLengthToVerticalFov(sceneData.camera.focalLength, w / h);
    this.camera.updateProjectionMatrix();

    if (!this.hasAutoFitInitial || projectChanged) {
      this.hasAutoFitInitial = true;
      this.fitAllRooms(false);
    }

    this.syncSelectionVisual();
    this.requestRender();
  }

  private applyGhostOpacity(group: THREE.Object3D, opacity: number): void {
    group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = false;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
            m.transparent = true;
            m.opacity = Math.min(m.opacity, opacity);
            m.depthWrite = false;
            m.needsUpdate = true;
          }
        }
      }
    });
  }

  public setFacade(style: FacadeStyle): void {
    this.facade = style;
    this.setWalkthroughMode(false);
    this.setFloorFilter(this.activeFloorId, 'all');
  }

  public setEntrySteps(on: boolean): void {
    this.entrySteps = on;
    this.setWalkthroughMode(false);
    this.setFloorFilter(this.activeFloorId, 'all');
  }

  /** Walking height outside the house when the entrance is raised. */
  private entryHeight(): number | null {
    if (!this.entrySteps || !this.currentScene || this.getActiveFloorElevation() > 0) return null;
    const f = frontOf(this.currentScene), p = this.camera.position;
    if (p.x >= f.x0 && p.x <= f.x1 && p.z >= f.z0 && p.z <= f.z1) return null;
    const up = Math.abs(p.x - f.door) < 0.9 && p.z > f.z1 ? THREE.MathUtils.clamp(1 - (p.z - f.z1) / 1.2, 0, 1) : 0;
    return 1.62 - ENTRY_H * (1 - up);
  }

  public printFloorPlan(): boolean {
    if (!this.currentScene) return false;
    const scene = this.currentScene;
    const prev = { floor: this.activeFloorId, mode: this.floorViewMode };
    const floors = getSceneFloors(scene);
    const sheets = floors.flatMap((f) => {
      this.setFloorFilter(f.id, 'active_only');
      const sheet = printPlan(scene, f.id, this.topView(f.id));
      return sheet ? [sheet] : [];
    });
    this.setFloorFilter(prev.floor, prev.mode);
    return openSheets(sheets);
  }

  /** Cut-away model seen from straight above, on white. */
  private topView(floorId: string): string {
    const first = getSceneFloors(this.currentScene!)[0].id;
    const rooms = this.currentScene!.rooms.filter((r) => (r.floorId ?? first) === floorId);
    if (!rooms.length) return '';
    const x0 = Math.min(...rooms.map((r) => r.centerX - r.length / 2)), x1 = Math.max(...rooms.map((r) => r.centerX + r.length / 2));
    const z0 = Math.min(...rooms.map((r) => r.centerZ - r.width / 2)), z1 = Math.max(...rooms.map((r) => r.centerZ + r.width / 2));
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 500);
    const h = (Math.max(x1 - x0, z1 - z0) / 2 + 0.8) / Math.tan(THREE.MathUtils.degToRad(12));
    const y = this.getActiveFloorElevation();
    cam.position.set((x0 + x1) / 2, y + h, (z0 + z1) / 2 + h * 0.08);
    cam.lookAt((x0 + x1) / 2, y, (z0 + z1) / 2);
    const hidden = [this.facadeGroup, this.gridHelper, this.helpersGroup, this.plotGroup, this.gardensGroup, this.groundPlane,
      ...this.objectsGroup.children.filter((o) => o.position.x < x0 || o.position.x > x1 || o.position.z < z0 || o.position.z > z1)];
    const was = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    const bg = this.scene.background, fog = this.scene.fog, ratio = this.renderer.getPixelRatio();
    const size = this.renderer.getSize(new THREE.Vector2());
    this.scene.background = new THREE.Color('#ffffff');
    this.scene.fog = null;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(1400, 1400, false);
    this.renderer.render(this.scene, cam);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.scene.background = bg;
    this.scene.fog = fog;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(size.x, size.y, false);
    hidden.forEach((o, i) => (o.visible = was[i]));
    this.requestRender();
    return url;
  }

  /** Arrow buttons: hold to move. */
  public holdKey(code: string, down: boolean): void {
    if (down) this.walkKeys.add(code);
    else this.walkKeys.delete(code);
  }

  /** Always-available way between floors. */
  public changeFloor(dir: number): boolean {
    if (!this.currentScene) return false;
    const floors = getSceneFloors(this.currentScene);
    const next = floors[floors.findIndex((f) => f.id === this.activeFloorId) + dir];
    if (!next) return false;
    this.onStair = null;
    const room = this.currentScene.rooms.find((r) => (r.floorId ?? floors[0].id) === next.id);
    // from outside, hide what is above the chosen floor so the change is visible
    this.setFloorFilter(next.id, this.walkthroughMode ? 'all' : 'ghost_below');
    if (this.walkthroughMode) {
      if (room) this.enterRoom(room);
      else this.camera.position.y = next.elevation + 1.62;
      this.requestRender();
    }
    return true;
  }

  /** Returns the walking height while on a stair run, else null. */
  private climbStairs(): number | null {
    if (!this.currentScene) return null;
    const floors = getSceneFloors(this.currentScene);
    const p = this.camera.position;
    for (const o of this.currentScene.objects) {
      if (o.modelKey !== 'arch_floating_stairs') continue;
      const i = floors.findIndex((f) => f.id === (o.floorId ?? floors[0].id));
      const lower = floors[i], upper = floors[i + 1];
      if (!upper) continue;
      const a = THREE.MathUtils.degToRad(o.rotation.y);
      const dx = p.x - o.position.x, dz = p.z - o.position.z;
      const lx = dx * Math.cos(a) - dz * Math.sin(a);
      const lz = (dx * Math.sin(a) + dz * Math.cos(a)) / o.scale.z;
      const inside = Math.abs(lx) < 0.7 * o.scale.x && Math.abs(lz) < 1.75;
      const starts = (this.activeFloorId === lower.id && lz < 0) || (this.activeFloorId === upper.id && lz > 0);
      if (!inside || (this.onStair !== o.id && !starts)) {
        if (this.onStair === o.id) this.onStair = null;
        continue;
      }
      this.onStair = o.id;
      const t = THREE.MathUtils.clamp((lz + 1.4) / 2.8, 0, 1);
      const floorId = t >= 0.5 ? upper.id : lower.id;
      if (floorId !== this.activeFloorId) this.setFloorFilterKeepHeight(floorId);
      return THREE.MathUtils.lerp(lower.elevation, upper.elevation, t) + 1.62;
    }
    return null;
  }

  private setFloorFilterKeepHeight(floorId: string): void {
    const y = this.camera.position.y;
    this.setFloorFilter(floorId, 'all');
    this.camera.position.y = y;
  }

  private rebuildGeometry(data: BuildWiseSceneV1): void {
    this.facadeGroup.children.slice().forEach((c) => {
      (c as THREE.Mesh).geometry.dispose();
      this.facadeGroup.remove(c);
    });
    this.facadeGroup.add(...buildFacade(data, this.facade, this.entrySteps).children.slice());
    for (const c of this.facadeGroup.children) if (c.name === 'ceiling') c.visible = this.walkthroughMode || this.facade !== 'none';
    const drop = this.entrySteps ? -ENTRY_H : 0;
    this.plotGroup.position.y = this.gardensGroup.position.y = drop;
    this.groundPlane.position.y += drop - (this.groundPlane.userData.drop ?? 0);
    this.groundPlane.userData.drop = drop;
    const floors = getSceneFloors(data);
    const activeFloorObj = floors.find((f) => f.id === this.activeFloorId) ?? floors[0];
    const activeIndex = activeFloorObj?.index ?? 0;
    const plot = getPlotBounds(data);

    const resolveVisibility = (floorId?: string): 'normal' | 'ghost' | 'hidden' => {
      if (this.floorViewMode === 'all') return 'normal';
      const fid = floorId ?? floors[0]?.id ?? DEFAULT_FLOOR_ID;
      const idx = floors.find((f) => f.id === fid)?.index ?? 0;
      if (this.floorViewMode === 'active_only') {
        return idx === activeIndex ? 'normal' : 'hidden';
      }
      // ghost_below
      if (idx === activeIndex) return 'normal';
      if (idx < activeIndex) return 'ghost';
      return 'hidden';
    };

    // Build Plot Boundary Slab & Dashed Brass Perimeter
    this.plotGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.plotGroup.remove(c);
    });
    this.plotGroup.add(buildPlotBoundaryMesh(plot));

    // Landscaped Garden & Courtyard Zones (always sit on ground level)
    this.gardensGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.gardensGroup.remove(c);
    });
    for (const garden of data.gardens ?? []) {
      const gMesh = buildGardenZoneMesh(garden, this.maxAnisotropy, this.isSoftwareGl);
      this.gardensGroup.add(gMesh);
    }

    // Rooms
    this.roomsGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.roomsGroup.remove(c);
    });
    for (const room of data.rooms) {
      const vis = resolveVisibility(room.floorId);
      if (vis === 'hidden') continue;
      const elev = getFloorElevation(data, room.floorId);
      const mesh = buildRoomMesh(room, this.maxAnisotropy, this.isSoftwareGl);
      mesh.position.y = elev;
      if (vis === 'ghost') this.applyGhostOpacity(mesh, 0.24);
      this.roomsGroup.add(mesh);
    }

    // Walls with true geometric door & window openings
    this.wallsGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.wallsGroup.remove(c);
    });
    for (const wall of data.walls) {
      const vis = resolveVisibility(wall.floorId);
      if (vis === 'hidden') continue;
      const elev = getFloorElevation(data, wall.floorId);
      const mesh = buildWallMesh(wall, this.maxAnisotropy, this.isSoftwareGl);
      mesh.position.y = elev;
      if (vis === 'ghost') this.applyGhostOpacity(mesh, 0.2);
      this.wallsGroup.add(mesh);
    }

    // Columns
    this.columnsGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.columnsGroup.remove(c);
    });
    for (const col of data.columns) {
      const vis = resolveVisibility(col.floorId);
      if (vis === 'hidden') continue;
      const elev = getFloorElevation(data, col.floorId);
      const mesh = buildColumnMesh(col, this.maxAnisotropy, this.isSoftwareGl);
      mesh.position.y = col.position.y + elev;
      if (vis === 'ghost') this.applyGhostOpacity(mesh, 0.22);
      this.columnsGroup.add(mesh);
    }

    // Furniture & Imported GLB/OBJ/FBX Models
    this.objectsGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.objectsGroup.remove(c);
    });

    for (const obj of data.objects) {
      if (obj.hidden) continue;
      const vis = resolveVisibility(obj.floorId);
      if (vis === 'hidden') continue;
      const elev = getFloorElevation(data, obj.floorId);
      const shiftedObj = {
        ...obj,
        position: { ...obj.position, y: obj.position.y + elev },
      };

      if (obj.sourceType !== 'procedural' && obj.externalModelUrl) {
        const placeholder = buildFurnitureGroup(shiftedObj, this.maxAnisotropy, this.isSoftwareGl);
        if (vis === 'ghost') this.applyGhostOpacity(placeholder, 0.16);
        this.objectsGroup.add(placeholder);
        loadExternalModelGroup(shiftedObj, this.maxAnisotropy, this.isSoftwareGl)
          .then((loaded) => {
            if (this.destroyed) return;
            const prev = this.objectsGroup.getObjectByName(`object_${obj.id}`);
            if (prev) {
              disposeGroup(prev);
              this.objectsGroup.remove(prev);
            }
            if (vis === 'ghost') this.applyGhostOpacity(loaded, 0.16);
            this.objectsGroup.add(loaded);
            this.renderer.shadowMap.needsUpdate = true;
            this.syncSelectionVisual();
            this.requestRender();
          })
          .catch(() => {
            // Keep procedural fallback if external asset fails to stream
          });
      } else {
        const group = buildFurnitureGroup(shiftedObj, this.maxAnisotropy, this.isSoftwareGl);
        if (vis === 'ghost') this.applyGhostOpacity(group, 0.16);
        this.objectsGroup.add(group);
      }
    }
  }

  /** Ground, grid and sun shadows follow the size of the plot and the house. */
  private updateSiteScale(): void {
    if (!this.currentScene) return;
    const plot = getPlotBounds(this.currentScene);
    const site = Math.max(1, (Math.max(plot.width, plot.depth) * 1.6) / 160);
    this.groundPlane.scale.set(site, site, 1);
    const grid = Math.max(1, (Math.max(plot.width, plot.depth) * 1.2) / 32);
    this.gridHelper.scale.set(grid, 1, grid);

    const box = this.computeBuildingBounds();
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const d = THREE.MathUtils.clamp(Math.max(size.x, size.z) * 0.65 + 3, 10, 120);
    const offset = this.sunLight.position.clone().sub(this.sunLight.target.position).setLength(d * 2);
    this.sunLight.target.position.set(center.x, 0, center.z);
    this.sunLight.position.copy(this.sunLight.target.position).add(offset);
    const cam = this.sunLight.shadow.camera;
    cam.left = -d; cam.right = d; cam.top = d; cam.bottom = -d;
    cam.far = d * 4;
    cam.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  public applyLighting(lighting: LightingSettings): void {
    const presetConfig = {
      daylight: {
        bg: '#C7D6E6',
        ground: '#AAB5C2',
        sunCol: '#FFF4DE',
        hemiSky: '#DCEBFF',
        hemiGround: '#6B5E50',
        rimCol: '#B8CFE8',
        rimInt: 0.55,
      },
      golden_hour: {
        bg: '#DFC5A6',
        ground: '#9A8C7D',
        sunCol: '#FFD19A',
        hemiSky: '#F3CFA4',
        hemiGround: '#54473A',
        rimCol: '#9EB3CC',
        rimInt: 0.42,
      },
      sunset: {
        bg: '#5B4F66',
        ground: '#3A3540',
        sunCol: '#FF9B62',
        hemiSky: '#A67A8E',
        hemiGround: '#2C2630',
        rimCol: '#6F86B8',
        rimInt: 0.5,
      },
      night: {
        bg: '#131926',
        ground: '#181E29',
        sunCol: '#8EA8D8',
        hemiSky: '#293752',
        hemiGround: '#14171F',
        rimCol: '#455D82',
        rimInt: 0.35,
      },
    }[lighting.preset];

    const bgColor = new THREE.Color(presetConfig.bg);
    this.scene.background = bgColor;
    if (lighting.fogEnabled) {
      this.scene.fog = new THREE.FogExp2(bgColor.getHex(), lighting.preset === 'night' ? 0.025 : 0.017);
    } else {
      this.scene.fog = null;
    }
    this.fogBase = lighting.preset === 'night' ? 0.025 : 0.017;

    (this.groundPlane.material as THREE.MeshStandardMaterial).color.set(presetConfig.ground);

    const az = THREE.MathUtils.degToRad(lighting.sunAzimuth);
    const el = THREE.MathUtils.degToRad(lighting.sunElevation);
    const radius = 22;
    this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.position.set(
      Math.cos(el) * Math.sin(az) * radius,
      Math.sin(el) * radius,
      Math.cos(el) * Math.cos(az) * radius
    );

    const wbTint = kelvinToColor(lighting.whiteBalance);
    const sunCol = new THREE.Color(presetConfig.sunCol).lerp(wbTint, 0.28);
    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = lighting.preset === 'night' ? lighting.sunIntensity * 0.22 : lighting.sunIntensity;

    this.hemiLight.color.set(presetConfig.hemiSky);
    this.hemiLight.groundColor.set(presetConfig.hemiGround);
    this.hemiLight.intensity = lighting.ambientIntensity;
    this.rimLight.color.set(presetConfig.rimCol);
    this.rimLight.intensity = presetConfig.rimInt;
    this.renderer.toneMappingExposure = THREE.MathUtils.clamp(lighting.exposure, 0.35, 2.5);

    // Rebuild interior lights
    this.interiorLightsGroup.children.slice().forEach((c) => this.interiorLightsGroup.remove(c));
    for (const lgt of lighting.interiorLights) {
      if (!lgt.enabled) continue;
      const col = kelvinToColor(lgt.colorTemperature);
      if (lgt.type === 'area' && !this.isSoftwareGl) {
        const area = new THREE.RectAreaLight(
          col.getHex(),
          Math.max(0.5, lgt.intensity * 0.14),
          lgt.width ?? 1.8,
          lgt.height ?? 1.2
        );
        area.position.set(lgt.position.x, lgt.position.y, lgt.position.z);
        if (lgt.target) area.lookAt(lgt.target.x, lgt.target.y, lgt.target.z);
        else area.lookAt(lgt.position.x, 0, lgt.position.z);
        this.interiorLightsGroup.add(area);
      } else {
        const pt = new THREE.PointLight(col.getHex(), lgt.intensity * 0.5, 16, 1.8);
        pt.position.set(lgt.position.x, lgt.position.y, lgt.position.z);
        pt.castShadow = false;
        this.interiorLightsGroup.add(pt);
      }
    }

    this.updateSiteScale();
    this.requestRender();
  }

  public setSelection(target: SelectionTarget): void {
    this.currentSelection = target;
    this.syncSelectionVisual();
    this.requestRender();
  }

  private syncSelectionVisual(): void {
    if (this.selectionBoxHelper) {
      this.helpersGroup.remove(this.selectionBoxHelper);
      this.selectionBoxHelper.dispose();
      this.selectionBoxHelper = null;
    }

    this.transformControls.detach();

    if (!this.currentSelection || this.walkthroughMode || this.measureActive || this.wallDrawActive) return;

    let targetObj: THREE.Object3D | undefined;
    let isLockedObject = false;
    if (this.currentSelection.type === 'object') {
      targetObj = this.objectsGroup.getObjectByName(`object_${this.currentSelection.id}`);
      const ent = this.currentScene?.objects.find((o) => o.id === this.currentSelection?.id);
      isLockedObject = Boolean(ent?.locked);
    } else if (this.currentSelection.type === 'column') {
      targetObj = this.columnsGroup.getObjectByName(`column_${this.currentSelection.id}`);
    } else if (this.currentSelection.type === 'wall') {
      targetObj = this.wallsGroup.getObjectByName(`wall_${this.currentSelection.id}`);
    } else if (this.currentSelection.type === 'room') {
      targetObj = this.roomsGroup.getObjectByName(`room_${this.currentSelection.id}`);
    } else if (this.currentSelection.type === 'garden') {
      targetObj = this.gardensGroup.getObjectByName(`garden_${this.currentSelection.id}`);
    }

    if (targetObj) {
      this.selectionBoxHelper = new THREE.BoxHelper(targetObj, isLockedObject ? 0x64748b : 0xc9a36a);
      this.helpersGroup.add(this.selectionBoxHelper);

      if (this.currentSelection.type === 'object' && this.transformMode !== 'select' && !isLockedObject) {
        this.transformControls.setMode(this.transformMode);
        this.transformControls.attach(targetObj);
      }
    }
  }

  public setTransformMode(mode: TransformMode): void {
    this.transformMode = mode;
    this.syncSelectionVisual();
    this.requestRender();
  }

  public setSnapEnabled(enabled: boolean): void {
    this.snapEnabled = enabled;
    this.transformControls.setTranslationSnap(enabled ? 0.1 : null);
    this.transformControls.setRotationSnap(enabled ? THREE.MathUtils.degToRad(15) : null);
    this.transformControls.setScaleSnap(enabled ? 0.05 : null);
  }

  public setGridVisible(visible: boolean): void {
    this.showGrid = visible;
    this.gridHelper.visible = visible;
    this.requestRender();
  }

  public setDimensionsVisible(visible: boolean): void {
    this.showDimensions = visible;
    this.emitRoomLabels();
  }

  public setMeasureActive(active: boolean): void {
    this.measureActive = active;
    if (!active) {
      this.measurePoints = [];
      this.clearMeasureVisuals();
      this.callbacks.onMeasureUpdate(null);
    }
    this.syncSelectionVisual();
    this.renderer.domElement.style.cursor = active || this.wallDrawActive ? 'crosshair' : 'default';
    this.requestRender();
  }

  public setWallDrawActive(active: boolean): void {
    this.wallDrawActive = active;
    this.wallDrawStart = null;
    this.clearWallDrawVisuals();
    if (!active) {
      this.callbacks.onWallDrawPreview?.(null);
    } else {
      if (this.walkthroughMode) this.setWalkthroughMode(false);
      this.callbacks.onWallDrawPreview?.({
        hasStart: false,
        lengthMeters: 0,
        angleDeg: 0,
        snappedToVertex: false,
      });
    }
    this.syncSelectionVisual();
    this.renderer.domElement.style.cursor = active || this.measureActive ? 'crosshair' : 'default';
    this.emitRoomLabels();
    this.requestRender();
  }

  public cancelWallDrawChain(): void {
    this.wallDrawStart = null;
    this.clearWallDrawVisuals();
    if (this.wallDrawActive) {
      this.callbacks.onWallDrawPreview?.({
        hasStart: false,
        lengthMeters: 0,
        angleDeg: 0,
        snappedToVertex: false,
      });
    }
    this.requestRender();
  }

  private clearWallDrawVisuals(): void {
    this.wallDrawGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.wallDrawGroup.remove(c);
    });
  }

  private clearMeasureVisuals(): void {
    this.measureGroup.children.slice().forEach((c) => {
      disposeGroup(c);
      this.measureGroup.remove(c);
    });
  }

  private snapWallPoint(rawX: number, rawZ: number): { x: number; z: number; snappedToVertex: boolean } {
    const plot = this.currentScene ? getPlotBounds(this.currentScene) : { width: 16, depth: 13, margin: 0.4 };
    let bestX = rawX;
    let bestZ = rawZ;
    let snappedToVertex = false;

    // 1. Snap strongly to existing wall endpoints on the active floor
    if (this.currentScene && this.snapEnabled) {
      let minDist = 0.45;
      const floors = getSceneFloors(this.currentScene);
      const defaultFid = floors[0]?.id ?? DEFAULT_FLOOR_ID;
      for (const w of this.currentScene.walls) {
        const fid = w.floorId ?? defaultFid;
        if (fid !== this.activeFloorId) continue;
        for (const pt of [w.start, w.end]) {
          const d = Math.hypot(pt.x - rawX, pt.z - rawZ);
          if (d < minDist) {
            minDist = d;
            bestX = pt.x;
            bestZ = pt.z;
            snappedToVertex = true;
          }
        }
      }
      if (!snappedToVertex) {
        // 2. Orthogonal/axis align to wall start point when close (keeps walls perfectly straight!)
        if (this.wallDrawStart) {
          const dx = Math.abs(rawX - this.wallDrawStart.x);
          const dz = Math.abs(rawZ - this.wallDrawStart.z);
          if (dx < 0.28) rawX = this.wallDrawStart.x;
          else if (dz < 0.28) rawZ = this.wallDrawStart.z;
        }
        bestX = Math.round(rawX * 4) / 4;
        bestZ = Math.round(rawZ * 4) / 4;
      }
    }

    const clamped = clampPointToPlot(plot, bestX, bestZ, 0.08, 0.08);
    return { x: Number(clamped.x.toFixed(3)), z: Number(clamped.z.toFixed(3)), snappedToVertex };
  }

  private intersectFloorPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const elev = this.getActiveFloorElevation();
    this.wallDrawRayPlane.setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, elev, 0)
    );
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.wallDrawRayPlane, hit)) return null;
    return { x: hit.x, z: hit.z };
  }

  private renderWallDrawGhost(cursor: { x: number; z: number; snappedToVertex: boolean }): void {
    this.clearWallDrawVisuals();
    const elev = this.getActiveFloorElevation() + 0.03;

    // Cursor marker ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.19, 24),
      new THREE.MeshBasicMaterial({
        color: cursor.snappedToVertex ? '#4ADE80' : '#C9A36A',
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(cursor.x, elev + 0.02, cursor.z);
    this.wallDrawGroup.add(ring);

    if (!this.wallDrawStart) return;

    // Start marker dot
    const startDot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.08, 20),
      new THREE.MeshBasicMaterial({ color: '#C9A36A' })
    );
    startDot.position.set(this.wallDrawStart.x, elev + 0.04, this.wallDrawStart.z);
    this.wallDrawGroup.add(startDot);

    const dx = cursor.x - this.wallDrawStart.x;
    const dz = cursor.z - this.wallDrawStart.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;

    // Translucent rubber-band wall preview matching real height
    const wallH = this.viewMode === '2d' ? 0.35 : 2.9;
    const midX = (this.wallDrawStart.x + cursor.x) / 2;
    const midZ = (this.wallDrawStart.z + cursor.z) / 2;
    const angle = Math.atan2(dz, dx);

    const previewMesh = new THREE.Mesh(
      new THREE.BoxGeometry(len, wallH, 0.18),
      new THREE.MeshBasicMaterial({
        color: '#C9A36A',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    previewMesh.position.set(midX, elev + wallH / 2, midZ);
    previewMesh.rotation.y = -angle;
    this.wallDrawGroup.add(previewMesh);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(this.wallDrawStart.x, elev + wallH + 0.02, this.wallDrawStart.z),
      new THREE.Vector3(cursor.x, elev + wallH + 0.02, cursor.z),
    ]);
    this.wallDrawGroup.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#F0D39C' })));
  }

  public setViewMode(mode: ViewportViewMode): void {
    this.viewMode = mode;
    if (this.walkthroughMode && mode === '2d') {
      this.setWalkthroughMode(false);
    }

    if (mode === '2d') {
      // Pure overhead architectural blueprint drafting mode (narrow FOV minimizes perspective distortion)
      const box = this.computeBuildingBounds();
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const w = Math.max(120, this.container.clientWidth);
      const h = Math.max(120, this.container.clientHeight);
      const aspect = w / h;
      const targetFov = 22;
      const vFovRad = THREE.MathUtils.degToRad(targetFov);
      const span = Math.max(size.z * 1.18, (size.x * 1.18) / Math.max(0.5, aspect));
      const height = Math.max(14, (span / 2) / Math.tan(vFovRad / 2));

      this.orbitControls.enableRotate = false;
      this.orbitControls.minPolarAngle = 0.001;
      this.orbitControls.maxPolarAngle = 0.02;
      this.orbitControls.mouseButtons = {
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.orbitControls.maxDistance = Math.max(60, height * 2.5);
      this.transitionGoal = {
        pos: new THREE.Vector3(center.x, height, center.z + 0.05),
        target: new THREE.Vector3(center.x, this.getActiveFloorElevation(), center.z),
        fov: targetFov,
      };
      this.lastTickTime = performance.now();
    } else {
      this.orbitControls.enableRotate = true;
      this.orbitControls.minPolarAngle = 0;
      this.orbitControls.maxPolarAngle = Math.PI / 2 - 0.02;
      this.orbitControls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.fitAllRooms(true);
    }

    this.emitRoomLabels();
    this.requestRender();
  }

  private getActiveFloorElevation(): number {
    if (!this.currentScene) return 0;
    return getFloorElevation(this.currentScene, this.activeFloorId);
  }

  /**
   * Computes a bounding box framing every room across all floors AND the full build plot boundary.
   */
  public computeBuildingBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    if (!this.currentScene) {
      return box.set(new THREE.Vector3(-7, 0, -4.5), new THREE.Vector3(7, 3, 4.5));
    }
    const plot = getPlotBounds(this.currentScene);
    const floors = getSceneFloors(this.currentScene);
    const topFloor = floors[floors.length - 1];
    const maxY = Math.max(3.2, (topFloor?.elevation ?? 0) + (topFloor?.height ?? 3.0) + 0.3);

    // frame the house and its garden; the whole plot only while nothing is built yet
    if (this.currentScene.rooms.length === 0) {
      box.expandByPoint(new THREE.Vector3(-plot.width / 2, -0.2, -plot.depth / 2));
      box.expandByPoint(new THREE.Vector3(plot.width / 2, maxY, plot.depth / 2));
    }
    for (const g of this.currentScene.gardens ?? []) {
      box.expandByPoint(new THREE.Vector3(g.centerX - g.length / 2, -0.2, g.centerZ - g.width / 2));
      box.expandByPoint(new THREE.Vector3(g.centerX + g.length / 2, 1, g.centerZ + g.width / 2));
    }

    for (const room of this.currentScene.rooms) {
      const elev = getFloorElevation(this.currentScene, room.floorId);
      box.expandByPoint(
        new THREE.Vector3(room.centerX - room.length / 2, elev, room.centerZ - room.width / 2)
      );
      box.expandByPoint(
        new THREE.Vector3(
          room.centerX + room.length / 2,
          elev + room.wallHeight,
          room.centerZ + room.width / 2
        )
      );
    }
    return box;
  }

  /**
   * Frames 100% of the building & all rooms cleanly inside the viewport regardless of aspect ratio.
   */
  public fitAllRooms(animate = true): void {
    const w = Math.max(120, this.container.clientWidth);
    const h = Math.max(120, this.container.clientHeight);
    const aspect = w / h;
    const targetFov = focalLengthToVerticalFov(this.currentScene?.camera.focalLength ?? 32, aspect);

    const box = this.computeBuildingBounds();
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    // Perspective bounding distance using both vertical and horizontal FOV with generous framing margin
    const vFovRad = THREE.MathUtils.degToRad(targetFov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
    const radius = Math.hypot(size.x, size.y, size.z) * 0.5;
    const distV = (size.y * 0.55) / Math.tan(vFovRad / 2);
    const distH = (Math.max(size.x, size.z) * 0.62) / Math.tan(hFovRad / 2);
    const dist = Math.max(distV, distH, radius * 1.65) * 1.05;

    // Elevated architectural hero 3/4 view angle showing every room cleanly
    const dir = new THREE.Vector3(-0.52, 0.56, 0.84).normalize();
    const goalPos = center.clone().addScaledVector(dir, Math.max(8, dist));
    const goalTarget = new THREE.Vector3(center.x, Math.max(0.5, center.y * 0.45), center.z);

    if (this.walkthroughMode) {
      this.setWalkthroughMode(false);
    }

    this.orbitControls.maxDistance = Math.max(48, dist * 2.2);

    if (animate) {
      this.transitionGoal = { pos: goalPos, target: goalTarget, fov: targetFov };
      this.lastTickTime = performance.now();
    } else {
      this.transitionGoal = null;
      this.camera.fov = targetFov;
      this.camera.position.copy(goalPos);
      this.orbitControls.target.copy(goalTarget);
      this.camera.updateProjectionMatrix();
      this.orbitControls.update();
    }
    this.requestRender();
  }

  /** Smooth architectural orthographic-like angle presets (Top / Front / Side / 3D Iso) */
  public setStandardView(view: 'top' | 'front' | 'side' | 'iso'): void {
    if (view === 'iso') {
      this.fitAllRooms(true);
      return;
    }
    const w = Math.max(120, this.container.clientWidth);
    const h = Math.max(120, this.container.clientHeight);
    const aspect = w / h;
    const box = this.computeBuildingBounds();
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxSpan = Math.max(size.x, size.z, size.y * 1.4, 8);
    const targetFov = view === 'top' ? 28 : focalLengthToVerticalFov(35, aspect);
    const vFovRad = THREE.MathUtils.degToRad(targetFov);
    const dist = Math.max(11, (maxSpan * 0.72) / Math.tan(vFovRad / 2));

    if (this.walkthroughMode) {
      this.setWalkthroughMode(false);
    }

    let pos: THREE.Vector3;
    let target = new THREE.Vector3(center.x, view === 'top' ? this.getActiveFloorElevation() : Math.max(0.8, center.y * 0.48), center.z);
    if (view === 'top') {
      pos = new THREE.Vector3(center.x, Math.max(14, dist * 0.92), center.z + 0.08);
    } else if (view === 'front') {
      pos = new THREE.Vector3(center.x, target.y + size.y * 0.14, center.z + dist * 0.95);
    } else {
      // side elevation view
      pos = new THREE.Vector3(center.x + dist * 0.95, target.y + size.y * 0.14, center.z);
    }

    this.transitionGoal = { pos, target, fov: targetFov };
    this.lastTickTime = performance.now();
    this.requestRender();
  }

  /** Smooth dolly zoom in/out for mouse, trackpad, or touch comfort */
  public zoomCamera(factor: number): void {
    const target = this.orbitControls.target;
    const offset = this.camera.position.clone().sub(target);
    const currentLen = offset.length();
    const nextLen = THREE.MathUtils.clamp(currentLen * factor, 1.5, Math.max(48, this.orbitControls.maxDistance));
    offset.setLength(nextLen);
    this.transitionGoal = {
      pos: target.clone().add(offset),
      target: target.clone(),
      fov: this.camera.fov,
    };
    this.lastTickTime = performance.now();
    this.requestRender();
  }

  /**
   * Moves the camera straight inside a room at natural eye height so the user can glide around with arrows.
   */
  /** The corner of a room that is farthest from its furniture, as -1/1 signs. */
  private clearCorner(room: RoomEntity): [number, number] {
    const floorOf = (id?: string) => id ?? (this.currentScene ? getSceneFloors(this.currentScene)[0]?.id : undefined);
    const inside = (this.currentScene?.objects ?? []).filter((o) => floorOf(o.floorId) === floorOf(room.floorId)
      && Math.abs(o.position.x - room.centerX) < room.length / 2 && Math.abs(o.position.z - room.centerZ) < room.width / 2
      && o.baseDimensions.height > 0.1);
    const clear = ([sx, sz]: [number, number]) => Math.min(99, ...inside.map((o) => Math.hypot(
      o.position.x - (room.centerX + sx * room.length * 0.38), o.position.z - (room.centerZ + sz * room.width * 0.38))
      - Math.max(o.baseDimensions.width, o.baseDimensions.depth) / 2 - (o.baseDimensions.height > 1.3 ? 0.5 : 0)));
    const corners: [number, number][] = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
    return corners.sort((a, b) => clear(b) - clear(a))[0];
  }

  public enterRoom(room: RoomEntity): void {
    this.camera.fov = WALK_FOV;
    this.camera.updateProjectionMatrix();
    const elev = this.currentScene ? getFloorElevation(this.currentScene, room.floorId) : 0;
    const eyeY = elev + 1.62;
    this.transitionGoal = null;
    this.transformControls.detach();

    const [sx, sz] = this.clearCorner(room);
    this.camera.position.set(room.centerX + sx * room.length * 0.36, eyeY, room.centerZ + sz * room.width * 0.36);

    const lookTarget = new THREE.Vector3(room.centerX - sx * room.length * 0.2, eyeY - 0.35, room.centerZ - sz * room.width * 0.2);
    this.camera.lookAt(lookTarget);
    _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.walkYaw = _euler.y;
    this.walkPitch = THREE.MathUtils.clamp(_euler.x, -0.45, 0.45);
    this.walkVelForward = 0;
    this.walkVelStrafe = 0;
    this.walkVelYaw = 0;

    if (!this.walkthroughMode) {
      this.walkthroughMode = true;
      this.orbitControls.enabled = false;
      this.syncSelectionVisual();
    }
    this.requestRender();
  }

  public setWalkthroughMode(enabled: boolean): void {
    this.walkthroughMode = enabled;
    this.orbitControls.enabled = !enabled;
    this.transitionGoal = null;
    this.walkVelForward = 0;
    this.walkVelStrafe = 0;
    this.walkVelYaw = 0;
    this.camera.fov = enabled
      ? WALK_FOV
      : focalLengthToVerticalFov(this.currentScene?.camera.focalLength ?? 32, this.camera.aspect);
    this.camera.updateProjectionMatrix();
    if (enabled) {
      this.transformControls.detach();
      const eyeY = this.getActiveFloorElevation() + 1.62;
      this.camera.position.set(this.camera.position.x, eyeY, this.camera.position.z);
      _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.walkYaw = _euler.y;
      this.walkPitch = THREE.MathUtils.clamp(_euler.x, -0.45, 0.45);
    } else {
      this.walkKeys.clear();
      const forward = new THREE.Vector3(0, 0, -4).applyQuaternion(this.camera.quaternion);
      this.orbitControls.target.copy(this.camera.position).add(forward);
      this.orbitControls.target.y = Math.max(0.4, this.orbitControls.target.y);
      this.syncSelectionVisual();
    }
    this.requestRender();
  }

  public moveWalkthrough(forward: number, strafe: number): void {
    if (!this.walkthroughMode) {
      this.orbitVelForward += forward * 3.8;
      this.orbitVelStrafe += strafe * 3.8;
      return;
    }
    this.walkVelForward += forward * 2.6;
    this.walkVelStrafe += strafe * 2.6;
  }

  public turnWalkthrough(dir: number): void {
    if (!this.walkthroughMode) return;
    this.walkVelYaw += dir * 1.45;
  }

  private startNavLoop(): void {
    let last = performance.now();
    const step = () => {
      if (this.destroyed) return;
      if (this.recording) {
        this.navLoopId = window.setTimeout(step, 100);
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0.008, (now - last) / 1000));
      last = now;

      let keyF = 0;
      let keyS = 0;
      let keyTurn = 0;
      if (this.walkKeys.has('KeyW') || this.walkKeys.has('ArrowUp')) keyF += 1;
      if (this.walkKeys.has('KeyS') || this.walkKeys.has('ArrowDown')) keyF -= 1;
      // while walking, left/right arrows turn; outside walking they pan
      if (this.walkKeys.has('KeyD') || (!this.walkthroughMode && this.walkKeys.has('ArrowRight'))) keyS += 1;
      if (this.walkKeys.has('KeyA') || (!this.walkthroughMode && this.walkKeys.has('ArrowLeft'))) keyS -= 1;
      if (this.walkthroughMode && this.walkKeys.has('ArrowLeft')) keyTurn += 1;
      if (this.walkthroughMode && this.walkKeys.has('ArrowRight')) keyTurn -= 1;
      let changed = false;
      for (const c of this.facadeGroup.children) {
        // inside: ceilings always; outside: roof only once a facade is chosen; plan view: nothing
        const show = this.viewMode !== '2d' && (c.name !== 'ceiling' || this.walkthroughMode || (this.facade !== 'none' && this.floorViewMode !== 'ghost_below'));
        if (c.visible !== show) { c.visible = show; changed = true; }
      }
      if (changed) this.requestRender();
      if (this.walkKeys.has('KeyQ')) keyTurn += 1;
      if (this.walkKeys.has('KeyE')) keyTurn -= 1;

      const sprint = this.walkKeys.has('ShiftLeft') || this.walkKeys.has('ShiftRight') ? 1.85 : 1.0;

      if (this.walkthroughMode) {
        const maxSpeed = 1.9 * sprint;
        const targetF = keyF * maxSpeed;
        const targetS = keyS * maxSpeed;
        const targetYaw = keyTurn * 1.1;
        this.walkPitch = THREE.MathUtils.damp(this.walkPitch, this.walkDragging ? this.walkPitch : -0.06, 1.5, dt);

        this.walkVelForward = THREE.MathUtils.damp(this.walkVelForward, targetF, keyF !== 0 ? 10 : 8, dt);
        this.walkVelStrafe = THREE.MathUtils.damp(this.walkVelStrafe, targetS, keyS !== 0 ? 10 : 8, dt);
        this.walkVelYaw = THREE.MathUtils.damp(this.walkVelYaw, targetYaw, keyTurn !== 0 ? 11 : 9, dt);

        if (
          Math.abs(this.walkVelForward) > 0.015 ||
          Math.abs(this.walkVelStrafe) > 0.015 ||
          Math.abs(this.walkVelYaw) > 0.008
        ) {
          this.walkYaw += this.walkVelYaw * dt;
          _v3Dir.set(0, 0, -1).applyEuler(_euler.set(0, this.walkYaw, 0, 'YXZ'));
          _v3Right.crossVectors(_v3Dir, THREE.Object3D.DEFAULT_UP).normalize();

          // small sub-steps so a fast walk never tunnels through a wall
          for (let i = 0; i < 3; i++) {
            this.camera.position.addScaledVector(_v3Dir, (this.walkVelForward * dt) / 3);
            this.camera.position.addScaledVector(_v3Right, (this.walkVelStrafe * dt) / 3);
            if (!this.onStair) this.collideWithWalls();
          }

          // Soft-clamp walkthrough position inside the full build plot so user glides cleanly inside rooms
          if (this.currentScene) {
            const plot = getPlotBounds(this.currentScene);
            const clamped = clampPointToPlot(plot, this.camera.position.x, this.camera.position.z, 0.28, 0.28);
            this.camera.position.x = clamped.x;
            this.camera.position.z = clamped.z;
          }

          const stairY = this.climbStairs() ?? this.entryHeight();
          this.camera.position.y = THREE.MathUtils.damp(
            this.camera.position.y,
            stairY ?? this.getActiveFloorElevation() + 1.62,
            10,
            dt
          );
          _euler.set(this.walkPitch, this.walkYaw, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          this.camera.quaternion.copy(_quat);
          this.requestRender();
        }
      } else {
        // Smooth Orbit ground-plane panning with Arrow Keys / WASD even outside walkthrough mode
        const panSpeed = 6.2 * sprint;
        this.orbitVelForward = THREE.MathUtils.damp(this.orbitVelForward, keyF * panSpeed, keyF !== 0 ? 9 : 8, dt);
        this.orbitVelStrafe = THREE.MathUtils.damp(this.orbitVelStrafe, keyS * panSpeed, keyS !== 0 ? 9 : 8, dt);

        if (Math.abs(this.orbitVelForward) > 0.02 || Math.abs(this.orbitVelStrafe) > 0.02) {
          this.transitionGoal = null;
          _v3Dir.subVectors(this.orbitControls.target, this.camera.position);
          _v3Dir.y = 0;
          if (_v3Dir.lengthSq() < 0.001) _v3Dir.set(0, 0, -1);
          _v3Dir.normalize();
          _v3Right.crossVectors(_v3Dir, THREE.Object3D.DEFAULT_UP).normalize();

          const dx = (_v3Dir.x * this.orbitVelForward + _v3Right.x * this.orbitVelStrafe) * dt;
          const dz = (_v3Dir.z * this.orbitVelForward + _v3Right.z * this.orbitVelStrafe) * dt;
          this.camera.position.x += dx;
          this.camera.position.z += dz;
          this.orbitControls.target.x += dx;
          this.orbitControls.target.z += dz;
          this.requestRender();
        }
      }

      this.navLoopId = window.setTimeout(step, this.isSoftwareGl ? 65 : 16);
    };
    this.navLoopId = window.setTimeout(step, 16);
  }

  /** Keeps the walker out of walls; doorways stay open. */
  private collideWithWalls(): void {
    if (!this.currentScene) return;
    const ground = getSceneFloors(this.currentScene)[0]?.id ?? DEFAULT_FLOOR_ID;
    const p = this.camera.position;
    const radius = 0.2;
    for (const wall of this.currentScene.walls) {
      if ((wall.floorId ?? ground) !== this.activeFloorId) continue;
      const dx = wall.end.x - wall.start.x, dz = wall.end.z - wall.start.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const along = ((p.x - wall.start.x) * dx + (p.z - wall.start.z) * dz) / len;
      if (wall.openings.some((o) => o.type !== 'window' && Math.abs(along - o.offset) < o.width / 2 - 0.08)) continue;
      const t = THREE.MathUtils.clamp(along, 0, len) / len;
      const nx = p.x - (wall.start.x + dx * t), nz = p.z - (wall.start.z + dz * t);
      const dist = Math.hypot(nx, nz);
      const min = radius + wall.thickness / 2;
      if (dist >= min || dist < 1e-4) continue;
      p.x += (nx / dist) * (min - dist);
      p.z += (nz / dist) * (min - dist);
    }
  }

  /** Still photos: each floor from above, then every room as a cut-away model and from inside. */
  public async takePhotos(onProgress: (ratio: number) => void): Promise<HousePhoto[]> {
    const scene = this.currentScene;
    if (!scene || scene.rooms.length === 0) throw new Error('مفيش أوض لسه عشان أصورها');

    const W = 2400, H = 1500;
    this.facadeGroup.visible = false;
    const floors = getSceneFloors(scene);
    const floorOf = (id?: string) => id ?? floors[0].id;
    const floorName = (i: number) => ['الدور الأرضي', 'الدور الأول', 'الدور التاني'][i] ?? `الدور ${i}`;
    const prev = {
      floor: this.activeFloorId, mode: this.floorViewMode, pos: this.camera.position.clone(),
      quat: this.camera.quaternion.clone(), fov: this.camera.fov, ratio: this.renderer.getPixelRatio(),
      grid: this.gridHelper.visible, helpers: this.helpersGroup.visible,
    };
    this.setWalkthroughMode(false);
    this.transformControls.detach();
    this.orbitControls.enabled = false;
    this.recording = true;

    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d')!;
    const photos: HousePhoto[] = [];

    const load = (data: BuildWiseSceneV1, floorId: string, outside: boolean) => {
      this.activeFloorId = floorId;
      this.floorViewMode = 'active_only';
      this.rebuildGeometry(data);
      this.groundPlane.visible = outside;
      this.plotGroup.visible = outside;
      this.gardensGroup.visible = outside;
      this.renderer.shadowMap.needsUpdate = true;
    };
    const shoot = (title: string, detail: string, fov: number, from: THREE.Vector3, to: THREE.Vector3) => {
      this.camera.fov = fov;
      this.camera.position.copy(from);
      this.camera.lookAt(to);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      ctx.drawImage(this.renderer.domElement, 0, 0, W, H);
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.font = '600 40px sans-serif';
      const wide = Math.max(ctx.measureText(title).width, 320) + 64;
      ctx.fillStyle = 'rgba(13,16,21,0.82)';
      ctx.fillRect(W - wide - 24, H - 140, wide, 116);
      ctx.fillStyle = '#F4F2EE';
      ctx.fillText(title, W - 56, H - 86);
      ctx.fillStyle = '#E5C896';
      ctx.font = '26px sans-serif';
      ctx.fillText(detail, W - 56, H - 46);
      photos.push({ title, detail, url: out.toDataURL('image/jpeg', 0.92) });
    };
    /** Distance that keeps a sphere of this radius inside the frame. */
    const fit = (radius: number, fov: number) => radius / Math.sin(THREE.MathUtils.degToRad(fov) / 2);

    try {
      this.gridHelper.visible = false;
      this.helpersGroup.visible = false;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(W, H, false);
      this.camera.aspect = W / H;
      this.scene.fog = null;
      this.renderer.toneMappingExposure *= 0.82;

      let done = 0;
      for (const floor of floors) {
        const rooms = scene.rooms.filter((r) => floorOf(r.floorId) === floor.id);
        if (!rooms.length) continue;
        const x0 = Math.min(...rooms.map((r) => r.centerX - r.length / 2)), x1 = Math.max(...rooms.map((r) => r.centerX + r.length / 2));
        const z0 = Math.min(...rooms.map((r) => r.centerZ - r.width / 2)), z1 = Math.max(...rooms.map((r) => r.centerZ + r.width / 2));
        // report sheet: orthographic-like top view + 2D plan
        load(scene, floor.id, false);
        {
          const b = sheetBounds(rooms), fov = 16, aspect = SHEET.half / SHEET.H;
          const span = Math.max(b.z1 - b.z0, (b.x1 - b.x0) / aspect) * 1.14;
          const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(fov) / 2);
          const saved = { up: this.camera.up.clone(), far: this.camera.far, background: this.scene.background };
          this.scene.background = new THREE.Color('#ffffff');
          this.renderer.setSize(SHEET.half, SHEET.H, false);
          this.camera.aspect = aspect;
          this.camera.fov = fov;
          this.camera.far = dist + 100;
          this.camera.up.set(0, 0, -1);
          this.camera.position.set((b.x0 + b.x1) / 2, floor.elevation + dist, (b.z0 + b.z1) / 2);
          this.camera.lookAt((b.x0 + b.x1) / 2, floor.elevation, (b.z0 + b.z1) / 2);
          this.camera.updateProjectionMatrix();
          this.renderer.render(this.scene, this.camera);
          drawPlanSheet(ctx, this.renderer.domElement, {
            rooms,
            walls: scene.walls.filter((w) => floorOf(w.floorId) === floor.id),
            objects: scene.objects.filter((o) => floorOf(o.floorId) === floor.id),
          }, `${scene.projectName} - ${floorName(floor.index)}`);
          photos.push({ title: floorName(floor.index), detail: 'المخطط', url: out.toDataURL('image/jpeg', 0.94), plan: true });
          this.camera.up.copy(saved.up);
          this.camera.far = saved.far;
          this.camera.aspect = W / H;
          this.scene.background = saved.background;
          this.renderer.setSize(W, H, false);
        }

        load(scene, floor.id, floor.index === 0);
        const middle = new THREE.Vector3((x0 + x1) / 2, floor.elevation, (z0 + z1) / 2);
        const far = fit(Math.hypot(x1 - x0, z1 - z0) / 2, 30) * 0.9;
        shoot(floorName(floor.index), 'كل الأوض من فوق', 30, middle.clone().add(new THREE.Vector3(0, far * 0.9, far * 0.44)), middle);

        for (const r of rooms) {
          onProgress(done++ / scene.rooms.length);
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (this.destroyed) throw new Error('التصوير اتلغى');
          const size = `${r.length.toFixed(1)} × ${r.width.toFixed(1)} م، ${(r.length * r.width).toFixed(1)} م²`;
          const [sx, sz] = this.clearCorner(r);
          const inside = (x: number, z: number, pad: number) =>
            Math.abs(x - r.centerX) <= r.length / 2 + pad && Math.abs(z - r.centerZ) <= r.width / 2 + pad;
          const mine = scene.walls.filter((w) => floorOf(w.floorId) === floor.id && (r.wallIds.length
            ? r.wallIds.includes(w.id)
            : inside(w.start.x, w.start.z, 0.2) && inside(w.end.x, w.end.z, 0.2)));
          // cut-away: leave out the two walls on the camera's side, so the whole room shows
          const back = mine.filter((w) => ((w.start.x + w.end.x) / 2 - r.centerX) * sx < r.length / 2 - 0.2
            && ((w.start.z + w.end.z) / 2 - r.centerZ) * sz < r.width / 2 - 0.2);
          load({
            ...scene, rooms: [r], walls: back, columns: [], gardens: [],
            objects: scene.objects.filter((o) => floorOf(o.floorId) === floor.id && inside(o.position.x, o.position.z, 0.05)),
          }, floor.id, false);
          const centre = new THREE.Vector3(r.centerX, floor.elevation + 0.9, r.centerZ);
          const dist = fit(Math.hypot(r.length, r.width, 2.6) / 2, 28) * 0.92;
          const dir = new THREE.Vector3(sx * 0.55, 0.72, sz * 0.55).normalize();
          shoot(r.name, size, 28, centre.clone().addScaledVector(dir, dist), centre);

          // from inside, with a ceiling that doesn't block the light
          load({ ...scene, rooms: scene.rooms.map((x) => (x.id === r.id ? { ...x, showCeiling: true } : x)) }, floor.id, floor.index === 0);
          this.roomsGroup.traverse((m) => { if (m.position.y > 2) m.castShadow = false; });
          shoot(r.name, 'من جوه الأوضة', 84,
            new THREE.Vector3(r.centerX + sx * (r.length / 2 - 0.25), floor.elevation + 1.75, r.centerZ + sz * (r.width / 2 - 0.25)),
            new THREE.Vector3(r.centerX - sx * r.length * 0.22, floor.elevation + 0.75, r.centerZ - sz * r.width * 0.22));
        }
      }
      onProgress(1);
      return photos;
    } finally {
      this.recording = false;
      if (!this.destroyed) {
        this.activeFloorId = prev.floor;
        this.floorViewMode = prev.mode;
        this.groundPlane.visible = this.plotGroup.visible = this.gardensGroup.visible = true;
        this.rebuildGeometry(scene);
        this.applyLighting(scene.lighting);
        this.gridHelper.visible = prev.grid;
        this.helpersGroup.visible = prev.helpers;
        this.renderer.setPixelRatio(prev.ratio);
        this.camera.position.copy(prev.pos);
        this.camera.quaternion.copy(prev.quat);
        this.camera.fov = prev.fov;
        this.orbitControls.enabled = true;
        this.handleResize();
      }
    }
  }

  public applyCameraPreset(preset: CameraPreset): void {
    const w = Math.max(100, this.container.clientWidth);
    const h = Math.max(100, this.container.clientHeight);
    if (this.walkthroughMode) {
      this.setWalkthroughMode(false);
    }
    this.transitionGoal = {
      pos: new THREE.Vector3(preset.position.x, preset.position.y, preset.position.z),
      target: new THREE.Vector3(preset.target.x, preset.target.y, preset.target.z),
      fov: focalLengthToVerticalFov(preset.focalLength, w / h),
    };
    this.lastTickTime = performance.now();
    this.requestRender();
  }

  public getCameraState(): { position: Vector3Tuple; target: Vector3Tuple; focalLength: number } {
    const w = Math.max(100, this.container.clientWidth);
    const h = Math.max(100, this.container.clientHeight);
    const sensorH = 36 / Math.max(0.75, w / h);
    const focal = sensorH / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    return {
      position: {
        x: Number(this.camera.position.x.toFixed(3)),
        y: Number(this.camera.position.y.toFixed(3)),
        z: Number(this.camera.position.z.toFixed(3)),
      },
      target: {
        x: Number(this.orbitControls.target.x.toFixed(3)),
        y: Number(this.orbitControls.target.y.toFixed(3)),
        z: Number(this.orbitControls.target.z.toFixed(3)),
      },
      focalLength: Number(THREE.MathUtils.clamp(focal, 18, 85).toFixed(1)),
    };
  }

  /** Real Stage A synchronous WebGL snapshot capture (never faked Cycles). */
  public captureSnapshot(width = 1600, height = 900): string {
    const prevW = this.container.clientWidth;
    const prevH = this.container.clientHeight;
    const prevHelperVis = this.helpersGroup.visible;
    const prevGridVis = this.gridHelper.visible;
    const gizmoHelper = this.transformControls.getHelper();
    const prevGizmoVis = gizmoHelper.visible;

    this.helpersGroup.visible = false;
    this.gridHelper.visible = false;
    gizmoHelper.visible = false;

    const prevAspect = this.camera.aspect;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');

    // Restore live viewport
    this.camera.aspect = prevAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(prevW, prevH, true);
    this.helpersGroup.visible = prevHelperVis;
    this.gridHelper.visible = prevGridVis;
    gizmoHelper.visible = prevGizmoVis;
    this.requestRender();
    return dataUrl;
  }

  private handlePointerDown(e: PointerEvent): void {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    if (this.walkthroughMode) {
      this.walkDragging = true;
      this.walkLastPointer = { x: e.clientX, y: e.clientY };
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.walkthroughMode && this.walkDragging) {
      const dx = e.clientX - this.walkLastPointer.x;
      const dy = e.clientY - this.walkLastPointer.y;
      this.walkLastPointer = { x: e.clientX, y: e.clientY };
      this.walkYaw -= dx * 0.0045;
      this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - dy * 0.004, -0.75, 0.75);
      _euler.set(this.walkPitch, this.walkYaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      this.camera.quaternion.copy(_quat);
      this.requestRender();
      return;
    }

    if (this.wallDrawActive && e.target === this.renderer.domElement) {
      const raw = this.intersectFloorPoint(e.clientX, e.clientY);
      if (raw) {
        const snapped = this.snapWallPoint(raw.x, raw.z);
        this.renderWallDrawGhost(snapped);
        const len = this.wallDrawStart
          ? Number(Math.hypot(snapped.x - this.wallDrawStart.x, snapped.z - this.wallDrawStart.z).toFixed(2))
          : 0;
        const angleDeg = this.wallDrawStart
          ? Number(((Math.atan2(snapped.z - this.wallDrawStart.z, snapped.x - this.wallDrawStart.x) * 180) / Math.PI).toFixed(1))
          : 0;
        this.callbacks.onWallDrawPreview?.({
          hasStart: Boolean(this.wallDrawStart),
          start: this.wallDrawStart ?? undefined,
          current: { x: snapped.x, z: snapped.z },
          lengthMeters: len,
          angleDeg,
          snappedToVertex: snapped.snappedToVertex,
        });
        this.requestRender();
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    this.walkDragging = false;
    if (e.target !== this.renderer.domElement) return;
    if (this.isDraggingGizmo) return;

    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moved > 5 || this.walkthroughMode) return;

    if (this.wallDrawActive) {
      const raw = this.intersectFloorPoint(e.clientX, e.clientY);
      if (raw) {
        const snapped = this.snapWallPoint(raw.x, raw.z);
        if (!this.wallDrawStart) {
          this.wallDrawStart = { x: snapped.x, z: snapped.z };
          this.renderWallDrawGhost(snapped);
          this.callbacks.onWallDrawPreview?.({
            hasStart: true,
            start: this.wallDrawStart,
            current: { x: snapped.x, z: snapped.z },
            lengthMeters: 0,
            angleDeg: 0,
            snappedToVertex: snapped.snappedToVertex,
          });
        } else {
          const dist = Math.hypot(snapped.x - this.wallDrawStart.x, snapped.z - this.wallDrawStart.z);
          if (dist >= 0.35) {
            const segStart = { ...this.wallDrawStart };
            const segEnd = { x: snapped.x, z: snapped.z };
            this.callbacks.onWallDrawn?.(segStart, segEnd);
            // Chain drawing smoothly so connected rooms & corridors take seconds!
            this.wallDrawStart = segEnd;
            this.renderWallDrawGhost(snapped);
            this.callbacks.onWallDrawPreview?.({
              hasStart: true,
              start: segEnd,
              current: segEnd,
              lengthMeters: 0,
              angleDeg: 0,
              snappedToVertex: snapped.snappedToVertex,
            });
          }
        }
        this.requestRender();
      }
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    if (this.measureActive) {
      const targets = [this.roomsGroup, this.wallsGroup, this.gardensGroup, this.groundPlane];
      const hits = this.raycaster.intersectObjects(targets, true);
      if (hits.length > 0) {
        const pt = hits[0].point.clone();
        if (this.measurePoints.length >= 2) {
          this.measurePoints = [];
          this.clearMeasureVisuals();
        }
        this.measurePoints.push(pt);
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 16, 16),
          new THREE.MeshBasicMaterial({ color: '#C9A36A' })
        );
        dot.position.copy(pt);
        this.measureGroup.add(dot);

        if (this.measurePoints.length === 2) {
          const [a, b] = this.measurePoints;
          const lineGeo = new THREE.BufferGeometry().setFromPoints([a, b]);
          const lineMat = new THREE.LineBasicMaterial({ color: '#C9A36A' });
          this.measureGroup.add(new THREE.Line(lineGeo, lineMat));
          this.callbacks.onMeasureUpdate({
            start: { x: a.x, y: a.y, z: a.z },
            end: { x: b.x, y: b.y, z: b.z },
            distanceMeters: Number(a.distanceTo(b).toFixed(3)),
          });
        }
        this.requestRender();
      }
      return;
    }

    const pickables = [
      this.objectsGroup,
      this.columnsGroup,
      this.wallsGroup,
      this.roomsGroup,
      this.gardensGroup,
    ];
    const hits = this.raycaster.intersectObjects(pickables, true);
    if (hits.length === 0) {
      this.callbacks.onSelect(null);
      return;
    }

    const meta = hits[0].object.userData;
    if (meta.entityType === 'object' && meta.entityId) {
      this.callbacks.onSelect({ type: 'object', id: meta.entityId });
    } else if (meta.entityType === 'opening' && meta.entityId && meta.wallId) {
      this.callbacks.onSelect({ type: 'opening', id: meta.entityId, wallId: meta.wallId });
    } else if (meta.entityType === 'column' && meta.entityId) {
      this.callbacks.onSelect({ type: 'column', id: meta.entityId });
    } else if (meta.entityType === 'wall' && meta.entityId) {
      this.callbacks.onSelect({ type: 'wall', id: meta.entityId });
    } else if (meta.entityType === 'room' && meta.entityId) {
      this.callbacks.onSelect({ type: 'room', id: meta.entityId });
    } else if (meta.entityType === 'garden' && meta.entityId) {
      this.callbacks.onSelect({ type: 'garden', id: meta.entityId });
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
    }
    this.walkKeys.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.walkKeys.delete(e.code);
  }

  /** Labels re-render React, so they are refreshed at most ~12 times a second. */
  private scheduleRoomLabels(): void {
    if (this.labelTimer) return;
    this.labelTimer = window.setTimeout(() => {
      this.labelTimer = 0;
      if (!this.destroyed) this.emitRoomLabels();
    }, 80);
  }

  private emitRoomLabels(): void {
    if (!this.showDimensions || !this.currentScene || this.walkthroughMode) {
      this.callbacks.onRoomLabels([]);
      this.callbacks.onWallLabels?.([]);
      return;
    }
    const floors = getSceneFloors(this.currentScene);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const labels: RoomLabelProjection[] = this.currentScene.rooms
      .filter((room) => {
        if (this.floorViewMode === 'all' && this.viewMode === '3d') return true;
        const fid = room.floorId ?? floors[0]?.id ?? DEFAULT_FLOOR_ID;
        return fid === this.activeFloorId;
      })
      .map((room) => {
        const elev = getFloorElevation(this.currentScene!, room.floorId);
        _v3A.set(room.centerX, elev + 0.25, room.centerZ).project(this.camera);
        const visible = _v3A.z < 1 && _v3A.x >= -1 && _v3A.x <= 1 && _v3A.y >= -1 && _v3A.y <= 1;
        return {
          id: room.id,
          name: room.name,
          dimensions: `${room.length.toFixed(1)} × ${room.width.toFixed(1)} m`,
          areaSqm: Number((room.length * room.width).toFixed(1)),
          x: ((_v3A.x + 1) / 2) * w,
          y: (-(_v3A.y - 1) / 2) * h,
          visible,
        };
      });
    this.callbacks.onRoomLabels(labels);

    // Emit crisp wall length dimensions when in 2D Plan mode or actively drawing walls
    if (this.viewMode === '2d' || this.wallDrawActive) {
      const defaultFid = floors[0]?.id ?? DEFAULT_FLOOR_ID;
      const wallLabels: WallLabelProjection[] = this.currentScene.walls
        .filter((wall) => (wall.floorId ?? defaultFid) === this.activeFloorId)
        .map((wall) => {
          const elev = getFloorElevation(this.currentScene!, wall.floorId);
          const len = Math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z);
          _v3A
            .set((wall.start.x + wall.end.x) / 2, elev + wall.height + 0.15, (wall.start.z + wall.end.z) / 2)
            .project(this.camera);
          const visible = _v3A.z < 1 && _v3A.x >= -1 && _v3A.x <= 1 && _v3A.y >= -1 && _v3A.y <= 1;
          return {
            id: wall.id,
            lengthLabel: `${len.toFixed(2)} m`,
            x: ((_v3A.x + 1) / 2) * w,
            y: (-(_v3A.y - 1) / 2) * h,
            visible,
          };
        });
      this.callbacks.onWallLabels?.(wallLabels);
    } else {
      this.callbacks.onWallLabels?.([]);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender(): void {
    if (this.destroyed || this.recording) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.destroyed) return;
      this.renderDirty = false;
      if (this.recording) {
        this.renderBusy = false;
        return;
      }

      if (this.transitionGoal) {
        const now = performance.now();
        const dt = Math.min(0.08, Math.max(0.008, (now - this.lastTickTime) / 1000));
        this.lastTickTime = now;
        const lambda = 7.5;
        this.camera.position.set(
          THREE.MathUtils.damp(this.camera.position.x, this.transitionGoal.pos.x, lambda, dt),
          THREE.MathUtils.damp(this.camera.position.y, this.transitionGoal.pos.y, lambda, dt),
          THREE.MathUtils.damp(this.camera.position.z, this.transitionGoal.pos.z, lambda, dt)
        );
        this.orbitControls.target.set(
          THREE.MathUtils.damp(this.orbitControls.target.x, this.transitionGoal.target.x, lambda, dt),
          THREE.MathUtils.damp(this.orbitControls.target.y, this.transitionGoal.target.y, lambda, dt),
          THREE.MathUtils.damp(this.orbitControls.target.z, this.transitionGoal.target.z, lambda, dt)
        );
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.transitionGoal.fov, lambda, dt);
        this.camera.updateProjectionMatrix();

        const posDist = _v3B.copy(this.camera.position).distanceTo(this.transitionGoal.pos);
        if (posDist < 0.03) {
          this.camera.position.copy(this.transitionGoal.pos);
          this.orbitControls.target.copy(this.transitionGoal.target);
          this.camera.fov = this.transitionGoal.fov;
          this.camera.updateProjectionMatrix();
          this.transitionGoal = null;
        } else {
          this.renderDirty = true;
        }
      }

      if (!this.walkthroughMode) {
        this.orbitControls.update();
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        const dist = this.walkthroughMode ? 0 : this.camera.position.distanceTo(this.orbitControls.target);
        this.scene.fog.density = this.fogBase * Math.min(1, 16 / Math.max(1, dist));
      }
      this.renderer.render(this.scene, this.camera);
      this.scheduleRoomLabels();

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty && !this.destroyed) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearTimeout(this.navLoopId);
    clearTimeout(this.labelTimer);
    this.resizeObserver.disconnect();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    canvas.removeEventListener('webglcontextlost', this.boundContextLost);
    canvas.removeEventListener('webglcontextrestored', this.boundContextRestored);

    this.transformControls.dispose();
    this.orbitControls.dispose();
    disposeGroup(this.plotGroup);
    disposeGroup(this.gardensGroup);
    disposeGroup(this.roomsGroup);
    disposeGroup(this.wallsGroup);
    disposeGroup(this.columnsGroup);
    disposeGroup(this.objectsGroup);
    disposeGroup(this.measureGroup);
    disposeGroup(this.wallDrawGroup);
    this.groundPlane.geometry.dispose();
    (this.groundPlane.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
