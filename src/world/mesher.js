// 区块网格化：面剔除、AO、逐顶点平滑光照（天光×昼夜 + 方块光）
import * as THREE from 'three';
import { BLOCKS } from '../blocks.js';
import { textureIndex, buildAtlas } from '../textures.js';
import { Chunk, CHUNK_SIZE, WORLD_HEIGHT } from './chunk.js';

export const atlas = buildAtlas();

// 六个面：方向向量 + 四个顶点（逆时针，外法线）
const FACES = [
  { dir: [-1, 0, 0], corners: [[0,1,0],[0,0,0],[0,1,1],[0,0,1]], shade: 0.62 }, // -x
  { dir: [1, 0, 0],  corners: [[1,1,1],[1,0,1],[1,1,0],[1,0,0]], shade: 0.62 }, // +x
  { dir: [0, -1, 0], corners: [[1,0,1],[0,0,1],[1,0,0],[0,0,0]], shade: 0.5 },  // -y
  { dir: [0, 1, 0],  corners: [[0,1,1],[1,1,1],[0,1,0],[1,1,0]], shade: 1.0 },  // +y
  { dir: [0, 0, -1], corners: [[1,0,0],[0,0,0],[1,1,0],[0,1,0]], shade: 0.8 },  // -z
  { dir: [0, 0, 1],  corners: [[0,0,1],[1,0,1],[0,1,1],[1,1,1]], shade: 0.8 },  // +z
];

for (const face of FACES) {
  const [first, second] = [0, 1, 2].filter((axis) => face.dir[axis] === 0);
  face.tangents = face.corners.map((corner) => {
    const a = [0, 0, 0], b = [0, 0, 0];
    a[first] = 2 * corner[first] - 1;
    b[second] = 2 * corner[second] - 1;
    return [a, b];
  });
  face.uvAxes = face.dir[0] ? [2, 1] : face.dir[1] ? [0, 2] : [0, 1];
}
const isOpaqueId = Uint8Array.from(BLOCKS, (def) => Number(!!def?.opaque));

