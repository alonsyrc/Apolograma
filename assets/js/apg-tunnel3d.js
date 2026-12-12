// Apolograma — escena WebGL del túnel sci-fi para el hero de la landing.
// Three.js en ES modules, 100 % procedural (sin texturas ni modelos externos).
//
// Secuencia: logo (parpadeo) → luces del fondo (barra + tiras blancas) →
// anillos naranjas encendiéndose del fondo hacia la cámara.
// Teclas: R reinicia la secuencia · Espacio pausa/reanuda el movimiento de cámara.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ------------------------------------------------------------------------- */
/* CONFIG — todos los parámetros ajustables de la escena                     */
/* ------------------------------------------------------------------------- */

const CONFIG = {
  tunnel: {
    length: 60, // longitud aproximada del túnel
    apothem: 3.75, // distancia del centro a cada cara del octágono
    segment: 2.5, // separación entre costillas / paneles
    nearZ: 7.5, // boca cercana (queda detrás de la cámara)
    farZ: -50, // fondo del túnel (puerta)
  },
  camera: {
    fov: 66,
    y: -0.8, // cámara ligeramente baja (el portal queda alto)
    z: -34.2,
    dollyAmp: 0.22, // dolly muy lento (unidades)
    dollySpeed: 0.06,
    swayAmp: 0.012, // deriva vertical mínima
  },
  colors: {
    fog: 0x1a0604,
    fogDensity: 0.032,
    clear: 0x050304,
    ring: 0xff3a08,
    white: 0xfff4e8,
    panel: 0x2e3039,
    rib: 0x24252e,
    door: 0x3c404a,
    doorFrame: 0x565b68,
    logo: 0xff5a14,
    logoStar: 0x080302,
    accent: 0x3a120c,
  },
  rings: {
    count: 22,
    spacing: 2.5,
    intensity: 1.3,
    firstOffset: 7.5, // pared→primer anillo: 3 tramos de pasillo oscuro sin neón (ref.)
  },
  logo: {
    y: 2.05,
    z: -49.4,
    radius: 0.45,
  },
  timeline: {
    startDelay: 1.0, // respiro antes de la primera luz
    logoAt: 0.5, // flicker + estabilización del logo
    bgAt: 2.5, // barra blanca + tiras diagonales
    bgFade: 0.8,
    ringsAt: 4.0, // primer anillo (el más lejano)
    ringStagger: 0.18, // retraso entre anillos
    ringRamp: 0.25, // subida de cada anillo
  },
  bloom: {
    strength: 0.55,
    radius: 0.3,
    threshold: 0.35,
  },
  grain: {
    amount: 0.04,
    vignette: 0.68,
  },
};

/* Gobernador adaptativo de calidad: si los fps sostenidos caen, baja el
   DPR y la fuerza del bloom por escalones (solo baja, sin oscilar). */
const APG_QUALITY_DPR = [2, 1.5, 1.25, 1];
const APG_QUALITY_BLOOM = [1, 0.85, 0.7, 0.55];
const apgQuality = { level: 0 };

// Geometría base del octágono: caras planas arriba/abajo.
const A = CONFIG.tunnel.apothem;
const R = A / Math.cos(Math.PI / 8);
const FACE_WIDTH = 2 * R * Math.sin(Math.PI / 8);
const FACE_ANGLES = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4);

/* ------------------------------------------------------------------------- */
/* Utilidades                                                                */
/* ------------------------------------------------------------------------- */

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function box(w, h, d, x, y, z, material, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Octágono regular. `reverse` para el agujero de un Shape (winding opuesto). */
function octagonPoints(radius, reverse = false) {
  const points = [];
  for (let k = 0; k < 8; k++) {
    const angle = Math.PI / 8 + (reverse ? -k : k) * (Math.PI / 4);
    points.push(new THREE.Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius));
  }
  return points;
}

