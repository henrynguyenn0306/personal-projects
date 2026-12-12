// Tic Tac Toe ^2 — v0.1
// A flat-cartoon Rubik's cube with two players, a shape card, and placing.
// You can place shapes or twist a layer; no win check yet.
// The cube is unlit: colors are painted on, not lit.

import * as THREE from "three";
import { decodeKnightMesh, KNIGHT_EYES } from "./knight-mesh.js";

// --- Sizes (world units) ----------------------------------------------------
const CUBIE_SIZE = 1;
// No air between cubies: they sit flush and read as one solid block.
const SPACING = CUBIE_SIZE;
// Each cubie is a solid black box that fills its grid cell, with a flat square
// sticker on each outer face. All the black lines are the same width, GAP:
// between neighboring stickers AND around the outer edge of the cube. On a
// 3x3 row: 3 stickers + 2 inner gaps + 2 outer borders = 3 cells, so
// STICKER_SIZE = (3 - 4 * GAP) / 3. The stickers are then 1 - GAP/3 apart
// (not 1), so each sticker is nudged toward the middle of its face by GAP/3
// per grid step (see addSticker).
const GAP = 0.14;
const STICKER_SIZE = (3 * CUBIE_SIZE - 4 * GAP) / 3;
const STICKER_NUDGE = GAP / 3;
// Sit the sticker well outside the cubie face so it never z-fights (flickers),
// even on a low-precision depth buffer.
const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.02;

// Flat cream for empty squares. Material.color tints the white fill of
// the sticker texture; the black outline in the texture stays black.
const CREAM_COLOR = new THREE.Color(0xf3e4c4);
// Flat black cube body, also the grid between stickers.
const BODY_COLOR = new THREE.Color(0x141414);
// Bright, readable player colors: player 1 red, player 2 blue.
const PLAYER_COLORS = [new THREE.Color(0xe8264a), new THREE.Color(0x1fb3d9)];
const PLAYER_COLOR_CSS = ["#e8264a", "#1fb3d9"];
const PLAYER_RIM_CSS = ["#141414", "#141414"]; // tokens keep a black outline
const PLAYER_RIM_COLORS = [BODY_COLOR, BODY_COLOR];
// Neutral shapes (the Neutral tag) use this mid grey everywhere they appear
// instead of the player color, so they stand out on red, blue, and Monochrome.
const NEUTRAL_COLOR_CSS = "#8a8a8a";
const NEUTRAL_COLOR = new THREE.Color(0x8a8a8a);
// The Bomb is Neutral too, but dark steel / charcoal so it reads as a bomb.
const BOMB_COLOR = new THREE.Color(0x4a4e59);
const BOMB_COLOR_CSS = "#4a4e59";
// Where both players' paint overlaps: the average of red and blue (purple).
// Mixed in plain sRGB (the hex values as you see them), not in linear light.
function mixCss(cssA, cssB, t) {
  const ch = (css, i) => parseInt(css.slice(1 + i * 2, 3 + i * 2), 16);
  let out = "#";
  for (let i = 0; i < 3; i++) out += Math.round(ch(cssA, i) + (ch(cssB, i) - ch(cssA, i)) * t).toString(16).padStart(2, "0");
  return out;
}
let MIX_CSS = mixCss(PLAYER_COLOR_CSS[0], PLAYER_COLOR_CSS[1], 0.5);
// Rubik's cube colors, same layout as a real cube (white/yellow, red/orange and
// blue/green are opposite pairs) but muted: a little gray and a little dim, so
// the bright red and blue shapes and paint stand out on every face. The color
// belongs to the sticker, so it travels with twists.
const FACE_COLORS = {
  front: 0x8ab394, // green
  back: 0x8aa0bd, // blue
  right: 0xc58c91, // red
  left: 0xd1a07c, // orange
  top: 0xd8d8d2, // white
  bottom: 0xd8cc8a, // yellow
};
// Slight flat shade per face so the cube still reads as 3D, with no lights.
// (The Rubik table; the Classic style has its own, see CUBE_STYLES.)
const FACE_SHADE = {
  front: 1.0,
  back: 0.9,
  right: 0.93,
  left: 0.88,
  top: 1.06,
  bottom: 0.84,
};

// Cube color styles (chosen on the Setup screen):
//  - rubik: the muted per-face colors above.
//  - classic: pale tan squares like the board in Tic-Tac-What?, with faint
//    hand-drawn horizontal board lines drawn in code.
//  - mono: every face one neutral grey, same muted feel and face shading.
// Each sticker keeps `homeFace` (the face it started on), so its color travels
// with twists in every style.
// Classic: the pale tan of the Tic-Tac-What? board (#d9b78f), one tone for every
// face; the per-face shade below keeps the three visible sides apart.
const WOOD_COLORS = {
  front: 0xd9b78f,
  back: 0xd9b78f,
  right: 0xd9b78f,
  left: 0xd9b78f,
  top: 0xd9b78f,
  bottom: 0xd9b78f,
};
const CUBE_STYLES = {
  rubik: { home: (face) => FACE_COLORS[face], shade: FACE_SHADE },
  classic: {
    home: (face) => WOOD_COLORS[face],
    shade: { front: 1.0, back: 0.95, right: 0.97, left: 0.94, top: 1.0, bottom: 0.92 },
    wood: true,
  },
  mono: { home: () => 0xbcbcbc, shade: FACE_SHADE },
};
let cubeStyle = "rubik";
// Pixels the pointer must travel from a sticker before it counts as a twist
// drag (less than this is a click). A bit higher so a short flick is ignored.
const TWIST_THRESHOLD = 15;
// How many times stiffer the drag is versus "90° per one cell on screen".
// About 1.8× the pixels per 90°, so a fast short flick stays well under 60°.
const TWIST_STIFFNESS = 2.8; // higher = the layer follows the drag more slowly
// Finish the twist only if the angle at release is at least this (60°).
// Flick speed is ignored; only the angle counts.
const TWIST_COMMIT_ANGLE = Math.PI / 3;
const SETTLE_DURATION = 150; // milliseconds to finish (or undo) a twist after release
const GHOST_OPACITY = 0.4; // see-through preview of the selected shape

// Trackpad / wheel tuning (see the wheel handler for how these are used).
// Sensitivity slider: scales both the layer twist and the look-around.
// 1x is the default (already lower than before); the slider goes 0.25x to 2x.
const SENSITIVITY_MIN = 0.25;
const SENSITIVITY_MAX = 2;
const SENSITIVITY_KEY = "tictactoe2-sensitivity";
let sensitivity = 1;
try {
  const saved = parseFloat(localStorage.getItem(SENSITIVITY_KEY));
  if (Number.isFinite(saved)) {
    sensitivity = Math.min(SENSITIVITY_MAX, Math.max(SENSITIVITY_MIN, saved));
  }
} catch (error) {
  // Storage can be blocked (private mode); the default is fine.
}
const WHEEL_ORBIT_MAX_PX = 40; // biggest wheel step we orbit by (a mouse notch is ~100)
const PINCH_ZOOM_PER_PX = 0.01; // pinch: zoom factor is exp(deltaY * this)
const PINCH_MAX_PX = 50; // biggest pinch step we zoom by
const LOOK_MIN_DISTANCE = 3.6;
const LOOK_MAX_DISTANCE = 16;

// 2.5D token size: a short, chunky piece standing just off the sticker.
const SHAPE_FOOTPRINT = 0.54; // overall width of a plus/cross/disc
const SHAPE_DEPTH = 0.14;
const SHAPE_LIFT = 0.036; // gap between the sticker and the token's back
const SHAPE_OUTLINE = 0.026; // black cartoon outline thickness

let offerCount = 3; // offer cards per turn (Setup: 1 to the number of allowed shapes)
const blockedShapes = new Set(); // shapes the Shape list has blocked
const SHAPE_IDS = ["circle", "plus", "cross", "triangle", "square", "horse", "bomb"];

// How likely a shape is to be dealt compared with a normal one. Shapes with the
// Rare tag are dealt less often.
const RARE_DEAL_WEIGHT = 0.4;

// Every shape in the game is described here. To add a new shape later, put
// its info in SHAPES — the card row builds itself from the offered set.
const SHAPES = {
  circle: {
    id: "circle",
    name: "Circle",
    tags: ["Tough"],
    ability: "Can survive one hit",
    hp: 2,
  },
  plus: {
    id: "plus",
    name: "Plus",
    tags: ["Attacker"],
    ability: "Attacks 4 cardinal squares",
    hp: 1,
  },
  cross: {
    id: "cross",
    name: "Cross",
    tags: ["Attacker"],
    ability: "Attacks 4 diagonal squares",
    hp: 1,
  },
  triangle: {
    id: "triangle",
    name: "Triangle",
    tags: ["Attacker", "Rotate"],
    ability: "Attacks 2 squares straight forward, then rotates",
    hp: 1,
  },
  square: {
    id: "square",
    name: "Square",
    tags: ["Neutral", "Supportive"],
    ability: "Protects the shape inside it.",
    hp: 1,
  },
  horse: {
    id: "horse",
    name: "Horse",
    tags: ["Rare"],
    ability: "Can use your turn to jump in an L shape, or onto a 1-HP opponent shape to destroy it",
    hp: 1,
  },
  bomb: {
    id: "bomb",
    name: "Bomb",
    tags: ["Neutral"],
    ability:
      "Click on it to arm and explode on your next turn, destroying all adjacent shapes. But only destroy on 4 cardinal squares when got attacked",
    hp: 1,
  },
};

/** How likely `shapeId` is to be dealt: Rare shapes are less likely than normal ones. */
function dealWeightOf(shapeId) {
  return (SHAPES[shapeId]?.tags || []).includes("Rare") ? RARE_DEAL_WEIGHT : 1;
}

// --- Horse: a chess Knight --------------------------------------------------------
// Side profile of the Knight, facing LEFT (-x), y up. The x range is about
// -0.57..0.32 and the y range 0..1.13. Each point is [x, y, sharp]: a sharp
// point is a real corner (ear tips, nose, chin); the others are smoothed with
// a Catmull-Rom curve. The flat card icon and the 3D Horse both use this.
const KNIGHT_CTRL = [
  [-0.3, 0.0, 1], // front bottom corner
  [0.32, 0.0, 1], // back bottom corner
  [0.31, 0.14, 0],
  [0.27, 0.34, 0],
  [0.24, 0.54, 0],
  [0.2, 0.72, 0],
  [0.12, 0.87, 0], // back of the neck rising to the head (the mane side)
  [0.07, 0.95, 1], // back ear base
  [0.1, 1.06, 0],
  [0.09, 1.11, 0], // back ear tip (rounded)
  [0.05, 1.09, 0],
  [-0.01, 1.0, 1], // between the ears
  [-0.05, 1.08, 0],
  [-0.09, 1.11, 0], // front ear tip (rounded)
  [-0.12, 1.05, 0],
  [-0.15, 0.96, 1], // front ear base
  [-0.26, 0.9, 0], // forehead
  [-0.37, 0.8, 0], // bridge of the nose
  [-0.5, 0.66, 0],
  [-0.57, 0.58, 1], // nose tip
  [-0.55, 0.49, 0], // lip
  [-0.45, 0.45, 1], // mouth corner / chin
  [-0.33, 0.5, 0], // jaw
  [-0.2, 0.52, 0],
  [-0.1, 0.44, 0], // throat
  [-0.1, 0.32, 0], // neck front (slim)
  [-0.2, 0.2, 0], // chest swell
  [-0.28, 0.08, 0],
];
const KNIGHT_EYE = [-0.2, 0.78]; // where the eye sits on the profile

/** The Knight profile as a closed list of [x, y] points (`samples` per control segment). */
function knightOutline(samples = 6) {
  const n = KNIGHT_CTRL.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = KNIGHT_CTRL[i];
    const b = KNIGHT_CTRL[(i + 1) % n];
    const p0 = a[2] ? a : KNIGHT_CTRL[(i + n - 1) % n];
    const p3 = b[2] ? b : KNIGHT_CTRL[(i + 2) % n];
    for (let s = 0; s < samples; s++) {
      const t = s / samples;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push(
        [0, 1].map(
          (k) =>
            0.5 *
            (2 * a[k] +
              (-p0[k] + b[k]) * t +
              (2 * p0[k] - 5 * a[k] + 4 * b[k] - p3[k]) * t2 +
              (-p0[k] + 3 * a[k] - 3 * b[k] + p3[k]) * t3),
        ),
      );
    }
  }
  return out;
}

/** Does this shape attack the opponent after their turn? (the Attacker tag) */
function isAttackerShape(shapeId) {
  return (SHAPES[shapeId]?.tags || []).includes("Attacker");
}

/** Can the player turn this shape before placing it? (the Rotate tag) */
function isRotatableShape(shapeId) {
  return (SHAPES[shapeId]?.tags || []).includes("Rotate");
}

/** Does this shape skip own-square paint and electric rows? (the Neutral tag) */
function isNeutralShape(shapeId) {
  return (SHAPES[shapeId]?.tags || []).includes("Neutral");
}

/** Fill color for a token or 2D icon: mid grey for Neutral, else the player color. */
function tokenColorFor(shapeId, player) {
  if (shapeId === "bomb") return BOMB_COLOR.clone(); // dark steel, not the mid grey
  if (isNeutralShape(shapeId)) return NEUTRAL_COLOR.clone();
  return PLAYER_COLORS[player === 0 || player === 1 ? player : 0].clone();
}

function tokenColorCssFor(shapeId, player) {
  if (shapeId === "bomb") return BOMB_COLOR_CSS;
  if (isNeutralShape(shapeId)) return NEUTRAL_COLOR_CSS;
  return PLAYER_COLOR_CSS[player === 0 || player === 1 ? player : 0];
}

/** A square is taken once a shape sits on it, even a Neutral with no owner. */
function isOccupied(sticker) {
  return !!(sticker && sticker.userData.shape);
}

/**
 * Can `shapeId` be placed on `sticker`? Normal shapes need a square with no
 * shape on it; a square that only has a Square shield is fine, and the shape
 * goes inside the shield. The Square shield goes on any square that does not
 * have a shield yet, empty or with a shape (at most one shield per square).
 */
function canPlaceShapeOn(sticker, shapeId) {
  if (!sticker) return false;
  if (shapeId === "square") return !sticker.userData.shield;
  return !isOccupied(sticker);
}

/**
 * Neutral shapes belong to no player, so any attacker's range can hit them.
 * Other shapes are only hit by the opponent.
 */
function isHittableBy(sticker, attackerPlayer) {
  // An empty Square shield (no shape inside) is neutral, so any attacker can hit it.
  if (sticker && !isOccupied(sticker) && sticker.userData.shield) return true;
  if (!isOccupied(sticker) || sticker.userData.hp <= 0) return false;
  if (isNeutralShape(sticker.userData.shape)) return true;
  return sticker.userData.owner === 1 - attackerPlayer;
}

// Tag names become small icons (with a tooltip of the tag name).
const TAG_ICONS = {
  Tough:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(1.4 -0.56)"><path fill="currentColor" d="M12 20.6S4.4 15.8 2.4 11.6C1 8.8 2.2 5.2 5.6 4.6c2-.4 3.7.7 5 2.4 1.3-1.7 3-2.8 5-2.4 3.4.6 4.6 4.2 3.2 7-2 4.2-9.6 9-9.6 9z"/></g></svg>',
  Attacker:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(0 0.5)"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="2.4" d="M3.6 3.6 15.4 15.4"/><path stroke-width="2" d="M13.4 17.6 17.6 13.4"/><path stroke-width="2.4" d="M16.6 16.6 19.4 19.4"/><path stroke-width="2.4" d="M20.4 3.6 8.6 15.4"/><path stroke-width="2" d="M10.6 17.6 6.4 13.4"/><path stroke-width="2.4" d="M7.4 16.6 4.6 19.4"/></g></g></svg>',
  Rare:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(0 0.4)"><path fill="currentColor" d="M12 2.4 14.6 9l6.8.6-5.2 4.5 1.6 6.7L12 17.2 6.2 20.8l1.6-6.7-5.2-4.5L9.4 9 12 2.4z"/></g></svg>',
  Neutral:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.4 6.4 17.6 17.6"/></svg>',
  Slow:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(0 1.1)"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M7 3.4h10v2.4c0 2.2-2.2 3.8-5 5.1 2.8 1.3 5 2.9 5 5.1v2.4H7v-2.4c0-2.2 2.2-3.8 5-5.1-2.8-1.3-5-2.9-5-5.1V3.4z"/></g></svg>',
  Rotate:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(-0.1 0.22)"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M19.4 12a7.4 7.4 0 1 1-2.3-5.4"/><path fill="currentColor" d="M17.1 3.2 20.6 8l-5.3-.2 1.8-4.6z"/></g></svg>',
  Supportive:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(-1.12 1.02)"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M18 2.2v6M15 5.2h6"/><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M7.8 11.2V7.6a1.3 1.3 0 0 1 2.6 0v3.6m0-.4V6.8a1.3 1.3 0 0 1 2.6 0V11m0-.2V7.8a1.3 1.3 0 0 1 2.6 0V12m0 0v-1.2a1.2 1.2 0 0 1 2.3.5V14c0 3-2.2 5.6-6.4 5.8-3.1.2-6.3-1.5-6.3-5v-5a1.4 1.4 0 0 1 2.8 0v3.4"/></g></svg>',
};

/**
 * Tint a cream (or already-tinted) cell by this face's flat shade, so the
 * three visible faces of the cube don't all look the same value.
 */
function shadeForFace(color, face, style = cubeStyle) {
  const shaded = color.clone();
  const shade = CUBE_STYLES[style].shade[face] ?? 1;
  shaded.r = Math.min(1, shaded.r * shade);
  shaded.g = Math.min(1, shaded.g * shade);
  shaded.b = Math.min(1, shaded.b * shade);
  return shaded;
}

/**
 * The sticker's own Rubik's color (it stays with the sticker through twists),
 * shaded by the face it is on now. Marks for shapes and ranges swap the
 * sticker's texture instead (see paintSticker).
 */
function cellColorFor(sticker) {
  return shadeForFace(sticker.userData.home.clone(), sticker.userData.face, styleOfSticker(sticker));
}

/** The title/setup showcase cube is always Rubik; the game cube follows the chosen style. */
function styleOfSticker(sticker) {
  return sticker.userData.menu ? "rubik" : cubeStyle;
}

/** A darker, flat side-tint of a player color (no lighting). */
function sideColorFor(color) {
  const side = color.clone();
  side.multiplyScalar(0.55);
  return side;
}

/** Build a tag icon with a tooltip of the tag name. */
// The tag descriptions, word for word from the game plan ("Tags represent").
const TAG_TEXT = {
  Rare: "Rarer to appear for you to use",
  Neutral: "Won\u2019t mark its square for you",
  Tough: "Can tank more than 1 hit",
  Attacker: "Attack the Opponent\u2019s shapes after the Opponent\u2019s turn finished",
  Slow: "Ability activates on the second turn",
  Rotate: "Can rotate the shape to change its direction facing before placing",
  Supportive: "Support your other shapes",
};

function tagIconElement(tagName) {
  const wrap = document.createElement("span");
  wrap.className = "tag-icon";
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label", tagName);
  wrap.innerHTML = TAG_ICONS[tagName] || "";
  return wrap;
}

/**
 * A tag shown as just its icon in a small round chip (no name text). Hovering
 * it shows the tag's name (see the tag tooltip below).
 */
function tagChipElement(tagName) {
  const chip = document.createElement("span");
  chip.className = "tag-chip";
  chip.dataset.tag = tagName;
  chip.appendChild(tagIconElement(tagName));
  return chip;
}

function tagChipRow(shape) {
  const row = document.createElement("span");
  row.className = "tag-chip-row";
  for (const tagName of shape.tags) row.appendChild(tagChipElement(tagName));
  return row;
}

// The order the tags are explained in the info legend (Shape list window).
const TAG_LEGEND_ORDER = ["Attacker", "Tough", "Neutral", "Rotate", "Rare", "Slow", "Supportive"];

/** The legend: each tag's icon, its name, and what it means. */
function buildTagLegend(container) {
  container.replaceChildren();
  for (const tagName of TAG_LEGEND_ORDER) {
    if (!TAG_ICONS[tagName]) continue;
    const row = document.createElement("div");
    row.className = "taglegend-row";
    row.dataset.tag = tagName;
    const icon = document.createElement("span");
    icon.className = "tag-chip";
    icon.appendChild(tagIconElement(tagName));
    const text = document.createElement("div");
    text.className = "taglegend-text";
    const name = document.createElement("b");
    name.textContent = tagName;
    const meaning = document.createElement("span");
    meaning.className = "taglegend-desc";
    meaning.textContent = TAG_TEXT[tagName] || "";
    text.append(name, meaning);
    row.append(icon, text);
    container.appendChild(row);
  }
}

// --- Tag tooltip: hovering a tag icon shows its name -------------------------
// One small floating label, shared by every tag (cards, shape list). Icons in the
// info legend are not hoverable tags (they already have the name beside them).
const tagTip = document.createElement("div");
tagTip.id = "tag-tip";
tagTip.hidden = true;
document.body.appendChild(tagTip);

function hideTagTip() {
  tagTip.hidden = true;
}

function showTagTip(el) {
  tagTip.textContent = el.dataset.tag;
  tagTip.hidden = false;
  const r = el.getBoundingClientRect();
  const w = tagTip.offsetWidth;
  const h = tagTip.offsetHeight;
  const left = Math.max(6, Math.min(window.innerWidth - w - 6, r.left + r.width / 2 - w / 2));
  let top = r.top - h - 8;
  if (top < 6) top = r.bottom + 8;
  tagTip.style.left = left + "px";
  tagTip.style.top = top + "px";
}

document.addEventListener("pointerover", (event) => {
  const el = event.target.closest ? event.target.closest(".tag-chip[data-tag]") : null;
  if (el) showTagTip(el);
  else if (!tagTip.hidden) hideTagTip();
});
document.addEventListener("pointerdown", hideTagTip, true);
window.addEventListener("blur", hideTagTip);

// Cap the sharpness so the game stays affordable on older laptops (like a 2017 MacBook).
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
 * Paint a cream-ready sticker: a plain white square with sharp corners. A thin
 * black edge keeps the rim solid black at grazing angles. Material.color tints
 * the white to the sticker's Rubik's color (shaded per face).
 */
