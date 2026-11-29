import * as THREE from 'three';
import { B } from './blocks.js';
import { clearSight } from './fauna.js';
import { SEA_LEVEL } from './world/chunk.js';
import { direction } from './journey.js';

const directions = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const surveys = {
  ridge: {
    label: '山口测绘', clue: '白天勘察可标出一处未知地标。',
    wait: '天亮后才能辨认测绘桩。', rewards: [['torch', 6], ['trail_ration', 2]], color: 0xe8b668,
  },
  tide: {
    label: '退潮浮标', clue: '清晨和黄昏退潮时，可捞起浮标上的补给。',
    wait: '浮标还在水下，等清晨或黄昏退潮。', rewards: [['field_bait', 4], ['prism_fragment', 1]], color: 0x86d6cb,
  },
};

function trailModel(kind, destination = false) {
  const group = new THREE.Group();
  const box = (width, height, depth, color, y, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshLambertMaterial({ color }));
    mesh.position.set(0, y, z);
    group.add(mesh);
    return mesh;
  };
  if (kind === 'ridge') {
    box(0.75, 0.32, 0.66, 0x766e65, 0.16);
    box(0.54, 0.24, 0.44, 0xb6a791, 0.43, 0.09);
    box(0.30, 0.17, 0.32, 0xe0cfb5, 0.63, 0.18);
    if (destination) {
      box(0.12, 1.04, 0.12, 0x68452d, 0.72);
      box(0.44, 0.21, 0.06, 0xebac49, 1.12);
    }
  } else if (destination) {
    box(0.56, 0.45, 0.56, 0xae553c, 0.14);
    box(0.58, 0.10, 0.58, 0xf0dcb1, 0.20);
    box(0.08, 0.58, 0.08, 0x634d35, 0.58);
    box(0.32, 0.20, 0.05, 0xefbc69, 0.79);
  } else {
    box(0.23, 0.18, 1.16, 0x9e8163, 0.10);
    box(0.14, 0.12, 0.79, 0xbc9c78, 0.12, 0.12).rotation.y = 0.63;
    box(0.29, 0.21, 0.09, 0xe3c590, 0.12, 0.38);
  }
  return group;
}

export class SiteSurveys {
  constructor(game, saved = []) {
    this.game = game;
    this.notes = new Map(saved.map((note) => [note.site, { precise: true, ...note }]));
    this.locations = new Map();
    this.paths = new Map();
    this.marker = new THREE.Group();
    this.models = {};
    this.signs = {};
    for (const kind of ['ridge', 'tide']) {
      this.models[kind] = trailModel(kind, true);
      this.marker.add(this.models[kind]);
      this.signs[kind] = [trailModel(kind), trailModel(kind)];
      for (const sign of this.signs[kind]) { sign.visible = false; game.scene.add(sign); }
    }
    this.marker.visible = false;
    game.scene.add(this.marker);
    this.facing = new THREE.Vector3();
    this.delta = new THREE.Vector3();
    this.ray = new THREE.Raycaster();
  }

  serialize() { return [...this.notes.values()]; }

  hasClue(site) { return site?.type === 'tower' || site?.type === 'harbor'; }

  offer(site) {
    if (!this.hasClue(site)) return null;
    if (this.notes.has(site.id)) return this.notes.get(site.id);
    if (!this.locations.has(site.id)) this.locations.set(site.id, this.locate(site));
    return this.locations.get(site.id);
  }