function octagonShape(outerRadius, innerRadius) {
  const shape = new THREE.Shape();
  octagonPoints(outerRadius).forEach((p, i) => (i ? shape.lineTo(p.x, p.y) : shape.moveTo(p.x, p.y)));
  shape.closePath();
  if (innerRadius) {
    const hole = new THREE.Path();
    octagonPoints(innerRadius, true).forEach((p, i) => (i ? hole.lineTo(p.x, p.y) : hole.moveTo(p.x, p.y)));
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

/** Marco de puerta con esquinas superiores achaflanadas a 45° (como en la
    referencia: el marco sigue el lenguaje octogonal del túnel). */
function portalFrameShape(width, bottom, top, radius, inset) {
  const w = width / 2;
  const r = Math.min(radius, w * 0.8);
  const shape = new THREE.Shape();
  shape.moveTo(-w, bottom);
  shape.lineTo(-w, top - r);
  shape.lineTo(-w + r, top);
  shape.lineTo(w - r, top);
  shape.lineTo(w, top - r);
  shape.lineTo(w, bottom);
  shape.closePath();

  const iw = w - inset;
  const ib = bottom + inset;
  const it = top - inset;
  const ir = Math.max(0.05, r - inset);
  const hole = new THREE.Path();
  hole.moveTo(iw, ib);
  hole.lineTo(iw, it - ir);
  hole.lineTo(iw - ir, it);
  hole.lineTo(-iw + ir, it);
  hole.lineTo(-iw, it - ir);
  hole.lineTo(-iw, ib);
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

/** Estrella de 4 puntas con lados cóncavos (logo Apolograma). */
function starShape(arm = 0.55, waist = 0.09) {
  const shape = new THREE.Shape();
  shape.moveTo(0, arm);
  shape.quadraticCurveTo(waist, waist, arm, 0);
  shape.quadraticCurveTo(waist, -waist, 0, -arm);
  shape.quadraticCurveTo(-waist, -waist, -arm, 0);
  shape.quadraticCurveTo(-waist, waist, 0, arm);
  return shape;
}

/* ------------------------------------------------------------------------- */
/* buildTunnel() — paredes octogonales, costillas y piso                     */
/* ------------------------------------------------------------------------- */

function buildTunnel(scene) {
  const { segment, nearZ, farZ } = CONFIG.tunnel;
  const group = new THREE.Group();
  group.name = 'tunnel';

  const ribCount = Math.round((nearZ - farZ) / segment) + 1;
  const panelCount = ribCount - 1;
  const panelDepth = segment * 0.93;

  // Paneles metálicos oscuros, uno por cara y tramo. Se instancian (8 × tramos).
  const panelGeo = new THREE.BoxGeometry(FACE_WIDTH * 0.996, 0.1, panelDepth);
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x2e3039,
    metalness: 0.24,
    roughness: 0.64,
    emissive: 0x24100c,
    emissiveIntensity: 0.55,
  });
  const panels = new THREE.InstancedMesh(panelGeo, panelMat, panelCount * 8);
  panels.frustumCulled = false;

  let index = 0;
  for (let s = 0; s < panelCount; s++) {
    const z = farZ + segment * (s + 0.5);
    for (let f = 0; f < 8; f++) {
      const phi = FACE_ANGLES[f];
      _dummy.position.set(Math.cos(phi) * (A + 0.03), Math.sin(phi) * (A + 0.03), z);
      _dummy.rotation.set(0, 0, phi + Math.PI / 2);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      panels.setMatrixAt(index, _dummy.matrix);
      // Patchwork de la referencia: cada placa tiene un tono ligeramente
      // distinto (determinista por tramo/cara, sin aleatoriedad por frame).
      const seed = Math.sin(s * 12.9898 + f * 78.233) * 43758.5453;
      const frac = seed - Math.floor(seed);
      const shade = frac > 0.86 ? 1.28 : 0.8 + frac * 0.38;
      panels.setColorAt(index, _color.setRGB(shade, shade * 0.985, shade * 1.02));
      index++;
    }
  }
  panels.instanceMatrix.needsUpdate = true;
  if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
  group.add(panels);

  // Costillas octagonales biseladas entre tramos (una geometría, N instancias).
  const ribGeo = new THREE.ExtrudeGeometry(octagonShape(R + 0.02, R - 0.28), {
    depth: 0.16,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.025,
    bevelSegments: 2,
    steps: 1,
  });
  ribGeo.translate(0, 0, -0.08);
  const ribMat = new THREE.MeshStandardMaterial({
    color: 0x24252e,
    metalness: 0.3,
    roughness: 0.55,
    emissive: 0x200a07,
    emissiveIntensity: 0.55,
  });
  const ribs = new THREE.InstancedMesh(ribGeo, ribMat, ribCount);
  ribs.frustumCulled = false;
  for (let r = 0; r < ribCount; r++) {
    const z = farZ + segment * r;
    _dummy.position.set(0, 0, z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    ribs.setMatrixAt(r, _dummy.matrix);
  }
  ribs.instanceMatrix.needsUpdate = true;
  group.add(ribs);

  // Piso central: escalones uniformes (mismo ancho en todos los tramos).
  const floorGeo = new THREE.BoxGeometry(1, 0.09, segment * 0.88);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x2c2f38,
    metalness: 0.32,
    roughness: 0.55,
    emissive: 0x200b08,
    emissiveIntensity: 0.65,
  });
  const floor = new THREE.InstancedMesh(floorGeo, floorMat, panelCount);
  floor.frustumCulled = false;
  for (let s = 0; s < panelCount; s++) {
    const z = farZ + segment * (s + 0.5);
    _dummy.position.set(0, -A + 0.055, z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1.45, 1, 1); // escalones uniformes, como en la referencia
    _dummy.updateMatrix();
    floor.setMatrixAt(s, _dummy.matrix);
  }
  floor.instanceMatrix.needsUpdate = true;
  group.add(floor);

  /* Detalles de superficie de la referencia: placas entre anillos en el
     techo/paredes/diagonales, con el borde iluminado y tornillos. */
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x4d463f,
    metalness: 0.3,
    roughness: 0.58,
    emissive: 0x1a100a,
    emissiveIntensity: 0.75,
  });
  const sidePlateMat = new THREE.MeshStandardMaterial({
    color: 0x5d564c,
    metalness: 0.25,
    roughness: 0.62,
    emissive: 0x201209,
    emissiveIntensity: 0.9,
  });
  const edgeMat = new THREE.MeshBasicMaterial({
    color: 0x4a3b2f,
    toneMapped: false,
    fog: true,
  });
  const boltMat = new THREE.MeshBasicMaterial({
    color: 0x6b5a48,
    toneMapped: false,
    fog: true,
  });

  // Placas longitudinales (tech o / diagonales) con su arista clara.
  const plateGeo = new THREE.BoxGeometry(1, 0.06, 1);
  const topPlates = new THREE.InstancedMesh(plateGeo, plateMat, panelCount);
  const diagPlates = new THREE.InstancedMesh(plateGeo, plateMat, panelCount * 4);
  const sidePlates = new THREE.InstancedMesh(plateGeo, sidePlateMat, panelCount * 2);
  const edgeGeo = new THREE.BoxGeometry(1, 0.03, 1);
  const plateEdges = new THREE.InstancedMesh(
    edgeGeo,
    edgeMat,
    panelCount * (1 + 4 + 2) + panelCount // + bordes lejanos techo/piso
  );
  const bolts = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.028, 0.028, 0.028),
    boltMat,
    panelCount * 4
  );
  [topPlates, diagPlates, sidePlates, plateEdges, bolts].forEach((m) => {
    m.frustumCulled = false;
    group.add(m);
  });

  let topI = 0;
  let diagI = 0;
  let sideI = 0;
  let edgeI = 0;
  let boltI = 0;
  const diagonals = [1, 3, 5, 7];

  const setInst = (mesh, i, x, y, z, rotZ, sx, sy, sz) => {
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(0, 0, rotZ);
    _dummy.scale.set(sx, sy, sz);
    _dummy.updateMatrix();
    mesh.setMatrixAt(i, _dummy.matrix);
  };

  for (let s = 0; s < panelCount; s++) {
    const z = farZ + segment * (s + 0.5);

    // Espina central del techo: placa entre anillos + borde lejano claro.
    setInst(topPlates, topI++, 0, A - 0.09, z, Math.PI, 1.15, 0.07 / 0.06, 1.7);
    setInst(plateEdges, edgeI++, 0, A - 0.145, z - 0.8, Math.PI, 1.15, 1, 0.04);
    // Tornillitos en las esquinas lejanas de la espina.
    for (const bx of [-0.5, 0.5]) {
      setInst(bolts, boltI++, bx, A - 0.14, z - 0.72, 0, 1, 1, 1);
    }

    // Bordes claros de las placas de la pasarela del piso.
    const floorW = 1.45;
    setInst(plateEdges, edgeI++, 0, -A + 0.115, z - segment * 0.44, 0, floorW, 1, 0.05);
    for (const bx of [-1, 1]) {
      setInst(bolts, boltI++, bx * (floorW / 2 - 0.09), -A + 0.125, z - segment * 0.38, 0, 1, 1, 1);
    }

    // Placas grandes en las caras diagonales + arista longitudinal clara
    // hacia la pared lateral (la línea fina de la referencia).
    for (const f of diagonals) {
      const phi = FACE_ANGLES[f];
      const tx = -Math.sin(phi);
      const ty = Math.cos(phi);
      const cx = Math.cos(phi) * (A - 0.08);
      const cy = Math.sin(phi) * (A - 0.08);
      setInst(diagPlates, diagI++, cx, cy, z, phi + Math.PI / 2, 1.85, 1, 1.65);
      const sign = f % 4 === 1 ? -1 : 1; // hacia el vértice con la pared lateral
      const er = A - 0.12;
      setInst(
        plateEdges,
        edgeI++,
        Math.cos(phi) * er + tx * sign * 0.9,
        Math.sin(phi) * er + ty * sign * 0.9,
        z,
        phi + Math.PI / 2,
        0.028,
        1,
        1.6
      );
    }

    // Paneles rectangulares de acceso en las paredes laterales (E/O),
    // ligeramente bajo el centro, con su arista superior clara.
    for (const side of [1, -1]) {
      setInst(sidePlates, sideI++, side * (A - 0.08), -0.15, z, side > 0 ? Math.PI / 2 : -Math.PI / 2, 1.5, 1, 1.5);
      setInst(plateEdges, edgeI++, side * (A - 0.12), 0.6, z, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0.03, 1, 1.5);
    }
  }

  _dummy.scale.set(1, 1, 1);
  _dummy.rotation.set(0, 0, 0);
  [topPlates, diagPlates, sidePlates, plateEdges, bolts].forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
  });

  // Luz ambiental rojiza muy tenue + un baño frío para leer los paneles.
  // Arrancan casi apagadas: la timeline las sube cuando se enciende el logo.
  const ambient = new THREE.AmbientLight(CONFIG.colors.accent, 0.06);
  const hemi = new THREE.HemisphereLight(0x49546a, 0x1a0806, 0.02);
  scene.add(ambient, hemi);

  scene.add(group);
  const mats = [panelMat, ribMat, floorMat, plateMat, sidePlateMat].map((mat) => ({
    mat,
    base: mat.emissiveIntensity,
  }));
  const basicMats = [edgeMat, boltMat].map((mat) => ({
    mat,
    base: mat.color.clone(),
  }));
  return { group, ambient, hemi, mats, basicMats };
}

