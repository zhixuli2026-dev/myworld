import * as THREE from 'three';

// The 4 x 4 source sheet is split into independent mip chains. Layer zero
// is reserved for the original atlas (workstations, crops, special items).
const sheet = [
  'grass_top', 'dirt', 'stone', 'sand',
  'log_side', 'log_top', 'planks', 'stone_bricks',
  'leaves', 'pine_needles', 'peat', 'gravel',
  'terracotta', 'netherrack', 'wool_white', 'cobblestone',
];
const vegetation = ['reeds', 'rose', 'dandelion'];
const woodland = ['twig', 'fern', 'grass_blade', 'oak_ridge', 'timber', 'fieldstone', 'chest_front', 'riverbed', 'bank'];
const minerals = [
  'coal_ore','iron_ore','gold_ore','diamond_ore',
  'redstone_ore','quartz_ore','obsidian','nether_brick',
  'end_stone','end_stone_bricks','purpur_block','glowstone',
  'snow','soul_sand','furnace_front','crafting_side',
];
const extras = ['grass_side', 'water', 'lava', 'survey_beacon', 'torch', 'redstone_torch', 'furnace_front_lit', 'furnace_side'];
extras.push('glacier','lake_ice','frost_lamp');
export const layer = Object.fromEntries([...sheet, ...vegetation, ...woodland, ...minerals, ...extras].map((name, i) => [name, i + 1]));
layer.purpur_pillar_side = layer.purpur_block;
layer.mossy_cobblestone = layer.fieldstone;
layer.chest_side = layer.chest_front;
layer.chest_top = layer.timber;
layer.ochre_rock = layer.terracotta;
export const surfaceDefines = Object.fromEntries(Object.entries(layer).map(([name, id]) => ['T_' + name.toUpperCase(), id]));

const side = 256;
const count = sheet.length + vegetation.length + woodland.length + minerals.length;
function makeArray(color) {
  const texture = new THREE.DataArrayTexture(new Uint8Array(side * side * count * 4), side, side, count);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export const surfaces = {
  albedo: { value: makeArray(true) },
  relief: { value: makeArray(false) },
  detailed: { value: false },
  woodlandReady: { value: false },
  mineralsReady: { value: false },
};

function packTile(ctx, index) {
  const pixels = ctx.getImageData(0, 0, side, side).data;
  const rgb = surfaces.albedo.value.image.data;
  const normals = surfaces.relief.value.image.data;
  const base = index * side * side * 4;
  const height = new Float32Array(side * side);
  const leaves = index === 8 || index === 9, plant = index >= sheet.length && index < layer.grass_blade;
  const strength = [1.2, 1.5, 1.6, 0.85, 2.1, 1.2, 1.6, 2.4, 1.25, 1, 1.3, 1.8, 1.3, 2, 0.55, 2.3, .5,.5,.5, .9,.7,.95, 2.6,1.7,2.75,1.5,2.4,1.4][index] ?? 1.75;
  const roughness = [210, 218, 174, 223, 190, 160, 145, 186, 135, 168, 218, 155, 189, 218, 235, 175, 160,160,160, 165,172,145, 171,152,178,168,151,202][index] ?? 180;
  for (let i = 0; i < side * side; i++) {
    const s = 4 * ((side - 1 - (i >> 8)) * side + (i & 255));
    const r = pixels[s], g = pixels[s + 1], b = pixels[s + 2];
    const d = base + 4 * i;
    rgb[d] = r; rgb[d + 1] = g; rgb[d + 2] = b;
    const h = (r + g * 2 + b) / 1020;
    rgb[d + 3] = leaves ? Math.min(255, Math.max(0, (g - 33) * 11)) : plant ? Math.min(255,Math.max(0, (Math.max(r,g,b)-10)*10)) : pixels[s + 3];
    height[i] = h;
  }
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      const dx = height[y * side + ((x - 1) & 255)] - height[y * side + ((x + 1) & 255)];
      const dy = height[((y - 1) & 255) * side + x] - height[((y + 1) & 255) * side + x];
      const scale = strength * 127 / Math.sqrt(1 + strength * strength * (dx * dx + dy * dy));
      const d = base + 4 * i;
      normals[d] = 128 + scale * dx;
      normals[d + 1] = 128 + scale * dy;
      normals[d + 2] = roughness + (0.5 - height[i]) * 36;
      normals[d + 3] = height[i] * 255;
    }
  }
}

async function loadSurfaces() {
  const image = new Image();
  image.src = new URL('./surface.webp', import.meta.url).href;
  const plants = new Image();
  plants.src = new URL('./plants.webp', import.meta.url).href;
  await Promise.all([image.decode(), plants.decode()]);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const span = image.width / 4;
  // Keep each asynchronous sheet writer in its own layer range.
  for (let i = 0; i < sheet.length + vegetation.length; i++) {
    ctx.clearRect(0, 0, side, side);
    if (i < sheet.length) {
      ctx.drawImage(image, (i % 4) * span + 2, (i >> 2) * span + 2, span - 4, span - 4, 0, 0, side, side);
    } else {
      const width = plants.width / vegetation.length;
      ctx.drawImage(plants, (i-sheet.length)*width, 0, width, plants.height, 0, 0, side, side);
    }
    packTile(ctx, i);
  }
  surfaces.albedo.value.needsUpdate = surfaces.relief.value.needsUpdate = true;
  surfaces.detailed.value = true;
}
async function loadWoodland() {
  const image = new Image();
  image.src = new URL('./woodland.webp', import.meta.url).href;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cols=[0,417,836,1254], rows=[0,403,822,1254];
  const sx=image.width/1254, sy=image.height/1254;
  for (let i=0; i<woodland.length; i++) {
    const x=i%3, y=Math.floor(i/3);
    ctx.drawImage(image, (cols[x]+3)*sx, (rows[y]+3)*sy,
      (cols[x+1]-cols[x]-6)*sx, (rows[y+1]-rows[y]-6)*sy, 0,0,side,side);
    packTile(ctx, layer[woodland[i]]-1);
  }
  surfaces.albedo.value.needsUpdate = surfaces.relief.value.needsUpdate = true;
  surfaces.woodlandReady.value = true;
}
async function loadMinerals() {
  const image = new Image();
  image.src = new URL('./minerals.webp', import.meta.url).href;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const span=image.width/4;
  for(let i=0;i<minerals.length;i++) {
    ctx.drawImage(image, (i%4)*span+2, (i>>2)*span+2, span-4, span-4, 0,0,side,side);
    packTile(ctx, layer[minerals[i]]-1);
  }
  surfaces.albedo.value.needsUpdate = surfaces.relief.value.needsUpdate = true;
  surfaces.mineralsReady.value = true;
}

export const materialsReady = Promise.all([
  loadMinerals().catch(e => console.warn('使用基础矿物', e)),
  loadSurfaces().catch(e => console.warn('使用基础材质', e)),
  loadWoodland().catch(e => console.warn('使用基础植被', e)),
]);
