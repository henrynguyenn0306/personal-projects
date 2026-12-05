// Tic Tac Toe ^2 — v0.1 step 1
// A 3x3x3 Rubik's-style cube you can spin and zoom. No clicking or game rules yet.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// --- Sizes (world units) ----------------------------------------------------
const CUBIE_SIZE = 1; // each small cube is 1 x 1 x 1
const GAP = 0.08; // air between cubies, so the cube looks like a Rubik's cube
const SPACING = CUBIE_SIZE + GAP;
const STICKER_SIZE = 0.84; // a little smaller than the cubie, so a dark border shows
const STICKER_THICKNESS = 0.03;
// Sit the sticker just outside the cubie face so it does not z-fight (flicker).
const STICKER_OFFSET = CUBIE_SIZE / 2 + STICKER_THICKNESS / 2 + 0.001;

// Standard Rubik's colors. White is opposite yellow, red opposite orange,
// blue opposite green.
const FACE_COLORS = {
  top: 0xffffff,
  bottom: 0xffd500,
  front: 0x009e60,
  back: 0x0051ba,
  right: 0xc41e3a,
  left: 0xff5800,
};

// Dark plastic for the cubie bodies (the parts you see in the gaps and borders).
const PLASTIC_COLOR = 0x16161c;

// --- Scene, camera, renderer ------------------------------------------------
// The scene is the "world" that holds every 3D object.
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0e14);

// The camera is the player's eye. A perspective camera looks more natural in 3D.
const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  100,
);
// Start at a 3/4 view so you can see three faces at once.
camera.position.set(4.2, 3.2, 5.0);

// The renderer draws the scene onto a <canvas> in the page.
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

// --- Lights -----------------------------------------------------------------
// MeshStandardMaterial needs lights. We use a few so every face stays readable.
const hemi = new THREE.HemisphereLight(0xdde4ff, 0x2a2a32, 0.85);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
keyLight.position.set(5, 8, 6);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xbfd0ff, 0.4);
fillLight.position.set(-6, 3, -4);
scene.add(fillLight);

// --- Controls ---------------------------------------------------------------
// OrbitControls: drag to spin around the cube, scroll to zoom. Panning is off
// so the cube stays in the center of the screen.
const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
controls.enableDamping = true; // a little smoothness after you let go
controls.dampingFactor = 0.08;
controls.minDistance = 4;
controls.maxDistance = 16;
controls.target.set(0, 0, 0);
controls.update();

// --- Build the cube ---------------------------------------------------------
// One group holds all 27 cubies and 54 stickers, so we can move the whole cube
// later if we need to.
const cubeGroup = new THREE.Group();
scene.add(cubeGroup);

const cubieGeometry = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
const cubieMaterial = new THREE.MeshStandardMaterial({
  color: PLASTIC_COLOR,
  roughness: 0.7,
  metalness: 0.05,
});

const stickerGeometry = new THREE.BoxGeometry(
  STICKER_SIZE,
  STICKER_SIZE,
  STICKER_THICKNESS,
);
const stickerMaterials = {};
for (const [face, color] of Object.entries(FACE_COLORS)) {
  stickerMaterials[face] = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.35,
    metalness: 0.05,
  });
}

// A cubie sits at (i, j, k) where each axis is -1, 0, or 1.
// i = left/right (x), j = down/up (y), k = back/front (z).
for (let i = -1; i <= 1; i++) {
  for (let j = -1; j <= 1; j++) {
    for (let k = -1; k <= 1; k++) {
      const cubie = new THREE.Mesh(cubieGeometry, cubieMaterial);
      cubie.position.set(i * SPACING, j * SPACING, k * SPACING);
      cubeGroup.add(cubie);

      // Only the outer faces get stickers. The inner sides stay bare plastic.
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
 * Add a colored sticker on one outer face of a cubie.
 * Each sticker stores { face, row, col } in userData so we can find it later
 * when we add clicking.
 *
 * row and col are 0, 1, 2 as you look at that face from outside the cube:
 *   row 0 is the top of the face, col 0 is the left of the face.
 */
function addSticker(cubie, face, i, j, k) {
  const sticker = new THREE.Mesh(stickerGeometry, stickerMaterials[face]);
  const { row, col } = faceRowCol(face, i, j, k);
  sticker.userData = { face, row, col };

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

  // Keep the sticker parented to its cubie so they move together later.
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
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener("resize", onResize);

// --- Animation loop ---------------------------------------------------------
// This function runs every frame: update the controls, then draw the scene.
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

animate();