function makeStickerTexture(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#141414";
  ctx.fillRect(0, 0, size, size);
  const edge = Math.max(2, size * 0.012);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(edge, edge, size - edge * 2, size - edge * 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  // No mipmaps: a mipmapped cream/black edge can bleed into a light halo
  // at grazing angles, which is part of why the outer rim disappeared.
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Classic squares in the style of the Tic-Tac-What? board: a flat pale tan cell
 * crossed by a few faint, slightly wobbly horizontal board lines (like the
 * plank lines behind that board), plus the same hairline black edge as the
 * plain sticker. White base, so the face color tints it. Drawn in code from a
 * fixed seed, so every run looks the same. Our own drawing, no copied art.
 */
function makeWoodTexture(seed) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  let state = seed * 7919 + 12345;
  const rnd = () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
  ctx.fillStyle = "#141414";
  ctx.fillRect(0, 0, size, size);
  const edge = Math.max(2, size * 0.012);
  ctx.save();
  ctx.beginPath();
  ctx.rect(edge, edge, size - edge * 2, size - edge * 2);
  ctx.clip();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  // Faint horizontal board lines, evenly spaced, a little wobbly like a pen line.
  const lines = 5;
  ctx.lineCap = "round";
  for (let i = 1; i <= lines; i++) {
    const y0 = (size * i) / (lines + 1) + (rnd() - 0.5) * 6;
    const amp = 1.2 + rnd() * 1.6;
    const freq = 0.004 + rnd() * 0.004;
    const phase = rnd() * Math.PI * 2;
    ctx.beginPath();
    for (let x = -4; x <= size + 4; x += 6) {
      const y = y0 + Math.sin(x * freq * 6.2832 + phase) * amp;
      if (x === -4) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = "rgba(120,92,52," + (0.16 + rnd() * 0.08).toFixed(3) + ")";
    ctx.lineWidth = 2.2 + rnd() * 1.2;
    ctx.stroke();
  }
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
const woodTextures = [0, 1, 2, 3].map((i) => makeWoodTexture(i + 1));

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
  // White glow so we can tint it with the current player's color.
  glow.addColorStop(0, "rgba(255,255,255,0.5)");
  glow.addColorStop(0.45, "rgba(255,255,255,0.2)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Jagged cartoon cracks across a token, used when a Tough shape has
 * taken hits. `stage` 1..4 adds more (and thicker) cracks. Drawn in
 * black so they read on any player color. Drawn in black so they read on
 * any player color.
 */
function makeCrackTexture(lineCss = "#141414", stage = 3) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = lineCss;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const all = [
    [40, 70, 90, 95, 130, 80, 170, 120, 210, 100],
    [60, 200, 100, 160, 140, 175, 190, 140],
    [120, 40, 135, 90, 125, 150, 155, 210],
    [30, 130, 80, 140, 70, 180],
    [200, 40, 185, 90, 220, 140, 200, 200],
  ];
  const count = Math.max(1, Math.min(all.length, stage === 1 ? 2 : stage === 2 ? 3 : stage === 3 ? 4 : 5));
  const width = stage === 1 ? 6 : stage === 2 ? 7.5 : stage === 3 ? 9 : 11;
  const cracks = all.slice(0, count);
  for (const pts of cracks) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.lineWidth = width;
    ctx.stroke();
    // A thinner fork off the main crack (from stage 2 up).
    if (stage >= 2) {
      const mid = Math.floor(pts.length / 4) * 2;
      ctx.beginPath();
      ctx.moveTo(pts[mid], pts[mid + 1]);
      ctx.lineTo(pts[mid] + 28, pts[mid + 1] - 22);
      ctx.lineTo(pts[mid] + 48, pts[mid + 1] - 10);
      ctx.lineWidth = width * 0.66;
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** A little chipped shard, as if a piece broke off the damaged token. */
function makeChipTexture(lineCss = "#141414") {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.moveTo(10, 22);
  ctx.lineTo(30, 8);
  ctx.lineTo(54, 18);
  ctx.lineTo(50, 44);
  ctx.lineTo(28, 56);
  ctx.lineTo(8, 40);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = lineCss;
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * A flat, irregular blob with a black outline (white fill so we can tint
 * it). Used as a particle, in the style of Tic-Tac-What?'s bursts.
 */
function makeBlobTexture(kind) {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (kind === 0) {
    // Round pebble.
    ctx.beginPath();
    ctx.ellipse(0, 1, 20, 18, -0.3, 0, Math.PI * 2);
  } else if (kind === 1) {
    // Lumpy blob.
    ctx.beginPath();
    ctx.moveTo(16, -8);
    ctx.quadraticCurveTo(22, 8, 10, 18);
    ctx.quadraticCurveTo(-4, 24, -18, 10);
    ctx.quadraticCurveTo(-22, -8, -8, -18);
    ctx.quadraticCurveTo(10, -22, 16, -8);
  } else if (kind === 2) {
    // Little chip / shard.
    ctx.beginPath();
    ctx.moveTo(-6, -18);
    ctx.lineTo(16, -10);
    ctx.lineTo(12, 16);
    ctx.lineTo(-16, 10);
    ctx.closePath();
  } else {
    // Small dot.
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
  }
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#141414";
  ctx.lineWidth = kind === 3 ? 5 : 6;
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

// --- Scene, camera, renderer ------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

// Deep, soft space tints in each player's color, always with white stars.
// Halo colors match the player; the glow itself stays behind the cube (see
// placeSpaceHalo). Between turns and during attacks the space fades to black.
const SPACE_NEUTRAL = {
  bg: new THREE.Color(0x000000),
  halo: new THREE.Color(0x000000),
  opacity: 0,
};
const SPACE_PLAYER = [
  { bg: new THREE.Color(0x20050a), halo: new THREE.Color(0xe8264a), opacity: 0.42 },
  { bg: new THREE.Color(0x051d23), halo: new THREE.Color(0x1fb3d9), opacity: 0.42 },
];
const spaceNow = {
  bg: SPACE_NEUTRAL.bg.clone(),
  halo: SPACE_NEUTRAL.halo.clone(),
  opacity: SPACE_NEUTRAL.opacity,
};
let spaceFade = null; // { start, duration, from, to } — backdrop fade between screens

const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.5, // a bigger near plane keeps depth precision high (no z-fighting)
  120, // far enough to see the star shell (radius 80) from any zoom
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

// We render the scene directly (no EffectComposer / bloom). A composer target
// would drop the canvas's MSAA, and even a zero-strength bloom pass can
// soften dark edges. The cube should stay flat and sharp.

// The camera always looks at the cube's center. We rotate the camera with
// a trackball (no pole lock), instead of OrbitControls, so you can tumble
// all the way over the top or under the bottom.
const lookTarget = new THREE.Vector3(0, 0, 0);
camera.lookAt(lookTarget);

// A faint bluish halo behind the cube, so it sits in the space scene
// instead of looking cut out and pasted on.
//
// The sprite is a camera-facing quad. If it sat at the origin, the far
// side of the cube would be behind it, and the additive glow would draw
// over those black rims and wash them out to a light blue. We keep it
// behind the whole cube (see placeSpaceHalo) and test depth so it never
// paints over cube pixels.
const spaceHalo = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: makeSpaceHaloTexture(64),
    color: spaceNow.halo,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    opacity: spaceNow.opacity,
    toneMapped: false,
  }),
);
spaceHalo.scale.set(10, 10, 1);
spaceHalo.renderOrder = -1;
scene.add(spaceHalo);
scene.background.copy(spaceNow.bg);

/** Paint the backdrop and the halo. `spaceNow` is the current displayed tint. */
function applySpaceColors(bg, halo, opacity) {
  spaceNow.bg.copy(bg);
  spaceNow.halo.copy(halo);
  spaceNow.opacity = opacity;
  scene.background.copy(bg);
  spaceHalo.material.color.copy(halo);
  spaceHalo.material.opacity = opacity;
}

/** Blend from one space tint to another. `progress` is 0..1. */
function lerpSpace(from, to, progress) {
  applySpaceColors(
    from.bg.clone().lerp(to.bg, progress),
    from.halo.clone().lerp(to.halo, progress),
    from.opacity + (to.opacity - from.opacity) * progress,
  );
}

/** Title and setup are plain black; only the game uses the current player's tint. */
function spaceTintForScreen(name) {
  if (name === "title" || name === "setup") return SPACE_NEUTRAL;
  return SPACE_PLAYER[currentPlayer] || SPACE_PLAYER[0];
}

/** Fade the backdrop (and halo) to `target`. Instant in tests or when ms is 0. */
function fadeSpaceTo(target, ms = 320) {
  const to = { bg: target.bg.clone(), halo: target.halo.clone(), opacity: target.opacity };
  if (typeof testMode !== "undefined" && testMode) ms = 0;
  const already =
    spaceNow.bg.equals(to.bg) && spaceNow.halo.equals(to.halo) && Math.abs(spaceNow.opacity - to.opacity) < 0.001;
  if (already) {
    spaceFade = null;
    applySpaceColors(to.bg, to.halo, to.opacity);
    return;
  }
  if (!(ms > 0)) {
    spaceFade = null;
    applySpaceColors(to.bg, to.halo, to.opacity);
    return;
  }
  spaceFade = {
    start: performance.now(),
    duration: ms,
    from: { bg: spaceNow.bg.clone(), halo: spaceNow.halo.clone(), opacity: spaceNow.opacity },
    to,
  };
}

function updateSpaceFade(now) {
  if (!spaceFade) return;
  const u = Math.min(1, (now - spaceFade.start) / spaceFade.duration);
  const e = u * u * (3 - 2 * u);
  lerpSpace(spaceFade.from, spaceFade.to, e);
  if (u >= 1) spaceFade = null;
}

function snapshotSpace() {
  return {
    bg: spaceNow.bg.clone(),
    halo: spaceNow.halo.clone(),
    opacity: spaceNow.opacity,
  };
}

/** Put the halo on the far side of the cube from the camera. */
function placeSpaceHalo() {
  const dir = camera.position.clone().sub(lookTarget);
  if (dir.lengthSq() < 1e-6) return;
  dir.normalize();
  // The cube's corners are about 2.6 units from the center; 6 units back
  // is safely behind every cubie, including a layer mid-twist.
  spaceHalo.position.copy(lookTarget).addScaledVector(dir, -6);
}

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
applySpaceColors(spaceNow.bg, spaceNow.halo, spaceNow.opacity);

// --- Look around (like rubikschess) -----------------------------------------
// This copies how https://htwins.net/rubikschess/ turns its board: two plain
// angles, no pole limit, no inertia, a fixed turn rate per pixel.
//  - Dragging sideways spins the cube about its own vertical axis (yaw).
//  - Dragging up or down tilts it about the screen's horizontal axis (pitch).
//  - The pitch is never clamped, so you can tumble over the top or under the
//    bottom and keep going; once you are upside down, sideways drags simply
//    keep spinning about the cube's vertical axis, as they do there.
//  - The horizon never rolls: the camera's right vector always stays flat.
// We move the camera instead of rotating the cube, which looks the same.
// Right-drag, two-finger trackpad drag and two-finger touch look around;
// pinch and middle-drag zoom. Left-drag is still reserved for twisting.

const LOOK_RAD_PER_PX = 0.005; // turn rate at sensitivity 1x (the same as rubikschess)
const START_EYE = new THREE.Vector3(5.9, 4.5, 7.05);

let lookAzimuth = Math.atan2(START_EYE.x, START_EYE.z); // yaw
let lookElevation = Math.asin(START_EYE.y / START_EYE.length()); // pitch, not clamped
let lookDistance = START_EYE.length();
let lookDragging = false;

const clampNumber = (value, min, max) => Math.min(max, Math.max(min, value));

/** Put the camera where (yaw, pitch, distance) say, with the up vector tilting along. */
function applyCameraPose() {
  const c = Math.cos(lookElevation);
  const s = Math.sin(lookElevation);
  camera.position.set(
    lookTarget.x + lookDistance * c * Math.sin(lookAzimuth),
    lookTarget.y + lookDistance * s,
    lookTarget.z + lookDistance * c * Math.cos(lookAzimuth),
  );
  // Up is the derivative of the position along the pitch, so it stays smooth
  // through the poles and turns upside down once the pitch passes 90 degrees.
  camera.up.set(-s * Math.sin(lookAzimuth), c, -s * Math.cos(lookAzimuth));
  camera.lookAt(lookTarget);
}

/**
 * Turn the view by radians: positive `turnRight` makes the cube's front move
 * to the right; positive `turnDown` makes the front move down.
 */
function orbitCameraBy(turnRight, turnDown) {
  lookAzimuth -= turnRight;
  lookElevation += turnDown;
  applyCameraPose();
}

/** Turn the view by a pointer movement in pixels (the cube follows the pointer). */
function lookByPixels(dx, dy) {
  const k = LOOK_RAD_PER_PX * sensitivity;
  orbitCameraBy(dx * k, dy * k);
}

/** Zoom the camera in/out by a factor (below 1 = closer), within the limits. */
function zoomCameraBy(factor) {
  lookDistance = clampNumber(lookDistance * factor, LOOK_MIN_DISTANCE, LOOK_MAX_DISTANCE);
  applyCameraPose();
}

function resetLook() {
  lookAzimuth = Math.atan2(START_EYE.x, START_EYE.z);
  lookElevation = Math.asin(START_EYE.y / START_EYE.length());
  lookDistance = START_EYE.length();
  lookDragging = false;
  applyCameraPose();
}

// --- Idle auto-spin ----------------------------------------------------------
// After 5 seconds without a real action (and nothing animating), the camera
// slowly circles the cube. Only real actions stop it and restart the 5 seconds:
//  - looking around (right-drag, two-finger scroll, pinch / ctrl+wheel, two-finger touch),
//  - choosing a shape (offer card, cancel, turning a held Triangle, placing a shape),
//  - twisting a layer (dragging a side of the cube).
// Plain mouse movement, hovering, clicking empty space and other keys do not.
const IDLE_SPIN_DELAY_MS = 5000;
// All Settings toggles now default to ON. Once per browser, clear any older
// saved on/off choices (for example Square details saved as off when it used
// to default to off), so every toggle starts ON. After that, toggling a
// setting during play is saved as usual.
const SETTINGS_DEFAULTS_VERSION_KEY = "tictactoe2-settings-defaults";
const SETTINGS_DEFAULTS_VERSION = "all-on-1";
try {
  if (localStorage.getItem(SETTINGS_DEFAULTS_VERSION_KEY) !== SETTINGS_DEFAULTS_VERSION) {
    for (const key of ["tictactoe2-idle-spin", "tictactoe2-particles", "tictactoe2-square-details"]) {
      localStorage.removeItem(key);
    }
    localStorage.setItem(SETTINGS_DEFAULTS_VERSION_KEY, SETTINGS_DEFAULTS_VERSION);
  }
} catch (error) {
  // Storage can be blocked; the defaults (all on) are fine.
}
const IDLE_SPIN_DEG_PER_SEC = 7;
const IDLE_SPIN_EASE_IN_S = 1.6; // eases in gently
const IDLE_SPIN_EASE_OUT_S = 0.2; // stops quickly on input
let lastInputAt = performance.now();
let idleSpinAmount = 0; // 0 = still, 1 = full speed
// Settings: Idle spin on/off (saved). Off = the camera never auto-spins.
const IDLE_SPIN_KEY = "tictactoe2-idle-spin";
let idleSpinEnabled = true;
try {
  idleSpinEnabled = localStorage.getItem(IDLE_SPIN_KEY) !== "off";
} catch (error) {
  // Storage can be blocked; the default (on) is fine.
}
const PARTICLES_KEY = "tictactoe2-particles";
let particlesEnabled = true;
try {
  particlesEnabled = localStorage.getItem(PARTICLES_KEY) !== "off";
} catch (error) {
  // Storage can be blocked; the default (on) is fine.
}
// Which screen is showing: "title", "setup" or "game". The menu cube has its
// own spin (see updateMenuCubeSpin); the Idle spin setting only affects the game.
let screen = "game";

function markInput() {
  lastInputAt = performance.now();
}

/**
 * Called every frame. `busy` is true while anything is moving or being dragged
 * (the spin never runs then). `acting` is true while a real action is going on
 * (twist, attack, slide, look-around drag); the 5 seconds start after it ends.
 */
function updateIdleSpin(dt, busy, acting) {
  if (acting) markInput();
  // Only the game cube uses this idle spin. The menu cube spins on its own.
  const idle =
    idleSpinEnabled &&
    !busy &&
    screen === "game" &&
    performance.now() - lastInputAt >= IDLE_SPIN_DELAY_MS;
  if (idle) idleSpinAmount = Math.min(1, idleSpinAmount + dt / IDLE_SPIN_EASE_IN_S);
  else idleSpinAmount = Math.max(0, idleSpinAmount - dt / IDLE_SPIN_EASE_OUT_S);
  if (idleSpinAmount <= 0) return;
  const eased = idleSpinAmount * idleSpinAmount * (3 - 2 * idleSpinAmount);
  lookAzimuth += (IDLE_SPIN_DEG_PER_SEC * Math.PI / 180) * eased * dt;
  applyCameraPose();
}

// Right-drag looks around, so stop the browser's context menu on the canvas.
renderer.domElement.addEventListener("contextmenu", (event) => {
  event.preventDefault();
});

// --- Trackpad and wheel -----------------------------------------------------
// On a Mac trackpad a two-finger drag arrives as wheel events WITHOUT ctrlKey,
// and a pinch arrives as wheel events WITH ctrlKey. We handle both ourselves:
//  - two-finger drag (or a plain mouse wheel): look around, at the same turn
//    rate as a mouse drag. The signs make the cube follow your fingers
//    (macOS "natural" scrolling).
//  - pinch: zoom by exp(deltaY * 0.01) per event, clamped to min/max distance.

/** Wheel deltas can be in pixels, lines or pages; turn them into pixels. */
function wheelPixels(event) {
  if (event.deltaMode === 1) return { x: event.deltaX * 16, y: event.deltaY * 16 };
  if (event.deltaMode === 2) {
    return { x: event.deltaX * window.innerHeight, y: event.deltaY * window.innerHeight };
  }
  return { x: event.deltaX, y: event.deltaY };
}

// Wheel-to-rotate: one mouse notch is one quarter turn; a trackpad has to
// travel about 60px per quarter turn, so it cannot spin wildly. Scrolling up
// turns clockwise, scrolling down counter-clockwise.
const WHEEL_ROTATE_PX = 60;
const WHEEL_NOTCH_PX = 100;
let wheelRotateAcc = 0;
let wheelRotateAt = 0;

function wheelRotateSteps(event, deltaY) {
  const now = performance.now();
  if (now - wheelRotateAt > 250) wheelRotateAcc = 0; // a new scroll starts fresh
  wheelRotateAt = now;
  if (deltaY === 0) return 0;
  // A whole notch (or a line-mode wheel event) is exactly one step.
  if (event.deltaMode !== 0 || Math.abs(deltaY) >= WHEEL_NOTCH_PX) {
    wheelRotateAcc = 0;
    return deltaY < 0 ? 1 : -1;
  }
  wheelRotateAcc += deltaY;
  if (Math.abs(wheelRotateAcc) >= WHEEL_ROTATE_PX) {
    const step = wheelRotateAcc < 0 ? 1 : -1;
    wheelRotateAcc = 0;
    return step;
  }
  return 0;
}

// Capture phase on window, so this runs first; preventDefault stops the page
// from scrolling or the browser from zooming on a pinch.
window.addEventListener(
  "wheel",
  (event) => {
    if (event.target !== renderer.domElement) return;
    event.preventDefault();
    event.stopPropagation();

    const delta = wheelPixels(event);
    markInput();
    // Plain scroll always looks around, even while a shape is held. A held
    // Triangle is turned with R or the rotate button.
    if (event.ctrlKey) {
      // Pinch: fingers apart sends a negative deltaY, which zooms in.
      const dy = clampNumber(delta.y, -PINCH_MAX_PX, PINCH_MAX_PX);
      zoomCameraBy(Math.exp(dy * PINCH_ZOOM_PER_PX));
    } else {
      // Two-finger drag: same turn rate as a mouse drag.
      const dx = clampNumber(delta.x, -WHEEL_ORBIT_MAX_PX, WHEEL_ORBIT_MAX_PX);
      const dy = clampNumber(delta.y, -WHEEL_ORBIT_MAX_PX, WHEEL_ORBIT_MAX_PX);
      // With natural scrolling, fingers moving right send a negative deltaX,
      // so negate to match the mouse: the cube follows your fingers.
      lookByPixels(-dx, -dy);
    }
  },
  { capture: true, passive: false },
);

// --- Build the cube ---------------------------------------------------------
// Every part of the cube lives in this group, so later we can spin or explode
// the whole cube by moving just cubeGroup. Stars stay outside it.
const cubeGroup = new THREE.Group();
scene.add(cubeGroup);

// A separate 3x3x3 showcase cube for the title and setup screens. The game
// cube is built fresh on Start at the origin; this one is only a backdrop.
const menuCubeGroup = new THREE.Group();
menuCubeGroup.name = "menuCube";
scene.add(menuCubeGroup);
const menuStickers = [];
const menuCubies = [];

// Electric bolts live in world space and are rebuilt after board changes.
const electricGroup = new THREE.Group();
scene.add(electricGroup);

// All 54 sticker meshes, plus the 27 cubie bodies (for a drag that starts
// on a thin black edge rather than a sticker).
const stickers = [];
const cubieMeshes = [];

const stickerTexture = makeStickerTexture(256);
// Four crack stages (1..4). Stage 3 matches the old single Circle-damage look.
const CRACK_STAGE_COUNT = 4;
const crackStageTextures = [1, 2, 3, 4].map((stage) => makeCrackTexture("#141414", stage));
const crackTextures = [crackStageTextures[2], crackStageTextures[2]]; // default = stage 3, per player slot
const chipTextures = [makeChipTexture("#141414"), makeChipTexture("#141414")];
const blobTextures = [0, 1, 2, 3].map(makeBlobTexture);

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

// --- Paint tiles -------------------------------------------------------------
// A shape marks its own square and every square it attacks: the whole sticker
// takes the mark color (red for player 1, blue for player 2, purple where both
// overlap). Own squares are the full color; range squares a slightly softer one.
/**
 * A mark: the sticker's whole face painted in one color (same size and sharp
 * corners as the sticker). Like the sticker texture it keeps a hairline of
 * black at the very edge, so the black rims stay solid at any angle.
 */
function makePaintTexture({ fill, fillAlpha = 1 }) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  const edge = Math.max(2, size * 0.012); // same hairline as the sticker texture
  ctx.fillStyle = "#141414";
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = fillAlpha;
  ctx.fillStyle = fill;
  ctx.fillRect(edge, edge, size - edge * 2, size - edge * 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

// Own squares cover the whole sticker in the solid player color. Range squares
// cover it too, in an opaque, slightly softer version of the color (22% toward
// mid gray), so they look the same on every face color but are still clearly
// red/blue/purple and far from the muted Rubik colors. Overlaps are purple
// (and a softer purple for range).
const RANGE_SOFTEN = 0.22;
const softCss = (css) => mixCss(css, "#707070", RANGE_SOFTEN);
const RANGE_CSS = [softCss(PLAYER_COLOR_CSS[0]), softCss(PLAYER_COLOR_CSS[1])];
let MIX_RANGE_CSS = softCss(MIX_CSS);
const PAINT_CSS = {
  own0: PLAYER_COLOR_CSS[0],
  own1: PLAYER_COLOR_CSS[1],
  rng0: RANGE_CSS[0],
  rng1: RANGE_CSS[1],
  mixOwn: MIX_CSS,
  mixRange: MIX_RANGE_CSS,
};
// A mark is the STICKER ITSELF recolored (its texture is swapped for a flat
// color one with the same black hairline), not a plane laid on top, so there is
// nothing underneath that could peek out at a grazing angle. One texture per
// color, shared by every sticker.
const stickerTextureCache = new Map();
function textureForCss(css) {
  let texture = stickerTextureCache.get(css);
  if (!texture) {
    texture = makePaintTexture({ fill: css });
    stickerTextureCache.set(css, texture);
  }
  return texture;
}

// --- Player colors ----------------------------------------------------------
// Everything that depends on the two player colors is derived from the two
// chosen colors here, so any pair of colors works: the marks (own, range 22%
// toward gray, overlap = the average), the preview tints, the backdrop and halo
// tints, the electric lines and the offer cards.
const DEFAULT_PLAYER_HEX = ["#e8264a", "#1fb3d9"];
const DEFAULT_BACKDROP = { "#e8264a": "#20050a", "#1fb3d9": "#051d23" }; // the original hand-picked tints
const BACKDROP_DARKNESS = 0.14; // other colors: the color, very dark

function backdropCss(hex) {
  if (DEFAULT_BACKDROP[hex]) return DEFAULT_BACKDROP[hex];
  return mixCss("#000000", hex, BACKDROP_DARKNESS);
}

function applyPalette(hex0, hex1) {
  const hexes = [hex0, hex1];
  for (let p = 0; p < 2; p++) {
    PLAYER_COLORS[p].set(hexes[p]);
    PLAYER_COLOR_CSS[p] = hexes[p];
    RANGE_CSS[p] = softCss(hexes[p]);
    PAINT_CSS["own" + p] = hexes[p];
    PAINT_CSS["rng" + p] = RANGE_CSS[p];
    SPACE_PLAYER[p].bg.set(backdropCss(hexes[p]));
    SPACE_PLAYER[p].halo.set(hexes[p]);
    PREVIEW_TINT_CSS[0][p] = mixCss(hexes[p], "#ffffff", 0.3);
    PREVIEW_TINT_CSS[1][p] = mixCss(hexes[p], "#ffffff", 0.45);
    _boltCoreMats[p].color.copy(PLAYER_COLORS[p]).lerp(new THREE.Color(0xffffff), 0.6);
    _boltGlowMats[p].color.copy(PLAYER_COLORS[p]);
  }
  document.documentElement.style.setProperty("--p1-color", hexes[0]);
  document.documentElement.style.setProperty("--p2-color", hexes[1]);
  MIX_CSS = mixCss(hexes[0], hexes[1], 0.5);
  MIX_RANGE_CSS = softCss(MIX_CSS);
  PAINT_CSS.mixOwn = MIX_CSS;
  PAINT_CSS.mixRange = MIX_RANGE_CSS;
  // Ghost tokens were built in the old colors.
  for (const token of ghostTokens.values()) if (token.parent) token.parent.remove(token);
  ghostTokens.clear();
  ghostToken = null;
  updateTurnUi();
}

/** Recolor every sticker for the current style (Rubik / Classic / Monochrome). */
function restyleStickers(list = stickers) {
  for (const sticker of list) {
    const style = CUBE_STYLES[styleOfSticker(sticker)];
    sticker.userData.home.set(style.home(sticker.userData.homeFace));
    paintSticker(sticker);
  }
}
/** Which mark a sticker shows: own / range / mixed (see PAINT_CSS), or null. */
function markKeyOf(sticker) {
  const owner = sticker.userData.owner;
  const owned = owner === 0 || owner === 1;
  // Neutral shapes belong to no player and never show own-square paint.
  // Range paint from attackers can still land on their square (as range, not own).
  const marksOwn = owned && !isNeutralShape(sticker.userData.shape);
  const range = sticker.userData.rangeFlags;
  const painted = [marksOwn && owner === 0 || !!(range && range[0]), marksOwn && owner === 1 || !!(range && range[1])];
  if (painted[0] && painted[1]) return marksOwn ? "mixOwn" : "mixRange";
  if (painted[0] || painted[1]) return (marksOwn ? "own" : "rng") + (painted[0] ? 0 : 1);
  return null;
}

// How many cubies per edge. Step 1 only plays 3; the setting is already plumbed
// through as a variable so variable sizes can come next.
let cubeSize = 3;

/**
 * Remove every cubie and sticker from a cube group. Cloned sticker materials
 * are disposed; shared textures and the body material are kept.
 */
function clearCubeGroup(group, cubies, stickerList) {
  for (const sticker of stickerList) {
    if (sticker.userData.token && sticker.userData.token.parent) {
      sticker.userData.token.parent.remove(sticker.userData.token);
    }
    removeShield(sticker);
    if (sticker.material && sticker.material !== stickerMaterial) {
      sticker.material.dispose();
    }
  }
  for (const cubie of cubies) group.remove(cubie);
  cubies.length = 0;
  stickerList.length = 0;
}

/** Fill a group with a solved, empty n x n x n cube (n is 3 for now). */
function fillCubeGroup(group, cubies, stickerList, size) {
  const n = size || 3;
  const half = (n - 1) / 2;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < n; k++) {
        const ii = i - half;
        const jj = j - half;
        const kk = k - half;
        const cubie = new THREE.Mesh(cubieGeometry, cubieMaterial);
        cubie.position.set(ii * SPACING, jj * SPACING, kk * SPACING);
        group.add(cubie);
        cubies.push(cubie);

        // Only the outer faces get stickers. Inner sides stay bare cube body.
        if (jj === half) addSticker(cubie, "top", ii, jj, kk, stickerList);
        if (jj === -half) addSticker(cubie, "bottom", ii, jj, kk, stickerList);
        if (kk === half) addSticker(cubie, "front", ii, jj, kk, stickerList);
        if (kk === -half) addSticker(cubie, "back", ii, jj, kk, stickerList);
        if (ii === half) addSticker(cubie, "right", ii, jj, kk, stickerList);
        if (ii === -half) addSticker(cubie, "left", ii, jj, kk, stickerList);
      }
    }
  }
}

/**
 * Hook for a later pass (t311u): dress the showcase cube with shapes or a
 * twist. Left empty on purpose so that work has one obvious place to go.
 */
function decorateMenuCube(_group, _stickers, _cubies) {
  // Intentionally empty for now.
}

/**
 * Build the title/setup showcase cube. Always 3x3x3, at the world origin.
 * Always Rubik (the chosen cube color only applies to the game cube).
 */
function buildMenuCube() {
  clearCubeGroup(menuCubeGroup, menuCubies, menuStickers);
  menuCubeGroup.position.set(0, 0, 0);
  menuCubeGroup.rotation.set(0, 0, 0);
  menuCubeGroup.quaternion.identity();
  menuCubeGroup.scale.set(1, 1, 1);
  fillCubeGroup(menuCubeGroup, menuCubies, menuStickers, 3);
  // A slight, fixed lean (a roll about the view axis). The cube also spins
  // slowly around the vertical axis; applyMenuCubePose keeps both together.
  applyMenuCubePose();
  // Don't restyle here: paintSticker needs previewState, which is created later.
  // applySetupVisuals() restyles the menu stickers once the page is ready.
  decorateMenuCube(menuCubeGroup, menuStickers, menuCubies);
  menuCubeGroup.visible = true;
}

const MENU_TILT = -0.17; // radians, about the view axis
const MENU_SPIN_AXIS = new THREE.Vector3(0, 1, 0);
const MENU_SPIN_DEG_PER_SEC = 7; // same calm pace as the game's idle spin
const _menuTiltAxis = START_EYE.clone().normalize();
const _menuTiltQ = new THREE.Quaternion();
const _menuSpinQ = new THREE.Quaternion();
let menuSpinAngle = 0;

/** Keep the slight tilt and apply the current spin around the vertical axis. */
function applyMenuCubePose() {
  _menuTiltQ.setFromAxisAngle(_menuTiltAxis, MENU_TILT);
  _menuSpinQ.setFromAxisAngle(MENU_SPIN_AXIS, menuSpinAngle);
  menuCubeGroup.quaternion.copy(_menuTiltQ).multiply(_menuSpinQ);
}

/**
 * The title/setup cube always turns, at a steady speed. The Idle spin setting,
 * mouse input, screen changes and the 5-second idle delay do not affect it.
 */
function updateMenuCubeSpin(dt) {
  menuSpinAngle += (MENU_SPIN_DEG_PER_SEC * Math.PI / 180) * dt;
  applyMenuCubePose();
}

/** Hide the game cube and drop its meshes so a later Start can build a fresh one. */
function disposeGameCube() {
  if (activeTwist) {
    const pivot = activeTwist.pivot;
    for (const cubie of activeTwist.cubies || []) {
      cubeGroup.attach(cubie);
    }
    if (pivot && pivot.parent) pivot.parent.remove(pivot);
    activeTwist = null;
    twistingStickers = new Set();
  }
  clearCubeGroup(cubeGroup, cubieMeshes, stickers);
  cubeGroup.position.set(0, 0, 0);
  cubeGroup.rotation.set(0, 0, 0);
  cubeGroup.quaternion.identity();
  cubeGroup.scale.set(1, 1, 1);
  cubeGroup.visible = false;
}

/**
 * Build a fresh game cube, solved and empty, at the world origin. The menu
 * cube is hidden first. cubeSize is plumbed through for a later variable size.
 */
function buildCube() {
  menuCubeGroup.visible = false;
  if (activeTwist) {
    const pivot = activeTwist.pivot;
    for (const cubie of activeTwist.cubies || []) {
      cubeGroup.attach(cubie);
    }
    if (pivot && pivot.parent) pivot.parent.remove(pivot);
    activeTwist = null;
    twistingStickers = new Set();
  }
  clearCubeGroup(cubeGroup, cubieMeshes, stickers);
  cubeGroup.position.set(0, 0, 0);
  cubeGroup.rotation.set(0, 0, 0);
  cubeGroup.quaternion.identity();
  cubeGroup.scale.set(1, 1, 1);
  fillCubeGroup(cubeGroup, cubieMeshes, stickers, cubeSize);
  cubeGroup.visible = true;
}

// The menu cube is the one you see first. The game cube is created on Start.
buildMenuCube();
cubeGroup.visible = false;

/**
 * Add a light-gray sticker on one outer face of a cubie.
 * Each sticker stores { face, row, col } in userData so we can find it later
 * when we add clicking.
 *
 * row and col are 0, 1, 2 as you look at that face from outside the cube:
 *   row 0 is the top of the face, col 0 is the left of the face.
 */
function addSticker(cubie, face, i, j, k, list = stickers) {
  // Clone the material so later we can recolor this one sticker without
  // changing all the others. They still share the same outline texture.
  const sticker = new THREE.Mesh(stickerGeometry, stickerMaterial.clone());
  const { row, col } = faceRowCol(face, i, j, k);
  sticker.userData = {
    face,
    row,
    col,
    owner: null,
    shape: null,
    hp: 0,
    token: null,
    homeFace: face,
    menu: list === menuStickers, // showcase cube stickers are always Rubik
    home: new THREE.Color(CUBE_STYLES[list === menuStickers ? "rubik" : cubeStyle].home(face)), // this sticker's own base color
  };
  list.push(sticker);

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

  // Nudge toward the middle of the face (see GAP): in-plane part of the cubie's
  // grid position, scaled. Cubies turn rigidly, so this stays correct after twists.
  const axes = { x: i, y: j, z: k };
  const normalAxis = { front: "z", back: "z", right: "x", left: "x", top: "y", bottom: "y" }[face];
  sticker.position.x -= (normalAxis === "x" ? 0 : axes.x) * STICKER_NUDGE;
  sticker.position.y -= (normalAxis === "y" ? 0 : axes.y) * STICKER_NUDGE;
  sticker.position.z -= (normalAxis === "z" ? 0 : axes.z) * STICKER_NUDGE;

  cubie.add(sticker);
  sticker.material.color.copy(shadeForFace(sticker.userData.home, face, styleOfSticker(sticker)));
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
// How far the 3D view is shifted, in CSS pixels. Positive X moves the cube
// left; positive Y moves it up. The offset is computed so the look target
// (the cube's origin) sits at the center of the current play area, and it is
// applied only on resize or a screen change — never every frame. Recenter-
// ing from the cube's AABB each frame made look-around swim, because that
// box's projected center drifts as the camera orbits.
let viewOffsetX = 0;
let viewOffsetY = 0;
const CUBE_INTRO_MS = 280;
let cubeIntro = null; // { start, duration }
const _viewCorner = new THREE.Vector3();
const _viewBox = new THREE.Box3();
const _originProj = new THREE.Vector3();

/** The cube group currently on screen (menu backdrop or the game cube). */
function visibleCubeGroup() {
  if (cubeGroup.visible && cubieMeshes.length) return cubeGroup;
  if (menuCubeGroup.visible && menuCubies.length) return menuCubeGroup;
  return cubeGroup;
}

/** The visible cube's axis-aligned box in CSS pixels (top-left origin). */
function cubeScreenRect() {
  const group = visibleCubeGroup();
  camera.updateMatrixWorld();
  group.updateWorldMatrix(true, true);
  _viewBox.setFromObject(group);
  const canvas = renderer.domElement.getBoundingClientRect();
  let top = Infinity, bot = -Infinity, left = Infinity, right = -Infinity;
  for (const x of [_viewBox.min.x, _viewBox.max.x]) {
    for (const y of [_viewBox.min.y, _viewBox.max.y]) {
      for (const z of [_viewBox.min.z, _viewBox.max.z]) {
        _viewCorner.set(x, y, z).project(camera);
        if (Math.abs(_viewCorner.z) > 1) continue;
        const sx = (_viewCorner.x * 0.5 + 0.5) * canvas.width + canvas.left;
        const sy = (-_viewCorner.y * 0.5 + 0.5) * canvas.height + canvas.top;
        if (sy < top) top = sy;
        if (sy > bot) bot = sy;
        if (sx < left) left = sx;
        if (sx > right) right = sx;
      }
    }
  }
  return { top, bot, left, right, cx: (left + right) / 2, cy: (top + bot) / 2, width: right - left, height: bot - top };
}

/** The top of the offer-row slot, with a fallback if the hand is not laid out yet. */
function handSlotTop() {
  const height = window.innerHeight;
  const hand = handEl.getBoundingClientRect();
  const reserved = 16 + Math.max(176, hand.height || 0);
  // If the hand isn't laid out yet (top is 0 or tiny), fall back to its reserved
  // slot so we never pin the cube to the very top of the window.
  return hand.top > 40 && hand.height > 0 ? hand.top : height - reserved;
}

/**
 * The on-screen rectangle the cube should sit in:
 *  - game and title: the space above the offer-row slot (step-30 placement)
 *  - setup: the region to the left of the setup panel
 */
const HAND_RESERVED = 176; // the offer row's reserved height (matches .hand min-height)
const OFFER_ICON_TOP = 58; // card icons start this far below the top of the row (meta 52 + gap 6)

/**
 * The top edge of the offer row = the top of the card icons. Taken from the
 * untransformed layout of the hand (cards slide with transforms), so it holds
 * while the cards animate.
 */
function offerRowTop() {
  const height = window.innerHeight;
  const hand = handEl.getBoundingClientRect();
  const bottom = hand.height > 0 && hand.top > 40 ? hand.bottom : height - 16;
  return bottom - HAND_RESERVED + OFFER_ICON_TOP;
}

function playAreaRect() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (screen === "game") {
    // In game the cube is centered between the window's top border and the
    // top edge of the offer row.
    return { left: 0, right: width, top: 0, bottom: Math.max(80, offerRowTop()) };
  }
  const topMin = 16;
  if (screen === "setup") {
    const setupEl = document.getElementById("setup-screen");
    const card = setupEl && setupEl.querySelector(".setup-card");
    const rect = card && !setupEl.hidden ? card.getBoundingClientRect() : null;
    const right = rect && rect.left > 180 ? rect.left - 20 : width - 16;
    return { left: 16, right, top: topMin, bottom: height - 16 };
  }
  const handTop = handSlotTop();
  return { left: 0, right: width, top: topMin, bottom: Math.max(topMin + 80, handTop - 20) };
}

/** Camera distance so the visible cube fits in `area` with a small margin. */
function fitDistanceForArea(area) {
  // Measuring needs the plain (un-offset) camera, but the offset that was
  // already placed must be put back afterwards. Leaving it cleared is what
  // pushed the cube low whenever applyViewOffset had to skip (cube intro).
  const hadOffset = !!(camera.view && camera.view.enabled);
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const cube = cubeScreenRect();
  if (hadOffset) setViewOffsetPx(viewOffsetX, viewOffsetY);
  if (!(cube.width > 0) || !(cube.height > 0)) return lookDistance;
  const availW = Math.max(40, area.right - area.left - 24);
  const availH = Math.max(40, area.bottom - area.top - 24);
  const scale = Math.min(availW / cube.width, availH / cube.height);
  if (!(scale > 0) || scale >= 1) return lookDistance;
  return clampNumber(lookDistance / scale, LOOK_MIN_DISTANCE, LOOK_MAX_DISTANCE);
}

/**
 * The view-offset (CSS pixels) that puts the look target (the cube origin)
 * at the center of `area`. Stable under camera orbit, unlike an AABB center.
 */
function offsetToCenterOrigin(area) {
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const canvas = renderer.domElement.getBoundingClientRect();
  _originProj.copy(lookTarget).project(camera);
  const ox = (_originProj.x * 0.5 + 0.5) * canvas.width + canvas.left;
  const oy = (-_originProj.y * 0.5 + 0.5) * canvas.height + canvas.top;
  return {
    x: ox - (area.left + area.right) / 2,
    y: oy - (area.top + area.bottom) / 2,
  };
}

function setViewOffsetPx(x, y) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  viewOffsetX = x;
  viewOffsetY = y;
  camera.setViewOffset(width, height, x, y, width, height);
  camera.updateProjectionMatrix();
}

function defaultLook() {
  return {
    az: Math.atan2(START_EYE.x, START_EYE.z),
    el: Math.asin(START_EYE.y / START_EYE.length()),
    dist: START_EYE.length(),
  };
}

/**
 * Place the cube for the current screen. Called only on resize or a screen
 * change — never every frame — so look-around does not wobble.
 *
 *  - game: the world origin (the cube center) sits in the middle of the
 *    play area, between the window top and the offer row, so a straight-on
 *    face looks centered.
 *  - title: the older packing (cube bottom just above the offer-row slot).
 *  - setup: origin-centered in the area to the left of the panel.
 */
function applyViewOffset() {
  // (No early return during the cube intro: the offset is origin-based, and the
  // intro only scales the cube around the origin, so placing now is correct.)
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  if (screen === "setup" || screen === "game") {
    const off = offsetToCenterOrigin(playAreaRect());
    // Title and setup keep their own X shift; the game stays horizontally centered
    // (offset X is whatever puts the origin in the play-area middle, usually ~0).
    setViewOffsetPx(off.x, off.y);
    return;
  }
  // Title: the spinning, tilted cube (its whole spin) sits in the middle of the
  // free space between the bottom of the subtitle and the top of the buttons.
  // The camera looks down from above, so the cube's outline is not centered on
  // the projected origin; measure the spin outline and center that instead.
  const off = offsetToCenterOrigin(titleFreeRect());
  const env = menuSpinEnvelope();
  if (env) {
    const area = titleFreeRect();
    const o = unoffsetOriginScreen();
    const k = menuCubeGroup.scale.x; // the outline shrinks toward the origin
    off.y += o.y + k * ((env.top + env.bot) / 2 - o.y) - (area.top + area.bottom) / 2;
    // (Horizontal: the cube's center stays in the middle of the screen.)
  }
  setViewOffsetPx(off.x, off.y);
}

/**
 * Screen rectangle that the showcase cube's outline sweeps over a full spin,
 * measured with the un-offset camera and the cube at its normal size.
 */
function menuSpinEnvelope() {
  if (!menuCubeGroup.visible || !menuCubies.length) return null;
  const canvas = renderer.domElement.getBoundingClientRect();
  const hadOffset = !!(camera.view && camera.view.enabled);
  const ox0 = viewOffsetX;
  const oy0 = viewOffsetY;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const savedQ = menuCubeGroup.quaternion.clone();
  const savedScale = menuCubeGroup.scale.x;
  menuCubeGroup.scale.setScalar(1);
  const E = MENU_CUBE_RADIUS / Math.sqrt(3); // corners of the cubie block
  const corners = [];
  for (const x of [-E, E]) for (const y of [-E, E]) for (const z of [-E, E]) corners.push(new THREE.Vector3(x, y, z));
  const env = { top: Infinity, bot: -Infinity, left: Infinity, right: -Infinity };
  const steps = 36;
  for (let k = 0; k < steps; k++) {
    _menuTiltQ.setFromAxisAngle(_menuTiltAxis, MENU_TILT);
    _menuSpinQ.setFromAxisAngle(MENU_SPIN_AXIS, (k / steps) * Math.PI * 2);
    menuCubeGroup.quaternion.copy(_menuTiltQ).multiply(_menuSpinQ);
    menuCubeGroup.updateWorldMatrix(true, false);
    for (const c of corners) {
      _viewCorner.copy(c).applyMatrix4(menuCubeGroup.matrixWorld).project(camera);
      const sx = (_viewCorner.x * 0.5 + 0.5) * canvas.width + canvas.left;
      const sy = (-_viewCorner.y * 0.5 + 0.5) * canvas.height + canvas.top;
      env.top = Math.min(env.top, sy);
      env.bot = Math.max(env.bot, sy);
      env.left = Math.min(env.left, sx);
      env.right = Math.max(env.right, sx);
    }
  }
  menuCubeGroup.quaternion.copy(savedQ);
  menuCubeGroup.scale.setScalar(savedScale);
  menuCubeGroup.updateWorldMatrix(true, false);
  if (hadOffset) setViewOffsetPx(ox0, oy0);
  return Number.isFinite(env.top) ? env : null;
}

/**
 * The free space on the title screen: below the subtitle, above the buttons.
 */
function titleFreeRect() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const sub = document.querySelector("#title-screen .mt-sub");
  const buttons = document.querySelector("#title-screen .menu-buttons");
  const subBottom = sub ? sub.getBoundingClientRect().bottom : height * 0.2;
  const buttonsTop = buttons ? buttons.getBoundingClientRect().top : height * 0.8;
  const gap = 14;
  return {
    left: 16,
    right: width - 16,
    top: subBottom + gap,
    bottom: Math.max(subBottom + gap + 60, buttonsTop - gap),
  };
}

// The showcase cube's outer corners (cubies reach 1.5 from the center). Every
// orientation of the spinning, tilted cube stays inside the sphere through them.
const MENU_CUBE_RADIUS = Math.sqrt(3) * 1.5 * 1.01;

/**
 * Title: shrink the showcase cube (never enlarge it past its normal size) so
 * its whole spin fits in the free space. Setup keeps the normal size.
 */
function fitMenuCubeForTitle() {
  if (screen !== "title") {
    if (menuCubeGroup.scale.x !== 1) menuCubeGroup.scale.setScalar(1);
    return;
  }
  menuCubeGroup.scale.setScalar(1);
  const area = titleFreeRect();
  const env = menuSpinEnvelope();
  if (!env) return;
  // Everything is measured with the un-offset camera; the offset only shifts it.
  const o = unoffsetOriginScreen();
  const up = o.y - env.top;
  const down = env.bot - o.y;
  const left = o.x - env.left;
  const right = env.right - o.x;
  const availV = Math.min(o.y - area.top, area.bottom - o.y);
  const availH = Math.min(o.x - area.left, area.right - o.x);
  const need = Math.max(
    up > 0 ? up / Math.max(1, availV) : 0,
    down > 0 ? down / Math.max(1, availV) : 0,
    left > 0 ? left / Math.max(1, availH) : 0,
    right > 0 ? right / Math.max(1, availH) : 0,
  );
  if (need > 1) menuCubeGroup.scale.setScalar(Math.max(0.3, 1 / need));
}