/* ------------------------------------------------------------------------- */
/* buildRings() — anillos octagonales emisivos + tiras blancas               */
/* ------------------------------------------------------------------------- */

function buildRings(scene) {
  const { count, spacing, firstOffset } = CONFIG.rings;
  const firstZ = CONFIG.tunnel.farZ + firstOffset;

  // Cada anillo son 8 tiras (una por cara), todas instanciadas en un mesh.
  const stripGeo = new THREE.BoxGeometry(FACE_WIDTH * 0.84, 0.1, 0.2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    fog: true,
  });
  const mesh = new THREE.InstancedMesh(stripGeo, ringMat, count * 8);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  // Barras metálicas longitudinales en los vértices, donde coinciden dos
  // caras: recorren todo el pasillo, desde la pared de la puerta hasta el
  // final, y cortan el neón en las esquinas (como en la referencia).
  const railStartZ = CONFIG.tunnel.farZ + 0.03; // hasta la pared de la puerta
  const railEndZ = CONFIG.tunnel.nearZ; // boca lejana del pasillo
  const railLength = railEndZ - railStartZ;
  const clampGeo = new THREE.BoxGeometry(0.3, 0.22, railLength);
  const clampMat = new THREE.MeshStandardMaterial({
    color: 0x1e2026,
    metalness: 0.65,
    roughness: 0.52,
    emissive: 0x0b0c10,
    emissiveIntensity: 0.2,
  });
  const clamps = new THREE.InstancedMesh(clampGeo, clampMat, 8);
  clamps.frustumCulled = false;

  const ringColor = new THREE.Color(CONFIG.colors.ring);
  const list = [];
  let index = 0;

  for (let i = 0; i < count; i++) {
    const z = firstZ + i * spacing;
    const ring = { z, ids: [] };
    for (let f = 0; f < 8; f++) {
      const phi = FACE_ANGLES[f];
      _dummy.position.set(Math.cos(phi) * (A - 0.3), Math.sin(phi) * (A - 0.3), z);
      _dummy.rotation.set(0, 0, phi + Math.PI / 2);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      mesh.setMatrixAt(index, _dummy.matrix);
      mesh.setColorAt(index, _color.setRGB(0, 0, 0));
      ring.ids.push(index);
      index++;
    }
    list.push(ring);
  }

  // Una barra continua por vértice (8 aristas), apoyada en la esquina entre
  // dos paneles y por delante de los extremos de las tiras de cada anillo.
  for (let k = 0; k < 8; k++) {
    const vertex = Math.PI / 8 + (k * Math.PI) / 4;
    const railRadius = R - 0.14;
    _dummy.position.set(
      Math.cos(vertex) * railRadius,
      Math.sin(vertex) * railRadius,
      railStartZ + railLength / 2
    );
    _dummy.rotation.set(0, 0, vertex + Math.PI / 2);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    clamps.setMatrixAt(k, _dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  clamps.instanceMatrix.needsUpdate = true;
  scene.add(mesh, clamps);

  // Tiras blancas del fondo: van sobre la pared de la puerta (no sobre las
  // caras del pasillo). UNA sola barra continua por esquina, centrada en la
  // diagonal y paralela al lado diagonal del octágono; pasa por delante de
  // la pilastra sin partirse en dos tramos.
  const accentGeo = new THREE.BoxGeometry(1, 0.09, 0.06);
  const accentMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    toneMapped: false,
    fog: true,
  });
  const accents = new THREE.InstancedMesh(accentGeo, accentMat, 4);
  accents.frustumCulled = false;
  let ai = 0;
  for (const deg of [45, 135, 225, 315]) {
    const diag = (deg * Math.PI) / 180;
    _dummy.position.set(
      Math.cos(diag) * 3.35,
      Math.sin(diag) * 3.35,
      CONFIG.tunnel.farZ + 0.34
    );
    _dummy.rotation.set(0, 0, diag + Math.PI / 2);
    _dummy.scale.set(2.5, 1, 1);
    _dummy.updateMatrix();
    accents.setMatrixAt(ai++, _dummy.matrix);
  }
  accents.instanceMatrix.needsUpdate = true;
  scene.add(accents);

  return { mesh, list, ringColor, accentMat };
}

/* ------------------------------------------------------------------------- */
/* buildDoor() — compuerta doble, marco biselado y barra de luz              */
/* ------------------------------------------------------------------------- */

