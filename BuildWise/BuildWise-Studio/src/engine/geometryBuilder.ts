import * as THREE from 'three';
import type {
  ColumnEntity,
  GardenZoneEntity,
  PlotBounds,
  RoomEntity,
  WallEntity,
  WallOpening,
} from '../types/scene.ts';
import { createThreeMaterial } from './proceduralTextures.ts';
import { cloneMaterial } from '../data/catalog.ts';

function normalizeWorldUv(geo: THREE.BufferGeometry, tileUnit = 1.0): void {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uvs = geo.attributes.uv;
  if (!pos || !nrm || !uvs) return;

  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);

    if (ny >= nx && ny >= nz) {
      uvs.setXY(i, px * tileUnit, pz * tileUnit);
    } else if (nz >= nx && nz >= ny) {
      uvs.setXY(i, px * tileUnit, py * tileUnit);
    } else {
      uvs.setXY(i, pz * tileUnit, py * tileUnit);
    }
  }
  uvs.needsUpdate = true;
}

export function buildRoomMesh(
  room: RoomEntity,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.name = `room_${room.id}`;
  group.userData = { entityType: 'room', entityId: room.id };

  // Floor slab (top surface strictly at Y = 0.00)
  const floorThickness = 0.14;
  const floorGeo = new THREE.BoxGeometry(room.length, floorThickness, room.width);
  const floorMat = createThreeMaterial(
    room.floorMaterial,
    maxAnisotropy,
    isSoftwareGl,
    room.length * 0.55,
    room.width * 0.55
  );
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(room.centerX, -floorThickness / 2, room.centerZ);
  floor.receiveShadow = true;
  floor.castShadow = false;
  floor.userData = { entityType: 'room', entityId: room.id, surface: 'floor' };
  group.add(floor);

  // Subtle architectural plinth trim under slab
  const plinthGeo = new THREE.BoxGeometry(room.length + 0.04, 0.06, room.width + 0.04);
  const plinthMat = createThreeMaterial(
    { ...cloneMaterial('mat_concrete_arch'), color: '#2B2F37', roughness: 0.78 },
    maxAnisotropy,
    isSoftwareGl
  );
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.set(room.centerX, -floorThickness - 0.03, room.centerZ);
  plinth.receiveShadow = true;
  group.add(plinth);

  // Optional Ceiling slab
  if (room.showCeiling) {
    const ceilThick = 0.12;
    const ceilGeo = new THREE.BoxGeometry(room.length + 0.06, ceilThick, room.width + 0.06);
    const ceilMat = createThreeMaterial(
      room.ceilingMaterial,
      maxAnisotropy,
      isSoftwareGl,
      room.length * 0.35,
      room.width * 0.35
    );
    const ceiling = new THREE.Mesh(ceilGeo, ceilMat);
    ceiling.position.set(room.centerX, room.wallHeight + ceilThick / 2, room.centerZ);
    ceiling.castShadow = true;
    ceiling.receiveShadow = true;
    ceiling.userData = { entityType: 'room', entityId: room.id, surface: 'ceiling' };
    group.add(ceiling);
  }

  return group;
}

/**
 * Builds a REAL architectural wall with true geometric cutouts (THREE.Shape holes extruded across wall thickness),
 * complete with recessed frames, mullions, transmissive glazing, lintels, sills, and panel doors.
 */
