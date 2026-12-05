import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const CUBIE_SIZE = 1;
const SPACING = CUBIE_SIZE;
const STICKER_SIZE = 0.84;
const PLAYER_COLORS = [new THREE.Color(0xff3355), new THREE.Color(0x2f7bff)];
const SHAPE_COLOR_SCALE = 0.55;

const TAG_ICONS = {
  Tough: '<svg viewBox="0 0 24 24"><path d="M12 2L2 7v10c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-10-5z"/></svg>',
};

const SHAPES = {
  circle: {
    id: "circle",
    name: "Circle",
    tags: ["Tough"],
    ability: "Can survive one hit",
  },
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0a0a);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(5, 5, 5);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 4;
controls.maxDistance = 15;

const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
keyLight.position.set(5, 8, 3);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x88ccff, 0.6);
rimLight.position.set(-3, 2, -5);
scene.add(rimLight);

const fillLight = new THREE.DirectionalLight(0xffaa88, 0.3);
fillLight.position.set(-2, -3, 4);
scene.add(fillLight);

const pmremGenerator = new THREE.PMREMGenerator(renderer);
pmremGenerator.compileEquirectangularShader();

const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x1a1a2e);
const envTexture = pmremGenerator.fromScene(envScene).texture;
scene.environment = envTexture;

const cubeMat = new THREE.MeshPhysicalMaterial({
  color: 0x1a1a1a,
  metalness: 0.1,
  roughness: 0.4,
  clearcoat: 0.6,
  clearcoatRoughness: 0.2,
});

function roundedRectSDF(x, y, w, h, r) {
  const dx = Math.abs(x) - w + r;
  const dy = Math.abs(y) - h + r;
  const outside = Math.sqrt(Math.max(dx, 0) ** 2 + Math.max(dy, 0) ** 2);
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - r;
}

function makeStickerTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#2a2a2a";
  ctx.fillRect(0, 0, size, size);

  const margin = 12;
  const radius = 8;
  ctx.fillStyle = "#c8c8c8";
  for (let py = margin; py < size - margin; py++) {
    for (let px = margin; px < size - margin; px++) {
      const cx = px - size / 2;
      const cy = py - size / 2;
      const dist = roundedRectSDF(
        cx,
        cy,
        size / 2 - margin,
        size / 2 - margin,
        radius
      );
      if (dist <= 0) {
        ctx.fillRect(px, py, 1, 1);
      }
    }
  }

  return new THREE.CanvasTexture(canvas);
}

const stickerTex = makeStickerTexture();

const stickerMat = new THREE.MeshPhysicalMaterial({
  map: stickerTex,
  metalness: 0.05,
  roughness: 0.3,
  clearcoat: 0.5,
  clearcoatRoughness: 0.15,
});

const hoverMat = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  emissive: 0xaaccff,
  emissiveIntensity: 0.3,
  metalness: 0.05,
  roughness: 0.3,
  clearcoat: 0.5,
  clearcoatRoughness: 0.15,
  map: stickerTex,
});

function makeCircleGeometry() {
  const radius = STICKER_SIZE * 0.35;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, radius, 0, Math.PI * 2, false);
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: false,
  });
}

function placeShape(sticker, shapeId, player) {
  if (sticker.userData.placed) return;
  sticker.userData.placed = true;
  sticker.userData.player = player;

  sticker.material = stickerMat.clone();

  const baseColor = PLAYER_COLORS[player].clone();
  const scaledColor = baseColor.multiplyScalar(SHAPE_COLOR_SCALE);

  const tokenMat = new THREE.MeshPhysicalMaterial({
    color: scaledColor,
    metalness: 0.1,
    roughness: 0.4,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
  });

  const circleGeo = makeCircleGeometry();
  const token = new THREE.Mesh(circleGeo, tokenMat);
  token.position.copy(sticker.position);
  token.position.add(sticker.userData.normal.clone().multiplyScalar(0.06));

  const up = new THREE.Vector3(0, 1, 0);
  const angle = Math.acos(sticker.userData.normal.dot(up));
  const axis = new THREE.Vector3()
    .crossVectors(up, sticker.userData.normal)
    .normalize();
  if (axis.length() > 0.001) {
    token.quaternion.setFromAxisAngle(axis, angle);
  } else if (sticker.userData.normal.y < 0) {
    token.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  }

  scene.add(token);
}

function makeShapePreview(shapeId, player) {
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const previewScene = new THREE.Scene();
  previewScene.background = null;

  const previewCamera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  framePreviewCamera(shapeId, previewCamera);

  const previewLight = new THREE.DirectionalLight(0xffffff, 1.5);
  previewLight.position.set(2, 3, 2);
  previewScene.add(previewLight);
  previewScene.add(new THREE.AmbientLight(0xffffff, 0.8));

  const baseColor = PLAYER_COLORS[player].clone();

  const tokenMat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    metalness: 0.1,
    roughness: 0.4,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
  });

  const geo = makeCircleGeometry();
  const mesh = new THREE.Mesh(geo, tokenMat);
  mesh.rotation.x = -Math.PI / 2;
  previewScene.add(mesh);

  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);
  renderer.render(previewScene, previewCamera);

  const ctx = canvas.getContext("2d");
  ctx.drawImage(renderer.domElement, 0, 0);

  mesh.geometry.dispose();
  tokenMat.dispose();

  return canvas;
}

function framePreviewCamera(shapeId, camera) {
  camera.position.set(0.6, 0.6, 0.6);
  camera.lookAt(0, 0, 0);
}

