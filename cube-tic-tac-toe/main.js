// Tic Tac Toe ^2 — v0.1 step 2
// A glowing energy cube you can spin, zoom, and click to mark. No turns or win check yet.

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
const STICKER_SIZE = 0.80;
// Sit the sticker just outside the cubie face so it does not z-fight (flicker).
const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.004;

// One shared glow color for the stickers. Every sticker material points at
// this same object, so later we can do ENERGY_COLOR.set(winnerColor) and the
// cube will change with it (for example after a win explosion).
const ENERGY_COLOR = new THREE.Color(0x3cf4ff);
// Solid cube body — a deep blue, not the glow color.
const BODY_COLOR = new THREE.Color(0x152238);
// One mark color for now. A warm orange-magenta so it stands out from the cyan tiles.
// A second player color will come later.
const MARK_COLOR = new THREE.Color(0xff4a6b);
const HOVER_MIX = 0.35; // how far hover blends the color toward white
const CLICK_MAX_MOVE = 5; // pixels: more than this is a drag, not a click
const WHITE = new THREE.Color(0xffffff);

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
 * Paint one rounded, swirly sticker on a hidden canvas and wrap it as a texture.
 * A bright cyan rim is baked into the texture so each sticker has one clean
 * glowing edge — no extra outline meshes needed.
 */
function makeStickerTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const data = image.data;
  const cornerRadius = 0.14;
  const rim = 0.035;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      // Inset by half a pixel so the rim is not clipped at the texture edge.
      const sdf = roundedBoxSDF(u, v, 0.5 - 0.5 / size, 0.5 - 0.5 / size, cornerRadius);
      const i = (y * size + x) * 4;

      if (sdf > 0) {
        data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
        continue;
      }

      // Static swirl: a few sine waves twisted around the center.
      const radius = Math.sqrt(u * u + v * v);
      const angle = Math.atan2(v, u);
      const swirl = angle + radius * 6.5;
      let n = 0;
      n += Math.sin(swirl * 3 + radius * 8) * 0.55;
      n += Math.sin(swirl * 7 - radius * 14 + 1.3) * 0.3;
      n += Math.sin((u * 9 + v * 4) * Math.PI * 2) * 0.15;
      n = 0.25 + (n * 0.5 + 0.5) * 0.75;

      let r = 10 + n * 160;
      let g = 50 + n * 200;
      let b = 110 + n * 145;

      // Near the rounded edge, mix toward a bright cyan so bloom can catch it.
      const edge = Math.max(0, 1 + sdf / rim);
      if (edge > 0) {
        const t = edge * edge;
        r = r + (160 - r) * t;
        g = g + (255 - g) * t;
        b = b + (255 - b) * t;
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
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
camera.position.set(4.2, 3.2, 5.0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// Bloom is a post-process: we draw the scene to a buffer, then make bright
// pixels leak light into their neighbors, like a camera glow.
const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.42, // strength — a clean glow, not a white wash
  0.36, // radius
  0.34, // threshold — sticker rims and the sun bloom
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// --- Lights + a small sun in the background ---------------------------------
// Placed in the upper-left of the starting camera view, a little behind the
// cube, so you can see it beside the cube instead of hiding behind it.
const sunPosition = new THREE.Vector3(-14.7, 0.25, -3.5);

// Soft fill so the side of the cube facing away from the sun is still readable.
const ambient = new THREE.HemisphereLight(0x4a6a9a, 0x08080c, 0.45);
scene.add(ambient);

const sunLight = new THREE.PointLight(0xfff0d0, 90, 70, 2);
sunLight.position.copy(sunPosition);
scene.add(sunLight);

// A directional light from the same spot gives a clear, even "sunbeam" on the cube.
const sunDir = new THREE.DirectionalLight(0xfff2dc, 0.9);
sunDir.position.copy(sunPosition);
scene.add(sunDir);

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

// The 27 cubies are a solid deep-blue body packed into one block.
const cubieGeometry = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
const cubieMaterial = new THREE.MeshStandardMaterial({
  roughness: 0.55,
  metalness: 0.15,
});
cubieMaterial.color = BODY_COLOR;

// A flat, slightly raised tile. Rounded corners come from the texture's alpha.
const stickerGeometry = new THREE.PlaneGeometry(STICKER_SIZE, STICKER_SIZE);
const stickerMaterial = new THREE.MeshBasicMaterial({
  map: stickerTexture,
  alphaTest: 0.5,
  depthWrite: true,
  toneMapped: false,
});
stickerMaterial.color = ENERGY_COLOR;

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
 * Add a glowing sticker on one outer face of a cubie.
 * Each sticker stores { face, row, col } in userData so we can find it later
 * when we add clicking.
 *
 * row and col are 0, 1, 2 as you look at that face from outside the cube:
 *   row 0 is the top of the face, col 0 is the left of the face.
 */
function addSticker(cubie, face, i, j, k) {
  // Clone the material so later we can recolor this one sticker without
  // changing all the others. They still share the same swirl texture.
  const sticker = new THREE.Mesh(stickerGeometry, stickerMaterial.clone());
  const { row, col } = faceRowCol(face, i, j, k);
  sticker.userData = { face, row, col, marked: false };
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
function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
}

window.addEventListener("resize", onResize);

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
  const hits = raycaster.intersectObjects(stickers);
  return hits.length > 0 ? hits[0].object : null;
}

/**
 * Paint a sticker its current color: mark color if it is marked, otherwise
 * the cyan energy color. If it is hovered, blend a little toward white so
 * it looks brighter.
 */
function paintSticker(sticker, hovered) {
  const base = sticker.userData.marked ? MARK_COLOR : ENERGY_COLOR;
  sticker.material.color.copy(base);
  if (hovered) {
    sticker.material.color.lerp(WHITE, HOVER_MIX);
  }
}

function setHovered(sticker) {
  if (hoveredSticker === sticker) return;
  if (hoveredSticker) paintSticker(hoveredSticker, false);
  hoveredSticker = sticker;
  if (hoveredSticker) paintSticker(hoveredSticker, true);
  renderer.domElement.style.cursor = hoveredSticker ? "pointer" : "default";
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
  // the cube with OrbitControls — do not mark a square.
  if (moved >= CLICK_MAX_MOVE) return;

  const sticker = stickerAtPointer(event);
  if (!sticker || sticker.userData.marked) return;
  sticker.userData.marked = true;
  paintSticker(sticker, hoveredSticker === sticker);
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