export function buildWallMesh(
  wall: WallEntity,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.name = `wall_${wall.id}`;
  group.userData = { entityType: 'wall', entityId: wall.id };

  const dx = wall.end.x - wall.start.x;
  const dz = wall.end.z - wall.start.z;
  const length = Math.hypot(dx, dz);
  if (length < 0.05) return group;

  const angle = Math.atan2(-dz, dx);
  group.position.set(wall.start.x, 0, wall.start.z);
  group.rotation.y = angle;

  // Build 2D wall profile in local XY plane (x: 0..length, y: 0..height)
  const wallShape = new THREE.Shape();
  wallShape.moveTo(0, 0);
  wallShape.lineTo(length, 0);
  wallShape.lineTo(length, wall.height);
  wallShape.lineTo(0, wall.height);
  wallShape.closePath();

  const validOpenings: WallOpening[] = [];
  for (const opening of wall.openings) {
    const hw = opening.width / 2;
    const x0 = THREE.MathUtils.clamp(opening.offset - hw, 0.08, length - 0.12);
    const x1 = THREE.MathUtils.clamp(opening.offset + hw, x0 + 0.1, length - 0.08);
    const y0 = Math.max(0.002, opening.sillHeight);
    const y1 = Math.min(wall.height - 0.08, opening.sillHeight + opening.height);
    if (x1 - x0 < 0.15 || y1 - y0 < 0.25) continue;

    const hole = new THREE.Path();
    if (opening.style === 'circular_porthole') {
      const r = Math.min((x1 - x0) / 2, (y1 - y0) / 2);
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      hole.absarc(cx, cy, r, 0, Math.PI * 2, false);
      wallShape.holes.push(hole);
      validOpenings.push({
        ...opening,
        offset: cx,
        width: r * 2,
        height: r * 2,
        sillHeight: cy - r,
      });
      continue;
    } else if (opening.style === 'arched_mullion' && y1 - y0 > (x1 - x0) * 0.55) {
      const r = (x1 - x0) / 2;
      const springY = y1 - r;
      hole.moveTo(x0, y0);
      hole.lineTo(x1, y0);
      hole.lineTo(x1, springY);
      hole.absarc((x0 + x1) / 2, springY, r, 0, Math.PI, false);
      hole.lineTo(x0, y0);
    } else {
      hole.moveTo(x0, y0);
      hole.lineTo(x1, y0);
      hole.lineTo(x1, y1);
      hole.lineTo(x0, y1);
      hole.closePath();
    }
    wallShape.holes.push(hole);
    validOpenings.push({ ...opening, offset: (x0 + x1) / 2, width: x1 - x0, height: y1 - y0, sillHeight: y0 });
  }

  const extrudeGeo = new THREE.ExtrudeGeometry(wallShape, {
    depth: wall.thickness,
    bevelEnabled: false,
    curveSegments: 20,
  });
  // Center extrusion along Z so wall center sits cleanly on start -> end axis
  extrudeGeo.translate(0, 0, -wall.thickness / 2);
  normalizeWorldUv(extrudeGeo, 0.5);

  const wallMat = createThreeMaterial(wall.material, maxAnisotropy, isSoftwareGl, 1, 1);
  const wallMesh = new THREE.Mesh(extrudeGeo, wallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  wallMesh.userData = { entityType: 'wall', entityId: wall.id };
  group.add(wallMesh);

  // Subtle architectural skirting baseboard along bottom of wall (skipping door openings)
  const baseboardMat = createThreeMaterial(
    { ...wall.material, roughness: Math.max(0.35, wall.material.roughness - 0.15) },
    maxAnisotropy,
    isSoftwareGl
  );
  const skirtH = 0.08;
  const skirtGeo = new THREE.BoxGeometry(length, skirtH, wall.thickness + 0.022);
  // Segment baseboard around doors so nothing crosses a doorway
  const doorSpans = validOpenings
    .filter((o) => o.type === 'door' && o.sillHeight < 0.05)
    .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as const)
    .sort((a, b) => a[0] - b[0]);

  let cursor = 0;
  for (const [d0, d1] of doorSpans) {
    if (d0 - cursor > 0.05) {
      const segW = d0 - cursor;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(segW, skirtH, wall.thickness + 0.024), baseboardMat);
      seg.position.set(cursor + segW / 2, skirtH / 2, 0);
      seg.receiveShadow = true;
      group.add(seg);
    }
    cursor = d1;
  }
  if (length - cursor > 0.05) {
    const segW = length - cursor;
    const seg = new THREE.Mesh(new THREE.BoxGeometry(segW, skirtH, wall.thickness + 0.024), baseboardMat);
    seg.position.set(cursor + segW / 2, skirtH / 2, 0);
    seg.receiveShadow = true;
    group.add(seg);
  }
  skirtGeo.dispose();

  // Build real 3D frames, mullions, glass, and panels inside each cut-through opening
  for (const opening of validOpenings) {
    const openGroup = buildOpeningAssembly(wall, opening, maxAnisotropy, isSoftwareGl);
    group.add(openGroup);
  }

  return group;
}

