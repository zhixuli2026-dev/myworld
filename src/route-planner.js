import { SEA_LEVEL } from './world/chunk.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const dirs = [[1,0], [-1,0], [0,1], [0,-1], [1,1], [1,-1], [-1,1], [-1,-1]];
export const WEATHER_NAMES = { rain: '雨', snow: '雪', fog: '雾' };

export function planRoutes(from, to, terrain, forecast = () => 'clear') {
  const span = distance(from, to);
  const step = Math.max(12, Math.ceil(span / 22 / 4) * 4);
  const originX = Math.min(from.x, to.x) - step * 3, originZ = Math.min(from.z, to.z) - step * 3;
  const cols = Math.ceil(Math.abs(from.x - to.x) / step) + 7;
  const rows = Math.ceil(Math.abs(from.z - to.z) / step) + 7;
  const grid = [];
  const point = (x, z) => {
    const t = terrain(x, z);
    return { x, z, height: t.height, wet: t.height < SEA_LEVEL - 1, biome: t.biome, weather: forecast(x, z) };
  };
  for (let z = 0; z < rows; z++) for (let x = 0; x < cols; x++) grid.push(point(originX + x * step, originZ + z * step));
  const indexAt = (pos) => Math.round((pos.z - originZ) / step) * cols + Math.round((pos.x - originX) / step);
  const start = indexAt(from), end = indexAt(to);
  const sampleLine = (a, b) => {
    const segments = Math.max(1, Math.ceil(distance(a, b) / (step / 2)));
    return Array.from({ length: segments + 1 }, (_, i) => point(a.x + (b.x - a.x) * i / segments, a.z + (b.z - a.z) * i / segments));
  };
  function findPath(water) {
    const queue = new Set([start]), costs = new Map([[start, 0]]), prev = new Map();
    while (queue.size) {
      let id, best = Infinity;
      for (const key of queue) {
        const cost = costs.get(key) + distance(grid[key], grid[end]) * (water ? 0.44 : 0.95);
        if (cost < best) { best = cost; id = key; }
      }
      if (id === end) {
        const route = [point(to.x, to.z)];
        for (let at = end; at !== start; at = prev.get(at)) route.unshift(grid[at]);
        route.unshift(point(from.x, from.z));
        return route;
      }
      queue.delete(id);
      const x = id % cols, z = Math.floor(id / cols), old = grid[id];
      for (const [dx, dz] of dirs) {
        if (x + dx < 0 || x + dx >= cols || z + dz < 0 || z + dz >= rows) continue;
        const next = id + dz * cols + dx, candidate = grid[next];
        const slope = Math.abs(candidate.height - old.height) / (step * Math.hypot(dx, dz));
        const weather = candidate.weather === 'fog' || candidate.weather === 'snow' ? 0.32 : candidate.weather === 'rain' ? 0.2 : 0;
        const swimming = candidate.wet && old.wet;
        const penalty = water ? (swimming ? -0.54 : candidate.wet !== old.wet ? 1.15 : 0.55) :
          (candidate.wet || old.wet ? 2.8 : 0) + slope * 3.8;
        const cost = costs.get(id) + step * Math.hypot(dx, dz) * (1 + penalty + weather + (swimming ? 0 : slope));
        if (cost >= (costs.get(next) ?? Infinity)) continue;
        costs.set(next, cost);
        prev.set(next, id);
        queue.add(next);
      }
    }
    return [point(from.x, from.z), point(to.x, to.z)];
  }
  function summarize(id, label, points) {
    const weather = new Set();
    let length = 0, water = 0, climb = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const stretch = distance(a, b);
      length += stretch;
      if (a.wet && b.wet) water += stretch;
      if (!b.wet && b.height > a.height) climb += b.height - a.height;
      if (WEATHER_NAMES[b.weather]) weather.add(WEATHER_NAMES[b.weather]);
    }
    return { id, label, points, length: Math.round(length), water: Math.round(water), climb: Math.round(climb), weather: [...weather] };
  }
  const water = summarize('water', '船行路线', findPath(true));
  return [
    summarize('direct', '直行路线', sampleLine(from, to)),
    summarize('safe', '缓坡绕行', findPath(false)),
    { ...water, unavailable: water.water < step * 1.5 },
  ];
}
