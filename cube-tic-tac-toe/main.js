// Tic Tac Toe ^2 — v0.1 step 3
// A monochrome Rubik's cube with two players, a shape card, and placing. No win check yet.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

// --- Sizes (world units) ----------------------------------------------------
const CUBIE_SIZE = 1;
// No air between cubies: they sit flush and read as one solid block.
const SPACING = CUBIE_SIZE;
// Stickers are smaller than the cell so a thin dark gap of cube body shows
// between them, like the plastic frame on a Rubik's cube.
const STICKER_SIZE = 0.84;
// Sit the sticker just outside the cubie face so it does not z-fight (flicker).
const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.004;

// One shared color for the unmarked stickers and their soft glow. Later we
// can do CUBE_GLOW_COLOR.set(...) and the cube can follow it (for example
// after a win explosion).
const CUBE_GLOW_COLOR = new THREE.Color(0xd4d8de);
// Classic black plastic cube body.
const BODY_COLOR = new THREE.Color(0x111111);
// Player 1 is red, Player 2 is a clear blue that still reads on gray stickers.
const PLAYER_COLORS = [new THREE.Color(0xff3355), new THREE.Color(0x2f7bff)];
const PLAYER_COLOR_CSS = ["#ff3355", "#2f7bff"];
// Placed tokens are this much darker than the mark square, so they stand out.
const SHAPE_COLOR_SCALE = 0.55;
const HOVER_MIX = 0.45; // how far hover blends an empty sticker toward white
const STICKER_EMISSIVE = 0.26; // subtle glow on unmarked tiles
const MARK_EMISSIVE = 0.45; // owned stickers glow a little more so they pop
const HOVER_EMISSIVE_BOOST = 0.12;
const CLICK_MAX_MOVE = 5; // pixels: more than this is a drag, not a click
const WHITE = new THREE.Color(0xffffff);

// Every shape in the game is described here. To add a new shape later, put
// its info in SHAPES and add its id to OFFERED — the card row builds itself.
const SHAPES = {
  circle: {
    id: "circle",
    name: "Circle",
    tags: ["Tough"],
    ability: "Can survive one hit",
  },
};

// Which shapes are offered this game (ids from SHAPES). Right now, just Circle.
const OFFERED = ["circle"];

// Tag names become small icons (with a tooltip of the tag name).
const TAG_ICONS = {
  Tough:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 20.6S4.4 15.8 2.4 11.6C1 8.8 2.2 5.2 5.6 4.6c2-.4 3.7.7 5 2.4 1.3-1.7 3-2.8 5-2.4 3.4.6 4.6 4.2 3.2 7-2 4.2-9.6 9-9.6 9z"/></svg>',
  Attacker:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.1 2.2 14 13.4h3.2L12 21.8 6.8 13.4H10L10.9 2.2h2.2z"/></svg>',
  Rare:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.4 14.6 9l6.8.6-5.2 4.5 1.6 6.7L12 17.2 6.2 20.8l1.6-6.7-5.2-4.5L9.4 9 12 2.4z"/></svg>',
  Neutral:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.4 6.4 17.6 17.6"/></svg>',
  Slow:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M7 3.4h10v2.4c0 2.2-2.2 3.8-5 5.1 2.8 1.3 5 2.9 5 5.1v2.4H7v-2.4c0-2.2 2.2-3.8 5-5.1-2.8-1.3-5-2.9-5-5.1V3.4z"/></svg>',
  Rotate:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M19.4 12a7.4 7.4 0 1 1-2.3-5.4"/><path fill="currentColor" d="M17.1 3.2 20.6 8l-5.3-.2 1.8-4.6z"/></svg>',
  Supportive:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M18 2.2v6M15 5.2h6"/><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M7.8 11.2V7.6a1.3 1.3 0 0 1 2.6 0v3.6m0-.4V6.8a1.3 1.3 0 0 1 2.6 0V11m0-.2V7.8a1.3 1.3 0 0 1 2.6 0V12m0 0v-1.2a1.2 1.2 0 0 1 2.3.5V14c0 3-2.2 5.6-6.4 5.8-3.1.2-6.3-1.5-6.3-5v-5a1.4 1.4 0 0 1 2.8 0v3.4"/></svg>',
};

