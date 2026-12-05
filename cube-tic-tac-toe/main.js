// Tic Tac Toe ^2 — v0.1
// A flat-cartoon Rubik's cube with two players, a shape card, and placing.
// You can place shapes or twist a layer; no win check yet.
// The cube is unlit: colors are painted on, not lit.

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
// Stickers almost fill each cell; the thick black outline is painted
// on the sticker texture and reads as the grid line.
const STICKER_SIZE = 1;
// Sit the sticker just outside the cubie face so it does not z-fight (flicker).
const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.004;

// Flat cream for empty squares. Material.color tints the white fill of
// the sticker texture; the black outline in the texture stays black.
const CREAM_COLOR = new THREE.Color(0xf3e4c4);
// Flat black cube body, also the grid between stickers.
const BODY_COLOR = new THREE.Color(0x141414);
// Bright, readable player colors for this cartoon style.
const PLAYER_COLORS = [new THREE.Color(0xe8264a), new THREE.Color(0x1fb3d9)];
const PLAYER_COLOR_CSS = ["#e8264a", "#1fb3d9"];
// Soft flat tints on the cream cell (owned is stronger than hover).
const OWNED_TINT = 0.5;
const HOVER_TINT = 0.18;
// Slight flat shade per face so the cube still reads as 3D, with no lights.
const FACE_SHADE = {
  front: 1.0,
  back: 0.86,
  right: 0.9,
  left: 0.84,
  top: 1.07,
  bottom: 0.78,
};
// Pixels the pointer must travel from a sticker before it counts as a twist
// drag (less than this is a click).
const TWIST_THRESHOLD = 10;
const TWIST_DURATION = 250; // milliseconds for a 90-degree layer turn
const SHAPE_ICON_SIZE = 0.78; // world size of the icon plane on a sticker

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
 * Tint a cream (or already-tinted) cell by this face's flat shade, so the
 * three visible faces of the cube don't all look the same value.
 */
function shadeForFace(color, face) {
  const shaded = color.clone();
  const shade = FACE_SHADE[face] ?? 1;
  shaded.r = Math.min(1, shaded.r * shade);
  shaded.g = Math.min(1, shaded.g * shade);
  shaded.b = Math.min(1, shaded.b * shade);
  return shaded;
}