const stickers = [];
for (let x = -1; x <= 1; x++) {
  for (let y = -1; y <= 1; y++) {
    for (let z = -1; z <= 1; z++) {
      if (x === 0 && y === 0 && z === 0) continue;

      const cubie = new THREE.Mesh(
        new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE),
        cubeMat
      );
      cubie.position.set(x * SPACING, y * SPACING, z * SPACING);
      scene.add(cubie);

      const faceData = [
        { dir: [1, 0, 0], up: [0, 1, 0], check: x === 1 },
        { dir: [-1, 0, 0], up: [0, 1, 0], check: x === -1 },
        { dir: [0, 1, 0], up: [0, 0, -1], check: y === 1 },
        { dir: [0, -1, 0], up: [0, 0, 1], check: y === -1 },
        { dir: [0, 0, 1], up: [0, 1, 0], check: z === 1 },
        { dir: [0, 0, -1], up: [0, 1, 0], check: z === -1 },
      ];

      faceData.forEach(({ dir, up, check }) => {
        if (!check) return;

        const stickerGeo = new THREE.PlaneGeometry(STICKER_SIZE, STICKER_SIZE);
        const sticker = new THREE.Mesh(stickerGeo, stickerMat.clone());

        const normal = new THREE.Vector3(...dir);
        sticker.position.copy(cubie.position);
        sticker.position.add(normal.clone().multiplyScalar(CUBIE_SIZE / 2 + 0.01));

        const upVec = new THREE.Vector3(...up);
        sticker.lookAt(sticker.position.clone().add(normal));
        const rightVec = new THREE.Vector3().crossVectors(upVec, normal).normalize();
        const correctedUp = new THREE.Vector3().crossVectors(normal, rightVec);
        const matrix = new THREE.Matrix4();
        matrix.makeBasis(rightVec, correctedUp, normal);
        sticker.rotation.setFromRotationMatrix(matrix);

        sticker.userData.normal = normal;
        sticker.userData.placed = false;
        scene.add(sticker);
        stickers.push(sticker);
      });
    }
  }
}

let currentPlayer = 0;
let selectedShape = "circle";

function updateTurnUI() {
  const color = currentPlayer === 0 ? "#ff3355" : "#2f7bff";
  const name = currentPlayer === 0 ? "Red" : "Blue";
  document.getElementById("turn").innerHTML = `<span style="color:${color}">●</span> ${name}'s turn`;
}

function endTurn() {
  currentPlayer = 1 - currentPlayer;
  updateTurnUI();
  updateCardUI();
}

function updateCardUI() {
  const hand = document.getElementById("hand");
  hand.innerHTML = "";

  Object.values(SHAPES).forEach((shape) => {
    const card = document.createElement("button");
    card.className = "shape-card";
    if (shape.id === selectedShape) card.classList.add("selected");

    const preview = makeShapePreview(shape.id, currentPlayer);
    card.appendChild(preview);

    const info = document.createElement("div");
    info.className = "card-info";

    const nameLine = document.createElement("div");
    nameLine.className = "card-info-name";
    nameLine.textContent = shape.name;
    info.appendChild(nameLine);

    if (shape.tags && shape.tags.length > 0) {
      const tagsLine = document.createElement("div");
      tagsLine.className = "card-info-tags";
      shape.tags.forEach((tag) => {
        if (TAG_ICONS[tag]) {
          const icon = document.createElement("div");
          icon.className = "tag-icon";
          icon.innerHTML = TAG_ICONS[tag];
          tagsLine.appendChild(icon);
        }
      });
      info.appendChild(tagsLine);
    }

    if (shape.ability) {
      const abilityLine = document.createElement("div");
      abilityLine.className = "card-info-ability";
      abilityLine.textContent = shape.ability;
      info.appendChild(abilityLine);
    }

    card.appendChild(info);

    card.addEventListener("click", () => {
      selectedShape = shape.id;
      updateCardUI();
    });

    hand.appendChild(card);
  });
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hoveredSticker = null;

renderer.domElement.addEventListener("pointermove", (event) => {
  pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(
    stickers.filter((s) => !s.userData.placed)
  );

  if (hoveredSticker && hoveredSticker !== hits[0]?.object) {
    hoveredSticker.material = stickerMat.clone();
    hoveredSticker = null;
  }

  if (hits.length > 0) {
    const sticker = hits[0].object;
    if (!sticker.userData.placed) {
      hoveredSticker = sticker;
      sticker.material = hoverMat.clone();
    }
  }
});

renderer.domElement.addEventListener("click", () => {
  if (hoveredSticker && !hoveredSticker.userData.placed) {
    placeShape(hoveredSticker, selectedShape, currentPlayer);
    endTurn();
  }
});

function applyViewOffset() {
  const handHeight = 100;
  const aspect = window.innerWidth / window.innerHeight;
  const fov = camera.fov * (Math.PI / 180);
  const vFOV = 2 * Math.atan(Math.tan(fov / 2) / aspect);
  const shiftAngle = Math.atan(handHeight / window.innerHeight);
  const shiftWorld = 2 * camera.position.length() * Math.tan(shiftAngle / 2);
  const shiftY = (shiftWorld / (2 * Math.tan(vFOV / 2))) * window.innerHeight;

  camera.setViewOffset(
    window.innerWidth,
    window.innerHeight,
    0,
    -shiftY,
    window.innerWidth,
    window.innerHeight
  );
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  applyViewOffset();
}

window.addEventListener("resize", resize);
resize();
updateTurnUI();
updateCardUI();

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