/**
 * A clearly darker shade of the player's mark color, so the 2.5D shape
 * stands out on the tinted sticker.
 */
function shapeColorForPlayer(player) {
  return PLAYER_COLORS[player].clone().multiplyScalar(SHAPE_COLOR_SCALE);
}

/** Build a tag icon with a tooltip of the tag name. */
function tagIconElement(tagName) {
  const wrap = document.createElement("span");
  wrap.className = "tag-icon";
  wrap.title = tagName;
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label", tagName);
  wrap.innerHTML = TAG_ICONS[tagName] || "";
  return wrap;
}

// Cap the sharpness so bloom stays affordable on older laptops (like a 2017 MacBook).
const MAX_PIXEL_RATIO = 1.5;

// --- Small helper textures (drawn in code, no image files) ------------------

/**
 * Distance to a rounded rectangle, in UV space centered at (0, 0).
 * Negative is inside, zero is on the edge, positive is outside.
 */
function roundedBoxSDF(x, y, halfW, halfH, radius) {
  const qx = Math.abs(x) - halfW + radius;
  const qy = Math.abs(y) - halfH + radius;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(ox, oy) - radius;
}

/**
 * Paint a plain rounded-rectangle mask. The sticker's color comes from the
 * material, so this texture is just white with transparent corners.
 */
function makeStickerTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const data = image.data;
  const cornerRadius = 0.13;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      // Inset by half a pixel so the edge is not clipped at the texture border.
      const sdf = roundedBoxSDF(u, v, 0.5 - 0.5 / size, 0.5 - 0.5 / size, cornerRadius);
      const i = (y * size + x) * 4;

      if (sdf > 0) {
        data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
        continue;
      }

      // Flat white fill. The material color tints this to light gray (or a mark).
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Soft round dot, used so stars look like points of light instead of squares. */
function makeSoftDotTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.35, "rgba(255,255,255,0.7)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Soft halo for the sun: bright in the middle, fading out. */
function makeSunHaloTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  glow.addColorStop(0, "rgba(255,255,240,1)");
  glow.addColorStop(0.12, "rgba(255,230,160,0.9)");
  glow.addColorStop(0.35, "rgba(255,180,80,0.35)");
  glow.addColorStop(1, "rgba(255,140,40,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * A tiny "space sky" used as a reflection map, so shiny plastic can pick up a
 * bit of dark blue and a warm glint from the sun. Built once, 128x64, cheap.
 */
function makeSpaceEnvMap(renderer, sunPosition) {
  const width = 128;
  const height = 64;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const sunDir = sunPosition.clone().normalize();

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const phi = (v - 0.5) * Math.PI; // -PI/2..PI/2, matches three.js equirect
    const cosPhi = Math.cos(phi);
    const dirY = Math.sin(phi);
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = (u - 0.5) * Math.PI * 2;
      const dirX = cosPhi * Math.cos(theta);
      const dirZ = cosPhi * Math.sin(theta);
      const towardSun = Math.max(0, dirX * sunDir.x + dirY * sunDir.y + dirZ * sunDir.z);
      const sunGlow = towardSun ** 8 * 160 + towardSun ** 2 * 22;
      // Dark blue space, a little brighter toward the sun.
      const r = Math.min(255, 6 + sunGlow * 1.25);
      const g = Math.min(255, 10 + 8 + sunGlow * 0.85);
      const b = Math.min(255, 22 + 16 + sunGlow * 0.4);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(equirect).texture;
  pmrem.dispose();
  equirect.dispose();
  return envMap;
}

/** A very faint bluish glow that peeks around the cube, like light in space. */
function makeSpaceHaloTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  glow.addColorStop(0, "rgba(140,180,255,0.45)");
  glow.addColorStop(0.45, "rgba(80,120,220,0.18)");
  glow.addColorStop(1, "rgba(20,40,80,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// --- Scene, camera, renderer ------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  200, // far enough to see the star shell
);
// Start at a 3/4 view so you can see three faces at once.
camera.position.set(5.9, 4.5, 7.05);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// Bloom is a post-process: we draw the scene to a buffer, then make bright
// pixels leak light into their neighbors, like a camera glow.
const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.38, // strength — edges softly melt into the dark, still not neon
  0.42, // radius
  0.34, // threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// --- Lights + a small sun in the background ---------------------------------
// Placed in the upper-left of the starting camera view, a little behind the
// cube, so you can see it beside the cube instead of hiding behind it.
const sunPosition = new THREE.Vector3(-14.7, 0.25, -3.5);

// Keep ambient low so the key and rim lights can paint real contrast.
// A little cool sky from above, almost black from below.
const ambient = new THREE.HemisphereLight(0x3d4e6a, 0x08080c, 0.12);
scene.add(ambient);

// Key light: a strong, warm beam from the sun's side (left and a little
// toward the camera) so the faces we can see get a real sunlight highlight.
const sunDir = new THREE.DirectionalLight(0xffd4a0, 3.1);
sunDir.position.set(-12, 5.2, 4.2);
scene.add(sunDir);

// A weaker point light at the sun adds a bit of local warmth.
const sunLight = new THREE.PointLight(0xffe0b0, 45, 70, 2);
sunLight.position.copy(sunPosition);
scene.add(sunLight);

// Rim / fill light: a faint cool blue from the opposite side, so the
// shadow faces pick up a bit of "space" instead of going pure black.
const rimDir = new THREE.DirectionalLight(0x78a8ff, 0.8);
rimDir.position.set(12, -1.5, -5);
scene.add(rimDir);

const sunCore = new THREE.Mesh(
  new THREE.SphereGeometry(0.55, 16, 16),
  new THREE.MeshBasicMaterial({
    color: 0xfff6d0,
    toneMapped: false,
  }),
);
sunCore.position.copy(sunPosition);
scene.add(sunCore);

const sunHalo = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: makeSunHaloTexture(64),
    color: 0xffffff,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }),
);
sunHalo.position.copy(sunPosition);
sunHalo.scale.set(5.5, 5.5, 1);
scene.add(sunHalo);