/** Where the look target (cube origin) lands on screen without any view offset. */
function unoffsetOriginScreen() {
  const hadOffset = !!(camera.view && camera.view.enabled);
  const ox0 = viewOffsetX;
  const oy0 = viewOffsetY;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const canvas = renderer.domElement.getBoundingClientRect();
  _originProj.copy(lookTarget).project(camera);
  const out = {
    x: (_originProj.x * 0.5 + 0.5) * canvas.width + canvas.left,
    y: (-_originProj.y * 0.5 + 0.5) * canvas.height + canvas.top,
  };
  if (hadOffset) setViewOffsetPx(ox0, oy0);
  return out;
}

/** Zoom out only if the cube does not fit in the play area, then place it. */
function layoutCubeView() {
  const area = playAreaRect();
  const fitted = fitDistanceForArea(area);
  if (fitted > lookDistance) {
    lookDistance = fitted;
    applyCameraPose();
  }
  // After the camera distance is final, so the showcase cube's size is right.
  fitMenuCubeForTitle();
  applyViewOffset();
  // After origin-centering, the silhouette can sit a little off the origin.
  // If it would clip the top or overlap the cards, zoom out a bit and place again.
  if (screen === "game") {
    const cube = cubeScreenRect();
    const handTop = offerRowTop();
    const overflowTop = Math.max(0, 12 - cube.top);
    const overflowBot = Math.max(0, cube.bot - (handTop - 8));
    if (overflowTop > 0 || overflowBot > 0) {
      const extra = (cube.height + overflowTop + overflowBot + 16) / Math.max(1, cube.height);
      lookDistance = clampNumber(lookDistance * extra, LOOK_MIN_DISTANCE, LOOK_MAX_DISTANCE);
      applyCameraPose();
      applyViewOffset();
    }
  }
}

function beginCubeIntro() {
  cubeGroup.scale.setScalar(0.86);
  cubeIntro = { start: performance.now(), duration: CUBE_INTRO_MS };
}

function updateCubeIntro(now) {
  if (!cubeIntro) return;
  const u = Math.min(1, (now - cubeIntro.start) / cubeIntro.duration);
  const e = u * u * (3 - 2 * u);
  cubeGroup.scale.setScalar(0.86 + 0.14 * e);
  if (u >= 1) {
    cubeGroup.scale.set(1, 1, 1);
    cubeIntro = null;
  }
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
  camera.aspect = width / height;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height);
  placeSpaceHalo();
  // Full layout (not just the offset), so the title showcase cube is re-fitted too.
  layoutCubeView();
}

window.addEventListener("resize", onResize);
window.addEventListener("resize", () => updateHandScale());

// --- Players, cards, and placing --------------------------------------------
// currentPlayer is 0 for Player 1, 1 for Player 2.
let currentPlayer = 0;
// The id of the shape card that is selected, or null if none is selected.
let selectedShapeId = null;
// The Horse the player picked up to jump, or null: { sticker, targets }. It is
// picked by clicking one of your own Horses; the squares it can jump to get a
// small outline. Only one of this and selectedShapeId is active at a time.
let horseSel = null;
// The square under the pointer, or null (used for the hover tint and the ghost).
let hoveredSticker = null;
// The layer that is picked up or turning right now, or null. While it is set,
// the player cannot start another twist or place a shape.
let activeTwist = null;
// True while an attack animation is running (place, twist, and cards wait).
let inputLocked = false;
// The offered shape ids. A new set is dealt after a shape is placed
// (not after a twist). The ids in one offer are always distinct.
let offeredIds = dealNewOffer();

const handEl = document.getElementById("hand");
const underAttackEl = document.getElementById("under-attack");

function allowedShapeIds() {
  const allowed = SHAPE_IDS.filter((id) => !blockedShapes.has(id));
  return allowed.length > 0 ? allowed : SHAPE_IDS.slice();
}

function shuffled(list) {
  const pool = list.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const swap = pool[i];
    pool[i] = pool[j];
    pool[j] = swap;
  }
  return pool;
}

/**
 * The offer row: a random subset of the allowed shapes, `offerCount` cards,
 * never repeating a shape in one turn. `offerCount` is at most the number of
 * allowed shapes (the Setup value "All").
 */
function dealNewOffer(fixed = null) {
  if (fixed && fixed.length) return fixed.slice();
  const allowed = allowedShapeIds();
  const count = Math.min(offerCount, allowed.length);
  // Pick `count` different shapes at random. A shape's chance is its deal
  // weight (Rare shapes have less), and each pick is taken out of the pool.
  const pool = allowed.slice();
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    const total = pool.reduce((sum, id) => sum + dealWeightOf(id), 0);
    let roll = Math.random() * total;
    let index = 0;
    for (; index < pool.length - 1; index++) {
      roll -= dealWeightOf(pool[index]);
      if (roll <= 0) break;
    }
    picked.push(pool.splice(index, 1)[0]);
  }
  // Shuffle so a rare shape is not always in the same card slot.
  return shuffled(picked);
}

function dealOffer(fixed = null) {
  offeredIds = dealNewOffer(fixed);
}

// --- Horse icon: a flat chess Knight, facing LEFT -------------------------------------
// Drawn in a 100 x 100 design space (x 16..80, y 10..91), mapped onto the card so the
// icon is about `f` wide. The head/neck and the pedestal base are separate closed
// shapes, so the outline also draws the line where the neck meets the base.
const HORSE_ICON_SCALE = 1 / 68; // design units -> units of f
const horseIconX = (x, f) => (x - 48) * f * HORSE_ICON_SCALE;
const horseIconY = (y, f) => (y - 50.5) * f * HORSE_ICON_SCALE;

/** Trace a closed path of [cmd, ...coords] in design space. */
function horseIconTrace(ctx, cmds, f) {
  const X = (x) => horseIconX(x, f);
  const Y = (y) => horseIconY(y, f);
  for (const c of cmds) {
    if (c[0] === "M") ctx.moveTo(X(c[1]), Y(c[2]));
    else if (c[0] === "L") ctx.lineTo(X(c[1]), Y(c[2]));
    else if (c[0] === "C") ctx.bezierCurveTo(X(c[1]), Y(c[2]), X(c[3]), Y(c[4]), X(c[5]), Y(c[6]));
    else if (c[0] === "Q") ctx.quadraticCurveTo(X(c[1]), Y(c[2]), X(c[3]), Y(c[4]));
  }
  ctx.closePath();
}

// Head and neck, starting at the right end of the base top and going counter-clockwise.
const HORSE_ICON_HEAD = [
  ["M", 73, 73],
  ["C", 76.5, 65, 78, 57, 78, 50], // back / mane, up and slightly outward
  ["C", 78, 39, 75, 30, 70, 24], // arching over the crown
  ["C", 64, 19, 56, 18, 48, 18], // to the back of the ear
  ["C", 46, 15, 42.5, 10.5, 40, 10], // up to the ear tip
  ["Q", 38.5, 9.6, 38, 12], // rounded tip
  ["C", 37.3, 14.5, 36.6, 17, 36, 19], // down the front of the ear
  ["C", 33.5, 20.5, 31.5, 22.5, 30, 25], // forehead / brow
  ["C", 25, 32, 19.5, 42, 16, 52], // face down to the snout
  ["C", 14.8, 55, 15.5, 57, 17, 57.5], // rounded snout tip
  ["C", 20.5, 59.5, 24.5, 60.3, 28, 60], // muzzle / chin
  ["C", 31, 58.5, 33.5, 56.5, 36, 54], // jawline
  ["C", 40.5, 50.5, 45, 47, 49, 44], // up into the notch under the cheek
  ["C", 48.2, 48, 47, 51.5, 46, 55], // cheek tuck
  ["C", 44, 58.5, 40.5, 61, 37, 63], // throat
  ["C", 34.5, 66, 32.5, 69.5, 31, 73], // chest down to the base
  ["L", 73, 73],
];

// Pedestal base: flat bottom, short straight sides, rounded shoulders, slightly arched top.
const HORSE_ICON_BASE = [
  ["M", 24, 91],
  ["L", 80, 91],
  ["L", 80, 85],
  ["C", 80, 78.5, 77.5, 74.5, 73, 73.6],
  ["Q", 52, 72.2, 31, 73.6],
  ["C", 26.5, 74.5, 24, 78.5, 24, 85],
  ["L", 24, 91],
];

/** The flat Horse icon: the Knight head and neck plus its pedestal. */
function knightIconPath(ctx, f) {
  horseIconTrace(ctx, HORSE_ICON_HEAD, f);
  horseIconTrace(ctx, HORSE_ICON_BASE, f);
}

/** The almond eye, and a soft shading crescent along the back of the neck. */
function paintHorseEye(ctx, f, css) {
  const X = (x) => horseIconX(x, f);
  const Y = (y) => horseIconY(y, f);
  ctx.save();
  // Shading crescent along the inner back / right edge of the neck (clipped to the head).
  ctx.beginPath();
  horseIconTrace(ctx, HORSE_ICON_HEAD, f);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(X(70), Y(25));
  ctx.bezierCurveTo(X(75), Y(31), X(77.5), Y(40), X(77.5), Y(50));
  ctx.bezierCurveTo(X(77.5), Y(57), X(76), Y(65), X(72.5), Y(72.5));
  ctx.lineTo(X(68), Y(72.5));
  ctx.bezierCurveTo(X(71.5), Y(65), X(73), Y(57), X(73), Y(50));
  ctx.bezierCurveTo(X(73), Y(41), X(70.5), Y(33), X(66), Y(27));
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
  ctx.fill();
  // A tiny soft shadow under the jaw.
  ctx.beginPath();
  ctx.moveTo(X(29), Y(61.5));
  ctx.bezierCurveTo(X(33), Y(60), X(37), Y(57.5), X(40), Y(54.5));
  ctx.bezierCurveTo(X(37), Y(58.5), X(33.5), Y(61.5), X(30), Y(63));
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
  ctx.fill();
  ctx.restore();
  // The eye: a solid dark almond, tilted down-left toward the snout.
  ctx.save();
  ctx.translate(X(39), Y(30));
  ctx.rotate(0.32);
  ctx.beginPath();
  ctx.ellipse(0, 0, 4.2 * f * HORSE_ICON_SCALE, 2.5 * f * HORSE_ICON_SCALE, 0, 0, Math.PI * 2);
  ctx.fillStyle = css;
  ctx.fill();
  ctx.restore();
}

/** A chunky plus path centered at the origin, used by both Plus and Cross. */
function plusPath(ctx, cx, cy, armLength, armWidth) {
  const h = armWidth / 2;
  const L = armLength / 2;
  ctx.beginPath();
  ctx.moveTo(cx - h, cy - L);
  ctx.lineTo(cx + h, cy - L);
  ctx.lineTo(cx + h, cy - h);
  ctx.lineTo(cx + L, cy - h);
  ctx.lineTo(cx + L, cy + h);
  ctx.lineTo(cx + h, cy + h);
  ctx.lineTo(cx + h, cy + L);
  ctx.lineTo(cx - h, cy + L);
  ctx.lineTo(cx - h, cy + h);
  ctx.lineTo(cx - L, cy + h);
  ctx.lineTo(cx - L, cy - h);
  ctx.lineTo(cx - h, cy - h);
  ctx.closePath();
}

// Flat 2D art for the offer cards. Same silhouettes as the tokens on the cube
// (same proportions as SHAPE_FOOTPRINT / TRIANGLE_W / TRIANGLE_H): a solid
// ring, a Plus, a Cross (the Plus turned 45 degrees), a Triangle pointing up,
// and a Square, filled with the player's color and outlined in black. No depth,
// no shadow.

/** Add the shape's outline path to `ctx`, `f` = overall width, around (0, 0). */
function cardShapePath(ctx, shapeId, f) {
  ctx.beginPath();
  if (shapeId === "circle") {
    // A hollow ring: the inner circle goes the other way round, so it stays empty.
    ctx.arc(0, 0, f / 2, 0, Math.PI * 2);
    ctx.moveTo((f / 2) * RING_INNER, 0);
    ctx.arc(0, 0, (f / 2) * RING_INNER, 0, Math.PI * 2, true);
  } else if (shapeId === "square") {
    // The Square shield: a hollow rounded-square frame, like the shield on the cube.
    const s = f * 0.96;
    const r = s * 0.12;
    const h = s / 2;
    ctx.moveTo(-h + r, -h);
    ctx.lineTo(h - r, -h);
    ctx.quadraticCurveTo(h, -h, h, -h + r);
    ctx.lineTo(h, h - r);
    ctx.quadraticCurveTo(h, h, h - r, h);
    ctx.lineTo(-h + r, h);
    ctx.quadraticCurveTo(-h, h, -h, h - r);
    ctx.lineTo(-h, -h + r);
    ctx.quadraticCurveTo(-h, -h, -h + r, -h);
    ctx.closePath();
    // Hollow inside (the hole goes the other way round).
    const hi = s * 0.34;
    const ri = s * 0.08;
    ctx.moveTo(-hi + ri, -hi);
    ctx.lineTo(-hi, -hi + ri);
    ctx.lineTo(-hi, hi - ri);
    ctx.quadraticCurveTo(-hi, hi, -hi + ri, hi);
    ctx.lineTo(hi - ri, hi);
    ctx.quadraticCurveTo(hi, hi, hi, hi - ri);
    ctx.lineTo(hi, -hi + ri);
    ctx.quadraticCurveTo(hi, -hi, hi - ri, -hi);
    ctx.lineTo(-hi + ri, -hi);
    ctx.quadraticCurveTo(-hi, -hi, -hi, -hi + ri);
  } else if (shapeId === "horse") {
    knightIconPath(ctx, f);
  } else if (shapeId === "bomb") {
    bombIconPath(ctx, f);
  } else if (shapeId === "triangle") {
    // Same chunky rounded triangle as the token: width f, height 0.88 f, apex up.
    const w = f;
    const h = f * 0.88;
    const v = [
      [0, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ];
    const round = (0.075 / SHAPE_FOOTPRINT) * f;
    const n = v.length;
    for (let i = 0; i < n; i++) {
      const cur = v[i];
      const prev = v[(i + n - 1) % n];
      const next = v[(i + 1) % n];
      const toward = (p) => {
        const dx = p[0] - cur[0];
        const dy = p[1] - cur[1];
        const len = Math.hypot(dx, dy);
        return [cur[0] + (dx / len) * round, cur[1] + (dy / len) * round];
      };
      const a = toward(prev);
      const b = toward(next);
      if (i === 0) ctx.moveTo(a[0], a[1]);
      else ctx.lineTo(a[0], a[1]);
      ctx.quadraticCurveTo(cur[0], cur[1], b[0], b[1]);
    }
    ctx.closePath();
  } else {
    if (shapeId === "cross") ctx.rotate(Math.PI / 4);
    plusPath(ctx, 0, 0, f, f * 0.32);
    if (shapeId === "cross") ctx.rotate(-Math.PI / 4);
  }
}

// --- Bomb icon -----------------------------------------------------------------
// A round bomb with a cap and a curly fuse that ends in a spark. The body, cap,
// fuse and spark are one outline (all drawn the same way round, so they merge).
const BOMB_ICON = { cy: 0.1, r: 0.4 };

function bombFuseCurve(f) {
  const top = (BOMB_ICON.cy - BOMB_ICON.r - 0.06) * f;
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const u = 1 - t;
    // cubic bezier: up from the cap, curving over to the right
    const p = [
      [0, top + 0.02 * f],
      [0.02 * f, top - 0.14 * f],
      [0.2 * f, top - 0.22 * f],
      [0.3 * f, top - 0.1 * f],
    ];
    pts.push([
      u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0],
      u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1],
    ]);
  }
  return pts;
}

function bombStarPoints(cx, cy, outer, inner, spikes = 4, turn = 0) {
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = turn + (i * Math.PI) / spikes - Math.PI / 2;
    const rr = i % 2 === 0 ? outer : inner;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pts;
}

function bombIconPath(ctx, f) {
  const cy = BOMB_ICON.cy * f;
  const r = BOMB_ICON.r * f;
  // body
  ctx.moveTo(r, cy);
  ctx.arc(0, cy, r, 0, Math.PI * 2);
  // cap (a little block on top)
  const cw = 0.15 * f;
  const capTop = cy - r - 0.07 * f;
  const capBottom = cy - r * 0.9;
  ctx.moveTo(-cw, capBottom);
  ctx.lineTo(-cw, capTop);
  ctx.lineTo(cw, capTop);
  ctx.lineTo(cw, capBottom);
  ctx.closePath();
  // fuse: a thin curved band
  const mid = bombFuseCurve(f);
  const w = 0.032 * f;
  const left = [];
  const right = [];
  for (let i = 0; i < mid.length; i++) {
    const a = mid[Math.max(0, i - 1)];
    const b = mid[Math.min(mid.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    left.push([mid[i][0] + nx * w, mid[i][1] + ny * w]);
    right.push([mid[i][0] - nx * w, mid[i][1] - ny * w]);
  }
  let poly = [...left, ...right.reverse()];
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  if (area < 0) poly = poly.reverse(); // same way round as the body
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
  ctx.closePath();
  // spark at the fuse tip
  const tip = mid[mid.length - 1];
  const star = bombStarPoints(tip[0] + 0.02 * f, tip[1] - 0.02 * f, 0.13 * f, 0.05 * f);
  ctx.moveTo(star[0][0], star[0][1]);
  for (let i = 1; i < star.length; i++) ctx.lineTo(star[i][0], star[i][1]);
  ctx.closePath();
}

/** The icon's inner details: shiny cap, highlight, and the orange spark. */
function paintBombDetails(ctx, f, rimCss) {
  const cy = BOMB_ICON.cy * f;
  const r = BOMB_ICON.r * f;
  // highlight on the upper left of the body
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 0.06 * f;
  ctx.beginPath();
  ctx.arc(0, cy, r * 0.72, Math.PI * 1.08, Math.PI * 1.42);
  ctx.stroke();
  // lighter steel cap with its own thin outline
  const cw = 0.15 * f;
  const capTop = cy - r - 0.07 * f;
  const capH = 0.13 * f;
  ctx.fillStyle = "#a3a9b5";
  ctx.strokeStyle = rimCss;
  ctx.lineWidth = 0.03 * f;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.rect(-cw, capTop, cw * 2, capH);
  ctx.fill();
  ctx.stroke();
  // the spark
  const tip = bombFuseCurve(f).slice(-1)[0];
  const sx = tip[0] + 0.02 * f;
  const sy = tip[1] - 0.02 * f;
  const star = bombStarPoints(sx, sy, 0.13 * f, 0.05 * f);
  ctx.beginPath();
  star.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  ctx.fillStyle = "#ff9a1f";
  ctx.fill();
  const core = bombStarPoints(sx, sy, 0.07 * f, 0.03 * f, 4, Math.PI / 4);
  ctx.beginPath();
  core.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  ctx.fillStyle = "#fff0a0";
  ctx.fill();
  ctx.restore();
}

/** Draw the flat card icon, then shift it so its visible box is exactly centered. */
function paintOfferedShape(ctx, size, shapeId, fillCss, rimCss = "#141414") {
  const f = size * 0.68; // overall shape width, like SHAPE_FOOTPRINT on the cube
  const outline = (SHAPE_OUTLINE / SHAPE_FOOTPRINT) * f; // outline thickness, same ratio as the tokens
  const draw = (target, dx, dy, colors) => {
    target.save();
    target.translate(dx, dy);
    target.lineJoin = "round";
    target.lineCap = "round";
    cardShapePath(target, shapeId, f);
    target.lineWidth = outline * 2; // half of it shows outside the fill
    target.strokeStyle = colors ? rimCss : "#000";
    target.stroke();
    if (colors) {
      target.fillStyle = fillCss;
      target.fill();
      if (shapeId === "horse") paintHorseEye(target, f, rimCss);
      if (shapeId === "bomb") paintBombDetails(target, f, rimCss);
    }
    target.restore();
  };
  // Measure the real painted box once, then center that box in the canvas.
  const probe = document.createElement("canvas");
  probe.width = probe.height = size;
  const pctx = probe.getContext("2d", { willReadFrequently: true });
  draw(pctx, size / 2, size / 2, false);
  const data = pctx.getImageData(0, 0, size, size).data;
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[(y * size + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const shiftX = size / 2 - (x0 + x1 + 1) / 2;
  const shiftY = size / 2 - (y0 + y1 + 1) / 2;
  draw(ctx, size / 2 + shiftX, size / 2 + shiftY, true);
}

/** A flat 2D card icon in `player`'s color with a black outline. */
function makeOfferedPreview(shapeId, player, fillCss = null) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.className = "shape-card-preview";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  paintOfferedShape(ctx, size, shapeId, fillCss || tokenColorCssFor(shapeId, player), "#141414");
  return canvas;
}

/** Update the turn label and the selected-card glow to the current player. */
function updateTurnUi() {
  // No words on screen for the turn: the backdrop and the cards show whose turn it is.
  // The player color still tints the Settings panel.
  document.documentElement.style.setProperty(
    "--player-color",
    PLAYER_COLOR_CSS[currentPlayer],
  );
}

// True while offers are sliding down or up; clicks must not select a card.
let handMoving = false;
let handToken = 0;

const OFFER_HIDE_MS = 250;
const OFFER_SHOW_MS = 300;

/**
 * CSS ease-in (0.42, 0, 1, 1) and ease-out (0, 0, 0.58, 1), so the
 * background fade and the offer slide can share one clock and stay
 * in lock-step.
 */
function cubicBezierEase(x1, y1, x2, y2) {
  const xAt = (t) => {
    const u = 1 - t;
    return 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t;
  };
  const yAt = (t) => {
    const u = 1 - t;
    return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
  };
  const dxAt = (t) => {
    const u = 1 - t;
    return 3 * u * u * x1 + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2);
  };
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const dx = xAt(t) - x;
      const d = dxAt(t);
      if (Math.abs(dx) < 1e-6 || Math.abs(d) < 1e-6) break;
      t = Math.min(1, Math.max(0, t - dx / d));
    }
    return yAt(t);
  };
}
const easeInCss = cubicBezierEase(0.42, 0, 1, 1);
const easeOutCss = cubicBezierEase(0, 0, 0.58, 1);

/**
 * One animation clock. `onProgress(eased)` is called every frame with
 * the eased 0..1 value; used for both the offer slide and the space tint.
 */
function runSharedClock(duration, ease, onProgress, isCurrent) {
  return new Promise((resolve) => {
    const start = performance.now();
    function frame(now) {
      if (isCurrent && !isCurrent()) {
        resolve();
        return;
      }
      const u = Math.min(1, (now - start) / duration);
      onProgress(ease(u));
      if (u < 1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
}

function offerSlideDistance(cards) {
  return (cards[0] ? cards[0].offsetHeight : 176) + 40;
}

/**
 * Slide every current offered shape down off the bottom of the screen,
 * then resolve. If there are no cards, resolves right away.
 * `onProgress` shares this clock (e.g. to fade the space tint out).
 */
function slideOffersDown(onProgress, isCurrent) {
  const cards = [...handEl.querySelectorAll(".shape-card")];
  if (cards.length === 0) return Promise.resolve();
  handMoving = true;
  const distance = offerSlideDistance(cards);
  for (const card of cards) card.style.pointerEvents = "none";
  return runSharedClock(
    OFFER_HIDE_MS,
    easeInCss,
    (p) => {
      for (const card of cards) card.style.transform = "translateY(" + p * distance + "px)";
      if (onProgress) onProgress(p);
    },
    isCurrent,
  );
}

/**
 * Slide newly built offers up from below the screen.
 * `onProgress` shares this clock (e.g. to fade the new space tint in).
 */
function slideOffersUp(onProgress, isCurrent) {
  const cards = [...handEl.querySelectorAll(".shape-card")];
  if (cards.length === 0) return Promise.resolve();
  handMoving = true;
  const distance = offerSlideDistance(cards);
  for (const card of cards) {
    card.style.pointerEvents = "none";
    card.style.transform = "translateY(" + distance + "px)";
  }
  return runSharedClock(
    OFFER_SHOW_MS,
    easeOutCss,
    (p) => {
      for (const card of cards) {
        card.style.transform = "translateY(" + (1 - p) * distance + "px)";
      }
      if (onProgress) onProgress(p);
    },
    isCurrent,
  ).then(() => {
    for (const card of cards) {
      card.style.transform = "";
      card.style.pointerEvents = "";
    }
  });
}

/** Turn the selected Rotate shape by quarter turns (positive = clockwise). */
function rotateSelectedShape(steps = 1) {
  if (inputLocked || handMoving) return false;
  if (selectedShapeId === null || !isRotatableShape(selectedShapeId)) return false;
  placeHeading = (((placeHeading + steps) % 4) + 4) % 4;
  markInput();
  updateGhost();
  return true;
}

document.addEventListener("keydown", (event) => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "r" || event.key === "R") rotateSelectedShape();
});

/** Paint the offer row (or the cancel button) into the hand, with no motion. */
/** Shrink the offer cards a little when many are offered, so the row always fits. */
function updateHandScale() {
  const count = Math.max(1, offeredIds.length);
  const scale = clampNumber((window.innerWidth - 24) / (count * 216), 0.4, 1);
  handEl.style.setProperty("--card-scale", scale.toFixed(3));
}

function buildHand() {
  handEl.replaceChildren();
  updateHandScale();

  if (selectedShapeId !== null || horseSel !== null) {
    const slot = document.createElement("div");
    slot.className = "shape-cancel-slot";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "shape-cancel";
    cancel.setAttribute("aria-label", "Cancel");
    cancel.title = "Cancel";
    cancel.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/></svg>';
    cancel.addEventListener("click", () => {
      if (inputLocked || handMoving) return;
      selectedShapeId = null;
      dropHorseSelection();
      markInput();
      renderHand();
    });
    slot.appendChild(cancel);
    if (isRotatableShape(selectedShapeId)) {
      // Shapes with the Rotate tag can be turned before placing (also: R key).
      const rotate = document.createElement("button");
      rotate.type = "button";
      rotate.className = "shape-cancel shape-rotate";
      rotate.setAttribute("aria-label", "Rotate");
      rotate.title = "Rotate (R)";
      rotate.innerHTML = TAG_ICONS.Rotate;
      rotate.addEventListener("click", () => rotateSelectedShape());
      slot.appendChild(rotate);
    }
    handEl.appendChild(slot);
    updateGhost();
    return;
  }

  for (const id of offeredIds) {
    const shape = SHAPES[id];
    const card = document.createElement("button");
    card.type = "button";
    card.className = "shape-card";
    card.dataset.shapeId = shape.id;

    card.setAttribute("aria-label", shape.name);

    // Tags + ability sit above the shape and fade in on hover.
    // The tag icons are directly above the ability description.
    const meta = document.createElement("div");
    meta.className = "shape-card-meta";

    const ability = document.createElement("span");
    ability.className = "shape-card-ability";
    ability.textContent = shape.ability;

    meta.append(tagChipRow(shape), ability);

    const preview = makeOfferedPreview(shape.id, currentPlayer);

    // The name is hidden until the card is hovered (see style.css).
    const title = document.createElement("div");
    title.className = "shape-card-title";
    const name = document.createElement("span");
    name.className = "shape-card-name";
    name.textContent = shape.name;
    title.append(name);

    card.append(meta, preview, title);
    card.addEventListener("click", () => {
      if (handMoving || inputLocked) return;
      selectedShapeId = shape.id;
      markInput(); // choosing a shape stops the idle spin
      renderHand();
    });
    handEl.appendChild(card);
  }
}

/**
 * Refresh the hand. If offered shapes are on screen, they first slide down
 * (ease-in, 250ms). Then the new row is built: new offers slide up from
 * below (ease-out, 300ms); the cancel button just appears.
 *
 * Pass `{ from, to }` on a turn switch so the space tint fades to
 * neutral on the way down and to the new player's color on the way up,
 * sharing the same clock as the slide. Selecting or cancelling a shape
 * omits this, so the background stays as it is.
 */
async function renderHand(tintSwap = null) {
  const token = ++handToken;
  const stillThis = () => token === handToken;
  const hasCards = !!handEl.querySelector(".shape-card");

  if (hasCards) {
    const fromTint = snapshotSpace();
    await slideOffersDown(
      tintSwap ? (p) => lerpSpace(fromTint, SPACE_NEUTRAL, p) : null,
      stillThis,
    );
    if (!stillThis()) return;
  }

  buildHand();

  if (selectedShapeId === null && horseSel === null) {
    const cards = [...handEl.querySelectorAll(".shape-card")];
    if (cards.length > 0) {
      const fromTint = tintSwap
        ? (hasCards ? SPACE_NEUTRAL : snapshotSpace())
        : null;
      const toTint = tintSwap ? SPACE_PLAYER[tintSwap.to] : null;
      await slideOffersUp(
        tintSwap ? (p) => lerpSpace(fromTint, toTint, p) : null,
        stillThis,
      );
      if (!stillThis()) return;
    }
  }

  if (tintSwap && stillThis()) {
    const end = SPACE_PLAYER[tintSwap.to];
    applySpaceColors(end.bg, end.halo, end.opacity);
  }
  handMoving = false;
  updateGhost();
}

// --- 2.5D shape tokens ------------------------------------------------------
// Shared geometries, cloned materials per token. Unlit, with a darker side
// band and a slightly larger black hull for the cartoon outline.

/** A solid filled disc (no hole). */
function makeDiscShape(radius) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, radius, 0, Math.PI * 2, false);
  return shape;
}

// The Circle is a hollow ring (the inside is empty): inner radius = RING_INNER x outer.
const RING_INNER = 0.52;

function makeRingShape(outerR, innerR) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return shape;
}

/** One quarter of the ring, between angles a0 and a1 (radians). */
function makeRingQuarterShape(outerR, innerR, a0, a1) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, a0, a1, false);
  shape.absarc(0, 0, innerR, a1, a0, true);
  shape.closePath();
  return shape;
}

function makePlusShape(armLength, armWidth) {
  const h = armWidth / 2;
  const L = armLength / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-h, L);
  shape.lineTo(h, L);
  shape.lineTo(h, h);
  shape.lineTo(L, h);
  shape.lineTo(L, -h);
  shape.lineTo(h, -h);
  shape.lineTo(h, -L);
  shape.lineTo(-h, -L);
  shape.lineTo(-h, -h);
  shape.lineTo(-L, -h);
  shape.lineTo(-L, h);
  shape.lineTo(-h, h);
  shape.closePath();
  return shape;
}

/**
 * A chunky triangle with rounded corners, pointing along +Y, centered on its
 * middle. `grow` pushes the outline outward by that distance (for the black rim).
 */
function makeTriangleShape(width, height, grow = 0) {
  const base = [
    [0, height * 0.64],
    [width / 2, -height * 0.36],
    [-width / 2, -height * 0.36],
  ];
  // Scale about the middle so every edge moves out by `grow`.
  const inradius = height * 0.36;
  const k = 1 + grow / inradius;
  const v = base.map(([x, y]) => new THREE.Vector2(x * k, y * k));
  const round = 0.075 + grow * 0.6;
  const shape = new THREE.Shape();
  const n = v.length;
  for (let i = 0; i < n; i++) {
    const cur = v[i];
    const prev = v[(i + n - 1) % n];
    const next = v[(i + 1) % n];
    const a = cur.clone().add(prev.clone().sub(cur).normalize().multiplyScalar(round));
    const b = cur.clone().add(next.clone().sub(cur).normalize().multiplyScalar(round));
    if (i === 0) shape.moveTo(a.x, a.y);
    else shape.lineTo(a.x, a.y);
    shape.quadraticCurveTo(cur.x, cur.y, b.x, b.y);
  }
  shape.closePath();
  return shape;
}
const TRIANGLE_W = SHAPE_FOOTPRINT * 1.0;
const TRIANGLE_H = SHAPE_FOOTPRINT * 0.88;
const SQUARE_SIDE = SHAPE_FOOTPRINT * 0.86;

/** A slightly rounded square, centered, used for the Square token. */
function makeSquareShape(side, grow = 0) {
  const h = side / 2 + grow;
  const r = Math.min(side * 0.12 + grow * 0.6, h * 0.35);
  const shape = new THREE.Shape();
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.quadraticCurveTo(h, -h, h, -h + r);
  shape.lineTo(h, h - r);
  shape.quadraticCurveTo(h, h, h - r, h);
  shape.lineTo(-h + r, h);
  shape.quadraticCurveTo(-h, h, -h, h - r);
  shape.lineTo(-h, -h + r);
  shape.quadraticCurveTo(-h, -h, -h + r, -h);
  shape.closePath();
  return shape;
}