// 面着色材质：纹理 × AO × max(天光×昼夜系数, 方块光)
export function makeChunkMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: atlas.texture },
      skyBrightness: { value: 1.0 },   // 昼夜系数 0.05-1
      fogColor: { value: new THREE.Color(0xbed7ff) },
      fogNear: { value: 60 },
      fogFar: { value: 140 },
    },
    vertexShader: `
      attribute float shade;
      attribute vec2 light;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec2 vLight;
      varying float vDepth;
      void main() {
        vUv = uv;
        vColor = vec3(shade);
        vLight = light;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      uniform float skyBrightness;
      uniform vec3 fogColor;
      uniform float fogNear, fogFar;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec2 vLight;
      varying float vDepth;
      void main() {
        vec4 tex = texture2D(map, vUv);
        if (tex.a < 0.4) discard;
        float light = max(vLight.x * skyBrightness, vLight.y);
        light = max(light, 0.03);
        vec3 col = tex.rgb * vColor * light;
        float f = smoothstep(fogNear, fogFar, vDepth);
        col = mix(col, fogColor, f);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function makeFluidMaterial() {
  const m = makeChunkMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.side = THREE.DoubleSide; // 从水下也能看到水面
  m.fragmentShader = m.fragmentShader.replace('gl_FragColor = vec4(col, 1.0);', 'gl_FragColor = vec4(col, tex.a * 0.78);');
  return m;
}

export function makeCrossMaterial() {
  const m = makeChunkMaterial();
  m.side = THREE.DoubleSide;
  return m;
}

const { cols: ATLAS_COLS, rows: ATLAS_ROWS } = atlas;

const uvByName = new Map();
function tileUV(name) {
  const cached = uvByName.get(name);
  if (cached) return cached;
  const i = textureIndex[name] ?? 0;
  const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS);
  const e = 0.02; // 防渗色
  const uv = {
    u0: (col + e) / ATLAS_COLS, u1: (col + 1 - e) / ATLAS_COLS,
    v0: 1 - (row + 1 - e) / ATLAS_ROWS, v1: 1 - (row + e) / ATLAS_ROWS,
  };
  uvByName.set(name, uv);
  return uv;
}

// AO 查找表
function vertexAO(side1, side2, corner) {
  if (side1 && side2) return 0.45;
  return [0.45, 0.68, 0.84, 1.0][3 - (side1 + side2 + corner)];
}

export class Mesher {
  constructor(world) {
    this.world = world;
    this.neighbors = new Array(9);
  }

  // 带缓存的区块访问（网格化期间 99% 命中同一区块）
  _chunk(x, z) {
    return this.neighbors[((z >> 4) - this.minCz) * 3 + (x >> 4) - this.minCx];
  }

  getBlockFast(x, y, z) {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    const c = this._chunk(x, z);
    return c ? c.get(x & 15, y, z & 15) : 0;
  }

  lightAt(x, y, z) {
    if (y < 0) return 0;
    if (y >= WORLD_HEIGHT) return 15 << 8;
    const c = this._chunk(x, z);
    if (!c) return 15 << 8;
    const index = Chunk.index(x & 15, y, z & 15);
    return (c.sky[index] << 8) | c.blight[index];
  }

  build(chunk) {
    const baseX = chunk.cx * CHUNK_SIZE, baseZ = chunk.cz * CHUNK_SIZE;
    this.minCx = chunk.cx - 1;
    this.minCz = chunk.cz - 1;
    for (let z = 0; z < 3; z++) {
      for (let x = 0; x < 3; x++) {
        this.neighbors[z * 3 + x] = this.world.getChunk(this.minCx + x, this.minCz + z);
      }
    }

    const buffer = () => ({ pos: [], uv: [], shade: [], light: [], idx: [] });
    const solid = buffer(), fluid = buffer(), cross = buffer();
    const data = chunk.data;
    const topY = chunk.topY();

    for (let y = 0; y <= topY; y++) {
      for (let z = 0; z < CHUNK_SIZE; z++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const index = Chunk.index(x, y, z);
          const id = data[index];
          if (id === 0) continue;
          if (x > 0 && x < 15 && z > 0 && z < 15 && y > 0 && y < topY &&
              isOpaqueId[data[index - 1]] && isOpaqueId[data[index + 1]] &&
              isOpaqueId[data[index - 16]] && isOpaqueId[data[index + 16]] &&
              isOpaqueId[data[index - 256]] && isOpaqueId[data[index + 256]]) continue;
          const def = BLOCKS[id];
          if (!def) continue;
          const wx = baseX + x, wy = y, wz = baseZ + z;

          if (def.name === 'oak_door') {
            this.buildDoor(cross, def, wx, wy, wz);
          } else if (def.render === 'cross' || def.render === 'torch') {
            this.buildCross(cross, def, wx, wy, wz);
          } else if (def.render === 'dust') {
            this.buildDust(cross, def, wx, wy, wz);
          } else if (def.render === 'fluid') {
            this.buildCube(fluid, def, wx, wy, wz, true);
          } else {
            this.buildCube(solid, def, wx, wy, wz, false);
          }
        }
      }
    }

    return { solid, fluid, cross };
  }

  buildCube(buf, def, wx, wy, wz, isFluid) {
    const selfId = def.id;
    const above = isFluid ? this.getBlockFast(wx, wy + 1, wz) : 0;
    const topH = isFluid && above !== selfId ? 0.875 : 1.0;

    for (let f = 0; f < 6; f++) {
      const face = FACES[f];
      const nx = wx + face.dir[0], ny = wy + face.dir[1], nz = wz + face.dir[2];
      const nId = this.getBlockFast(nx, ny, nz);
      const nDef = BLOCKS[nId];
      if (nDef && nId !== 0) {
        if (nDef.opaque) continue;
        if (nId === selfId) continue;
        if (isFluid && nDef.isFluid) continue;
      }
      if (isFluid && face.dir[1] === 1 && above === selfId) continue;

      // 选择纹理
      let texName;
      if (face.dir[1] === 1) texName = def.tex.top;
      else if (face.dir[1] === -1) texName = def.tex.bottom;
      else if (def.tex.front && face.dir[2] === -1) texName = def.tex.front;
      else texName = def.tex.side;
      const { u0, u1, v0, v1 } = tileUV(texName);

      const base = buf.pos.length / 3;
      const [uAxis, vAxis] = face.uvAxes;
      const baseLight = this.lightAt(nx, ny, nz);

      for (let c = 0; c < 4; c++) {
        const corner = face.corners[c];
        let px = wx + corner[0], py = wy + corner[1], pz = wz + corner[2];
        if (isFluid && corner[1] === 1) py = wy + topH;
        buf.pos.push(px, py, pz);
        buf.uv.push(corner[uAxis] === 0 ? u0 : u1, corner[vAxis] === 0 ? v0 : v1);

        const [a, b] = face.tangents[c];
        const x1 = nx + a[0], y1 = ny + a[1], z1 = nz + a[2];
        const x2 = nx + b[0], y2 = ny + b[1], z2 = nz + b[2];
        const x3 = x1 + b[0], y3 = y1 + b[1], z3 = z1 + b[2];
        const side1 = isOpaqueId[this.getBlockFast(x1, y1, z1)];
        const side2 = isOpaqueId[this.getBlockFast(x2, y2, z2)];
        const cornerBlock = isOpaqueId[this.getBlockFast(x3, y3, z3)];
        const ao = isFluid ? 1 : vertexAO(side1, side2, cornerBlock);
        buf.shade.push(face.shade * ao);
        // 两个通道各占一字节，四点求和不会进位。
        const packed = baseLight +
          (side1 ? baseLight : this.lightAt(x1, y1, z1)) +
          (side2 ? baseLight : this.lightAt(x2, y2, z2)) +
          (cornerBlock ? baseLight : this.lightAt(x3, y3, z3));
        buf.light.push((packed >> 8) / 60, (packed & 255) / 60);
      }
      buf.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }

  cellLight(wx, wy, wz) {
    const packed = this.lightAt(wx, wy, wz);
    return [(packed >> 8) / 15, (packed & 255) / 15];
  }

  buildDoor(buf, def, x, y, z) {
    const open = this.world.redstone?.isDoorOpen(x, y, z);
    for (let half = 0; half < 2; half++) {
      if (half && this.getBlockFast(x, y + 1, z) !== 0) break;
      const { u0, u1, v0, v1 } = tileUV(half ? def.tex.top : def.tex.side);
      const [sky, light] = this.cellLight(x, y + half, z);
      const base = buf.pos.length / 3;
      const corners = open ? [[0.12, 0, 0.12], [0.12, 0, 0.96], [0.12, 1, 0.12], [0.12, 1, 0.96]] :
        [[0, 0, 0.5], [1, 0, 0.5], [0, 1, 0.5], [1, 1, 0.5]];
      for (const [i, [dx, dy, dz]] of corners.entries()) {
        buf.pos.push(x + dx, y + half + dy, z + dz);
        buf.uv.push(i % 2 ? u1 : u0, i > 1 ? v1 : v0);
        buf.shade.push(1);
        buf.light.push(sky, light);
      }
      buf.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }

  buildCross(buf, def, wx, wy, wz) {
    const { u0, u1, v0, v1 } = tileUV(def.tex.side || def.tex.top);
    const [sky, blk] = this.cellLight(wx, wy, wz);
    const quads = def.render === 'torch'
      ? [ // 火把：细竖条两面
        [[0.45, 0, 0.5], [0.45, 0, 0.5], [0.45, 0.7, 0.5], [0.55, 0.7, 0.5]],
        [[0.5, 0, 0.45], [0.5, 0, 0.55], [0.5, 0.7, 0.45], [0.5, 0.7, 0.55]],
      ]
      : [ // 交叉植物
        [[0, 0, 0], [1, 0, 1], [0, 1, 0], [1, 1, 1]],
        [[1, 0, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1]],
      ];
    for (const q of quads) {
      const base = buf.pos.length / 3;
      const [bl0, br0, tl, tr] = q;
      const verts = [
        { p: bl0, uv: [u0, v0] }, { p: br0, uv: [u1, v0] },
        { p: tl, uv: [u0, v1] }, { p: tr, uv: [u1, v1] },
      ];
      for (const v of verts) {
        buf.pos.push(wx + v.p[0], wy + v.p[1], wz + v.p[2]);
        buf.uv.push(...v.uv);
        buf.shade.push(1);
        buf.light.push(sky, blk);
      }
      buf.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }

  buildDust(buf, def, wx, wy, wz) {
    const { u0, u1, v0, v1 } = tileUV(def.tex.side || def.tex.top);
    const [sky, blk] = this.cellLight(wx, wy, wz);
    const base = buf.pos.length / 3;
    const h = 0.02;
    const verts = [
      { p: [0, h, 0], uv: [u0, v0] }, { p: [1, h, 0], uv: [u1, v0] },
      { p: [0, h, 1], uv: [u0, v1] }, { p: [1, h, 1], uv: [u1, v1] },
    ];
    for (const v of verts) {
      buf.pos.push(wx + v.p[0], wy + v.p[1], wz + v.p[2]);
      buf.uv.push(...v.uv);
      buf.shade.push(1);
      buf.light.push(sky, blk);
    }
    buf.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
}

export function buffersToGeometry(buf) {
  if (buf.idx.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(buf.shade, 1));
  g.setAttribute('light', new THREE.Float32BufferAttribute(buf.light, 2));
  g.setIndex(buf.idx);
  return g;
}
