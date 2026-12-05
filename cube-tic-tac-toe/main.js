// Tic Tac Toe ^2 — v0.1 step 1b
// A glowing energy cube you can spin and zoom. No clicking or game rules yet.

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
const STICKER_SIZE = 0.9; // a little smaller than the cubie, so a grid gap shows
const STICKER_THICKNESS = 0.02;
// Sit the sticker just outside the cubie face so it does not z-fight (flicker).
const STICKER_OFFSET = CUBIE_SIZE / 2 + STICKER_THICKNESS / 2 + 0.002;

// One shared glow color for the whole cube. Every energy material points at
// this same object, so later we can do ENERGY_COLOR.set(winnerColor) and the
// cube will change with it (for example after a win explosion).
const ENERGY_COLOR = new THREE.Color(0x3cf4ff);

// Cap the sharpness so bloom stays affordable on older laptops (like a 2017 MacBook).
const MAX_PIXEL_RATIO = 1.5;

// --- Small helper textures (drawn in code, no image files) ------------------

/**
 * Paint a soft swirly cyan cloud on a hidden canvas, then wrap it as a texture.
 * It is a few sine waves twisted around the center — cheap and stylized, not photoreal.
 */
function makeCloudTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const data = image.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size - 0.5;
      const v = y / size - 0.5;
      const radius = Math.sqrt(u * u + v * v);
      const angle = Math.atan2(v, u);
      // Twist the angle by the distance to get a swirl, then layer a few sines.
      const swirl = angle + radius * 6.5;
      let n = 0;
      n += Math.sin(swirl * 3 + radius * 8) * 0.55;
      n += Math.sin(swirl * 7 - radius * 14 + 1.3) * 0.3;
      n += Math.sin((u * 9 + v * 4) * Math.PI * 2) * 0.15;
      n = n * 0.5 + 0.5; // map from -1..1 to 0..1
      // Keep some swirl all the way to the edges so the cube does not look empty.
      n = 0.2 + n * 0.8;

      const i = (y * size + x) * 4;
      // Deep blue in the valleys, bright cyan / almost white on the ridges.
      data[i] = 10 + n * 160;
      data[i + 1] = 50 + n * 200;
      data[i + 2] = 110 + n * 145;
      data[i + 3] = 220; // mostly solid, so the core looks filled, not hollow
    }
  }

  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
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
  0.58, // strength — a clean glow, not a white wash
  0.45, // radius
  0.28, // threshold — edges, sun, and bright swirl ridges bloom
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

const cloudTexture = makeCloudTexture(256);

// The inner energy is a slightly smaller cube with the swirl texture.
// It is a filled, stylized glow — not clear glass or refraction.
const energyMaterial = new THREE.MeshBasicMaterial({
  map: cloudTexture,
  transparent: true,
  opacity: 0.92,
  depthWrite: true,
  side: THREE.DoubleSide,
  toneMapped: false,
});
energyMaterial.color = ENERGY_COLOR;
const energy = new THREE.Mesh(new THREE.BoxGeometry(2.82, 2.82, 2.82), energyMaterial);
energy.renderOrder = 0;
cubeGroup.add(energy);

// The 27 cubies are a faint glass body packed into one block.
const cubieGeometry = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
const cubieMaterial = new THREE.MeshStandardMaterial({
  roughness: 0.4,
  metalness: 0.1,
  transparent: true,
  opacity: 0.12,
  depthWrite: false,
  emissiveIntensity: 0.2,
});
cubieMaterial.color = ENERGY_COLOR;
cubieMaterial.emissive = ENERGY_COLOR;

const stickerGeometry = new THREE.BoxGeometry(
  STICKER_SIZE,
  STICKER_SIZE,
  STICKER_THICKNESS,
);
// Translucent tiles on the outside, so you can still see the swirl inside.
const stickerMaterial = new THREE.MeshStandardMaterial({
  roughness: 0.3,
  metalness: 0.12,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
  emissiveIntensity: 0.35,
});
stickerMaterial.color = ENERGY_COLOR;
stickerMaterial.emissive = ENERGY_COLOR;

// Bright edges around every sticker — this is the 3x3 grid you read as squares.
const stickerEdgesGeometry = new THREE.EdgesGeometry(stickerGeometry);
const gridMaterial = new THREE.LineBasicMaterial({
  transparent: true,
  opacity: 1,
  depthWrite: false,
  toneMapped: false,
});
gridMaterial.color = ENERGY_COLOR;

for (let i = -1; i <= 1; i++) {
  for (let j = -1; j <= 1; j++) {
    for (let k = -1; k <= 1; k++) {
      const cubie = new THREE.Mesh(cubieGeometry, cubieMaterial);
      cubie.position.set(i * SPACING, j * SPACING, k * SPACING);
      cubie.renderOrder = 1;
      cubeGroup.add(cubie);

      // Only the outer faces get stickers. Inner sides stay part of the solid block.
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
 * Add a glowing tile on one outer face of a cubie, plus a bright outline.
 * Each sticker stores { face, row, col } in userData so we can find it later
 * when we add clicking.
 *
 * row and col are 0, 1, 2 as you look at that face from outside the cube:
 *   row 0 is the top of the face, col 0 is the left of the face.
 */
function addSticker(cubie, face, i, j, k) {
  const sticker = new THREE.Mesh(stickerGeometry, stickerMaterial);
  const { row, col } = faceRowCol(face, i, j, k);
  sticker.userData = { face, row, col };
  sticker.renderOrder = 2;

  // Place the thin box on the outward face, then rotate it so its thin axis
  // points out of that face (BoxGeometry is thin along z by default).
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

  const outline = new THREE.LineSegments(stickerEdgesGeometry, gridMaterial);
  outline.renderOrder = 3;
  sticker.add(outline);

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

// --- Animation loop ---------------------------------------------------------
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const time = clock.getElapsedTime();

  // Slow drift of the swirl, plus a gentle pulse so the cube feels alive.
  cloudTexture.offset.x = time * 0.03;
  cloudTexture.offset.y = time * 0.015;
  energy.rotation.y = time * 0.12;
  energy.rotation.x = Math.sin(time * 0.2) * 0.08;
  energyMaterial.opacity = 0.88 + Math.sin(time * 1.6) * 0.08;
  stickerMaterial.emissiveIntensity = 0.32 + Math.sin(time * 1.6) * 0.08;

  // Very slow drift of the whole night sky.
  starGroup.rotation.y = time * 0.004;
  starGroup.rotation.x = time * 0.0015;

  controls.update();
  composer.render();
}

animate();