function buildDoor(scene) {
  const z = CONFIG.tunnel.farZ;
  const group = new THREE.Group();
  group.name = 'door';

  // Muro octagonal de cierre: en la referencia es una superficie oscura
  // rojiza visible (no negra), con una junta octogonal tenue insetada.
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x201416,
    metalness: 0.25,
    roughness: 0.88,
    emissive: 0x140708,
    emissiveIntensity: 0.5,
  });
  const endWall = new THREE.Mesh(new THREE.CircleGeometry(R + 0.06, 8).rotateZ(Math.PI / 8), wallMat);
  endWall.position.z = z - 0.08;
  group.add(endWall);
  const seamRing = new THREE.Mesh(
    new THREE.ShapeGeometry(octagonShape(A - 0.22, A - 0.3)),
    new THREE.MeshStandardMaterial({
      color: 0x2c2f36,
      metalness: 0.4,
      roughness: 0.6,
      emissive: 0x100709,
      emissiveIntensity: 0.5,
    })
  );
  seamRing.position.z = z + 0.02;
  seamRing.name = 'endwall-seam';
  group.add(seamRing);

  // Contraste de la referencia: marco gris pálido, hojas casi negras.
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x2b2e36,
    metalness: 0.45,
    roughness: 0.52,
    emissive: 0x0e1116,
    emissiveIntensity: 0.45,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x6d7482,
    metalness: 0.55,
    roughness: 0.42,
    emissive: 0x252a33,
    emissiveIntensity: 0.8,
  });
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0x565d68,
    metalness: 0.5,
    roughness: 0.5,
    emissive: 0x1a1e26,
    emissiveIntensity: 0.6,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x4d535f,
    metalness: 0.5,
    roughness: 0.48,
    emissive: 0x161a21,
    emissiveIntensity: 0.55,
  });

  // Portal alto y estrecho (proporción de la referencia), con esquinas
  // superiores achaflanadas.
  const PW = 3.0; // ancho exterior del portal
  const PT = 1.05; // altura del dintel sobre el centro del muro
  const portalGeo = new THREE.ExtrudeGeometry(
    portalFrameShape(PW, -A + 0.02, PT, 0.5, 0.3),
    {
      depth: 0.24,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
      bevelSegments: 2,
      steps: 1,
    }
  );
  portalGeo.translate(0, 0, -0.12);
  const portal = new THREE.Mesh(portalGeo, frameMat);
  portal.position.set(0, 0, z + 0.2);
  portal.name = 'portal-frame';
  group.add(portal);

  // Dos hojas lisas y altas de la compuerta (como en la referencia, sin
  // ranuras), algo retranqueadas respecto al portal.
  const LEAF_W = 1.12;
  const LEAF_H = 4.2;
  const leafY = -1.55; // centro de las hojas (apoyadas sobre el piso)
  for (const side of [-1, 1]) {
    const leaf = box(LEAF_W, LEAF_H, 0.18, side * (LEAF_W / 2 + 0.02), leafY, z + 0.24, doorMat, group);
    leaf.name = 'door-leaf';
  }
  // Junquillo central: franja clara y ancha desde el dintel que se pierde
  // en la oscuridad hacia la mitad de las hojas, como en la referencia.
  box(0.11, 1.7, 0.02, 0, -0.45, z + 0.36, seamMat, group).name = 'door-seam';

  // Contramarco interior sobre las hojas, SIN tocar el marco exterior:
  // junta oscura continua de ~0.18 entre ambos en todo el contorno.
  const trimGeo = new THREE.ExtrudeGeometry(
    portalFrameShape(2.04, -A + 0.5, 0.57, 0.3, 0.22),
    {
      depth: 0.1,
      bevelEnabled: true,
      bevelSize: 0.015,
      bevelThickness: 0.015,
      bevelSegments: 1,
      steps: 1,
    }
  );
  trimGeo.translate(0, 0, -0.05);
  const trim = new THREE.Mesh(trimGeo, trimMat);
  trim.position.set(0, 0, z + 0.31);
  trim.name = 'portal-trim';
  group.add(trim);

  // Pilastras verticales del muro del fondo (de la junta octogonal al piso),
  // con su bloque de pestillo a la altura de la junta de las hojas.
  for (const side of [-1, 1]) {
    // La pilastra va por delante de la tira diagonal blanca: la cruza como
    // barra vertical continua; la diagonal es una sola pieza recta detrás
    // de ella (alineada a ambos lados), sin partirla.
    box(0.26, 6.2, 0.55, side * 2.6, -0.5, z + 0.28, trimMat, group);
    box(0.3, 0.5, 0.14, side * 2.6, -0.35, z + 0.58, frameMat, group);
    // Pestillo interior sobre la jamba del contramarco, a la misma altura.
    box(0.22, 0.45, 0.18, side * 0.78, -0.35, z + 0.36, frameMat, group);
  }

  // Barra de luz blanca MONTADA sobre el dintel del marco exterior
  // (emisión animada): va apoyada en el frente del dintel, no flotando
  // por encima de él.
  const barMat = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false });
  const bar = box(1.35, 0.065, 0.1, 0, 0.9, z + 0.39, barMat, group);
  bar.name = 'door-light';
  // Soportes mínimos que fijan la barra al dintel en sus extremos.
  box(0.07, 0.16, 0.12, -0.74, 0.9, z + 0.38, frameMat, group);
  box(0.07, 0.16, 0.12, 0.74, 0.9, z + 0.38, frameMat, group);
  const barGlowMat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: 0xdfe8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const barGlow = new THREE.Sprite(barGlowMat);
  barGlow.position.set(0, 0.9, z + 0.55);
  barGlow.scale.set(2.0, 0.85, 1);
  barGlow.name = 'door-light-glow';
  group.add(barGlow);

  // Luz de relleno fría de la barra (modela el portal y las hojas).
  const fill = new THREE.PointLight(0xcfd9ff, 0, 12, 2);
  fill.position.set(0, PT + 0.2, z + 2.4);
  group.add(fill);
  scene.add(group);
  const mats = [doorMat, frameMat, trimMat, wallMat].map((mat) => ({
    mat,
    base: mat.emissiveIntensity,
  }));
  return { group, barMat, barGlowMat, fill, mats };
}

/* ------------------------------------------------------------------------- */
/* buildLogo() — octágono naranja + estrella de 4 puntas (emisivo)           */
/* ------------------------------------------------------------------------- */