// Soft reflections: shiny plastic can bounce a little dark-blue sky and a
// warm sun glint. The map is tiny and built once, so it stays cheap.
scene.environment = makeSpaceEnvMap(renderer, sunPosition);
scene.environmentIntensity = 0.55;

// A faint bluish halo behind the cube, so it sits in the space scene
// instead of looking cut out and pasted on.
const spaceHalo = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: makeSpaceHaloTexture(64),
    color: 0xa8c4ff,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.55,
    toneMapped: false,
  }),
);
spaceHalo.scale.set(8.5, 8.5, 1);
spaceHalo.renderOrder = -1;
scene.add(spaceHalo);

// --- Starfield --------------------------------------------------------------
// We sprinkle dots on a big invisible sphere around the scene, like the night
// sky. Two layers: lots of tiny dim stars, plus a fewer slightly brighter ones.
const starDot = makeSoftDotTexture(32);
const starGroup = new THREE.Group();
scene.add(starGroup);

function addStarLayer(count, radius, size, brightness) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // Random point on a sphere: pick a direction uniformly, then scale by radius.
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);

    // Mostly white, with a few slightly blue or warm stars, and varied brightness.
    const tint = Math.random();
    const b = brightness * (0.5 + Math.random() * 0.5);
    const r = tint > 0.85 ? b * 0.8 : b;
    const g = tint > 0.85 ? b * 0.9 : tint < 0.12 ? b * 0.92 : b;
    const bl = tint < 0.12 ? b * 0.8 : b;
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = bl;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size,
      map: starDot,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  starGroup.add(points);
}

addStarLayer(1100, 80, 0.45, 0.85);
addStarLayer(180, 80, 0.85, 1.15);

// --- Controls ---------------------------------------------------------------
const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 3.6;
controls.maxDistance = 16;
controls.target.set(0, 0, 0);
controls.update();

// --- Build the cube ---------------------------------------------------------
// Every part of the cube lives in this group, so later we can spin or explode
// the whole cube by moving just cubeGroup. Stars and the sun stay outside it.
const cubeGroup = new THREE.Group();
scene.add(cubeGroup);