function makeExtrude(shape2d, depth) {
  const geo = new THREE.ExtrudeGeometry(shape2d, {
    depth,
    bevelEnabled: false,
    curveSegments: 24,
  });
  // Center the block on Z so we can stand it just off the sticker.
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

const TOKEN_GEOM = {
  circle: makeExtrude(makeRingShape(SHAPE_FOOTPRINT * 0.5, SHAPE_FOOTPRINT * 0.5 * RING_INNER), SHAPE_DEPTH),
  plus: makeExtrude(makePlusShape(SHAPE_FOOTPRINT, SHAPE_FOOTPRINT * 0.32), SHAPE_DEPTH),
  triangle: makeExtrude(makeTriangleShape(TRIANGLE_W, TRIANGLE_H), SHAPE_DEPTH),
  square: makeExtrude(makeSquareShape(SQUARE_SIDE), SHAPE_DEPTH),
};
// Cross is the plus, turned 45° in the sticker plane.
TOKEN_GEOM.cross = TOKEN_GEOM.plus;

// Token layers, front to back (z along the sticker's outward normal):
//   cap (colored top)  ...  z = SHAPE_DEPTH/2 + CAP_LIFT
//   side band (extrusion, its flat faces are not drawn)  ...  z up to SHAPE_DEPTH/2
//   black hull (outline)  ...  front face OUTLINE_SETBACK behind the band's top
// The hull's back stays where it always was (just above the sticker).
const CAP_LIFT = 0.004;
const OUTLINE_SETBACK = 0.02;
const _hullFront = SHAPE_DEPTH / 2 - OUTLINE_SETBACK;
const _hullBack = -SHAPE_OUTLINE * 0.65 - (SHAPE_DEPTH + SHAPE_OUTLINE * 1.4) / 2;
const OUTLINE_DEPTH = _hullFront - _hullBack;
const OUTLINE_CENTER_Z = (_hullFront + _hullBack) / 2;

const TOKEN_OUTLINE_GEOM = {
  circle: makeExtrude(
    makeRingShape(SHAPE_FOOTPRINT * 0.5 + SHAPE_OUTLINE, SHAPE_FOOTPRINT * 0.5 * RING_INNER - SHAPE_OUTLINE),
    OUTLINE_DEPTH,
  ),
  plus: makeExtrude(
    makePlusShape(SHAPE_FOOTPRINT + SHAPE_OUTLINE * 2, SHAPE_FOOTPRINT * 0.32 + SHAPE_OUTLINE * 2),
    OUTLINE_DEPTH,
  ),
  triangle: makeExtrude(
    makeTriangleShape(TRIANGLE_W, TRIANGLE_H, SHAPE_OUTLINE),
    OUTLINE_DEPTH,
  ),
  square: makeExtrude(makeSquareShape(SQUARE_SIDE, SHAPE_OUTLINE), OUTLINE_DEPTH),
};
TOKEN_OUTLINE_GEOM.cross = TOKEN_OUTLINE_GEOM.plus;

// A damaged Circle splits into 4 quarter pieces that slide apart sideways, so the
// four pieces get their own geometry (cap, side band and black hull each).
const CIRCLE_PIECES = [0, 1, 2, 3].map((k) => {
  const R = SHAPE_FOOTPRINT * 0.5;
  const r = R * RING_INNER;
  const a0 = (k * Math.PI) / 2;
  const a1 = ((k + 1) * Math.PI) / 2;
  const mid = (a0 + a1) / 2;
  const grow = SHAPE_OUTLINE / ((R + r) / 2); // angle that adds the black rim along the cut edges
  return {
    dir: [Math.cos(mid), Math.sin(mid)],
    body: makeExtrude(makeRingQuarterShape(R, r, a0, a1), SHAPE_DEPTH),
    hull: makeExtrude(
      makeRingQuarterShape(R + SHAPE_OUTLINE, r - SHAPE_OUTLINE, a0 - grow, a1 + grow),
      OUTLINE_DEPTH,
    ),
    cap: makeCapGeometry(makeRingQuarterShape(R, r, a0, a1)),
  };
});
const SPLIT_GAP = 0.09; // how far each quarter slides out once the Circle is damaged
const SPLIT_BREAK = 0.8; // and how far when it breaks

function makeSideMaterial(color, opacity) {
  return new THREE.MeshBasicMaterial({
    color: sideColorFor(color),
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
}

/** The extrusion's flat front/back faces are never drawn: the cap is the top. */
function makeFacesMaterial() {
  return new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, toneMapped: false });
}

function makeTopMaterial(color, opacity) {
  return new THREE.MeshBasicMaterial({
    color: color.clone(),
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

function makeCapGeometry(shape2d) {
  const geo = new THREE.ShapeGeometry(shape2d, 24);
  return geo;
}

function makeOutlineMaterial(opacity, player = 1) {
  return new THREE.MeshBasicMaterial({
    color: PLAYER_RIM_COLORS[player],
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    side: THREE.DoubleSide,
  });
}

// --- The 3D Horse (a real chess Knight) --------------------------------------------
// Unlike the flat tokens, the Horse is a real 3D chess piece standing up off the
// square: a sculpted Staunton Knight (see knight-mesh.js for the model and its
// CC0 license). Like every token it is unlit: the shading is baked into the
// vertex colors from fixed light directions (in the Knight's own space, so the
// light turns with it), plus a soft highlight, and a slightly bigger black copy
// drawn from the inside gives the cartoon outline.
const HORSE_HULL = 0.011; // thickness of the black outline
const HORSE_FACING = Math.PI / 4; // which way a newly placed Knight looks (in the square's plane)
const HORSE_LIGHT_A = new THREE.Vector3(-0.45, -0.55, 0.7).normalize(); // key light: front-left, above
const HORSE_LIGHT_B = new THREE.Vector3(0.6, 0.5, 0.35).normalize(); // soft fill from the back
const HORSE_HALF = HORSE_LIGHT_A.clone().add(new THREE.Vector3(0, 0, 1)).normalize();

/** Baked brightness (0..1) of a surface facing `normal`: two lights plus a small shiny spot. */
function horseShade(normal) {
  const shade =
    0.42 +
    0.46 * Math.max(0, normal.dot(HORSE_LIGHT_A)) +
    0.12 * Math.max(0, normal.dot(HORSE_LIGHT_B)) +
    0.22 * Math.pow(Math.max(0, normal.dot(HORSE_HALF)), 18);
  return Math.min(1, shade);
}

let horseParts = null;
/** Decode the shared Knight geometries once (every Horse token reuses them). */
function getHorseParts() {
  if (horseParts) return horseParts;
  const data = decodeKnightMesh();
  const count = data.positions.length / 3;
  const body = new THREE.BufferGeometry();
  body.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  body.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  body.setIndex(new THREE.BufferAttribute(data.index, 1));
  const colors = new Float32Array(count * 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    n.fromBufferAttribute(body.attributes.normal, i);
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = horseShade(n);
  }
  body.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  // Outline: the same mesh pushed out along smooth normals, drawn back faces only.
  const hullPos = new Float32Array(data.positions.length);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) hullPos[i * 3 + k] = data.positions[i * 3 + k] + data.hullNormals[i * 3 + k] * HORSE_HULL;
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute("position", new THREE.BufferAttribute(hullPos, 3));
  hull.setIndex(new THREE.BufferAttribute(data.index, 1));

  horseParts = {
    body,
    hull,
    eye: new THREE.SphereGeometry(0.0125, 10, 8),
  };
  return horseParts;
}

/** Build the 3D Horse token. Same contract as the flat tokens (a group on the sticker's +Z). */
function makeHorseToken(player, opacity = 1) {
  const parts = getHorseParts();
  const color = tokenColorFor("horse", player);
  const group = new THREE.Group();
  group.userData = { kind: "token", shapeId: "horse", player, animating: false };

  const plain = (geometry, material, name, order) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.renderOrder = order;
    return mesh;
  };

  const model = new THREE.Group();
  model.name = "horseModel";
  model.position.z = -SHAPE_DEPTH / 2; // the base's bottom sits SHAPE_LIFT above the square
  model.rotation.z = HORSE_FACING + (player === 1 ? Math.PI : 0); // the two players' Knights face each other
  group.userData.horseFacing = model.rotation.z;
  group.add(model);

  const knightMat = new THREE.MeshBasicMaterial({
    color,
    vertexColors: true,
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
  const hull = plain(
    parts.hull,
    new THREE.MeshBasicMaterial({
      color: PLAYER_RIM_COLORS[player === 0 || player === 1 ? player : 1],
      side: THREE.BackSide,
      toneMapped: false,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
    }),
    "horseHull",
    1,
  );
  hull.raycast = () => {};
  model.add(hull, plain(parts.body, knightMat, "horseKnight", 2));

  // Two small dark eyes, one on each side of the head.
  const eyeMat = new THREE.MeshBasicMaterial({
    color: 0x141414,
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
  for (const [x, y, z] of KNIGHT_EYES) {
    const eye = plain(parts.eye, eyeMat, "horseEye", 3);
    eye.position.set(x, y, z);
    eye.raycast = () => {};
    model.add(eye);
  }

  group.position.z = SHAPE_LIFT + SHAPE_DEPTH / 2;
  group.raycast = () => {};
  return group;
}

// --- Bomb: a 3D sphere that sinks halfway into its square ---------------------------
// While it is being previewed or dropped it is a whole sphere (dark steel with a
// cap and a curly fuse). As it lands, the lower half is squashed flat against
// the sticker, so the stamped Bomb is a dome sitting flush on the square: only
// the top half, the cap and the fuse stick out, and nothing pokes into the cube.
const BOMB_R = 0.27; // sphere radius
const BOMB_REST_Z = 0.01; // sphere centre above the sticker once stamped (half in)
const BOMB_HULL = 0.024; // black outline thickness
const BOMB_LIGHT_A = new THREE.Vector3(-0.35, 0.8, 0.45).normalize();
const BOMB_LIGHT_B = new THREE.Vector3(0.7, 0.2, -0.3).normalize();
const BOMB_HALF = BOMB_LIGHT_A.clone().add(new THREE.Vector3(0, 1, 0)).normalize();
const BOMB_ORANGE = new THREE.Color(0xff8a1f);
const bombTokens = new Set(); // every Bomb token alive (their sink and spark are updated each frame)
let bombGlowTexture = null;

/** Bake fixed shading (two lights and a small shiny spot) into vertex colors. */
function bakeBombColors(geometry, base, spec = 0.6) {
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const nrm = geometry.attributes.normal;
  const colors = new Float32Array(nrm.count * 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < nrm.count; i++) {
    n.fromBufferAttribute(nrm, i).normalize();
    const shade = 0.3 + 0.55 * Math.max(0, n.dot(BOMB_LIGHT_A)) + 0.12 * Math.max(0, n.dot(BOMB_LIGHT_B));
    const shine = Math.pow(Math.max(0, n.dot(BOMB_HALF)), 44) * spec;
    colors[i * 3] = Math.min(1, base.r * shade + shine);
    colors[i * 3 + 1] = Math.min(1, base.g * shade + shine);
    colors[i * 3 + 2] = Math.min(1, base.b * shade + shine);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

let bombPartsCache = null;
function getBombParts() {
  if (bombPartsCache) return bombPartsCache;
  const R = BOMB_R;
  const seg = [48, 24];
  const full = Math.PI * 2;
  const half = Math.PI / 2;
  const steel = BOMB_COLOR;
  const lightSteel = new THREE.Color(0x949baa);
  const rope = new THREE.Color(0xb59a66);
  const y0 = R * 0.87; // the cap's bottom edge is hidden inside the sphere
  const lathe = (pts, c, spec) =>
    bakeBombColors(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28), c, spec);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, y0 + 0.05, 0),
    new THREE.Vector3(0.012, y0 + 0.1, 0),
    new THREE.Vector3(0.05, y0 + 0.148, 0),
    new THREE.Vector3(0.115, y0 + 0.17, 0),
    new THREE.Vector3(0.17, y0 + 0.145, 0),
  ]);
  const tip = curve.getPoint(1);
  bombPartsCache = {
    upper: bakeBombColors(new THREE.SphereGeometry(R, seg[0], seg[1], 0, full, 0, half), steel, 0.75),
    lower: bakeBombColors(new THREE.SphereGeometry(R, seg[0], seg[1], 0, full, half, half), steel, 0.75),
    hullUpper: new THREE.SphereGeometry(R + BOMB_HULL, seg[0], seg[1], 0, full, 0, half),
    hullLower: new THREE.SphereGeometry(R + BOMB_HULL, seg[0], seg[1], 0, full, half, half),
    collar: lathe(
      [[0, y0], [0.095, y0], [0.102, y0 + 0.014], [0.102, y0 + 0.052], [0.088, y0 + 0.07], [0, y0 + 0.07]],
      lightSteel,
      0.5,
    ),
    collarHull: new THREE.LatheGeometry(
      [[0, y0 - 0.012], [0.118, y0 - 0.012], [0.126, y0 + 0.014], [0.126, y0 + 0.056], [0.106, y0 + 0.094], [0, y0 + 0.094]].map(
        ([x, y]) => new THREE.Vector2(x, y),
      ),
      28,
    ),
    fuse: bakeBombColors(new THREE.TubeGeometry(curve, 28, 0.017, 8, false), rope, 0.2),
    fuseHull: new THREE.TubeGeometry(curve, 28, 0.034, 8, false),
    tipCap: bakeBombColors(new THREE.SphereGeometry(0.019, 10, 8), new THREE.Color(0x2a2420), 0),
    spark: new THREE.SphereGeometry(0.03, 10, 8),
    rim: new THREE.CircleGeometry(R + BOMB_HULL, 48).rotateX(-Math.PI / 2),
    tip,
  };
  return bombPartsCache;
}

function makeBombToken(player, opacity = 1) {
  const parts = getBombParts();
  // A dark sphere would vanish at the usual ghost see-through level, so its preview is firmer.
  if (opacity < 1) opacity = Math.max(opacity, 0.62);
  const group = new THREE.Group();
  group.userData = {
    kind: "token",
    shapeId: "bomb",
    player,
    animating: false,
    armed: false,
    phase: Math.random() * 10,
    nextEmber: 0,
  };
  const alpha = { transparent: opacity < 1, opacity, depthWrite: opacity >= 1 };
  const solid = () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, ...alpha });
  const hullMat = () => new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.BackSide, toneMapped: false, ...alpha });
  const part = (geometry, material, name, order, pick) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.renderOrder = order;
    if (!pick) mesh.raycast = () => {};
    return mesh;
  };

  const model = new THREE.Group(); // built with y up; turned so its up is the square's outward normal
  model.name = "bombModel";
  model.rotation.x = Math.PI / 2;
  group.add(model);

  const bodyMats = [solid(), solid(), solid(), solid()];
  model.add(
    part(parts.hullUpper, hullMat(), "bombHull", 1, false),
    part(parts.upper, bodyMats[0], "bombUpper", 2, true),
    part(parts.collarHull, hullMat(), "bombHull", 1, false),
    part(parts.collar, bodyMats[1], "bombCollar", 2, true),
    part(parts.fuseHull, hullMat(), "bombHull", 1, false),
    part(parts.fuse, bodyMats[2], "bombFuse", 2, true),
  );
  // A flat black ring on the sticker around the dome's foot: the outline once the lower half is gone.
  const rim = part(parts.rim, new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.DoubleSide, toneMapped: false, ...alpha }), "bombRim", 0, false);
  rim.position.y = 0.002;
  model.add(rim);
  group.userData.rim = rim;
  // The lower half: squashed flat against the sticker as the Bomb sinks in.
  const lower = new THREE.Group();
  lower.name = "bombLower";
  lower.add(part(parts.hullLower, hullMat(), "bombHull", 1, false), part(parts.lower, bodyMats[3], "bombLowerBody", 2, false));
  model.add(lower);

  // The fuse tip and its spark (hidden until the Bomb is armed).
  const tipMesh = part(parts.tipCap, solid(), "bombTip", 3, false);
  tipMesh.position.copy(parts.tip);
  model.add(tipMesh);
  const spark = new THREE.Group();
  spark.name = "bombSpark";
  spark.visible = false;
  spark.position.copy(parts.tip);
  const core = part(
    parts.spark,
    new THREE.MeshBasicMaterial({ color: 0xffe066, toneMapped: false, ...alpha, depthWrite: false }),
    "sparkCore",
    5,
    false,
  );
  spark.add(core);
  if (!bombGlowTexture) bombGlowTexture = makeSoftDotTexture(64);
  const glow = (color, size, name) => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: bombGlowTexture,
        color,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    sprite.name = name;
    sprite.scale.setScalar(size);
    sprite.renderOrder = 6;
    sprite.raycast = () => {};
    return sprite;
  };
  spark.add(glow(0xff6a0a, 0.27, "sparkGlow"), glow(0xffd860, 0.1, "sparkHot"));
  model.add(spark);

  group.userData.bodyMats = bodyMats;
  group.userData.lower = lower;
  group.userData.spark = spark;
  group.userData.core = core;
  // A preview floats on top of its square as a whole sphere; a placed Bomb rests half in.
  group.position.z = opacity < 1 ? BOMB_R + BOMB_HULL + 0.02 : BOMB_REST_Z;
  group.raycast = () => {};
  bombTokens.add(group);
  return group;
}

/** Light the fuse (or put it out). */
function setBombArmed(token, armed) {
  if (!token) return;
  token.userData.armed = armed;
  const spark = token.userData.spark;
  if (spark) spark.visible = armed;
  if (!armed) for (const mat of token.userData.bodyMats || []) mat.color.setRGB(1, 1, 1);
}

const _bombTip = new THREE.Vector3();
const _bombNormal = new THREE.Vector3();
/** Every frame: sink the lower half flat while the Bomb is low, and flicker the spark. */
function updateBombTokens(time) {
  for (const token of bombTokens) {
    if (!token.parent) {
      if (token.userData.kind !== "ghost") bombTokens.delete(token);
      continue;
    }
    const ud = token.userData;
    // How high the sphere's centre is above the sticker, in the cube's units.
    const h = token.position.z;
    const sz = Math.max(0.05, token.scale.z);
    const f = Math.min(1, Math.max(0, h / ((BOMB_R + BOMB_HULL) * sz)));
    if (ud.lower) {
      ud.lower.scale.y = Math.max(f, 0.001);
      ud.lower.visible = f > 0.04;
    }
    if (ud.rim) ud.rim.visible = f < 0.3;
    if (!ud.armed) continue;
    const flick = 0.5 + 0.5 * Math.sin(time * 31 + ud.phase) * Math.sin(time * 17 + ud.phase * 2.3);
    const pulse = 0.5 + 0.5 * Math.sin(time * 6 + ud.phase);
    if (ud.spark) {
      ud.spark.scale.setScalar(0.85 + 0.45 * flick);
      const glow = ud.spark.getObjectByName("sparkGlow");
      if (glow) glow.material.opacity = 0.5 + 0.4 * flick;
      if (ud.core) ud.core.material.color.setRGB(1, 0.78 + 0.2 * flick, 0.25 + 0.3 * flick);
    }
    // A faint warm tint on the whole Bomb.
    for (const mat of ud.bodyMats || []) mat.color.setRGB(1, 0.86 + 0.06 * pulse, 0.74 + 0.08 * pulse);
    // Little embers fly off the fuse (only with Particle on, only for a placed Bomb).
    if (particlesEnabled && token.parent.userData && token.parent.userData.token === token && time > ud.nextEmber) {
      ud.nextEmber = time + 0.12 + Math.random() * 0.12;
      ud.spark.getWorldPosition(_bombTip);
      stickerWorldNormal(token.parent, _bombNormal);
      spawnBurst(_bombTip, _bombNormal, BOMB_ORANGE, { count: 1, speed: 0.7, gravity: -0.4, life: 0.35, size: 0.045 });
    }
  }
}

/**
 * Build a 2.5D token in the player's color. The group is meant to be a
 * child of a sticker, sitting on the sticker's +Z (outward) axis.
 */
