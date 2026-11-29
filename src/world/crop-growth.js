import { B, BLOCKS, CROP_STAGES } from '../blocks.js';

const stageSeconds = { wheat: 42, carrots: 71, potatoes: 77, beetroots: 55 };
const cellKey = (x, y, z) => `${x},${y},${z}`;

export class CropGrowth {
  constructor(world) {
    this.world = world;
    this.plots = new Map();
    this.clock = null;
  }

  restore(saved) {
    for (const plot of saved ?? []) {
      if ([plot.x, plot.y, plot.z, plot.progress].every(Number.isFinite)) {
        this.plots.set(cellKey(plot.x, plot.y, plot.z), { ...plot });
      }
    }
  }

  serialize() { return [...this.plots.values()]; }

  note(x, y, z, previous, current) {
    const before = BLOCKS[previous]?.cropType, after = BLOCKS[current]?.cropType;
    if (!before && !after) return;
    const key = cellKey(x, y, z);
    if (!after || BLOCKS[current].mature) this.plots.delete(key);
    else if (!this.plots.has(key) || before !== after || BLOCKS[current].stage === 0 && previous !== current) {
      this.plots.set(key, { x, y, z, progress: 0, last: this.clock, rate: null });
    }
  }

  rateAt({ x, y, z }, raining) {
    const { world } = this;
    if (world.getBlock(x, y - 1, z) !== B.farmland) return 0;
    const sky = world.getSky(x, y, z);
    const blockLight = world.getBlockLight(x, y, z);
    if (sky < 12 && blockLight < 8) return 0;
    let wet = raining && sky === 15;
    for (let dx = -4; dx <= 4 && !wet; dx++) {
      for (let dz = -4; dz <= 4 && !wet; dz++) wet = world.getBlock(x + dx, y - 1, z + dz) === B.water;
    }
    return (wet ? 1 : 0.38) * (sky >= 12 && blockLight < 8 ? 0.8 : 1);
  }

  advance(clock, raining = false) {
    if (!Number.isFinite(clock)) return 0;
    this.clock = clock;
    const { world } = this;
    let grown = 0;
    for (const [key, plot] of this.plots) {
      const { x, y, z } = plot;
      if (!world.getChunk(x >> 4, z >> 4)?.lit) continue;
      const def = BLOCKS[world.getBlock(x, y, z)];
      if (!def?.cropType || def.mature) { this.plots.delete(key); continue; }
      const rate = this.rateAt(plot, raining);
      const elapsed = plot.last === null || plot.last === undefined ? 0 : Math.max(0, clock - plot.last);
      plot.progress += elapsed * (plot.rate ?? rate);
      plot.last = clock;
      plot.rate = rate;
      const steps = Math.floor(plot.progress / stageSeconds[def.cropType]);
      if (!steps) continue;
      const stages = CROP_STAGES[def.cropType];
      const next = Math.min(stages.length - 1, def.stage + steps);
      plot.progress -= (next - def.stage) * stageSeconds[def.cropType];
      world.setBlock(x, y, z, stages[next]);
      grown++;
    }
    return grown;
  }
}