// All 54 sticker meshes. The raycaster checks only this list, never the cubie bodies.
const stickers = [];

const stickerTexture = makeStickerTexture(256);

// The 27 cubies are a solid black-plastic body packed into one block.
// A little sheen (and a hint of clearcoat) lets the sun catch the edges.
const cubieGeometry = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
const cubieMaterial = new THREE.MeshPhysicalMaterial({
  roughness: 0.4,
  metalness: 0.08,
  clearcoat: 0.2,
  clearcoatRoughness: 0.35,
  envMapIntensity: 0.45,
});
cubieMaterial.color = BODY_COLOR;

// Slightly shiny plastic tiles. Rounded corners come from the texture's alpha.
// MeshPhysicalMaterial can do a thin "varnish" (clearcoat) on top, which
// makes a real highlight when the sun hits a sticker.
const stickerGeometry = new THREE.PlaneGeometry(STICKER_SIZE, STICKER_SIZE);
const stickerMaterial = new THREE.MeshPhysicalMaterial({
  map: stickerTexture,
  alphaTest: 0.5,
  depthWrite: true,
  roughness: 0.38,
  metalness: 0.04,
  clearcoat: 0.35,
  clearcoatRoughness: 0.12,
  envMapIntensity: 0.6,
  emissiveIntensity: STICKER_EMISSIVE,
});
stickerMaterial.color = CUBE_GLOW_COLOR;
stickerMaterial.emissive = CUBE_GLOW_COLOR;

for (let i = -1; i <= 1; i++) {
  for (let j = -1; j <= 1; j++) {
    for (let k = -1; k <= 1; k++) {
      const cubie = new THREE.Mesh(cubieGeometry, cubieMaterial);
      cubie.position.set(i * SPACING, j * SPACING, k * SPACING);
      cubeGroup.add(cubie);

      // Only the outer faces get stickers. Inner sides stay bare cube body.
      if (j === 1) addSticker(cubie, "top", i, j, k);
      if (j === -1) addSticker(cubie, "bottom", i, j, k);
      if (k === 1) addSticker(cubie, "front", i, j, k);
      if (k === -1) addSticker(cubie, "back", i, j, k);
      if (i === 1) addSticker(cubie, "right", i, j, k);
      if (i === -1) addSticker(cubie, "left", i, j, k);
    }
  }
}

/**
 * Add a light-gray sticker on one outer face of a cubie.
 * Each sticker stores { face, row, col } in userData so we can find it later
 * when we add clicking.
 *
 * row and col are 0, 1, 2 as you look at that face from outside the cube:
 *   row 0 is the top of the face, col 0 is the left of the face.
 */
function addSticker(cubie, face, i, j, k) {
  // Clone the material so later we can recolor this one sticker without
  // changing all the others. They still share the same rounded-rect texture.
  const sticker = new THREE.Mesh(stickerGeometry, stickerMaterial.clone());
  const { row, col } = faceRowCol(face, i, j, k);
  sticker.userData = { face, row, col, owner: null, shape: null };
  stickers.push(sticker);

  // Place the plane on the outward face, then rotate it so it looks outward
  // (PlaneGeometry faces +Z by default).
  if (face === "front") {
    sticker.position.set(0, 0, STICKER_OFFSET);
  } else if (face === "back") {
    sticker.position.set(0, 0, -STICKER_OFFSET);
    sticker.rotation.y = Math.PI;
  } else if (face === "right") {
    sticker.position.set(STICKER_OFFSET, 0, 0);
    sticker.rotation.y = Math.PI / 2;
  } else if (face === "left") {
    sticker.position.set(-STICKER_OFFSET, 0, 0);
    sticker.rotation.y = -Math.PI / 2;
  } else if (face === "top") {
    sticker.position.set(0, STICKER_OFFSET, 0);
    sticker.rotation.x = -Math.PI / 2;
  } else if (face === "bottom") {
    sticker.position.set(0, -STICKER_OFFSET, 0);
    sticker.rotation.x = Math.PI / 2;
  }

  cubie.add(sticker);
}