  locate(site) {
    const { world } = this.game;
    const { gen } = world;
    const kind = site.type === 'harbor' ? 'tide' : 'ridge';
    let best = null, bestScore = Infinity;
    for (const radius of [12, 16, 20, 26, 32, 40]) {
      for (const [dx, dz] of directions) {
        // Search off the built landmark, including both sides of the coastal waterline.
        for (const offset of [-3, 0, 3]) {
          const x = site.x + dx * radius - dz * offset, z = site.z + dz * radius + dx * offset;
          const height = gen.heightAt(x, z);
          let score;
          if (kind === 'tide') {
            if (height >= SEA_LEVEL) continue;
            const nearShore = directions.some(([u, v]) => gen.heightAt(x + u * 3, z + v * 3) >= SEA_LEVEL);
            score = radius + (SEA_LEVEL - height - 1) * 4 + (nearShore ? 0 : 40);
          } else {
            if (height <= SEA_LEVEL || Math.abs(height - site.y) > 19) continue;
            const slopes = directions.map(([u, v]) => gen.heightAt(x + u * 2, z + v * 2) - height);
            if (!slopes.some((slope) => Math.abs(slope) <= 2)) continue;
            if (world.isSolid(x, height + 1, z)) continue;
            const saddle = slopes.some((slope) => slope > 1) && slopes.some((slope) => slope < -1);
            score = radius / 3 + Math.abs(height + 1 - site.y) + (saddle ? 0 : 8);
          }
          if (score >= bestScore) continue;
          if (world.getChunk(x >> 4, z >> 4)) {
            const y = (kind === 'tide' ? SEA_LEVEL : height) + 1;
            if (!this.supportsMark(x, y, z, kind, true)) continue;
          }
          bestScore = score;
          best = { site: site.id, kind, precise: false, x: x + 0.5, y: (kind === 'tide' ? SEA_LEVEL + 1 : height + 1) + 0.33, z: z + 0.5 };
        }
      }
    }
    return best;
  }

  isReady(note) {
    const phase = this.game.daynight.time % 1;
    return note.kind === 'ridge' ? this.game.daynight.isDay : Math.abs(phase - 0.25) < 0.095 || Math.abs(phase - 0.75) < 0.095;
  }

  status(note) {
    const site = this.game.player.expedition.site(note.site);
    const side = direction(site, note);
    const trail = note.kind === 'ridge' ? '沿堆石尖端的方向找带旗的测绘桩' : '沿岸找绑着浅色绳结的漂木，再看附近水面的红浮标';
    return { ...surveys[note.kind], ready: this.isReady(note), trail: `从信标往${side}，${trail}。` };
  }

  track(note) {
    if (!this.notes.has(note.site)) this.notes.set(note.site, note);
    this.game.fieldwork.track(`survey-${note.site}`);
  }

  setPrecision(id, precise) {
    const note = this.notes.get(id);
    if (!note || note.done) return;
    note.precise = precise;
    this.game.markSaveDirty();
    this.game.expeditionUI.updateHud();
  }

  markers() {
    return [...this.notes.values()].map((note) => {
      const status = this.status(note);
      const approximate = !note.done && !note.precise;
      const x = approximate ? Math.round(note.x / 16) * 16 : note.x;
      const z = approximate ? Math.round(note.z / 16) * 16 : note.z;
      return { x, y: note.y, z, kind: note.kind, approximate, range: approximate ? { x, z, radius: 12 } : null,
        surveyId: note.site, id: `survey-${note.site}`, color: `#${status.color.toString(16)}`,
        label: note.done && note.kind === 'ridge' ? '已测绘山口' : status.label,
        clue: note.done ? '已勘察。' : `${status.trail} ${status.ready ? '现在可勘察。' : status.wait}` };
    });
  }

  supportsMark(x, y, z, kind, destination = false) {
    const { world } = this.game;
    if (world.isSolid(x, y, z) || world.getBlock(x, y, z) === B.water) return false;
    const water = world.getBlock(x, y - 1, z) === B.water;
    if (kind === 'tide' && destination) return water;
    return world.isSolid(x, y - 1, z) || kind === 'tide' && water;
  }

