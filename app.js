import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const modelRoot = $("#vase-view");
const scene = new THREE.Scene();
scene.background = new THREE.Color("#f7f2e9");
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
camera.position.set(0, 1.8, 5.8);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
modelRoot.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xfff3df, 0x5e3d2c, 2.2));
const keyLight = new THREE.DirectionalLight(0xffd9a8, 4.5);
keyLight.position.set(-3.5, 6, 4);
keyLight.castShadow = true;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xfff4e3, 2.7);
fillLight.position.set(4, 3, 1);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0xc7834c, 2.1);
rimLight.position.set(1, 4, -4);
scene.add(rimLight);
const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.ShadowMaterial({ opacity: 0.12 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;
ground.receiveShadow = true;
scene.add(ground);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.enablePan = false;
controls.minDistance = 3.6;
controls.maxDistance = 8.5;
controls.minPolarAngle = Math.PI * 0.22;
controls.maxPolarAngle = Math.PI * 0.68;
controls.target.set(0, 1.15, 0);

const defaultState = {
  shape: "reference", chocolate: "dark", rim: "smooth", height: 14, width: 11,
  finishes: ["velvet"], motif: "none", engraving: "", font: "serif", engravingPosition: "center",
  image: null, imageUrl: null
};
let state = { ...defaultState, finishes: [...defaultState.finishes] };
let vaseGroup = new THREE.Group();
scene.add(vaseGroup);
let modelMesh = null;
let rimMesh = null;
let detailMeshes = [];
let uploadedDecal = null;
let loadedReference = null;
let loadedReferenceBounds = null;
let referencePromise = null;
let renderGeneration = 0;
let resizeObserver;
let price = 32;
let cart = [];
let toastTimer;

const chocolateColors = {
  dark: { color: "#663a28", roughness: 0.34 },
  milk: { color: "#9b5b36", roughness: 0.34 },
  white: { color: "#e5d1ad", roughness: 0.39 }
};

function resizeViewer() {
  const width = modelRoot.clientWidth;
  const height = modelRoot.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
resizeObserver = new ResizeObserver(resizeViewer);
resizeObserver.observe(modelRoot);
resizeViewer();

function createVaseTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const palette = state.chocolate === "dark"
    ? ["#2f160f", "#57301e", "#6a3b25"]
    : state.chocolate === "milk"
      ? ["#78452c", "#b5784c", "#c78c5c"]
      : ["#c4a982", "#ead8b9", "#f0e2c6"];
  ctx.fillStyle = palette[1];
  ctx.fillRect(0, 0, 512, 512);
  const gradient = ctx.createLinearGradient(0, 0, 512, 0);
  gradient.addColorStop(0, palette[0]);
  gradient.addColorStop(0.35, palette[2]);
  gradient.addColorStop(0.72, palette[1]);
  gradient.addColorStop(1, palette[0]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  let seed = 7843;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2800; i++) {
    const alpha = random() * 0.09;
    ctx.fillStyle = `rgba(${state.chocolate === "white" ? "87,60,37" : "255,218,162"},${alpha})`;
    ctx.fillRect(random() * 512, random() * 512, 1 + random() * 3, 1 + random() * 2);
  }
  if (state.finishes.includes("marble")) {
    ctx.globalAlpha = state.chocolate === "white" ? 0.23 : 0.18;
    ctx.strokeStyle = state.chocolate === "white" ? "#fff6e3" : "#dfb67c";
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      const y = 30 + i * 65;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(155, y - 45, 295, y + 52, 512, y - 12);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

function addCylindricalUvs(geometry) {
  if (geometry.attributes.uv || !geometry.attributes.position) return;
  const positions = geometry.attributes.position;
  const bounds = new THREE.Box3().setFromBufferAttribute(positions);
  const minY = bounds.min.y;
  const height = Math.max(bounds.max.y - minY, 0.001);
  const uvs = new Float32Array(positions.count * 2);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    uvs[i * 2] = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
    uvs[i * 2 + 1] = (y - minY) / height;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

function getProfile() {
  const profiles = {
    reference: [[0.38,0],[0.44,.05],[0.49,.18],[0.52,.42],[0.46,.68],[0.31,.84],[0.23,.9],[0.22,1],[0.28,1.01]],
    classic: [[0.3,0],[0.44,.06],[0.51,.22],[0.53,.48],[0.47,.72],[0.35,.86],[0.24,.91],[0.23,1],[0.29,1.01]],
    twist: [[0.31,0],[0.43,.05],[0.5,.25],[0.52,.55],[0.46,.78],[0.31,.9],[0.24,.94],[0.23,1],[0.29,1.01]],
    faceted: [[0.34,0],[0.42,.05],[0.47,.24],[0.48,.57],[0.44,.77],[0.31,.91],[0.24,.95],[0.23,1],[0.29,1.01]],
    cylinder: [[0.3,0],[0.36,.06],[0.36,.92],[0.28,.97],[0.24,.97],[0.24,1],[0.3,1.01]],
    organic: [[0.34,0],[0.44,.08],[0.5,.23],[0.47,.39],[0.53,.61],[0.44,.78],[0.29,.89],[0.23,.93],[0.24,1],[0.3,1.01]]
  };
  return profiles[state.shape] || profiles.classic;
}

function addGroundDetails(height, width) {
  const color = state.chocolate === "white" ? "#ac874f" : "#d7ab62";
  if (state.rim === "gold") {
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(width * 0.24, Math.max(height * 0.006, 0.012), 8, 48),
      new THREE.MeshStandardMaterial({ color: "#d8b66d", metalness: 0.72, roughness: 0.24 })
    );
    rim.position.y = height * 0.925;
    rim.rotation.x = Math.PI / 2;
    rimMesh = rim;
    vaseGroup.add(rim);
  }
  if (state.rim === "wavy") {
    const lip = new THREE.Mesh(
      new THREE.TorusGeometry(width * 0.13, Math.max(height * 0.01, 0.015), 8, 48),
      new THREE.MeshStandardMaterial({ color: chocolateColors[state.chocolate].color, roughness: 0.3 })
    );
    lip.position.y = height * 0.925;
    lip.rotation.x = Math.PI / 2;
    vaseGroup.add(lip);
    rimMesh = lip;
  }
  if (state.finishes.includes("gold") || state.finishes.includes("nuts") || state.motif === "confetti") {
    const fleckCount = state.finishes.includes("gold") ? 50 : 72;
    const points = [];
    for (let i = 0; i < fleckCount; i++) {
      const y = height * (0.25 + Math.random() * 0.62);
      const angle = Math.random() * Math.PI * 2;
      const radius = width * (0.12 + Math.random() * 0.12);
      points.push([Math.cos(angle) * radius, y, Math.sin(angle) * radius]);
    }
    const fleckGeometry = new THREE.BufferGeometry();
    fleckGeometry.setFromPoints(points.map(p => new THREE.Vector3(...p)));
    const flecks = new THREE.Points(fleckGeometry, new THREE.PointsMaterial({
      color: state.finishes.includes("gold") || state.motif === "confetti" ? color : "#b58045",
      size: state.finishes.includes("gold") ? 0.035 : 0.026,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9
    }));
    detailMeshes.push(flecks);
    vaseGroup.add(flecks);
  }
}

function createGeneratedVase() {
  const height = 2.1 * (state.height / 14);
  const widthScale = state.width / 11;
  const profile = getProfile().map(([r, y]) => new THREE.Vector2(r * widthScale, y * height));
  const segments = state.shape === "faceted" ? 10 : 96;
  const geometry = new THREE.LatheGeometry(profile, segments);
  if (state.shape === "twist") {
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i);
      const angle = (y / height) * Math.PI * 0.72;
      const x = positions.getX(i);
      const z = positions.getZ(i);
      positions.setX(i, x * Math.cos(angle) - z * Math.sin(angle));
      positions.setZ(i, x * Math.sin(angle) + z * Math.cos(angle));
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  if (state.shape === "faceted") {
    geometry.computeVertexNormals();
  }
  const finishGloss = state.finishes.includes("gloss");
  const material = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    map: createVaseTexture(),
    roughness: finishGloss ? 0.19 : chocolateColors[state.chocolate].roughness,
    metalness: 0.02,
    clearcoat: finishGloss ? 0.68 : 0.12,
    clearcoatRoughness: 0.28,
    flatShading: state.shape === "faceted"
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.y = 0;
  modelMesh = mesh;
  vaseGroup.add(mesh);
  addGroundDetails(height, widthScale);
  return height;
}

function loadReferenceModel() {
  if (loadedReference) return Promise.resolve(loadedReference);
  if (referencePromise) return referencePromise;
  const loader = new OBJLoader();
  referencePromise = fetch("./assets/vase final avec motifs.obj.gz").then(async response => {
    if (!response.ok || !response.body) {
      throw new Error(`Impossible de charger le modèle 3D (${response.status}).`);
    }
    if (typeof DecompressionStream === "undefined") {
      throw new Error("La décompression du modèle 3D n'est pas prise en charge par ce navigateur.");
    }
    const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
    const objectText = await new Response(decompressed).text();
    return loader.parse(objectText);
  }).then(object => {
    object.traverse(child => {
      if (!child.isMesh) return;
      child.geometry.computeVertexNormals();
      addCylindricalUvs(child.geometry);
      child.material = new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        map: createVaseTexture(),
        roughness: state.finishes.includes("gloss") ? 0.2 : chocolateColors[state.chocolate].roughness,
        clearcoat: state.finishes.includes("gloss") ? 0.65 : 0.12,
        clearcoatRoughness: 0.28,
        metalness: 0.01
      });
      child.castShadow = true;
      child.receiveShadow = true;
      modelMesh = child;
    });
    object.rotation.x = Math.PI / 2;
    object.updateMatrixWorld(true);
    loadedReferenceBounds = new THREE.Box3().setFromObject(object);
    loadedReference = object;
    return object;
  });
  return referencePromise;
}

function clearVase() {
  vaseGroup.traverse(child => {
    if (child.geometry && child !== ground) child.geometry.dispose();
    if (child.material) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach(material => {
        if (material.map) material.map.dispose();
        material.dispose();
      });
    }
  });
  while (vaseGroup.children.length) vaseGroup.remove(vaseGroup.children[0]);
  modelMesh = null;
  rimMesh = null;
  detailMeshes = [];
  uploadedDecal = null;
}

function makeEngravingTexture() {
  if (!state.engraving && state.motif === "none") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 512, 512);
  ctx.fillStyle = "#fff";
  if (state.engraving) {
    const font = state.font === "script" ? "italic 37px cursive" : state.font === "modern" ? "500 32px Arial" : "36px Georgia";
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const y = state.engravingPosition === "high" ? 205 : state.engravingPosition === "low" ? 330 : 270;
    ctx.fillText(state.engraving.slice(0, 30), 256, y, 390);
  }
  if (state.motif !== "none") {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const centerY = state.engraving ? 365 : 270;
    if (state.motif === "botanical") {
      ctx.beginPath();
      ctx.moveTo(256, centerY + 45); ctx.quadraticCurveTo(245, centerY, 258, centerY - 46); ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const y = centerY + 25 - i * 21;
        ctx.beginPath(); ctx.ellipse(239, y, 15, 7, -.5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(274, y - 10, 15, 7, .5, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (state.motif === "geometry") {
      for (let i = -1; i < 2; i++) {
        ctx.beginPath(); ctx.moveTo(210 + i * 34, centerY - 30); ctx.lineTo(236 + i * 34, centerY); ctx.lineTo(210 + i * 34, centerY + 30); ctx.stroke();
      }
    } else if (state.motif === "sunburst" || state.motif === "confetti") {
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(256 + Math.cos(angle) * 9, centerY + Math.sin(angle) * 9);
        ctx.lineTo(256 + Math.cos(angle) * 37, centerY + Math.sin(angle) * 37);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(256, centerY, 7, 0, Math.PI * 2); ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function applyEngraving() {
  const texture = makeEngravingTexture();
  if (!texture || !modelMesh) return;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.83,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    side: THREE.DoubleSide
  });
  const height = 0.42 * (state.height / 14);
  const width = 0.78 * (state.width / 11);
  const y = state.engravingPosition === "high" ? 1.45 : state.engravingPosition === "low" ? 0.58 : 1.05;
  const geometry = new DecalGeometry(
    modelMesh,
    new THREE.Vector3(0, y, state.shape === "reference" ? 0.27 : 0.34),
    new THREE.Euler(0, 0, 0),
    new THREE.Vector3(width, height, 0.5)
  );
  const decal = new THREE.Mesh(geometry, material);
  decal.renderOrder = 2;
  vaseGroup.add(decal);
  detailMeshes.push(decal);
}

function applyUploadedImage(generation) {
  if (!state.image || !modelMesh) return;
  const imageUrl = state.imageUrl;
  const img = new Image();
  img.onload = () => {
    if (!modelMesh || !state.image || state.imageUrl !== imageUrl || generation !== renderGeneration) return;
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const scale = Math.min(190 / img.width, 190 / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
    const pixels = ctx.getImageData(0, 0, 256, 256);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const luminance = pixels.data[i] * 0.299 + pixels.data[i + 1] * 0.587 + pixels.data[i + 2] * 0.114;
      const sourceAlpha = pixels.data[i + 3] / 255;
      pixels.data[i] = 204;
      pixels.data[i + 1] = 164;
      pixels.data[i + 2] = 98;
      pixels.data[i + 3] = Math.round((255 - luminance) * sourceAlpha * 0.9);
    }
    ctx.putImageData(pixels, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    const decal = new THREE.Mesh(
      new DecalGeometry(modelMesh, new THREE.Vector3(0, 1.12, state.shape === "reference" ? 0.28 : 0.34), new THREE.Euler(0, 0, 0), new THREE.Vector3(0.65, 0.65, 0.55)),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: true, polygonOffset: true, polygonOffsetFactor: -5, side: THREE.DoubleSide })
    );
    decal.renderOrder = 3;
    vaseGroup.add(decal);
    detailMeshes.push(decal);
  };
  img.onerror = () => showToast("Impossible de lire cette image. Essayez un autre fichier.");
  img.src = imageUrl;
}

async function renderVase() {
  const generation = ++renderGeneration;
  clearVase();
  $("#model-status").textContent = state.shape === "reference" ? "Chargement du modèle fourni…" : "Création du modèle 3D…";
  if (state.shape === "reference") {
    try {
      const object = await loadReferenceModel();
      if (generation !== renderGeneration) return;
      object.traverse(child => {
        if (child.isMesh) {
          const color = chocolateColors[state.chocolate];
          if (child.material) {
            if (child.material.map) child.material.map.dispose();
            child.material.dispose();
          }
          child.material = new THREE.MeshPhysicalMaterial({
            color: "#ffffff",
            map: createVaseTexture(),
            roughness: state.finishes.includes("gloss") ? 0.2 : color.roughness,
            clearcoat: state.finishes.includes("gloss") ? 0.65 : 0.12,
            clearcoatRoughness: 0.28
          });
          child.castShadow = true;
          child.receiveShadow = true;
          modelMesh = child;
        }
      });
      const bounds = loadedReferenceBounds;
      const size = bounds.getSize(new THREE.Vector3());
      const scale = 2.1 * (state.height / 14) / Math.max(size.y, 0.001);
      const widthScale = (state.width / 11) / Math.max(size.x / size.y, 0.001);
      object.scale.set(scale * widthScale, scale, scale * widthScale);
      object.position.y = -bounds.min.y * scale;
      vaseGroup.add(object);
      const refHeight = 2.1 * (state.height / 14);
      addGroundDetails(refHeight, state.width / 11);
    } catch (error) {
      if (generation !== renderGeneration) return;
      console.error("Échec du chargement du modèle de référence :", error);
      $("#model-status").textContent = "Modèle fourni indisponible — silhouette de secours";
      state.shape = "classic";
      $("#shape-select").value = "classic";
      createGeneratedVase();
    }
  } else {
    createGeneratedVase();
  }
  applyEngraving();
  applyUploadedImage(generation);
  $("#model-status").textContent = state.shape === "reference" ? "Modèle signature chargé" : "Silhouette générée en 3D";
}

function calculatePrice() {
  let total = 25 + ((state.height - 8) / 12) * 8 + ((state.width - 7) / 9) * 3;
  total += state.finishes.filter(finish => finish !== "velvet").length * 1.25;
  total += Math.min(state.engraving.trim().split(/\s+/).filter(Boolean).length, 8) * 0.65;
  total += state.motif !== "none" ? 1.5 : 0;
  total += state.image ? 4 : 0;
  total += state.shape === "reference" || state.shape === "twist" ? 2 : 0;
  return Math.round(Math.max(25, Math.min(50, total)));
}

function updatePrice() {
  price = calculatePrice();
  $("#live-price").textContent = `${price} €`;
}

function updateDimensions() {
  $("#height-value").textContent = state.height;
  $("#width-value").textContent = state.width;
  $("#viewer-height").textContent = state.height;
  updatePrice();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2500);
}

function addToCart(item) {
  const existing = cart.find(entry => entry.id === item.id);
  if (existing) existing.quantity += 1;
  else cart.push({ ...item, quantity: 1 });
  renderCart();
  showToast(`${item.name} ajouté au panier.`);
}

const products = [
  { id: "signature", name: "Le Signature", descriptor: "Le vase iconique · Chocolat noir", price: 32, color: "dark", shape: "shape-classic", badge: "Best-seller", tag: "signature" },
  { id: "cannele", name: "Le Cannelé", descriptor: "Reliefs délicats · Chocolat au lait", price: 29, color: "milk", shape: "shape-fluted", badge: "", tag: "cannele" },
  { id: "solaire", name: "Le Solaire", descriptor: "Silhouette sculptée · Chocolat noir", price: 36, color: "dark", shape: "shape-twist", badge: "Édition atelier", tag: "solaire" },
  { id: "ivoire", name: "L'Ivoire", descriptor: "Chocolat blanc & éclats dorés", price: 34, color: "white", shape: "shape-bulb", badge: "", tag: "ivoire" },
  { id: "torsade", name: "La Torsade", descriptor: "Lignes en mouvement · Chocolat lait", price: 38, color: "milk", shape: "shape-twist", badge: "Nouveau", tag: "torsade" },
  { id: "duo", name: "Le Duo", descriptor: "Marbrage bicolore · Noir & blanc", price: 42, color: "rose", shape: "shape-classic", badge: "", tag: "duo" },
  { id: "fleur", name: "La Florale", descriptor: "Motif botanique · Chocolat noir", price: 39, color: "dark", shape: "shape-fluted", badge: "Fait main", tag: "fleur" },
  { id: "galet", name: "Le Galet", descriptor: "Forme organique · Chocolat au lait", price: 35, color: "milk", shape: "shape-bulb", badge: "", tag: "galet" }
];

function renderProducts(filter = "") {
  const grid = $("#product-grid");
  const matches = products.filter(product => `${product.name} ${product.descriptor} ${product.badge}`.toLowerCase().includes(filter.toLowerCase()));
  if (!matches.length) {
    grid.innerHTML = '<p class="no-results">Aucune création ne correspond à votre recherche. Essayez un autre mot.</p>';
    return;
  }
  grid.innerHTML = matches.map(product => `
    <article class="product-card" data-product="${product.id}">
      <div class="product-image mini-${product.color} ${product.shape} ${product.id === "signature" ? "reference-vase" : ""}">
        ${product.badge ? `<span class="product-badge">${product.badge}</span>` : ""}
        <div class="mini-vase" aria-hidden="true">${product.id === "signature" ? '<i class="mini-handle mini-handle-left"></i><i class="mini-handle mini-handle-right"></i>' : ""}</div>
        <button class="product-quick" data-add-product="${product.id}">Ajouter au panier · ${product.price} €</button>
      </div>
      <div class="product-info"><div><h3>${product.name}</h3><p>${product.descriptor}</p><div class="product-swatches" aria-hidden="true"><i></i><i></i><i></i></div></div><strong>${product.price} €</strong></div>
    </article>`).join("");
  grid.querySelectorAll("[data-add-product]").forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    const product = products.find(item => item.id === button.dataset.addProduct);
    addToCart({ id: product.id, name: product.name, details: product.descriptor, price: product.price });
  }));
  grid.querySelectorAll(".product-card").forEach(card => card.addEventListener("click", () => {
    const product = products.find(item => item.id === card.dataset.product);
    const shapeMap = { signature: "reference", cannele: "faceted", solaire: "twist", ivoire: "organic", torsade: "twist", duo: "classic", fleur: "faceted", galet: "organic" };
    state.shape = shapeMap[product.id];
    state.chocolate = product.color === "white" ? "white" : product.color === "milk" ? "milk" : "dark";
    $("#shape-select").value = state.shape;
    $$(".choc-swatch").forEach(swatch => {
      const selected = swatch.dataset.chocolate === state.chocolate;
      swatch.classList.toggle("selected", selected);
      swatch.setAttribute("aria-pressed", String(selected));
    });
    $("#personnaliser").scrollIntoView({ behavior: "smooth" });
    renderVase();
    showToast(`${product.name} prêt à personnaliser.`);
  }));
}