/** Convert a cubie's (i, j, k) into a 0–2 row and col on one face. */
function faceRowCol(face, i, j, k) {
  // Vertical faces: "up" on the face is world +Y, so row 0 is the top cubies.
  // Top face: look down from above, with the front of the cube at the bottom.
  // Bottom face: look up from below, with the front of the cube at the top.
  switch (face) {
    case "front":
      return { row: 1 - j, col: i + 1 };
    case "back":
      return { row: 1 - j, col: 1 - i };
    case "right":
      return { row: 1 - j, col: 1 - k };
    case "left":
      return { row: 1 - j, col: k + 1 };
    case "top":
      return { row: k + 1, col: i + 1 };
    case "bottom":
      return { row: 1 - k, col: i + 1 };
    default:
      return { row: 1, col: 1 };
  }
}

// --- Resize -----------------------------------------------------------------
/**
 * Shift the 3D view up just enough that the cube sits fully above the card
 * hand, with a small gap. fullWidth/fullHeight match the canvas, so the
 * field of view does not zoom in — only the center of the view moves.
 */
function applyViewOffset() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  // Measure the cube with a normal (unshifted) frustum first.
  camera.clearViewOffset();
  camera.updateProjectionMatrix();

  const canvasRect = renderer.domElement.getBoundingClientRect();
  const handTop = handEl.getBoundingClientRect().top;
  const box = new THREE.Box3().setFromObject(cubeGroup);
  const corner = new THREE.Vector3();
  let cubeTop = Infinity;
  let cubeBottom = -Infinity;
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z).project(camera);
        const screenY = (-corner.y * 0.5 + 0.5) * canvasRect.height + canvasRect.top;
        if (screenY < cubeTop) cubeTop = screenY;
        if (screenY > cubeBottom) cubeBottom = screenY;
      }
    }
  }

  const gap = 24;
  const shift = Math.max(0, Math.ceil(cubeBottom - (handTop - gap)));
  // Leave a little margin at the top so the cube (and the sun) stay on screen.
  const maxShift = Math.max(0, Math.floor(cubeTop - 16));
  camera.setViewOffset(width, height, 0, Math.min(shift, maxShift), width, height);
  camera.updateProjectionMatrix();
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
  camera.aspect = width / height;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  applyViewOffset();
}

window.addEventListener("resize", onResize);

// --- Players, cards, and placing --------------------------------------------
// currentPlayer is 0 for Player 1, 1 for Player 2.
let currentPlayer = 0;
// The id of the shape card that is selected, or null if none is selected.
let selectedShapeId = null;

const turnLabel = document.getElementById("turn");
const handEl = document.getElementById("hand");

/** A 2.5D circle: a disc with a little thickness, shared by every Circle piece. */
function makeCircleGeometry() {
  const outline = new THREE.Shape();
  outline.absarc(0, 0, 0.27, 0, Math.PI * 2, false);
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.016,
    bevelSegments: 2,
    steps: 1,
    curveSegments: 24,
  });
  return geometry;
}

const circleGeometry = makeCircleGeometry();

// Draw card previews with the same renderer and extruded mesh as the cube
// (no second WebGL context — friendlier on older laptops).
const PREVIEW_SIZE = 256;
// Token fills most of the hit area, with a little padding for the glow.
const PREVIEW_FILL = 0.86;
const previewScene = new THREE.Scene();
previewScene.add(new THREE.HemisphereLight(0xf7f8fb, 0x1a1e24, 0.28));
const previewKey = new THREE.DirectionalLight(0xfff4e8, 2.4);
previewKey.position.set(-1.8, 2.2, 1.6);
previewScene.add(previewKey);
const previewFillLight = new THREE.DirectionalLight(0xb8c8f0, 0.28);
previewFillLight.position.set(1.8, 0.1, 1.6);
previewScene.add(previewFillLight);
const previewRim = new THREE.DirectionalLight(0x8aa0d8, 0.45);
previewRim.position.set(0.4, -1.8, 0.8);
previewScene.add(previewRim);

const previewCamera = new THREE.PerspectiveCamera(28, 1, 0.05, 20);
const previewCache = new Map();

function geometryForShape(shapeId) {
  return circleGeometry;
}

