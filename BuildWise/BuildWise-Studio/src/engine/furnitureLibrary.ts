import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import type { SceneObjectEntity } from '../types/scene.ts';
import { createThreeMaterial } from './proceduralTextures.ts';
import { cloneMaterial } from '../data/catalog.ts';

function enableShadows(group: THREE.Group, cast = true, receive = true) {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

function addMesh(
  parent: THREE.Group,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function buildFurnitureGroup(
  obj: SceneObjectEntity,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  g.name = `object_${obj.id}`;

  const primary = createThreeMaterial(obj.primaryMaterial, maxAnisotropy, isSoftwareGl);
  const secondary = createThreeMaterial(
    obj.secondaryMaterial ?? cloneMaterial('mat_wood_walnut'),
    maxAnisotropy,
    isSoftwareGl
  );
  const accent = createThreeMaterial(
    obj.accentMaterial ?? cloneMaterial('mat_metal_brass'),
    maxAnisotropy,
    isSoftwareGl
  );
  const glassMat = createThreeMaterial(cloneMaterial('mat_glass_clear'), maxAnisotropy, isSoftwareGl);

  switch (obj.modelKey) {
    case 'sofa_sectional': {
      // Recessed solid timber plinth
      addMesh(g, new THREE.BoxGeometry(2.86, 0.08, 0.86), secondary, 0, 0.04, -0.4);
      addMesh(g, new THREE.BoxGeometry(0.96, 0.08, 1.66), secondary, 0.94, 0.04, 0.0);
      // Lower tailored deck
      addMesh(g, new RoundedBoxGeometry(2.94, 0.14, 0.94, 3, 0.03), primary, 0, 0.15, -0.42);
      addMesh(g, new RoundedBoxGeometry(1.02, 0.14, 1.72, 3, 0.03), primary, 0.95, 0.15, 0.0);
      // Plush seat cushions (3 across main + chaise extension)
      addMesh(g, new RoundedBoxGeometry(0.86, 0.18, 0.82, 4, 0.05), primary, -0.9, 0.31, -0.38);
      addMesh(g, new RoundedBoxGeometry(0.88, 0.18, 0.82, 4, 0.05), primary, 0.0, 0.31, -0.38);
      addMesh(g, new RoundedBoxGeometry(0.92, 0.18, 1.56, 4, 0.05), primary, 0.95, 0.31, 0.04);
      // Back frame & side armrests
      addMesh(g, new RoundedBoxGeometry(2.95, 0.62, 0.18, 3, 0.04), primary, 0, 0.39, -0.8);
      addMesh(g, new RoundedBoxGeometry(0.22, 0.5, 0.94, 3, 0.04), primary, -1.37, 0.33, -0.42);
      addMesh(g, new RoundedBoxGeometry(0.2, 0.5, 0.98, 3, 0.04), primary, 1.38, 0.33, -0.39);
      // Angled loose back cushions
      for (const cx of [-0.9, 0.0, 0.88]) {
        addMesh(g, new RoundedBoxGeometry(0.8, 0.42, 0.16, 4, 0.05), primary, cx, 0.56, -0.62, -0.18, 0, 0);
      }
      // Accent throw pillows
      addMesh(g, new RoundedBoxGeometry(0.38, 0.34, 0.11, 4, 0.04), accent, -1.08, 0.54, -0.45, -0.22, 0.45, 0.12);
      addMesh(g, new RoundedBoxGeometry(0.34, 0.32, 0.1, 4, 0.04), accent, 1.12, 0.54, -0.42, -0.2, -0.4, -0.1);
      break;
    }

    case 'sofa_modern_3seat': {
      // Tapered steel legs
      for (const lx of [-1.05, 1.05]) {
        for (const lz of [-0.34, 0.34]) {
          addMesh(g, new THREE.CylinderGeometry(0.018, 0.012, 0.14, 16), secondary, lx, 0.07, lz);
        }
      }
      addMesh(g, new RoundedBoxGeometry(2.34, 0.14, 0.92, 3, 0.025), primary, 0, 0.21, 0);
      // 3 deep seat cushions
      for (const cx of [-0.66, 0, 0.66]) {
        addMesh(g, new RoundedBoxGeometry(0.64, 0.16, 0.78, 4, 0.045), primary, cx, 0.36, 0.04);
        addMesh(g, new RoundedBoxGeometry(0.63, 0.38, 0.14, 4, 0.045), primary, cx, 0.58, -0.3, -0.16, 0, 0);
      }
      addMesh(g, new RoundedBoxGeometry(2.35, 0.56, 0.16, 3, 0.03), primary, 0, 0.42, -0.4);
      addMesh(g, new RoundedBoxGeometry(0.18, 0.46, 0.92, 3, 0.03), primary, -1.09, 0.37, 0);
      addMesh(g, new RoundedBoxGeometry(0.18, 0.46, 0.92, 3, 0.03), primary, 1.09, 0.37, 0);
      addMesh(g, new RoundedBoxGeometry(0.36, 0.34, 0.11, 4, 0.04), accent, -0.84, 0.56, -0.12, -0.2, 0.5, 0.1);
      break;
    }

    case 'bed_platform_queen': {
      // Recessed dark plinth base
      addMesh(g, new THREE.BoxGeometry(1.76, 0.14, 2.02), secondary, 0, 0.07, 0.02);
      // Wide floating timber platform deck
      addMesh(g, new RoundedBoxGeometry(1.94, 0.12, 2.22, 2, 0.015), secondary, 0, 0.2, 0.04);
      // Channel-tufted tall upholstered headboard
      addMesh(g, new RoundedBoxGeometry(2.05, 1.08, 0.12, 3, 0.03), primary, 0, 0.62, -1.06);
      for (let i = -3; i <= 3; i++) {
        addMesh(g, new RoundedBoxGeometry(0.24, 0.96, 0.05, 3, 0.02), primary, i * 0.26, 0.63, -0.98);
      }
      // Mattress
      addMesh(g, new RoundedBoxGeometry(1.64, 0.26, 1.98, 4, 0.05), primary, 0, 0.39, 0.02);
      // Folded duvet blanket covering lower 2/3
      addMesh(g, new RoundedBoxGeometry(1.72, 0.3, 1.32, 4, 0.07), accent, 0, 0.41, 0.36);
      // Fold-over sheet cuff
      addMesh(g, new RoundedBoxGeometry(1.68, 0.08, 0.28, 3, 0.03), primary, 0, 0.54, -0.24);
      // Four layered pillows
      for (const px of [-0.42, 0.42]) {
        addMesh(g, new RoundedBoxGeometry(0.68, 0.16, 0.44, 4, 0.06), primary, px, 0.58, -0.74, 0.22, 0, 0);
        addMesh(g, new RoundedBoxGeometry(0.46, 0.14, 0.3, 4, 0.05), accent, px, 0.58, -0.48, 0.35, 0, 0);
      }
      break;
    }

    case 'chair_lounge': {
      // Splayed sculpted walnut frame legs
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.016, 0.42, 16), secondary, -0.32, 0.2, 0.26, 0.18, 0, -0.06);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.016, 0.42, 16), secondary, 0.32, 0.2, 0.26, 0.18, 0, 0.06);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.016, 0.46, 16), secondary, -0.3, 0.22, -0.26, -0.28, 0, -0.05);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.016, 0.46, 16), secondary, 0.3, 0.22, -0.26, -0.28, 0, 0.05);
      // Timber armrests
      addMesh(g, new RoundedBoxGeometry(0.055, 0.032, 0.56, 2, 0.01), secondary, -0.34, 0.54, 0.0, 0.05, 0, 0);
      addMesh(g, new RoundedBoxGeometry(0.055, 0.032, 0.56, 2, 0.01), secondary, 0.34, 0.54, 0.0, 0.05, 0, 0);
      addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.19, 14), secondary, -0.34, 0.44, 0.24);
      addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.19, 14), secondary, 0.34, 0.44, 0.24);
      // Deep reclined seat & backrest cushions
      addMesh(g, new RoundedBoxGeometry(0.64, 0.11, 0.58, 4, 0.04), primary, 0, 0.35, 0.03, -0.1, 0, 0);
      addMesh(g, new RoundedBoxGeometry(0.64, 0.44, 0.1, 4, 0.04), primary, 0, 0.58, -0.26, -0.28, 0, 0);
      break;
    }

    case 'chair_dining': {
      // Tapered angled legs
      addMesh(g, new THREE.CylinderGeometry(0.017, 0.011, 0.45, 14), primary, -0.21, 0.225, 0.2, 0.06, 0, -0.05);
      addMesh(g, new THREE.CylinderGeometry(0.017, 0.011, 0.45, 14), primary, 0.21, 0.225, 0.2, 0.06, 0, 0.05);
      addMesh(g, new THREE.CylinderGeometry(0.018, 0.012, 0.76, 14), primary, -0.21, 0.38, -0.21, -0.09, 0, -0.04);
      addMesh(g, new THREE.CylinderGeometry(0.018, 0.012, 0.76, 14), primary, 0.21, 0.38, -0.21, -0.09, 0, 0.04);
      // Perimeter apron & woven seat pad
      addMesh(g, new RoundedBoxGeometry(0.46, 0.04, 0.44, 2, 0.01), primary, 0, 0.44, 0);
      addMesh(g, new RoundedBoxGeometry(0.43, 0.035, 0.41, 3, 0.015), secondary, 0, 0.468, 0.01);
      // Steam-bent curved backrest rail
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.24, 0.73, -0.14),
        new THREE.Vector3(-0.16, 0.76, -0.26),
        new THREE.Vector3(0, 0.77, -0.28),
        new THREE.Vector3(0.16, 0.76, -0.26),
        new THREE.Vector3(0.24, 0.73, -0.14),
      ]);
      addMesh(g, new THREE.TubeGeometry(curve, 24, 0.024, 12, false), primary, 0, 0, 0);
      // Central wishbone spine
      addMesh(g, new THREE.CylinderGeometry(0.01, 0.01, 0.3, 12), primary, 0, 0.59, -0.24, -0.16, 0, 0);
      break;
    }

    case 'table_dining_oak': {
      // Chamfered thick plank slab top
      addMesh(g, new RoundedBoxGeometry(2.2, 0.055, 1.0, 3, 0.014), primary, 0, 0.722, 0);
      // Recessed steel apron beam
      addMesh(g, new THREE.BoxGeometry(1.75, 0.05, 0.56), secondary, 0, 0.675, 0);
      // Twin sculptural fluted trestle pedestals
      for (const px of [-0.68, 0.68]) {
        addMesh(g, new RoundedBoxGeometry(0.18, 0.66, 0.66, 3, 0.04), primary, px, 0.35, 0);
        addMesh(g, new RoundedBoxGeometry(0.28, 0.03, 0.76, 2, 0.01), secondary, px, 0.015, 0);
      }
      break;
    }

    case 'table_coffee_travertine': {
      // Two fluted cylindrical monolithic plinths
      for (const px of [-0.42, 0.42]) {
        addMesh(g, new THREE.CylinderGeometry(0.19, 0.21, 0.3, 32), secondary, px, 0.15, 0);
        for (let f = 0; f < 10; f++) {
          const ang = (f / 10) * Math.PI * 2;
          addMesh(
            g,
            new THREE.CylinderGeometry(0.018, 0.018, 0.28, 8),
            secondary,
            px + Math.cos(ang) * 0.19,
            0.15,
            Math.sin(ang) * 0.19
          );
        }
      }
      // Bullnose travertine slab
      addMesh(g, new RoundedBoxGeometry(1.35, 0.06, 0.75, 4, 0.028), primary, 0, 0.33, 0);
      break;
    }

    case 'table_side_round': {
      const pts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.18, 0),
        new THREE.Vector2(0.17, 0.06),
        new THREE.Vector2(0.12, 0.12),
        new THREE.Vector2(0.1, 0.34),
        new THREE.Vector2(0.14, 0.44),
        new THREE.Vector2(0.24, 0.48),
        new THREE.Vector2(0.24, 0.52),
        new THREE.Vector2(0, 0.52),
      ];
      addMesh(g, new THREE.LatheGeometry(pts, 40), primary, 0, 0, 0);
      // Recessed brass reveal ring
      addMesh(g, new THREE.TorusGeometry(0.105, 0.012, 12, 32), secondary, 0, 0.34, 0, Math.PI / 2, 0, 0);
      break;
    }

    case 'wardrobe_fluted': {
      // Recessed toe kick
      addMesh(g, new THREE.BoxGeometry(1.74, 0.1, 0.54), secondary, 0, 0.05, -0.02);
      // Carcass body
      addMesh(g, new THREE.BoxGeometry(1.8, 2.3, 0.6), primary, 0, 1.25, -0.01);
      // Twin tall fluted doors
      for (const side of [-1, 1]) {
        const dx = side * 0.445;
        addMesh(g, new RoundedBoxGeometry(0.87, 2.24, 0.028, 2, 0.004), primary, dx, 1.26, 0.305);
        for (let i = -5; i <= 5; i++) {
          addMesh(g, new THREE.BoxGeometry(0.022, 2.18, 0.016), primary, dx + i * 0.072, 1.26, 0.322);
        }
        // Long brushed brass vertical bar pull
        addMesh(g, new THREE.CylinderGeometry(0.008, 0.008, 0.68, 12), secondary, side * 0.06, 1.22, 0.355);
      }
      break;
    }

    case 'kitchen_cabinet_run': {
      // Toe kick
      addMesh(g, new THREE.BoxGeometry(2.56, 0.1, 0.58), accent, 0, 0.05, -0.04);
      // Lower cabinet carcass
      addMesh(g, new THREE.BoxGeometry(2.6, 0.76, 0.66), primary, 0, 0.48, 0);
      // Four drawer/door fronts with vertical reveals
      for (let i = 0; i < 4; i++) {
        const fx = -0.96 + i * 0.64;
        addMesh(g, new RoundedBoxGeometry(0.61, 0.72, 0.025, 2, 0.004), primary, fx, 0.48, 0.34);
        addMesh(g, new THREE.BoxGeometry(0.16, 0.012, 0.028), accent, fx, 0.76, 0.365);
      }
      // Carrara marble waterfall countertop
      addMesh(g, new THREE.BoxGeometry(2.66, 0.06, 0.72), secondary, 0, 0.89, 0.01);
      addMesh(g, new THREE.BoxGeometry(0.05, 0.92, 0.72), secondary, -1.305, 0.46, 0.01);
      addMesh(g, new THREE.BoxGeometry(0.05, 0.92, 0.72), secondary, 1.305, 0.46, 0.01);
      // Undermount sink basin recess
      addMesh(g, new THREE.BoxGeometry(0.64, 0.02, 0.42), accent, 0, 0.922, 0.02);
      // Sculpted gooseneck brass faucet
      const faucetCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.92, -0.22),
        new THREE.Vector3(0, 1.18, -0.22),
        new THREE.Vector3(0, 1.25, -0.14),
        new THREE.Vector3(0, 1.21, -0.05),
        new THREE.Vector3(0, 1.11, -0.04),
      ]);
      addMesh(g, new THREE.TubeGeometry(faucetCurve, 20, 0.013, 12, false), accent, 0, 0, 0);
      // Marble backsplash lip
      addMesh(g, new THREE.BoxGeometry(2.66, 0.14, 0.03), secondary, 0, 0.99, -0.335);
      break;
    }

    case 'storage_credenza': {
      // Slender blackened steel frame legs
      for (const lx of [-0.94, 0, 0.94]) {
        for (const lz of [-0.18, 0.18]) {
          addMesh(g, new THREE.CylinderGeometry(0.014, 0.011, 0.22, 12), accent, lx, 0.11, lz);
        }
      }
      addMesh(g, new THREE.BoxGeometry(2.04, 0.025, 0.42), accent, 0, 0.22, 0);
      // Credenza body
      addMesh(g, new THREE.BoxGeometry(2.08, 0.39, 0.46), primary, 0, 0.425, 0);
      // Stone inlay top slab
      addMesh(g, new RoundedBoxGeometry(2.12, 0.038, 0.48, 2, 0.006), secondary, 0, 0.64, 0);
      // Ribbed sliding doors
      for (let i = -14; i <= 14; i++) {
        addMesh(g, new THREE.BoxGeometry(0.024, 0.35, 0.018), primary, i * 0.07, 0.425, 0.238);
      }
      break;
    }

    case 'storage_bookshelf': {
      // Four slender steel uprights
      for (const ux of [-0.66, 0.66]) {
        for (const uz of [-0.15, 0.15]) {
          addMesh(g, new THREE.BoxGeometry(0.022, 2.05, 0.022), secondary, ux, 1.025, uz);
        }
      }
      // 5 walnut shelves
      const heights = [0.14, 0.58, 1.02, 1.46, 1.9];
      for (const sy of heights) {
        addMesh(g, new RoundedBoxGeometry(1.36, 0.03, 0.34, 2, 0.005), primary, 0, sy, 0);
      }
      // Curated decorative book stacks & sculptural vase on shelves
      addMesh(g, new THREE.BoxGeometry(0.04, 0.24, 0.2), accent, -0.45, 0.72, 0);
      addMesh(g, new THREE.BoxGeometry(0.04, 0.22, 0.19), secondary, -0.4, 0.71, 0);
      addMesh(g, new THREE.BoxGeometry(0.04, 0.26, 0.21), primary, -0.35, 0.73, 0);
      addMesh(g, new THREE.CylinderGeometry(0.06, 0.09, 0.22, 24), accent, 0.32, 1.15, 0);
      addMesh(g, new THREE.BoxGeometry(0.28, 0.045, 0.2), accent, 0.25, 1.5, 0);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.035, 0.17), secondary, 0.25, 1.54, 0);
      break;
    }

    case 'light_pendant_brass': {
      // Ceiling canopy + dual drop rods
      addMesh(g, new THREE.BoxGeometry(0.55, 0.035, 0.08), primary, 0, 0.76, 0);
      addMesh(g, new THREE.CylinderGeometry(0.006, 0.006, 0.62, 10), primary, -0.38, 0.45, 0);
      addMesh(g, new THREE.CylinderGeometry(0.006, 0.006, 0.62, 10), primary, 0.38, 0.45, 0);
      // Horizontal brass beam
      addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 1.35, 16), primary, 0, 0.14, 0, 0, 0, Math.PI / 2);
      // Glowing frosted opal glass globes
      const bulbMat = new THREE.MeshStandardMaterial({
        color: '#FFF6E4',
        emissive: '#FFDCA8',
        emissiveIntensity: 1.5,
        roughness: 0.25,
      });
      for (const gx of [-0.52, -0.17, 0.17, 0.52]) {
        addMesh(g, new THREE.SphereGeometry(0.085, 24, 24), bulbMat, gx, 0.085, 0);
      }
      break;
    }

    case 'light_floor_arc': {
      // Heavy marble plinth base
      addMesh(g, new THREE.CylinderGeometry(0.2, 0.21, 0.08, 32), accent, -0.36, 0.04, 0);
      // Sweeping arc brass stem
      const arcCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.36, 0.08, 0),
        new THREE.Vector3(-0.36, 1.15, 0),
        new THREE.Vector3(-0.18, 1.72, 0),
        new THREE.Vector3(0.22, 1.85, 0),
        new THREE.Vector3(0.42, 1.62, 0),
      ]);
      addMesh(g, new THREE.TubeGeometry(arcCurve, 36, 0.013, 12, false), primary, 0, 0, 0);
      // Open linen drum shade
      const shadeMat = secondary.clone();
      shadeMat.side = THREE.DoubleSide;
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.24, 0.26, 32, 1, true), shadeMat, 0.42, 1.52, 0);
      const glow = new THREE.MeshStandardMaterial({
        color: '#FFF4DC',
        emissive: '#FFCF86',
        emissiveIntensity: 1.4,
      });
      addMesh(g, new THREE.SphereGeometry(0.055, 16, 16), glow, 0.42, 1.52, 0);
      break;
    }

    case 'curtain_drapery': {
      // Brass rod + finials + brackets
      addMesh(g, new THREE.CylinderGeometry(0.012, 0.012, 2.66, 16), secondary, 0, 2.72, 0, 0, 0, Math.PI / 2);
      for (const side of [-1, 1]) {
        addMesh(g, new THREE.SphereGeometry(0.025, 16, 16), secondary, side * 1.33, 2.72, 0);
        addMesh(g, new THREE.BoxGeometry(0.02, 0.02, 0.14), secondary, side * 1.1, 2.72, -0.06);
      }
      // Wave-pleated sheer linen drapery panels left & right
      const panelMat = primary.clone();
      panelMat.transparent = true;
      panelMat.opacity = 0.88;
      panelMat.side = THREE.DoubleSide;

      for (const side of [-1, 1]) {
        const panelCenter = side * 0.92;
        const pleats = 7;
        for (let p = 0; p < pleats; p++) {
          const px = panelCenter - 0.3 + (p / (pleats - 1)) * 0.6;
          const pz = (p % 2 === 0 ? 1 : -1) * 0.042;
          addMesh(g, new THREE.CylinderGeometry(0.052, 0.056, 2.69, 14), panelMat, px, 1.355, pz);
        }
      }
      break;
    }

    case 'mirror_arched_brass': {
      // Build arched outer brass frame + reflective mirror pane
      const mirrorShape = new THREE.Shape();
      const w = 0.92;
      const h = 2.0;
      const r = w / 2;
      mirrorShape.moveTo(-r, 0);
      mirrorShape.lineTo(r, 0);
      mirrorShape.lineTo(r, h - r);
      mirrorShape.absarc(0, h - r, r, 0, Math.PI, false);
      mirrorShape.lineTo(-r, 0);

      const frameGeo = new THREE.ExtrudeGeometry(mirrorShape, {
        depth: 0.045,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2,
        curveSegments: 28,
      });
      frameGeo.translate(0, 0, -0.022);
      addMesh(g, frameGeo, primary, 0, 0, 0);

      const mirrorGlassMat = new THREE.MeshPhysicalMaterial({
        color: '#E7ECF2',
        metalness: 0.98,
        roughness: 0.04,
        envMapIntensity: 1.5,
      });
      const innerShape = new THREE.Shape();
      const iw = w - 0.06;
      const ir = iw / 2;
      innerShape.moveTo(-ir, 0.03);
      innerShape.lineTo(ir, 0.03);
      innerShape.lineTo(ir, h - r);
      innerShape.absarc(0, h - r, ir, 0, Math.PI, false);
      innerShape.lineTo(-ir, 0.03);
      const mirrorGeo = new THREE.ShapeGeometry(innerShape, 28);
      addMesh(g, mirrorGeo, mirrorGlassMat, 0, 0, 0.032);
      break;
    }

    case 'plant_fiddle_leaf': {
      // Lathe-turned ribbed ceramic planter
      const potPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.15, 0),
        new THREE.Vector2(0.21, 0.22),
        new THREE.Vector2(0.19, 0.44),
        new THREE.Vector2(0.175, 0.45),
        new THREE.Vector2(0.17, 0.4),
        new THREE.Vector2(0, 0.4),
      ];
      addMesh(g, new THREE.LatheGeometry(potPts, 32), primary, 0, 0, 0);
      // Soil bed
      const soilMat = new THREE.MeshStandardMaterial({ color: '#382C22', roughness: 0.98 });
      addMesh(g, new THREE.CylinderGeometry(0.175, 0.175, 0.04, 24), soilMat, 0, 0.39, 0);
      // Multi-branching curved woody stem
      const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.39, 0),
        new THREE.Vector3(0.03, 0.72, 0.02),
        new THREE.Vector3(-0.02, 1.08, -0.02),
        new THREE.Vector3(0.01, 1.38, 0.01),
      ]);
      addMesh(g, new THREE.TubeGeometry(trunkCurve, 18, 0.018, 10, false), secondary, 0, 0, 0);

      // Sculpted organic fiddle-leaf geometry
      const leafShape = new THREE.Shape();
      leafShape.moveTo(0, 0);
      leafShape.bezierCurveTo(0.08, 0.03, 0.14, 0.16, 0.08, 0.25);
      leafShape.bezierCurveTo(0.04, 0.3, 0.01, 0.31, 0, 0.32);
      leafShape.bezierCurveTo(-0.01, 0.31, -0.04, 0.3, -0.08, 0.25);
      leafShape.bezierCurveTo(-0.14, 0.16, -0.08, 0.03, 0, 0);
      const leafGeo = new THREE.ExtrudeGeometry(leafShape, { depth: 0.005, bevelEnabled: false });

      const leafMatA = new THREE.MeshStandardMaterial({ color: '#3D5E3C', roughness: 0.56, side: THREE.DoubleSide });
      const leafMatB = new THREE.MeshStandardMaterial({ color: '#4E7246', roughness: 0.52, side: THREE.DoubleSide });

      const count = 16;
      for (let i = 0; i < count; i++) {
        const ang = i * 2.39996; // golden angle phyllotaxis
        const t = i / (count - 1);
        const y = 0.72 + t * 0.72;
        const rad = 0.025 + (1 - t) * 0.04;
        const leaf = addMesh(
          g,
          leafGeo,
          i % 2 === 0 ? leafMatA : leafMatB,
          Math.cos(ang) * rad,
          y,
          Math.sin(ang) * rad,
          -0.65 - (1 - t) * 0.38,
          ang + Math.PI / 2,
          0
        );
        const s = 0.78 + (i % 3) * 0.14;
        leaf.scale.setScalar(s);
      }
      break;
    }

    case 'decor_vase_trio': {
      // Three distinct lathe vessels
      const v1Pts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.065, 0),
        new THREE.Vector2(0.085, 0.14),
        new THREE.Vector2(0.035, 0.29),
        new THREE.Vector2(0.04, 0.34),
        new THREE.Vector2(0.028, 0.34),
      ];
      addMesh(g, new THREE.LatheGeometry(v1Pts, 32), primary, -0.1, 0, -0.02);

      const v2Pts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.055, 0),
        new THREE.Vector2(0.078, 0.09),
        new THREE.Vector2(0.05, 0.19),
        new THREE.Vector2(0.022, 0.22),
      ];
      addMesh(g, new THREE.LatheGeometry(v2Pts, 32), secondary, 0.06, 0, 0.04);

      const v3Pts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.04, 0),
        new THREE.Vector2(0.052, 0.1),
        new THREE.Vector2(0.042, 0.16),
      ];
      addMesh(g, new THREE.LatheGeometry(v3Pts, 28), accent, 0.14, 0, -0.05);
      break;
    }

    case 'decor_wall_art': {
      // Centered shadowbox oak frame
      const fw = 1.4;
      const fh = 1.0;
      const ft = 0.045;
      addMesh(g, new THREE.BoxGeometry(fw, fh, 0.025), secondary, 0, 0, -0.01);
      addMesh(g, new THREE.BoxGeometry(fw, ft, 0.06), primary, 0, fh / 2 - ft / 2, 0);
      addMesh(g, new THREE.BoxGeometry(fw, ft, 0.06), primary, 0, -fh / 2 + ft / 2, 0);
      addMesh(g, new THREE.BoxGeometry(ft, fh, 0.06), primary, -fw / 2 + ft / 2, 0, 0);
      addMesh(g, new THREE.BoxGeometry(ft, fh, 0.06), primary, fw / 2 - ft / 2, 0, 0);
      // Minimalist geometric relief composition
      addMesh(g, new THREE.CircleGeometry(0.28, 36), accent, -0.18, 0.08, 0.01);
      addMesh(g, new RoundedBoxGeometry(0.54, 0.44, 0.018, 2, 0.008), secondary, 0.24, -0.12, 0.012);
      break;
    }

    case 'decor_area_rug': {
      addMesh(g, new RoundedBoxGeometry(3.2, 0.016, 2.4, 2, 0.006), primary, 0, 0.008, 0);
      // Subtle inset perimeter weave band
      addMesh(g, new THREE.BoxGeometry(2.96, 0.018, 0.05), secondary, 0, 0.009, -1.04);
      addMesh(g, new THREE.BoxGeometry(2.96, 0.018, 0.05), secondary, 0, 0.009, 1.04);
      addMesh(g, new THREE.BoxGeometry(0.05, 0.018, 2.12), secondary, -1.45, 0.009, 0);
      addMesh(g, new THREE.BoxGeometry(0.05, 0.018, 2.12), secondary, 1.45, 0.009, 0);
      break;
    }

    case 'arch_floating_stairs': {
      const steps = 14;
      const stepRise = 2.7 / steps;
      const stepRun = 2.8 / steps;
      // Concealed sloped steel stringer
      addMesh(g, new THREE.BoxGeometry(0.08, 0.22, 3.85), secondary, -0.44, 1.32, 0, -Math.atan2(2.7, 2.8), 0, 0);
      for (let i = 0; i < steps; i++) {
        const y = (i + 1) * stepRise - 0.03;
        const z = -1.4 + i * stepRun;
        addMesh(g, new RoundedBoxGeometry(1.02, 0.06, 0.28, 2, 0.008), primary, 0, y, z);
      }
      // Structural glass balustrade panel
      const bal = addMesh(g, new THREE.BoxGeometry(0.018, 0.95, 3.4), glassMat, 0.5, 1.65, 0, -Math.atan2(2.7, 2.8), 0, 0);
      bal.renderOrder = 3;
      break;
    }

    case 'arch_skylight_frame': {
      const w = 2.0;
      const d = 1.4;
      const ft = 0.08;
      addMesh(g, new THREE.BoxGeometry(w, 0.16, ft), primary, 0, 0.08, -d / 2 + ft / 2);
      addMesh(g, new THREE.BoxGeometry(w, 0.16, ft), primary, 0, 0.08, d / 2 - ft / 2);
      addMesh(g, new THREE.BoxGeometry(ft, 0.16, d), primary, -w / 2 + ft / 2, 0.08, 0);
      addMesh(g, new THREE.BoxGeometry(ft, 0.16, d), primary, w / 2 - ft / 2, 0.08, 0);
      addMesh(g, new THREE.BoxGeometry(0.04, 0.1, d - ft * 2), primary, 0, 0.11, 0);
      const pane = addMesh(
        g,
        new THREE.BoxGeometry(w - ft * 2, 0.02, d - ft * 2),
        obj.secondaryMaterial?.category === 'glass' ? secondary : glassMat,
        0,
        0.12,
        0
      );
      pane.renderOrder = 3;
      break;
    }

    case 'sofa_curved_boucle': {
      // Sculpted organic crescent bouclé sofa with floating brass plinth
      const baseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.22, 0.28, 0.22),
        new THREE.Vector3(-0.68, 0.28, -0.18),
        new THREE.Vector3(0, 0.28, -0.28),
        new THREE.Vector3(0.68, 0.28, -0.18),
        new THREE.Vector3(1.22, 0.28, 0.22),
      ]);
      addMesh(g, new THREE.TubeGeometry(baseCurve, 32, 0.34, 16, false), primary, 0, -0.02, 0);
      // Floating brushed brass plinth arc underneath
      const plinthCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.05, 0.05, 0.14),
        new THREE.Vector3(-0.55, 0.05, -0.16),
        new THREE.Vector3(0, 0.05, -0.24),
        new THREE.Vector3(0.55, 0.05, -0.16),
        new THREE.Vector3(1.05, 0.05, 0.14),
      ]);
      addMesh(g, new THREE.TubeGeometry(plinthCurve, 28, 0.06, 12, false), secondary, 0, 0, 0);
      // Curved plush backrest bolster arc
      const backCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.22, 0.62, 0.08),
        new THREE.Vector3(-0.72, 0.66, -0.34),
        new THREE.Vector3(0, 0.68, -0.46),
        new THREE.Vector3(0.72, 0.66, -0.34),
        new THREE.Vector3(1.22, 0.62, 0.08),
      ]);
      addMesh(g, new THREE.TubeGeometry(backCurve, 32, 0.16, 14, false), primary, 0, 0, 0);
      // Accent velvet throw pillows
      addMesh(g, new RoundedBoxGeometry(0.36, 0.32, 0.11, 4, 0.045), accent, -0.68, 0.56, -0.08, -0.22, 0.5, 0.1);
      addMesh(g, new RoundedBoxGeometry(0.34, 0.3, 0.1, 4, 0.045), accent, 0.72, 0.56, -0.06, -0.2, -0.46, -0.08);
      break;
    }

    case 'bed_canopy_modern': {
      // Floating walnut platform base
      addMesh(g, new RoundedBoxGeometry(1.9, 0.18, 2.18, 2, 0.02), accent, 0, 0.16, 0);
      // Four slender blackened steel canopy posts + top perimeter frame
      const pw = 0.92;
      const pd = 1.07;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(g, new THREE.BoxGeometry(0.045, 2.15, 0.045), secondary, sx * pw, 1.075, sz * pd);
        }
      }
      addMesh(g, new THREE.BoxGeometry(pw * 2 + 0.045, 0.045, 0.045), secondary, 0, 2.13, -pd);
      addMesh(g, new THREE.BoxGeometry(pw * 2 + 0.045, 0.045, 0.045), secondary, 0, 2.13, pd);
      addMesh(g, new THREE.BoxGeometry(0.045, 0.045, pd * 2), secondary, -pw, 2.13, 0);
      addMesh(g, new THREE.BoxGeometry(0.045, 0.045, pd * 2), secondary, pw, 2.13, 0);
      // Soft draped top linen canopy valance
      const drapeMat = primary.clone();
      drapeMat.transparent = true;
      drapeMat.opacity = 0.78;
      drapeMat.side = THREE.DoubleSide;
      addMesh(g, new THREE.BoxGeometry(pw * 2 - 0.08, 0.02, pd * 1.15), drapeMat, 0, 2.1, -0.2);
      // Upholstered headboard, mattress & layered bedding
      addMesh(g, new RoundedBoxGeometry(1.82, 0.88, 0.1, 3, 0.03), primary, 0, 0.66, -1.0);
      addMesh(g, new RoundedBoxGeometry(1.64, 0.28, 1.98, 4, 0.05), primary, 0, 0.39, 0.02);
      addMesh(g, new RoundedBoxGeometry(1.72, 0.31, 1.3, 4, 0.06), accent, 0, 0.41, 0.36);
      for (const px of [-0.42, 0.42]) {
        addMesh(g, new RoundedBoxGeometry(0.64, 0.16, 0.4, 4, 0.06), primary, px, 0.59, -0.72, 0.24, 0, 0);
      }
      break;
    }

    case 'chair_armchair_velvet': {
      // Brushed brass swivel pedestal ring
      addMesh(g, new THREE.CylinderGeometry(0.26, 0.28, 0.045, 32), secondary, 0, 0.022, 0);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.22, 0.12, 24), secondary, 0, 0.1, 0);
      // Deep circular velvet seat cushion
      addMesh(g, new THREE.CylinderGeometry(0.36, 0.34, 0.22, 32), primary, 0, 0.27, 0.02);
      // Sculpted curved barrel wraparound backrest
      const barrelGeo = new THREE.CylinderGeometry(0.41, 0.37, 0.48, 32, 1, true, Math.PI * 0.22, Math.PI * 1.56);
      const barrelMat = primary.clone();
      barrelMat.side = THREE.DoubleSide;
      addMesh(g, barrelGeo, barrelMat, 0, 0.52, -0.02);
      // Thick rolled rim crest along backrest top
      const rimCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.34, 0.56, 0.22),
        new THREE.Vector3(-0.39, 0.72, -0.04),
        new THREE.Vector3(0, 0.76, -0.39),
        new THREE.Vector3(0.39, 0.72, -0.04),
        new THREE.Vector3(0.34, 0.56, 0.22),
      ]);
      addMesh(g, new THREE.TubeGeometry(rimCurve, 28, 0.068, 12, false), primary, 0, 0, 0);
      break;
    }

    case 'table_dining_round_marble': {
      // Ribbed conical walnut tulip pedestal base
      const pedPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.38, 0),
        new THREE.Vector2(0.34, 0.05),
        new THREE.Vector2(0.22, 0.24),
        new THREE.Vector2(0.18, 0.52),
        new THREE.Vector2(0.26, 0.69),
        new THREE.Vector2(0, 0.69),
      ];
      addMesh(g, new THREE.LatheGeometry(pedPts, 36), secondary, 0, 0, 0);
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        addMesh(g, new THREE.CylinderGeometry(0.018, 0.022, 0.58, 8), secondary, Math.cos(ang) * 0.21, 0.34, Math.sin(ang) * 0.21);
      }
      // Circular chamfered Carrara marble tabletop
      addMesh(g, new THREE.CylinderGeometry(0.73, 0.71, 0.045, 48), primary, 0, 0.728, 0);
      break;
    }

    case 'wardrobe_glass_boutique': {
      // Recessed warm walnut boutique carcass with open visible shelving
      addMesh(g, new THREE.BoxGeometry(1.96, 2.38, 0.04), secondary, 0, 1.19, -0.29);
      addMesh(g, new THREE.BoxGeometry(0.04, 2.38, 0.6), secondary, -0.98, 1.19, 0);
      addMesh(g, new THREE.BoxGeometry(0.04, 2.38, 0.6), secondary, 0.98, 1.19, 0);
      addMesh(g, new THREE.BoxGeometry(2.0, 0.05, 0.62), secondary, 0, 2.375, 0);
      addMesh(g, new THREE.BoxGeometry(2.0, 0.08, 0.6), secondary, 0, 0.04, 0);
      // Center divider & illuminated warm shelves
      addMesh(g, new THREE.BoxGeometry(0.03, 2.28, 0.56), secondary, 0, 1.21, -0.01);
      for (const sy of [0.46, 0.88, 1.32, 1.92]) {
        addMesh(g, new THREE.BoxGeometry(0.94, 0.028, 0.54), secondary, -0.49, sy, -0.01);
      }
      // Brass hanging rail on right bay
      addMesh(g, new THREE.CylinderGeometry(0.012, 0.012, 0.92, 12), accent, 0.49, 1.88, 0, 0, 0, Math.PI / 2);
      // Smoked-glass outer framed doors
      const smokedGlass = new THREE.MeshPhysicalMaterial({
        color: '#2A3038',
        roughness: 0.08,
        metalness: 0.12,
        transparent: true,
        opacity: isSoftwareGl ? 0.34 : 0.42,
        clearcoat: 1.0,
        depthWrite: false,
      });
      for (const side of [-1, 1]) {
        const dx = side * 0.495;
        addMesh(g, new THREE.BoxGeometry(0.94, 2.26, 0.012), smokedGlass, dx, 1.21, 0.295);
        addMesh(g, new THREE.BoxGeometry(0.96, 0.032, 0.03), primary, dx, 2.33, 0.295);
        addMesh(g, new THREE.BoxGeometry(0.96, 0.032, 0.03), primary, dx, 0.09, 0.295);
        addMesh(g, new THREE.BoxGeometry(0.03, 2.28, 0.03), primary, dx - 0.465, 1.21, 0.295);
        addMesh(g, new THREE.BoxGeometry(0.03, 2.28, 0.03), primary, dx + 0.465, 1.21, 0.295);
        addMesh(g, new THREE.CylinderGeometry(0.008, 0.008, 0.52, 12), accent, side * 0.07, 1.22, 0.33);
      }
      break;
    }

    case 'kitchen_island_bar': {
      // Fluted walnut island block
      addMesh(g, new THREE.BoxGeometry(2.34, 0.84, 0.72), primary, 0, 0.44, -0.1);
      for (let i = -14; i <= 14; i++) {
        addMesh(g, new THREE.BoxGeometry(0.028, 0.8, 0.022), primary, i * 0.078, 0.44, 0.27);
      }
      // Waterfall marble overhang countertop
      addMesh(g, new THREE.BoxGeometry(2.42, 0.06, 1.08), secondary, 0, 0.9, 0.06);
      addMesh(g, new THREE.BoxGeometry(0.06, 0.93, 1.08), secondary, -1.18, 0.465, 0.06);
      addMesh(g, new THREE.BoxGeometry(0.06, 0.93, 1.08), secondary, 1.18, 0.465, 0.06);
      // Two sculpted leather & steel bar stools tucked at overhang
      const legMat = createThreeMaterial(cloneMaterial('mat_metal_blackened_steel'), maxAnisotropy, isSoftwareGl);
      for (const sx of [-0.55, 0.55]) {
        for (const lx of [-0.15, 0.15]) {
          for (const lz of [-0.14, 0.14]) {
            addMesh(g, new THREE.CylinderGeometry(0.012, 0.01, 0.64, 10), legMat, sx + lx, 0.32, 0.48 + lz);
          }
        }
        addMesh(g, new RoundedBoxGeometry(0.4, 0.08, 0.38, 3, 0.03), accent, sx, 0.66, 0.48);
        addMesh(g, new RoundedBoxGeometry(0.4, 0.22, 0.07, 3, 0.025), accent, sx, 0.79, 0.66, 0.16, 0, 0);
      }
      break;
    }

    case 'light_chandelier_rings': {
      // Ceiling canopy + suspension cables
      addMesh(g, new THREE.CylinderGeometry(0.14, 0.14, 0.035, 24), primary, 0, 0.9, 0);
      const glowMat = new THREE.MeshStandardMaterial({
        color: '#FFF8EC',
        emissive: '#FFE0AE',
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      // Outer angled halo ring
      addMesh(g, new THREE.TorusGeometry(0.52, 0.018, 14, 48), primary, 0, 0.28, 0, Math.PI / 2 - 0.18, 0.15, 0);
      addMesh(g, new THREE.TorusGeometry(0.52, 0.008, 10, 48), glowMat, 0, 0.268, 0, Math.PI / 2 - 0.18, 0.15, 0);
      // Inner counter-tilted halo ring
      addMesh(g, new THREE.TorusGeometry(0.32, 0.016, 14, 40), primary, 0, 0.12, 0, Math.PI / 2 + 0.22, -0.25, 0);
      addMesh(g, new THREE.TorusGeometry(0.32, 0.007, 10, 40), glowMat, 0, 0.108, 0, Math.PI / 2 + 0.22, -0.25, 0);
      // Slender drop wires
      for (const ang of [0, 2.09, 4.18]) {
        addMesh(g, new THREE.CylinderGeometry(0.003, 0.003, 0.62, 6), primary, Math.cos(ang) * 0.44, 0.59, Math.sin(ang) * 0.44);
      }
      break;
    }

    case 'garden_olive_tree': {
      // Wide travertine courtyard planter base
      addMesh(g, new THREE.CylinderGeometry(0.46, 0.36, 0.48, 28), primary, 0, 0.24, 0);
      const soilMat = new THREE.MeshStandardMaterial({ color: '#4B3C2E', roughness: 0.96 });
      addMesh(g, new THREE.CylinderGeometry(0.42, 0.42, 0.05, 24), soilMat, 0, 0.46, 0);
      // Sculpted gnarled olive trunk splitting into 3 limbs
      const tMain = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.44, 0),
        new THREE.Vector3(0.07, 0.95, 0.04),
        new THREE.Vector3(-0.04, 1.48, -0.02),
      ]);
      addMesh(g, new THREE.TubeGeometry(tMain, 18, 0.075, 10, false), secondary, 0, 0, 0);
      const limbs = [
        [new THREE.Vector3(-0.04, 1.42, -0.02), new THREE.Vector3(-0.42, 1.88, 0.22)],
        [new THREE.Vector3(-0.02, 1.46, -0.02), new THREE.Vector3(0.44, 1.92, -0.18)],
        [new THREE.Vector3(0.0, 1.4, 0.0), new THREE.Vector3(0.08, 2.05, 0.38)],
      ];
      const oliveLeafA = new THREE.MeshStandardMaterial({ color: '#5F7454', roughness: 0.85 });
      const oliveLeafB = new THREE.MeshStandardMaterial({ color: '#788B68', roughness: 0.82 });
      const oliveLeafC = new THREE.MeshStandardMaterial({ color: '#4E6246', roughness: 0.88 });
      limbs.forEach(([a, b], i) => {
        const c = new THREE.CatmullRomCurve3([a, b]);
        addMesh(g, new THREE.TubeGeometry(c, 8, 0.036, 8, false), secondary, 0, 0, 0);
        // Organic clustered olive canopy puffs
        const clusters = [
          [0, 0.16, 0, 0.46],
          [0.26, 0.08, 0.18, 0.32],
          [-0.24, 0.1, -0.16, 0.34],
          [0.05, 0.28, -0.12, 0.28],
        ];
        clusters.forEach(([ox, oy, oz, rad], ci) => {
          const mat = (i + ci) % 3 === 0 ? oliveLeafA : (i + ci) % 3 === 1 ? oliveLeafB : oliveLeafC;
          const puff = addMesh(g, new THREE.IcosahedronGeometry(rad, 1), mat, b.x + ox, b.y + oy, b.z + oz);
          puff.scale.set(1.15, 0.68, 1.05);
        });
      });
      // Crown dome
      const crown = addMesh(g, new THREE.IcosahedronGeometry(0.48, 1), oliveLeafB, 0, 2.28, 0.02);
      crown.scale.set(1.28, 0.62, 1.18);
      break;
    }

    case 'garden_cypress_pair': {
      const cyA = new THREE.MeshStandardMaterial({ color: '#375034', roughness: 0.9 });
      const cyB = new THREE.MeshStandardMaterial({ color: '#44603E', roughness: 0.88 });
      for (const sx of [-0.42, 0.42]) {
        // Stone square planter cube
        addMesh(g, new THREE.BoxGeometry(0.56, 0.46, 0.56), primary, sx, 0.23, 0);
        // Tall slender layered evergreen cypress spire
        const tiers = [
          [0.85, 0.25, 0.21, 0.92, cyA],
          [1.42, 0.22, 0.17, 0.88, cyB],
          [1.96, 0.18, 0.12, 0.82, cyA],
          [2.44, 0.13, 0.05, 0.72, cyB],
        ] as const;
        tiers.forEach(([ty, rB, rT, h, mat]) => {
          addMesh(g, new THREE.CylinderGeometry(rT, rB, h, 14), mat, sx, ty, 0);
        });
        addMesh(g, new THREE.ConeGeometry(0.08, 0.28, 12), cyA, sx, 2.86, 0);
      }
      break;
    }

    case 'garden_pergola_lounge': {
      // 4 blackened steel architectural posts + perimeter beams
      const pw = 1.62;
      const pd = 1.32;
      const ph = 2.55;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(g, new THREE.BoxGeometry(0.11, ph, 0.11), primary, sx * pw, ph / 2, sz * pd);
          addMesh(g, new THREE.BoxGeometry(0.2, 0.04, 0.2), primary, sx * pw, 0.02, sz * pd);
        }
      }
      addMesh(g, new THREE.BoxGeometry(pw * 2 + 0.14, 0.16, 0.12), primary, 0, ph, -pd);
      addMesh(g, new THREE.BoxGeometry(pw * 2 + 0.14, 0.16, 0.12), primary, 0, ph, pd);
      addMesh(g, new THREE.BoxGeometry(0.12, 0.16, pd * 2 + 0.12), primary, -pw, ph, 0);
      addMesh(g, new THREE.BoxGeometry(0.12, 0.16, pd * 2 + 0.12), primary, pw, ph, 0);
      // Warm teak louvered roof slats casting realistic shadows
      const slats = 11;
      for (let i = 0; i < slats; i++) {
        const sx = -pw + 0.18 + (i / (slats - 1)) * (pw * 2 - 0.36);
        addMesh(g, new THREE.BoxGeometry(0.085, 0.09, pd * 2 - 0.08), secondary, sx, ph + 0.02, 0);
      }
      break;
    }

    case 'garden_outdoor_sofa': {
      // Slatted teak outdoor frame & legs
      for (const lx of [-0.98, 0.98]) {
        for (const lz of [-0.36, 0.36]) {
          addMesh(g, new THREE.BoxGeometry(0.06, 0.28, 0.06), secondary, lx, 0.14, lz);
        }
        addMesh(g, new RoundedBoxGeometry(0.1, 0.44, 0.94, 2, 0.015), secondary, lx, 0.38, 0);
      }
      addMesh(g, new THREE.BoxGeometry(2.14, 0.08, 0.88), secondary, 0, 0.24, 0);
      addMesh(g, new THREE.BoxGeometry(2.14, 0.38, 0.06), secondary, 0, 0.47, -0.44);
      // Plush cream outdoor seat & back cushions
      for (const cx of [-0.62, 0, 0.62]) {
        addMesh(g, new RoundedBoxGeometry(0.6, 0.15, 0.78, 3, 0.04), primary, cx, 0.35, 0.04);
        addMesh(g, new RoundedBoxGeometry(0.58, 0.36, 0.14, 3, 0.04), primary, cx, 0.56, -0.28, -0.18, 0, 0);
      }
      addMesh(g, new RoundedBoxGeometry(0.34, 0.3, 0.1, 3, 0.035), accent, -0.78, 0.55, -0.06, -0.2, 0.45, 0.1);
      break;
    }

    case 'garden_sun_lounger': {
      // Resort teak chassis legs & rails
      for (const sx of [-0.36, 0.36]) {
        addMesh(g, new THREE.BoxGeometry(0.055, 0.26, 0.055), secondary, sx, 0.13, -0.82);
        addMesh(g, new THREE.BoxGeometry(0.055, 0.26, 0.055), secondary, sx, 0.13, 0.82);
        addMesh(g, new THREE.BoxGeometry(0.06, 0.06, 2.0), secondary, sx, 0.26, 0);
      }
      // Flat deck cushion + angled reclining backrest cushion
      addMesh(g, new RoundedBoxGeometry(0.76, 0.09, 1.24, 3, 0.03), primary, 0, 0.32, 0.36);
      addMesh(g, new RoundedBoxGeometry(0.76, 0.09, 0.76, 3, 0.03), primary, 0, 0.52, -0.58, 0.55, 0, 0);
      // Rolled head bolster pillow
      addMesh(g, new THREE.CylinderGeometry(0.065, 0.065, 0.52, 16), accent, 0, 0.68, -0.78, 0, 0, Math.PI / 2);
      break;
    }

    case 'garden_planter_box': {
      // Monolithic travertine raised garden bed
      addMesh(g, new RoundedBoxGeometry(1.9, 0.46, 0.62, 2, 0.02), primary, 0, 0.23, 0);
      const soilMat = new THREE.MeshStandardMaterial({ color: '#45382B', roughness: 0.98 });
      addMesh(g, new THREE.BoxGeometry(1.76, 0.04, 0.48), soilMat, 0, 0.45, 0);
      // Layered ornamental shrubs & rounded boxwood tufts
      const foliageA = new THREE.MeshStandardMaterial({ color: '#43633D', roughness: 0.88 });
      const foliageB = new THREE.MeshStandardMaterial({ color: '#587B4C', roughness: 0.85 });
      const plants = [
        [-0.62, 0.58, 0.02, 0.26, foliageA],
        [-0.22, 0.64, -0.04, 0.31, foliageB],
        [0.24, 0.6, 0.05, 0.28, foliageA],
        [0.64, 0.56, -0.02, 0.24, foliageB],
      ] as const;
      plants.forEach(([px, py, pz, r, mat]) => {
        const s = addMesh(g, new THREE.IcosahedronGeometry(r, 1), mat, px, py, pz);
        s.scale.set(1.12, 0.85, 0.92);
      });
      break;
    }

    case 'garden_bollard_lights': {
      const glow = new THREE.MeshStandardMaterial({
        color: '#FFF4DC',
        emissive: '#FFC978',
        emissiveIntensity: 1.8,
        roughness: 0.2,
      });
      for (const bx of [-0.98, 0, 0.98]) {
        addMesh(g, new THREE.BoxGeometry(0.14, 0.04, 0.14), primary, bx, 0.02, 0);
        addMesh(g, new THREE.BoxGeometry(0.1, 0.46, 0.1), primary, bx, 0.27, 0);
        addMesh(g, new THREE.BoxGeometry(0.088, 0.12, 0.088), glow, bx, 0.56, 0);
        addMesh(g, new THREE.BoxGeometry(0.12, 0.05, 0.12), primary, bx, 0.645, 0);
      }
      break;
    }

    // ---- LUXURY BOUTIQUE MASTER BATHROOM SUITE ----
    case 'bath_tub_freestanding': {
      const innerWater = new THREE.MeshPhysicalMaterial({
        color: '#88C8D4',
        roughness: 0.08,
        transmission: 0.35,
        transparent: true,
        opacity: 0.78,
      });
      const coveGlow = new THREE.MeshStandardMaterial({
        color: '#FFF1D4',
        emissive: '#FFCF86',
        emissiveIntensity: 1.5,
      });
      const pillowMat = new THREE.MeshStandardMaterial({ color: '#F2ECE3', roughness: 0.88 });

      // Recessed dark plinth & warm floating LED under-tub glow
      const plinth = addMesh(g, new THREE.CylinderGeometry(0.35, 0.34, 0.055, 32), secondary, 0, 0.028, 0);
      plinth.scale.set(1.82, 1, 0.88);
      const glow = addMesh(g, new THREE.TorusGeometry(0.365, 0.012, 10, 40), coveGlow, 0, 0.052, 0);
      glow.rotation.x = Math.PI / 2;
      glow.scale.set(1.84, 0.9, 1);

      // Sculpted oval soaking shell
      const outer = addMesh(g, new THREE.CylinderGeometry(0.455, 0.38, 0.54, 40), primary, 0, 0.33, 0);
      outer.scale.set(1.9, 1, 0.95);
      // Subtle vertical fluted accent band around mid-belly
      const fluteCount = 28;
      for (let i = 0; i < fluteCount; i++) {
        const ang = (i / fluteCount) * Math.PI * 2;
        const rx = Math.cos(ang) * 0.425 * 1.88;
        const rz = Math.sin(ang) * 0.425 * 0.94;
        const rib = addMesh(g, new THREE.BoxGeometry(0.016, 0.34, 0.016), primary, rx, 0.3, rz);
        rib.rotation.y = -ang;
      }
      // Satin top rim + brushed brass thin collar accent
      const rim = addMesh(g, new THREE.TorusGeometry(0.415, 0.044, 16, 40), primary, 0, 0.59, 0);
      rim.rotation.x = Math.PI / 2;
      rim.scale.set(1.92, 0.93, 1);
      const brassLip = addMesh(g, new THREE.TorusGeometry(0.456, 0.008, 10, 40), secondary, 0, 0.54, 0);
      brassLip.rotation.x = Math.PI / 2;
      brassLip.scale.set(1.9, 0.95, 1);
      const basin = addMesh(g, new THREE.CylinderGeometry(0.39, 0.35, 0.03, 36), innerWater, 0, 0.535, 0);
      basin.scale.set(1.82, 1, 0.88);
      // Ergonomic spa headrest pillow
      const pillow = addMesh(g, new RoundedBoxGeometry(0.28, 0.075, 0.14, 3, 0.03), pillowMat, -0.73, 0.625, 0);
      pillow.rotation.z = -0.25;
      // Brass freestanding floor-mount filler + sleek wand
      addMesh(g, new THREE.CylinderGeometry(0.06, 0.07, 0.04, 18), secondary, 0.94, 0.02, 0);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.022, 0.88, 16), secondary, 0.94, 0.46, 0);
      const spout = addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 0.25, 12), secondary, 0.82, 0.88, 0);
      spout.rotation.z = Math.PI / 2;
      addMesh(g, new THREE.CylinderGeometry(0.014, 0.014, 0.055, 12), secondary, 0.71, 0.855, 0);
      // Walnut spa caddy tray + cream candle
      addMesh(g, new THREE.BoxGeometry(0.24, 0.026, 0.8), accent, 0, 0.625, 0);
      addMesh(g, new THREE.CylinderGeometry(0.038, 0.038, 0.07, 16), pillowMat, 0.02, 0.672, -0.14);
      addMesh(g, new THREE.CylinderGeometry(0.022, 0.022, 0.055, 14), coveGlow, 0.02, 0.715, -0.14);
      break;
    }

    case 'bath_vanity_double': {
      const mirrorGlass = new THREE.MeshStandardMaterial({
        color: '#DDE6EC',
        metalness: 0.96,
        roughness: 0.035,
      });
      const haloGlow = new THREE.MeshStandardMaterial({
        color: '#FFF6E3',
        emissive: '#FFDCA0',
        emissiveIntensity: 1.55,
      });
      const basinMat = new THREE.MeshStandardMaterial({ color: '#F8F7F4', roughness: 0.12 });
      const bottleMat = new THREE.MeshStandardMaterial({ color: '#2B2520', roughness: 0.35, metalness: 0.1 });

      // Floating fluted walnut vanity cabinet
      addMesh(g, new RoundedBoxGeometry(1.82, 0.5, 0.54, 2, 0.014), primary, 0, 0.56, 0);
      // Under-cabinet warm floating wash strip
      addMesh(g, new THREE.BoxGeometry(1.66, 0.016, 0.06), haloGlow, 0, 0.305, 0.06);
      // Vertical architectural fluting slats along front facade
      for (let i = -18; i <= 18; i++) {
        const fx = i * 0.047;
        addMesh(g, new THREE.BoxGeometry(0.022, 0.44, 0.016), primary, fx, 0.56, 0.275);
      }
      // Slim brushed-brass drawer shadow trim & pulls
      addMesh(g, new THREE.BoxGeometry(1.825, 0.014, 0.55), accent, 0, 0.815, 0);
      addMesh(g, new THREE.BoxGeometry(0.28, 0.016, 0.03), accent, -0.45, 0.71, 0.29);
      addMesh(g, new THREE.BoxGeometry(0.28, 0.016, 0.03), accent, 0.45, 0.71, 0.29);

      // Honed veined marble countertop + tall stone backsplash
      addMesh(g, new THREE.BoxGeometry(1.86, 0.052, 0.57), secondary, 0, 0.848, 0);
      addMesh(g, new THREE.BoxGeometry(1.86, 0.22, 0.025), secondary, 0, 0.985, -0.27);

      // Twin sculpted vessel basins + brushed-brass tall mixers + backlit oval pill mirrors
      for (const sx of [-0.47, 0.47]) {
        const sink = addMesh(g, new THREE.CylinderGeometry(0.22, 0.175, 0.125, 32), basinMat, sx, 0.935, 0.05);
        sink.scale.set(1.12, 1, 0.86);
        addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 0.22, 14), accent, sx, 0.98, -0.17);
        const sp = addMesh(g, new THREE.CylinderGeometry(0.011, 0.011, 0.15, 12), accent, sx, 1.075, -0.1);
        sp.rotation.x = Math.PI / 2;

        // Backlit tall oval pill mirror
        const pillHalo = addMesh(g, new THREE.TorusGeometry(0.28, 0.016, 12, 36), haloGlow, sx, 1.54, -0.255);
        pillHalo.scale.set(0.95, 1.42, 1);
        const mFrame = addMesh(g, new THREE.CylinderGeometry(0.27, 0.27, 0.024, 36), accent, sx, 1.54, -0.242);
        mFrame.rotation.x = Math.PI / 2;
        mFrame.scale.set(0.95, 1, 1.42);
        const mFace = addMesh(g, new THREE.CylinderGeometry(0.256, 0.256, 0.028, 36), mirrorGlass, sx, 1.54, -0.238);
        mFace.rotation.x = Math.PI / 2;
        mFace.scale.set(0.95, 1, 1.42);
      }

      // Center marble tray with luxury soap dispensers
      addMesh(g, new THREE.BoxGeometry(0.22, 0.018, 0.12), secondary, 0, 0.883, 0.02);
      for (const bx of [-0.05, 0.05]) {
        addMesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.12, 14), bottleMat, bx, 0.952, 0.02);
        addMesh(g, new THREE.CylinderGeometry(0.008, 0.008, 0.03, 10), accent, bx, 1.022, 0.02);
      }
      break;
    }

    case 'bath_shower_glass': {
      // Frosted satin privacy glass screen (non-transparent boutique spa privacy)
      const frostedScreen = new THREE.MeshPhysicalMaterial({
        color: '#E6ECEF',
        roughness: 0.48,
        metalness: 0.02,
        transmission: 0.1,
        transparent: true,
        opacity: 0.89,
        depthWrite: true,
      });
      const nicheGlow = new THREE.MeshStandardMaterial({
        color: '#FFF2D6',
        emissive: '#FFCF87',
        emissiveIntensity: 1.5,
      });
      const teakMat = createThreeMaterial(cloneMaterial('mat_wood_walnut'), maxAnisotropy, isSoftwareGl);

      // Honed stone shower base with subtle perimeter lip & brushed brass linear drain
      addMesh(g, new THREE.BoxGeometry(1.22, 0.07, 1.12), secondary, 0, 0.035, 0);
      addMesh(g, new THREE.BoxGeometry(0.84, 0.014, 0.065), accent, 0, 0.074, -0.4);
      // Warm backlit recessed marble feature wall strip (adds boutique spa depth)
      addMesh(g, new THREE.BoxGeometry(1.16, 2.16, 0.045), secondary, 0, 1.12, -0.535);
      // Recessed warm-glow shampoo niche with two bottles
      addMesh(g, new THREE.BoxGeometry(0.46, 0.28, 0.05), new THREE.MeshStandardMaterial({ color: '#1A1C20', roughness: 0.6 }), 0.28, 1.24, -0.51);
      addMesh(g, new THREE.BoxGeometry(0.44, 0.014, 0.04), nicheGlow, 0.28, 1.372, -0.49);
      addMesh(g, new THREE.CylinderGeometry(0.024, 0.024, 0.13, 12), accent, 0.2, 1.175, -0.495);
      addMesh(g, new THREE.CylinderGeometry(0.024, 0.024, 0.11, 12), new THREE.MeshStandardMaterial({ color: '#EFECE6', roughness: 0.3 }), 0.29, 1.165, -0.495);

      // Frosted privacy glass enclosure panels (back-side + front walk-in screen)
      addMesh(g, new THREE.BoxGeometry(0.022, 2.14, 1.06), frostedScreen, -0.585, 1.14, 0);
      addMesh(g, new THREE.BoxGeometry(0.76, 2.14, 0.022), frostedScreen, -0.2, 1.14, 0.525);
      // Subtle vertical fluted privacy ribbing on front frosted panel
      for (let i = 0; i < 9; i++) {
        addMesh(g, new THREE.BoxGeometry(0.008, 2.12, 0.028), new THREE.MeshStandardMaterial({ color: '#D8E1E6', roughness: 0.55 }), -0.52 + i * 0.08, 1.14, 0.525);
      }

      // Slim brushed-brass perimeter channels & overhead brace bar
      addMesh(g, new THREE.BoxGeometry(0.032, 2.18, 0.032), accent, -0.585, 1.15, -0.52);
      addMesh(g, new THREE.BoxGeometry(0.032, 2.18, 0.032), accent, -0.585, 1.15, 0.525);
      addMesh(g, new THREE.BoxGeometry(0.032, 2.18, 0.032), accent, 0.18, 1.15, 0.525);
      addMesh(g, new THREE.BoxGeometry(1.18, 0.026, 0.026), accent, 0, 2.2, 0.525);
      addMesh(g, new THREE.BoxGeometry(0.026, 0.026, 1.06), accent, 0.18, 2.2, 0);

      // Rainfall shower column, thermostatic mixer & square oversized brass head
      addMesh(g, new THREE.CylinderGeometry(0.017, 0.017, 1.38, 14), accent, -0.04, 1.36, -0.49);
      addMesh(g, new THREE.BoxGeometry(0.22, 0.045, 0.06), accent, -0.04, 1.04, -0.485);
      const arm = addMesh(g, new THREE.CylinderGeometry(0.014, 0.014, 0.36, 12), accent, -0.04, 2.04, -0.31);
      arm.rotation.x = Math.PI / 2;
      addMesh(g, new THREE.BoxGeometry(0.32, 0.02, 0.32), accent, -0.04, 2.02, -0.15);

      // Small luxury teak slatted spa bench stool in corner
      addMesh(g, new THREE.BoxGeometry(0.34, 0.03, 0.24), teakMat, -0.34, 0.42, -0.32);
      for (const lx of [-0.46, -0.22]) {
        for (const lz of [-0.4, -0.24]) {
          addMesh(g, new THREE.BoxGeometry(0.028, 0.35, 0.028), teakMat, lx, 0.23, lz);
        }
      }
      break;
    }

    case 'bath_toilet_modern': {
      const glow = new THREE.MeshStandardMaterial({
        color: '#FFF1D4',
        emissive: '#FFCF86',
        emissiveIntensity: 1.3,
      });
      // Concealed marble cistern half-wall with slim warm under-ledge light
      addMesh(g, new THREE.BoxGeometry(0.56, 1.12, 0.16), secondary, 0, 0.56, -0.32);
      addMesh(g, new THREE.BoxGeometry(0.6, 0.032, 0.19), secondary, 0, 1.135, -0.315);
      addMesh(g, new THREE.BoxGeometry(0.54, 0.014, 0.025), glow, 0, 1.11, -0.235);
      // Brushed-brass architectural dual-flush plate
      addMesh(g, new THREE.BoxGeometry(0.24, 0.15, 0.02), accent, 0, 0.92, -0.235);
      addMesh(g, new THREE.BoxGeometry(0.09, 0.09, 0.026), accent, -0.055, 0.92, -0.23);
      addMesh(g, new THREE.BoxGeometry(0.055, 0.09, 0.026), accent, 0.06, 0.92, -0.23);
      // Rimless sculpted wall-hung ceramic bowl & sleek soft-close lid
      addMesh(g, new RoundedBoxGeometry(0.39, 0.29, 0.53, 3, 0.085), primary, 0, 0.3, -0.01);
      addMesh(g, new RoundedBoxGeometry(0.4, 0.042, 0.49, 2, 0.018), primary, 0, 0.465, 0.02);
      break;
    }

    case 'bath_towel_rail': {
      const taupeMat = new THREE.MeshStandardMaterial({ color: '#B4A796', roughness: 0.92 });
      for (const sx of [-0.28, 0.28]) {
        addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 1.24, 14), primary, sx, 0.98, 0);
        addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.07, 14), primary, sx, 0.46, -0.04).rotation.x = Math.PI / 2;
        addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.07, 14), primary, sx, 1.48, -0.04).rotation.x = Math.PI / 2;
      }
      for (const ry of [0.56, 0.79, 1.02, 1.25, 1.48]) {
        const bar = addMesh(g, new THREE.CylinderGeometry(0.011, 0.011, 0.56, 12), primary, 0, ry, 0);
        bar.rotation.z = Math.PI / 2;
      }
      // Layered boutique spa folded bath towels (oat cream + warm stone taupe)
      addMesh(g, new RoundedBoxGeometry(0.36, 0.34, 0.075, 3, 0.024), secondary, -0.06, 1.15, 0.028);
      addMesh(g, new RoundedBoxGeometry(0.32, 0.28, 0.065, 3, 0.022), taupeMat, 0.08, 0.72, 0.026);
      break;
    }

    // ---- DRESSING ROOM / WALK-IN CLOSET ----
    case 'dressing_closet_lshape': {
      const ledMat = new THREE.MeshStandardMaterial({
        color: '#FFF3DA',
        emissive: '#FFDA9E',
        emissiveIntensity: 1.4,
      });
      // Back full-height wardrobe wall (2.6m wide x 2.35m tall)
      addMesh(g, new THREE.BoxGeometry(2.6, 2.35, 0.04), primary, 0, 1.175, -0.58);
      for (const dx of [-1.28, -0.44, 0.44, 1.28]) {
        addMesh(g, new THREE.BoxGeometry(0.04, 2.35, 0.58), primary, dx, 1.175, -0.3);
      }
      // Illuminated top & mid shelves
      for (const sy of [0.35, 0.7, 1.98, 2.32]) {
        addMesh(g, new THREE.BoxGeometry(2.58, 0.035, 0.58), primary, 0, sy, -0.3);
      }
      addMesh(g, new THREE.BoxGeometry(2.52, 0.016, 0.02), ledMat, 0, 1.955, -0.06);
      // Brass hanging rails + curated neutral garments silhouettes
      const rod = addMesh(g, new THREE.CylinderGeometry(0.014, 0.014, 0.84, 12), accent, -0.86, 1.82, -0.3);
      rod.rotation.z = Math.PI / 2;
      const rodR = addMesh(g, new THREE.CylinderGeometry(0.014, 0.014, 0.84, 12), accent, 0.86, 1.82, -0.3);
      rodR.rotation.z = Math.PI / 2;
      const garmentColors = ['#EAE5DC', '#3A3F47', '#8D7B68', '#C6BBA8', '#525C58'];
      garmentColors.forEach((col, idx) => {
        const gMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 });
        addMesh(g, new THREE.BoxGeometry(0.065, 0.82, 0.42), gMat, -1.08 + idx * 0.11, 1.38, -0.3);
        addMesh(g, new THREE.BoxGeometry(0.065, 0.74, 0.42), gMat, 0.64 + idx * 0.11, 1.42, -0.3);
      });
      // Center folded knit shelves & drawers
      for (const sy of [1.05, 1.38, 1.7]) {
        addMesh(g, new THREE.BoxGeometry(0.84, 0.03, 0.54), primary, 0, sy, -0.3);
        addMesh(g, new RoundedBoxGeometry(0.28, 0.14, 0.34, 2, 0.03), secondary, -0.18, sy + 0.085, -0.28);
        addMesh(g, new RoundedBoxGeometry(0.28, 0.11, 0.34, 2, 0.03), accent, 0.18, sy + 0.07, -0.28);
      }
      // Left return wing forming clean L-shape dressing corner
      addMesh(g, new THREE.BoxGeometry(0.56, 2.35, 1.35), primary, -1.56, 1.175, 0.08);
      addMesh(g, new THREE.BoxGeometry(0.02, 2.28, 1.28), secondary, -1.27, 1.16, 0.08);
      break;
    }

    case 'dressing_island_glass': {
      const glassTop = new THREE.MeshPhysicalMaterial({
        color: '#E5EEF0',
        roughness: 0.06,
        transmission: 0.85,
        transparent: true,
        opacity: 0.36,
      });
      // Plinth + drawer carcass
      addMesh(g, new THREE.BoxGeometry(1.36, 0.08, 0.76), accent, 0, 0.04, 0);
      addMesh(g, new RoundedBoxGeometry(1.42, 0.66, 0.82, 2, 0.015), primary, 0, 0.41, 0);
      // Display jewelry grid inside recessed tray
      addMesh(g, new THREE.BoxGeometry(1.32, 0.06, 0.72), secondary, 0, 0.75, 0);
      for (const gx of [-0.32, 0.0, 0.32]) {
        addMesh(g, new THREE.BoxGeometry(0.014, 0.065, 0.7), accent, gx, 0.755, 0);
      }
      // Clear tempered glass top slab
      addMesh(g, new THREE.BoxGeometry(1.44, 0.024, 0.84), glassTop, 0, 0.81, 0);
      // Drawer brass handles
      for (const sy of [0.28, 0.52]) {
        addMesh(g, new THREE.BoxGeometry(0.32, 0.016, 0.028), accent, -0.35, sy, 0.42);
        addMesh(g, new THREE.BoxGeometry(0.32, 0.016, 0.028), accent, 0.35, sy, 0.42);
      }
      break;
    }

    case 'dressing_vanity_desk': {
      const mirrorGlass = new THREE.MeshStandardMaterial({
        color: '#DCE4EA',
        metalness: 0.96,
        roughness: 0.04,
      });
      const haloGlow = new THREE.MeshStandardMaterial({
        color: '#FFF4DC',
        emissive: '#FFE0A3',
        emissiveIntensity: 1.45,
      });
      // Slim tabletop & drawers
      addMesh(g, new RoundedBoxGeometry(1.25, 0.14, 0.52, 2, 0.015), primary, 0, 0.7, 0);
      for (const lx of [-0.56, 0.56]) {
        for (const lz of [-0.21, 0.21]) {
          addMesh(g, new THREE.CylinderGeometry(0.018, 0.014, 0.64, 12), secondary, lx, 0.32, lz);
        }
      }
      // Backlit Hollywood oval mirror
      const ring = addMesh(g, new THREE.TorusGeometry(0.36, 0.016, 12, 36), haloGlow, 0, 1.24, -0.2);
      ring.scale.set(0.92, 1.15, 1);
      const face = addMesh(g, new THREE.CylinderGeometry(0.34, 0.34, 0.02, 36), mirrorGlass, 0, 1.24, -0.21);
      face.rotation.x = Math.PI / 2;
      face.scale.set(0.92, 1, 1.15);
      // Upholstered vanity pouf stool tucked in front
      addMesh(g, new THREE.CylinderGeometry(0.21, 0.19, 0.42, 24), accent, 0, 0.21, 0.44);
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.22, 0.04, 24), secondary, 0, 0.02, 0.44);
      break;
    }

    // ---- CANTILEVERED GLASS BALCONY ----
    case 'arch_balcony_glass': {
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: '#CBE2E8',
        roughness: 0.05,
        metalness: 0.05,
        transmission: 0.86,
        transparent: true,
        opacity: 0.36,
      });
      const w = 4.6;
      const d = 1.6;
      // Structural outdoor deck slab
      addMesh(g, new THREE.BoxGeometry(w, 0.16, d), primary, 0, -0.08, 0);
      addMesh(g, new THREE.BoxGeometry(w + 0.08, 0.06, d + 0.08), secondary, 0, -0.14, 0);
      // Front & side frameless glass balustrades
      addMesh(g, new THREE.BoxGeometry(w - 0.12, 1.05, 0.024), glassMat, 0, 0.525, d / 2 - 0.05);
      addMesh(g, new THREE.BoxGeometry(0.024, 1.05, d - 0.08), glassMat, -w / 2 + 0.05, 0.525, 0);
      addMesh(g, new THREE.BoxGeometry(0.024, 1.05, d - 0.08), glassMat, w / 2 - 0.05, 0.525, 0);
      // Brushed brass/steel top handrail & stanchion posts
      addMesh(g, new THREE.BoxGeometry(w, 0.036, 0.045), secondary, 0, 1.06, d / 2 - 0.05);
      addMesh(g, new THREE.BoxGeometry(0.045, 0.036, d), secondary, -w / 2 + 0.05, 1.06, 0);
      addMesh(g, new THREE.BoxGeometry(0.045, 0.036, d), secondary, w / 2 - 0.05, 1.06, 0);
      for (const px of [-w / 2 + 0.05, -w / 6, w / 6, w / 2 - 0.05]) {
        addMesh(g, new THREE.BoxGeometry(0.04, 1.06, 0.04), secondary, px, 0.53, d / 2 - 0.05);
      }
      break;
    }

    // ---- AIR CONDITIONING / CLIMATE ----
    case 'ac_split_unit': {
      const ledDisp = new THREE.MeshStandardMaterial({
        color: '#8DE2FF',
        emissive: '#3DA5B8',
        emissiveIntensity: 1.6,
      });
      // Sleek beveled indoor wall-mount evaporator body
      addMesh(g, new RoundedBoxGeometry(1.06, 0.31, 0.24, 3, 0.035), primary, 0, 0, 0);
      // Dark intake seam & adjustable bottom louver vane
      addMesh(g, new THREE.BoxGeometry(0.96, 0.02, 0.04), secondary, 0, -0.105, 0.11);
      const vane = addMesh(g, new THREE.BoxGeometry(0.96, 0.018, 0.06), primary, 0, -0.125, 0.12);
      vane.rotation.x = 0.45;
      // Subtle digital temp LED readout on right face
      addMesh(g, new THREE.BoxGeometry(0.08, 0.024, 0.012), ledDisp, 0.34, 0.04, 0.122);
      break;
    }

    case 'ac_tower_modern': {
      const ventMat = new THREE.MeshStandardMaterial({ color: '#1F2329', roughness: 0.7 });
      addMesh(g, new THREE.CylinderGeometry(0.24, 0.27, 0.06, 28), secondary, 0, 0.03, 0);
      addMesh(g, new RoundedBoxGeometry(0.46, 1.76, 0.38, 3, 0.04), primary, 0, 0.94, 0);
      addMesh(g, new THREE.BoxGeometry(0.32, 0.56, 0.02), ventMat, 0, 1.38, 0.19);
      addMesh(g, new THREE.BoxGeometry(0.14, 0.08, 0.025), accent, 0, 0.98, 0.192);
      break;
    }

    // ---- HOME OFFICE ----
    case 'office_desk_executive': {
      // Desktop slab with subtle chamfer
      addMesh(g, new RoundedBoxGeometry(1.8, 0.055, 0.8, 2, 0.01), primary, 0, 0.735, 0);
      // Drawer pedestal on right side
      addMesh(g, new RoundedBoxGeometry(0.48, 0.66, 0.72, 2, 0.012), primary, 0.62, 0.38, 0);
      for (const dy of [0.22, 0.42, 0.6]) {
        addMesh(g, new THREE.BoxGeometry(0.22, 0.014, 0.022), accent, 0.62, dy, 0.365);
      }
      // Architectural steel trestle leg frame on left
      addMesh(g, new THREE.BoxGeometry(0.05, 0.72, 0.72), secondary, -0.78, 0.36, 0);
      addMesh(g, new THREE.BoxGeometry(0.07, 0.03, 0.74), accent, -0.78, 0.015, 0);
      // Modesty back panel
      addMesh(g, new THREE.BoxGeometry(1.18, 0.38, 0.03), secondary, -0.16, 0.52, -0.34);
      // Minimalist open laptop + brass desk lamp accent
      addMesh(g, new RoundedBoxGeometry(0.34, 0.012, 0.24, 1, 0.004), secondary, -0.12, 0.77, 0.05);
      const screen = addMesh(g, new THREE.BoxGeometry(0.34, 0.22, 0.01), secondary, -0.12, 0.88, -0.07);
      screen.rotation.x = -0.18;
      addMesh(g, new THREE.CylinderGeometry(0.075, 0.085, 0.025, 20), accent, -0.68, 0.775, -0.18);
      addMesh(g, new THREE.CylinderGeometry(0.01, 0.01, 0.36, 12), accent, -0.68, 0.96, -0.18);
      const shade = addMesh(g, new THREE.CylinderGeometry(0.055, 0.095, 0.09, 20), accent, -0.62, 1.12, -0.14);
      shade.rotation.z = -0.45;
      break;
    }

    case 'office_chair_ergonomic': {
      // 5-star caster base
      addMesh(g, new THREE.CylinderGeometry(0.032, 0.038, 0.36, 16), secondary, 0, 0.24, 0);
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const arm = addMesh(g, new THREE.BoxGeometry(0.3, 0.028, 0.032), secondary, Math.cos(ang) * 0.15, 0.06, Math.sin(ang) * 0.15);
        arm.rotation.y = -ang;
        addMesh(g, new THREE.CylinderGeometry(0.024, 0.024, 0.028, 12), accent, Math.cos(ang) * 0.29, 0.028, Math.sin(ang) * 0.29).rotation.x = Math.PI / 2;
      }
      // Contoured seat cushion
      addMesh(g, new RoundedBoxGeometry(0.52, 0.09, 0.48, 3, 0.03), primary, 0, 0.46, 0.02);
      // Tall ergonomic backrest & lumbar support
      addMesh(g, new RoundedBoxGeometry(0.48, 0.62, 0.08, 3, 0.025), primary, 0, 0.81, -0.21);
      addMesh(g, new RoundedBoxGeometry(0.46, 0.14, 0.06, 2, 0.025), accent, 0, 0.64, -0.18);
      // Sculpted armrests
      for (const sx of [-0.28, 0.28]) {
        addMesh(g, new THREE.BoxGeometry(0.032, 0.21, 0.045), secondary, sx, 0.56, 0.0);
        addMesh(g, new RoundedBoxGeometry(0.065, 0.03, 0.24, 2, 0.01), primary, sx, 0.67, 0.03);
      }
      break;
    }

    // ---- KITCHEN APPLIANCE ----
    case 'kitchen_fridge_french': {
      // Main tall cabinet body
      addMesh(g, new RoundedBoxGeometry(0.96, 1.92, 0.68, 2, 0.012), primary, 0, 0.96, -0.02);
      // Bottom freezer drawer
      addMesh(g, new RoundedBoxGeometry(0.92, 0.56, 0.055, 2, 0.01), primary, 0, 0.31, 0.33);
      // Twin upper French doors
      addMesh(g, new RoundedBoxGeometry(0.45, 1.24, 0.055, 2, 0.01), primary, -0.235, 1.24, 0.33);
      addMesh(g, new RoundedBoxGeometry(0.45, 1.24, 0.055, 2, 0.01), primary, 0.235, 1.24, 0.33);
      // Recessed water/ice dispenser alcove
      const recess = new THREE.MeshStandardMaterial({ color: '#14171D', roughness: 0.5 });
      addMesh(g, new THREE.BoxGeometry(0.22, 0.28, 0.022), recess, -0.24, 1.22, 0.352);
      // Long brushed brass vertical & horizontal handles
      addMesh(g, new THREE.CylinderGeometry(0.013, 0.013, 0.68, 12), secondary, -0.045, 1.24, 0.39);
      addMesh(g, new THREE.CylinderGeometry(0.013, 0.013, 0.68, 12), secondary, 0.045, 1.24, 0.39);
      const fh = addMesh(g, new THREE.CylinderGeometry(0.013, 0.013, 0.62, 12), secondary, 0, 0.51, 0.39);
      fh.rotation.z = Math.PI / 2;
      break;
    }

    // ---- WALL SCONCE ----
    case 'light_wall_sconce': {
      const glow = new THREE.MeshStandardMaterial({
        color: '#FFF5E0',
        emissive: '#FFDA98',
        emissiveIntensity: 1.85,
        roughness: 0.35,
      });
      addMesh(g, new RoundedBoxGeometry(0.11, 0.42, 0.028, 2, 0.008), primary, 0, 0.22, -0.04);
      addMesh(g, new THREE.CylinderGeometry(0.052, 0.052, 0.34, 24), glow, 0, 0.22, 0.02);
      addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.025, 24), primary, 0, 0.39, 0.02);
      addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.025, 24), primary, 0, 0.05, 0.02);
      break;
    }

    // ---- ENTRY CONSOLE ----
    case 'storage_entry_console': {
      // Sculpted twin fluted travertine pedestal legs
      for (const lx of [-0.46, 0.46]) {
        addMesh(g, new THREE.CylinderGeometry(0.12, 0.14, 0.76, 20), secondary, lx, 0.38, 0);
      }
      // Slim Carrara marble top slab
      addMesh(g, new RoundedBoxGeometry(1.5, 0.05, 0.42, 2, 0.012), primary, 0, 0.79, 0);
      // Center brass sculptural bowl
      addMesh(g, new THREE.CylinderGeometry(0.14, 0.08, 0.075, 24), accent, 0, 0.855, 0);
      break;
    }

    // ---- MODERN LINEAR FIREPLACE ----
    case 'decor_fireplace_modern': {
      const boxMat = new THREE.MeshStandardMaterial({ color: '#14161B', roughness: 0.75 });
      const flameMat = new THREE.MeshStandardMaterial({
        color: '#FFB45A',
        emissive: '#FF7B24',
        emissiveIntensity: 2.2,
      });
      // Travertine hearth plinth + monolithic surround
      addMesh(g, new RoundedBoxGeometry(2.1, 0.18, 0.44, 2, 0.015), primary, 0, 0.09, 0);
      addMesh(g, new RoundedBoxGeometry(2.04, 0.54, 0.38, 2, 0.015), primary, 0, 0.45, -0.02);
      // Recessed blackened firebox opening
      addMesh(g, new THREE.BoxGeometry(1.42, 0.28, 0.12), boxMat, 0, 0.44, 0.13);
      // Glowing linear flame strip
      addMesh(g, new THREE.BoxGeometry(1.24, 0.075, 0.045), flameMat, 0, 0.34, 0.155);
      // Slim brass trim lip
      addMesh(g, new THREE.BoxGeometry(1.46, 0.016, 0.04), accent, 0, 0.295, 0.175);
      break;
    }

    default: {
      // Fallback architectural pedestal plinth (multi-part)
      addMesh(g, new THREE.BoxGeometry(0.8, 0.08, 0.8), secondary, 0, 0.04, 0);
      addMesh(g, new RoundedBoxGeometry(0.76, 0.72, 0.76, 2, 0.02), primary, 0, 0.44, 0);
      break;
    }
  }

  // Ensure bottom-center grounding strictly at Y=0 and apply entity metadata
  enableShadows(g, true, true);
  g.position.set(obj.position.x, obj.position.y, obj.position.z);
  g.rotation.set(
    THREE.MathUtils.degToRad(obj.rotation.x),
    THREE.MathUtils.degToRad(obj.rotation.y),
    THREE.MathUtils.degToRad(obj.rotation.z)
  );
  g.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);

  g.traverse((c) => {
    c.userData = { ...c.userData, entityType: 'object', entityId: obj.id };
  });

  return g;
}

