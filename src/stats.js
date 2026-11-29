// 统计与本地排行榜：跨存档持久化的每局/累计/排行榜数据
const GLOBAL_KEY = 'myworld_stats_global';
const LEADERBOARD_KEY = 'myworld_stats_leaderboard';
const MAX_ENTRIES_PER_SEED = 5;

export const STAT_KEYS = [
  'blocksBroken', 'blocksPlaced', 'mobKills', 'deaths',
  'itemsCrafted', 'itemsSmelted', 'cropsHarvested', 'animalsBred',
];

function emptyRun(seed) {
  return {
    seed,
    playTimeSeconds: 0,
    distanceTraveled: 0,
    blocksBroken: 0,
    blocksPlaced: 0,
    mobKills: 0,
    deaths: 0,
    itemsCrafted: 0,
    itemsSmelted: 0,
    cropsHarvested: 0,
    animalsBred: 0,
    runSubmitted: false,
    lastPos: null,
  };
}

function emptyGlobal() {
  const g = { runsRecorded: 0 };
  for (const k of STAT_KEYS) g[k] = 0;
  g.playTimeSeconds = 0;
  g.distanceTraveled = 0;
  return g;
}

export class Stats {
  constructor() {
    this.global = emptyGlobal();
    this.leaderboard = {};
    this.current = null;
    this.load();
  }

  load() {
    try {
      const rawGlobal = localStorage.getItem(GLOBAL_KEY);
      if (rawGlobal) {
        const parsed = JSON.parse(rawGlobal);
        this.global = { ...emptyGlobal(), ...parsed };
      }
      const rawLb = localStorage.getItem(LEADERBOARD_KEY);
      if (rawLb) this.leaderboard = JSON.parse(rawLb);
    } catch (e) {
      console.warn('统计加载失败', e);
      this.global = emptyGlobal();
      this.leaderboard = {};
    }
  }

  save() {
    try {
      localStorage.setItem(GLOBAL_KEY, JSON.stringify(this.global));
      localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(this.leaderboard));
    } catch (e) {
      console.warn('统计保存失败', e);
    }
  }

  startRun(seed) {
    this.current = emptyRun(seed);
  }

  rebasePosition() {
    if (this.current) this.current.lastPos = null;
  }

  record(key, n = 1) {
    if (!this.current) return;
    if (typeof this.current[key] === 'number') {
      this.current[key] += n;
    }
  }

  update(dt, pos) {
    if (!this.current || this.current.runSubmitted) return;
    this.current.playTimeSeconds += dt;
    if (pos) {
      if (this.current.lastPos) {
        const dx = pos.x - this.current.lastPos.x;
        const dy = pos.y - this.current.lastPos.y;
        const dz = pos.z - this.current.lastPos.z;
        this.current.distanceTraveled += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      this.current.lastPos = { x: pos.x, y: pos.y, z: pos.z };
    }
  }

  computeScore(run) {
    const score =
      (run.blocksBroken || 0) +
      (run.blocksPlaced || 0) * 0.5 +
      (run.mobKills || 0) * 5 +
      (run.cropsHarvested || 0) * 3 +
      (run.animalsBred || 0) * 10 +
      (run.itemsCrafted || 0) * 2 +
      (run.itemsSmelted || 0) * 2 +
      Math.floor(run.distanceTraveled || 0) +
      Math.floor((run.playTimeSeconds || 0) / 60) -
      (run.deaths || 0) * 20;
    return Math.max(0, Math.floor(score));
  }

  finishRun(reason = 'unknown') {
    if (!this.current || this.current.runSubmitted) return null;
    const entry = {
      seed: this.current.seed,
      score: this.computeScore(this.current),
      playTimeSeconds: this.current.playTimeSeconds,
      distanceTraveled: this.current.distanceTraveled,
      blocksBroken: this.current.blocksBroken,
      blocksPlaced: this.current.blocksPlaced,
      mobKills: this.current.mobKills,
      deaths: this.current.deaths,
      itemsCrafted: this.current.itemsCrafted,
      itemsSmelted: this.current.itemsSmelted,
      cropsHarvested: this.current.cropsHarvested,
      animalsBred: this.current.animalsBred,
      timestamp: Date.now(),
      reason,
    };
    // 合并到全局累计
    this.global.runsRecorded += 1;
    for (const k of STAT_KEYS) {
      this.global[k] += this.current[k] || 0;
    }
    this.global.playTimeSeconds += this.current.playTimeSeconds || 0;
    this.global.distanceTraveled += this.current.distanceTraveled || 0;
    // 插入排行榜
    const seed = String(this.current.seed);
    if (!this.leaderboard[seed]) this.leaderboard[seed] = [];
    this.leaderboard[seed].push(entry);
    this.leaderboard[seed].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.timestamp - a.timestamp;
    });
    if (this.leaderboard[seed].length > MAX_ENTRIES_PER_SEED) {
      this.leaderboard[seed] = this.leaderboard[seed].slice(0, MAX_ENTRIES_PER_SEED);
    }
    this.current.runSubmitted = true;
    this.save();
    return entry;
  }

  getCurrentRun() { return this.current; }
  getGlobal() { return this.global; }
  getLeaderboard(seed) { return this.leaderboard[String(seed)] || []; }
  getAllLeaderboards() { return this.leaderboard; }

  resetAll() {
    this.global = emptyGlobal();
    this.leaderboard = {};
    this.current = null;
    try {
      localStorage.removeItem(GLOBAL_KEY);
      localStorage.removeItem(LEADERBOARD_KEY);
    } catch (e) {}
  }
}

export function resetStats() {
  try {
    localStorage.removeItem(GLOBAL_KEY);
    localStorage.removeItem(LEADERBOARD_KEY);
  } catch (e) {}
}