/**
 * Place the preview camera straight-on (so a circle looks round) and dolly
 * so the mesh fills `fill` of the square frame, centered, with padding.
 * Lighting, not a side view, is what sells the 2.5D bevel.
 */
function framePreviewCamera(camera, object, fill) {
  const box = new THREE.Box3().setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  // Almost straight-on (about 12°) so the circle stays round, but a thin
  // slice of the rim still reads as thickness.
  const dir = new THREE.Vector3(0.15, 0.22, 1).normalize();
  camera.aspect = 1;
  camera.near = 0.05;
  camera.far = 20;
  camera.up.set(0, 1, 0);
  camera.clearViewOffset();

  // Project the real mesh vertices (a bounding box sticks out past a disc
  // and would make the token look too small in the frame).
  const positions = object.geometry.getAttribute("position");
  const worldVerts = [];
  const tmp = new THREE.Vector3();
  object.updateWorldMatrix(true, false);
  for (let i = 0; i < positions.count; i++) {
    tmp.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld);
    worldVerts.push(tmp.clone());
  }

  function projectAt(distance) {
    camera.position.copy(center).addScaledVector(dir, distance);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const v = new THREE.Vector3();
    for (const vert of worldVerts) {
      v.copy(vert).project(camera);
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    return { minX, maxX, minY, maxY, span: Math.max(maxX - minX, maxY - minY) };
  }

  let dist = 1.2;
  let bounds = projectAt(dist);
  // NDC runs from -1 to 1 (span 2). We want the object to cover `fill` of that.
  dist = dist * (bounds.span / (2 * fill));
  bounds = projectAt(dist);

  // Truck the camera so the projected bounds sit in the middle of the frame.
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midY = (bounds.minY + bounds.maxY) / 2;
  const halfH = Math.tan((camera.fov * Math.PI) / 360) * dist;
  const halfW = halfH * camera.aspect;
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
  camera.position.addScaledVector(right, midX * halfW);
  camera.position.addScaledVector(up, midY * halfH);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
}

/**
 * Render a shape once to a 2D canvas that can sit on a card.
 * Transparent background; painted in the current player's token color.
 */
