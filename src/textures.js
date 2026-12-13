// 程序化生成 16×16 像素纹理，组装成纹理图集
// 所有纹理为原创绘制（像素噪声算法），不使用任何受版权保护的美术资源
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const TILE = 16;

// ---------- 像素绘制辅助 ----------
function makeCtx() {
  const c = document.createElement('canvas');
  c.width = TILE; c.height = TILE;
  return c.getContext('2d');
}

// 用带色偏的噪点填充整个 tile
function noisyFill(ctx, rand, base, vary = 16, varyG = null, varyB = null) {
  const img = ctx.createImageData(TILE, TILE);
  const d = img.data;
  for (let i = 0; i < TILE * TILE; i++) {
    const v = (rand() - 0.5) * 2;
    d[i * 4]     = Math.max(0, Math.min(255, base[0] + v * vary));
    d[i * 4 + 1] = Math.max(0, Math.min(255, base[1] + v * (varyG ?? vary)));
    d[i * 4 + 2] = Math.max(0, Math.min(255, base[2] + v * (varyB ?? vary)));
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function px(ctx, x, y, [r, g, b, a = 255]) {
  ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
  ctx.fillRect(x, y, 1, 1);
}

function sprinkle(ctx, rand, n, color, alpha = 255) {
  for (let i = 0; i < n; i++) {
    px(ctx, Math.floor(rand() * TILE), Math.floor(rand() * TILE), [...color, alpha]);
  }
}

function blotches(ctx, rand, n, color, size = 2) {
  for (let i = 0; i < n; i++) {
    const x = Math.floor(rand() * (TILE - size)), y = Math.floor(rand() * (TILE - size));
    ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
    ctx.fillRect(x, y, size, size);
  }
}

// ---------- 各纹理生成器 ----------
// 每个生成器: (ctx, rand) => void
const generators = {
  grass_top(ctx, rand) {
    noisyFill(ctx, rand, [106, 170, 64], 20);
    blotches(ctx, rand, 8, [92, 150, 55], 2);
    blotches(ctx, rand, 5, [120, 190, 75], 1);
  },
  dirt(ctx, rand) {
    noisyFill(ctx, rand, [134, 96, 67], 18);
    blotches(ctx, rand, 6, [110, 76, 50], 2);
    blotches(ctx, rand, 4, [160, 120, 88], 1);
  },
  grass_side(ctx, rand) {
    generators.dirt(ctx, rand);
    // 顶部草皮层
    for (let x = 0; x < TILE; x++) {
      const depth = 2 + Math.floor(rand() * 3);
      for (let y = 0; y < depth; y++) {
        px(ctx, x, y, [106 + (rand() - 0.5) * 30, 170 + (rand() - 0.5) * 30, 64]);
      }
    }
  },
  stone(ctx, rand) {
    noisyFill(ctx, rand, [125, 125, 125], 10);
    blotches(ctx, rand, 5, [105, 105, 105], 2);
    blotches(ctx, rand, 4, [145, 145, 145], 1);
  },
  cobblestone(ctx, rand) {
    noisyFill(ctx, rand, [110, 110, 110], 8);
    // 石块缝隙
    ctx.fillStyle = 'rgb(70,70,70)';
    const lines = [[0, 5, 16, 1], [0, 11, 16, 1], [5, 0, 1, 5], [11, 0, 1, 6], [3, 6, 1, 5], [9, 6, 1, 6], [14, 7, 1, 4]];
    for (const [x, y, w, h] of lines) ctx.fillRect(x, y, w, h);
    blotches(ctx, rand, 10, [135, 135, 135], 2);
    blotches(ctx, rand, 6, [88, 88, 88], 1);
  },
  bedrock(ctx, rand) {
    noisyFill(ctx, rand, [85, 85, 85], 35);
    blotches(ctx, rand, 8, [40, 40, 40], 3);
    blotches(ctx, rand, 6, [130, 130, 130], 2);
  },
  sand(ctx, rand) {
    noisyFill(ctx, rand, [219, 207, 163], 14);
    blotches(ctx, rand, 6, [200, 188, 145], 2);
  },
  gravel(ctx, rand) {
    noisyFill(ctx, rand, [136, 126, 126], 20);
    blotches(ctx, rand, 8, [100, 92, 92], 2);
    blotches(ctx, rand, 5, [165, 155, 150], 1);
  },
  log_side(ctx, rand) {
    noisyFill(ctx, rand, [102, 81, 50], 8);
    // 竖向木纹
    for (let x = 0; x < TILE; x += 3) {
      ctx.fillStyle = 'rgba(70,55,32,0.7)';
      const off = Math.floor(rand() * 3);
      ctx.fillRect(x, off, 1, TILE - off);
    }
    sprinkle(ctx, rand, 8, [125, 100, 62]);
  },
  log_top(ctx, rand) {
    noisyFill(ctx, rand, [177, 142, 90], 10);
    // 年轮
    ctx.strokeStyle = 'rgb(120,95,55)';
    for (let r = 2; r < 8; r += 2) {
      ctx.strokeRect(8 - r, 8 - r, r * 2, r * 2);
    }
    // 树皮边框
    ctx.strokeStyle = 'rgb(102,81,50)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, TILE, TILE);
  },
  leaves(ctx, rand) {
    // 透明孔洞 + 深浅绿叶
    const img = ctx.createImageData(TILE, TILE);
    const d = img.data;
    for (let i = 0; i < TILE * TILE; i++) {
      const r = rand();
      if (r < 0.15) { d[i*4+3] = 0; continue; } // 镂空
      const v = (rand() - 0.5) * 40;
      d[i * 4]     = 45 + v * 0.5;
      d[i * 4 + 1] = 115 + v;
      d[i * 4 + 2] = 35 + v * 0.4;
      d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  },
  planks(ctx, rand) {
    noisyFill(ctx, rand, [168, 136, 82], 10);
    // 横向木板缝
    ctx.fillStyle = 'rgb(110,85,48)';
    for (let y = 3; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    // 竖向错缝
    for (let row = 0; row < 4; row++) {
      const x = (row * 5 + 4) % TILE;
      ctx.fillRect(x, row * 4, 1, 3);
    }
    sprinkle(ctx, rand, 6, [190, 158, 100]);
  },
  glass(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.strokeStyle = 'rgba(220,235,240,0.9)';
    ctx.strokeRect(0.5, 0.5, TILE - 1, TILE - 1);
    // 高光斜纹
    ctx.strokeStyle = 'rgba(235,245,250,0.55)';
    ctx.beginPath();
    ctx.moveTo(3, 13); ctx.lineTo(13, 3);
    ctx.moveTo(8, 14); ctx.lineTo(14, 8);
    ctx.stroke();
  },
  water(ctx, rand) {
    noisyFill(ctx, rand, [52, 95, 218], 12, 12, 20);
    // 波纹
    ctx.fillStyle = 'rgba(120,160,240,0.5)';
    for (let i = 0; i < 5; i++) {
      const y = Math.floor(rand() * TILE);
      ctx.fillRect(Math.floor(rand() * 8), y, 6, 1);
    }
  },
  lava(ctx, rand) {
    noisyFill(ctx, rand, [212, 90, 18], 30, 20, 8);
    blotches(ctx, rand, 8, [255, 200, 60], 2);
    blotches(ctx, rand, 5, [160, 50, 10], 2);
  },
  coal_ore(ctx, rand) {
    generators.stone(ctx, rand);
    blotches(ctx, rand, 6, [35, 35, 35], 2);
    blotches(ctx, rand, 3, [20, 20, 20], 1);
  },
  iron_ore(ctx, rand) {
    generators.stone(ctx, rand);
    blotches(ctx, rand, 6, [216, 175, 147], 2);
    blotches(ctx, rand, 3, [180, 130, 100], 1);
  },
  gold_ore(ctx, rand) {
    generators.stone(ctx, rand);
    blotches(ctx, rand, 5, [250, 220, 80], 2);
    blotches(ctx, rand, 3, [210, 170, 40], 1);
  },
  diamond_ore(ctx, rand) {
    generators.stone(ctx, rand);
    blotches(ctx, rand, 5, [120, 230, 225], 2);
    blotches(ctx, rand, 3, [80, 190, 200], 1);
  },
  redstone_ore(ctx, rand) {
    generators.stone(ctx, rand);
    blotches(ctx, rand, 6, [220, 40, 40], 2);
    blotches(ctx, rand, 3, [255, 90, 90], 1);
  },
  crafting_top(ctx, rand) {
    generators.planks(ctx, rand);
    ctx.strokeStyle = 'rgb(80,60,35)'; ctx.lineWidth = 1;
    ctx.strokeRect(1.5, 1.5, 13, 13);
    ctx.strokeRect(4.5, 4.5, 7, 7);
    ctx.fillStyle = 'rgb(80,60,35)';
    ctx.fillRect(7, 1, 2, 3); ctx.fillRect(7, 12, 2, 3);
    ctx.fillRect(1, 7, 3, 2); ctx.fillRect(12, 7, 3, 2);
  },
  crafting_side(ctx, rand) {
    generators.planks(ctx, rand);
    ctx.fillStyle = 'rgb(80,60,35)';
    ctx.fillRect(3, 4, 4, 3); ctx.fillRect(9, 4, 4, 3);
    ctx.fillRect(3, 10, 10, 1);
    ctx.fillStyle = 'rgb(200,170,110)';
    ctx.fillRect(4, 5, 2, 1); ctx.fillRect(10, 5, 2, 1);
  },
  furnace_side(ctx, rand) {
    generators.cobblestone(ctx, rand);
  },
  furnace_front(ctx, rand) {
    generators.cobblestone(ctx, rand);
    ctx.fillStyle = 'rgb(35,35,35)';
    ctx.fillRect(4, 6, 8, 7);
    ctx.fillStyle = 'rgb(70,70,70)';
    ctx.fillRect(4, 6, 8, 1);
  },
  furnace_front_lit(ctx, rand) {
    generators.furnace_front(ctx, rand);
    ctx.fillStyle = 'rgb(230,150,40)';
    ctx.fillRect(5, 8, 6, 4);
    ctx.fillStyle = 'rgb(255,210,80)';
    ctx.fillRect(6, 9, 4, 2);
  },
  brick(ctx, rand) {
    noisyFill(ctx, rand, [150, 97, 83], 10);
    ctx.fillStyle = 'rgb(188, 175, 168)';
    for (let y = 3; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    for (let row = 0; row < 4; row++) {
      const off = (row % 2) * 4;
      for (let x = off; x < TILE; x += 8) ctx.fillRect(x, row * 4, 1, 3);
    }
  },
  stone_bricks(ctx, rand) {
    noisyFill(ctx, rand, [118, 118, 118], 8);
    ctx.fillStyle = 'rgb(80,80,80)';
    for (let y = 7; y < TILE; y += 8) ctx.fillRect(0, y, TILE, 1);
    ctx.fillRect(7, 0, 1, 7); ctx.fillRect(3, 8, 1, 8); ctx.fillRect(11, 8, 1, 8);
  },
  snow(ctx, rand) {
    noisyFill(ctx, rand, [240, 248, 252], 8, 8, 6);
  },
  cactus_side(ctx, rand) {
    noisyFill(ctx, rand, [60, 130, 45], 12);
    ctx.fillStyle = 'rgb(35, 90, 28)';
    for (let x = 2; x < TILE; x += 4) ctx.fillRect(x, 0, 1, TILE);
    sprinkle(ctx, rand, 6, [180, 220, 160]);
  },
  cactus_top(ctx, rand) {
    noisyFill(ctx, rand, [70, 145, 52], 10);
    ctx.strokeStyle = 'rgb(35, 90, 28)';
    ctx.strokeRect(1.5, 1.5, 13, 13);
  },
  tnt_side(ctx, rand) {
    noisyFill(ctx, rand, [200, 60, 40], 15);
    ctx.fillStyle = 'rgb(240, 225, 190)';
    ctx.fillRect(0, 5, TILE, 6);
    ctx.fillStyle = 'rgb(30,30,30)';
    ctx.font = 'bold 7px monospace';
    ctx.fillText('TNT', 3, 10);
  },
  tnt_top(ctx, rand) {
    noisyFill(ctx, rand, [200, 60, 40], 15);
    ctx.fillStyle = 'rgb(40,40,40)';
    ctx.fillRect(6, 6, 4, 4);
  },
  obsidian(ctx, rand) {
    noisyFill(ctx, rand, [25, 18, 38], 12);
    blotches(ctx, rand, 5, [50, 35, 70], 2);
  },
  torch(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 90, 45)';
    ctx.fillRect(7, 6, 2, 10);
    ctx.fillStyle = 'rgb(255, 210, 90)';
    ctx.fillRect(6, 2, 4, 4);
    ctx.fillStyle = 'rgb(255, 240, 170)';
    ctx.fillRect(7, 3, 2, 2);
  },
  ladder(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 110, 60)';
    ctx.fillRect(2, 0, 2, TILE); ctx.fillRect(12, 0, 2, TILE);
    for (let y = 2; y < TILE; y += 4) ctx.fillRect(2, y, 12, 2);
  },
  rose(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(60, 130, 45)';
    ctx.fillRect(7, 8, 2, 8);
    ctx.fillRect(5, 11, 2, 1);
    ctx.fillStyle = 'rgb(200, 30, 40)';
    ctx.fillRect(5, 3, 6, 5);
    ctx.fillStyle = 'rgb(240, 80, 90)';
    ctx.fillRect(7, 4, 2, 2);
  },
  dandelion(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(60, 130, 45)';
    ctx.fillRect(7, 8, 2, 8);
    ctx.fillStyle = 'rgb(240, 220, 40)';
    ctx.fillRect(5, 3, 6, 5);
    ctx.fillStyle = 'rgb(250, 245, 150)';
    ctx.fillRect(7, 5, 2, 2);
  },
  door_oak_top(ctx, rand) {
    noisyFill(ctx, rand, [150, 118, 70], 8);
    ctx.fillStyle = 'rgb(110, 85, 48)';
    ctx.fillRect(0, 0, TILE, 1); ctx.fillRect(0, 15, TILE, 1);
    ctx.fillRect(0, 0, 1, TILE); ctx.fillRect(15, 0, 1, TILE);
    ctx.fillStyle = 'rgb(60, 45, 25)';
    ctx.fillRect(4, 3, 8, 4);
  },
  door_oak_bottom(ctx, rand) {
    generators.door_oak_top(ctx, rand);
    ctx.fillStyle = 'rgb(60, 45, 25)';
    ctx.fillRect(4, 3, 8, 0); // reset hole area
    noisyFill(ctx, rand, [150, 118, 70], 0); // noop keep
    ctx.fillStyle = 'rgb(150, 118, 70)';
    ctx.fillRect(4, 3, 8, 4);
    ctx.fillStyle = 'rgb(200, 180, 60)';
    ctx.fillRect(11, 8, 2, 2);
  },
  redstone_dust(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgba(180, 30, 30, 0.95)';
    ctx.fillRect(7, 0, 2, TILE);
    ctx.fillRect(0, 7, TILE, 2);
    ctx.fillStyle = 'rgba(255, 90, 90, 0.9)';
    ctx.fillRect(6, 6, 4, 4);
  },
  redstone_torch(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 90, 45)';
    ctx.fillRect(7, 7, 2, 9);
    ctx.fillStyle = 'rgb(230, 40, 40)';
    ctx.fillRect(6, 3, 4, 4);
  },
  lever(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(110, 110, 110)';
    ctx.fillRect(4, 10, 8, 5);
    ctx.fillStyle = 'rgb(140, 110, 60)';
    ctx.fillRect(7, 3, 2, 8);
  },
  piston_side(ctx, rand) {
    generators.planks(ctx, rand);
    ctx.fillStyle = 'rgb(110, 110, 110)';
    ctx.fillRect(0, 0, TILE, 2);
    ctx.fillRect(0, 14, TILE, 2);
  },
  piston_top(ctx, rand) {
    noisyFill(ctx, rand, [160, 160, 160], 10);
    ctx.strokeStyle = 'rgb(90, 90, 90)';
    ctx.strokeRect(2.5, 2.5, 11, 11);
    ctx.fillStyle = 'rgb(120, 90, 45)';
    ctx.fillRect(5, 5, 6, 6);
  },
  // ---- 下界 ----
  netherrack(ctx, rand) {
    noisyFill(ctx, rand, [110, 45, 45], 18);
    blotches(ctx, rand, 7, [80, 28, 28], 2);
    blotches(ctx, rand, 5, [140, 65, 60], 1);
  },
  glowstone(ctx, rand) {
    noisyFill(ctx, rand, [170, 130, 70], 15);
    blotches(ctx, rand, 8, [255, 220, 120], 3);
    blotches(ctx, rand, 5, [230, 180, 90], 2);
  },
  soul_sand(ctx, rand) {
    noisyFill(ctx, rand, [85, 65, 52], 12);
    // 灵魂脸纹
    ctx.fillStyle = 'rgb(60, 45, 35)';
    ctx.fillRect(4, 5, 2, 3); ctx.fillRect(10, 5, 2, 3);
    ctx.fillRect(6, 10, 4, 2);
  },
  quartz_ore(ctx, rand) {
    generators.netherrack(ctx, rand);
    blotches(ctx, rand, 6, [235, 225, 215], 2);
    blotches(ctx, rand, 3, [200, 190, 180], 1);
  },
  portal(ctx, rand) {
    // 紫色旋涡
    const img = ctx.createImageData(TILE, TILE);
    const d = img.data;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const i = (y * TILE + x) * 4;
        const v = Math.sin(x * 0.8 + y * 0.5) * Math.cos(y * 0.7 - x * 0.3);
        const n = rand() * 0.3;
        d[i]     = 120 + v * 80 + n * 60;
        d[i + 1] = 30 + v * 20;
        d[i + 2] = 180 + v * 60 + n * 40;
        d[i + 3] = 230;
      }
    }
    ctx.putImageData(img, 0, 0);
  },
  bed_top(ctx, rand) {
    noisyFill(ctx, rand, [210, 210, 210], 6);
    // 枕头区
    ctx.fillStyle = 'rgb(240, 240, 240)';
    ctx.fillRect(1, 1, 14, 4);
    ctx.fillStyle = 'rgb(180, 180, 180)';
    ctx.fillRect(1, 5, 14, 1);
  },
  bed_side(ctx, rand) {
    noisyFill(ctx, rand, [190, 190, 190], 5);
    ctx.fillStyle = 'rgb(160, 120, 70)';
    ctx.fillRect(0, 11, 16, 5);
    ctx.fillStyle = 'rgb(220, 220, 220)';
    ctx.fillRect(1, 3, 14, 8);
  },
  bed_bottom(ctx, rand) {
    noisyFill(ctx, rand, [140, 100, 60], 10);
    ctx.fillStyle = 'rgba(80, 55, 30, 0.6)';
    for (let x = 2; x < TILE; x += 4) ctx.fillRect(x, 0, 1, TILE);
  },
  wool_white(ctx, rand) {
    noisyFill(ctx, rand, [228, 230, 230], 8);
    blotches(ctx, rand, 6, [205, 208, 208], 2);
  },
  farmland(ctx, rand) {
    generators.dirt(ctx, rand);
    ctx.fillStyle = 'rgba(90, 55, 30, 0.35)';
    for (let y = 0; y < TILE; y += 2) ctx.fillRect(0, y, TILE, 1);
    ctx.fillStyle = 'rgba(70, 45, 25, 0.25)';
    for (let y = 1; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
  },
  wheat_stage_0(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(80, 140, 40)';
    ctx.fillRect(7, 10, 2, 6);
  },
  wheat_stage_1(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(90, 160, 45)';
    ctx.fillRect(7, 8, 2, 8); ctx.fillRect(6, 9, 1, 3); ctx.fillRect(9, 10, 1, 3);
  },
  wheat_stage_2(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(100, 170, 50)';
    ctx.fillRect(7, 6, 2, 10); ctx.fillRect(6, 8, 1, 4); ctx.fillRect(9, 7, 1, 4);
  },
  wheat_stage_3(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 180, 55)';
    ctx.fillRect(7, 4, 2, 12); ctx.fillRect(5, 7, 2, 4); ctx.fillRect(9, 6, 2, 4);
  },
  wheat_stage_4(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(160, 190, 60)';
    ctx.fillRect(7, 3, 2, 13); ctx.fillRect(5, 6, 2, 5); ctx.fillRect(9, 5, 2, 5);
    ctx.fillStyle = 'rgb(200, 200, 70)';
    ctx.fillRect(6, 3, 1, 3); ctx.fillRect(9, 2, 1, 3);
  },
  wheat_stage_5(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(180, 180, 55)';
    ctx.fillRect(7, 2, 2, 14); ctx.fillRect(5, 5, 2, 6); ctx.fillRect(9, 4, 2, 6);
    ctx.fillStyle = 'rgb(210, 190, 65)';
    ctx.fillRect(4, 2, 3, 4); ctx.fillRect(9, 1, 3, 4);
  },
  wheat_stage_6(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(190, 170, 50)';
    ctx.fillRect(7, 2, 2, 14); ctx.fillRect(5, 4, 2, 7); ctx.fillRect(9, 3, 2, 7);
    ctx.fillStyle = 'rgb(220, 190, 60)';
    ctx.fillRect(3, 1, 4, 5); ctx.fillRect(9, 1, 4, 5);
    ctx.fillStyle = 'rgb(200, 180, 55)';
    ctx.fillRect(4, 7, 2, 2); ctx.fillRect(10, 6, 2, 2);
  },
  wheat_stage_7(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(200, 170, 45)';
    ctx.fillRect(7, 2, 2, 14); ctx.fillRect(5, 3, 2, 8); ctx.fillRect(9, 3, 2, 8);
    ctx.fillStyle = 'rgb(230, 200, 60)';
    ctx.fillRect(2, 1, 5, 6); ctx.fillRect(9, 1, 5, 6);
    ctx.fillStyle = 'rgb(210, 180, 50)';
    ctx.fillRect(3, 8, 3, 2); ctx.fillRect(10, 8, 3, 2);
  },
  carrots_stage_0(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(70, 140, 40)';
    ctx.fillRect(7, 10, 2, 6);
    ctx.fillStyle = 'rgb(160, 90, 20)';
    ctx.fillRect(7, 13, 2, 2);
  },
  carrots_stage_1(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(80, 150, 45)';
    ctx.fillRect(7, 7, 2, 9); ctx.fillRect(6, 9, 1, 3); ctx.fillRect(9, 10, 1, 3);
    ctx.fillStyle = 'rgb(190, 110, 25)';
    ctx.fillRect(7, 12, 2, 3);
  },
  carrots_stage_2(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(90, 165, 50)';
    ctx.fillRect(7, 5, 2, 11); ctx.fillRect(5, 8, 2, 4); ctx.fillRect(9, 7, 2, 4);
    ctx.fillStyle = 'rgb(210, 120, 30)';
    ctx.fillRect(6, 11, 2, 3); ctx.fillRect(8, 12, 2, 3);
  },
  carrots_stage_3(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(70, 150, 45)';
    ctx.fillRect(7, 3, 2, 13); ctx.fillRect(5, 7, 2, 5); ctx.fillRect(9, 6, 2, 5);
    ctx.fillStyle = 'rgb(230, 130, 35)';
    ctx.fillRect(5, 10, 3, 4); ctx.fillRect(8, 11, 3, 4);
    ctx.fillStyle = 'rgb(250, 170, 60)';
    ctx.fillRect(6, 11, 1, 1); ctx.fillRect(9, 12, 1, 1);
  },
  potatoes_stage_0(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(75, 145, 45)';
    ctx.fillRect(7, 10, 2, 6);
    ctx.fillStyle = 'rgb(140, 115, 70)';
    ctx.fillRect(7, 13, 2, 2);
  },
  potatoes_stage_1(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(85, 155, 50)';
    ctx.fillRect(7, 7, 2, 9); ctx.fillRect(6, 9, 1, 3); ctx.fillRect(9, 10, 1, 3);
    ctx.fillStyle = 'rgb(160, 135, 85)';
    ctx.fillRect(7, 12, 2, 3);
  },
  potatoes_stage_2(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(95, 170, 55)';
    ctx.fillRect(7, 5, 2, 11); ctx.fillRect(5, 8, 2, 4); ctx.fillRect(9, 7, 2, 4);
    ctx.fillStyle = 'rgb(180, 150, 95)';
    ctx.fillRect(6, 11, 2, 3); ctx.fillRect(8, 12, 2, 3);
  },
  potatoes_stage_3(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(80, 155, 50)';
    ctx.fillRect(7, 3, 2, 13); ctx.fillRect(5, 7, 2, 5); ctx.fillRect(9, 6, 2, 5);
    ctx.fillStyle = 'rgb(200, 165, 100)';
    ctx.fillRect(5, 10, 3, 4); ctx.fillRect(8, 11, 3, 4);
    ctx.fillStyle = 'rgb(120, 90, 55)';
    ctx.fillRect(6, 12, 1, 1); ctx.fillRect(9, 11, 1, 1);
  },
  beetroots_stage_0(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(70, 140, 40)';
    ctx.fillRect(7, 10, 2, 6);
    ctx.fillStyle = 'rgb(120, 30, 55)';
    ctx.fillRect(7, 13, 2, 2);
  },
  beetroots_stage_1(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(80, 150, 45)';
    ctx.fillRect(7, 7, 2, 9); ctx.fillRect(6, 9, 1, 3); ctx.fillRect(9, 10, 1, 3);
    ctx.fillStyle = 'rgb(140, 35, 65)';
    ctx.fillRect(7, 12, 2, 3);
  },
  beetroots_stage_2(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(90, 165, 50)';
    ctx.fillRect(7, 5, 2, 11); ctx.fillRect(5, 8, 2, 4); ctx.fillRect(9, 7, 2, 4);
    ctx.fillStyle = 'rgb(160, 40, 75)';
    ctx.fillRect(6, 11, 2, 3); ctx.fillRect(8, 12, 2, 3);
  },
  beetroots_stage_3(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(75, 150, 45)';
    ctx.fillRect(7, 3, 2, 13); ctx.fillRect(5, 7, 2, 5); ctx.fillRect(9, 6, 2, 5);
    ctx.fillStyle = 'rgb(180, 45, 85)';
    ctx.fillRect(5, 10, 3, 4); ctx.fillRect(8, 11, 3, 4);
    ctx.fillStyle = 'rgb(220, 70, 110)';
    ctx.fillRect(6, 11, 1, 1); ctx.fillRect(9, 12, 1, 1);
  },
  // ---- 结构相关 ----
  mossy_cobblestone(ctx, rand) {
    generators.cobblestone(ctx, rand);
    blotches(ctx, rand, 10, [60, 100, 45], 2);
    blotches(ctx, rand, 8, [80, 130, 60], 1);
  },
  chest_top(ctx, rand) {
    noisyFill(ctx, rand, [180, 140, 70], 10);
    ctx.fillStyle = 'rgb(120, 90, 45)';
    ctx.fillRect(1, 6, 14, 4);
  },
  chest_side(ctx, rand) {
    noisyFill(ctx, rand, [180, 140, 70], 10);
    ctx.fillStyle = 'rgb(120, 90, 45)';
    ctx.fillRect(3, 4, 10, 7);
  },
  chest_front(ctx, rand) {
    generators.chest_side(ctx, rand);
    ctx.fillStyle = 'rgb(80, 60, 30)';
    ctx.fillRect(6, 5, 4, 3);
  },
  mob_spawner(ctx, rand) {
    ctx.fillStyle = 'rgb(25, 25, 25)';
    ctx.fillRect(0, 0, TILE, TILE);
    ctx.strokeStyle = 'rgb(100, 100, 100)';
    ctx.lineWidth = 1;
    ctx.strokeRect(1.5, 1.5, 13, 13);
    ctx.beginPath();
    ctx.moveTo(1, 1); ctx.lineTo(15, 15);
    ctx.moveTo(15, 1); ctx.lineTo(1, 15);
    ctx.stroke();
    ctx.fillStyle = 'rgb(120, 60, 180)';
    ctx.fillRect(6, 6, 4, 4);
  },
  nether_brick(ctx, rand) {
    noisyFill(ctx, rand, [45, 22, 28], 8);
    ctx.fillStyle = 'rgb(20, 10, 13)';
    for (let y = 3; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    for (let row = 0; row < 4; row++) {
      const off = (row % 2) * 4;
      for (let x = off; x < TILE; x += 8) ctx.fillRect(x, row * 4, 1, 3);
    }
  },
  // ---- End / 终局内容 ----
  end_stone(ctx, rand) {
    noisyFill(ctx, rand, [220, 225, 195], 12);
    blotches(ctx, rand, 6, [200, 205, 175], 2);
    blotches(ctx, rand, 4, [180, 185, 160], 1);
  },
  end_stone_bricks(ctx, rand) {
    generators.end_stone(ctx, rand);
    ctx.fillStyle = 'rgb(170, 175, 150)';
    for (let y = 3; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    for (let row = 0; row < 4; row++) {
      const off = (row % 2) * 4;
      for (let x = off; x < TILE; x += 8) ctx.fillRect(x, row * 4, 1, 3);
    }
  },
  purpur_block(ctx, rand) {
    noisyFill(ctx, rand, [170, 140, 170], 10);
    ctx.fillStyle = 'rgb(140, 110, 140)';
    for (let y = 3; y < TILE; y += 4) ctx.fillRect(0, y, TILE, 1);
    for (let row = 0; row < 4; row++) {
      const off = (row % 2) * 4;
      for (let x = off; x < TILE; x += 8) ctx.fillRect(x, row * 4, 1, 3);
    }
  },
  purpur_pillar_top(ctx, rand) {
    generators.purpur_block(ctx, rand);
    ctx.fillStyle = 'rgb(150, 120, 150)';
    ctx.fillRect(6, 0, 1, TILE);
    ctx.fillRect(10, 0, 1, TILE);
    ctx.fillRect(0, 6, TILE, 1);
    ctx.fillRect(0, 10, TILE, 1);
  },
  purpur_pillar_side(ctx, rand) {
    generators.purpur_block(ctx, rand);
    ctx.fillStyle = 'rgb(150, 120, 150)';
    ctx.fillRect(6, 0, 1, TILE);
    ctx.fillRect(10, 0, 1, TILE);
  },
  chorus_plant(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 100, 140)';
    ctx.fillRect(5, 4, 6, 8);
    ctx.fillRect(4, 5, 8, 6);
    ctx.fillStyle = 'rgb(90, 70, 110)';
    ctx.fillRect(5, 4, 6, 1); ctx.fillRect(5, 11, 6, 1);
    ctx.fillRect(4, 5, 1, 6); ctx.fillRect(11, 5, 1, 6);
  },
  chorus_flower(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 110, 160)';
    ctx.fillRect(6, 2, 4, 12);
    ctx.fillRect(2, 6, 12, 4);
    ctx.fillStyle = 'rgb(170, 140, 190)';
    ctx.fillRect(7, 4, 2, 8);
    ctx.fillRect(4, 7, 8, 2);
  },
  dragon_egg(ctx, rand) {
    noisyFill(ctx, rand, [20, 12, 28], 8);
    ctx.fillStyle = 'rgb(160, 70, 150)';
    for (let i = 0; i < 8; i++) {
      const x = Math.floor(rand() * 12) + 2;
      const y = Math.floor(rand() * 12) + 2;
      ctx.fillRect(x, y, 2, 1);
    }
  },
  end_portal_frame_top(ctx, rand) {
    generators.end_stone(ctx, rand);
    ctx.fillStyle = 'rgb(60, 45, 60)';
    ctx.fillRect(3, 3, 10, 10);
    ctx.fillStyle = 'rgb(100, 80, 100)';
    ctx.fillRect(5, 5, 6, 6);
  },
  end_portal_frame_side(ctx, rand) {
    generators.end_stone(ctx, rand);
    ctx.fillStyle = 'rgb(60, 45, 60)';
    ctx.fillRect(3, 4, 10, 8);
    ctx.fillStyle = 'rgb(100, 80, 100)';
    ctx.fillRect(5, 6, 6, 5);
  },
  end_portal(ctx, rand) {
    // 深紫黑色漩涡
    const img = ctx.createImageData(TILE, TILE);
    const d = img.data;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const i = (y * TILE + x) * 4;
        const v = Math.sin(x * 0.9 + y * 0.6) * Math.cos(y * 0.8 - x * 0.4);
        const n = rand() * 0.3;
        d[i]     = 60 + v * 40 + n * 30;
        d[i + 1] = 10 + v * 10;
        d[i + 2] = 90 + v * 50 + n * 30;
        d[i + 3] = 230;
      }
    }
    ctx.putImageData(img, 0, 0);
  },
  end_crystal(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgba(200, 120, 200, 0.35)';
    ctx.beginPath(); ctx.arc(8, 8, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(180, 90, 180, 0.5)';
    ctx.beginPath(); ctx.arc(8, 8, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(240, 200, 240)';
    ctx.fillRect(7, 7, 2, 2);
  },
  enchanting_table_top(ctx, rand) {
    noisyFill(ctx, rand, [90, 55, 95], 10);
    ctx.fillStyle = 'rgb(60, 35, 60)';
    ctx.fillRect(2, 2, 12, 12);
    ctx.fillStyle = 'rgb(120, 80, 50)';
    ctx.fillRect(4, 10, 8, 3);
    ctx.fillStyle = 'rgb(170, 140, 90)';
    ctx.fillRect(5, 9, 6, 2);
  },
  enchanting_table_side(ctx, rand) {
    noisyFill(ctx, rand, [80, 50, 85], 10);
    ctx.fillStyle = 'rgb(60, 35, 60)';
    ctx.fillRect(1, 1, 14, 6);
    ctx.fillStyle = 'rgb(120, 80, 50)';
    ctx.fillRect(3, 3, 10, 2);
  },
  brewing_stand(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(90, 90, 90)';
    ctx.fillRect(6, 12, 4, 4);
    ctx.fillStyle = 'rgb(140, 140, 140)';
    ctx.fillRect(7, 4, 2, 8);
    ctx.fillStyle = 'rgba(180, 220, 120, 0.6)';
    ctx.fillRect(3, 6, 3, 4);
    ctx.fillRect(10, 6, 3, 4);
    ctx.fillRect(6, 2, 4, 4);
  },
};

// ---------- 物品图标生成器（同样是 16×16） ----------
export const itemGenerators = {
  stick(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 90, 45)';
    for (let i = 0; i < 10; i++) ctx.fillRect(3 + i, 12 - i, 2, 2);
  },
  coal(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    blotches(ctx, rand, 5, [30, 30, 30], 3);
    blotches(ctx, rand, 3, [55, 55, 55], 2);
  },
  iron_ingot(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(200, 200, 200)';
    ctx.fillRect(3, 6, 10, 5);
    ctx.fillStyle = 'rgb(235, 235, 235)';
    ctx.fillRect(3, 6, 10, 1);
    ctx.fillStyle = 'rgb(160, 160, 160)';
    ctx.fillRect(3, 10, 10, 1);
  },
  gold_ingot(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(230, 200, 60)';
    ctx.fillRect(3, 6, 10, 5);
    ctx.fillStyle = 'rgb(250, 230, 120)';
    ctx.fillRect(3, 6, 10, 1);
    ctx.fillStyle = 'rgb(190, 160, 40)';
    ctx.fillRect(3, 10, 10, 1);
  },
  diamond(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 230, 225)';
    ctx.beginPath();
    ctx.moveTo(8, 2); ctx.lineTo(13, 6); ctx.lineTo(8, 14); ctx.lineTo(3, 6);
    ctx.fill();
    ctx.fillStyle = 'rgb(200, 250, 248)';
    ctx.fillRect(6, 4, 3, 2);
  },
  redstone_item(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    blotches(ctx, rand, 4, [200, 40, 40], 2);
    blotches(ctx, rand, 3, [255, 110, 110], 1);
  },
  apple(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(210, 40, 40)';
    ctx.fillRect(4, 5, 8, 8);
    ctx.fillRect(5, 4, 6, 1);
    ctx.fillStyle = 'rgb(120, 80, 40)';
    ctx.fillRect(8, 2, 1, 3);
    ctx.fillStyle = 'rgb(240, 120, 120)';
    ctx.fillRect(5, 6, 2, 2);
  },
  bread(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(190, 140, 70)';
    ctx.fillRect(2, 6, 12, 5);
    ctx.fillStyle = 'rgb(220, 175, 105)';
    ctx.fillRect(3, 7, 10, 2);
  },
  raw_pork(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(235, 140, 140)';
    ctx.fillRect(3, 5, 10, 7);
    ctx.fillStyle = 'rgb(250, 200, 200)';
    ctx.fillRect(5, 6, 3, 3);
  },
  cooked_pork(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(150, 90, 45)';
    ctx.fillRect(3, 5, 10, 7);
    ctx.fillStyle = 'rgb(190, 130, 75)';
    ctx.fillRect(5, 6, 3, 3);
  },
  beef_raw(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(190, 60, 60)';
    ctx.fillRect(3, 5, 10, 7);
    ctx.fillStyle = 'rgb(245, 220, 210)';
    ctx.fillRect(5, 6, 2, 2);
  },
  steak(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(110, 60, 30)';
    ctx.fillRect(3, 5, 10, 7);
    ctx.fillStyle = 'rgb(150, 95, 55)';
    ctx.fillRect(5, 6, 3, 3);
  },
  egg(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(235, 230, 210)';
    ctx.fillRect(5, 4, 6, 9);
    ctx.fillRect(6, 3, 4, 1);
  },
  feather(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(230, 230, 230)';
    for (let i = 0; i < 9; i++) ctx.fillRect(4 + i, 12 - i, 3, 1);
  },
  leather(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(150, 100, 55)';
    ctx.fillRect(3, 4, 10, 9);
    ctx.fillStyle = 'rgb(175, 125, 75)';
    ctx.fillRect(5, 6, 6, 5);
  },
  bone(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(225, 220, 200)';
    for (let i = 0; i < 8; i++) ctx.fillRect(4 + i, 11 - i, 2, 2);
    ctx.fillRect(3, 12, 3, 2); ctx.fillRect(10, 2, 3, 2);
  },
  arrow_item(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 110, 60)';
    for (let i = 0; i < 10; i++) ctx.fillRect(3 + i, 12 - i, 1, 1);
    ctx.fillStyle = 'rgb(180, 180, 180)';
    ctx.fillRect(12, 2, 2, 2);
    ctx.fillStyle = 'rgb(230, 230, 230)';
    ctx.fillRect(2, 12, 2, 1); ctx.fillRect(2, 13, 1, 1);
  },
  gunpowder(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    blotches(ctx, rand, 5, [80, 80, 80], 2);
    blotches(ctx, rand, 3, [130, 130, 130], 1);
  },
  string(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.strokeStyle = 'rgb(230, 230, 230)';
    ctx.beginPath(); ctx.moveTo(3, 12); ctx.quadraticCurveTo(12, 12, 12, 4); ctx.stroke();
  },
  glass_bottle(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.strokeStyle = 'rgba(200, 225, 235, 0.9)';
    ctx.strokeRect(4.5, 5.5, 7, 8);
    ctx.strokeRect(6.5, 2.5, 3, 3);
  },
  bucket(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(170, 170, 170)';
    ctx.fillRect(3, 6, 10, 7);
    ctx.fillStyle = 'rgb(120, 120, 120)';
    ctx.fillRect(3, 6, 10, 1);
    ctx.strokeStyle = 'rgb(170,170,170)';
    ctx.beginPath(); ctx.arc(8, 6, 4, Math.PI, 0); ctx.stroke();
  },
  water_bucket(ctx, rand) {
    itemGenerators.bucket(ctx, rand);
    ctx.fillStyle = 'rgb(52, 95, 218)';
    ctx.fillRect(4, 7, 8, 5);
  },
  lava_bucket(ctx, rand) {
    itemGenerators.bucket(ctx, rand);
    ctx.fillStyle = 'rgb(212, 90, 18)';
    ctx.fillRect(4, 7, 8, 5);
  },
  wheat_seeds(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(120, 150, 50)';
    sprinkle(ctx, rand, 10, [150, 190, 60]);
  },
  wheat(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(210, 180, 70)';
    for (let i = 0; i < 5; i++) ctx.fillRect(3 + i * 2, 3, 1, 10);
  },
  wooden_door_item(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    generators.door_oak_top(ctx, rand);
    ctx.fillStyle = 'rgb(200, 180, 60)';
    ctx.fillRect(11, 8, 2, 2);
  },
  flint(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(60, 60, 65)';
    ctx.beginPath();
    ctx.moveTo(4, 12); ctx.lineTo(8, 3); ctx.lineTo(12, 9); ctx.lineTo(9, 13);
    ctx.fill();
    ctx.fillStyle = 'rgb(95, 95, 100)';
    ctx.fillRect(7, 5, 2, 3);
  },
  flint_and_steel(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    itemGenerators.flint(ctx, rand);
    ctx.strokeStyle = 'rgb(170, 170, 175)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(10, 10, 4, -0.5, 1.8); ctx.stroke();
  },
  bed_item(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    // 床垫
    ctx.fillStyle = 'rgb(220, 220, 220)';
    ctx.fillRect(2, 6, 12, 7);
    ctx.fillStyle = 'rgb(240, 240, 240)';
    ctx.fillRect(2, 6, 12, 2);
    // 床腿
    ctx.fillStyle = 'rgb(130, 90, 55)';
    ctx.fillRect(2, 13, 2, 2);
    ctx.fillRect(12, 13, 2, 2);
  },
  quartz(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(235, 228, 220)';
    ctx.beginPath();
    ctx.moveTo(8, 2); ctx.lineTo(12, 7); ctx.lineTo(9, 14); ctx.lineTo(4, 9);
    ctx.fill();
    ctx.fillStyle = 'rgb(250, 246, 240)';
    ctx.fillRect(7, 4, 2, 3);
  },
  gold_nugget(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    blotches(ctx, rand, 4, [235, 205, 70], 2);
    blotches(ctx, rand, 2, [250, 230, 130], 1);
  },
  ghast_tear(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(200, 220, 235)';
    ctx.beginPath();
    ctx.moveTo(8, 3); ctx.quadraticCurveTo(13, 9, 8, 13); ctx.quadraticCurveTo(3, 9, 8, 3);
    ctx.fill();
    ctx.fillStyle = 'rgb(235, 245, 250)';
    ctx.fillRect(6, 6, 2, 2);
  },
  magma_cream(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(60, 30, 20)';
    ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = 'rgb(255, 150, 40)';
    ctx.fillRect(5, 5, 3, 3); ctx.fillRect(9, 8, 3, 3);
  },
  ender_pearl(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(20, 90, 85)';
    ctx.beginPath(); ctx.arc(8, 8, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(60, 160, 150)';
    ctx.fillRect(6, 5, 3, 3);
  },
  slime_ball(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(110, 200, 90)';
    ctx.beginPath(); ctx.arc(8, 8, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(150, 230, 130)';
    ctx.fillRect(6, 5, 3, 3);
  },
  spider_eye(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(150, 30, 30)';
    ctx.beginPath(); ctx.arc(8, 8, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(220, 80, 60)';
    ctx.fillRect(6, 6, 2, 2);
  },
  rotten_flesh(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 90, 50)';
    ctx.fillRect(4, 5, 9, 6);
    ctx.fillStyle = 'rgb(100, 130, 50)';
    ctx.fillRect(5, 6, 3, 2); ctx.fillRect(10, 8, 2, 2);
  },
  chest_item(ctx, rand) {
    generators.chest_top(ctx, rand);
  },
  milk_bucket(ctx, rand) {
    itemGenerators.bucket(ctx, rand);
    ctx.fillStyle = 'rgb(245, 245, 240)';
    ctx.fillRect(4, 7, 8, 5);
    ctx.fillStyle = 'rgb(255, 255, 255)';
    ctx.fillRect(5, 8, 3, 2);
  },
  shears(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(200, 200, 205)';
    // 左刃
    for (let i = 0; i < 7; i++) ctx.fillRect(3 + i, 10 - i, 2, 2);
    // 右刃
    for (let i = 0; i < 7; i++) ctx.fillRect(7 + i, 6 + i, 2, 2);
    ctx.fillStyle = 'rgb(140, 140, 145)';
    ctx.fillRect(3, 11, 3, 2);
    ctx.fillRect(11, 3, 2, 3);
  },
  carrot(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(230, 120, 30)';
    ctx.beginPath();
    ctx.moveTo(8, 4); ctx.lineTo(11, 11); ctx.lineTo(8, 13); ctx.lineTo(5, 11);
    ctx.fill();
    ctx.fillStyle = 'rgb(60, 130, 45)';
    ctx.fillRect(7, 1, 2, 3);
  },
  potato(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(180, 150, 100)';
    ctx.fillRect(5, 5, 7, 8);
    ctx.fillStyle = 'rgb(200, 170, 120)';
    ctx.fillRect(6, 6, 4, 5);
    ctx.fillStyle = 'rgb(90, 70, 45)';
    ctx.fillRect(6, 9, 1, 1); ctx.fillRect(9, 7, 1, 1);
  },
  beetroot(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 30, 60)';
    ctx.beginPath(); ctx.arc(8, 9, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(200, 60, 90)';
    ctx.fillRect(7, 7, 2, 2);
    ctx.fillStyle = 'rgb(60, 130, 45)';
    ctx.fillRect(7, 2, 2, 4);
    ctx.fillRect(5, 3, 2, 2); ctx.fillRect(9, 3, 2, 2);
  },
  bowl(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 100, 55)';
    ctx.fillRect(4, 7, 8, 6);
    ctx.fillStyle = 'rgb(160, 120, 75)';
    ctx.fillRect(5, 8, 6, 4);
  },
  raw_chicken(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(230, 170, 170)';
    ctx.fillRect(3, 5, 10, 7);
    ctx.fillStyle = 'rgb(250, 220, 220)';
    ctx.fillRect(5, 6, 3, 3);
    ctx.fillStyle = 'rgb(200, 140, 140)';
    ctx.fillRect(11, 7, 2, 3);
  },
  cooked_chicken(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(180, 120, 60)';
    ctx.fillRect(3, 5, 10, 7);
    ctx.fillStyle = 'rgb(220, 170, 100)';
    ctx.fillRect(5, 6, 3, 3);
    ctx.fillStyle = 'rgb(150, 95, 45)';
    ctx.fillRect(11, 7, 2, 3);
  },
  raw_mutton(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(210, 110, 110)';
    ctx.fillRect(3, 6, 10, 6);
    ctx.fillStyle = 'rgb(240, 190, 190)';
    ctx.fillRect(5, 7, 3, 3);
  },
  cooked_mutton(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(130, 70, 40)';
    ctx.fillRect(3, 6, 10, 6);
    ctx.fillStyle = 'rgb(180, 120, 70)';
    ctx.fillRect(5, 7, 3, 3);
  },
  baked_potato(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(190, 140, 70)';
    ctx.fillRect(5, 5, 7, 9);
    ctx.fillStyle = 'rgb(220, 180, 110)';
    ctx.fillRect(6, 6, 4, 6);
    ctx.fillStyle = 'rgb(160, 110, 50)';
    ctx.fillRect(6, 11, 1, 1); ctx.fillRect(9, 8, 1, 1);
  },
  beetroot_soup(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(140, 100, 55)';
    ctx.fillRect(4, 7, 8, 6);
    ctx.fillStyle = 'rgb(120, 30, 50)';
    ctx.fillRect(5, 8, 6, 4);
    ctx.fillStyle = 'rgb(180, 60, 80)';
    ctx.fillRect(6, 9, 2, 2); ctx.fillRect(9, 10, 2, 2);
  },
  // ---- End / 终局内容 ----
  bow(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.strokeStyle = 'rgb(120, 90, 45)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(12, 8, 7, Math.PI * 0.6, Math.PI * 1.4); ctx.stroke();
    ctx.strokeStyle = 'rgb(230, 230, 230)';
    ctx.beginPath(); ctx.moveTo(12, 2); ctx.lineTo(12, 14); ctx.stroke();
  },
  ender_eye(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(90, 40, 30)';
    ctx.beginPath(); ctx.arc(8, 8, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(60, 180, 160)';
    ctx.beginPath(); ctx.arc(8, 8, 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(200, 120, 200)';
    ctx.fillRect(7, 6, 2, 2);
  },
  blaze_rod(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(230, 160, 40)';
    for (let i = 0; i < 10; i++) ctx.fillRect(3 + i, 10 - i, 3, 3);
    ctx.fillStyle = 'rgb(255, 210, 80)';
    ctx.fillRect(10, 3, 3, 3);
  },
  blaze_powder(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(230, 160, 40)';
    blotches(ctx, rand, 5, [230, 160, 40], 2);
    blotches(ctx, rand, 3, [255, 210, 80], 1);
  },
  lapis_lazuli(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(50, 70, 160)';
    ctx.beginPath(); ctx.arc(8, 8, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(80, 110, 200)';
    ctx.fillRect(6, 6, 3, 3);
  },
  chorus_fruit(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(160, 130, 170)';
    ctx.fillRect(5, 5, 6, 8);
    ctx.fillStyle = 'rgb(190, 160, 200)';
    ctx.fillRect(6, 6, 4, 5);
  },
  water_bottle(ctx, rand) {
    itemGenerators.glass_bottle(ctx, rand);
    ctx.fillStyle = 'rgba(52, 95, 218, 0.7)';
    ctx.fillRect(5, 8, 6, 5);
  },
  potion_speed(ctx, rand) {
    itemGenerators.glass_bottle(ctx, rand);
    ctx.fillStyle = 'rgba(200, 200, 255, 0.8)';
    ctx.fillRect(5, 8, 6, 5);
  },
  potion_strength(ctx, rand) {
    itemGenerators.glass_bottle(ctx, rand);
    ctx.fillStyle = 'rgba(220, 80, 30, 0.8)';
    ctx.fillRect(5, 8, 6, 5);
  },
  potion_regeneration(ctx, rand) {
    itemGenerators.glass_bottle(ctx, rand);
    ctx.fillStyle = 'rgba(230, 120, 180, 0.8)';
    ctx.fillRect(5, 8, 6, 5);
  },
  potion_instant_health(ctx, rand) {
    itemGenerators.glass_bottle(ctx, rand);
    ctx.fillStyle = 'rgba(240, 40, 40, 0.8)';
    ctx.fillRect(5, 8, 6, 5);
  },
  shulker_shell(ctx, rand) {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = 'rgb(150, 110, 150)';
    ctx.fillRect(4, 5, 8, 8);
    ctx.fillStyle = 'rgb(120, 80, 120)';
    ctx.fillRect(4, 11, 8, 2);
  },
};

// 盔甲图标：按类型绘制轮廓并填充材质色
function armorIcon(type, color, darkColor) {
  return (ctx) => {
    ctx.clearRect(0, 0, TILE, TILE);
    ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
    if (type === 'helmet') {
      ctx.fillRect(4, 5, 8, 7);
      ctx.clearRect(5, 8, 6, 3);
    } else if (type === 'chestplate') {
      ctx.fillRect(3, 4, 10, 10);
      ctx.clearRect(4, 5, 8, 5);
      ctx.fillRect(6, 6, 4, 4);
    } else if (type === 'leggings') {
      ctx.fillRect(4, 4, 8, 10);
      ctx.clearRect(5, 9, 6, 4);
    } else if (type === 'boots') {
      ctx.fillRect(4, 8, 8, 5);
      ctx.fillRect(4, 6, 3, 4);
      ctx.fillRect(9, 6, 3, 4);
    }
    ctx.fillStyle = `rgb(${darkColor[0]},${darkColor[1]},${darkColor[2]})`;
    // 简单描边/高光
    if (type === 'helmet') { ctx.fillRect(4, 5, 8, 1); ctx.fillRect(4, 11, 8, 1); }
    else if (type === 'chestplate') { ctx.fillRect(3, 4, 10, 1); ctx.fillRect(3, 13, 10, 1); }
    else if (type === 'leggings') { ctx.fillRect(4, 4, 8, 1); ctx.fillRect(4, 13, 8, 1); }
    else if (type === 'boots') { ctx.fillRect(4, 12, 8, 1); }
  };
}
const ARMOR_COLORS = {
  leather: [[150, 100, 55], [110, 70, 40]],
  iron: [[210, 210, 210], [160, 160, 160]],
  golden: [[235, 205, 70], [185, 155, 40]],
  diamond: [[110, 225, 220], [70, 175, 170]],
};
const ARMOR_TYPES = ['helmet', 'chestplate', 'leggings', 'boots'];
for (const [mat, [col, dark]] of Object.entries(ARMOR_COLORS)) {
  for (const type of ARMOR_TYPES) {
    itemGenerators[`${mat}_${type}`] = armorIcon(type, col, dark);
  }
}

// 工具图标：镐/斧/锹/剑 × 木/石/铁/金/钻
const TOOL_HEADS = {
  pickaxe: [[5,3],[6,2],[7,2],[8,2],[9,2],[10,3],[4,4],[11,4],[3,5],[12,5]],
  axe:     [[4,2],[5,2],[6,3],[4,3],[5,4],[4,5],[5,5],[6,4],[7,3]],
  shovel:  [[6,2],[7,2],[8,2],[9,2],[6,3],[7,3],[8,3],[9,3],[7,4],[8,4]],
  sword:   [[10,2],[11,3],[9,3],[10,4],[8,4],[9,5],[7,5],[8,6],[6,6],[7,7]],
  hoe:     [[4,2],[5,2],[6,2],[7,2],[8,2],[9,2],[10,2],[11,2]],
};
const TOOL_MATERIALS = {
  wooden:  [150, 118, 70],
  stone:   [120, 120, 120],
  iron:    [210, 210, 210],
  golden:  [235, 205, 70],
  diamond: [110, 225, 220],
};
for (const [tool, head] of Object.entries(TOOL_HEADS)) {
  for (const [mat, color] of Object.entries(TOOL_MATERIALS)) {
    itemGenerators[`${mat}_${tool}`] = (ctx) => {
      ctx.clearRect(0, 0, TILE, TILE);
      // 手柄
      ctx.fillStyle = 'rgb(120, 90, 45)';
      for (let i = 0; i < 7; i++) ctx.fillRect(4 + i, 12 - i, 2, 2);
      // 头部
      ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
      for (const [x, y] of head) ctx.fillRect(x, y, 2, 2);
    };
  }
}

// ---------- 图集构建 ----------
Object.assign(generators, {
  wild_trace(ctx) {
    ctx.fillStyle = '#382c20';
    for (const [x, y] of [[3, 4], [8, 6], [4, 10], [9, 12]]) ctx.fillRect(x, y, 4, 2);
    ctx.fillStyle = '#d8b185';
    for (const [x, y] of [[3, 4], [8, 6], [4, 10], [9, 12]]) ctx.fillRect(x, y, 2, 1);
  },
  sluice_valve(ctx) {
    ctx.fillStyle = '#38494a'; ctx.fillRect(0, 0, 16, 16);
    ctx.strokeStyle = '#d6a466'; ctx.lineWidth = 2; ctx.strokeRect(3, 3, 10, 10);
    ctx.fillStyle = '#cb7b52'; ctx.fillRect(7, 2, 2, 12); ctx.fillRect(2, 7, 12, 2);
    ctx.fillStyle = '#f2d089'; ctx.fillRect(7, 7, 2, 2);
  },
  survey_lantern(ctx) {
    ctx.fillStyle = '#493e37'; ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#e9ba77'; ctx.fillRect(2, 2, 12, 12);
    ctx.fillStyle = '#badfdf'; ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = '#edfcce'; ctx.fillRect(6, 5, 4, 6);
    ctx.fillStyle = '#8f6549'; ctx.fillRect(2, 3, 12, 1); ctx.fillRect(2, 12, 12, 1);
  },
  sluice_gate(ctx) {
    ctx.fillStyle = '#334249'; ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#718387';
    for (const x of [1, 5, 9, 13]) ctx.fillRect(x, 0, 2, 16);
    for (const y of [2, 12]) ctx.fillRect(0, y, 16, 2);
  },
  field_bell(ctx, rand) {
    noisyFill(ctx, rand, [63, 58, 49], 14);
    ctx.fillStyle = '#d8b876';
    ctx.fillRect(6, 3, 4, 2);
    ctx.fillRect(4, 5, 8, 7);
    ctx.fillRect(3, 11, 10, 2);
    ctx.fillStyle = '#79ccbd';
    ctx.fillRect(7, 13, 2, 2);
  },
  camp_map(ctx, rand) {
    noisyFill(ctx, rand, [106, 75, 47], 12);
    ctx.fillStyle = '#dfc582';
    ctx.fillRect(2, 2, 12, 12);
    ctx.fillStyle = '#659696';
    ctx.fillRect(7, 3, 3, 8); ctx.fillRect(10, 7, 3, 5);
    ctx.fillStyle = '#507742';
    ctx.fillRect(3, 6, 3, 5); ctx.fillRect(10, 3, 3, 2);
    ctx.fillStyle = '#8a4b36';
    ctx.fillRect(5, 8, 2, 2);
  },
  camp_larder(ctx, rand) {
    noisyFill(ctx, rand, [89, 59, 36], 12);
    ctx.fillStyle = '#bf8b54';
    ctx.fillRect(2, 2, 12, 4); ctx.fillRect(2, 8, 12, 6);
    ctx.fillStyle = '#3c3125';
    ctx.fillRect(6, 4, 4, 1); ctx.fillRect(6, 10, 4, 2);
  },
  camp_workshop(ctx, rand) {
    noisyFill(ctx, rand, [66, 71, 68], 17);
    ctx.fillStyle = '#b4baa8';
    ctx.fillRect(2, 3, 12, 3); ctx.fillRect(5, 6, 6, 5);
    ctx.fillStyle = '#513e24';
    ctx.fillRect(2, 12, 12, 2);
  },
  trail_post(ctx, rand) {
    noisyFill(ctx, rand, [96, 69, 43], 9);
    ctx.fillStyle = '#e4bc71';
    ctx.fillRect(2, 3, 12, 8);
    ctx.fillStyle = '#563d22';
    ctx.fillRect(4, 6, 7, 2); ctx.fillRect(9, 5, 2, 4); ctx.fillRect(11, 6, 1, 2);
  },
  field_bait(ctx) { drawFieldMaterial(ctx, '#8e462a', '#ffb461', 'food'); },
  briar_fiber(ctx) { drawFieldMaterial(ctx, '#56754b', '#c3d071', 'fiber'); },
  reed_carapace(ctx) { drawFieldMaterial(ctx, '#6e6350', '#b8d683', 'shell'); },
  echo_shard(ctx) { drawFieldMaterial(ctx, '#765c9f', '#d0baf5', 'shard'); },
  ridge_horn(ctx) { drawFieldMaterial(ctx, '#785d42', '#e0c8a1', 'fiber'); },
  reed_boots(ctx) {
    ctx.fillStyle = '#3f5342';
    for (const x of [2, 9]) {
      ctx.fillRect(x + 1, 3, 4, 9);
      ctx.fillRect(x, 10, 6, 4);
    }
    ctx.fillStyle = '#b8d683';
    for (const x of [2, 9]) ctx.fillRect(x + 1, 4, 4, 2);
  },
  trail_hood(ctx) {
    ctx.fillStyle = '#576e51';
    ctx.fillRect(4, 2, 8, 5); ctx.fillRect(3, 6, 10, 7);
    ctx.fillStyle = '#243831';
    ctx.fillRect(6, 7, 6, 4);
  },
  return_compass(ctx) {
    ctx.fillStyle = '#513d29';
    ctx.fillRect(3, 2, 10, 12);
    ctx.fillRect(2, 4, 12, 8);
    ctx.fillStyle = '#d6b071';
    ctx.fillRect(4, 3, 8, 10);
    ctx.fillRect(3, 5, 10, 6);
    ctx.fillStyle = '#223b39';
    ctx.fillRect(5, 4, 6, 8);
    ctx.fillRect(4, 6, 8, 4);
    ctx.fillStyle = '#9af0cc';
    ctx.fillRect(7, 5, 2, 6);
    ctx.fillRect(6, 6, 4, 2);
    ctx.fillStyle = '#f5e0a7';
    ctx.fillRect(7, 10, 2, 1);
  },
  fishing_rod(ctx) {
    ctx.fillStyle = '#7e5438';
    for (let i = 0; i < 12; i++) ctx.fillRect(2 + i, 13 - i, 2, 2);
    ctx.fillStyle = '#d4b580';
    for (let i = 2; i < 12; i++) ctx.fillRect(2 + i, 13 - i, 1, 1);
    ctx.fillStyle = '#cfddd4';
    ctx.fillRect(13, 4, 1, 7);
    ctx.fillStyle = '#aa4c42';
    ctx.fillRect(12, 10, 3, 3);
  },
  silverfish_food(ctx) {
    drawCatch(ctx, '#7ca4a3', '#bed6cd');
  },
  cooked_silverfish(ctx) {
    drawCatch(ctx, '#ab683e', '#efb471');
  },
  terracotta(ctx, rand) {
    noisyFill(ctx, rand, [171, 87, 56], 12);
    ctx.fillStyle = '#c07448';
    ctx.fillRect(0, 4, 16, 2);
    ctx.fillRect(0, 11, 16, 1);
    sprinkle(ctx, rand, 20, [119, 63, 44], 110);
  },
  ochre_rock(ctx, rand) {
    noisyFill(ctx, rand, [216, 156, 85], 16);
    ctx.fillStyle = '#b7794c';
    ctx.fillRect(0, 4, 16, 1);
    ctx.fillRect(0, 12, 16, 2);
    sprinkle(ctx, rand, 24, [236, 180, 108], 145);
  },
  peat(ctx, rand) {
    noisyFill(ctx, rand, [74, 74, 49], 12);
    blotches(ctx, rand, 22, [91, 97, 55], 2);
    sprinkle(ctx, rand, 18, [53, 52, 40], 200);
  },
  pine_needles(ctx, rand) {
    noisyFill(ctx, rand, [38, 80, 63], 18);
    blotches(ctx, rand, 16, [61, 108, 82], 2);
    sprinkle(ctx, rand, 10, [151, 181, 169], 190);
  },
  reeds(ctx, rand) {
    for (let x = 2; x < 16; x += 3) {
      const h = 5 + Math.floor(rand() * 10);
      ctx.fillStyle = x % 2 ? '#7d8340' : '#a5a359';
      ctx.fillRect(x, 16 - h, 1, h);
      ctx.fillStyle = '#6e4d30';
      ctx.fillRect(x, 16 - h, 2, 3);
    }
  },
  survey_beacon(ctx, rand) {
    noisyFill(ctx, rand, [51, 66, 64], 10);
    ctx.fillStyle = '#9a8052';
    ctx.fillRect(0, 0, 16, 2);
    ctx.fillRect(0, 14, 16, 2);
    ctx.fillStyle = '#31797a';
    ctx.fillRect(3, 3, 10, 10);
    ctx.fillStyle = '#9fe7c8';
    ctx.fillRect(6, 4, 4, 8);
    ctx.fillRect(4, 6, 8, 4);
    ctx.fillStyle = '#e8f3bd';
    ctx.fillRect(7, 7, 2, 2);
  },
});

function drawFieldMaterial(ctx, dark, light, shape) {
  const silhouettes = {
    food: [[4, 7, 8, 6], [6, 4, 4, 10]],
    fiber: [[4, 11, 3, 3], [6, 8, 3, 4], [8, 5, 3, 4], [10, 2, 2, 5]],
    shell: [[4, 6, 8, 7], [6, 4, 4, 10]],
    shard: [[4, 10, 7, 4], [6, 5, 6, 7], [8, 2, 3, 6]],
  };
  ctx.fillStyle = dark;
  for (const rect of silhouettes[shape]) ctx.fillRect(...rect);
  ctx.fillStyle = light;
  ctx.fillRect(8, shape === 'food' ? 5 : 6, 3, 4);
  ctx.fillRect(6, 11, 3, 1);
}

function drawCatch(ctx, dark, light) {
  ctx.fillStyle = dark;
  ctx.fillRect(4, 5, 8, 6);
  ctx.fillRect(11, 6, 3, 4);
  ctx.fillRect(1, 4, 3, 8);
  ctx.fillStyle = light;
  ctx.fillRect(5, 6, 7, 2);
  ctx.fillRect(5, 9, 6, 1);
  ctx.fillStyle = '#292f2d';
  ctx.fillRect(11, 7, 1, 1);
}

for (const [id,rgb] of [['glacier',[76,174,214]],['lake_ice',[54,121,176]],['frost_lamp',[245,161,57]]]) {
  generators[id]=(ctx,rand)=>{
    noisyFill(ctx,rand,rgb,13);
    ctx.fillStyle='rgba(255,255,255,.58)';
    ctx.fillRect(0,0,16,2);ctx.fillRect(0,1,1,15);
    for(let i=0;i<7;i++)ctx.fillRect(4+i,10-i,2,1);
    if(id==='frost_lamp')ctx.fillRect(4,4,8,8);
  };
}
export const textureNames = Object.keys(generators);
export const textureIndex = {};
textureNames.forEach((n, i) => (textureIndex[n] = i));

export function buildAtlas() {
  const cols = 8;
  const rows = Math.ceil(textureNames.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(20260721);
  textureNames.forEach((name, i) => {
    const tile = makeCtx();
    generators[name](tile, rand);
    ctx.drawImage(tile.canvas, (i % cols) * TILE, Math.floor(i / cols) * TILE);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return { texture: tex, cols, rows };
}

// 生成单个物品/方块图标的 dataURL 缓存，供 UI 使用
const iconCache = new Map();
const iconTextureCache = new Map();
const iconMaterialCache = new Map();

export function getIconCanvas(name) {
  if (iconCache.has(name)) return iconCache.get(name);
  const rand = mulberry32(name.length * 7919 + 13);
  const ctx = makeCtx();
  if (generators[name]) generators[name](ctx, rand);
  else if (itemGenerators[name]) itemGenerators[name](ctx, rand);
  else { ctx.fillStyle = '#f0f'; ctx.fillRect(0, 0, TILE, TILE); }
  iconCache.set(name, ctx.canvas);
  return ctx.canvas;
}

export function getIconTexture(name) {
  if (iconTextureCache.has(name)) return iconTextureCache.get(name);
  const tex = new THREE.CanvasTexture(getIconCanvas(name));
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  iconTextureCache.set(name, tex);
  return tex;
}

export function getIconMaterial(name) {
  if (iconMaterialCache.has(name)) return iconMaterialCache.get(name);
  const mat = new THREE.SpriteMaterial({ map: getIconTexture(name) });
  iconMaterialCache.set(name, mat);
  return mat;
}