function makeShapeToken(shapeId, player, opacity = 1, heading = 0) {
  if (shapeId === "horse") return makeHorseToken(player, opacity);
  if (shapeId === "bomb") return makeBombToken(player, opacity);
  const color = tokenColorFor(shapeId, player);
  const group = new THREE.Group();
  group.userData = {
    kind: "token",
    shapeId,
    player,
    animating: false,
  };

  const outline = new THREE.Mesh(TOKEN_OUTLINE_GEOM[shapeId], makeOutlineMaterial(opacity, player));
  // The black hull sits clearly BEHIND the colored cap (OUTLINE_SETBACK): it
  // rims the sides and the edge, and can never cover or fight with the top.
  outline.position.z = OUTLINE_CENTER_Z;
  outline.renderOrder = 1;
  outline.raycast = () => {};
  outline.name = "tokenOutline";
  group.add(outline);

  // The extruded block is the darker side band (we don't rely on geometry groups).
  const body = new THREE.Mesh(TOKEN_GEOM[shapeId], [makeFacesMaterial(), makeSideMaterial(color, opacity)]);
  body.name = "tokenBody";
  body.renderOrder = 2;
  group.add(body);

  // A flat, bright cap sits on the front so the player's color pops.
  const capShape =
    shapeId === "circle"
      ? makeRingShape(SHAPE_FOOTPRINT * 0.5, SHAPE_FOOTPRINT * 0.5 * RING_INNER)
      : shapeId === "triangle"
        ? makeTriangleShape(TRIANGLE_W, TRIANGLE_H)
        : shapeId === "square"
          ? makeSquareShape(SQUARE_SIDE)
          : makePlusShape(SHAPE_FOOTPRINT, SHAPE_FOOTPRINT * 0.32);
  const cap = new THREE.Mesh(makeCapGeometry(capShape), makeTopMaterial(color, opacity));
  cap.position.z = SHAPE_DEPTH / 2 + CAP_LIFT;
  cap.name = "tokenCap";
  cap.renderOrder = 3; // always drawn last, on top of its outline and side band
  group.add(cap);

  if (shapeId === "cross") {
    body.rotation.z = Math.PI / 4;
    outline.rotation.z = Math.PI / 4;
    cap.rotation.z = Math.PI / 4;
  }

  // The Circle splits into 4 quarter pieces when damaged (hidden until then).
  if (shapeId === "circle") {
    const pieces = new THREE.Group();
    pieces.name = "splitPieces";
    pieces.visible = false;
    CIRCLE_PIECES.forEach((piece, k) => {
      const part = new THREE.Group();
      part.name = "piece" + k;
      const hull = new THREE.Mesh(piece.hull, makeOutlineMaterial(opacity, player));
      hull.position.z = OUTLINE_CENTER_Z;
      hull.renderOrder = 1;
      hull.raycast = () => {};
      const band = new THREE.Mesh(piece.body, [makeFacesMaterial(), makeSideMaterial(color, opacity)]);
      band.renderOrder = 2;
      band.raycast = () => {};
      const top = new THREE.Mesh(piece.cap, makeTopMaterial(color, opacity));
      top.position.z = SHAPE_DEPTH / 2 + CAP_LIFT;
      top.renderOrder = 3;
      top.raycast = () => {};
      part.add(hull, band, top);
      pieces.add(part);
    });
    pieces.raycast = () => {};
    group.add(pieces);
    group.userData.splitOffset = 0;
  }

  // Other Tough shapes (Square) show cracks and a chipped piece after a hit.
  if (shapeIsTough(shapeId) && shapeId !== "circle") {
    const cracks = new THREE.Mesh(
      new THREE.PlaneGeometry(SHAPE_FOOTPRINT, SHAPE_FOOTPRINT),
      new THREE.MeshBasicMaterial({
        map: crackTextures[player],
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    cracks.position.z = SHAPE_DEPTH / 2 + 0.01;
    cracks.visible = false;
    cracks.raycast = () => {};
    cracks.name = "damageCracks";
    group.add(cracks);

    const chip = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, 0.16),
      new THREE.MeshBasicMaterial({
        map: chipTextures[player],
        color: color.clone(),
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    chip.position.set(0.2, 0.16, SHAPE_DEPTH / 2 + 0.02);
    chip.rotation.z = 0.45;
    chip.visible = false;
    chip.raycast = () => {};
    chip.name = "damageChip";
    group.add(chip);
  }

  group.position.z = SHAPE_LIFT + SHAPE_DEPTH / 2;
  group.raycast = () => {};
  if (isRotatableShape(shapeId)) setTokenHeading(group, heading);
  return group;
}

/**
 * Turn a Rotate shape to face one of 4 directions in its sticker's plane.
 * Heading 0 points to the sticker's local up; each step turns 90 degrees
 * clockwise (as you look at the sticker). The token is a child of the
 * sticker, so the heading follows the sticker through layer twists.
 */
function setTokenHeading(token, heading) {
  token.userData.heading = heading;
  for (const name of ["tokenBody", "tokenOutline", "tokenCap"]) {
    const part = token.getObjectByName(name);
    if (part) part.rotation.z = -heading * (Math.PI / 2);
  }
}
function shapeIsTough(shapeId) {
  return (SHAPES[shapeId]?.tags || []).includes("Tough");
}

/**
 * How many hits a Tough token has taken (0 = undamaged). Circle has 2 HP so
 * one hit is stage 1.
 */
function damageStageOf(sticker) {
  if (!sticker || !shapeIsTough(sticker.userData.shape)) return 0;
  const maxHp = SHAPES[sticker.userData.shape]?.hp || 1;
  const hp = sticker.userData.hp;
  if (!(hp > 0) || hp >= maxHp) return 0;
  return maxHp - hp;
}

/** Show cracks (and, on later stages, a chip) on a damaged Tough token. */
/** Put the Circle's 4 quarter pieces `offset` out from the center (sideways, along each diagonal). */
function setCirclePieceOffset(token, offset) {
  const pieces = token.getObjectByName("splitPieces");
  if (!pieces) return;
  token.userData.splitOffset = offset;
  CIRCLE_PIECES.forEach((piece, k) => {
    const part = pieces.getObjectByName("piece" + k);
    if (part) part.position.set(piece.dir[0] * offset, piece.dir[1] * offset, 0);
  });
}

/** Slide the Circle's pieces to `target` over `ms` (ease-out). */
function animateCircleSplit(token, target, ms = 170) {
  const from = token.userData.splitOffset || 0;
  const start = performance.now();
  const id = (token.userData.splitAnim = (token.userData.splitAnim || 0) + 1);
  function frame(now) {
    if (token.userData.splitAnim !== id) return;
    const u = ms <= 0 ? 1 : Math.min(1, (now - start) / ms);
    const e = 1 - (1 - u) * (1 - u);
    setCirclePieceOffset(token, from + (target - from) * e);
    if (u < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function setTokenDamage(token, stage) {
  if (!token) return;
  if (stage === true) stage = 1;
  if (stage === false || stage == null) stage = 0;
  stage = Math.max(0, Math.min(CRACK_STAGE_COUNT, Number(stage) || 0));
  if (token.userData.shapeId === "circle") {
    // The Circle does not crack: it splits into 4 parts that slide apart sideways.
    const wasSplit = !!token.userData.circleSplit;
    const split = stage > 0;
    for (const name of ["tokenOutline", "tokenBody", "tokenCap"]) {
      const part = token.getObjectByName(name);
      if (part) part.visible = !split;
    }
    const pieces = token.getObjectByName("splitPieces");
    if (pieces) pieces.visible = split;
    token.userData.split = false; // no tilt for a split Circle (the quarters are the "broken" look)
    token.userData.circleSplit = split;
    token.userData.damageStage = stage;
    if (split && !wasSplit) {
      setCirclePieceOffset(token, 0);
      animateCircleSplit(token, SPLIT_GAP);
    } else if (split) {
      animateCircleSplit(token, SPLIT_GAP, 0);
    } else {
      token.userData.splitAnim = (token.userData.splitAnim || 0) + 1;
      setCirclePieceOffset(token, 0);
    }
    token.userData.circleSplitShown = split;
    if (!token.userData.animating) token.rotation.z = 0;
    return;
  }
  const cracks = token.getObjectByName("damageCracks");
  const chip = token.getObjectByName("damageChip");
  if (cracks) {
    cracks.visible = stage > 0;
    if (stage > 0 && cracks.material) {
      cracks.material.map = crackStageTextures[stage - 1];
      cracks.material.needsUpdate = true;
    }
  }
  // Circle (one damage stage) keeps the chip; Square gets it from stage 3 on.
  if (chip) chip.visible = stage >= 3 || (stage >= 1 && (token.userData.shapeId === "circle" || !SHAPES[token.userData.shapeId] || (SHAPES[token.userData.shapeId].hp || 1) <= 2));
  // A tiny split, so the token looks slightly broken, not just drawn on.
  token.userData.split = stage > 0;
  token.userData.damageStage = stage;
  if (stage > 0) {
    token.rotation.z = 0.03 + 0.015 * Math.min(stage, 3);
  } else if (!token.userData.animating) {
    token.rotation.z = 0;
  }
}

function setTokenOpacity(token, opacity) {
  token.traverse((child) => {
    if (!child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (mat.colorWrite === false) continue; // the never-drawn flat faces of the band
      mat.transparent = opacity < 1;
      mat.opacity = opacity;
      mat.depthWrite = opacity >= 1;
    }
  });
}

// --- Ghost preview ----------------------------------------------------------
// While a shape is selected, hovering an empty square shows the shape on it at
// about 40% opacity. One shared group is moved from square to square.
const ghostTokens = new Map();
let ghostToken = null;

function ghostKey(shapeId, player) {
  return shapeId + ":" + player;
}

function getGhostToken(shapeId, player) {
  const key = ghostKey(shapeId, player);
  if (!ghostTokens.has(key)) {
    const token = makeShapeToken(shapeId, player, GHOST_OPACITY);
    token.userData.kind = "ghost";
    token.raycast = () => {};
    token.traverse((child) => {
      child.raycast = () => {};
    });
    ghostTokens.set(key, token);
  }
  return ghostTokens.get(key);
}

let ghostShield = null;
function getGhostShield() {
  if (!ghostShield) {
    ghostShield = makeShieldToken(GHOST_OPACITY);
    ghostShield.userData.kind = "ghost";
  }
  return ghostShield;
}

function hideGhost() {
  hidePreview();
  if (ghostToken && ghostToken.parent) ghostToken.parent.remove(ghostToken);
  if (ghostToken) ghostToken.visible = false;
  ghostToken = null;
  if (ghostShield && ghostShield.parent) ghostShield.parent.remove(ghostShield);
  if (ghostShield) ghostShield.visible = false;
}

/** Show the ghost on the hovered square, or hide it when it does not apply. */
function updateGhost() {
  const sticker = hoveredSticker;
  const show =
    selectedShapeId !== null &&
    activeTwist === null &&
    !inputLocked &&
    canPlaceShapeOn(sticker, selectedShapeId);
  if (!show) {
    hideGhost();
    return;
  }
  if (selectedShapeId === "square") {
    // Shield preview: a see-through frame over the shape already there.
    if (ghostToken) hideGhost();
    const shield = getGhostShield();
    sticker.add(shield);
    shield.visible = true;
    showPreview(sticker, selectedShapeId, placeHeading);
    return;
  }
  const next = getGhostToken(selectedShapeId, currentPlayer);
  if (ghostToken && ghostToken !== next) hideGhost();
  ghostToken = next;
  if (isRotatableShape(selectedShapeId)) setTokenHeading(ghostToken, placeHeading);
  sticker.add(ghostToken);
  ghostToken.visible = true;
  showPreview(sticker, selectedShapeId, placeHeading);
}

/**
 * Put a 2.5D shape token on a sticker, facing outward. The token is a child
 * of the sticker, so if the cube (or this cubie) rotates later, the shape
 * goes with it.
 */
// --- Square shield ---------------------------------------------------------------
// The Square is a neutral shield placed on top of a shape that is already on
// the cube. It is a hollow, grey rounded-square frame around the shape, a
// little larger than the shape, so both stay clearly visible. It sits on the
// same sticker as the shape, so it moves with it when a layer twists.
const SHIELD_OUTER = 0.76; // outer side of the frame (sticker is about 0.81)
const SHIELD_INNER = 0.62; // inner side: leaves a gap around the shape (about 0.54)
const SHIELD_DEPTH = 0.1;

function makeFrameShape(outer, inner, grow = 0) {
  const shape = makeSquareShape(outer, grow);
  if (inner - grow * 2 > 0.01) {
    const hole = makeSquareShape(inner, -grow);
    shape.holes.push(hole);
  }
  return shape;
}

const SHIELD_BODY_GEOM = makeExtrude(makeFrameShape(SHIELD_OUTER, SHIELD_INNER), SHIELD_DEPTH);
const SHIELD_OUTLINE_GEOM = makeExtrude(
  makeFrameShape(SHIELD_OUTER, SHIELD_INNER, SHAPE_OUTLINE),
  OUTLINE_DEPTH,
);
const SHIELD_CAP_GEOM = makeCapGeometry(makeFrameShape(SHIELD_OUTER, SHIELD_INNER));

function makeShieldToken(opacity = 1) {
  const color = NEUTRAL_COLOR.clone();
  const group = new THREE.Group();
  group.userData = { kind: "shield", shapeId: "square", animating: false };

  const outline = new THREE.Mesh(SHIELD_OUTLINE_GEOM, makeOutlineMaterial(opacity));
  outline.position.z = OUTLINE_CENTER_Z;
  outline.renderOrder = 1;
  outline.name = "tokenOutline";
  group.add(outline);

  const body = new THREE.Mesh(SHIELD_BODY_GEOM, [makeFacesMaterial(), makeSideMaterial(color, opacity)]);
  body.name = "tokenBody";
  body.renderOrder = 2;
  group.add(body);

  const cap = new THREE.Mesh(SHIELD_CAP_GEOM, makeTopMaterial(color, opacity));
  cap.position.z = SHIELD_DEPTH / 2 + CAP_LIFT;
  cap.name = "tokenCap";
  cap.renderOrder = 3;
  group.add(cap);

  group.position.z = SHAPE_LIFT + SHIELD_DEPTH / 2;
  group.traverse((child) => {
    child.raycast = () => {};
  });
  return group;
}

/** Put a Square shield on `sticker` (empty, or with a shape). Owner and shape stay as they are. */
function placeShield(sticker, stamp = true) {
  markInput();
  if (sticker.userData.shield) removeShield(sticker);
  const shield = makeShieldToken();
  sticker.add(shield);
  sticker.userData.shield = shield;
  if (stamp) stampToken(sticker, shield);
}

/** Take the shield mesh off a sticker (no animation). */
function removeShield(sticker) {
  const shield = sticker.userData.shield;
  if (shield && shield.parent) shield.parent.remove(shield);
  sticker.userData.shield = null;
}

/**
 * A hit lands on a shielded shape: the shield takes the whole hit and breaks,
 * with neutral debris, while the shape inside takes no damage.
 */
function breakShield(sticker) {
  const shield = sticker.userData.shield;
  sticker.userData.shield = null; // the next hit in this phase reaches the shape
  if (!shield) return Promise.resolve();
  if (particlesEnabled) {
    stickerWorldPos(sticker, _partOrigin);
    stickerWorldNormal(sticker, _partNormal);
    spawnFlash(_partOrigin, _partNormal);
    spawnBurst(_partOrigin, _partNormal, NEUTRAL_COLOR.clone(), {
      count: 18,
      speed: 2.6,
      gravity: 6,
      life: 0.65,
      size: 0.15,
    });
    spawnDebris(_partOrigin, _partNormal, NEUTRAL_COLOR.clone());
  }
  return new Promise((resolve) => {
    shield.userData.animating = true;
    const start = performance.now();
    const duration = 260;
    function frame(now) {
      const u = Math.min(1, (now - start) / duration);
      const e = 1 - (1 - u) * (1 - u);
      shield.scale.setScalar(1 + 0.35 * e); // the frame pops outward as it breaks
      setTokenOpacity(shield, Math.max(0, 1 - u * u));
      if (u < 1) requestAnimationFrame(frame);
      else {
        if (shield.parent) shield.parent.remove(shield);
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

// --- Horse: jumping --------------------------------------------------------------
// On your turn you can click one of your own Horses instead of placing a shape.
// It shows a small outline square on every square it can jump to (an L: two
// squares along the surface, then one square to the side, wrapping around the
// cube's edges onto the next face). Click one and the Horse hops there; that
// uses your turn.

const jumpOutlines = []; // { group, sticker }
const JUMP_OUTLINE_OUTER = 0.5;
const JUMP_OUTLINE_INNER = 0.38;
const JUMP_RIM_GEOM = new THREE.ShapeGeometry(makeFrameShape(JUMP_OUTLINE_OUTER + 0.06, JUMP_OUTLINE_INNER - 0.05));
const JUMP_FILL_GEOM = new THREE.ShapeGeometry(makeFrameShape(JUMP_OUTLINE_OUTER, JUMP_OUTLINE_INNER));
const jumpRimMaterial = new THREE.MeshBasicMaterial({
  color: 0x141414,
  toneMapped: false,
  transparent: true,
  opacity: 0.95,
  depthWrite: false,
});
const jumpCaptureFillMaterial = new THREE.MeshBasicMaterial({ color: 0xff8a1f, toneMapped: false, transparent: true, opacity: 1, depthWrite: false }); // transparent so it draws after (on top of) the dark rim
const jumpCaptureRimMaterial = new THREE.MeshBasicMaterial({
  color: 0x5a1400,
  toneMapped: false,
  transparent: true,
  opacity: 0.95,
  depthWrite: false,
});
const jumpFillMaterials = PLAYER_COLORS.map(
  (c) => new THREE.MeshBasicMaterial({ color: c.clone().lerp(new THREE.Color(0xffffff), 0.3), toneMapped: false, depthWrite: false }),
);

/** Remove the jump outlines from the cube (the picked-up Horse stays picked up). */
function hideJumpOutlines() {
  for (const outline of jumpOutlines) {
    if (outline.group.parent) outline.group.parent.remove(outline.group);
  }
  jumpOutlines.length = 0;
}

/** Put a small outline square on every square the picked-up Horse can jump to. */
function showJumpOutlines() {
  hideJumpOutlines();
  if (horseSel === null) return;
  horseSel.targets = horseJumpTargets(horseSel.sticker); // positions are the same after a spring-back
  for (const sticker of horseSel.targets) {
    const group = new THREE.Group();
    group.userData.kind = "jumpOutline";
    const capture = isOccupied(sticker); // lands on an opponent's shape: shown in orange
    group.userData.capture = capture;
    const rim = new THREE.Mesh(JUMP_RIM_GEOM, capture ? jumpCaptureRimMaterial : jumpRimMaterial);
    rim.renderOrder = 5;
    rim.raycast = () => {};
    const fill = new THREE.Mesh(JUMP_FILL_GEOM, capture ? jumpCaptureFillMaterial : jumpFillMaterials[currentPlayer]);
    fill.position.z = 0.002;
    fill.renderOrder = 6;
    fill.raycast = () => {};
    group.add(rim, fill);
    // A capture square's frame floats above the shape that is there, so it can't be hidden by it.
    group.position.z = capture ? SHAPE_LIFT + SHAPE_DEPTH + 0.04 : 0.014;
    sticker.add(group);
    jumpOutlines.push({ group, sticker });
  }
}

/** A gentle pulse so the jump squares read as "you can click me". */
function updateJumpOutlines(time) {
  if (jumpOutlines.length === 0) return;
  const s = 1 + 0.06 * Math.sin(time * 5);
  const sc = 1 + 0.1 * Math.sin(time * 9); // capture squares pulse faster
  for (const outline of jumpOutlines) {
    const k = outline.group.userData.capture ? sc : s;
    outline.group.scale.set(k, k, 1);
  }
}

/** Put the Horse down again: no jump squares, nothing picked up. (No hand redraw.) */
function dropHorseSelection() {
  hideJumpOutlines();
  horseSel = null;
}

/** Is `sticker` holding a live Horse of the player whose turn it is? */
function isOwnHorse(sticker) {
  return (
    !!sticker &&
    sticker.userData.shape === "horse" &&
    sticker.userData.owner === currentPlayer &&
    !!sticker.userData.token &&
    sticker.userData.hp > 0
  );
}

/**
 * Can a Horse of `player` jump onto `target` to destroy what is there? Only a shape
 * that is one hit from dying: an opponent's (not neutral, not yours) with 1 HP and no
 * Square shield around it.
 */
function isHorseCapture(target, player) {
  const u = target.userData;
  // A Square shield around it does not matter: the Horse jumps over it and destroys only the shape inside.
  return !!u.shape && u.owner !== null && u.owner !== undefined && u.owner !== player && u.hp === 1;
}

/**
 * Where can the Horse on `sticker` jump? The squares an L away along the cube's
 * surface: two steps straight, then one step to the left or right of that
 * direction. A step that runs off a face turns the corner onto the next face
 * (the walking direction turns with it), so jumps wrap around the cube's edges
 * from center, edge and corner squares alike. Empty squares count (a square with
 * just a Square shield is empty), and so does a square holding an opponent's
 * shape that is one hit from dying (see isHorseCapture). Each square is listed once.
 */
function horseJumpTargets(sticker) {
  if (!sticker) return [];
  const limit = (cubeSize - 1) / 2 + 1e-4; // cubie coordinates run -limit..limit
  const unit = (v) => v.clone().divideScalar(SPACING);
  const keyOf = (c, n) =>
    Math.round(c.x * 2) + "," + Math.round(c.y * 2) + "," + Math.round(c.z * 2) + "|" + Math.round(n.x) + "," + Math.round(n.y) + "," + Math.round(n.z);
  const grid = new Map();
  for (const s of stickers) grid.set(keyOf(unit(s.parent.position), stickerNormal(s)), s);

  // One step along the surface. Off the edge of the face: stay on the same cubie,
  // move onto the face we were walking toward, and now walk back "down" it.
  const step = (st) => {
    const next = st.c.clone().add(st.d);
    if (Math.abs(next.x) <= limit && Math.abs(next.y) <= limit && Math.abs(next.z) <= limit) {
      return { c: next, n: st.n, d: st.d };
    }
    return { c: st.c.clone(), n: st.d.clone(), d: st.n.clone().negate() };
  };

  const start = { c: unit(sticker.parent.position), n: stickerNormal(sticker) };
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const dirs = [];
  for (const axis of axes) {
    if (Math.abs(axis.dot(start.n)) > 0.5) continue; // not along the face's normal
    dirs.push(axis.clone(), axis.clone().negate());
  }
  const found = new Set();
  for (const d0 of dirs) {
    let st = step(step({ c: start.c, n: start.n, d: d0.clone() }));
    const side = new THREE.Vector3().crossVectors(st.n, st.d); // left/right of the walking direction
    for (const sign of [1, -1]) {
      const fin = step({ c: st.c, n: st.n, d: side.clone().multiplyScalar(sign) });
      const target = grid.get(keyOf(fin.c, fin.n));
      if (target && target !== sticker && (!isOccupied(target) || isHorseCapture(target, sticker.userData.owner))) found.add(target);
    }
  }
  return stickers.filter((s) => found.has(s)); // in a steady order
}

/** A quick "no" wiggle for a Horse that has nowhere to jump. */
function wiggleToken(token) {
  const start = performance.now();
  const base = token.rotation.z;
  function frame(now) {
    const u = Math.min(1, (now - start) / 320);
    token.rotation.z = base + Math.sin(u * Math.PI * 6) * 0.12 * (1 - u);
    if (u < 1) requestAnimationFrame(frame);
    else token.rotation.z = base;
  }
  requestAnimationFrame(frame);
}

/** Pick up `sticker`'s Horse: show where it can jump and the cancel button. */
function selectHorse(sticker) {
  if (!isOwnHorse(sticker)) return false;
  const targets = horseJumpTargets(sticker);
  if (targets.length === 0) {
    wiggleToken(sticker.userData.token);
    return false;
  }
  selectedShapeId = null; // picking up a Horse puts any chosen shape card back
  hideGhost();
  horseSel = { sticker, targets };
  markInput();
  showJumpOutlines();
  renderHand();
  return true;
}

/**
 * A click on the cube while nothing is being animated. With a Horse picked up:
 * a jump square makes it jump, anything else (the Horse itself, another
 * square) puts it down. Otherwise one of your own Horses gets picked up.
 * Returns true when the click was used.
 */
function handleHorseClick(sticker) {
  // Holding an offer card: the click is for placing, so it never picks up or toggles a Horse.
  if (horseSel === null && selectedShapeId !== null) return false;
  if (horseSel !== null) {
    if (sticker && sticker !== horseSel.sticker && horseSel.targets.includes(sticker)) {
      jumpHorse(horseSel.sticker, sticker);
    } else {
      dropHorseSelection();
      markInput();
      renderHand();
    }
    return true;
  }
  if (handMoving) return false;
  if (isOwnHorse(sticker)) {
    selectHorse(sticker);
    return true;
  }
  return false;
}

const HORSE_HOP_MS = 560;
const HORSE_HOP_HEIGHT = 0.85;
const HORSE_LAND_MS = 220;

/**
 * Move a token from one square to another in a hop. In flight it is a child of
 * the cube, so it can cross an edge onto another face; it ends as a child of the
 * new square at its exact rest pose.
 */
function hopToken(fromSticker, toSticker, token, faceTo = null, onImpact = null) {
  return new Promise((resolve) => {
    cubeGroup.updateMatrixWorld(true);
    const restZ = token.position.z;
    const startPos = cubeGroup.worldToLocal(token.getWorldPosition(new THREE.Vector3()));
    const endPos = cubeGroup.worldToLocal(toSticker.localToWorld(new THREE.Vector3(0, 0, restZ)));
    const inverse = cubeGroup.getWorldQuaternion(new THREE.Quaternion()).invert();
    const qStart = token.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverse);
    const qEnd = toSticker.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverse);
    const nStart = new THREE.Vector3(0, 0, 1).applyQuaternion(qStart);
    const nEnd = new THREE.Vector3(0, 0, 1).applyQuaternion(qEnd);
    fromSticker.remove(token);
    cubeGroup.add(token);
    token.userData.animating = true;
    const start = performance.now();
    const up = new THREE.Vector3();
    // Optional: turn the Horse's model to look along the jump (faceTo = { model, from, to }).
    const turn = faceTo && faceTo.model ? faceTo : null;
    let impacted = false;
    function frame(now) {
      if (!stickers.includes(toSticker)) {
        // The game was restarted mid-hop: drop the token.
        if (token.parent) token.parent.remove(token);
        resolve();
        return;
      }
      const u = Math.min(1, (now - start) / HORSE_HOP_MS);
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      token.position.lerpVectors(startPos, endPos, e);
      up.copy(nStart).lerp(nEnd, e).normalize().multiplyScalar(Math.sin(Math.PI * u) * HORSE_HOP_HEIGHT);
      token.position.add(up);
      token.quaternion.slerpQuaternions(qStart, qEnd, e);
      if (turn) turn.model.rotation.z = turn.from + turn.delta * e;
      if (onImpact && !impacted && u >= 0.8) {
        impacted = true; // just before it lands (used when the Horse captures a shape)
        onImpact();
      }
      if (u < 1) {
        requestAnimationFrame(frame);
        return;
      }
      cubeGroup.remove(token);
      toSticker.add(token);
      token.position.set(0, 0, restZ);
      token.quaternion.identity();
      token.scale.set(1, 1, 1);
      token.userData.animating = false;
      if (turn) {
        turn.model.rotation.z = turn.from + turn.delta;
        token.userData.horseFacing = turn.model.rotation.z;
      }
      resolve();
    }
    requestAnimationFrame(frame);
  });
}

/** A small squash when the Horse lands (the same soft bounce as a placed shape). */
function landSquash(token) {
  return new Promise((resolve) => {
    const start = performance.now();
    function frame(now) {
      const u = Math.min(1, (now - start) / HORSE_LAND_MS);
      const q = stampSquash(u);
      token.scale.set(1 + 0.1 * q, 1 + 0.1 * q, 1 - 0.22 * q);
      if (u < 1 && token.parent) requestAnimationFrame(frame);
      else {
        token.scale.set(1, 1, 1);
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

/**
 * Work out how the Horse on `from` should turn to look at `to` when it jumps.
 * The jump direction is taken into the landing square's own plane, so it also
 * works when the jump goes around an edge onto the next face. Returns the
 * model and the turn (shortest way round), or null if there is no direction.
 */
function horseTurnForJump(from, to, token, plane = to) {
  const model = token.getObjectByName("horseModel");
  if (!model) return null;
  cubeGroup.updateMatrixWorld(true);
  const a = from.getWorldPosition(new THREE.Vector3());
  const b = to.getWorldPosition(new THREE.Vector3());
  const dir = b.sub(a);
  const q = plane.getWorldQuaternion(new THREE.Quaternion());
  const xAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const yAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const nAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  dir.addScaledVector(nAxis, -dir.dot(nAxis)); // drop the part out of that square's plane
  const dx = dir.dot(xAxis);
  const dy = dir.dot(yAxis);
  if (Math.hypot(dx, dy) < 1e-6) return null;
  const target = Math.atan2(dy, dx); // the Knight's snout points along its model's +X
  const fromAngle = model.rotation.z;
  let delta = target - fromAngle;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // shortest turn, in (-pi, pi]
  return { model, from: fromAngle, delta, target };
}

const HORSE_PRETURN_MS = 200;

/**
 * Before the Horse lifts off, it turns on its own square to look at the square
 * it will jump to (measured in its launch square's plane). Then the hop starts
 * from that facing and carries on turning onto the landing square's plane.
 */
function horsePreTurn(from, to, token) {
  return new Promise((resolve) => {
    const turn = horseTurnForJump(from, to, token, from);
    if (!turn || Math.abs(turn.delta) < 1e-3) {
      resolve();
      return;
    }
    const start = performance.now();
    function frame(now) {
      const u = Math.min(1, (now - start) / HORSE_PRETURN_MS);
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      turn.model.rotation.z = turn.from + turn.delta * e;
      if (u < 1 && stickers.includes(from)) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
}

/**
 * The Horse on `from` hops to the square `to` (empty, or holding an opponent's
 * 1-HP shape, which it destroys). The old square becomes empty (a Square shield
 * there stays), and the jump uses the turn: the opponent's attackers then
 * strike as after any move.
 */
async function jumpHorse(from, to) {
  if (inputLocked || !isOwnHorse(from) || !to) return;
  const capture = isOccupied(to);
  if (capture && !isHorseCapture(to, from.userData.owner)) return;
  const token = from.userData.token;
  inputLocked = true;
  markInput();
  hideGhost();
  hideUnderAttack();
  dropHorseSelection();
  handOverTurnLook(); // the next player's look comes in while the Horse hops
  await horsePreTurn(from, to, token); // look at the target first, on the launch square
  if (!stickers.includes(to)) return; // the game was restarted meanwhile
  const faceTo = horseTurnForJump(from, to, token);
  // A capture: the opponent's shape is destroyed just as the Horse comes down on it.
  let victimGone = Promise.resolve();
  await hopToken(from, to, token, faceTo, capture ? () => (victimGone = popDestroyDetached(to)) : null);
  if (!stickers.includes(to)) return; // the game was restarted meanwhile
  await victimGone;
  if (!stickers.includes(to)) return;

  // The data moves with the Horse.
  const u = from.userData;
  to.userData.owner = u.owner;
  to.userData.shape = u.shape;
  to.userData.hp = u.hp;
  to.userData.heading = 0;
  to.userData.placedAt = u.placedAt;
  to.userData.token = token;
  u.token = null;
  u.owner = null;
  u.shape = null;
  u.hp = 0;
  u.heading = 0;
  u.placedAt = 0;
  paintSticker(from, hoveredSticker === from);
  paintSticker(to, hoveredSticker === to);
  setTokenDamage(token, damageStageOf(to));
  spawnStampPuff(to);
  refreshElectric();
  await landSquash(token);
  await delay(STAMP_BEAT_MS);
  inputLocked = false;
  finishMove({ redeal: true });
}

// --- Bomb: arming and exploding -------------------------------------------------------
// Click an unarmed Bomb to arm it. That is free: it does not use your turn.
// When the turn comes back round to the player who armed it, it explodes: 1
// damage to all 8 squares around it on the same face. A Bomb that is hit by an
// attacker (or by another Bomb's blast) explodes at once, but only onto its 4
// cardinal squares. The Bomb is taken off its square before it does any damage,
// so two Bombs next to each other can never set each other off forever.

function isUnarmedBomb(sticker) {
  return !!sticker && sticker.userData.shape === "bomb" && sticker.userData.armedBy == null && !!sticker.userData.token;
}

/** Light a Bomb's fuse for `player`. Returns false when there is nothing to arm. */
function armBomb(sticker, player = currentPlayer) {
  if (!isUnarmedBomb(sticker)) return false;
  sticker.userData.armedBy = player;
  const token = sticker.userData.token;
  setBombArmed(token, true);
  markInput();
  // A small pop so the click feels like it did something.
  const start = performance.now();
  function frame(now) {
    if (sticker.userData.token !== token) return;
    const u = Math.min(1, (now - start) / 240);
    if (!token.userData.animating) token.scale.setScalar(1 + 0.16 * Math.sin(Math.PI * u));
    if (u < 1) requestAnimationFrame(frame);
    else if (!token.userData.animating) token.scale.setScalar(1);
  }
  requestAnimationFrame(frame);
  if (particlesEnabled) {
    stickerWorldPos(sticker, _partOrigin);
    stickerWorldNormal(sticker, _partNormal);
    spawnFlash(_partOrigin, _partNormal);
    spawnBurst(_partOrigin, _partNormal, BOMB_ORANGE, { count: 8, speed: 1.2, gravity: 0, life: 0.35, size: 0.07 });
  }
  return true;
}

/** The squares around a Bomb on its own face: 4 cardinal, or all 8 when `all`. */
function bombBlastSquares(sticker, all) {
  rebuildAdjacency();
  const cardinal = (cardNeighbors.get(sticker) || []).filter((nb) => sameFace(sticker, nb));
  if (!all) return cardinal;
  const diagonal = (diagNeighbors.get(sticker) || []).filter((nb) => sameFace(sticker, nb));
  return [...cardinal, ...diagonal];
}

/** The Bomb is gone in a flash and a burst of dark and orange pieces. */
function bombBurstVisual(sticker, token) {
  return new Promise((resolve) => {
    if (particlesEnabled) {
      stickerWorldPos(sticker, _partOrigin);
      stickerWorldNormal(sticker, _partNormal);
      spawnFlash(_partOrigin, _partNormal);
      spawnBurst(_partOrigin, _partNormal, BOMB_ORANGE, { count: 34, speed: 3.4, gravity: 5, life: 0.85, size: 0.2 });
      spawnBurst(_partOrigin, _partNormal, BOMB_COLOR, { count: 16, speed: 2.6, gravity: 6, life: 0.7, size: 0.16 });
      spawnDebris(_partOrigin, _partNormal, BOMB_COLOR);
    }
    if (!token) {
      resolve();
      return;
    }
    token.userData.animating = true;
    setBombArmed(token, false);
    const start = performance.now();
    function frame(now) {
      const u = Math.min(1, (now - start) / 320);
      const e = 1 - (1 - u) * (1 - u);
      token.scale.setScalar(1 + 0.7 * e);
      token.rotation.z = u * 0.4;
      setTokenOpacity(token, Math.max(0, 1 - u * u));
      if (u < 1) requestAnimationFrame(frame);
      else {
        if (token.parent) token.parent.remove(token);
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}

/**
 * A Bomb blast hitting `target`. A Square shield (empty, or with any shape
 * inside) takes the whole blast and breaks: the shape inside is not hurt.
 * Without a shield, any shape is destroyed completely in one go, even a
 * 2-HP Tough shape; another Bomb goes off (onto its 4 cardinal squares).
 * Resolves when the effects are done.
 */
function bombHit(target, source) {
  flashSticker(target, BOMB_ORANGE, 300);
  if (target.userData.shield) {
    shakeToken(target.userData.shield, 220);
    return breakShield(target);
  }
  if (!isOccupied(target) || target.userData.hp <= 0) return Promise.resolve();
  if (target.userData.token) shakeToken(target.userData.token, 220);
  target.userData.hp = 0;
  if (target.userData.shape === "bomb") return explodeBomb(target, false);
  return popDestroy(target);
}

/**
 * Blow a Bomb up. `armed` = it was armed (8 squares around it); otherwise it was
 * hit (4 cardinal squares). The Bomb leaves its square first. A Square shield
 * around an armed Bomb stays behind.
 */
async function explodeBomb(sticker, armed) {
  if (sticker.userData.shape !== "bomb") return;
  const token = sticker.userData.token;
  const targets = bombBlastSquares(sticker, armed);
  sticker.userData.token = null;
  sticker.userData.shape = null;
  sticker.userData.owner = null;
  sticker.userData.hp = 0;
  sticker.userData.placedAt = 0;
  sticker.userData.heading = 0;
  sticker.userData.armedBy = null;
  paintSticker(sticker, hoveredSticker === sticker);
  refreshElectric();
  const effects = [bombBurstVisual(sticker, token), ...targets.map((t) => bombHit(t, sticker))];
  await Promise.all(effects);
  refreshElectric();
}

/** The Bombs `player` has armed, oldest first. */
function armedBombsOf(player) {
  return stickers
    .filter((s) => s.userData.shape === "bomb" && s.userData.armedBy === player && !!s.userData.token)
    .sort((a, b) => a.userData.placedAt - b.userData.placedAt);
}

/** The start of `player`'s turn: every Bomb they armed explodes, one after the other. */
async function runArmedBombs(player) {
  rebuildBelts();
  for (const bomb of armedBombsOf(player)) {
    // Skip a Bomb that already went off in an earlier blast.
    if (bomb.userData.shape !== "bomb" || bomb.userData.armedBy !== player) continue;
    await explodeBomb(bomb, true);
    await delay(ATTACK_PAUSE_MS);
  }
  rebuildBelts();
  refreshElectric();
}

let placeCounter = 0; // grows with every placement; lower = survived longer
let placeHeading = 0; // which way a Rotate shape (Triangle) will face when placed

function placeShape(sticker, shapeId, player, heading = 0, stamp = true) {
  markInput();
  // Neutral shapes belong to no player once placed: the placer just puts
  // it down. Both sides can attack it. It still blocks the square.
  sticker.userData.owner = isNeutralShape(shapeId) ? null : player;
  sticker.userData.heading = isRotatableShape(shapeId) ? heading : 0;
  sticker.userData.placedAt = ++placeCounter;
  sticker.userData.shape = shapeId;
  sticker.userData.hp = SHAPES[shapeId].hp;
  sticker.userData.armedBy = null;
  paintSticker(sticker, hoveredSticker === sticker);

  if (sticker.userData.token) {
    sticker.remove(sticker.userData.token);
  }
  const token = makeShapeToken(shapeId, player, 1, sticker.userData.heading);
  sticker.add(token);
  sticker.userData.token = token;
  setTokenDamage(token, damageStageOf(sticker));
  if (stamp) stampToken(sticker, token);
  refreshElectric();
}

// --- Place stamp ---------------------------------------------------------------
// A new token drops onto its square like a rubber stamp: it starts a little
// above and bigger, falls with an ease-in (slow start, speeding up), squashes
// gently on impact, gives a small soft bounce, and settles.
// It only touches the token's z position and scale, so it ends exactly at the
// normal rest values. It takes STAMP_MS; after a player places, the attack
// phase and the turn change wait for it to finish plus STAMP_BEAT_MS.
const STAMP_MS = 550;
const STAMP_HEIGHT = 0.5; // how far above its rest spot the token starts
const STAMP_START_SCALE = 1.25;
const STAMP_FALL = 0.55; // the first 55% of the time (about 300 ms) is the fall
const STAMP_SQUASH_XY = 0.14; // how much wider the token gets at full squash
const STAMP_SQUASH_Z = 0.35; // how much flatter it gets at full squash
const STAMP_BEAT_MS = 100; // small pause after the stamp before anything else

let stampEndsAt = 0; // performance.now() time when the latest stamp finishes

/**
 * Squash amount after impact, s = 0..1 through the squash-and-settle part:
 * 0 at impact, up to about 0.67 (full squash), back through 0, a small
 * negative bounce (about -0.15), and back to 0 at the end. Smooth everywhere.
 */
function stampSquash(s) {
  return Math.sin(2 * Math.PI * s) * Math.pow(1 - s, 1.6);
}

function stampToken(sticker, token) {
  const restZ = token.position.z;
  const start = performance.now();
  stampEndsAt = start + STAMP_MS;
  let puffed = false;
  // Show the starting pose right away, so there is no one-frame flash at rest.
  token.position.z = restZ + STAMP_HEIGHT;
  token.scale.setScalar(STAMP_START_SCALE);

  function frame(now) {
    // Stop if the token is gone (destroyed, or the game was left).
    if ((sticker.userData.token !== token && sticker.userData.shield !== token) || !token.parent) return;
    const u = Math.min(1, (now - start) / STAMP_MS);
    if (u >= 1) {
      token.position.z = restZ;
      token.scale.set(1, 1, 1);
      return;
    }
    if (u < STAMP_FALL) {
      // Falling: ease-in (cubic), so it starts gently and speeds up toward the square.
      const k = u / STAMP_FALL;
      const left = 1 - k * k * k;
      token.position.z = restZ + STAMP_HEIGHT * left;
      token.scale.setScalar(1 + (STAMP_START_SCALE - 1) * left);
    } else {
      if (!puffed) {
        puffed = true;
        spawnStampPuff(sticker);
      }
      // Impact: gently wider and flatter, a small soft bounce, then rest.
      const s = (u - STAMP_FALL) / (1 - STAMP_FALL);
      const q = stampSquash(s);
      token.position.z = restZ;
      token.scale.set(1 + STAMP_SQUASH_XY * q, 1 + STAMP_SQUASH_XY * q, 1 - STAMP_SQUASH_Z * q);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/**
 * Milliseconds still to wait after a placement before the attack phase or the
 * turn change may start: the rest of the stamp plus a small beat.
 */
function stampWaitLeft() {
  return Math.max(0, stampEndsAt + STAMP_BEAT_MS - performance.now());
}

/** A tiny dust puff where the stamp lands (follows the Particle setting). */
function spawnStampPuff(sticker) {
  if (!particlesEnabled) return;
  stickerWorldPos(sticker, _partOrigin);
  stickerWorldNormal(sticker, _partNormal);
  spawnBurst(_partOrigin, _partNormal, new THREE.Color(0xfff7e8), {
    count: 6,
    speed: 0.7,
    gravity: 0,
    life: 0.3,
    size: 0.06,
  });
}

function clearStickerMark(sticker) {
  if (sticker.userData.token && sticker.userData.token.parent) {
    sticker.remove(sticker.userData.token);
  }
  sticker.userData.token = null;
  sticker.userData.owner = null;
  sticker.userData.shape = null;
  sticker.userData.hp = 0;
  sticker.userData.placedAt = 0;
  sticker.userData.heading = 0;
  sticker.userData.armedBy = null;
  removeShield(sticker);
  paintSticker(sticker, hoveredSticker === sticker);
}

function endTurn(options = {}) {
  const redeal = options.redeal === true;
  selectedShapeId = null;
  dropHorseSelection();
  const fromPlayer = currentPlayer;
  currentPlayer = 1 - currentPlayer;
  if (redeal) dealOffer();
  updateTurnUi();
  return renderHand({ from: fromPlayer, to: currentPlayer });
}

/**
 * Is there at least one live attacker of `attackerPlayer` with a victim in range?
 * Pass `only` (a Set of stickers) to look at just those attackers.
 */
function hasPendingAttacks(victimPlayer, attackerPlayer, only = null) {
  rebuildBelts();
  return stickers.some(
    (s) =>
      (only === null || only.has(s)) &&
      isLiveAttacker(s, attackerPlayer) &&
      attackTargetsFor(s).some((target) => isHittableBy(target, attackerPlayer)),
  );
}

/**
 * Get the offers (or the cancel button) out of the way for the attack phase:
 * the cards slide down while the space tint fades to neutral, exactly like
 * the first half of a normal turn change. They stay gone until the turn
 * changes.
 */
async function hideOffersForAttack() {
  const token = ++handToken; // cancels any slide still in progress
  const stillThis = () => token === handToken;
  selectedShapeId = null;
  dropHorseSelection();
  handMoving = true;
  const fromTint = snapshotSpace();
  const toNeutral = (p) => lerpSpace(fromTint, SPACE_NEUTRAL, p);
  if (handEl.querySelector(".shape-card")) {
    await slideOffersDown(toNeutral, stillThis);
  } else {
    // Only the cancel button was showing: just fade the tint on the same clock.
    await runSharedClock(OFFER_HIDE_MS, easeInCss, toNeutral, stillThis);
  }
  handEl.replaceChildren();
}

/**
 * After a place or a finished twist: the opponent's Plus and Cross attack
 * the player who just moved, then the turn and the space tint swap.
 * After a twist, `options.twistStrikers` is the set of stickers on the turned
 * slice: the mover's own attackers standing there strike first.
 */
/**
 * Right after the player places a shape, while the stamp is still playing:
 * the turn look passes to the next player. The placed shape's cancel button
 * (or any offer cards) slides down and the backdrop fades from the mover's
 * color to the next player's color. The next player's offers are not built
 * yet; they slide in after the stamp (and any attacks) are done.
 * `currentPlayer` itself does not change here, so the attack phase still
 * knows who moved.
 */
function handOverTurnLook() {
  const token = ++handToken; // cancels any slide still in progress
  const stillThis = () => token === handToken;
  selectedShapeId = null;
  dropHorseSelection();
  handMoving = true;
  const fromTint = snapshotSpace();
  const nextTint = SPACE_PLAYER[1 - currentPlayer];
  const toNext = (p) => lerpSpace(fromTint, nextTint, p);
  document.documentElement.style.setProperty("--player-color", PLAYER_COLOR_CSS[1 - currentPlayer]);
  const items = [...handEl.children];
  let slide;
  if (items.length === 0) {
    slide = runSharedClock(OFFER_HIDE_MS, easeInCss, toNext, stillThis);
  } else {
    const distance = (items[0].offsetHeight || 176) + 40;
    for (const item of items) item.style.pointerEvents = "none";
    slide = runSharedClock(
      OFFER_HIDE_MS,
      easeInCss,
      (p) => {
        for (const item of items) item.style.transform = "translateY(" + p * distance + "px)";
        toNext(p);
      },
      stillThis,
    );
  }
  slide.then(() => {
    if (!stillThis()) return;
    handEl.replaceChildren();
    handMoving = false;
  });
}

/**
 * After the player places a shape: the turn look goes to the next player
 * right away, then input is held while the stamp plays (plus a small beat),
 * then the usual attack phase / turn change runs. That turn change builds the
 * next player's offers and slides them in, so they are fully shown only after
 * the stamp has landed.
 */
async function finishPlace() {
  inputLocked = true;
  handOverTurnLook();
  await delay(stampWaitLeft());
  inputLocked = false;
  finishMove({ redeal: true });
}

/** A live Triangle of `player` (optionally only on `only`) with nothing hittable in range. */
function isIdleTriangle(sticker, player, only = null) {
  return (
    (only === null || only.has(sticker)) &&
    isLiveAttacker(sticker, player) &&
    sticker.userData.shape === "triangle" &&
    !attackTargetsFor(sticker).some((target) => isHittableBy(target, player))
  );
}

/**
 * The Triangles that get a turn when no attacks happen after a move:
 * the opponent's Triangles (their attack phase would run after the mover's
 * move), plus, after a twist, the mover's Triangles on the turned slice.
 */
function idleTrianglesToTurn(victim, attacker, strikers) {
  rebuildBelts();
  const list = stickers.filter((s) => isIdleTriangle(s, attacker));
  if (strikers !== null) list.push(...stickers.filter((s) => isIdleTriangle(s, victim, strikers)));
  return list;
}

/** Turn each of `player`'s idle Triangles (optionally only on `only`), one at a time. */
async function turnIdleTriangles(player, only = null) {
  rebuildBelts();
  const list = stickers
    .filter((s) => isIdleTriangle(s, player, only))
    .sort((a, b) => a.userData.placedAt - b.userData.placedAt);
  for (const tri of list) {
    if (!isIdleTriangle(tri, player, only)) continue;
    await turnTriangle(tri, tri.userData.token);
    await delay(ATTACK_PAUSE_MS);
  }
}

async function finishMove(options = {}) {
  if (inputLocked) return;
  inputLocked = true;
  dropHorseSelection();
  hideGhost();
  hideUnderAttack();
  const victim = currentPlayer;
  const attacker = 1 - currentPlayer;
  const strikers = options.twistStrikers || null;
  const hasStrike = strikers !== null && hasPendingAttacks(attacker, victim, strikers);
  // Bombs the next player armed go off at the start of their turn.
  const bombsDue = armedBombsOf(attacker).length > 0;
  if (!hasStrike && !bombsDue && !hasPendingAttacks(victim, attacker)) {
    // No attacks: the turn changes right away. Triangles that would have had
    // their turn in an attack phase still turn 90 degrees, smoothly, while
    // the turn changes (no black attack backdrop, no extra wait).
    const idleTurns = idleTrianglesToTurn(victim, attacker, strikers);
    inputLocked = false;
    endTurn({ redeal: options.redeal === true });
    for (const tri of idleTurns) turnTriangle(tri, tri.userData.token);
    return;
  }
  // Attacks: the offers stay hidden for the whole phase and slide back up
  // (with the next player's tint) once every attack is done. Input stays
  // locked until they are back.
  await hideOffersForAttack();
  // (a) The mover's moved attackers strike first (twist strike), then
  // (b) the opponent's attackers strike the mover as usual.
  // If the twist moved attackers but none of them can hit, the twist-strike
  // part is skipped, yet the mover's Triangles on the turned slice still turn.
  if (hasStrike) await runAttackPhase(attacker, victim, strikers);
  else if (strikers !== null) await turnIdleTriangles(victim, strikers);
  await runAttackPhase(victim, attacker);
  if (bombsDue) await runArmedBombs(attacker);
  await endTurn({ redeal: options.redeal === true });
  inputLocked = false;
}

updateTurnUi();
applyViewOffset();
requestAnimationFrame(applyViewOffset);

// --- Sensitivity settings ---------------------------------------------------
// A small gear button in the top-right corner opens a panel with one slider.
// The value scales both the layer twist and the look-around, and is saved.

const settingsButton = document.getElementById("settings-button");
const settingsPanel = document.getElementById("settings-panel");
const sensitivitySlider = document.getElementById("sensitivity-slider");
const sensitivityValue = document.getElementById("sensitivity-value");

function setSensitivity(value) {
  sensitivity = clampNumber(Number(value), SENSITIVITY_MIN, SENSITIVITY_MAX);
  sensitivitySlider.value = String(sensitivity);
  sensitivityValue.textContent = sensitivity.toFixed(2).replace(/0$/, "") + "×";
  try {
    localStorage.setItem(SENSITIVITY_KEY, String(sensitivity));
  } catch (error) {
    // Not saved; it still works for this visit.
  }
}

sensitivitySlider.min = String(SENSITIVITY_MIN);
sensitivitySlider.max = String(SENSITIVITY_MAX);
sensitivitySlider.step = "0.05";
setSensitivity(sensitivity);

sensitivitySlider.addEventListener("input", () => setSensitivity(sensitivitySlider.value));

function closeSettingsPanel() {
  settingsPanel.hidden = true;
  settingsButton.setAttribute("aria-expanded", "false");
  mainMenuButton.classList.remove("confirm");
  mainMenuButton.textContent = "Main menu";
}

settingsButton.addEventListener("click", () => {
  const open = settingsPanel.hidden;
  if (!open) {
    closeSettingsPanel();
    return;
  }
  settingsPanel.hidden = false;
  settingsButton.setAttribute("aria-expanded", "true");
  // Main menu only makes sense in a game, and not in the middle of an attack.
  mainMenuButton.hidden = screen !== "game";
  mainMenuButton.disabled = inputLocked;
});

// Idle spin: on/off, saved.
const idleToggle = document.getElementById("idle-toggle");
function setIdleSpin(on) {
  idleSpinEnabled = on;
  idleToggle.checked = on;
  // Off stops the game cube's idle spin at once. The menu cube is unaffected.
  if (!on) idleSpinAmount = 0;
  try {
    localStorage.setItem(IDLE_SPIN_KEY, on ? "on" : "off");
  } catch (error) {
    // Not saved; it still works for this visit.
  }
}
idleToggle.addEventListener("change", () => setIdleSpin(idleToggle.checked));
setIdleSpin(idleSpinEnabled);


const particlesToggle = document.getElementById("particles-toggle");
function setParticles(on) {
  particlesEnabled = on;
  particlesToggle.checked = on;
  try {
    localStorage.setItem(PARTICLES_KEY, on ? "on" : "off");
  } catch (error) {
    // Not saved; it still works for this visit.
  }
}
particlesToggle.addEventListener("change", () => setParticles(particlesToggle.checked));
setParticles(particlesEnabled);

// Controls: a window listing every control.
const controlsButton = document.getElementById("controls-button");
const controlsWindow = document.getElementById("controls-window");
controlsButton.addEventListener("click", () => {
  closeSettingsPanel();
  controlsWindow.hidden = false;
});

// Main menu (in game): asks twice, so a stray click cannot drop a game.
const mainMenuButton = document.getElementById("main-menu-button");
let mainMenuConfirmTimer = 0;
mainMenuButton.addEventListener("click", () => {
  if (inputLocked) return;
  if (!mainMenuButton.classList.contains("confirm")) {
    mainMenuButton.classList.add("confirm");
    mainMenuButton.textContent = "Leave game?";
    clearTimeout(mainMenuConfirmTimer);
    mainMenuConfirmTimer = setTimeout(() => {
      mainMenuButton.classList.remove("confirm");
      mainMenuButton.textContent = "Main menu";
    }, 3000);
    return;
  }
  clearTimeout(mainMenuConfirmTimer);
  closeSettingsPanel();
  leaveToTitle();
});

// Clicking anywhere else closes the panel.
document.addEventListener("pointerdown", (event) => {
  if (settingsPanel.hidden) return;
  if (settingsPanel.contains(event.target) || settingsButton.contains(event.target)) return;
  closeSettingsPanel();
});

// --- Hover and click --------------------------------------------------------
// Raycasting: we shoot a math "ray" from the camera through the mouse
// position and see which sticker plane it hits first, if any.
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();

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
function paintSticker(sticker) {
  const key = markKeyOf(sticker);
  sticker.userData.paintKey = key;
  const preview = previewState.get(sticker); // undefined, false (range) or true (hovered square)
  if (key === null && preview === undefined) {
    sticker.material.map = CUBE_STYLES[styleOfSticker(sticker)].wood
      ? woodTextures[sticker.id % woodTextures.length]
      : stickerTexture;
    sticker.material.color.copy(cellColorFor(sticker));
    return;
  }
  // The sticker becomes one flat color (white tint x a flat-color texture).
  let css = key !== null ? PAINT_CSS[key] : "#" + cellColorFor(sticker).getHexString();
  if (preview !== undefined) css = mixCss(css, PREVIEW_TINT_CSS[preview ? 1 : 0][currentPlayer], preview ? 0.92 : 0.7);
  sticker.material.map = textureForCss(css);
  sticker.material.color.setRGB(1, 1, 1);
}

function stickerFromObject(obj) {
  while (obj) {
    if (stickers.includes(obj)) return obj;
    obj = obj.parent;
  }
  return null;
}

function setHovered(sticker, event) {
  if (hoveredSticker !== sticker) {
    if (hoveredSticker) paintSticker(hoveredSticker, false);
    hoveredSticker = sticker;
    if (hoveredSticker) paintSticker(hoveredSticker, true);
    updateGhost();
  }
  const canPlace =
    (selectedShapeId !== null && canPlaceShapeOn(hoveredSticker, selectedShapeId)) ||
    (horseSel !== null && !!hoveredSticker && horseSel.targets.includes(hoveredSticker)) ||
    (horseSel === null && selectedShapeId === null && !inputLocked && isOwnHorse(hoveredSticker)) ||
    (horseSel === null && selectedShapeId === null && !inputLocked && isUnarmedBomb(hoveredSticker));
  renderer.domElement.style.cursor = canPlace ? "pointer" : "default";
  updateUnderAttackLabel(sticker, event);
}

// --- Adjacency, attacks, and electric rows ---------------------------------
// Neighbors are computed from each sticker's world position and normal, so
// they stay correct after a layer twist. Cardinal wraps across a cube edge
// (the other sticker on the same cubie). A diagonal that would leave a
// corner has no square, so it is skipped.

const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _tmpC = new THREE.Vector3();
const _tmpD = new THREE.Vector3();
const _tmpN = new THREE.Vector3();
const _tmpM = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();

function stickerWorldPos(sticker, target) {
  return sticker.getWorldPosition(target);
}

function stickerWorldNormal(sticker, target) {
  target.set(0, 0, 1);
  sticker.getWorldQuaternion(_tmpQ);
  target.applyQuaternion(_tmpQ).normalize();
  return target;
}

function cubieWorldPos(sticker, target) {
  return sticker.parent.getWorldPosition(target);
}

let cardNeighbors = new Map();
let diagNeighbors = new Map();

function rebuildAdjacency() {
  cardNeighbors = new Map();
  diagNeighbors = new Map();
  for (const s of stickers) {
    cardNeighbors.set(s, []);
    diagNeighbors.set(s, []);
  }

  const pos = stickers.map((s) => stickerWorldPos(s, new THREE.Vector3()));
  const nor = stickers.map((s) => stickerWorldNormal(s, new THREE.Vector3()));
  const cub = stickers.map((s) => cubieWorldPos(s, new THREE.Vector3()));

  for (let i = 0; i < stickers.length; i++) {
    for (let j = i + 1; j < stickers.length; j++) {
      const dotN = nor[i].dot(nor[j]);
      const dist = pos[i].distanceTo(pos[j]);
      if (dotN > 0.85) {
        // Same face.
        if (Math.abs(dist - SPACING) < 0.2) {
          cardNeighbors.get(stickers[i]).push(stickers[j]);
          cardNeighbors.get(stickers[j]).push(stickers[i]);
        } else if (Math.abs(dist - SPACING * Math.SQRT2) < 0.25) {
          diagNeighbors.get(stickers[i]).push(stickers[j]);
          diagNeighbors.get(stickers[j]).push(stickers[i]);
        }
      } else if (Math.abs(dotN) < 0.25) {
        // Perpendicular faces.
        if (stickers[i].parent === stickers[j].parent) {
          // Wrap across a cube edge: both stickers sit on the same cubie.
          cardNeighbors.get(stickers[i]).push(stickers[j]);
          cardNeighbors.get(stickers[j]).push(stickers[i]);
        } else {
          const delta = _tmpA.copy(cub[j]).sub(cub[i]);
          const cubDist = delta.length();
          if (
            Math.abs(cubDist - SPACING) < 0.2 &&
            Math.abs(delta.dot(nor[i])) < 0.2 &&
            Math.abs(delta.dot(nor[j])) < 0.2
          ) {
            // Diagonal wrap over a mid-edge. A corner's outward diagonal
            // has no cubie one step along the shared edge, so it is skipped.
            diagNeighbors.get(stickers[i]).push(stickers[j]);
            diagNeighbors.get(stickers[j]).push(stickers[i]);
          }
        }
      }
    }
  }
}

rebuildAdjacency();

function isStraightCardinal(a, b, c) {
  const na = stickerWorldNormal(a, new THREE.Vector3());
  const nb = stickerWorldNormal(b, new THREE.Vector3());
  const nc = stickerWorldNormal(c, new THREE.Vector3());
  const ca = cubieWorldPos(a, new THREE.Vector3());
  const cb = cubieWorldPos(b, new THREE.Vector3());
  const cc = cubieWorldPos(c, new THREE.Vector3());
  if (a.parent === b.parent) {
    // a -> b wrapped onto b's face; keep walking away from a's face.
    const expect = cb.clone().sub(na);
    return cc.distanceTo(expect) < 0.25 && nb.dot(nc) > 0.85;
  }
  if (b.parent === c.parent) {
    const expect = cb.clone().sub(nc);
    return ca.distanceTo(expect) < 0.25 && na.dot(nb) > 0.85;
  }
  if (na.dot(nb) > 0.85 && nb.dot(nc) > 0.85) {
    const pa = stickerWorldPos(a, new THREE.Vector3());
    const pb = stickerWorldPos(b, new THREE.Vector3());
    const pc = stickerWorldPos(c, new THREE.Vector3());
    const v1 = pb.clone().sub(pa);
    const v2 = pc.clone().sub(pb);
    const denom = v1.length() * v2.length();
    return denom > 1e-6 && v1.dot(v2) / denom > 0.85;
  }
  return false;
}

function unfoldPointOnto(src, dstFaceNormal, dstPos) {
  // Rotate src's center 90° around the shared cube-edge into dst's plane.
  const ns = stickerWorldNormal(src, new THREE.Vector3());
  const nd = dstFaceNormal.clone().normalize();
  if (ns.dot(nd) > 0.85) return stickerWorldPos(src, new THREE.Vector3());
  const k = _tmpA.crossVectors(ns, nd);
  if (k.lengthSq() < 1e-6) return stickerWorldPos(src, new THREE.Vector3());
  k.normalize();
  const half = SPACING + CUBIE_SIZE / 2; // 1.5 on a 3×3×3: the outer face plane
  const ps = stickerWorldPos(src, new THREE.Vector3());
  // Project onto the shared-edge line, then rotate the leftover 90°.
  const pivot = k.clone().multiplyScalar(ps.dot(k)).addScaledVector(ns, half).addScaledVector(nd, half);
  const rel = ps.clone().sub(pivot);
  const rotated = _tmpB.copy(k).cross(rel);
  return pivot.add(rotated);
}

function isStraightDiagonal(a, b, c) {
  const nb = stickerWorldNormal(b, new THREE.Vector3());
  const pb = stickerWorldPos(b, new THREE.Vector3());
  const paU = unfoldPointOnto(a, nb, pb);
  const pcU = unfoldPointOnto(c, nb, pb);
  const v1 = pb.clone().sub(paU);
  const v2 = pcU.clone().sub(pb);
  const denom = v1.length() * v2.length();
  return denom > 1e-6 && v1.dot(v2) / denom > 0.85;
}

function continueAlong(prev, cur, neighborMap, straightFn) {
  const cands = neighborMap.get(cur) || [];
  for (const nxt of cands) {
    if (nxt === prev) continue;
    if (straightFn(prev, cur, nxt)) return nxt;
  }
  return null;
}

function walkPath(start, first, neighborMap, straightFn) {
  const path = [start, first];
  let prev = start;
  let cur = first;
  for (let i = 0; i < 20; i++) {
    const nxt = continueAlong(prev, cur, neighborMap, straightFn);
    if (!nxt) return path;
    if (nxt === start) return path; // closed loop (caller will wrap)
    if (path.includes(nxt)) return path;
    path.push(nxt);
    prev = cur;
    cur = nxt;
  }
  return path;
}

function collectLoops(neighborMap, straightFn, expectedLength) {
  const loops = [];
  const seen = new Set();
  for (const start of stickers) {
    for (const first of neighborMap.get(start) || []) {
      const path = walkPath(start, first, neighborMap, straightFn);
      if (path.length !== expectedLength) continue;
      const closes =
        continueAlong(path[path.length - 2], path[path.length - 1], neighborMap, straightFn) ===
        path[0];
      if (!closes) continue;
      const key = path
        .map((s) => stickers.indexOf(s))
        .sort((a, b) => a - b)
        .join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      loops.push(path);
    }
  }
  return loops;
}

function collectFaceDiagonals() {
  // Bishop paths that run into a cube corner stop as a 3-sticker face diagonal.
  const runs = [];
  const seen = new Set();
  for (const start of stickers) {
    for (const first of diagNeighbors.get(start) || []) {
      const path = walkPath(start, first, diagNeighbors, isStraightDiagonal);
      if (path.length !== 3) continue;
      const na = stickerWorldNormal(path[0], new THREE.Vector3());
      const nb = stickerWorldNormal(path[1], new THREE.Vector3());
      const nc = stickerWorldNormal(path[2], new THREE.Vector3());
      if (na.dot(nb) < 0.85 || nb.dot(nc) < 0.85) continue;
      const key = path
        .map((s) => stickers.indexOf(s))
        .sort((a, b) => a - b)
        .join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      runs.push(path);
    }
  }
  return runs;
}

let straightBelts = [];
let diagonalBelts = [];
let faceDiagonals = [];

function rebuildBelts() {
  rebuildAdjacency();
  straightBelts = collectLoops(cardNeighbors, isStraightCardinal, 12);
  diagonalBelts = collectLoops(diagNeighbors, isStraightDiagonal, 9);
  faceDiagonals = collectFaceDiagonals();
}

rebuildBelts();

/** The world direction a Triangle faces (an axis direction lying in its face). */
function triangleDirection(sticker, out, heading = sticker.userData.heading || 0) {
  const h = heading * (Math.PI / 2);
  sticker.getWorldQuaternion(_tmpQ);
  return out.set(Math.sin(h), Math.cos(h), 0).applyQuaternion(_tmpQ).normalize();
}

const TRIANGLE_RANGE = 2; // squares it attacks straight ahead

/** True when two stickers sit on the same cube face (their outward normals match). */
function sameFace(a, b) {
  const na = stickerWorldNormal(a, new THREE.Vector3());
  const nb = stickerWorldNormal(b, new THREE.Vector3());
  return na.dot(nb) > 0.85;
}

/**
 * The 2 squares straight in front of a Triangle, along its facing.
 * Attacks stop at a cube edge: the line does not wrap onto the next face.
 * Neighbors are live, so this still follows twists.
 */
function triangleTargets(sticker, heading = sticker.userData.heading || 0) {
  const dir = triangleDirection(sticker, new THREE.Vector3(), heading);
  const normal = stickerWorldNormal(sticker, new THREE.Vector3());
  const line = [];
  let cur = sticker;
  for (let step = 0; step < TRIANGLE_RANGE; step++) {
    const here = stickerWorldPos(cur, new THREE.Vector3());
    let next = null;
    for (const nb of cardNeighbors.get(cur) || []) {
      const nbNormal = stickerWorldNormal(nb, new THREE.Vector3());
      if (nbNormal.dot(normal) >= 0.85) {
        // Same face: the neighbor straight ahead.
        const delta = stickerWorldPos(nb, new THREE.Vector3()).sub(here);
        if (delta.dot(dir) > SPACING * 0.8) {
          next = nb;
          break;
        }
      }
      // A neighbor across a cube edge is ignored, so the attack stops here.
    }
    if (!next) break;
    line.push(next);
    cur = next;
  }
  return line;
}

/**
 * The squares a shape on `sticker` attacks. By default it is the shape that
 * sits there; pass `shape` and `heading` to ask "what if I put this here?"
 * (used by the hover preview).
 */
function attackTargetsFor(
  sticker,
  shape = sticker.userData.shape,
  heading = sticker.userData.heading || 0,
) {
  // Attacks stay on the attacker's own face. The neighbor maps still include
  // squares across an edge, because electric rows use those wraps.
  if (shape === "plus") {
    return (cardNeighbors.get(sticker) || []).filter((nb) => sameFace(sticker, nb));
  }
  if (shape === "cross") {
    return (diagNeighbors.get(sticker) || []).filter((nb) => sameFace(sticker, nb));
  }
  if (shape === "triangle") return triangleTargets(sticker, heading);
  return [];
}

/** How many of the opponent's attackers would hit this square next phase. */
function underAttackCount(sticker) {
  if (!sticker) return 0;
  const victim = currentPlayer;
  const occupied = isOccupied(sticker);
  const neutral = occupied && isNeutralShape(sticker.userData.shape);
  // Empty squares count too: N is how many enemy attacks would hit a
  // shape if the current player placed one there. Occupied squares only
  // count when they already belong to the current player. Neutrals are
  // owned by no one, so attackers from both sides count.
  if (occupied && !neutral && sticker.userData.owner !== victim) return 0;
  const enemy = 1 - victim;
  let n = 0;
  for (const other of stickers) {
    const attackerPlayer = other.userData.owner;
    if (attackerPlayer !== 0 && attackerPlayer !== 1) continue;
    if (!isAttackerShape(other.userData.shape)) continue;
    if (!other.userData.token || other.userData.hp <= 0) continue;
    if (!neutral && attackerPlayer !== enemy) continue;
    if (attackTargetsFor(other).includes(sticker)) n += 1;
  }
  return n;
}

function hideUnderAttack() {
  underAttackEl.hidden = true;
}

function updateUnderAttackLabel(sticker, event) {
  // The label is part of "Square details": it only shows when that setting is on.
  if (!squareDetailsEnabled || !sticker || inputLocked || activeTwist !== null) {
    hideUnderAttack();
    return;
  }
  const n = underAttackCount(sticker);
  if (n < 1) {
    hideUnderAttack();
    return;
  }
  underAttackEl.hidden = false;
  underAttackEl.textContent = "Under attack ×" + n;
  if (event) {
    underAttackEl.style.left = event.clientX + "px";
    underAttackEl.style.top = event.clientY + "px";
  }
}


// --- Square details (Settings: "Square details", on by default) -------------
// When on, each square shows small markers for what is happening there:
//  - under attack: a small crosshair in the color of the player whose attacker
//    would hit it (one per attacking player).
// There is no support mechanic in the game yet, so no "supported" marker.
const SQUARE_DETAILS_KEY = "tictactoe2-square-details";
let squareDetailsEnabled = true;
try {
  squareDetailsEnabled = localStorage.getItem(SQUARE_DETAILS_KEY) !== "off";
} catch (error) {
  // Storage can be blocked; the default (on) is fine.
}

/** Which players have a live attacker aimed at this square (that could hit it). */
function attackingPlayersOf(sticker) {
  const found = [false, false];
  const occupied = isOccupied(sticker);
  for (const other of stickers) {
    const attackerPlayer = other.userData.owner;
    if (attackerPlayer !== 0 && attackerPlayer !== 1) continue;
    if (!isLiveAttacker(other, attackerPlayer)) continue;
    if (twistingStickers.has(other)) continue; // its range is hidden while its slice turns
    if (occupied && !isHittableBy(sticker, attackerPlayer)) continue;
    if (attackTargetsFor(other).includes(sticker)) found[attackerPlayer] = true;
  }
  return found;
}

let detailCrossTexture = null;
function getDetailCrossTexture() {
  if (detailCrossTexture) return detailCrossTexture;
  const size = 96;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const c = size / 2;
  const draw = (color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(c, c, size * 0.27, 0, Math.PI * 2);
    ctx.stroke();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath();
      ctx.moveTo(c + dx * size * 0.2, c + dy * size * 0.2);
      ctx.lineTo(c + dx * size * 0.44, c + dy * size * 0.44);
      ctx.stroke();
    }
  };
  draw("#141414", size * 0.17); // black cartoon outline
  draw("#ffffff", size * 0.085); // white core, tinted by the material color
  detailCrossTexture = new THREE.CanvasTexture(canvas);
  detailCrossTexture.colorSpace = THREE.SRGBColorSpace;
  detailCrossTexture.generateMipmaps = false;
  detailCrossTexture.minFilter = THREE.LinearFilter;
  return detailCrossTexture;
}

const DETAIL_SIZE = 0.2;
const DETAIL_GEO = new THREE.PlaneGeometry(DETAIL_SIZE, DETAIL_SIZE);

function makeDetailMarker(player) {
  const mesh = new THREE.Mesh(
    DETAIL_GEO,
    new THREE.MeshBasicMaterial({
      map: getDetailCrossTexture(),
      color: PLAYER_COLORS[player].clone(),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.renderOrder = 5;
  mesh.raycast = () => {};
  return mesh;
}

/** Update the small status markers on every square. */
function refreshSquareDetails() {
  for (const sticker of stickers) {
    let group = sticker.userData.details;
    const show =
      squareDetailsEnabled && screen === "game" && !twistingStickers.has(sticker);
    const players = show ? attackingPlayersOf(sticker) : [false, false];
    const list = [0, 1].filter((p) => players[p]);
    if (list.length === 0) {
      if (group) group.visible = false;
      continue;
    }
    if (!group) {
      group = new THREE.Group();
      group.name = "squareDetails";
      group.raycast = () => {};
      sticker.add(group);
      sticker.userData.details = group;
    }
    group.visible = true;
    // Rebuild the markers (at most two).
    for (const child of [...group.children]) group.remove(child);
    const half = STICKER_SIZE / 2;
    const inset = DETAIL_SIZE * 0.62;
    list.forEach((p, i) => {
      const marker = makeDetailMarker(p);
      // Top-left corner of the square; a second marker sits just below it.
      marker.position.set(-half + inset, half - inset - i * (DETAIL_SIZE + 0.02), 0.012);
      group.add(marker);
    });
  }
}

const squareDetailsToggle = document.getElementById("square-details-toggle");
function setSquareDetails(on) {
  squareDetailsEnabled = on;
  if (!on) hideUnderAttack(); // switching off while the label shows hides it right away
  if (squareDetailsToggle) squareDetailsToggle.checked = on;
  try {
    localStorage.setItem(SQUARE_DETAILS_KEY, on ? "on" : "off");
  } catch (error) {
    // Not saved; it still works for this visit.
  }
  refreshSquareDetails();
}
if (squareDetailsToggle) {
  squareDetailsToggle.addEventListener("change", () => setSquareDetails(squareDetailsToggle.checked));
}

// --- Electric lines ---------------------------------------------------------
// Any run of 3 or more of one player's marks in a row (wrapping on a belt)
// gets a glow on each mark and a zig-zag bolt between neighbors. This is
// only a visual for now; the game does not end yet.

const electricRuns = []; // { player, stickers: Sticker[], closed }
// While a slice is turning, the marks on it (every sticker of its cubies) hide
// their attack range and any electric row they are part of. They come back,
// recomputed for the new positions, when the turn ends.
let twistingStickers = new Set();

// Apply the saved Square details setting (after twistingStickers exists).
setSquareDetails(squareDetailsEnabled);

function ownerForElectric(sticker) {
  const owner = sticker.userData.owner;
  if (owner !== 0 && owner !== 1) return null;
  // Neutral shapes do not count toward electric rows; they just sit in the way.
  if (isNeutralShape(sticker.userData.shape)) return null;
  return owner;
}

function runsOnPath(path, wrap) {
  const n = path.length;
  if (n < 3) return;
  const owners = path.map(ownerForElectric);
  const takeRun = (start, length, player) => {
    const cells = [];
    for (let k = 0; k < length; k++) cells.push(path[(start + k) % n]);
    // A closed loop (the whole belt) has no ends; any other run has two.
    electricRuns.push({ player, stickers: cells, closed: wrap && length === n });
  };
  if (wrap) {
    // Flatten the circular path so a run that crosses the seam is one run.
    let shift = 0;
    if (owners[0] !== null && owners[0] === owners[n - 1]) {
      while (shift < n && owners[shift] === owners[0]) shift += 1;
    }
    let i = 0;
    while (i < n) {
      const idx = (shift + i) % n;
      const p = owners[idx];
      if (p !== 0 && p !== 1) {
        i += 1;
        continue;
      }
      let len = 1;
      while (len < n - i && owners[(shift + i + len) % n] === p) len += 1;
      if (len >= 3) takeRun((shift + i) % n, len, p);
      i += len;
    }
  } else {
    let i = 0;
    while (i < n) {
      const p = owners[i];
      if (p !== 0 && p !== 1) {
        i += 1;
        continue;
      }
      let len = 1;
      while (i + len < n && owners[i + len] === p) len += 1;
      if (len >= 3) takeRun(i, len, p);
      i += len;
    }
  }
}

// --- Attack range paint ------------------------------------------------------
// Every placed Attacker paints every square it attacks in its player's color.
// A shape also paints its own square, except Neutral shapes (they do not mark
// the square for you). A square painted by both players shows the two colors
// mixed. Circles have no range, so only their own square is painted. Rebuilt
// whenever shapes are placed, destroyed or moved.
function refreshRangePaint() {
  for (const sticker of stickers) sticker.userData.rangeFlags = null;
  for (const sticker of stickers) {
    const player = sticker.userData.owner;
    if (player !== 0 && player !== 1) continue;
    if (!sticker.userData.token || sticker.userData.hp <= 0) continue;
    if (twistingStickers.has(sticker)) continue; // its range is hidden while its slice turns
    for (const target of attackTargetsFor(sticker)) {
      if (twistingStickers.has(target)) continue; // so is range painted onto the turning slice
      if (!target.userData.rangeFlags) target.userData.rangeFlags = [false, false];
      target.userData.rangeFlags[player] = true;
    }
  }
  for (const sticker of stickers) paintSticker(sticker, false);
}

// --- Hover preview ------------------------------------------------------------
// With a shape selected, hovering an empty square outlines that square and the
// squares the shape would attack from there (using the Triangle's current
// facing), in the current player's color. It is a brighter, outlined overlay
// so it never looks like the permanent paint.
// While previewing, the sticker itself shows a brighter tint of the current
// player's color mixed over whatever it shows now (the same no-overlay trick as
// the marks). The hovered square is stronger than the range squares.
const previewState = new Map(); // sticker -> true (hovered square) or false (range square)
const PREVIEW_TINT_CSS = [0.3, 0.45].map((t) => PLAYER_COLOR_CSS.map((css) => mixCss(css, "#ffffff", t)));

function hidePreview() {
  if (previewState.size === 0) return;
  const old = [...previewState.keys()];
  previewState.clear();
  for (const sticker of old) paintSticker(sticker);
}

/** Preview `sticker` and the squares `shapeId` would attack from it. */
function showPreview(sticker, shapeId, heading) {
  hidePreview();
  for (const target of attackTargetsFor(sticker, shapeId, heading)) previewState.set(target, false);
  previewState.set(sticker, true);
  for (const target of previewState.keys()) paintSticker(target);
}

function refreshElectric() {
  electricRuns.length = 0;
  for (const belt of straightBelts) runsOnPath(belt, true);
  for (const belt of diagonalBelts) runsOnPath(belt, true);
  for (const path of faceDiagonals) runsOnPath(path, false);
  if (twistingStickers.size > 0) {
    // Any row that touches a mark on the turning slice is hidden until the turn ends.
    for (let i = electricRuns.length - 1; i >= 0; i--) {
      if (electricRuns[i].stickers.some((s) => twistingStickers.has(s))) electricRuns.splice(i, 1);
    }
  }
  rebuildElectricMeshes();
  refreshRangePaint();
  refreshSquareDetails();
}

// Each bolt is three stacked tubes: a soft wide glow in the player's color,
// a black cartoon outline, and a bright core. Real geometry (not 1px lines),
// so the thickness is the same on every screen.
const BOLT_CORE_RADIUS = 0.048;
const BOLT_OUTLINE_RADIUS = 0.068;
const BOLT_GLOW_RADIUS = 0.15;
const BOLT_LIFT = SHAPE_LIFT + SHAPE_DEPTH + 0.08; // how far the bolt floats off the face
const BOLT_ZIG = 0.05; // sideways wiggle of the zig-zag
const BOLT_RADIAL = 6;

// Electric lines: a bright player-colored core, a black outline, a soft glow.
const _boltCoreMats = PLAYER_COLORS.map(
  (color) =>
    new THREE.MeshBasicMaterial({
      color: color.clone().lerp(new THREE.Color(0xffffff), 0.6),
      toneMapped: false,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    }),
);
const _boltGlowMats = PLAYER_COLORS.map(
  (color) =>
    new THREE.MeshBasicMaterial({
      color: color.clone(),
      toneMapped: false,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
);
const _boltOutlineMats = PLAYER_RIM_COLORS.map(
  (color) =>
    new THREE.MeshBasicMaterial({
      color: color.clone(),
      toneMapped: false,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
);

function clearElectricMeshes() {
  while (electricGroup.children.length) {
    const child = electricGroup.children[0];
    electricGroup.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.userData && child.userData.kind === "orb") {
      child.traverse((part) => {
        if (part.geometry) part.geometry.dispose();
        if (part.material) part.material.dispose();
      });
    }
  }
}

// A tesla orb sits at each end of an electric row (3 or more): a glowing sphere
// with a black cartoon outline and a soft halo, clearly bigger than the little
// ring on each mark in the row. It is plain meshes (no particles), so the
// Particle setting does not affect it.
const ORB_RADIUS = 0.3;
const ORB_GEO = new THREE.SphereGeometry(ORB_RADIUS, 24, 16);
const ORB_OUTLINE_GEO = new THREE.SphereGeometry(ORB_RADIUS + 0.04, 24, 16);
const ORB_CORE_GEO = new THREE.SphereGeometry(ORB_RADIUS * 0.45, 16, 12);

function makeTeslaOrb(sticker, player) {
  const group = new THREE.Group();
  group.userData = { kind: "orb", sticker, player };
  const color = PLAYER_COLORS[player];
  const outline = new THREE.Mesh(
    ORB_OUTLINE_GEO,
    new THREE.MeshBasicMaterial({ color: 0x141414, toneMapped: false, side: THREE.BackSide }),
  );
  outline.name = "orbOutline";
  const shell = new THREE.Mesh(
    ORB_GEO,
    new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), 0.25), toneMapped: false }),
  );
  shell.name = "orbShell";
  const core = new THREE.Mesh(
    ORB_CORE_GEO,
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  );
  core.name = "orbCore";
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: starDot,
      color: color.clone(),
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  halo.scale.set(1.5, 1.5, 1);
  halo.name = "orbHalo";
  for (const part of [outline, shell, core, halo]) part.raycast = () => {};
  outline.renderOrder = 6;
  shell.renderOrder = 7;
  core.renderOrder = 8;
  halo.renderOrder = 6;
  group.add(halo, outline, shell, core);
  group.raycast = () => {};
  return group;
}

/** A point floating just off a sticker's face. */
function boltPoint(sticker, target) {
  stickerWorldPos(sticker, target);
  stickerWorldNormal(sticker, _tmpN);
  return target.addScaledVector(_tmpN, BOLT_LIFT);
}

/**
 * If a and b sit on different faces, the point on their shared cube edge that
 * the bolt should bend through (floating the same height above both faces).
 * Returns null when they share a face.
 */
function boltEdgePoint(a, b) {
  const na = stickerWorldNormal(a, new THREE.Vector3());
  const nb = stickerWorldNormal(b, new THREE.Vector3());
  if (Math.abs(na.dot(nb)) > 0.85) return null;
  const pa = stickerWorldPos(a, new THREE.Vector3());
  const pb = stickerWorldPos(b, new THREE.Vector3());
  const mid = pa.clone().add(pb).multiplyScalar(0.5);
  // Project the midpoint onto both face planes: that lands on the shared edge.
  const edge = mid
    .clone()
    .addScaledVector(na, na.dot(pa.clone().sub(mid)))
    .addScaledVector(nb, nb.dot(pb.clone().sub(mid)));
  // Float it off both faces by the same lift as the bolt ends.
  return edge.addScaledVector(na, BOLT_LIFT).addScaledVector(nb, BOLT_LIFT);
}

const BOLT_BEND_RADIUS = 0.2; // how far before/after the edge the rounded bend starts
const BOLT_BEND_STEPS = 9; // points along the rounded bend

/**
 * A clean (no jitter) path from pa to pb. When the marks are on different
 * faces, it runs through the shared edge point `edge` but rounds the corner
 * with a quadratic curve (edge = control point). The curve stays above both
 * faces, so it never dips into the cube frame. Each point also carries the
 * face normal ("up") it is hovering over, which the jitter uses.
 */
function cleanBoltPath(pa, edge, pb, na, nb) {
  const pts = [];
  const ups = [];
  const addLeg = (from, to, up, skipFirst) => {
    const len = from.distanceTo(to);
    const steps = Math.max(1, Math.round(len / 0.09));
    for (let i = skipFirst ? 1 : 0; i <= steps; i++) {
      pts.push(from.clone().lerp(to, i / steps));
      ups.push(up.clone());
    }
  };
  if (!edge) {
    addLeg(pa, pb, na, false);
    return { pts, ups };
  }
  const lenA = pa.distanceTo(edge);
  const lenB = pb.distanceTo(edge);
  // The bend never takes more than 45% of either leg, and never so much that
  // it would sink below the face (the curve dips by about r/4 of the lift).
  const r = Math.min(BOLT_BEND_RADIUS, lenA * 0.45, lenB * 0.45, BOLT_LIFT * 0.8);
  const A = edge.clone().add(pa.clone().sub(edge).setLength(r));
  const B = edge.clone().add(pb.clone().sub(edge).setLength(r));
  addLeg(pa, A, na, false);
  for (let i = 1; i <= BOLT_BEND_STEPS; i++) {
    const k = i / (BOLT_BEND_STEPS + 1);
    // Quadratic Bezier A -> edge -> B.
    const p = A.clone().multiplyScalar((1 - k) * (1 - k))
      .addScaledVector(edge, 2 * (1 - k) * k)
      .addScaledVector(B, k * k);
    pts.push(p);
    ups.push(na.clone().lerp(nb, k).normalize());
  }
  addLeg(B, pb, nb, false);
  return { pts, ups };
}

/** The full bolt path between two neighboring marks: a smooth bend over a shared edge, with zig-zag jitter. */
function boltPolyline(a, b, phase) {
  const pa = boltPoint(a, new THREE.Vector3());
  const pb = boltPoint(b, new THREE.Vector3());
  const edge = boltEdgePoint(a, b);
  const na = stickerWorldNormal(a, new THREE.Vector3());
  const nb = stickerWorldNormal(b, new THREE.Vector3());
  const { pts, ups } = cleanBoltPath(pa, edge, pb, na, nb);
  const n = pts.length;
  // Distance along the path, so the jitter has the same wavelength everywhere.
  const along = [0];
  for (let i = 1; i < n; i++) along.push(along[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = along[n - 1] || 1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const tan = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
    const side = tan.cross(ups[i]);
    if (side.lengthSq() < 1e-8) {
      out.push(pts[i]);
      continue;
    }
    side.normalize();
    // The wiggle fades to nothing at both ends, so joints stay clean.
    const k = along[i] / total;
    const wave = Math.sin(along[i] * 9 + phase) * Math.sin(k * Math.PI);
    out.push(pts[i].clone().addScaledVector(side, wave * BOLT_ZIG));
  }
  return out;
}

/** A round tube along a polyline (parallel-transported frames, so no twisting). */
function polylineTube(points, radius) {
  const n = points.length;
  if (n < 2) return new THREE.BufferGeometry();
  const positions = [];
  const indices = [];
  const tangents = [];
  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    tangents.push(next.clone().sub(prev).normalize());
  }
  let normal = new THREE.Vector3(0, 1, 0);
  if (Math.abs(tangents[0].dot(normal)) > 0.9) normal.set(1, 0, 0);
  normal = normal.sub(tangents[0].clone().multiplyScalar(normal.dot(tangents[0]))).normalize();
  for (let i = 0; i < n; i++) {
    const tan = tangents[i];
    normal.sub(tan.clone().multiplyScalar(normal.dot(tan)));
    if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0).cross(tan);
    normal.normalize();
    const binormal = tan.clone().cross(normal);
    for (let r = 0; r < BOLT_RADIAL; r++) {
      const angle = (r / BOLT_RADIAL) * Math.PI * 2;
      const c = Math.cos(angle) * radius;
      const s = Math.sin(angle) * radius;
      positions.push(
        points[i].x + normal.x * c + binormal.x * s,
        points[i].y + normal.y * c + binormal.y * s,
        points[i].z + normal.z * c + binormal.z * s,
      );
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let r = 0; r < BOLT_RADIAL; r++) {
      const r2 = (r + 1) % BOLT_RADIAL;
      const a = i * BOLT_RADIAL + r;
      const b = i * BOLT_RADIAL + r2;
      const c = (i + 1) * BOLT_RADIAL + r;
      const d = (i + 1) * BOLT_RADIAL + r2;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

function rebuildElectricMeshes() {
  clearElectricMeshes();
  for (const run of electricRuns) {
    for (let i = 0; i < run.stickers.length - 1; i++) {
      const a = run.stickers[i];
      const b = run.stickers[i + 1];
      const phase = i * 1.3;
      const points = boltPolyline(a, b, phase);
      const layers = [
        { radius: BOLT_GLOW_RADIUS, mat: _boltGlowMats[run.player], order: 3, kind: "glowTube" },
        { radius: BOLT_OUTLINE_RADIUS, mat: _boltOutlineMats[run.player], order: 4, kind: "outlineTube" },
        { radius: BOLT_CORE_RADIUS, mat: _boltCoreMats[run.player], order: 5, kind: "coreTube" },
      ];
      for (const layer of layers) {
        const mesh = new THREE.Mesh(polylineTube(points, layer.radius), layer.mat);
        mesh.renderOrder = layer.order;
        mesh.frustumCulled = false;
        mesh.raycast = () => {};
        mesh.userData = { a, b, phase, player: run.player, radius: layer.radius, kind: layer.kind };
        electricGroup.add(mesh);
      }
    }
    // Soft halo rings sitting just above each marked square in the run.
    for (const sticker of run.stickers) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.03, 6, 24),
        new THREE.MeshBasicMaterial({
          color: PLAYER_COLORS[run.player],
          toneMapped: false,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
        }),
      );
      ring.raycast = () => {};
      ring.userData = { kind: "glow", sticker, player: run.player };
      electricGroup.add(ring);
    }
    // A bigger tesla orb at each end of a row that has ends.
    if (!run.closed && run.stickers.length >= 3) {
      const first = run.stickers[0];
      const last = run.stickers[run.stickers.length - 1];
      for (const end of first === last ? [first] : [first, last]) {
        electricGroup.add(makeTeslaOrb(end, run.player));
      }
    }
  }
}

function updateElectricFx(time) {
  // The three tubes of one bolt share a path; build it once per frame per bolt.
  let lastKey = null;
  let points = null;
  for (const child of electricGroup.children) {
    const data = child.userData;
    if (data.kind === "glow" && data.sticker) {
      const sticker = data.sticker;
      stickerWorldPos(sticker, child.position);
      stickerWorldNormal(sticker, _tmpN);
      child.position.addScaledVector(_tmpN, SHAPE_LIFT + SHAPE_DEPTH + 0.05);
      // Face the ring outward with the sticker.
      child.quaternion.copy(sticker.getWorldQuaternion(_tmpQ));
      const pulse = 0.85 + 0.15 * Math.sin(time * 8 + child.position.x * 3);
      child.scale.setScalar(pulse);
      if (child.material) child.material.opacity = 0.45 + 0.35 * (0.5 + 0.5 * Math.sin(time * 10));
    } else if (data.kind === "orb" && data.sticker) {
      const sticker = data.sticker;
      stickerWorldPos(sticker, child.position);
      stickerWorldNormal(sticker, _tmpN);
      child.position.addScaledVector(_tmpN, BOLT_LIFT + 0.12);
      const beat = 1 + 0.1 * Math.sin(time * 7 + sticker.id);
      child.scale.setScalar(beat);
      const halo = child.getObjectByName("orbHalo");
      if (halo) halo.material.opacity = 0.55 + 0.3 * (0.5 + 0.5 * Math.sin(time * 9 + sticker.id));
    } else if (data.a && data.b) {
      const key = data.a.id + "-" + data.b.id + "-" + data.phase;
      if (key !== lastKey) {
        points = boltPolyline(data.a, data.b, data.phase + time * 9);
        lastKey = key;
      }
      child.geometry.dispose();
      child.geometry = polylineTube(points, data.radius);
    }
  }
  // The materials are shared between bolts, so flicker them once.
  const flicker = 0.85 + 0.15 * Math.abs(Math.sin(time * 14));
  for (const mat of _boltCoreMats) mat.opacity = flicker;
  for (const mat of _boltGlowMats) mat.opacity = 0.3 + 0.12 * Math.abs(Math.sin(time * 9));
}

// --- Attack phase -----------------------------------------------------------
// Plus and Cross: one single full spin (360 degrees) flat on the surface: no
// lift, no scale, no slam. The hit (damage + particles) lands the moment the
// spin finishes. Triangle: it slides back a little (flat on the surface, away
// from the way it faces), then lunges forward to its spot, and the hit lands
// on that forward strike, then it turns 90 degrees clockwise (flat, as seen from
// outside the face) and keeps the new facing. With nothing to hit it is skipped and
// does not turn. Attackers go one at a time.
const ATTACK_MS = 400; // the spin, eased in and out
const ATTACK_SPIN_TURNS = 1; // exactly one full turn
const TRIANGLE_PULL_MS = 240; // slide back (ease-out)
const TRIANGLE_LUNGE_MS = 160; // lunge forward (ease-in), hit at the end
const TRIANGLE_PULL_DISTANCE = 0.26; // how far it slides back
const TRIANGLE_TURN_MS = 150; // the quarter turn after its attack (clockwise, flat)
const ATTACK_PAUSE_MS = 200; // short breather before the next attacker

// --- Particles (flat cartoon bursts, pooled, unlit) -------------------------
const PARTICLE_POOL_SIZE = 96;
const particleGroup = new THREE.Group();
scene.add(particleGroup);
const particlePool = [];
const _partOrigin = new THREE.Vector3();
const _partNormal = new THREE.Vector3();
const _partTangent = new THREE.Vector3();
const _partBitangent = new THREE.Vector3();
const _partSide = new THREE.Vector3();
const _partDir = new THREE.Vector3();
const _partFrom = new THREE.Vector3();

function initParticlePool() {
  for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
    const mat = new THREE.SpriteMaterial({
      map: blobTextures[i % blobTextures.length],
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 1,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.raycast = () => {};
    sprite.renderOrder = 5;
    particleGroup.add(sprite);
    particlePool.push({
      mesh: sprite,
      active: false,
      vel: new THREE.Vector3(),
      gravity: 0,
      life: 0,
      maxLife: 1,
      spin: 0,
      baseScale: 0.1,
    });
  }
}
initParticlePool();

function takeParticle() {
  for (const p of particlePool) {
    if (!p.active) return p;
  }
  return null;
}

/**
 * Spawn a burst of flat cartoon blobs at `origin`, flying out along and
 * off the face (`normal`). `color` tints the shards; some are black or
 * white. Destroy bursts are bigger, faster, and fall with gravity.
 */
function spawnBurst(origin, normal, color, options) {
  const count = options.count;
  const speed = options.speed;
  const gravity = options.gravity;
  const life = options.life;
  const size = options.size;
  _partNormal.copy(normal).normalize();
  _partTangent.set(1, 0, 0);
  if (Math.abs(_partNormal.dot(_partTangent)) > 0.8) _partTangent.set(0, 0, 1);
  _partTangent.cross(_partNormal).normalize();
  _partBitangent.crossVectors(_partNormal, _partTangent).normalize();
  if (options.direction) _partSide.crossVectors(_partNormal, options.direction).normalize();

  for (let i = 0; i < count; i++) {
    const p = takeParticle();
    if (!p) break;
    if (options.direction) {
      // A spray: mostly along `direction` (in the face), fanned out by
      // `spread` radians and lifting a little off the surface.
      const angle = (Math.random() * 2 - 1) * options.spread;
      const out = 0.75 + Math.random() * 0.75;
      const lift = 0.2 + Math.random() * 0.5;
      p.vel
        .copy(options.direction)
        .multiplyScalar(Math.cos(angle) * out)
        .addScaledVector(_partSide, Math.sin(angle) * out)
        .addScaledVector(_partNormal, lift)
        .multiplyScalar(speed * (0.7 + Math.random() * 0.6));
    } else {
      // A burst in every direction.
      const angle = Math.random() * Math.PI * 2;
      const out = 0.35 + Math.random();
      const lift = 0.4 + Math.random() * 0.9;
      p.vel
        .copy(_partTangent)
        .multiplyScalar(Math.cos(angle) * out)
        .addScaledVector(_partBitangent, Math.sin(angle) * out)
        .addScaledVector(_partNormal, lift)
        .multiplyScalar(speed * (0.65 + Math.random() * 0.7));
    }
    p.mesh.position.copy(origin).addScaledVector(_partNormal, 0.08);
    p.gravity = gravity;
    p.maxLife = life * (0.7 + Math.random() * 0.5);
    p.life = p.maxLife;
    p.spin = (Math.random() - 0.5) * 10;
    p.baseScale = size * (0.6 + Math.random() * 0.8);
    p.mesh.scale.setScalar(p.baseScale);
    // Mostly the hit shape's color; a few black ink dots and a white spark.
    const roll = Math.random();
    if (roll < 0.12) p.mesh.material.color.set(0x141414);
    else if (roll < 0.2) p.mesh.material.color.set(0xfff7e8);
    else if (roll < 0.4) p.mesh.material.color.copy(color).multiplyScalar(0.7);
    else p.mesh.material.color.copy(color);
    p.mesh.material.opacity = 1;
    p.mesh.material.map = blobTextures[Math.floor(Math.random() * blobTextures.length)];
    p.mesh.visible = true;
    p.active = true;
  }
}

/** A short white flash on a hit or destroy. */
function spawnFlash(origin, normal) {
  const p = takeParticle();
  if (!p) return;
  p.mesh.position.copy(origin).addScaledVector(normal, 0.1);
  p.vel.set(0, 0, 0);
  p.gravity = 0;
  p.maxLife = 0.18;
  p.life = p.maxLife;
  p.spin = 0;
  p.baseScale = 0.42;
  p.mesh.scale.setScalar(p.baseScale);
  p.mesh.material.color.set(0xffffff);
  p.mesh.material.map = blobTextures[3];
  p.mesh.material.opacity = 1;
  p.mesh.visible = true;
  p.active = true;
}

/**
 * A damaged (not destroyed) shape: the burst sprays away from the attacker,
 * along the direction from attacker to victim within the victim's face.
 */
function spawnHitBurst(sticker, attacker) {
  if (!particlesEnabled) return;
  const owner = sticker.userData.owner;
  const color = tokenColorFor(sticker.userData.shape, owner === 0 || owner === 1 ? owner : currentPlayer);
  stickerWorldPos(sticker, _partOrigin);
  stickerWorldNormal(sticker, _partNormal);

  let direction = null;
  if (attacker) {
    stickerWorldPos(attacker, _partFrom);
    _partDir.copy(_partOrigin).sub(_partFrom);
    _partDir.addScaledVector(_partNormal, -_partDir.dot(_partNormal)); // flatten into the victim's face
    if (_partDir.lengthSq() > 1e-6) direction = _partDir.normalize();
  }
  if (direction) {
    // Start at the side the attack came from, so it reads as a spray out of the hit.
    _partOrigin.addScaledVector(direction, -0.2);
  }
  spawnFlash(_partOrigin, _partNormal);
  spawnBurst(_partOrigin, _partNormal, color, {
    count: 14,
    speed: 2.4,
    gravity: 3.5,
    life: 0.5,
    size: 0.14,
    direction,
    spread: 0.5,
  });
}

/** A destroyed shape: a bigger burst of chunks in every direction. */
function spawnDestroyBurst(sticker) {
  if (!particlesEnabled) return;
  const owner = sticker.userData.owner;
  const color = tokenColorFor(sticker.userData.shape, owner === 0 || owner === 1 ? owner : currentPlayer);
  stickerWorldPos(sticker, _partOrigin);
  stickerWorldNormal(sticker, _partNormal);
  spawnFlash(_partOrigin, _partNormal);
  spawnBurst(_partOrigin, _partNormal, color, {
    count: 26,
    speed: 2.9,
    gravity: 7.5,
    life: 0.75,
    size: 0.17,
  });
  spawnDebris(_partOrigin, _partNormal, color);
}

// --- Destroy debris (small tumbling chunks, pooled) ---------------------------
// When a shape is destroyed (or a Square shield breaks), little 3D pieces in
// its color break off and drift slowly out into space, like a weightless
// breakup: medium chunks, small jagged chunks and tiny tumbling shards.
// Very low drag, so they keep coasting gently away instead of stopping next
// to the cube, and they fade out smoothly near the end of their life.
// The pieces live in a pool made once (like the particles), so nothing is
// created or thrown away during play. They run on their own clock inside
// updateDebris, so the attack phase never waits for them.
const DEBRIS_POOL_SIZE = 150;
const DEBRIS_DRAG = 0.22; // very low: the pieces keep coasting slowly (per second)
const debrisGroup = new THREE.Group();
scene.add(debrisGroup);
const debrisPool = [];
// 0: chunk (tetrahedron), 1: slab, 2: small jagged shard (stretched tetrahedron)
const _debrisGeoms = [
  new THREE.TetrahedronGeometry(1),
  new THREE.BoxGeometry(1.2, 0.8, 0.6),
  new THREE.TetrahedronGeometry(1).scale(0.55, 1.5, 0.7),
];

function initDebrisPool() {
  for (let i = 0; i < DEBRIS_POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(_debrisGeoms[i % _debrisGeoms.length], mat);
    mesh.visible = false;
    mesh.raycast = () => {};
    mesh.renderOrder = 4;
    debrisGroup.add(mesh);
    debrisPool.push({
      mesh,
      active: false,
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      drag: DEBRIS_DRAG,
      life: 0,
      maxLife: 1,
      baseScale: 0.1,
    });
  }
}
initDebrisPool();

/** Hide every chunk at once (new game, or back to the title). */
function clearDebris() {
  for (const d of debrisPool) {
    d.active = false;
    d.mesh.visible = false;
  }
}

/**
 * Pieces of a destroyed shape at `origin`, drifting out along and off the
 * face (`normal`) in `color`. Three kinds per breakup:
 *   medium chunks (7), small jagged chunks (11), tiny shards (8) = 26 pieces.
 * Medium and small pieces last ~2.5 to 3.6 s; tiny shards drift a bit longer,
 * ~3.2 to 4.0 s. All fade smoothly over the last ~35% of their life.
 */
function spawnDebris(origin, normal, color) {
  _partNormal.copy(normal).normalize();
  _partTangent.set(1, 0, 0);
  if (Math.abs(_partNormal.dot(_partTangent)) > 0.8) _partTangent.set(0, 0, 1);
  _partTangent.cross(_partNormal).normalize();
  _partBitangent.crossVectors(_partNormal, _partTangent).normalize();

  const medium = 7;
  const small = 11;
  const tiny = 8;
  const total = medium + small + tiny;
  for (let i = 0; i < total; i++) {
    const d = debrisPool.find((item) => !item.active);
    if (!d) return;
    const kind = i < medium ? 0 : i < medium + small ? 1 : 2;
    const angle = Math.random() * Math.PI * 2;
    // Sideways speed and outward lift off the face (units per second).
    let out, lift;
    if (kind === 0) {
      out = 0.35 + Math.random() * 0.35;
      lift = 0.25 + Math.random() * 0.3;
    } else if (kind === 1) {
      out = 0.45 + Math.random() * 0.45;
      lift = 0.25 + Math.random() * 0.35;
    } else {
      out = 0.55 + Math.random() * 0.55;
      lift = 0.3 + Math.random() * 0.4;
    }
    d.vel
      .copy(_partTangent)
      .multiplyScalar(Math.cos(angle) * out)
      .addScaledVector(_partBitangent, Math.sin(angle) * out)
      .addScaledVector(_partNormal, lift);
    d.drag = DEBRIS_DRAG;
    if (kind === 0) d.maxLife = 2.6 + Math.random() * 0.8;
    else if (kind === 1) d.maxLife = 2.5 + Math.random() * 1.0;
    else d.maxLife = 3.2 + Math.random() * 0.8;
    d.life = d.maxLife;
    if (kind === 0) d.baseScale = 0.075 + Math.random() * 0.035;
    else if (kind === 1) d.baseScale = 0.045 + Math.random() * 0.025;
    else d.baseScale = 0.022 + Math.random() * 0.016;
    // Slow tumbling in space.
    d.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(kind === 2 ? 3.2 : 2.2);
    d.mesh.geometry = _debrisGeoms[kind === 0 ? i % 2 : kind === 1 ? 2 : i % 2];
    d.mesh.position.copy(origin).addScaledVector(_partNormal, 0.1);
    d.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    d.mesh.scale.setScalar(d.baseScale);
    // Mostly the shape's color; some pieces a darker shade, like the outline.
    d.mesh.material.color.copy(color).multiplyScalar(Math.random() < 0.35 ? 0.6 : 1);
    d.mesh.material.opacity = 1;
    d.mesh.visible = true;
    d.active = true;
  }
}

function updateDebris(dt) {
  for (const d of debrisPool) {
    if (!d.active) continue;
    d.life -= dt;
    if (d.life <= 0) {
      d.active = false;
      d.mesh.visible = false;
      continue;
    }
    d.vel.multiplyScalar(Math.exp(-d.drag * dt)); // almost no slowdown: weightless drift
    d.mesh.position.addScaledVector(d.vel, dt);
    d.mesh.rotation.x += d.spin.x * dt;
    d.mesh.rotation.y += d.spin.y * dt;
    d.mesh.rotation.z += d.spin.z * dt;
    const u = d.life / d.maxLife;
    d.mesh.material.opacity = Math.min(1, u / 0.35); // solid at first, fades over the last ~35%
    d.mesh.scale.setScalar(d.baseScale);
  }
}

function updateParticles(dt) {
  for (const p of particlePool) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      p.mesh.visible = false;
      continue;
    }
    p.vel.y -= p.gravity * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    const u = p.life / p.maxLife;
    p.mesh.material.opacity = Math.min(1, u * 1.4);
    const scale = p.baseScale * (0.65 + 0.35 * u);
    p.mesh.scale.setScalar(scale);
    p.mesh.material.rotation += p.spin * dt;
  }
}

function easeInOut(t) {
  return t * t * (3 - 2 * t);
}

function flashSticker(sticker, color, duration) {
  const start = performance.now();
  const from = sticker.material.color.clone();
  const to = color.clone();
  function frame(now) {
    const u = Math.min(1, (now - start) / duration);
    const pulse = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65;
    sticker.material.color.copy(from).lerp(to, pulse);
    if (u < 1) requestAnimationFrame(frame);
    else paintSticker(sticker, hoveredSticker === sticker);
  }
  requestAnimationFrame(frame);
}

function shakeToken(token, duration) {
  const start = performance.now();
  const baseX = 0;
  const baseY = 0;
  function frame(now) {
    const u = Math.min(1, (now - start) / duration);
    const amp = (1 - u) * 0.035;
    token.position.x = baseX + (Math.random() - 0.5) * 2 * amp;
    token.position.y = baseY + (Math.random() - 0.5) * 2 * amp;
    if (u < 1) requestAnimationFrame(frame);
    else {
      token.position.x = 0;
      token.position.y = 0;
    }
  }
  requestAnimationFrame(frame);
}

function popDestroy(sticker) {
  return new Promise((resolve) => {
    const token = sticker.userData.token;
    if (!token) {
      clearStickerMark(sticker);
      resolve();
      return;
    }
    spawnDestroyBurst(sticker);
    animateDestroyPop(token, () => {
      clearStickerMark(sticker);
      resolve();
    });
  });
}

/** The pop animation of a destroyed token (a Circle breaks into quarters). Calls `done` at the end. */
function animateDestroyPop(token, done) {
  token.userData.animating = true;
  const start = performance.now();
  const isCircle = token.userData.shapeId === "circle";
  const duration = isCircle ? 360 : 280;
  if (isCircle) {
    // Breaking: the 4 quarters slide far apart sideways and fade away.
    for (const name of ["tokenOutline", "tokenBody", "tokenCap"]) {
      const part = token.getObjectByName(name);
      if (part) part.visible = false;
    }
    const pieces = token.getObjectByName("splitPieces");
    if (pieces) pieces.visible = true;
    token.userData.splitAnim = (token.userData.splitAnim || 0) + 1;
    token.userData.breakFrom = token.userData.splitOffset || 0;
  }
  function frame(now) {
    const u = Math.min(1, (now - start) / duration);
    if (isCircle) {
      const e = 1 - (1 - u) * (1 - u);
      setCirclePieceOffset(token, token.userData.breakFrom + (SPLIT_BREAK - token.userData.breakFrom) * e);
      setTokenOpacity(token, Math.max(0, 1 - u * u));
    } else if (u < 0.28) {
      token.scale.setScalar(1 + 0.35 * (u / 0.28));
    } else {
      const v = (u - 0.28) / 0.72;
      token.scale.setScalar(Math.max(0.001, 1.35 * (1 - v) * (1 - v)));
      token.rotation.z = v * 0.6;
    }
    if (u < 1) requestAnimationFrame(frame);
    else done();
  }
  requestAnimationFrame(frame);
}

/**
 * Destroy the shape on `sticker` but free the square at once (the Horse is about
 * to land there). The old mesh plays its pop on its own and is removed at the end.
 */
function popDestroyDetached(sticker) {
  return new Promise((resolve) => {
    const token = sticker.userData.token;
    spawnDestroyBurst(sticker);
    sticker.userData.token = null;
    sticker.userData.owner = null;
    sticker.userData.shape = null;
    sticker.userData.hp = 0;
    sticker.userData.placedAt = 0;
    sticker.userData.heading = 0;
    sticker.userData.armedBy = null;
    paintSticker(sticker, hoveredSticker === sticker);
    refreshElectric();
    if (!token) {
      resolve();
      return;
    }
    animateDestroyPop(token, () => {
      if (token.parent) token.parent.remove(token);
      resolve();
    });
  });
}

/**
 * After a real attack a Triangle turns 90 degrees clockwise,
 * seen from outside the face, flat on the surface. Its stored facing changes
 * for good, so its next attack, the Under attack counts, the range paint and
 * the hover preview all use the new way.
 */
function turnTriangle(attacker, token) {
  return new Promise((resolve) => {
    const from = attacker.userData.heading || 0;
    const parts = ["tokenBody", "tokenOutline", "tokenCap"]
      .map((name) => token.getObjectByName(name))
      .filter(Boolean);
    const start = performance.now();
    function frame(now) {
      const u = Math.min(1, (now - start) / TRIANGLE_TURN_MS);
      const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      for (const part of parts) part.rotation.z = -(from + eased) * (Math.PI / 2);
      if (u < 1) {
        requestAnimationFrame(frame);
        return;
      }
      // Still the same Triangle?
      if (attacker.userData.token === token) {
        const next = (from + 1) % 4;
        attacker.userData.heading = next;
        setTokenHeading(token, next);
        refreshElectric();
      }
      resolve();
    }
    requestAnimationFrame(frame);
  });
}

/**
 * Play one attacker's motion: one full spin around the sticker normal, flat on
 * the surface. The hit lands when the spin ends. Resolve when the motion (and
 * any destroy pops) are done.
 */
function animateAttacker(attacker, victimPlayer) {
  return new Promise((resolve) => {
    const token = attacker.userData.token;
    const targets = attackTargetsFor(attacker).filter((s) => isHittableBy(s, attacker.userData.owner));
    if (!token) {
      resolve();
      return;
    }
    token.userData.animating = true;
    const start = performance.now();
    let landed = false;
    const pending = [];
    const restZ = token.userData.split ? 0.04 : 0;
    const spinTotal = ATTACK_SPIN_TURNS * Math.PI * 2;

    function landHits() {
      if (landed) return;
      landed = true;
      for (const target of targets) {
        if (!isHittableBy(target, attacker.userData.owner)) continue;
        flashSticker(target, PLAYER_COLORS[attacker.userData.owner], 260);
        if (target.userData.token) shakeToken(target.userData.token, 220);
        if (target.userData.shield) {
          // A Square shield takes the whole hit and breaks; the shape inside is unharmed.
          shakeToken(target.userData.shield, 220);
          pending.push(breakShield(target));
          continue;
        }
        target.userData.hp -= 1;
        if (target.userData.hp <= 0) {
          // A Bomb that is hit explodes onto its 4 cardinal squares instead of just popping.
          if (target.userData.shape === "bomb") pending.push(explodeBomb(target, false));
          else pending.push(popDestroy(target));
        } else {
          if (target.userData.token) {
            setTokenDamage(target.userData.token, damageStageOf(target));
          }
          spawnHitBurst(target, attacker);
        }
      }
      refreshElectric();
    }

    const isTriangle = attacker.userData.shape === "triangle";
    const duration = isTriangle ? TRIANGLE_PULL_MS + TRIANGLE_LUNGE_MS : ATTACK_MS;
    // Triangle: the way it faces, in the sticker's own plane (to slide opposite).
    const heading = (attacker.userData.heading || 0) * (Math.PI / 2);
    const faceX = Math.sin(heading);
    const faceY = Math.cos(heading);
    let maxPull = 0;

    function frame(now) {
      const elapsed = now - start;
      const u = Math.min(1, elapsed / duration);
      if (isTriangle) {
        let pull;
        if (elapsed < TRIANGLE_PULL_MS) {
          const k = elapsed / TRIANGLE_PULL_MS;
          pull = 1 - (1 - k) * (1 - k); // ease-out: back quickly, then settle
        } else {
          const k = Math.min(1, (elapsed - TRIANGLE_PULL_MS) / TRIANGLE_LUNGE_MS);
          pull = 1 - k * k * k; // ease-in: accelerate into the strike
        }
        maxPull = Math.max(maxPull, pull);
        token.position.x = -faceX * TRIANGLE_PULL_DISTANCE * pull;
        token.position.y = -faceY * TRIANGLE_PULL_DISTANCE * pull;
      } else {
        // One full turn around the sticker normal, easing in and out.
        const eased = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        token.rotation.z = restZ + spinTotal * eased;
      }

      if (u < 1) {
        requestAnimationFrame(frame);
        return;
      }
      // The motion has finished: now the hit lands.
      attackTiming.push({
        shape: attacker.userData.shape,
        hitAt: now - start,
        at: now,
        rotationAtHit: isTriangle ? 0 : token.rotation.z - restZ - spinTotal,
        offsetAtHit: Math.hypot(token.position.x, token.position.y),
        maxPull: maxPull * TRIANGLE_PULL_DISTANCE,
        liftAtHit: token.position.z - (SHAPE_LIFT + SHAPE_DEPTH / 2),
        scaleAtHit: token.scale.x,
        total: duration,
      });
      if (attackTiming.length > 100) attackTiming.shift();
      landHits();
      token.rotation.z = restZ; // a whole number of turns, so no visible jump
      token.position.x = 0;
      token.position.y = 0;
      // A Triangle turns a quarter turn while the hit's pops play out.
      const turned = isTriangle ? turnTriangle(attacker, token) : Promise.resolve();
      Promise.all([...pending, turned]).then(() => {
        token.userData.animating = false;
        refreshElectric();
        resolve();
      });
    }
    requestAnimationFrame(frame);
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Recent attacks in the order they fired (handy for tests and debugging).
const attackLog = [];
const attackTiming = [];

/** Is this still a live Plus/Cross of `player`? */
function isLiveAttacker(sticker, player) {
  return (
    sticker.userData.owner === player &&
    !!sticker.userData.token &&
    sticker.userData.hp > 0 &&
    isAttackerShape(sticker.userData.shape)
  );
}

/**
 * The opponent's Plus and Cross strike the player who just moved, one at a
 * time: the longest-surviving (earliest placed) first. Each attack plays out
 * fully (spin, hits, particles, destroys) and a short pause follows before the
 * next one. The camera stays where the player has it. Placing and twisting
 * are blocked for the whole phase (inputLocked).
 */
async function runAttackPhase(victimPlayer, attackerPlayer, only = null) {
  rebuildBelts();
  // `only` (a Set of stickers) limits the phase to those attackers: used for
  // the twist strike of the attackers on the turned slice.
  const queue = stickers
    .filter((s) => (only === null || only.has(s)) && isLiveAttacker(s, attackerPlayer))
    .sort((a, b) => a.userData.placedAt - b.userData.placedAt);
  if (queue.length === 0) {
    refreshElectric();
    return;
  }

  for (const attacker of queue) {
    // Skip anyone destroyed (or changed) earlier in this phase.
    if (!isLiveAttacker(attacker, attackerPlayer)) continue;
    const targets = attackTargetsFor(attacker).filter((s) => isHittableBy(s, attackerPlayer));
    // An attacker with nothing hittable in range is skipped.
    // A Neutral in range is hittable, even if it is the only target.
    if (targets.length === 0) {
      // A Triangle still turns 90 degrees even when it hits nothing.
      if (attacker.userData.shape === "triangle" && attacker.userData.token) {
        await turnTriangle(attacker, attacker.userData.token);
        await delay(ATTACK_PAUSE_MS);
      }
      continue;
    }

    attackLog.push({
      placedAt: attacker.userData.placedAt,
      shape: attacker.userData.shape,
      face: attacker.userData.face,
      row: attacker.userData.row,
      col: attacker.userData.col,
      t: performance.now(),
    });
    if (attackLog.length > 200) attackLog.shift();
    await animateAttacker(attacker, victimPlayer);
    await delay(ATTACK_PAUSE_MS);
  }
  rebuildBelts();
  refreshElectric();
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
 * Work out the twist for a drag that started on `cubie`.
 * Returns { axis, cubies, screenDir, radPerPx } or null if the drag is unclear.
 *  - normal: the way the grabbed face points.
 *  - dragDir: the in-face axis the finger moved along (with a sign).
 *  - axis = normal x dragDir: turning around it slides the grabbed square
 *    along dragDir. The right-hand rule gives the direction for +angles.
 *  - screenDir: which way dragDir points on the screen (unit vector). The
 *    drag distance along it becomes the twist angle.
 *  - radPerPx: about 90 degrees per (cell of screen distance × stiffness),
 *    so the layer turns more slowly than the finger and a short flick stays
 *    well under the 60° finish line.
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
    const toTip = tip.sub(origin); // half a cell on screen
    if (toTip.length() < 1e-3) continue; // axis pointing at the camera
    const cellPx = toTip.length() * 2;
    const unit = toTip.normalize();
    const alignment = unit.dot(drag.clone().normalize());
    if (best === null || Math.abs(alignment) > Math.abs(best.alignment)) {
      best = { candidate, alignment, unit, cellPx };
    }
  }
  if (best === null) return null;

  const sign = Math.sign(best.alignment) || 1;
  const dragDir = best.candidate.clone().multiplyScalar(sign);
  const axis = new THREE.Vector3().crossVectors(normal, dragDir); // already unit length
  // The layer is every cubie at the same position along the turning axis.
  const layerValue = Math.round(cubie.position.dot(axis) / SPACING);
  const cubies = cubieMeshes.filter(
    (child) => Math.round(child.position.dot(axis) / SPACING) === layerValue,
  );
  return {
    axis,
    cubies,
    screenDir: best.unit.clone().multiplyScalar(sign),
    radPerPx: (Math.PI / 2 / (Math.max(best.cellPx, 20) * TWIST_STIFFNESS)) * sensitivity,
  };
}

/**
 * Pick up a layer: attach its 9 cubies to a temporary pivot at the cube's
 * center. attach() keeps each cubie where it is, but makes it follow the
 * pivot's rotation from now on. The pivot angle then follows the finger.
 */
function startTwist(twist) {
  setHovered(null); // no hover tint or ghost while turning
  hideJumpOutlines(); // the jump squares come back if the turn springs back
  const pivot = new THREE.Group();
  cubeGroup.add(pivot);
  for (const cubie of twist.cubies) pivot.attach(cubie);
  // Hide the ranges and electric rows of the marks on this slice while it turns.
  twistingStickers = new Set(stickers.filter((st) => twist.cubies.includes(st.parent)));
  refreshElectric();
  activeTwist = {
    pivot,
    axis: twist.axis,
    cubies: twist.cubies,
    screenDir: twist.screenDir,
    radPerPx: twist.radPerPx,
    angle: 0, // current pivot angle in radians, always within +-90 degrees
    settle: null, // set after release: { from, to, start, commit }
  };
  renderer.domElement.style.cursor = "default";
}

/** Turn the picked-up layer to `angle` (clamped to +-90 degrees). */
function setTwistAngle(angle) {
  const limit = Math.PI / 2;
  activeTwist.angle = Math.min(limit, Math.max(-limit, angle));
  activeTwist.pivot.quaternion.setFromAxisAngle(activeTwist.axis, activeTwist.angle);
}

/** Finger moved: the angle is the drag distance along the twist direction. */
function dragTwist(dragX, dragY) {
  const along = dragX * activeTwist.screenDir.x + dragY * activeTwist.screenDir.y;
  setTwistAngle(along * activeTwist.radPerPx);
}

/**
 * Finger lifted. From 60 degrees on, the turn completes (animate to +-90);
 * below that the layer springs back to 0 and the turn is NOT used up.
 * Only the angle at release counts — a fast flick does not add extra spin.
 * `cancel` forces the spring-back (e.g. a second finger touched the screen).
 */
function releaseTwist(cancel = false) {
  const commit = !cancel && Math.abs(activeTwist.angle) >= TWIST_COMMIT_ANGLE;
  activeTwist.settle = {
    from: activeTwist.angle,
    to: commit ? Math.sign(activeTwist.angle) * (Math.PI / 2) : 0,
    start: performance.now(),
    commit,
  };
}

/** Advance the settle animation after release; called every frame. */
function updateTwist(now) {
  if (activeTwist === null || activeTwist.settle === null) return;
  const { from, to, start, commit } = activeTwist.settle;
  const progress = Math.min(1, (now - start) / SETTLE_DURATION);
  // Ease in and out (smoothstep) so the motion starts and stops gently.
  const eased = progress * progress * (3 - 2 * progress);
  setTwistAngle(from + (to - from) * eased);
  if (progress >= 1) finishTwist(commit);
}

/** Snap a quaternion to the nearest exact multiple of 90 degrees. */
function snapQuaternion(quaternion) {
  const matrix = new THREE.Matrix4().makeRotationFromQuaternion(quaternion);
  // A 90-degree-multiple rotation matrix only contains 0, 1 and -1.
  matrix.elements = matrix.elements.map((value) => Math.round(value));
  quaternion.setFromRotationMatrix(matrix);
}

/**
 * Put the cubies back in cubeGroup and snap them to the exact grid so tiny
 * float errors never pile up. If the turn was completed (`commit`), refresh
 * the stickers and end the turn; if it sprang back, nothing changes.
 */
function finishTwist(commit) {
  const { pivot, axis, cubies, settle } = activeTwist;
  // The marks on the turned slice (used for the twist strike).
  const turnedStickers = new Set(stickers.filter((st) => cubies.includes(st.parent)));
  // Land on exactly +-90 degrees (or exactly 0 after a spring-back).
  pivot.quaternion.setFromAxisAngle(axis, settle.to);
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
  twistingStickers = new Set();

  if (!commit) {
    // Sprang back: nothing moved, so just show the ranges and rows again.
    refreshElectric();
    showJumpOutlines(); // a picked-up Horse still has its jump squares
  }
  if (commit) {
    refreshStickers();
    // A completed twist spends the whole turn. Offers stay the same.
    // The mover's attackers on the turned slice strike right away.
    finishMove({ redeal: false, twistStrikers: turnedStickers });
  }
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
  rebuildBelts();
  refreshElectric();
}

// --- Pointer gestures -------------------------------------------------------
// Left button (or one finger) on the cube:
//   move less than TWIST_THRESHOLD, then release -> a click (place a shape)
//   move farther -> a twist (once).
// Left-drag on empty space does nothing. Right-drag (or two fingers) looks
// around, handled by our own trackball. We listen on the canvas and capture
// the pointer for the whole left-drag so the twist still gets move/up events
// even if the cursor leaves the canvas.

let gesture = null;
let lookGesture = null; // right-drag, middle-drag, or two-finger touch
const pointerPos = new Map();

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

function endLookGesture() {
  if (lookGesture !== null) {
    for (const id of lookGesture.pointerIds || []) releaseGesturePointer(id);
    lookGesture = null;
  }
  lookDragging = false;
}

renderer.domElement.addEventListener("pointerdown", (event) => {
  pointerPos.set(event.pointerId, { x: event.clientX, y: event.clientY });

  // A second finger should cancel a pending (not-yet-fired) twist so
  // two-finger look / pinch can take over.
  if (event.pointerType === "touch" && event.isPrimary === false) {
    if (gesture !== null) {
      if (gesture.twisted && activeTwist !== null && activeTwist.settle === null) {
        releaseTwist(true); // a second finger undoes the twist in progress
      }
      endGesture();
    }
    // Start a two-finger look if we now have two tracked touches.
    const ids = [...pointerPos.keys()];
    if (ids.length >= 2 && lookGesture === null) {
      const a = pointerPos.get(ids[0]);
      const b = pointerPos.get(ids[1]);
      lookGesture = {
        type: "touch",
        pointerIds: ids.slice(0, 2),
        lastMidX: (a.x + b.x) / 2,
        lastMidY: (a.y + b.y) / 2,
        lastDist: Math.hypot(a.x - b.x, a.y - b.y),
      };
      lookDragging = true;
    }
    return;
  }

  // Right-drag: free look. Middle-drag: dolly / zoom.
  if (event.button === 2 || event.button === 1) {
    if (inputLocked && event.button === 1) return;
    markInput();
    renderer.domElement.setPointerCapture(event.pointerId);
    lookGesture = {
      type: event.button === 2 ? "rotate" : "dolly",
      pointerIds: [event.pointerId],
      lastX: event.clientX,
      lastY: event.clientY,
    };
    lookDragging = true;
    return;
  }

  // Only the primary button (left mouse or one finger) starts a twist/place.
  if (event.button !== 0) return;
  if (inputLocked) return;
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
  if (pointerPos.has(event.pointerId)) {
    pointerPos.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  if (lookGesture !== null) {
    if (lookGesture.type === "rotate" && event.pointerId === lookGesture.pointerIds[0]) {
      const dx = event.clientX - lookGesture.lastX;
      const dy = event.clientY - lookGesture.lastY;
      lookGesture.lastX = event.clientX;
      lookGesture.lastY = event.clientY;
      // Grab-and-turn: the cube follows the mouse.
      lookByPixels(dx, dy);
      return;
    }
    if (lookGesture.type === "dolly" && event.pointerId === lookGesture.pointerIds[0]) {
      const dy = event.clientY - lookGesture.lastY;
      lookGesture.lastY = event.clientY;
      lookGesture.lastX = event.clientX;
      zoomCameraBy(Math.exp(dy * PINCH_ZOOM_PER_PX));
      return;
    }
    if (lookGesture.type === "touch") {
      const ids = lookGesture.pointerIds;
      if (!ids.every((id) => pointerPos.has(id))) return;
      const a = pointerPos.get(ids[0]);
      const b = pointerPos.get(ids[1]);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      lookByPixels(midX - lookGesture.lastMidX, midY - lookGesture.lastMidY);
      if (lookGesture.lastDist > 1 && dist > 1) {
        zoomCameraBy(lookGesture.lastDist / dist);
      }
      lookGesture.lastMidX = midX;
      lookGesture.lastMidY = midY;
      lookGesture.lastDist = dist;
      return;
    }
  }

  if (gesture !== null && event.pointerId === gesture.pointerId) {
    if (inputLocked) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (gesture.twisted) {
      // Already twisting: the layer follows the finger.
      if (activeTwist !== null && activeTwist.settle === null) dragTwist(dx, dy);
      return;
    }
    if (activeTwist !== null || Math.hypot(dx, dy) < TWIST_THRESHOLD) return;

    // Past the threshold: this is a twist, not a click. Pick the layer up.
    gesture.twisted = true;
    const twist = computeTwist(gesture.cubie, gesture.normal, dx, dy);
    if (twist) {
      startTwist(twist);
      dragTwist(dx, dy);
    }
    return;
  }

  // Hover tint only while idle (not mid-gesture or mid-twist).
  if (gesture !== null || activeTwist !== null || lookGesture !== null) return;
  setHovered(stickerAtPointer(event), event);
});

renderer.domElement.addEventListener("pointerup", (event) => {
  pointerPos.delete(event.pointerId);

  if (lookGesture !== null && lookGesture.pointerIds.includes(event.pointerId)) {
    if (lookGesture.type === "touch") {
      lookGesture.pointerIds = lookGesture.pointerIds.filter((id) => id !== event.pointerId);
      if (lookGesture.pointerIds.length < 2) endLookGesture();
    } else {
      endLookGesture();
    }
  }

  if (gesture === null || event.pointerId !== gesture.pointerId) return;
  const { sticker, twisted } = gesture;
  endGesture();

  // A drag is never a click. If a layer is picked up, let it go now.
  if (twisted) {
    if (activeTwist !== null && activeTwist.settle === null) releaseTwist();
    return;
  }
  // No input while a layer is turning or an attack is playing, and
  // nothing to place without a card.
  if (inputLocked || activeTwist !== null) return;
  // Your own Horse (pick it up), or one of its jump squares (jump there).
  if (handleHorseClick(sticker)) return;
  // A click on an unarmed Bomb arms it. That is free: no turn is used.
  if (selectedShapeId === null && isUnarmedBomb(sticker)) {
    armBomb(sticker);
    return;
  }
  if (selectedShapeId === null) return;
  // Normal shapes need a square without a shape (an empty shield is fine);
  // the Square shield needs a square without a shield. A press that only hit
  // a cubie body cannot place anything.
  if (!canPlaceShapeOn(sticker, selectedShapeId)) return;

  if (selectedShapeId === "square") placeShield(sticker);
  else placeShape(sticker, selectedShapeId, currentPlayer, placeHeading);
  finishPlace();
});

renderer.domElement.addEventListener("pointercancel", (event) => {
  pointerPos.delete(event.pointerId);
  if (lookGesture !== null && lookGesture.pointerIds.includes(event.pointerId)) {
    endLookGesture();
  }
  if (gesture === null || event.pointerId !== gesture.pointerId) return;
  if (gesture.twisted && activeTwist !== null && activeTwist.settle === null) {
    releaseTwist(true);
  }
  endGesture();
});

renderer.domElement.addEventListener("pointerleave", () => {
  if (gesture !== null) return;
  setHovered(null);
});

// --- Title, Setup and game start --------------------------------------------
// Screens: "title" (Play / Tutorial), "setup" (the game options) and "game".
// The cube spins behind the menu screens. The Setup choices are saved in
// localStorage and come back next time.
const SETUP_KEY = "tictactoe2-setup";
// Spectrum order. The defaults (Red, Blue) keep their original shades.
const COLOR_PRESETS = [
  ["Red", "#e8264a"],
  ["Orange", "#f28a1e"],
  ["Yellow", "#f2c21b"],
  ["Lime", "#9ccc2e"],
  ["Green", "#2fbf71"],
  ["Teal", "#14b8a6"],
  ["Cyan", "#3fd0e8"],
  ["Blue", "#1fb3d9"],
  ["Indigo", "#4f5bd5"],
  ["Purple", "#9b59d0"],
  ["Magenta", "#d6409f"],
  ["Pink", "#f06ba8"],
];
// White was removed from the list; a saved White becomes that player's default.
const REMOVED_COLOR_WHITE = "#f2f2f2";
const SIZE_MIN = 2;
const SIZE_MAX = 11;
const PLAYABLE_SIZES = [3]; // step 2 adds the others
const OFFER_MIN = 1;
const STYLE_IDS = ["rubik", "classic", "mono"];
const STYLE_NAMES = { rubik: "Rubik", classic: "Classic", mono: "Monochrome" };
// Shape list defaults, applied on every page load / tab refresh: only
// Circle, Plus, Cross and Triangle start ON. Every other shape (Square, and
// any shape added later) starts OFF. Players can still toggle shapes during
// the visit; a refresh goes back to these defaults.
const DEFAULT_ON_SHAPES = ["circle", "plus", "cross", "triangle"];
function defaultBlockedShapes() {
  return SHAPE_IDS.filter((id) => !DEFAULT_ON_SHAPES.includes(id));
}

const DEFAULT_SETUP = {
  size: 3,
  style: "rubik",
  colors: DEFAULT_PLAYER_HEX.slice(),
  offers: 3,
  blocked: defaultBlockedShapes(),
};

function sanitizeSetup(raw) {
  const out = { ...DEFAULT_SETUP, colors: DEFAULT_PLAYER_HEX.slice(), blocked: defaultBlockedShapes() };
  if (!raw || typeof raw !== "object") return out;
  // Only 3 is playable until step 2; other saved sizes fall back to 3.
  out.size = 3;
  // The old "basic" style became "classic" (wood): migrate a saved value.
  if (raw.style === "basic") raw.style = "classic";
  if (STYLE_NAMES[raw.style]) out.style = raw.style;
  const known = COLOR_PRESETS.map((c) => c[1]);
  if (Array.isArray(raw.colors)) {
    const next = [0, 1].map((p) => {
      const hex = raw.colors[p] === REMOVED_COLOR_WHITE ? DEFAULT_PLAYER_HEX[p] : raw.colors[p];
      return known.includes(hex) ? hex : DEFAULT_PLAYER_HEX[p];
    });
    if (next[0] === next[1]) {
      // Keep a color the player really chose; give the other player its default,
      // or any other color if that default is the one already taken.
      const kept = [0, 1].find((p) => raw.colors[p] !== REMOVED_COLOR_WHITE && known.includes(raw.colors[p]));
      const other = kept === undefined ? 1 : 1 - kept;
      if (kept === undefined) {
        next[0] = DEFAULT_PLAYER_HEX[0];
        next[1] = DEFAULT_PLAYER_HEX[1];
      } else {
        next[other] = DEFAULT_PLAYER_HEX[other] !== next[kept] ? DEFAULT_PLAYER_HEX[other] : known.find((h) => h !== next[kept]);
      }
    }
    out.colors = next;
  }
  // The saved Shape list is not restored: every page load starts from the
  // Shape list defaults above.
  // "all" stays "all". A number is clamped to 1..allowed (old 1–7 values migrate this way).
  out.offers = clampOffers(raw.offers, out.blocked);
  return out;
}

/** How many shapes the offer row can show, given a blocked list. */
function maxOffersFor(blocked) {
  return Math.max(OFFER_MIN, SHAPE_IDS.length - blocked.length);
}

/**
 * The stored offer value: a number, or the string "all". A number bigger than
 * the current max is clamped down; "all" stays "all".
 */
function clampOffers(value, blocked) {
  const max = maxOffersFor(blocked);
  if (value === "all") return "all";
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return Math.min(3, max);
  return Math.max(OFFER_MIN, Math.min(max, n));
}

function allowedCount() {
  return maxOffersFor(setup.blocked);
}

function isOffersAll() {
  return setup.offers === "all" || setup.offers === allowedCount();
}

function resolvedOffers() {
  return setup.offers === "all" ? allowedCount() : Math.min(setup.offers, allowedCount());
}

const pageParams = new URLSearchParams(location.search);
const testMode = pageParams.has("test");
// In test mode the saved setup is ignored (unless ?saved) and the game starts at once
// (unless ?menu), so scripted tests always begin from the same default game.
const useSavedSetup = !testMode || pageParams.has("saved");
let setup = DEFAULT_SETUP;
if (useSavedSetup) {
  try {
    setup = sanitizeSetup(JSON.parse(localStorage.getItem(SETUP_KEY)));
  } catch (error) {
    setup = sanitizeSetup(null);
  }
} else {
  setup = sanitizeSetup(null);
}

function saveSetup() {
  if (!useSavedSetup && testMode) return;
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  } catch (error) {
    // Not saved; it still applies to this visit.
  }
}

const titleScreen = document.getElementById("title-screen");
const setupScreen = document.getElementById("setup-screen");
const tutorialNote = document.getElementById("tutorial-note");
const shapeListWindow = document.getElementById("shapelist-window");

function showScreen(name) {
  screen = name;
  document.body.dataset.screen = name;
  titleScreen.hidden = name !== "title";
  setupScreen.hidden = name !== "setup";
  if (name !== "game") {
    handToken += 1; // cancels any card slide in progress
    handMoving = false;
    hideGhost();
    hideUnderAttack();
    setHovered(null);
    handEl.replaceChildren();
  }
  if (name === "setup") renderSetup();
  layoutCubeView();
  // After the UI has laid out (title, buttons, hand, setup panel), place again.
  requestAnimationFrame(() => layoutCubeView());
  fadeSpaceTo(spaceTintForScreen(name));
}

/** Show the chosen colors and style on the showcase cube behind the menu. */
function applySetupVisuals() {
  applyPalette(setup.colors[0], setup.colors[1]);
  // The showcase cube always stays Rubik (it ignores the chosen cube color).
  restyleStickers(menuStickers);
  if (screen === "setup" || screen === "title") fadeSpaceTo(SPACE_NEUTRAL, 0);
}

/** Begin a fresh game with the saved Setup choices. */
function startGame() {
  dropHorseSelection(); // take the jump outlines off the old cube first
  handToken += 1; // cancels any card slide still running from an earlier game
  cubeSize = PLAYABLE_SIZES.includes(setup.size) ? setup.size : 3;
  offerCount = resolvedOffers();
  blockedShapes.clear();
  for (const id of setup.blocked) blockedShapes.add(id);
  applyPalette(setup.colors[0], setup.colors[1]);
  cubeStyle = CUBE_STYLES[setup.style] ? setup.style : "rubik";
  // Hide the menu cube and build a fresh game cube at the world origin.
  buildCube();
  restyleStickers(stickers);
  rebuildBelts();
  refreshElectric();
  currentPlayer = 0;
  selectedShapeId = null;
  dropHorseSelection();
  placeHeading = 0;
  inputLocked = false;
  hoveredSticker = null;
  hideGhost();
  hideUnderAttack();
  clearDebris();
  dealOffer();
  updateTurnUi();
  resetLook();
  markInput();
  showScreen("game");
  handMoving = false;
  buildHand();
  updateHandScale();
  layoutCubeView();
  if (!testMode || pageParams.has("intro")) beginCubeIntro();
}

/** Back to the title: drop the game cube and bring the showcase cube back. */
function leaveToTitle() {
  if (inputLocked) return;
  handToken += 1;
  selectedShapeId = null;
  dropHorseSelection();
  currentPlayer = 0;
  hoveredSticker = null;
  hideGhost();
  hideUnderAttack();
  setHovered(null);
  clearDebris();
  disposeGameCube();
  // Electric rows live in their own scene group, not on the game cube, so
  // disposing the cube does not remove them. Clear them here or they stay
  // floating on the title screen.
  electricRuns.length = 0;
  clearElectricMeshes();
  menuCubeGroup.visible = true;
  applySetupVisuals();
  resetLook();
  markInput();
  showScreen("title");
}

document.getElementById("play-button").addEventListener("click", () => showScreen("setup"));
document.getElementById("tutorial-button").addEventListener("click", () => {
  tutorialNote.hidden = false;
});
document.getElementById("tutorial-back").addEventListener("click", () => {
  tutorialNote.hidden = true;
});
document.getElementById("setup-back").addEventListener("click", () => showScreen("title"));
document.getElementById("setup-start").addEventListener("click", () => {
  saveSetup();
  startGame();
});

// --- Setup controls ---
const sizeValueEl = document.getElementById("size-value");
const sizeMinus = document.getElementById("size-minus");
const sizePlus = document.getElementById("size-plus");
const styleValueEl = document.getElementById("style-value");
const styleMinus = document.getElementById("style-minus");
const stylePlus = document.getElementById("style-plus");
const colorRowEls = [document.getElementById("color-p1"), document.getElementById("color-p2")];
const offerValueEl = document.getElementById("offer-value");
const offerMinus = document.getElementById("offer-minus");
const offerPlus = document.getElementById("offer-plus");
const shapeListIcons = document.getElementById("shapelist-icons");
const setupStartButton = document.getElementById("setup-start");

function setupChanged() {
  // If shapes were blocked, clamp a too-big offer count; "All" stays "All".
  setup.offers = clampOffers(setup.offers, setup.blocked);
  saveSetup();
  applySetupVisuals();
  renderSetup();
}

function renderSetup() {
  // Arrows stay visible but do nothing until step 2 unlocks other sizes.
  sizeValueEl.textContent = "3";
  sizeMinus.disabled = true;
  sizePlus.disabled = true;
  setupStartButton.disabled = false;

  styleValueEl.textContent = STYLE_NAMES[setup.style];

  for (let p = 0; p < 2; p++) {
    colorRowEls[p].replaceChildren();
    for (const [name, hex] of COLOR_PRESETS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch";
      b.style.setProperty("--swatch", hex);
      b.dataset.color = hex;
      b.setAttribute("aria-label", name);
      b.title = name;
      b.setAttribute("aria-pressed", String(setup.colors[p] === hex));
      b.disabled = setup.colors[1 - p] === hex; // the two players cannot share a color
      b.addEventListener("click", () => {
        setup.colors[p] = hex;
        setupChanged();
      });
      colorRowEls[p].appendChild(b);
    }
  }

  const max = allowedCount();
  offerValueEl.textContent = isOffersAll() ? "All" : String(setup.offers);
  offerMinus.disabled = resolvedOffers() <= OFFER_MIN;
  offerPlus.disabled = isOffersAll();

  shapeListIcons.replaceChildren();
  for (const id of SHAPE_IDS) {
    if (setup.blocked.includes(id)) continue;
    const icon = makeOfferedPreview(id, 0, NEUTRAL_COLOR_CSS);
    icon.className = "allowed-icon";
    icon.title = SHAPES[id].name;
    shapeListIcons.appendChild(icon);
  }
}

sizeMinus.addEventListener("click", () => {});
sizePlus.addEventListener("click", () => {});

function stepStyle(dir) {
  const i = STYLE_IDS.indexOf(setup.style);
  setup.style = STYLE_IDS[(i + dir + STYLE_IDS.length) % STYLE_IDS.length];
  setupChanged();
}
styleMinus.addEventListener("click", () => stepStyle(-1));
stylePlus.addEventListener("click", () => stepStyle(1));

offerMinus.addEventListener("click", () => {
  const current = resolvedOffers();
  if (current <= OFFER_MIN) return;
  setup.offers = current - 1;
  setupChanged();
});
offerPlus.addEventListener("click", () => {
  if (isOffersAll()) return;
  const next = resolvedOffers() + 1;
  setup.offers = next >= allowedCount() ? "all" : next;
  setupChanged();
});

// --- Shape list window ---
const shapeListRows = document.getElementById("shapelist-rows");

function renderShapeList() {
  shapeListRows.replaceChildren();
  const allowedCount = SHAPE_IDS.length - setup.blocked.length;
  for (const id of SHAPE_IDS) {
    const shape = SHAPES[id];
    const blocked = setup.blocked.includes(id);
    const row = document.createElement("div");
    row.className = "shapelist-row" + (blocked ? " blocked" : "");
    row.dataset.shapeId = id;

    // The Shape list shows every shape in neutral grey, not a player color.
    const icon = makeOfferedPreview(id, 0, NEUTRAL_COLOR_CSS);
    icon.className = "shapelist-icon";

    const text = document.createElement("div");
    text.className = "shapelist-text";
    const nameRow = document.createElement("div");
    nameRow.className = "shapelist-name-row";
    const name = document.createElement("span");
    name.className = "shapelist-name";
    name.textContent = shape.name;
    nameRow.append(name, tagChipRow(shape));
    const ability = document.createElement("span");
    ability.className = "shapelist-ability";
    ability.textContent = shape.ability;
    text.append(nameRow, ability);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "shapelist-toggle" + (blocked ? " blocked" : " allowed");
    toggle.setAttribute("aria-pressed", String(!blocked));
    toggle.setAttribute("aria-label", blocked ? "Blocked" : "Allowed");
    toggle.innerHTML = blocked
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    // At least one shape must stay allowed.
    toggle.disabled = !blocked && allowedCount <= 1;
    if (toggle.disabled) toggle.title = "At least one shape must stay allowed";
    toggle.addEventListener("click", () => {
      if (blocked) setup.blocked = setup.blocked.filter((b) => b !== id);
      else if (allowedCount > 1) setup.blocked = [...setup.blocked, id];
      setup.offers = clampOffers(setup.offers, setup.blocked);
      saveSetup();
      renderShapeList();
      renderSetup();
    });

    row.append(icon, text, toggle);
    shapeListRows.appendChild(row);
  }
}

document.getElementById("shapelist-button").addEventListener("click", () => {
  renderShapeList();
  shapeListWindow.hidden = false;
  setTagLegendOpen(false);
});
document.getElementById("shapelist-done").addEventListener("click", () => {
  shapeListWindow.hidden = true;
});

// The info icon next to the Shape list title: shows what each tag means (icon,
// name and description) in place of the list, and goes back on a second click.
const shapeListInfo = document.getElementById("shapelist-info");
const tagLegend = document.getElementById("taglegend");
function setTagLegendOpen(open) {
  tagLegend.hidden = !open;
  shapeListRows.hidden = open;
  shapeListInfo.setAttribute("aria-expanded", String(open));
  hideTagTip();
}
buildTagLegend(tagLegend);
shapeListInfo.addEventListener("click", () => setTagLegendOpen(tagLegend.hidden));

// Windows (tutorial note, shape list, controls) close with their button, a click
// on the dim backdrop, or Escape.
const modalWindows = [tutorialNote, shapeListWindow, controlsWindow];
for (const win of modalWindows) {
  win.addEventListener("pointerdown", (event) => {
    if (event.target === win) win.hidden = true;
  });
}
document.getElementById("controls-close").addEventListener("click", () => {
  controlsWindow.hidden = true;
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  for (const win of modalWindows) win.hidden = true;
});

// --- Animation loop ---------------------------------------------------------
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  const time = clock.elapsedTime;

  // The cube stays still (no swirl drift, no pulse). Only the night sky drifts,
  // and the player can drag to look around.
  starGroup.rotation.y = time * 0.004;
  starGroup.rotation.x = time * 0.0015;

  updateTwist(performance.now());
  updateCubeIntro(performance.now());
  updateSpaceFade(performance.now());
  const acting =
    inputLocked || handMoving || activeTwist !== null || (gesture !== null && gesture.twisted) || lookDragging || lookGesture !== null;
  updateIdleSpin(dt, acting || gesture !== null, acting);
  updateMenuCubeSpin(dt);
  updateElectricFx(time);
  updateParticles(dt);
  updateDebris(dt);
  updateJumpOutlines(time);
  updateBombTokens(time);
  placeSpaceHalo();
  renderer.render(scene, camera);
}

animate();

// Optional helpers used by the headless tests. They are inert unless the
// page is opened with ?test=1, so a regular play session is unchanged.
if (new URLSearchParams(location.search).has("test")) {
  window.__ttt = {
    THREE,
    get setup() {
      return setup;
    },
    get screen() {
      return screen;
    },
    get cubeStyle() {
      return cubeStyle;
    },
    get offerCount() {
      return offerCount;
    },
    isOffersAll,
    resolvedOffers,
    clampOffers,
    renderSetup,
    get idleSpinEnabled() {
      return idleSpinEnabled;
    },
    blockedShapes,
    showScreen,
    startGame,
    leaveToTitle,
    applyPalette,
    applySetupVisuals,
    setIdleSpin,
    get particlesEnabled() {
      return particlesEnabled;
    },
    setParticles,
    applyViewOffset,
    layoutCubeView,
    playAreaRect,
    cubeScreenRect,
    get viewOffset() {
      return { x: viewOffsetX, y: viewOffsetY };
    },
    cubeGroup,
    menuCubeGroup,
    menuStickers,
    menuCubies,
    buildMenuCube,
    decorateMenuCube,
    disposeGameCube,
    buildCube,
    lookByPixels,
    LOOK_RAD_PER_PX,
    dealNewOffer,
    camera,
    renderer,
    scene,
    stickers,
    cubieMeshes,
    SHAPES,
    PLAYER_COLORS,
    PLAYER_COLOR_CSS,
    TWIST_THRESHOLD,
    TWIST_STIFFNESS,
    TWIST_COMMIT_ANGLE,
    LOOK_MIN_DISTANCE,
    LOOK_MAX_DISTANCE,
    GHOST_OPACITY,
    get currentPlayer() {
      return currentPlayer;
    },
    set currentPlayer(value) {
      currentPlayer = value;
      updateTurnUi();
    },
    get selectedShapeId() {
      return selectedShapeId;
    },
    set selectedShapeId(value) {
      selectedShapeId = value;
    },
    get offeredIds() {
      return offeredIds.slice();
    },
    get inputLocked() {
      return inputLocked;
    },
    get activeTwist() {
      return activeTwist;
    },
    dealOffer,
    renderHand,
    placeShape,
    finishMove,
    horseJumpTargets,
    isHorseCapture,
    selectHorse,
    jumpHorse,
    isOwnHorse,
    dealWeightOf,
    get horseSelection() {
      return horseSel;
    },
    placeShield,
    armBomb,
    explodeBomb,
    armedBombsOf,
    isUnarmedBomb,
    runArmedBombs,
    bombBlastSquares,
    get bombTokenCount() {
      let n = 0;
      for (const t of bombTokens) if (t.parent) n++;
      return n;
    },
    jumpOutlineCount() {
      return jumpOutlines.length;
    },
    // Test helper: turn the layer at `layer` (-1, 0, 1) around axis "x", "y" or "z"
    // by +90 (direction 1) or -90 degrees, the same way a committed drag does.
    commitTwist(axisName, layer, direction = 1, angle = Math.PI / 2) {
      const index = "xyz".indexOf(axisName);
      const axis = new THREE.Vector3();
      axis.setComponent(index, 1);
      const cubies = cubieMeshes.filter((c) => Math.round(c.position.getComponent(index) / SPACING) === layer);
      startTwist({ axis, cubies, screenDir: new THREE.Vector2(1, 0), radPerPx: 1 });
      setTwistAngle(direction * angle);
      releaseTwist();
    },
    endTurn,
    rebuildBelts,
    refreshElectric,
    underAttackCount,
    attackTargetsFor,
    get cardNeighbors() {
      return cardNeighbors;
    },
    get diagNeighbors() {
      return diagNeighbors;
    },
    get straightBelts() {
      return straightBelts;
    },
    get diagonalBelts() {
      return diagonalBelts;
    },
    get faceDiagonals() {
      return faceDiagonals;
    },
    get electricRuns() {
      return electricRuns;
    },
    get electricGroup() {
      return electricGroup;
    },
    boltPolyline,
    cleanBoltPath,
    boltConsts: { core: BOLT_CORE_RADIUS, outline: BOLT_OUTLINE_RADIUS, glow: BOLT_GLOW_RADIUS },
    get attackLog() {
      return attackLog;
    },
    lookState() {
      return { az: lookAzimuth, el: lookElevation, dist: lookDistance };
    },
    ATTACK: { ATTACK_MS, ATTACK_PAUSE_MS, ATTACK_SPIN_TURNS },
    get attackTiming() {
      return attackTiming;
    },
    get handMoving() {
      return handMoving;
    },
    get sensitivity() {
      return sensitivity;
    },
    setSensitivity(value) {
      setSensitivity(value);
    },
    orbitCameraBy,
    zoomCameraBy,
    lookTarget,
    stopLook() {
      lookDragging = false;
    },
    resetCamera() {
      resetLook();
    },
    cameraRoll() {
      // The camera's right-axis Y component is 0 when the horizon is level.
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      return right.y;
    },
    particleStates() {
      return particlePool
        .filter((part) => part.active)
        .map((part) => ({ pos: part.mesh.position.toArray(), vel: part.vel.toArray(), flash: part.gravity === 0 }));
    },
    activeDebris() {
      return debrisPool.filter((d) => d.active).length;
    },
    activeParticles() {
      let n = 0;
      for (const part of particlePool) if (part.active) n += 1;
      return n;
    },
    runAttackPhase,
    setHovered,
    rotateSelectedShape,
    get idleSpinAmount() {
      return idleSpinAmount;
    },
    get lastInputAt() {
      return lastInputAt;
    },
    set lastInputAt(value) {
      lastInputAt = value;
    },
    get hoveredSticker() {
      return hoveredSticker;
    },
    paintCss: { own: PLAYER_COLOR_CSS, rng: RANGE_CSS, mix: MIX_CSS, mixRng: MIX_RANGE_CSS },
    PAINT_CSS,
    PAINT_CSS,
    GAP,
    STICKER_SIZE,
    spaceNow,
    snapSpace(player) {
      lerpSpace(SPACE_PLAYER[player], SPACE_PLAYER[player], 0);
    },
    markKeyOf,
    TAG_ICONS,
    get placeHeading() {
      return placeHeading;
    },
    set placeHeading(value) {
      placeHeading = value;
    },
    clearStickerMark,
    triangleTargets,
    triangleDirection,
    previewState,
    refreshRangePaint,
    cellColorFor,
    isAttackerShape,
    isNeutralShape,
    isOccupied,
    isHittableBy,
    hasPendingAttacks,
    tokenColorFor,
    tokenColorCssFor,
    NEUTRAL_COLOR_CSS,
    shapeIsTough,
    damageStageOf,
    setTokenDamage,
    SPACE_NEUTRAL,
    get spaceNow() {
      return spaceNow;
    },
    fadeSpaceTo,
    showUnderAttack(sticker, x, y) {
      updateUnderAttackLabel(sticker, { clientX: x, clientY: y });
    },
    clearBoard() {
      for (const sticker of stickers) clearStickerMark(sticker);
      rebuildBelts();
      refreshElectric();
    },
    hideGhost,
    updateGhost,
    buildHand,
    stickerAt(face, row, col) {
      const list = screen === "game" ? stickers : menuStickers;
      return list.find(
        (s) => s.userData.face === face && s.userData.row === row && s.userData.col === col,
      );
    },
    snapshot() {
      return stickers.map((s) => ({
        face: s.userData.face,
        row: s.userData.row,
        col: s.userData.col,
        owner: s.userData.owner,
        shape: s.userData.shape,
        hp: s.userData.hp,
      }));
    },
  };
}

// --- Start-up ---------------------------------------------------------------
// A normal visit opens on the title screen. With ?test the game starts at once
// (add ?menu to open the title screen instead), so scripted tests are unchanged.
if (testMode && !pageParams.has("menu")) {
  startGame();
} else {
  showScreen("title");
  applySetupVisuals();
}