function buildOpeningAssembly(
  wall: WallEntity,
  opening: WallOpening,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): THREE.Group {
  const g = new THREE.Group();
  g.name = `opening_${opening.id}`;
  g.userData = { entityType: 'opening', entityId: opening.id, wallId: wall.id };

  const frameMat = createThreeMaterial(
    opening.frameMaterial ?? cloneMaterial('mat_metal_blackened_steel'),
    maxAnisotropy,
    isSoftwareGl
  );
  const panelMat = createThreeMaterial(
    opening.panelMaterial ??
      cloneMaterial(opening.type === 'window' ? 'mat_glass_clear' : 'mat_wood_walnut'),
    maxAnisotropy,
    isSoftwareGl
  );
  const brassMat = createThreeMaterial(cloneMaterial('mat_metal_brass'), maxAnisotropy, isSoftwareGl);

  const w = opening.width;
  const h = opening.height;
  const sill = opening.sillHeight;
  const t = wall.thickness;
  const ft = 0.055; // frame profile thickness
  const fd = t + 0.03; // slight proud architectural reveal casing

  g.position.set(opening.offset, sill, 0);

  // Special full circular porthole window assembly
  if (opening.type === 'window' && opening.style === 'circular_porthole') {
    const r = Math.min(w, h) / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, ft * 0.65, 16, 40), frameMat);
    ring.position.set(0, r, 0);
    ring.castShadow = true;
    g.add(ring);

    const glass = new THREE.Mesh(new THREE.CylinderGeometry(r - ft * 0.25, r - ft * 0.25, 0.02, 36), panelMat);
    glass.rotation.x = Math.PI / 2;
    glass.position.set(0, r, 0);
    glass.renderOrder = 2;
    g.add(glass);

    // Subtle brass cross mullion
    const crossH = new THREE.Mesh(new THREE.BoxGeometry((r - ft * 0.3) * 2, 0.024, 0.045), brassMat);
    crossH.position.set(0, r, 0);
    g.add(crossH);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.024, (r - ft * 0.3) * 2, 0.045), brassMat);
    crossV.position.set(0, r, 0);
    g.add(crossV);

    g.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.userData = { ...child.userData, entityType: 'opening', entityId: opening.id, wallId: wall.id };
      }
    });
    return g;
  }

  // Outer perimeter jamb frame
  const isArched = opening.type === 'window' && opening.style === 'arched_mullion' && h > w * 0.55;
  const sideH = isArched ? Math.max(0.2, h - w / 2) : h;

  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(ft, sideH, fd), frameMat);
  leftJamb.position.set(-w / 2 + ft / 2, sideH / 2, 0);
  leftJamb.castShadow = true;
  leftJamb.receiveShadow = true;
  g.add(leftJamb);

  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(ft, sideH, fd), frameMat);
  rightJamb.position.set(w / 2 - ft / 2, sideH / 2, 0);
  rightJamb.castShadow = true;
  rightJamb.receiveShadow = true;
  g.add(rightJamb);

  if (isArched) {
    const archR = (w - ft) / 2;
    const archFrame = new THREE.Mesh(
      new THREE.TorusGeometry(archR, ft * 0.55, 14, 32, Math.PI),
      frameMat
    );
    archFrame.position.set(0, sideH, 0);
    archFrame.castShadow = true;
    g.add(archFrame);
  } else {
    const topHead = new THREE.Mesh(new THREE.BoxGeometry(w, ft, fd), frameMat);
    topHead.position.set(0, h - ft / 2, 0);
    topHead.castShadow = true;
    g.add(topHead);
  }

  if (opening.type === 'window') {
    // Architectural stone/metal projecting sill
    const sillMesh = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.045, t + 0.09), frameMat);
    sillMesh.position.set(0, 0.02, 0);
    sillMesh.castShadow = true;
    sillMesh.receiveShadow = true;
    g.add(sillMesh);

    const innerW = w - ft * 2;
    const innerH = h - ft * 1.8;

    if (opening.style === 'bay_window') {
      // Real projecting 3D bay window box with angled side cheeks & panoramic front pane
      const proj = 0.42;
      const baseShelf = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.07, proj + t + 0.06), frameMat);
      baseShelf.position.set(0, 0.025, -proj / 2);
      baseShelf.castShadow = true;
      baseShelf.receiveShadow = true;
      g.add(baseShelf);

      const hood = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.08, proj + t + 0.06), frameMat);
      hood.position.set(0, h - 0.02, -proj / 2);
      hood.castShadow = true;
      g.add(hood);

      const frontW = w - 0.12;
      const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(frontW, innerH, 0.02), panelMat);
      frontGlass.position.set(0, ft * 0.8 + innerH / 2, -proj);
      frontGlass.renderOrder = 2;
      g.add(frontGlass);

      // Front corner mullions & side panes
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(ft, h, ft), frameMat);
        post.position.set(sx * (w / 2 - ft / 2), h / 2, -proj);
        post.castShadow = true;
        g.add(post);

        const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, innerH, proj - 0.04), panelMat);
        sideGlass.position.set(sx * (w / 2 - ft / 2), ft * 0.8 + innerH / 2, -proj / 2);
        sideGlass.renderOrder = 2;
        g.add(sideGlass);
      }

      const midPost = new THREE.Mesh(new THREE.BoxGeometry(0.035, innerH, 0.055), frameMat);
      midPost.position.set(0, ft * 0.8 + innerH / 2, -proj);
      g.add(midPost);
    } else if (isArched) {
      const archR = innerW / 2;
      const glassShape = new THREE.Shape();
      glassShape.moveTo(-archR, 0);
      glassShape.lineTo(archR, 0);
      glassShape.lineTo(archR, sideH - ft * 0.4);
      glassShape.absarc(0, sideH - ft * 0.4, archR, 0, Math.PI, false);
      glassShape.closePath();
      const glass = new THREE.Mesh(new THREE.ShapeGeometry(glassShape, 24), panelMat);
      glass.position.set(0, ft * 0.4, 0);
      glass.renderOrder = 2;
      g.add(glass);

      const midV = new THREE.Mesh(new THREE.BoxGeometry(0.03, h - ft, 0.05), frameMat);
      midV.position.set(0, h / 2, 0);
      g.add(midV);
      const midH = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.03, 0.05), frameMat);
      midH.position.set(0, sideH, 0);
      g.add(midH);
    } else {
      // Standard rectangular glass pane
      const glass = new THREE.Mesh(new THREE.BoxGeometry(innerW, innerH, 0.018), panelMat);
      glass.position.set(0, ft * 0.8 + innerH / 2, 0);
      glass.renderOrder = 2;
      g.add(glass);

      // Style-specific mullions
      const mullionThick = 0.032;
      if (opening.style === 'panoramic_fixed') {
        const divs = innerW > 2.8 ? 3 : 2;
        for (let i = 1; i < divs; i++) {
          const mx = -innerW / 2 + (innerW / divs) * i;
          const m = new THREE.Mesh(new THREE.BoxGeometry(mullionThick, innerH, 0.065), frameMat);
          m.position.set(mx, ft * 0.8 + innerH / 2, 0);
          m.castShadow = true;
          g.add(m);
        }
        const transom = new THREE.Mesh(new THREE.BoxGeometry(innerW, mullionThick, 0.06), frameMat);
        transom.position.set(0, ft * 0.8 + innerH * 0.72, 0);
        g.add(transom);
      } else if (opening.style === 'casement' || opening.style === 'sliding_modern') {
        const mid = new THREE.Mesh(new THREE.BoxGeometry(mullionThick, innerH, 0.075), frameMat);
        mid.position.set(0, ft * 0.8 + innerH / 2, 0);
        mid.castShadow = true;
        g.add(mid);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.11, 0.04), brassMat);
        handle.position.set(0.045, ft * 0.8 + innerH * 0.42, 0.045);
        g.add(handle);
      } else if (opening.style === 'arched_mullion') {
        const midV = new THREE.Mesh(new THREE.BoxGeometry(mullionThick, innerH, 0.05), frameMat);
        midV.position.set(0, ft * 0.8 + innerH / 2, 0);
        g.add(midV);
        const midH = new THREE.Mesh(new THREE.BoxGeometry(innerW, mullionThick, 0.05), frameMat);
        midH.position.set(0, ft * 0.8 + innerH * 0.5, 0);
        g.add(midH);
      }
    }
  } else {
    // DOOR ASSEMBLY
    const innerW = w - ft * 2;
    const innerH = h - ft;
    const swingRad = THREE.MathUtils.degToRad(opening.swingAngle ?? 16);

    if (opening.style === 'double_french' || opening.style === 'glass_pivot') {
      const leafW = innerW / 2 - 0.008;
      for (const side of [-1, 1] as const) {
        const pivot = new THREE.Group();
        pivot.position.set(side * (innerW / 2), 0, 0);
        pivot.rotation.y = side === -1 ? swingRad : -swingRad * 0.85;

        const frameThickness = 0.065;
        const leafCenter = -side * (leafW / 2);

        // Stile & rail perimeter
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(leafW, frameThickness, 0.048), frameMat);
        topRail.position.set(leafCenter, innerH - frameThickness / 2, 0);
        pivot.add(topRail);

        const botRail = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.14, 0.048), frameMat);
        botRail.position.set(leafCenter, 0.07, 0);
        pivot.add(botRail);

        const outerStile = new THREE.Mesh(new THREE.BoxGeometry(frameThickness, innerH, 0.048), frameMat);
        outerStile.position.set(-side * (frameThickness / 2), innerH / 2, 0);
        pivot.add(outerStile);

        const innerStile = new THREE.Mesh(new THREE.BoxGeometry(frameThickness, innerH, 0.048), frameMat);
        innerStile.position.set(-side * (leafW - frameThickness / 2), innerH / 2, 0);
        pivot.add(innerStile);

        // Glass core
        const glassH = innerH - 0.14 - frameThickness;
        const glass = new THREE.Mesh(new THREE.BoxGeometry(leafW - frameThickness * 2, glassH, 0.016), panelMat);
        glass.position.set(leafCenter, 0.14 + glassH / 2, 0);
        glass.renderOrder = 2;
        pivot.add(glass);

        // French muntin bars
        if (opening.style === 'double_french') {
          for (let r = 1; r <= 2; r++) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(leafW - frameThickness * 2, 0.022, 0.028), frameMat);
            bar.position.set(leafCenter, 0.14 + (glassH / 3) * r, 0);
            pivot.add(bar);
          }
        }

        // Brass vertical pull handle
        const pull = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 16), brassMat);
        pull.position.set(-side * (leafW - 0.09), 1.05, 0.052);
        pivot.add(pull);

        g.add(pivot);
      }
    } else if (opening.style === 'frosted_glass') {
      // Boutique Hotel Frosted Privacy Glass Door (translucent milky core, slim frame, brass bars & pull)
      const frostedMat = createThreeMaterial(
        opening.panelMaterial?.category === 'glass'
          ? {
              ...opening.panelMaterial,
              id: 'mat_glass_frosted',
              roughness: Math.max(0.45, opening.panelMaterial.roughness),
              opacity: Math.max(0.88, opening.panelMaterial.opacity),
              transmission: Math.min(0.14, opening.panelMaterial.transmission),
            }
          : cloneMaterial('mat_glass_frosted'),
        maxAnisotropy,
        isSoftwareGl
      );

      const pivot = new THREE.Group();
      pivot.position.set(-innerW / 2, 0, 0);
      pivot.rotation.y = swingRad;

      const sf = 0.052;
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(innerW, sf, 0.048), frameMat);
      topRail.position.set(innerW / 2, innerH - sf / 2, 0);
      topRail.castShadow = true;
      pivot.add(topRail);

      const botRail = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.11, 0.048), frameMat);
      botRail.position.set(innerW / 2, 0.055, 0);
      botRail.castShadow = true;
      pivot.add(botRail);

      const leftStile = new THREE.Mesh(new THREE.BoxGeometry(sf, innerH, 0.048), frameMat);
      leftStile.position.set(sf / 2, innerH / 2, 0);
      leftStile.castShadow = true;
      pivot.add(leftStile);

      const rightStile = new THREE.Mesh(new THREE.BoxGeometry(sf, innerH, 0.048), frameMat);
      rightStile.position.set(innerW - sf / 2, innerH / 2, 0);
      rightStile.castShadow = true;
      pivot.add(rightStile);

      // Opaque-translucent milky satin privacy glass panel
      const glassH = innerH - 0.11 - sf;
      const glassW = innerW - sf * 2;
      const glassPanel = new THREE.Mesh(
        new THREE.BoxGeometry(glassW, glassH, 0.022),
        frostedMat
      );
      glassPanel.position.set(innerW / 2, 0.11 + glassH / 2, 0);
      glassPanel.castShadow = true;
      glassPanel.receiveShadow = true;
      pivot.add(glassPanel);

      // Slim vertical fluted frosted ribbing relief bars for tactile spa luxury
      const ribCount = Math.max(4, Math.floor(glassW / 0.13));
      const ribMat = new THREE.MeshStandardMaterial({
        color: '#DCE4E8',
        roughness: 0.56,
        metalness: 0.04,
      });
      for (let i = 1; i < ribCount; i++) {
        const rx = sf + (glassW / ribCount) * i;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.006, glassH, 0.026), ribMat);
        rib.position.set(rx, 0.11 + glassH / 2, 0);
        pivot.add(rib);
      }

      // Two chic horizontal brushed-brass architectural glazing bands
      for (const ratio of [0.33, 0.67]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(glassW + 0.006, 0.018, 0.032), brassMat);
        band.position.set(innerW / 2, 0.11 + glassH * ratio, 0);
        pivot.add(band);
      }

      // Twin architectural vertical brass pull handles (both faces)
      for (const pz of [-0.05, 0.05]) {
        const pull = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 16), brassMat);
        pull.position.set(innerW - 0.11, 1.04, pz);
        pivot.add(pull);
        for (const sy of [0.87, 1.21]) {
          const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 10), brassMat);
          stand.rotation.x = Math.PI / 2;
          stand.position.set(innerW - 0.11, sy, pz * 0.5);
          pivot.add(stand);
        }
      }

      g.add(pivot);
    } else {
      // Single Panel / Flush Modern Timber Door
      const pivot = new THREE.Group();
      pivot.position.set(-innerW / 2, 0, 0);
      pivot.rotation.y = swingRad;

      const leaf = new THREE.Mesh(new THREE.BoxGeometry(innerW, innerH - 0.008, 0.046), panelMat);
      leaf.position.set(innerW / 2, (innerH - 0.008) / 2, 0);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      pivot.add(leaf);

      if (opening.style === 'single_panel') {
        // Recessed architectural molding frames
        for (const [py, ph] of [
          [0.52, 0.65],
          [1.46, 0.92],
        ]) {
          const inset = new THREE.Mesh(new THREE.BoxGeometry(innerW - 0.24, ph, 0.056), panelMat);
          inset.position.set(innerW / 2, py, 0);
          pivot.add(inset);
        }
      }

      // Lever handle both sides
      for (const zSign of [-1, 1]) {
        const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 16), brassMat);
        rose.rotation.x = Math.PI / 2;
        rose.position.set(innerW - 0.095, 1.02, zSign * 0.03);
        pivot.add(rose);

        const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.018, 0.022), brassMat);
        lever.position.set(innerW - 0.145, 1.02, zSign * 0.052);
        pivot.add(lever);
      }

      g.add(pivot);
    }
  }

  // Mark descendants with opening metadata for click selection
  g.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.userData = {
        ...child.userData,
        entityType: 'opening',
        entityId: opening.id,
        wallId: wall.id,
      };
    }
  });

  return g;
}