function makeShapePreview(shapeId, player = currentPlayer) {
  const cacheKey = shapeId + ":" + player;
  if (previewCache.has(cacheKey)) {
    const src = previewCache.get(cacheKey);
    const copy = document.createElement("canvas");
    copy.width = src.width;
    copy.height = src.height;
    copy.className = "shape-card-preview";
    copy.setAttribute("aria-hidden", "true");
    copy.getContext("2d").drawImage(src, 0, 0);
    return copy;
  }

  const geometry = geometryForShape(shapeId);
  const tokenColor = shapeColorForPlayer(player);
  // Same material recipe as the token on the cube, so the card matches.
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.3,
    metalness: 0.08,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
    // Low emissive so the key light can sculpt the bevel.
    emissiveIntensity: 0.08,
  });
  material.color.copy(tokenColor);
  material.emissive.copy(tokenColor);
  const mesh = new THREE.Mesh(geometry, material);
  previewScene.add(mesh);
  framePreviewCamera(previewCamera, mesh, PREVIEW_FILL);

  // Save every bit of renderer state we touch so the main view is unchanged.
  // Important: do not call setSize / setPixelRatio, and do not call
  // setViewport(size, size) — that path multiplies by the main pixel ratio
  // and would crop the thumbnail (and can leave an opaque black corner).
  const target = new THREE.WebGLRenderTarget(PREVIEW_SIZE, PREVIEW_SIZE, {
    type: THREE.UnsignedByteType,
    colorSpace: THREE.SRGBColorSpace,
    samples: 4,
  });
  target.viewport.set(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
  target.scissor.set(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
  target.scissorTest = true;

  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevViewport = new THREE.Vector4();
  const prevScissor = new THREE.Vector4();
  renderer.getViewport(prevViewport);
  renderer.getScissor(prevScissor);
  const prevScissorTest = renderer.getScissorTest();
  const prevAutoClear = renderer.autoClear;

  renderer.setRenderTarget(target);
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(previewScene, previewCamera);

  const pixels = new Uint8Array(PREVIEW_SIZE * PREVIEW_SIZE * 4);
  renderer.readRenderTargetPixels(target, 0, 0, PREVIEW_SIZE, PREVIEW_SIZE, pixels);

  renderer.setRenderTarget(prevTarget);
  renderer.setViewport(prevViewport);
  renderer.setScissor(prevScissor);
  renderer.setScissorTest(prevScissorTest);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.autoClear = prevAutoClear;
  target.dispose();
  previewScene.remove(mesh);
  material.dispose();

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PREVIEW_SIZE;
  canvas.className = "shape-card-preview";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d", { alpha: true });
  const image = ctx.createImageData(PREVIEW_SIZE, PREVIEW_SIZE);
  // WebGL's origin is bottom-left, canvas is top-left, so flip Y.
  for (let y = 0; y < PREVIEW_SIZE; y++) {
    const src = (PREVIEW_SIZE - 1 - y) * PREVIEW_SIZE * 4;
    const dst = y * PREVIEW_SIZE * 4;
    image.data.set(pixels.subarray(src, src + PREVIEW_SIZE * 4), dst);
  }
  ctx.putImageData(image, 0, 0);
  previewCache.set(cacheKey, canvas);
  return canvas;
}

/** Update the turn label and the selected-card glow to the current player. */
function updateTurnUi() {
  turnLabel.textContent = "Player " + (currentPlayer + 1) + "'s turn";
  turnLabel.style.color = PLAYER_COLOR_CSS[currentPlayer];
  document.documentElement.style.setProperty(
    "--player-color",
    PLAYER_COLOR_CSS[currentPlayer],
  );
}

/**
 * Build the card row from OFFERED and SHAPES. Click a card to select it;
 * click it again to deselect. More shapes later just means more cards here.
 */
function renderHand() {
  handEl.replaceChildren();
  for (const id of OFFERED) {
    const shape = SHAPES[id];
    const card = document.createElement("button");
    card.type = "button";
    card.className = "shape-card";
    card.dataset.shapeId = shape.id;
    if (selectedShapeId === shape.id) {
      card.classList.add("is-selected");
    }

    card.setAttribute("aria-label", shape.name);
    // The card itself shows only the 2.5D shape. Name, tags, and ability
    // live in a hover panel above the card.
    const preview = makeShapePreview(shape.id, currentPlayer);

    const info = document.createElement("div");
    info.className = "shape-card-info";
    info.setAttribute("aria-hidden", "true");

    const name = document.createElement("span");
    name.className = "shape-card-name";
    name.textContent = shape.name;

    const tags = document.createElement("span");
    tags.className = "shape-card-tags";
    for (const tagName of shape.tags) {
      tags.appendChild(tagIconElement(tagName));
    }

    const ability = document.createElement("span");
    ability.className = "shape-card-ability";
    ability.textContent = shape.ability;

    info.append(name, tags, ability);
    card.append(preview, info);
    card.addEventListener("click", () => {
      selectedShapeId = selectedShapeId === shape.id ? null : shape.id;
      renderHand();
    });
    handEl.appendChild(card);
  }
}

/**
 * Put a shape token on a sticker, facing outward. The mesh is a child of the
 * sticker, so if the cube (or this cubie) rotates later, the shape goes with it.
 */
function placeShape(sticker, shapeId, player) {
  sticker.userData.owner = player;
  sticker.userData.shape = shapeId;
  paintSticker(sticker, hoveredSticker === sticker);

  if (shapeId === "circle") {
    const tokenColor = shapeColorForPlayer(player);
    const material = new THREE.MeshPhysicalMaterial({
      roughness: 0.32,
      metalness: 0.08,
      clearcoat: 0.4,
      clearcoatRoughness: 0.2,
      // Keep glow modest so bloom does not wash the dark token color out.
      emissiveIntensity: 0.22,
    });
    material.color.copy(tokenColor);
    material.emissive.copy(tokenColor);
    const mesh = new THREE.Mesh(circleGeometry, material);
    // A little off the sticker, along the sticker's outward +Z.
    mesh.position.z = 0.035;
    sticker.add(mesh);
  }
}

function endTurn() {
  selectedShapeId = null;
  currentPlayer = 1 - currentPlayer;
  updateTurnUi();
  renderHand();
}

updateTurnUi();
renderHand();
applyViewOffset();
requestAnimationFrame(applyViewOffset);

// --- Hover and click --------------------------------------------------------
// Raycasting: we shoot a math "ray" from the camera through the mouse
// position and see which sticker plane it hits first, if any.
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let hoveredSticker = null;
let pointerDownPos = null;

/** Convert a mouse event into clip-space coordinates (-1 to +1) for the raycaster. */
function pointerToNdc(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

/** Return the front-most sticker under the pointer, or null. */
function stickerAtPointer(event) {
  pointerToNdc(event);
  raycaster.setFromCamera(pointerNdc, camera);
  // recursive: true so a click on a token still finds its parent sticker.
  const hits = raycaster.intersectObjects(stickers, true);
  for (const hit of hits) {
    const sticker = stickerFromObject(hit.object);
    if (sticker) return sticker;
  }
  return null;
}

/**
 * Paint a sticker its current color: the owner's color if a shape is on it,
 * otherwise the light-gray cube color. Empty stickers blend a little toward
 * white when hovered. Occupied stickers (and their child shapes) keep their
 * real colors — no white hover brighten.
 */
function paintSticker(sticker, hovered) {
  const owner = sticker.userData.owner;
  const owned = owner === 0 || owner === 1;
  const base = owned ? PLAYER_COLORS[owner] : CUBE_GLOW_COLOR;
  sticker.material.color.copy(base);
  sticker.material.emissive.copy(base);
  let glow = owned ? MARK_EMISSIVE : STICKER_EMISSIVE;
  if (hovered && !owned) {
    sticker.material.color.lerp(WHITE, HOVER_MIX);
    sticker.material.emissive.lerp(WHITE, HOVER_MIX);
    glow += HOVER_EMISSIVE_BOOST;
  }
  sticker.material.emissiveIntensity = glow;
}

/** If a ray hits a shape token, walk up to the sticker it sits on. */
function stickerFromObject(object) {
  let obj = object;
  while (obj) {
    if (stickers.includes(obj)) return obj;
    obj = obj.parent;
  }
  return null;
}

function setHovered(sticker) {
  if (hoveredSticker === sticker) return;
  if (hoveredSticker) paintSticker(hoveredSticker, false);
  hoveredSticker = sticker;
  if (hoveredSticker) paintSticker(hoveredSticker, true);
  const canPlace = hoveredSticker && hoveredSticker.userData.owner === null;
  renderer.domElement.style.cursor = canPlace ? "pointer" : "default";
}

renderer.domElement.addEventListener("pointermove", (event) => {
  setHovered(stickerAtPointer(event));
});

renderer.domElement.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  // Remember where the press started so we can tell a click from a drag.
  pointerDownPos = { x: event.clientX, y: event.clientY };
});