/** Halo radial suave para el logo (textura generada, sin assets). */
function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 150, 70, 0.95)');
  g.addColorStop(0.28, 'rgba(255, 90, 24, 0.42)');
  g.addColorStop(0.6, 'rgba(255, 60, 12, 0.12)');
  g.addColorStop(1, 'rgba(255, 50, 8, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildLogo(scene) {
  const { y, z, radius } = CONFIG.logo;
  const group = new THREE.Group();
  group.position.set(0, y, z);
  group.name = 'logo';

  const octMat = new THREE.MeshBasicMaterial({
    color: CONFIG.colors.logo,
    toneMapped: false,
    fog: false,
  });
  const octagon = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 8).rotateZ(Math.PI / 8),
    octMat
  );
  group.add(octagon);

  const innerMat = new THREE.MeshBasicMaterial({
    color: CONFIG.colors.logoStar,
    toneMapped: false,
    fog: false,
  });

  // Como en la referencia: el octágono se divide en cuatro lóbulos por una
  // cruz fina, y en el centro queda una estrella de 4 puntas pequeña.
  const gapW = radius * 0.13;
  const vGap = new THREE.Mesh(new THREE.PlaneGeometry(gapW, radius * 2), innerMat);
  const hGap = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, gapW), innerMat);
  vGap.position.z = 0.008;
  hGap.position.z = 0.008;
  group.add(vGap, hGap);

  const star = new THREE.Mesh(
    new THREE.ShapeGeometry(starShape(radius * 0.32, radius * 0.065), 16),
    innerMat
  );
  star.position.z = 0.016;
  star.name = 'logo-star';
  group.add(star);

  // Halo aditivo detrás del octágono: refuerza el brillo sin quemar el logo.
  const haloMat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.z = -0.06;
  halo.scale.setScalar(radius * 3.6);
  halo.name = 'logo-halo';
  group.add(halo);

  scene.add(group);
  return {
    group,
    octMat,
    starMat: innerMat,
    halo,
    haloMat,
    baseOct: new THREE.Color(CONFIG.colors.logo),
    baseStar: new THREE.Color(0x0a0403),
  };
}

/* ------------------------------------------------------------------------- */
/* buildAtmosphere() — polvo en suspensión + shafts de luz desde la barra   */
/* ------------------------------------------------------------------------- */

/** Degradado suave (fuerte en la puerta, cero hacia la cámara; bordes
    laterales fundidos) para los planos de shaft volumétrico. */