export function buildColumnMesh(
  col: ColumnEntity,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.name = `column_${col.id}`;
  group.userData = { entityType: 'column', entityId: col.id };

  const mat = createThreeMaterial(col.material, maxAnisotropy, isSoftwareGl);
  const accentMat = createThreeMaterial(
    { ...cloneMaterial('mat_metal_brass'), roughness: 0.35 },
    maxAnisotropy,
    isSoftwareGl
  );

  if (col.shape === 'circular') {
    const r = col.width / 2;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r, r, col.height - 0.08, 36), mat);
    shaft.position.y = 0.04 + (col.height - 0.08) / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.16, 0.06, 36), accentMat);
    base.position.y = 0.03;
    group.add(base);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.16, r * 1.12, 0.06, 36), accentMat);
    cap.position.y = col.height - 0.03;
    group.add(cap);
  } else {
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(col.width, col.height, col.depth), mat);
    shaft.position.y = col.height / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);
  }

  group.position.set(col.position.x, col.position.y, col.position.z);
  group.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.userData = { entityType: 'column', entityId: col.id };
    }
  });
  return group;
}

/**
 * Renders the refined architectural build plot pad and warm champagne-brass perimeter boundary
 * so users always see their full buildable footprint and never exceed it.
 */
export function buildPlotBoundaryMesh(plot: PlotBounds): THREE.Group {
  const group = new THREE.Group();
  group.name = 'build_plot_bounds';

  const w = Math.max(4, plot.width);
  const d = Math.max(4, plot.depth);
  const hw = w / 2;
  const hd = d / 2;

  // Architectural site pad slab slightly below floor slabs (top at y = -0.175)
  const padGeo = new THREE.BoxGeometry(w + 0.5, 0.05, d + 0.5);
  const padMat = new THREE.MeshStandardMaterial({
    color: '#20242C',
    roughness: 0.9,
    metalness: 0.08,
  });
  const pad = new THREE.Mesh(padGeo, padMat);
  pad.position.set(0, -0.20, 0);
  pad.receiveShadow = true;
  group.add(pad);

  // Subtle brass bevel border trim around outer plot footprint
  const edgePts = [
    new THREE.Vector3(-hw, -0.145, -hd),
    new THREE.Vector3(hw, -0.145, -hd),
    new THREE.Vector3(hw, -0.145, hd),
    new THREE.Vector3(-hw, -0.145, hd),
    new THREE.Vector3(-hw, -0.145, -hd),
  ];
  const edgeGeo = new THREE.BufferGeometry().setFromPoints(edgePts);
  const edgeMat = new THREE.LineDashedMaterial({
    color: 0xc9a36a,
    dashSize: 0.35,
    gapSize: 0.18,
    transparent: true,
    opacity: 0.85,
  });
  const borderLine = new THREE.Line(edgeGeo, edgeMat);
  borderLine.computeLineDistances();
  group.add(borderLine);

  // Solid hairline setback ticks at the 4 buildable corners
  const tickLen = Math.min(0.85, Math.min(w, d) * 0.1);
  const tickMat = new THREE.LineBasicMaterial({ color: 0xe3c898, transparent: true, opacity: 0.95 });
  const corners: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  for (const [cx, cz] of corners) {
    const sx = cx < 0 ? 1 : -1;
    const sz = cz < 0 ? 1 : -1;
    const tickPts = [
      new THREE.Vector3(cx + sx * tickLen, -0.135, cz),
      new THREE.Vector3(cx, -0.135, cz),
      new THREE.Vector3(cx, -0.135, cz + sz * tickLen),
    ];
    const tGeo = new THREE.BufferGeometry().setFromPoints(tickPts);
    group.add(new THREE.Line(tGeo, tickMat));

    // Tiny architectural survey pin marker
    const pinGeo = new THREE.BoxGeometry(0.1, 0.04, 0.1);
    const pinMat = new THREE.MeshStandardMaterial({
      color: '#C9A36A',
      roughness: 0.3,
      metalness: 0.85,
    });
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.position.set(cx, -0.15, cz);
    group.add(pin);
  }

  return group;
}