  displayTrail(note) {
    const { world, player } = this.game;
    const site = player.expedition.site(note.site);
    if (!this.paths.has(note.site)) {
      const points = [];
      for (const fraction of [0.38, 0.73]) {
        const cx = Math.floor(site.x + (note.x - site.x) * fraction);
        const cz = Math.floor(site.z + (note.z - site.z) * fraction);
        if (!world.getChunk(cx >> 4, cz >> 4)) return;
        let best, score = Infinity;
        for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
          const x = cx + dx, z = cz + dz;
          if (!world.getChunk(x >> 4, z >> 4) || points.some((p) => p && Math.hypot(p.x - x, p.z - z) < 2.5)) continue;
          const h = world.gen.heightAt(x, z);
          const cost = Math.hypot(dx, dz) + (note.kind === 'tide' ? Math.abs(h - SEA_LEVEL) * 2 : Math.max(0, SEA_LEVEL - h + 1) * 4);
          if (cost >= score) continue;
          for (const dy of [0, 1, -1, 2, -2, 3, -3]) {
            const y = Math.max(SEA_LEVEL, h) + 1 + dy;
            if (!this.supportsMark(x, y, z, note.kind)) continue;
            const adjusted = cost + Math.abs(dy) * 0.5;
            if (adjusted < score) { best = { x, z, y }; score = adjusted; }
            break;
          }
        }
        points.push(best);
      }
      this.paths.set(note.site, points);
    }
    for (const [i, point] of this.paths.get(note.site).entries()) {
      const sign = this.signs[note.kind][i];
      if (!point) continue;
      const { x, z, y } = point;
      if (!world.getChunk(x >> 4, z >> 4) || !this.supportsMark(x, y, z, note.kind)) continue;
      sign.position.set(x + 0.5, y, z + 0.5);
      sign.rotation.y = Math.atan2(note.x - sign.position.x, note.z - sign.position.z);
      sign.visible = true;
    }
  }

  tick() {
    const { world, player } = this.game;
    this.marker.visible = false;
    for (const signs of Object.values(this.signs)) for (const sign of signs) sign.visible = false;
    this.near = null;
    if (world.name !== 'overworld') return;
    let closest = 26, trail = null, trailDistance = 64;
    for (const note of this.notes.values()) {
      if (note.done) continue;
      const distance = player.pos.distanceTo(this.delta.set(note.x, note.y, note.z));
      if (distance < trailDistance) { trail = note; trailDistance = distance; }
      if (!this.isReady(note)) continue;
      if (distance >= closest) continue;
      const x = Math.floor(note.x), y = Math.floor(note.y), z = Math.floor(note.z);
      if (!world.getChunk(x >> 4, z >> 4) || !this.supportsMark(x, y, z, note.kind, true)) continue;
      this.near = note;
      closest = distance;
    }
    if (trail) this.displayTrail(trail);
    if (!this.near) return;
    const { x, y, z, kind } = this.near;
    this.marker.position.set(x, y, z);
    for (const [key, model] of Object.entries(this.models)) {
      model.visible = key === kind;
      model.position.y = kind === 'tide' ? -0.33 + Math.sin(this.game.daynight.time * 1050) * 0.055 : -0.33;
    }
    this.marker.visible = true;
  }

  interaction(target) {
    if (!this.near || this.game.world.name !== 'overworld' || !this.isReady(this.near)) return null;
    const { camera, world } = this.game;
    const distance = this.delta.copy(this.marker.position).sub(camera.position).length();
    const reach = Math.min(4.2, target?.dist ?? Infinity);
    if (!distance || distance > reach + 1.3) return null;
    camera.getWorldDirection(this.facing);
    if (distance <= reach && this.delta.divideScalar(distance).dot(this.facing) >= 0.968 &&
        clearSight(world, camera.position, this.near, 0, 0)) return this.near;
    this.ray.set(camera.position, this.facing);
    this.ray.far = reach;
    this.marker.updateWorldMatrix(true, true);
    return this.ray.intersectObject(this.models[this.near.kind]).length ? this.near : null;
  }

  collect(note) {
    const { game } = this;
    const status = this.status(note);
    if (!status.ready || note.done || !game.fieldwork.award(`site-survey:${note.site}`, status.rewards)) return;
    note.done = true;
    this.tick();
    const id = `survey-${note.site}`;
    if (game.fieldwork.selectedMarker === id) game.fieldwork.track(id);
    const exp = game.player.expedition;
    if (note.kind === 'ridge' && exp.revealNearby(note, 496).length) {
      game.ui.toast('已绘制山口，地图标出一处未探明的地标。');
    } else {
      game.ui.toast(note.kind === 'ridge' ? '已绘制山口。' : '已取下浮标上的漂流补给。');
    }
    game.expeditionUI.updateHud();
  }
}