const externalModelCache = new Map<string, THREE.Group>();

export async function loadExternalModelGroup(
  obj: SceneObjectEntity,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): Promise<THREE.Group> {
  const url = obj.externalModelUrl;
  if (!url) return buildFurnitureGroup(obj, maxAnisotropy, isSoftwareGl);

  let sourceGroup: THREE.Group;
  if (externalModelCache.has(url)) {
    sourceGroup = externalModelCache.get(url)!.clone(true);
  } else {
    if (obj.sourceType === 'external_obj') {
      const loader = new OBJLoader();
      sourceGroup = await loader.loadAsync(url);
    } else if (obj.sourceType === 'external_fbx') {
      const loader = new FBXLoader();
      sourceGroup = await loader.loadAsync(url);
    } else {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      sourceGroup = gltf.scene;
    }

    // Normalize pivot to bottom-center Y=0 and realistic meter bounds
    const box = new THREE.Box3().setFromObject(sourceGroup);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    sourceGroup.position.set(-center.x, -box.min.y, -center.z);
    const maxDim = Math.max(size.x, size.y, size.z, 0.01);
    const wrapper = new THREE.Group();
    wrapper.add(sourceGroup);
    if (maxDim > 8 || maxDim < 0.05) {
      // Auto-scale wildly mismatched FBX/OBJ units into ~1.2m architectural scale
      const factor = 1.2 / maxDim;
      wrapper.scale.setScalar(factor);
    }
    externalModelCache.set(url, wrapper);
    sourceGroup = wrapper.clone(true);
  }

  // Apply custom material tint when user overrides primaryMaterial on imported OBJ/no-material meshes
  const fallbackMat = createThreeMaterial(obj.primaryMaterial, maxAnisotropy, isSoftwareGl);
  sourceGroup.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      if (!child.material || (Array.isArray(child.material) && child.material.length === 0)) {
        child.material = fallbackMat;
      }
      child.userData = { entityType: 'object', entityId: obj.id };
    }
  });

  const container = new THREE.Group();
  container.name = `object_${obj.id}`;
  container.add(sourceGroup);
  container.position.set(obj.position.x, obj.position.y, obj.position.z);
  container.rotation.set(
    THREE.MathUtils.degToRad(obj.rotation.x),
    THREE.MathUtils.degToRad(obj.rotation.y),
    THREE.MathUtils.degToRad(obj.rotation.z)
  );
  container.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);
  container.userData = { entityType: 'object', entityId: obj.id };
  return container;
}