function renderCart() {
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  $("#cart-count").textContent = count;
  $("#cart-items").innerHTML = cart.map((item, index) => `
    <article class="cart-item">
      <div class="cart-thumb">MC</div>
      <div><h3>${item.name}</h3><p>${item.details || "Vase personnalisé · Chocolat artisanal"}</p>
        <div class="cart-qty"><button data-qty="-1" data-index="${index}" aria-label="Diminuer la quantité">−</button><span>${item.quantity}</span><button data-qty="1" data-index="${index}" aria-label="Augmenter la quantité">+</button></div>
      </div>
      <div class="cart-item-price">${item.price * item.quantity} €<button class="remove-item" data-remove="${index}">Supprimer</button></div>
    </article>`).join("");
  $("#cart-total").textContent = `${cart.reduce((sum, item) => sum + item.price * item.quantity, 0)} €`;
  $("#cart-empty").classList.toggle("visible", !cart.length);
  $("#cart-bottom").hidden = !cart.length;
  $("#cart-items").hidden = !cart.length;
  $$("#cart-items [data-qty]").forEach(button => button.addEventListener("click", () => {
    const item = cart[Number(button.dataset.index)];
    item.quantity += Number(button.dataset.qty);
    if (item.quantity <= 0) cart.splice(Number(button.dataset.index), 1);
    renderCart();
  }));
  $$("#cart-items [data-remove]").forEach(button => button.addEventListener("click", () => {
    cart.splice(Number(button.dataset.remove), 1);
    renderCart();
  }));
}