renderer.domElement.addEventListener("pointerup", (event) => {
  if (event.button !== 0 || pointerDownPos === null) return;
  const dx = event.clientX - pointerDownPos.x;
  const dy = event.clientY - pointerDownPos.y;
  const moved = Math.hypot(dx, dy);
  pointerDownPos = null;

  // If the pointer traveled more than a few pixels, the player was spinning
  // the cube with OrbitControls — do not place a shape.
  if (moved >= CLICK_MAX_MOVE) return;

  // No card selected: look around only. Hover still works.
  if (selectedShapeId === null) return;

  const sticker = stickerAtPointer(event);
  // Occupied squares cannot be placed on.
  if (!sticker || sticker.userData.owner !== null) return;

  placeShape(sticker, selectedShapeId, currentPlayer);
  endTurn();
});

renderer.domElement.addEventListener("pointerleave", () => {
  pointerDownPos = null;
  setHovered(null);
});







// --- Animation loop ---------------------------------------------------------


const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const time = clock.getElapsedTime();

  // The cube stays still (no swirl drift, no pulse). Only the night sky drifts,
  // and the player can drag to look around.
  starGroup.rotation.y = time * 0.004;
  starGroup.rotation.x = time * 0.0015;

  controls.update();
  composer.render();
}

animate();