/**
 * Renders a realistic landscaped Garden / Courtyard / Terrace Zone allocated inside the house plot,
 * complete with surface finish (lawn, teak deck, stone pavers, gravel), stone coping curb,
 * optional manicured perimeter hedge, stepping-stone pathway, and sunken swimming pool.
 */
export function buildGardenZoneMesh(
  garden: GardenZoneEntity,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.name = `garden_${garden.id}`;
  group.userData = { entityType: 'garden', entityId: garden.id };

  const len = Math.max(2, garden.length);
  const wid = Math.max(2, garden.width);
  const curbThick = 0.14;

  // Main surface slab (top sits at y = -0.02 so it stays cleanly below room floors at y=0 and above plot pad at y=-0.175)
  const surfMat = createThreeMaterial(
    garden.surfaceMaterial,
    maxAnisotropy,
    isSoftwareGl,
    len * 0.5,
    wid * 0.5
  );
  const surfGeo = new THREE.BoxGeometry(len, 0.12, wid);
  const surfMesh = new THREE.Mesh(surfGeo, surfMat);
  surfMesh.position.set(garden.centerX, -0.08, garden.centerZ);
  surfMesh.receiveShadow = true;
  surfMesh.userData = { entityType: 'garden', entityId: garden.id, surface: 'ground' };
  group.add(surfMesh);

  // Sleek stone coping border curb framing the garden allocation
  const curbMat = createThreeMaterial(
    { ...cloneMaterial('mat_stone_travertine'), color: '#C8BFAE', roughness: 0.72 },
    maxAnisotropy,
    isSoftwareGl
  );
  const curbH = 0.08;
  const curbY = 0.0;
  const northCurb = new THREE.Mesh(new THREE.BoxGeometry(len + curbThick * 2, curbH, curbThick), curbMat);
  northCurb.position.set(garden.centerX, curbY, garden.centerZ - wid / 2 - curbThick / 2);
  northCurb.receiveShadow = true;
  group.add(northCurb);

  const southCurb = new THREE.Mesh(new THREE.BoxGeometry(len + curbThick * 2, curbH, curbThick), curbMat);
  southCurb.position.set(garden.centerX, curbY, garden.centerZ + wid / 2 + curbThick / 2);
  southCurb.receiveShadow = true;
  group.add(southCurb);

  const westCurb = new THREE.Mesh(new THREE.BoxGeometry(curbThick, curbH, wid), curbMat);
  westCurb.position.set(garden.centerX - len / 2 - curbThick / 2, curbY, garden.centerZ);
  westCurb.receiveShadow = true;
  group.add(westCurb);

  const eastCurb = new THREE.Mesh(new THREE.BoxGeometry(curbThick, curbH, wid), curbMat);
  eastCurb.position.set(garden.centerX + len / 2 + curbThick / 2, curbY, garden.centerZ);
  eastCurb.receiveShadow = true;
  group.add(eastCurb);

  // Optional stepping-stone travertine pathway across the garden
  if (garden.hasPathway) {
    const stoneCount = Math.max(3, Math.min(7, Math.floor((wid - 0.8) / 0.65)));
    const stoneMat = createThreeMaterial(
      { ...cloneMaterial('mat_stone_travertine'), color: '#DCD4C5', roughness: 0.68 },
      maxAnisotropy,
      isSoftwareGl
    );
    const pathX = garden.hasPool ? garden.centerX - len * 0.28 : garden.centerX;
    for (let i = 0; i < stoneCount; i++) {
      const t = stoneCount === 1 ? 0.5 : i / (stoneCount - 1);
      const sz = garden.centerZ - wid / 2 + 0.65 + t * (wid - 1.3);
      const stone = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.045, 0.44), stoneMat);
      stone.position.set(pathX, 0.004, sz);
      stone.receiveShadow = true;
      stone.castShadow = true;
      group.add(stone);
    }
  }

  // Optional manicured boxwood perimeter hedge (sides + front edge leaving house entry open!)
  if (garden.hasHedgeBorder) {
    const hedgeMatA = new THREE.MeshStandardMaterial({ color: '#3F5D37', roughness: 0.9 });
    const hedgeMatB = new THREE.MeshStandardMaterial({ color: '#4B6B41', roughness: 0.88 });
    const hHeight = 0.62;
    const hDepth = 0.36;

    // West & East low manicured hedges
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(hDepth, hHeight, Math.max(1, wid - 0.4)), hedgeMatA);
    sideL.position.set(garden.centerX - len / 2 + hDepth / 2 + 0.04, hHeight / 2 - 0.02, garden.centerZ);
    sideL.castShadow = true;
    sideL.receiveShadow = true;
    group.add(sideL);

    const sideR = new THREE.Mesh(new THREE.BoxGeometry(hDepth, hHeight, Math.max(1, wid - 0.4)), hedgeMatA);
    sideR.position.set(garden.centerX + len / 2 - hDepth / 2 - 0.04, hHeight / 2 - 0.02, garden.centerZ);
    sideR.castShadow = true;
    sideR.receiveShadow = true;
    group.add(sideR);

    // Subtle sculpted shrub puffs along the front (south) edge leaving a clean entry opening
    const frontZ = garden.centerZ + wid / 2 - 0.22;
    const frontHalf = (len - 1.8) / 2;
    if (frontHalf > 0.6) {
      for (const side of [-1, 1]) {
        const hedgeF = new THREE.Mesh(new THREE.BoxGeometry(frontHalf, hHeight, hDepth), hedgeMatB);
        hedgeF.position.set(
          garden.centerX + side * (len / 2 - frontHalf / 2 - 0.04),
          hHeight / 2 - 0.02,
          frontZ
        );
        hedgeF.castShadow = true;
        hedgeF.receiveShadow = true;
        group.add(hedgeF);
      }
    }
  }

  // Optional sunken architectural swimming pool with travertine coping rim & glossy aqua water
  if (garden.hasPool) {
    const pLen = Math.min(len - 1.2, Math.max(2.2, garden.poolLength ?? Math.min(5.2, len * 0.48)));
    const pWid = Math.min(wid - 1.0, Math.max(1.8, garden.poolWidth ?? Math.min(2.8, wid * 0.64)));
    const px = garden.centerX + len * (garden.hasPathway ? 0.16 : 0);
    const pz = garden.centerZ;

    // Deep aqua mosaic basin
    const basinMat = new THREE.MeshStandardMaterial({ color: '#1B6F85', roughness: 0.35 });
    const basin = new THREE.Mesh(new THREE.BoxGeometry(pLen, 0.06, pWid), basinMat);
    basin.position.set(px, -0.02, pz);
    basin.receiveShadow = true;
    group.add(basin);

    // Raised crisp travertine coping rim around pool perimeter
    const rimT = 0.24;
    const rimH = 0.09;
    const rimMat = createThreeMaterial(
      { ...cloneMaterial('mat_stone_travertine'), color: '#E2DACB', roughness: 0.6 },
      maxAnisotropy,
      isSoftwareGl
    );
    const rN = new THREE.Mesh(new THREE.BoxGeometry(pLen + rimT * 2, rimH, rimT), rimMat);
    rN.position.set(px, 0.025, pz - pWid / 2 - rimT / 2);
    rN.castShadow = true;
    rN.receiveShadow = true;
    group.add(rN);

    const rS = new THREE.Mesh(new THREE.BoxGeometry(pLen + rimT * 2, rimH, rimT), rimMat);
    rS.position.set(px, 0.025, pz + pWid / 2 + rimT / 2);
    rS.castShadow = true;
    rS.receiveShadow = true;
    group.add(rS);

    const rW = new THREE.Mesh(new THREE.BoxGeometry(rimT, rimH, pWid), rimMat);
    rW.position.set(px - pLen / 2 - rimT / 2, 0.025, pz);
    rW.castShadow = true;
    rW.receiveShadow = true;
    group.add(rW);

    const rE = new THREE.Mesh(new THREE.BoxGeometry(rimT, rimH, pWid), rimMat);
    rE.position.set(px + pLen / 2 + rimT / 2, 0.025, pz);
    rE.castShadow = true;
    rE.receiveShadow = true;
    group.add(rE);

    // Shimmering translucent pool water surface
    const waterMat = createThreeMaterial(
      cloneMaterial('mat_pool_water'),
      maxAnisotropy,
      isSoftwareGl,
      pLen * 0.45,
      pWid * 0.45
    );
    const water = new THREE.Mesh(new THREE.PlaneGeometry(pLen - 0.02, pWid - 0.02), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(px, 0.048, pz);
    water.renderOrder = 2;
    group.add(water);

    // Subtle brass pool steps inside shallow end
    const stepMat = createThreeMaterial(cloneMaterial('mat_metal_brass'), maxAnisotropy, isSoftwareGl);
    for (const sx of [-0.24, 0.24]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.42, 10), stepMat);
      rail.position.set(px - pLen / 2 + 0.25, 0.2, pz + sx);
      group.add(rail);
    }
  }

  group.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.userData = { ...c.userData, entityType: 'garden', entityId: garden.id };
    }
  });

  return group;
}