function openCart() {
  $("#cart-overlay").classList.add("open");
  $("#cart-overlay").setAttribute("aria-hidden", "false");
  $("#close-cart").focus();
}
function closeCart() {
  $("#cart-overlay").classList.remove("open");
  $("#cart-overlay").setAttribute("aria-hidden", "true");
}

$("#shape-select").addEventListener("change", event => { state.shape = event.target.value; renderVase(); updatePrice(); });
$$(".choc-swatch").forEach(button => button.addEventListener("click", () => {
  state.chocolate = button.dataset.chocolate;
  $$(".choc-swatch").forEach(swatch => {
    const selected = swatch === button;
    swatch.classList.toggle("selected", selected);
    swatch.setAttribute("aria-pressed", String(selected));
  });
  renderVase();
  updatePrice();
}));
$$("[data-rim]").forEach(button => button.addEventListener("click", () => {
  state.rim = button.dataset.rim;
  $$("[data-rim]").forEach(item => item.classList.toggle("active", item === button));
  renderVase();
  updatePrice();
}));
$$(".finish-options input").forEach(input => input.addEventListener("change", () => {
  state.finishes = $$(".finish-options input:checked").map(item => item.value);
  renderVase();
  updatePrice();
}));
$("#height-range").addEventListener("input", event => {
  state.height = Math.min(20, Number(event.target.value));
  updateDimensions();
  renderVase();
});
$("#width-range").addEventListener("input", event => {
  state.width = Number(event.target.value);
  updateDimensions();
  renderVase();
});
$("#motif-select").addEventListener("change", event => { state.motif = event.target.value; renderVase(); updatePrice(); });
$("#engraving").addEventListener("input", event => { state.engraving = event.target.value; renderVase(); updatePrice(); });
$("#font-select").addEventListener("change", event => { state.font = event.target.value; renderVase(); });
$("#engraving-position").addEventListener("change", event => { state.engravingPosition = event.target.value; renderVase(); });
$("#image-upload").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Choisissez un fichier image valide.");
    event.target.value = "";
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showToast("L'image doit faire moins de 10 Mo.");
    event.target.value = "";
    return;
  }
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
  state.image = file;
  state.imageUrl = URL.createObjectURL(file);
  $("#clear-image").hidden = false;
  $(".upload-control b").textContent = file.name.length > 21 ? `${file.name.slice(0, 18)}…` : file.name;
  renderVase();
  updatePrice();
});
$("#clear-image").addEventListener("click", () => {
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
  state.image = null;
  state.imageUrl = null;
  $("#image-upload").value = "";
  $("#clear-image").hidden = true;
  $(".upload-control b").textContent = "Importer une image";
  renderVase();
  updatePrice();
});
$("#toggle-options").addEventListener("click", () => {
  const extra = $("#extra-options");
  extra.classList.toggle("collapsed");
  $("#toggle-options").innerHTML = extra.classList.contains("collapsed") ? "Plus d'options <span>＋</span>" : "Moins d'options <span>⌃</span>";
});
$("#generate-vase").addEventListener("click", () => {
  state.height = Math.min(20, Number($("#height-range").value));
  updateDimensions();
  renderVase();
  const chocolateName = { dark: "noir", milk: "au lait", white: "blanc" }[state.chocolate];
  const details = `${state.height} cm · Chocolat ${chocolateName}${state.engraving ? ` · « ${state.engraving.slice(0, 22)} »` : ""}${state.image ? " · image gravée" : ""}`;
  addToCart({ id: "custom-" + Date.now(), name: "Mon vase personnalisé", details, price });
  openCart();
});
$("#open-cart").addEventListener("click", openCart);
$("#close-cart").addEventListener("click", closeCart);
$("#cart-backdrop").addEventListener("click", closeCart);
$("#continue-shopping").addEventListener("click", closeCart);
$("#cart-continue").addEventListener("click", closeCart);
$("#checkout-button").addEventListener("click", () => {
  if (!cart.length) return;
  showToast("Paiement démo : votre commande est prête à être finalisée.");
  closeCart();
});
$("#mobile-menu").addEventListener("click", () => $(".main-nav").classList.toggle("open"));
$$(".main-nav a").forEach(link => link.addEventListener("click", () => $(".main-nav").classList.remove("open")));
$("#site-search").addEventListener("input", event => {
  const query = event.target.value.trim();
  renderProducts(query);
  if (query && $("#boutique").getBoundingClientRect().top > window.innerHeight) $("#boutique").scrollIntoView({ behavior: "smooth" });
});
$("#zoom-in").addEventListener("click", () => { camera.position.multiplyScalar(0.88); controls.update(); });
$("#zoom-out").addEventListener("click", () => { camera.position.multiplyScalar(1.12); controls.update(); });
window.addEventListener("keydown", event => { if (event.key === "Escape") closeCart(); });

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
renderProducts();
updateDimensions();
renderVase();