function cellColorFor(sticker, hovered) {
  const owner = sticker.userData.owner;
  const owned = owner === 0 || owner === 1;
  const face = sticker.userData.face;
  const base = CREAM_COLOR.clone();
  if (owned) {
    base.lerp(PLAYER_COLORS[owner], OWNED_TINT);
  } else if (hovered) {
    base.lerp(PLAYER_COLORS[currentPlayer], HOVER_TINT);
  }
  return shadeForFace(base, face);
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

/** Draw a rounded rectangle path, used by the sticker and card art. */
function roundedRectPath(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Paint a cream-ready sticker: a white rounded fill with a thick black
 * outline. Material.color tints the white to cream, a face shade, or a
 * player tint. The black outline and the black padding stay black.
 */
function makeStickerTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  // Opaque black padding so any tiny seam between stickers stays a grid line.
  ctx.fillStyle = "#141414";
  ctx.fillRect(0, 0, size, size);

  const stroke = size * 0.11;
  const inset = stroke * 0.55;
  const radius = size * 0.1;
  roundedRectPath(
    ctx,
    inset,
    inset,
    size - inset * 2,
    size - inset * 2,
    radius,
  );
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#141414";
  ctx.lineWidth = stroke;
  ctx.lineJoin = "round";
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Draw a Circle icon: a thick ring in `fillCss` with a black outer and
 * inner stroke. The center stays transparent so the tinted cell shows through.
 */
function drawCircleIcon(ctx, cx, cy, radius, fillCss, strokeCss, strokeWidth, ringWidth) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = strokeCss;
  ctx.lineWidth = ringWidth + strokeWidth * 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = fillCss;
  ctx.lineWidth = ringWidth;
  ctx.stroke();
}

/** Flat sticker-like icon texture, used as a plane on top of a cube square. */
function makeShapeIconTexture(shapeId, fillCss) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  if (shapeId === "circle") {
    drawCircleIcon(ctx, size / 2, size / 2, size * 0.3, fillCss, "#141414", size * 0.085, size * 0.16);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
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
// No tone mapping: cartoon colors should stay the flat values we painted.
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// Bloom is off: the cube and offered ring are flat, and there is no sun.
const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0,
  0.4,
  1,
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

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
// Look around is right-drag only. Left-drag used to also orbit, which made
// twisting almost impossible: OrbitControls would capture the pointer (or
// start a rotate if the press missed a sticker by a few pixels) and our
// twist gesture never got a chance.
controls.mouseButtons = {
  LEFT: -1,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.ROTATE,
};
// One finger is for twisting the cube; two fingers orbit and pinch-zoom.
controls.touches = { ONE: -1, TWO: THREE.TOUCH.DOLLY_ROTATE };
controls.enablePan = false;
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 3.6;
controls.maxDistance = 16;
controls.target.set(0, 0, 0);
controls.update();

// Right-drag looks around, so stop the browser's context menu on the canvas.
renderer.domElement.addEventListener("contextmenu", (event) => {
  event.preventDefault();
});

// --- Build the cube ---------------------------------------------------------
// Every part of the cube lives in this group, so later we can spin or explode
// the whole cube by moving just cubeGroup. Stars stay outside it.
const cubeGroup = new THREE.Group();
scene.add(cubeGroup);

// All 54 sticker meshes, plus the 27 cubie bodies (for a drag that starts
// on a thin black edge rather than a sticker).
const stickers = [];
const cubieMeshes = [];

const stickerTexture = makeStickerTexture(256);

// The 27 cubies are a flat black body packed into one block.
const cubieGeometry = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
const cubieMaterial = new THREE.MeshBasicMaterial({ color: BODY_COLOR });

// Unlit stickers: the texture is a white cell with a thick black outline,
// and paintSticker tints the white fill (cream, a face shade, or a mark).
const stickerGeometry = new THREE.PlaneGeometry(STICKER_SIZE, STICKER_SIZE);
const stickerMaterial = new THREE.MeshBasicMaterial({
  map: stickerTexture,
  color: CREAM_COLOR,
  toneMapped: false,
});

for (let i = -1; i <= 1; i++) {
  for (let j = -1; j <= 1; j++) {
    for (let k = -1; k <= 1; k++) {
      const cubie = new THREE.Mesh(cubieGeometry, cubieMaterial);
      cubie.position.set(i * SPACING, j * SPACING, k * SPACING);
      cubeGroup.add(cubie);
      cubieMeshes.push(cubie);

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
  // changing all the others. They still share the same outline texture.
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
  sticker.material.color.copy(shadeForFace(CREAM_COLOR, face));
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

  const gap = 20;
  const shift = Math.max(0, Math.ceil(cubeBottom - (handTop - gap)));
  // Leave a little margin at the top so the cube stays on screen.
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

/**
 * A flat, unlit ring in the current player's bright color — no bevel,
 * no outline, no box. Matches the cube's cartoon style.
 */
function makeOfferedRing(shapeId, player) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.className = "shape-card-preview";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  if (shapeId === "circle") {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.32, 0, Math.PI * 2);
    ctx.strokeStyle = PLAYER_COLOR_CSS[player];
    ctx.lineWidth = size * 0.2;
    ctx.stroke();
  }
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

    // Tags + ability sit above the ring and fade in on hover/selection.
    const meta = document.createElement("div");
    meta.className = "shape-card-meta";

    const tags = document.createElement("span");
    tags.className = "shape-card-tags";
    for (const tagName of shape.tags) {
      tags.appendChild(tagIconElement(tagName));
    }

    const ability = document.createElement("span");
    ability.className = "shape-card-ability";
    ability.textContent = shape.ability;

    meta.append(tags, ability);

    const preview = makeOfferedRing(shape.id, currentPlayer);

    // The name stays visible under the ring.
    const name = document.createElement("span");
    name.className = "shape-card-name";
    name.textContent = shape.name;

    card.append(meta, preview, name);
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

  const texture = makeShapeIconTexture(shapeId, PLAYER_COLOR_CSS[player]);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(SHAPE_ICON_SIZE, SHAPE_ICON_SIZE),
    material,
  );
  // A little off the sticker, along the sticker's outward +Z.
  mesh.position.z = 0.012;
  sticker.add(mesh);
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
 * Paint a sticker a flat color: cream (plus a face shade) when empty, a
 * soft player tint when owned, or a lighter player tint when an empty
 * square is hovered. Occupied squares do not change on hover.
 */
function paintSticker(sticker, hovered) {
  const owner = sticker.userData.owner;
  const owned = owner === 0 || owner === 1;
  sticker.material.color.copy(cellColorFor(sticker, hovered && !owned));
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

// --- Twisting a layer -------------------------------------------------------
// How it works: press on a sticker and drag. We work out which way you dragged
// on the screen, turn that into a 3D direction on the face you grabbed, and
// spin the slice of 9 cubies you grabbed by 90 degrees around the right axis.

// The six face names and their outward normals (also used to rebuild userData).
const FACE_NORMALS = [
  { face: "front", normal: new THREE.Vector3(0, 0, 1) },
  { face: "back", normal: new THREE.Vector3(0, 0, -1) },
  { face: "right", normal: new THREE.Vector3(1, 0, 0) },
  { face: "left", normal: new THREE.Vector3(-1, 0, 0) },
  { face: "top", normal: new THREE.Vector3(0, 1, 0) },
  { face: "bottom", normal: new THREE.Vector3(0, -1, 0) },
];

// The layer that is turning right now, or null. While it is set, the
// player cannot start another twist or place a shape.
let activeTwist = null;

/** Round a vector to the nearest axis direction, e.g. (0.98, 0.1, 0) -> (1, 0, 0). */
function snapToAxis(vector) {
  const abs = [Math.abs(vector.x), Math.abs(vector.y), Math.abs(vector.z)];
  const biggest = abs.indexOf(Math.max(...abs));
  const snapped = new THREE.Vector3();
  snapped.setComponent(biggest, Math.sign(vector.getComponent(biggest)));
  return snapped;
}

/** A sticker's outward direction in world space, snapped to an axis. */
function stickerNormal(sticker) {
  const normal = new THREE.Vector3(0, 0, 1);
  normal.applyQuaternion(sticker.getWorldQuaternion(new THREE.Quaternion()));
  return snapToAxis(normal);
}

/** Where a world-space point lands on the screen, in CSS pixels. */
function worldToScreen(point) {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = point.clone().project(camera);
  return new THREE.Vector2(
    (ndc.x * 0.5 + 0.5) * rect.width + rect.left,
    (-ndc.y * 0.5 + 0.5) * rect.height + rect.top,
  );
}

/**
 * Work out the twist for a drag that started on `sticker`.
 * Returns { axis, layer, cubies } or null if the drag is unclear.
 *  - normal: the way the grabbed face points.
 *  - dragDir: the in-face axis the finger moved along (with a sign).
 *  - axis = normal x dragDir: turning around it slides the grabbed square
 *    along dragDir. The right-hand rule gives the direction for +90 degrees.
 */
function computeTwist(cubie, normal, dragX, dragY) {
  const drag = new THREE.Vector2(dragX, dragY);
  const origin = worldToScreen(cubie.getWorldPosition(new THREE.Vector3()));

  // The two axes lying in the face's plane are the candidates.
  let best = null;
  for (const axisName of ["x", "y", "z"]) {
    const candidate = new THREE.Vector3();
    candidate.setComponent("xyz".indexOf(axisName), 1);
    if (Math.abs(candidate.dot(normal)) > 0.5) continue; // skip the normal itself
    const tip = worldToScreen(cubie.position.clone().addScaledVector(candidate, 0.5));
    const screenDir = tip.sub(origin);
    if (screenDir.length() < 1e-3) continue; // axis pointing at the camera
    const alignment = screenDir.normalize().dot(drag.clone().normalize());
    if (best === null || Math.abs(alignment) > Math.abs(best.alignment)) {
      best = { candidate, alignment };
    }
  }
  if (best === null) return null;

  const dragDir = best.candidate.clone().multiplyScalar(Math.sign(best.alignment));
  const axis = new THREE.Vector3().crossVectors(normal, dragDir); // already unit length
  // The layer is every cubie at the same position along the turning axis.
  const layerValue = Math.round(cubie.position.dot(axis) / SPACING);
  const cubies = cubieMeshes.filter(
    (child) => Math.round(child.position.dot(axis) / SPACING) === layerValue,
  );
  return { axis, cubies };
}

/** Start turning a layer 90 degrees. The turn ends in finishTwist. */
function startTwist(axis, cubies) {
  // A temporary pivot at the cube's center: attach() keeps each cubie where it
  // is, but makes it follow the pivot's rotation from now on.
  const pivot = new THREE.Group();
  cubeGroup.add(pivot);
  for (const cubie of cubies) pivot.attach(cubie);
  activeTwist = { pivot, axis, cubies, startTime: performance.now() };
  renderer.domElement.style.cursor = "default";
}

/** Advance the running twist; called every frame. */
function updateTwist(now) {
  if (activeTwist === null) return;
  const progress = Math.min(1, (now - activeTwist.startTime) / TWIST_DURATION);
  // Ease in and out (smoothstep) so the turn starts and stops gently.
  const eased = progress * progress * (3 - 2 * progress);
  activeTwist.pivot.quaternion.setFromAxisAngle(activeTwist.axis, eased * Math.PI / 2);
  if (progress >= 1) finishTwist();
}

/** Snap a quaternion to the nearest exact multiple of 90 degrees. */
function snapQuaternion(quaternion) {
  const matrix = new THREE.Matrix4().makeRotationFromQuaternion(quaternion);
  // A 90-degree-multiple rotation matrix only contains 0, 1 and -1.
  matrix.elements = matrix.elements.map((value) => Math.round(value));
  quaternion.setFromRotationMatrix(matrix);
}

/**
 * Bake the turn: put the cubies back in cubeGroup, snap them to the exact
 * grid so tiny float errors never pile up, then refresh the stickers.
 */
function finishTwist() {
  const { pivot, axis, cubies } = activeTwist;
  pivot.quaternion.setFromAxisAngle(axis, Math.PI / 2);
  pivot.updateMatrixWorld(true);
  for (const cubie of cubies) {
    cubeGroup.attach(cubie);
    cubie.position.set(
      Math.round(cubie.position.x / SPACING) * SPACING,
      Math.round(cubie.position.y / SPACING) * SPACING,
      Math.round(cubie.position.z / SPACING) * SPACING,
    );
    snapQuaternion(cubie.quaternion);
  }
  cubeGroup.remove(pivot);
  activeTwist = null;

  refreshStickers();
  // A twist spends the whole turn.
  endTurn();
}

/**
 * After a twist every moved sticker has a new face/row/col. Rebuild them from
 * where each sticker really is. owner and shape stay untouched, so marks and
 * shapes ride along with their stickers.
 */
function refreshStickers() {
  cubeGroup.updateMatrixWorld(true);
  for (const sticker of stickers) {
    const cubie = sticker.parent;
    const normal = stickerNormal(sticker);
    const entry = FACE_NORMALS.find((f) => f.normal.equals(normal));
    const i = Math.round(cubie.position.x / SPACING);
    const j = Math.round(cubie.position.y / SPACING);
    const k = Math.round(cubie.position.z / SPACING);
    const { row, col } = faceRowCol(entry.face, i, j, k);
    sticker.userData.face = entry.face;
    sticker.userData.row = row;
    sticker.userData.col = col;
  }
  // Face shading depends on the face, so repaint everything.
  hoveredSticker = null;
  for (const sticker of stickers) paintSticker(sticker, false);
}

// --- Pointer gestures -------------------------------------------------------
// Left button (or one finger) on the cube:
//   move less than TWIST_THRESHOLD, then release -> a click (place a shape)
//   move farther -> a twist (once).
// Left-drag on empty space does nothing. Right-drag (or two fingers) looks
// around, handled by OrbitControls. We listen on the canvas and capture the
// pointer for the whole left-drag so the twist still gets move/up events
// even if the cursor leaves the canvas (and so OrbitControls cannot steal
// the gesture).

let gesture = null;

/**
 * What is under the pointer on the cube? Prefer a sticker (needed to place
 * a shape); fall back to a cubie body so a drag that starts on a black
 * edge can still twist.
 */
function hitOnCube(event) {
  pointerToNdc(event);
  raycaster.setFromCamera(pointerNdc, camera);

  const stickerHits = raycaster.intersectObjects(stickers, true);
  for (const hit of stickerHits) {
    const sticker = stickerFromObject(hit.object);
    if (sticker) {
      return { sticker, cubie: sticker.parent, normal: stickerNormal(sticker) };
    }
  }

  const bodyHits = raycaster.intersectObjects(cubieMeshes, false);
  if (bodyHits.length === 0) return null;
  const cubie = bodyHits[0].object;
  let normal;
  if (bodyHits[0].face) {
    normal = snapToAxis(
      bodyHits[0].face.normal.clone().transformDirection(cubie.matrixWorld),
    );
  } else {
    const worldPos = cubie.getWorldPosition(new THREE.Vector3());
    normal = snapToAxis(bodyHits[0].point.clone().sub(worldPos));
  }
  const sticker =
    cubie.children.find(
      (child) => stickers.includes(child) && stickerNormal(child).equals(normal),
    ) || null;
  return { sticker, cubie, normal };
}

function releaseGesturePointer(pointerId) {
  if (renderer.domElement.hasPointerCapture(pointerId)) {
    renderer.domElement.releasePointerCapture(pointerId);
  }
}

function endGesture() {
  if (gesture !== null) {
    releaseGesturePointer(gesture.pointerId);
    gesture = null;
  }
}

renderer.domElement.addEventListener("pointerdown", (event) => {
  // A second finger should cancel a pending (not-yet-fired) twist so
  // OrbitControls can take over with two-finger orbit/zoom.
  if (event.pointerType === "touch" && event.isPrimary === false) {
    if (gesture !== null && gesture.twisted === false) endGesture();
    return;
  }
  // Only the primary button (left mouse or one finger) starts a twist/place.
  if (event.button !== 0) return;
  if (activeTwist !== null) return;

  const hit = hitOnCube(event);
  if (!hit) return; // empty space: left-drag does nothing

  renderer.domElement.setPointerCapture(event.pointerId);
  gesture = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    sticker: hit.sticker,
    cubie: hit.cubie,
    normal: hit.normal,
    twisted: false,
  };
});

renderer.domElement.addEventListener("pointermove", (event) => {
  if (gesture !== null && event.pointerId === gesture.pointerId) {
    if (gesture.twisted || activeTwist !== null) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (Math.hypot(dx, dy) < TWIST_THRESHOLD) return;

    gesture.twisted = true;
    const twist = computeTwist(gesture.cubie, gesture.normal, dx, dy);
    if (twist) startTwist(twist.axis, twist.cubies);
    return;
  }

  // Hover tint only while idle (not mid-gesture or mid-twist).
  if (gesture !== null || activeTwist !== null) return;
  setHovered(stickerAtPointer(event));
});

renderer.domElement.addEventListener("pointerup", (event) => {
  if (gesture === null || event.pointerId !== gesture.pointerId) return;
  const { sticker, twisted } = gesture;
  endGesture();

  // A drag (even one that could not be turned into a twist) is never a click.
  if (twisted) return;
  // No input while a layer is turning, and nothing to place without a card.
  if (activeTwist !== null || selectedShapeId === null) return;
  // Occupied squares (or a press that only hit a cubie body) cannot be placed on.
  if (!sticker || sticker.userData.owner !== null) return;

  placeShape(sticker, selectedShapeId, currentPlayer);
  endTurn();
});

renderer.domElement.addEventListener("pointercancel", (event) => {
  if (gesture !== null && event.pointerId === gesture.pointerId) endGesture();
});

renderer.domElement.addEventListener("pointerleave", () => {
  if (gesture !== null) return;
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

  updateTwist(performance.now());
  controls.update();
  composer.render();
}

animate();