function shaftTexture() {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const along = ctx.createLinearGradient(0, 0, w, 0);
  along.addColorStop(0, 'rgba(255,255,255,0)');
  along.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  along.addColorStop(1, 'rgba(255,255,255,0.85)');
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  const across = ctx.createLinearGradient(0, 0, 0, h);
  across.addColorStop(0, 'rgba(255,255,255,0)');
  across.addColorStop(0.5, 'rgba(255,255,255,1)');
  across.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildAtmosphere(scene) {
  const group = new THREE.Group();
  group.name = 'atmosphere';

  // Polvo flotando en el tramo visible del pasillo (determinista).
  const COUNT = 500;
  const positions = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    const r1 = Math.sin(i * 12.9898) * 43758.5453;
    const r2 = Math.sin(i * 78.233 + 4.7) * 28001.8384;
    const r3 = Math.sin(i * 39.425 + 9.1) * 12543.123;
    const frac = (v) => v - Math.floor(v);
    const ang = frac(r1) * Math.PI * 2;
    const rad = Math.sqrt(frac(r2)) * 3.2;
    positions[i * 3] = Math.cos(ang) * rad;
    positions[i * 3 + 1] = Math.sin(ang) * rad;
    positions[i * 3 + 2] = -49 + frac(r3) * 9;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const dustMat = new THREE.PointsMaterial({
    map: glowTexture(),
    color: 0xffc490,
    size: 0.055,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
    fog: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.name = 'dust';
  group.add(dust);

  // Shafts cruzados desde la barra de la puerta hacia la cámara.
  const shaftMat = new THREE.MeshBasicMaterial({
    map: shaftTexture(),
    color: 0xffe0b8,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const geoV = new THREE.PlaneGeometry(12, 2.2);
  geoV.rotateY(Math.PI / 2);
  const geoH = geoV.clone();
  geoH.rotateZ(Math.PI / 2);
  for (const geo of [geoV, geoH]) {
    const shaft = new THREE.Mesh(geo, shaftMat);
    shaft.position.set(0, 0.55, -44);
    shaft.name = 'light-shaft';
    group.add(shaft);
  }

  scene.add(group);
  return { dust, dustMat, shaftMat };
}

/* ------------------------------------------------------------------------- */
/* buildPostFX() — bloom + grano de película + viñeta                        */
/* ------------------------------------------------------------------------- */

const GrainVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: CONFIG.grain.amount },
    uVignette: { value: CONFIG.grain.vignette },
    uCA: { value: 0 }, // aberración cromática radial (solo en flashes)
    uWarm: { value: 0 }, // halación cálida en highlights (fase del logo)
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uCA;
    uniform float uWarm;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      // Aberración cromática radial: activa solo en flashes (logo, parpadeo
      // de las luces blancas, ignición de anillos); en reposo es cero.
      vec2 dir = vUv - vec2(0.5);
      vec2 off = dir * (uCA * dot(dir, dir) * 6.0);
      vec4 color;
      color.r = texture2D(tDiffuse, vUv + off).r;
      color.g = texture2D(tDiffuse, vUv).g;
      color.b = texture2D(tDiffuse, vUv - off).b;
      color.a = 1.0;

      // Halación cálida: los highlights se tiñen de naranja en la fase del
      // logo/fondo (uWarm vuelve a 0 en el estado estable).
      float lum0 = dot(color.rgb, vec3(0.299, 0.587, 0.114));
      float hal = pow(smoothstep(0.45, 1.2, lum0), 2.0);
      color.rgb += vec3(0.12, 0.045, 0.0) * hal * uWarm;

      // Viñeta suave (centro limpio, bordes oscuros).
      float d = distance(vUv, vec2(0.5));
      float vig = smoothstep(0.94, 0.30, d);
      color.rgb *= mix(1.0, vig, uVignette);

      // Grano de película sutil, más visible en medios tonos.
      float n = hash(vUv * 1024.0 + fract(uTime) * 97.13) - 0.5;
      float luma = dot(color.rgb, vec3(0.299, 0.587, 0.114));
      color.rgb += n * uGrain * (0.3 + 0.7 * luma);

      gl_FragColor = color;
    }
  `,
};

function buildPostFX(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1, 1),
    CONFIG.bloom.strength,
    CONFIG.bloom.radius,
    CONFIG.bloom.threshold
  );
  bloom.strength = 0.25; // arranca casi apagado
  composer.addPass(bloom);

  const grain = new ShaderPass(GrainVignetteShader);
  composer.addPass(grain);

  composer.addPass(new OutputPass());

  // Antialiasing del render target (WebGL2).
  if (renderer.capabilities.isWebGL2) {
    composer.renderTarget1.samples = 4;
    composer.renderTarget2.samples = 4;
  }

  return { composer, bloom, grain };
}

/* ------------------------------------------------------------------------- */
/* createTimeline() — orden estricto: logo → fondo → anillos far→front       */
/* ------------------------------------------------------------------------- */

function sampleSchedule(schedule, x) {
  for (let i = 1; i < schedule.length; i++) {
    if (x <= schedule[i][0]) {
      const [x0, y0] = schedule[i - 1];
      const [x1, y1] = schedule[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
    }
  }
  return schedule[schedule.length - 1][1];
}

function createTimeline({ bloom, grain, rings, logo, door, pointLights, tunnel, atmosphere }) {
  const { timeline, rings: ringCfg } = CONFIG;
  const ringColor = new THREE.Color(CONFIG.colors.ring);
  const white = new THREE.Color(CONFIG.colors.white);
  // Colores base de la luz ambiental y su viraje cálido en la fase del logo.
  const ambientBase = new THREE.Color(CONFIG.colors.accent);
  const ambientWarm = new THREE.Color(0xc25a1e);
  const hemiSkyBase = new THREE.Color(0x49546a);
  const hemiSkyWarm = new THREE.Color(0xd98236);
  const hemiGroundBase = new THREE.Color(0x1a0806);
  const hemiGroundWarm = new THREE.Color(0x5a2410);
  const seqEnd =
    timeline.ringsAt +
    (ringCfg.count - 1) * timeline.ringStagger +
    timeline.ringRamp +
    0.5;

  // Logo: 2–3 parpadeos irregulares y estabilización (~0.7 s).
  const LOGO_FLICKER = [
    [0.0, 0.0],
    [0.05, 1.0],
    [0.12, 0.08],
    [0.2, 0.9],
    [0.27, 0.12],
    [0.36, 1.0],
    [0.42, 0.45],
    [0.52, 1.0],
    [0.68, 1.0],
  ];

  function logoLevel(t) {
    const at = timeline.logoAt;
    if (t < at) return 0;
    const lt = t - at;
    let k = lt < 0.68 ? sampleSchedule(LOGO_FLICKER, lt) : 1;
    if (lt < 0.7) k *= 0.92 + 0.08 * Math.sin(lt * 57); // micro-parpadeo
    if (lt >= 0.68) k *= 1 + 0.04 * Math.sin((lt - 0.68) * 1.2); // respiración
    return k;
  }

  // Luces blancas del fondo: encendido con parpadeo irregular tipo
  // fluorescente (~0.9 s) antes de estabilizarse; mientras parpadean se
  // mezclan con la luz naranja base de la fase del logo.
  const BG_FLICKER = [
    [0.0, 0.0],
    [0.04, 1.0],
    [0.09, 0.08],
    [0.17, 0.85],
    [0.23, 0.12],
    [0.31, 1.0],
    [0.39, 0.3],
    [0.5, 0.95],
    [0.62, 0.55],
    [0.75, 1.0],
    [0.9, 1.0],
  ];

  function bgLevel(t, offset = 0) {
    const lt = t - timeline.bgAt - offset;
    if (lt <= 0) return 0;
    if (lt >= 0.9) return 1;
    const flick = sampleSchedule(BG_FLICKER, lt);
    const ramp = smoothstep(0, 0.3, lt);
    return flick * (0.25 + 0.75 * ramp);
  }

  // Nivel de un anillo concreto (0 = apagado, 1 = estable).
  function ringLevel(i, t) {
    const start = timeline.ringsAt + i * timeline.ringStagger;
    const lt = t - start;
    if (lt <= 0) return 0;

    const ramp = timeline.ringRamp;
    const seed = Math.sin(i * 127.1) * 43758.5453;
    let level;

    if (lt < ramp) {
      const u = lt / ramp;
      level = easeOutCubic(u) + Math.sin(u * Math.PI) * 0.3; // overshoot
      if (lt < 0.14) {
        // Arranque irregular tipo fluorescente.
        level *= 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(lt * 120 + seed));
      }
    } else {
      level = 1;
      if (lt < ramp + 0.18) {
        const u = (lt - ramp) / 0.18;
        level *= 1 - 0.2 * Math.sin(u * Math.PI); // pequeño dip antes de estabilizar
      }
    }
    return level;
  }

  function update(time) {
    const t = time - timeline.startDelay;
    const st = Math.max(0, t);
    // Breathing ligero y desfasado para que cada luz respire a su aire.
    const breath = (phase = 0, speed = 1.1, amp = 0.04) =>
      1 + amp * Math.sin(st * speed + phase);

    // Arranque casi negro: la iluminación base (ambiental, hemisferio y
    // emisivos de paneles/puerta) está apagada hasta que se enciende el
    // logo; durante su estabilización sube a los niveles normales.
    const env = smoothstep(timeline.logoAt, timeline.logoAt + 0.8, st);
    let warm = 0;
    if (tunnel) {
      tunnel.ambient.intensity = 0.06 + 0.74 * env;
      tunnel.hemi.intensity = 0.02 + 0.3 * env;
      // En esta fase la única luz es la cálida del logo/fondo: el color de la
      // iluminación base (y los reflejos en los paneles) vira a naranja, y
      // se atempera a neutro oscuro cuando prenden los anillos rojos.
      warm = env * (1 - 0.7 * smoothstep(timeline.ringsAt, timeline.ringsAt + 2.5, st));
      tunnel.ambient.color.copy(ambientBase).lerp(ambientWarm, warm * 0.9);
      tunnel.hemi.color.copy(hemiSkyBase).lerp(hemiSkyWarm, warm);
      tunnel.hemi.groundColor.copy(hemiGroundBase).lerp(hemiGroundWarm, warm);
      const k = 0.1 + 0.9 * env;
      for (const { mat, base } of tunnel.mats) mat.emissiveIntensity = base * k;
      for (const { mat, base } of door.mats) mat.emissiveIntensity = base * k;
      for (const { mat, base } of tunnel.basicMats) {
        mat.color.copy(base).multiplyScalar(0.1 + 0.9 * env);
      }
    }

    // 3) Anillos naranjas, uno por uno del fondo al frente.
    rings.list.forEach((ring, i) => {
      const level = ringLevel(i, st) * ringCfg.intensity * breath(i * 0.62);
      _color.copy(ringColor).multiplyScalar(level);
      for (const id of ring.ids) rings.mesh.setColorAt(id, _color);
    });
    rings.mesh.instanceColor.needsUpdate = true;

    // 1) Logo octagonal + estrella + halo.
    const lk = logoLevel(st);
    const starFlash =
      lk > 0 ? Math.exp(-Math.pow((st - timeline.logoAt - 0.62) / 0.16, 2)) * 0.9 : 0;
    const logoBreath = lk > 0 ? breath(0.8, 1.25, 0.045) : 1;
    const octLevel = (0.015 + lk * 0.92 + starFlash * 0.08) * logoBreath;
    logo.octMat.color.copy(logo.baseOct).multiplyScalar(Math.min(octLevel, 1.35));
    logo.starMat.color.setRGB(0.02 + starFlash * 0.05, 0.008 + starFlash * 0.016, 0.006);
    logo.haloMat.opacity = Math.min(1, lk * 0.5 * logoBreath);
    logo.halo.scale.setScalar(
      CONFIG.logo.radius * 3.6 * (1 + 0.035 * Math.sin(st * 1.25 + 0.8))
    );

    // 2) Luces del fondo: barra blanca + diagonales blancas parpadeando al
    // encender (las diagonales con un pelín de retraso sobre la barra).
    const bg = bgLevel(st);
    const bgDiag = bgLevel(st, 0.18);
    const bgBreath = breath(1.7, 0.95, 0.035);
    door.barMat.color.copy(white).multiplyScalar(bg * 0.5 * bgBreath);
    rings.accentMat.color.copy(white).multiplyScalar(bgDiag * 0.7 * bgBreath);
    door.fill.intensity = bg * 9 * bgBreath;
    door.barGlowMat.opacity = bg * 0.3 * bgBreath;

    // Los puntos de luz acompañan a los anillos (sin sombras, coste bajo).
    for (const light of pointLights) {
      const level = ringLevel(light.userData.ringIndex, st);
      light.intensity =
        (0.2 + level * 2.0) * breath(light.userData.ringIndex * 0.62, 1.1, 0.045);
    }

    // Bloom ascendente a lo largo de la secuencia.
    let target;
    if (st < timeline.bgAt) {
      target = THREE.MathUtils.lerp(
        0.2,
        0.34,
        smoothstep(timeline.logoAt, timeline.bgAt, st)
      );
    } else if (st < timeline.ringsAt) {
      target = THREE.MathUtils.lerp(
        0.34,
        0.46,
        smoothstep(timeline.bgAt, timeline.ringsAt, st)
      );
    } else {
      target = THREE.MathUtils.lerp(
        0.46,
        CONFIG.bloom.strength,
        smoothstep(timeline.ringsAt, seqEnd, st)
      );
    }
    if (st > seqEnd) target *= 1 + 0.025 * Math.sin((st - seqEnd) * 1.3);
    bloom.strength = target * APG_QUALITY_BLOOM[apgQuality.level];

    // Grading cinematográfico: aberración cromática y grano extra solo en
    // los flashes (logo, parpadeo del fondo, ignición de anillos); halación
    // cálida en la fase del logo. En reposo final todo vuelve a cero.
    let ringPulse = 0;
    for (let i = 0; i < ringCfg.count; i++) {
      const lt = st - (timeline.ringsAt + i * timeline.ringStagger);
      if (lt > 0 && lt < 0.3) ringPulse = Math.max(ringPulse, 1 - lt / 0.3);
    }
    const bgAct = Math.min(1, Math.abs(bgLevel(st) - bgLevel(st - 0.06)) * 7);
    const flash = Math.max(starFlash * 0.7, bgAct, ringPulse * 0.6);
    grain.uniforms.uCA.value = Math.min(
      0.006,
      starFlash * 0.004 + bgAct * 0.003 + ringPulse * 0.0015
    );
    grain.uniforms.uWarm.value = Math.max(0, (warm - 0.3) / 0.7);
    grain.uniforms.uGrain.value = CONFIG.grain.amount * (1 + 0.8 * flash);
    grain.uniforms.uTime.value = time;

    // Atmósfera: polvo girando muy lento a la deriva y shaft desde la
    // barra, visibles solo cuando la escena está iluminada.
    if (atmosphere) {
      atmosphere.dust.rotation.z = time * 0.03;
      atmosphere.dust.position.z = Math.sin(time * 0.12) * 0.35;
      atmosphere.dustMat.opacity = env * 0.32;
      atmosphere.shaftMat.opacity = bg * 0.09 + env * 0.02;
    }
  }

  return { update, duration: seqEnd };
}

/* ------------------------------------------------------------------------- */
/* Inicialización                                                             */
/* ------------------------------------------------------------------------- */

function init() {
  const canvas = document.getElementById('apg-tunnel-canvas');
  if (!canvas) return;

  const container = canvas.parentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    if (!renderer.getContext()) throw new Error('WebGL no disponible');
  } catch (error) {
    console.warn('[apg-tunnel] WebGL no disponible; se mantiene la imagen de fondo.', error);
    canvas.style.display = 'none';
    // La imagen de respaldo solo se carga si WebGL falla (ahorro en el caso
    // normal, en que el canvas la tapa por completo).
    const heroBg = document.getElementById('hero-bg-image');
    if (heroBg) {
      heroBg.style.backgroundImage = `url("${new URL('wp-content/uploads/behance/apolograma/01.webp', document.baseURI)}")`;
    }
    return;
  }

  renderer.setClearColor(CONFIG.colors.clear, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(CONFIG.colors.fog, CONFIG.colors.fogDensity);

  const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 160);
  camera.position.set(0, CONFIG.camera.y, CONFIG.camera.z);
  camera.lookAt(0, 0, -60);

  // Geometría
  const tunnel = buildTunnel(scene);
  const rings = buildRings(scene);
  const door = buildDoor(scene);
  const logo = buildLogo(scene);
  const atmosphere = buildAtmosphere(scene);

  // Luces de relleno naranjas repartidas por el túnel (4, sin sombras).
  // La primera se salta el anillo de la puerta para no teñir la esclusa.
  const pointLights = [2, 7, 12, 17].map((ringIndex) => {
    const ring = rings.list[ringIndex];
    const light = new THREE.PointLight(0xff4a16, 0, 20, 2);
    light.position.set(0, 0.2, ring.z);
    light.userData.ringIndex = ringIndex;
    scene.add(light);
    return light;
  });

  const { composer, bloom, grain } = buildPostFX(renderer, scene, camera);
  const timeline = createTimeline({ bloom, grain, rings, logo, door, pointLights, tunnel, atmosphere });

  /* ------------------------------ resize ------------------------------ */
  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, APG_QUALITY_DPR[apgQuality.level]);

    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(container);
  window.addEventListener('resize', resize);

  /* --------------------------- animación ------------------------------ */
  const state = { time: 0, cameraTime: 0, cameraPaused: false, scrollEl: null };

  // Parallax con el ratón (suavizado por lerp; se congela con Espacio).
  let mouseTX = 0;
  let mouseTY = 0;
  let mouseX = 0;
  let mouseY = 0;
  if (!reduced) {
    window.addEventListener(
      'pointermove',
      (e) => {
        mouseTX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        mouseTY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      },
      { passive: true }
    );
  }

  // Progreso de scroll del tema Hervin (scroll virtual en .scroll-content).
  function scrollProgress() {
    if (!state.scrollEl) state.scrollEl = document.querySelector('.scroll-content');
    const el = state.scrollEl;
    let pos = window.scrollY || 0;
    if (el) {
      try {
        pos = -new DOMMatrixReadOnly(window.getComputedStyle(el).transform).m42;
      } catch (e) {
        /* sin transform: se usa window.scrollY */
      }
    }
    const max = Math.max(1, window.innerHeight * 0.9);
    return THREE.MathUtils.clamp(pos / max, 0, 1);
  }

  function updateCamera() {
    const c = CONFIG.camera;
    const ct = state.cameraTime;
    const tl = CONFIG.timeline;
    const st = Math.max(0, ct - tl.startDelay);
    // Push-in lento ligado a la ignición de anillos (reloj de cámara: se
    // congela con Espacio igual que el resto del movimiento).
    const push = -1.7 * smoothstep(tl.ringsAt, tl.ringsAt + 5.5, st);
    // Micro-impulso de cámara en cada ignición de anillo.
    let kickZ = 0;
    let kickRoll = 0;
    for (let i = 0; i < 16; i++) {
      const lt = st - (tl.ringsAt + i * tl.ringStagger);
      if (lt > 0 && lt < 0.6) {
        kickZ -= Math.exp(-lt * 8) * 0.07;
        kickRoll += Math.exp(-lt * 9) * Math.sin(lt * 22) * 0.004;
      }
    }
    // Handheld sutil: deriva fina sumada al sway principal.
    const handX = Math.sin(ct * 0.71 + 1.3) * 0.01;
    const handY = Math.sin(ct * 0.9) * 0.008 + Math.sin(ct * 1.73) * 0.005;
    // Parallax de ratón suavizado (+ scroll: empuje hacia la puerta y leve
    // subida de cámara al entrar el contenido introductorio).
    if (!state.cameraPaused) {
      mouseX += (mouseTX - mouseX) * 0.045;
      mouseY += (mouseTY - mouseY) * 0.045;
    }
    const sp = scrollProgress();
    camera.position.set(
      handX + mouseX * 0.32,
      c.y + Math.sin(ct * 0.045) * c.swayAmp + handY - mouseY * 0.2 + sp * 0.35,
      c.z + Math.sin(ct * c.dollySpeed) * c.dollyAmp + push + kickZ - sp * 2.0
    );
    camera.lookAt(mouseX * 0.9, -mouseY * 0.55, -60);
    camera.rotateZ(Math.sin(ct * 0.5) * 0.004 + kickRoll);
  }

  const clock = new THREE.Clock();
  let raf = 0;
  let running = false;

  let fpsTime = 0;
  let fpsFrames = 0;
  let fpsElapsed = 0;

  function frame() {
    raf = requestAnimationFrame(frame);
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    if (!state.cameraPaused) state.cameraTime += dt;
    state.time += dt;
    // Gobernador adaptativo: fps reales sostenidos por ventana de 1.5 s.
    fpsElapsed += rawDt;
    fpsTime += rawDt;
    fpsFrames++;
    if (fpsTime >= 1.5) {
      const avgFps = fpsFrames / fpsTime;
      fpsTime = 0;
      fpsFrames = 0;
      if (fpsElapsed > 2.5 && avgFps < 45 && apgQuality.level < APG_QUALITY_DPR.length - 1) {
        apgQuality.level++;
        resize();
      }
    }
    timeline.update(state.time);
    updateCamera();
    composer.render();
  }

  function start() {
    if (running) return;
    running = true;
    clock.getDelta(); // descarta el tiempo en pausa
    frame();
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function restart() {
    state.time = 0;
    state.cameraTime = 0;
    timeline.update(0);
    updateCamera();
    if (reduced) composer.render();
    // Re-sincroniza el revelado escalonado del texto (y su velo local) con
    // la nueva ignición.
    if (!reduced) {
      const els = document.querySelectorAll(
        '.hero-title, .hero-subtitle, body.page-id-108 #main-page-content > .wp-block-hervin-gutenberg-container:first-of-type p'
      );
      els.forEach((el) => {
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = '';
      });
      const veilHost = document.querySelector(
        'body.page-id-108 #main-page-content > .wp-block-hervin-gutenberg-container:first-of-type'
      );
      if (veilHost) {
        veilHost.classList.remove('apg-veil-run');
        void veilHost.offsetWidth;
        veilHost.classList.add('apg-veil-run');
      }
    }
  }

  if (reduced) {
    // Movimiento reducido: un único frame estable, todo encendido.
    timeline.update(CONFIG.timeline.startDelay + timeline.duration + 1);
    updateCamera();
    composer.render();
    window.addEventListener('resize', () => composer.render());
  } else {
    updateCamera();
    start();

    if (window.IntersectionObserver) {
      new IntersectionObserver(
        (entries) => entries.forEach((entry) => (entry.isIntersecting ? start() : stop())),
        { threshold: 0.02 }
      ).observe(container);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else if (container.getBoundingClientRect().height > 0) start();
    });
  }

  /* ------------------------------ teclas ------------------------------ */
  window.addEventListener('keydown', (event) => {
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.code === 'KeyR') {
      event.preventDefault();
      restart();
    } else if (event.code === 'Space') {
      event.preventDefault();
      state.cameraPaused = !state.cameraPaused;
      if (state.cameraPaused) {
        // Congela la cámara donde está.
        camera.position.set(
          0,
          CONFIG.camera.y + Math.sin(state.cameraTime * 0.045) * CONFIG.camera.swayAmp,
          CONFIG.camera.z +
            Math.sin(state.cameraTime * CONFIG.camera.dollySpeed) * CONFIG.camera.dollyAmp
        );
        camera.lookAt(0, 0, -60);
      }
    }
  });

  // API mínima para depuración / QA visual.
  window.__apgTunnel = {
    config: CONFIG,
    state,
    quality: apgQuality,
    scene,
    camera,
    restart,
    seek: (seconds) => {
      state.time = seconds;
      timeline.update(seconds);
      updateCamera();
      composer.render();
    },
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}


