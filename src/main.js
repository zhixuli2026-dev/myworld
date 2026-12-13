// MyWorld 主入口：游戏循环、输入、挖掘/放置、实体管理
import * as THREE from 'three';
import { World } from './world/world.js';
import { BLOCKS, B, getDef, breakTime, willDrop, ITEMS, CROP_STAGES, getEnchLevel } from './blocks.js';
import { Player } from './player.js';
import { raycast, initRaycast } from './raycast.js';
import { Inventory, ItemStack } from './inventory.js';
import { UI, formatTime } from './ui.js';
import { AudioSys } from './audio.js';
import { bindLookout } from './render/lookout.js';
import './render/view.css';
import { WorldRenderer } from './render/renderer.js';
import { DAY_LENGTH, DayNight } from './daynight.js';
import { ItemDrop, Mob, Arrow, Fireball, DragonBreath, MOB_DEFS } from './entities.js';
import { Redstone } from './redstone.js';
import { saveGame, loadGame, buildSaveData } from './save.js';
import { syncSaveToLocalStorage, WORLD_SLOTS } from './storage.js';
import { getIconCanvas } from './textures.js';
import { disposeObject3D } from './dispose.js';
import { Tutorial } from './tutorial.js';
import { Settings } from './settings.js';
import { TouchInput } from './touch.js';
import { CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL } from './world/chunk.js';
import { DimensionManager, tryIgnitePortal, buildReturnPortal, isInPortal, isInEndPortal, tryIgniteEndPortal, buildEndReturnPortal } from './dimension.js';
import { PLATFORM_Y } from './world/endgen.js';
import { Achievements } from './achievements.js';
import { Stats } from './stats.js';
import { Expedition } from './expedition.js';
import { ExpeditionUI } from './expedition-ui.js';
import { FRONTIER_VERSION } from './world/frontier.js';
import { Fishing } from './fishing.js';
import { stationKind } from './workstations.js';
import { FrontierSky } from './world/frontier-sky.js';
import { JourneyPlay } from './journey.js';
import { Ecology } from './ecology.js';
import { Fieldwork, facilityLabel } from './fieldwork.js';
import { sluiceChannel, sluicePoint } from './world/frontier-sites.js';
import { Boat } from './boat.js';
import { WORLD_RULES, travelLoad, worldMode } from './world-rules.js';
import { WorldEvents } from './world-events.js';
import { RealmTrials } from './realm-trials.js';
import { captureAnimals, captureEndBattle, ensureEndBattle, protectAnimal, restoreAnimals } from './world-life.js';
import { DailyRun } from './daily-run.js';
import { clearSight } from './fauna.js';
import { SiteSurveys } from './site-surveys.js';
import { IceTrial } from './ice-trial.js';
import { ICE_SLOT, ICE_SEED } from './world/glacier.js';

const $ = (id) => document.getElementById(id);
const INTERACTION_LABELS = new Map([
  [B.chest, '打开箱子'],
  [B.crafting_table, '使用工作台'],
  [B.furnace, '使用熔炉'],
  [B.furnace_lit, '使用熔炉'],
  [B.enchanting_table, '使用附魔台'],
  [B.brewing_stand, '使用酿造台'],
  [B.oak_door, '开关木门'],
  [B.lever, '拨动拉杆'],
  [B.bed, '使用床'],
  [B.survey_beacon, '使用信标'],
  [B.wild_trace, '调查踪迹'],
  [B.camp_map, '查看地图墙'],
  [B.camp_larder, '打开储粮柜'],
  [B.camp_workshop, '使用修装台'],
  [B.field_bell, '检查警铃'],
  [B.trail_post, '查看商路路标'],
  [B.sluice_valve, '打开排水闸'],
  [B.realm_valve, '操作冷却阀门'],
  [B.realm_prism, '旋转棱镜'],
  [B.realm_cache, '检查巡路员补给柜'],
  [B.realm_shortcut, '启动检修旁路'],
]);

function parseSeed(value) {
  if (value === null) return (Math.random() * 1e9) | 0;
  const number = Number(value);
  if (Number.isSafeInteger(number)) return number;
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return hash | 0;
}

class Game {
  constructor() {
    initRaycast(BLOCKS);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    $('app').appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1600);

    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.touch?.onResize();
      if (this.running && (this.paused || this.controlsPaused)) this.graphics.render();
    });

    this.audio = new AudioSys();
    this.settings = new Settings(this);
    this.settings.load();
    this.touch = new TouchInput(this);
    this.graphics = new WorldRenderer(this);
    this.settings.apply(this);
    this.debugOn = this.settings.get('showDebug');

    this.running = false;
    this.paused = false;
    this.controlsPaused = false;
    this.frameStats = { world: 0, entities: 0, render: 0, total: 0 };
    this.currentTarget = null;
    this.mobs = [];
    this.drops = [];
    this.arrows = [];
    this.fireballs = [];
    this.dragonBreaths = [];
    this.particles = [];
    this.portalTimer = 0;
    this._particlePool = [];
    this._maxParticlePool = 50;
    this._particleMaterial = new THREE.PointsMaterial({ size: 0.08, vertexColors: true });
    this.portalCooldown = 0;
    this.breakTarget = null;
    this.breakProgress = 0;
    this.mouseDown = { left: false, right: false };
    this.placeCooldown = 0;
    this.attackCooldown = 0;
    this.mobSpawnTimer = 5;
    this.saveTimer = 30;
    this.saveDirty = false;
    this.saveRevision = 0;
    this.fluidTimer = 0;
    this.cropTickTimer = 0;
    // 性能优化：临时向量与节流计时器
    this._pickupCenter = new THREE.Vector3();
    this._pickupOffset = new THREE.Vector3(0, 1, 0);
    this._lastHealth = -1;
    this._lastHunger = -1;
    this.breedTimer = 0;
    this._tutorialAcc = 0;
    this.spawnerTimer = 0;
    this.tutorial = new Tutorial();
    this._tutorialState = { log: false, table: false, stone: false, night: false, welcomeDismissed: false };

    this.setupHighlight();
    this.setupCrackOverlay();
    this.ui = new UI(this);
    this.expeditionUI = new ExpeditionUI(this);
    this.journeyPlay = new JourneyPlay(this);
    this.ecology = new Ecology(this);
    this.fishing = new Fishing(this);
    this.boat = new Boat(this);
    this.worldEvents = new WorldEvents(this);
    this.realmTrials = new RealmTrials(this);
    this.achievements = new Achievements({
      onUnlock: (def) => this.ui.toast(`成就解锁：${def.name}`, 3000),
    });
    this.stats = new Stats();
    this.setupInput();
    this.setupTitle();
    bindLookout(this);
    window.__game = this; // 供调试/自动化测试
    window.__BLOCKS = BLOCKS;
    window.__ItemStack = ItemStack;
  }

  get world() { return this.dimManager.world; }

  get redstone() {
    const name = this.dimManager.current;
    if (!this._redstones.has(name)) this._redstones.set(name, new Redstone(this.world));
    return this._redstones.get(name);
  }

  // ---------- 选框与裂纹 ----------
  setupHighlight() {
    const g = new THREE.BoxGeometry(1.002, 1.002, 1.002);
    const edges = new THREE.EdgesGeometry(g);
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 }));
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  setupCrackOverlay() {
    // 程序化裂纹纹理（6 阶段）
    this.crackMats = [];
    for (let stage = 0; stage < 6; stage++) {
      const c = document.createElement('canvas');
      c.width = 16; c.height = 16;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 16, 16);
      ctx.strokeStyle = 'rgba(10,10,10,0.8)';
      ctx.lineWidth = 1;
      const lines = 3 + stage * 3;
      for (let i = 0; i < lines; i++) {
        ctx.beginPath();
        let x = 8, y = 8;
        ctx.moveTo(x, y);
        for (let s = 0; s < 4; s++) {
          x += (Math.random() - 0.5) * 10;
          y += (Math.random() - 0.5) * 10;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.magFilter = THREE.NearestFilter;
      this.crackMats.push(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    }
    this.crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.01, 1.01, 1.01), this.crackMats[0]);
    this.crackMesh.visible = false;
    this.scene.add(this.crackMesh);
  }

  // ---------- 标题画面 ----------
  setupTitle() {
    const picker = $('world-slot');
    const query = new URLSearchParams(location.search);
    if (WORLD_SLOTS.includes(query.get('world'))) picker.value = query.get('world');
    this.titleSlots = new Map();
    let slotsReady = false;
    const refresh = () => {
      const saved = this.titleSlots.get(picker.value);
      const mode = $('world-mode');
      if (saved) mode.value = worldMode(saved.mode);
      picker.disabled = !slotsReady;
      mode.disabled = !slotsReady || !!saved;
      $('btn-play').disabled = !slotsReady;
      $('btn-continue').disabled = !slotsReady;
      $('world-rule-description').textContent = slotsReady ? WORLD_RULES[mode.value].summary : '正在读取世界存档';
      $('seed-value').textContent = saved?.seed ?? query.get('seed') ?? '-';
      $('btn-play').style.display = saved ? 'none' : 'block';
      $('btn-continue').style.display = saved ? 'block' : 'none';
    };
    picker.onchange = refresh;
    $('world-mode').onchange = refresh;
    refresh();
    Promise.all(WORLD_SLOTS.map(async (slot, index) => {
      const save = await loadGame(slot);
      if (save) this.titleSlots.set(slot, { seed: save.seed, mode: save.mode });
      picker.options[index].textContent = save ? `世界 ${index + 1} · ${WORLD_RULES[worldMode(save.mode)].name}` : `世界 ${index + 1} · 空`;
    })).then(() => {
      slotsReady = true;
      if (!this.starting && !this.running) refresh();
    });
    $('btn-play').onclick = () => this.start(false, { slot: picker.value, mode: $('world-mode').value });
    $('btn-continue').onclick = () => this.start(true, { slot: picker.value });
    $('btn-settings-title').onclick = () => this.ui.openSettings();
    $('btn-copy-seed').onclick = () => this.copySeed();
    $('btn-daily').onclick = () => this.startDailyChallenge();
    $('btn-ice').onclick = () => this.start(false,{slot:ICE_SLOT,seed:ICE_SEED,mode:'building'});
    loadGame(ICE_SLOT).then(save=>{
      if(!save)return;
      const hard=save.iceRace?.hard;
      const best=hard?save.iceRace.stormRace?.best:save.iceRace?.best;
      $('ice-title').textContent=Number.isFinite(best)?(hard?'冰刺雨':'追光')+' · 最佳 '+best.toFixed(2)+' 秒':'继续冰原 · 独立存档';
    });
    $('btn-daily-retry').onclick = () => this.startDailyChallenge(true);
    const dailySeed = this.getDailySeed();
    loadGame(`daily-${dailySeed}`).then((save) => {
      const variant = save?.daily ? save.daily.variant ?? 'survey' : DailyRun.variant(dailySeed);
      const best = Math.max(DailyRun.best(dailySeed, variant)?.score ?? 0, save?.daily?.personalBest?.score ?? 0, save?.daily?.result?.score ?? 0);
      $('btn-daily').textContent = `${save ? '继续' : '每日挑战'} · ${DailyRun.title(variant)}${best ? ` · 最佳 ${best} 分` : ''}`;
      $('btn-daily-retry').hidden = !save?.daily?.result;
    });
    $('btn-copy-seed-settings').onclick = () => this.copySeed();
    $('btn-screenshot').onclick = () => this.screenshotToClipboard();
    $('btn-return-title').onclick = () => this.returnTitle();
    $('btn-respawn').onclick = () => {
      $('death-screen').style.display = 'none';
      this.ui.renderDeathStats(null);
      this.respawnAtShelter();
      this.markSaveDirty();
      this.stats.startRun(this.dimManager.seed);
      this.paused = false;
      this.resumeControls();
    };
  }

  async start(loadSave, opts = {}) {
    if (this.starting || this.running) return;
    this.starting = true;
    const slot = opts.slot ?? 'main';
    const previous = await loadGame(slot);
    const retry = opts.restartDaily && previous?.daily?.result;
    const save = retry ? null : previous;
    if (loadSave && !save) {
      this.starting = false;
      this.ui.toast('这个档位还没有存档。');
      return;
    }
    this.saveSlot = slot;
    this.mode = worldMode(save?.mode ?? opts.mode);
    this.rules = WORLD_RULES[this.mode];
    $('title-screen').style.display = 'none';
    this.audio.ensure();

    const urlSeed = new URLSearchParams(location.search).get('seed');
    const seed = save?.seed ?? opts.seed ?? parseSeed(urlSeed);
    this.stats.startRun(seed);
    this.dimManager = new DimensionManager(this.scene, seed, save ? (save.worldVersion ?? 1) : FRONTIER_VERSION);
    this.dimManager.game = this;
    this._redstones = new Map();
    this.ecology.restore(save?.ecology);
    this.worldEvents.restore(save?.worldEvents);
    this.realmTrials.restore(save?.realmTrials);
    this.fieldwork = new Fieldwork(this, save?.fieldwork);
    this.siteSurveys = new SiteSurveys(this, save?.siteSurveys);
    this.iceTrial = new IceTrial(this,save?.iceRace);
    this.daily = /^daily-\d+$/.test(slot) ? new DailyRun(this, Number(slot.slice(6)), save?.daily, retry ? previous.daily : null) : null;

    // 恢复已保存维度（主世界/下界）的方块 diff、红石状态与方块实体
    if (save?.dimensions) {
      for (const [name, dimData] of Object.entries(save.dimensions)) {
        const w = this.dimManager.getOrCreate(name);
        w.applySavedChunks(dimData.chunks);
        w.applySavedTileEntities(dimData.tileEntities);
        w.applySavedStations(dimData.stations);
        w.dormantDrops = dimData.drops;
        w.dormantAnimals = dimData.animals;
        w.endBattle = dimData.endBattle;
        w.restoreCropProgress(dimData.crops);
        const r = new Redstone(w);
        if (dimData.redstone) r.deserialize(dimData.redstone);
        this._redstones.set(name, r);
      }
    }

    const startDim = save?.player?.dimension || 'overworld';
    this.dimManager.current = startDim;

    const world = this.dimManager.getOrCreate(startDim);
    this.player = new Player(world, this.camera);
    this.player.rules = this.rules;
    this.player.expedition = new Expedition(save?.expedition, this.dimManager.getOrCreate('overworld').gen);
    if (this.dimManager.worldVersion >= 2) this.frontierSky = new FrontierSky(this.scene, seed);
    this.inventory = new Inventory();
    Object.defineProperty(this.player, 'fieldGear', {
      get: () => {
        const armor = this.inventory.armor;
        const heavy = armor.filter((piece) => /^(iron|diamond)_/.test(piece?.key ?? '')).length >= 2;
        const hood = armor[0]?.key === 'trail_hood';
        const reedBoots = armor[3]?.key === 'reed_boots';
        return { hood, reedBoots, heavy, light: !heavy && (hood || reedBoots), warm: armor[1]?.key === 'frost_mantle', lantern: this.inventory.selectedStack?.key === 'survey_lantern' };
      },
    });
    this.daynight = new DayNight(this.scene, world);
    this.settings.apply(this);
    world.startTerrainWorker();

    // 注入护甲减伤函数
    this.player.getArmorMitigation = () => {
      let defense = this.inventory.getArmorDefense();
      for (const s of this.inventory.armor) {
        if (s) defense += getEnchLevel(s, 'protection') * 0.5;
      }
      return Math.min(0.8, defense / (defense + 10));
    };

    // 出生点
    if (save) {
      const legacyOverworld = startDim === 'overworld' && !world.gen.localDecorations;
      const launchRadius = legacyOverworld ? world.renderDistance : 1;
      world.preload(save.player.pos[0], save.player.pos[2], null, launchRadius);
      this.player.spawn.set(...save.player.spawn);
      this.player.pos.set(...save.player.pos);
      this.player.yaw = save.player.yaw;
      this.player.pitch = save.player.pitch;
      this.player.health = save.player.health;
      this.player.hunger = save.player.hunger;
      this.player.travelReserve = save.player.travelReserve ?? 20;
      this.player.travelGrace = save.player.travelGrace ?? 48;
      this.player.air = save.player.air ?? 18;
      this.player.dead = save.player.dead ?? save.player.health <= 0;
      this.inventory.deserialize(save.inventory);
      this.daynight.time = save.time;
      world.cropGrowth.clock = this.daynight.time * DAY_LENGTH;
      this.restoreDrops(world);
      restoreAnimals(this, world);
      ensureEndBattle(this, world);
      for (const stack of save.floatingStacks ?? []) {
        if (stack) this.returnToInventory(ItemStack.deserialize(stack));
      }
      this.boat.restore(save.boat);
    } else {
      // 新手装备
      this.inventory.add('torch', this.mode === 'expedition' ? 4 : 8);
      this.inventory.add('apple', this.mode === 'expedition' ? 1 : 3);
      if (this.daily) this.daily.start();
      else if (slot===ICE_SLOT) this.iceTrial.launch();
      else {
        const { x, z } = world.gen.spawnNear(8, 8);
        world.preload(x, z, null, 1);
        this.player.setSpawn(x + 0.5, world.surfaceY(x, z) + 1, z + 0.5);
        this.player.faceOpenGround();
      }
    }

    this.player.onDamage = (amount, cause) => {
      this.journeyPlay.cancelReturn('受伤打断了归营。');
      if (amount > 0 && !['fall', 'void', 'starve'].includes(cause)) {
        for (const [index, piece] of this.inventory.armor.entries()) {
          if (!piece?.def.durability) continue;
          piece.durability++;
          if (piece.durability >= piece.def.durability) {
            this.inventory.armor[index] = null;
            this.audio.break('glass');
          }
        }
        this.markSaveDirty();
      }
      this.ui.hurtFlash();
      this.audio.hurt();
    };
    this.player.onDeath = (cause) => {
      this.iceTrial.hide();
      this.daily?.death();
      this.journeyPlay.cancelGuard();
      this.fieldwork.noteDeath();
      this.boat.pack();
      $('death-screen').style.display = 'flex';
      document.exitPointerLock?.();
      if (!this.rules.keepInventory) this.dropInventoryOnDeath();
      else this.fieldwork.markRecovery(null);
      this.achievements.unlock('die');
      this.stats.record('deaths');
      const entry = this.stats.finishRun('death');
      if (entry) this.ui.renderDeathStats(entry);
      this.paused = true;
      this.resetHeldInputs();
      this.fishing.reset();
      this.markSaveDirty();
      this.expeditionUI.updateHud();
    };

    // 同步种子显示
    $('seed-value').textContent = seed;

    // 首次进入显示欢迎界面（headless/自动化测试自动跳过）
    if (!save && slot!==ICE_SLOT && !this.tutorial.isWelcomeSeen()) {
      const overlay = $('tutorial-welcome');
      overlay.style.display = 'flex';
      document.exitPointerLock?.();
      $('btn-tutorial-start').onclick = () => {
        this.tutorial.markWelcomeSeen();
        overlay.style.display = 'none';
        this._tutorialState.welcomeDismissed = true;
        this.finishStart();
      };
      return;
    }
    this._tutorialState.welcomeDismissed = true;
    this.finishStart();
  }

  finishStart() {
    this.starting = false;
    this.running = true;
    this.ui.updateHotbar();
    this.expeditionUI.updateHud();
    if (this.player.dead) {
      $('death-screen').style.display = 'flex';
      this.fieldwork.markRecovery([...this.fieldwork.recoveries.values()].at(-1));
      this.paused = true;
    } else {
      this.resumeControls();
    }
    this.lastFrameTime = performance.now();
    this.loop();
  }

  resumeControls() {
    if (this.player.dead) return;
    if (this.touch?.active) {
      this.controlsPaused = false;
      this.updatePauseHint();
      this.touch.show();
    } else {
      const request = this.renderer.domElement.requestPointerLock?.();
      request?.catch(() => {
        if (!navigator.webdriver && this.running && !this.ui.hasOpenPanel()) {
          this.controlsPaused = true;
          this.updatePauseHint();
        }
      });
    }
  }

  resetHeldInputs() {
    if (this.player) this.player.keys = {};
    this.mouseDown.left = this.mouseDown.right = false;
    this.breakProgress = 0;
    this.breakTarget = null;
    this.crackMesh.visible = false;
    this.touch?.resetTouches();
  }

  updatePauseHint() {
    const show = this.running && this.controlsPaused && !this.ui.hasOpenPanel() &&
      !this.player.dead && !this.touch.active;
    $('pause-hint').style.display = show ? 'block' : 'none';
    if (show) this.updateInteractionHint(null);
  }

  releasePointerForPanel() {
    if (document.pointerLockElement === this.renderer.domElement) {
      this.releasingPointerForPanel = true;
      document.exitPointerLock?.();
    }
  }

  dismissPanel() {
    this.ui.close();
    if (this.running && !this.player.dead) this.resumeControls();
  }

  // ---------- 输入 ----------
  setupInput() {
    document.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (this.ui.openPanelName === 'expedition') {
        if (!e.repeat && (e.code === 'KeyM' || e.code === 'Escape')) {
          e.preventDefault();
          this.expeditionUI.close();
        }
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        this.expeditionUI.open();
        return;
      }
      if (this.player.dead) return;
      const inPanel = this.ui.hasOpenPanel();
      if (e.code === 'Escape') {
        if (e.repeat) return;
        e.preventDefault();
        if (this.ui.recipeBookOpen) this.ui.closeRecipeBook();
        else if (inPanel) this.dismissPanel();
        else this.ui.openSettings();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'KeyE') {
        if (!e.repeat) inPanel ? this.dismissPanel() : this.ui.open('inventory');
        return;
      }
      if (!inPanel && !this.controlsPaused) this.player.keys[e.code] = true;
      if (e.repeat) return;
      if(!inPanel && !this.controlsPaused && e.code==='KeyH' && !e.ctrlKey && !e.metaKey && this.iceTrial.visible){
        this.iceTrial.toggleMode();
        return;
      }
      if(!inPanel && !this.controlsPaused && e.code==='KeyR' && !e.ctrlKey && !e.metaKey && this.iceTrial.visible){
        this.iceTrial.restart();
        return;
      }
      if (!inPanel && (e.code === 'F1' || e.code === 'F2')) {
        e.preventDefault();
        if (e.code === 'F1') document.body.classList.toggle('hide-hud');
        else this.screenshotToClipboard();
        return;
      }
      if (e.code === 'F3') {
        e.preventDefault();
        this.debugOn = !this.debugOn;
        this.settings.set('showDebug', this.debugOn);
        if (!this.debugOn) this.ui.setDebug(null);
      }
      if (!inPanel && !this.controlsPaused && e.code.startsWith('Digit')) {
        const n = parseInt(e.code.slice(5)) - 1;
        if (n >= 0 && n < 9) { this.inventory.selected = n; this.ui.updateHotbar(); this.audio.click(); }
      }
      if (e.code === 'KeyF' && !e.repeat) { // 快速保存
        this.save().catch((e) => console.warn('save failed', e));
      }
    });
    document.addEventListener('keyup', (e) => { if (this.player) this.player.keys[e.code] = false; });

    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement === this.renderer.domElement;
      if (this.locked) {
        this.controlsPaused = false;
        if (this.ui.hasOpenPanel()) this.releasePointerForPanel();
      } else if (wasLocked) {
        this.resetHeldInputs();
        if (!this.releasingPointerForPanel && this.running && !this.touch.active) this.controlsPaused = true;
        this.releasingPointerForPanel = false;
      }
      this.updatePauseHint();
    });
    addEventListener('blur', () => this.resetHeldInputs());
    $('pause-hint').addEventListener('click', () => {
      if (this.running && !this.locked && !this.ui.openPanelName) {
        this.resumeControls();
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const fs = !!document.fullscreenElement;
      this.settings.set('fullscreen', fs);
      const btn = document.getElementById('btn-fullscreen');
      if (btn) btn.textContent = fs ? '退出全屏' : '切换全屏';
    });
    this.renderer.domElement.addEventListener('click', () => {
      if (this.running && !this.locked && !this.ui.openPanelName) {
        this.resumeControls();
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (this.locked && this.running) this.player.look(e.movementX, e.movementY);
    });

    document.addEventListener('mousedown', (e) => {
      if (!this.running || !this.locked || this.paused || this.player.dead || this.ui.hasOpenPanel()) return;
      if (e.button === 0) { this.mouseDown.left = true; this.attackOnce(); }
      if (e.button === 2) { this.mouseDown.right = true; this.useOnce(); }
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouseDown.left = false; this.breakProgress = 0; this.crackMesh.visible = false; }
      if (e.button === 2) this.mouseDown.right = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('wheel', (e) => {
      if (!this.running || this.ui.hasOpenPanel() || this.controlsPaused || this.player.dead || !e.deltaY) return;
      const d = e.deltaY > 0 ? 1 : -1;
      this.inventory.selected = (this.inventory.selected + d + 9) % 9;
      this.ui.updateHotbar();
      this.audio.click();
    });

    // 标签页隐藏时异步保存；页面关闭前只做同步 localStorage 应急备份
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && this.running) {
        this.resetHeldInputs();
        this.save().catch(() => {});
      }
    });
    addEventListener('beforeunload', () => {
      if (!this.running) return;
      this.ui.syncOpenChest();
      this.stats.finishRun('abandon');
      syncSaveToLocalStorage(buildSaveData(this.dimManager, this.player, this.inventory, this._redstones, this.daynight.time), undefined, this.saveSlot);
    });
  }

  async save(silent=false) {
    this.ui.syncOpenChest();
    const revision = this.saveRevision;
    const time = this.daynight.time;
    const res = await saveGame(this.dimManager, this.player, this.inventory, this._redstones, time);
    if (res.ok) {
      if (this.saveRevision === revision) {
        this.saveDirty = false;
        this.lastSavedWorldTime = time;
      }
      if (res.warning === 'large') this.ui.toast('存档较大，已保存到浏览器数据库');
      else if(!silent)this.ui.toast('已保存');
    } else {
      this.saveDirty = true;
      this.ui.toast('存档失败：' + (res.error || '未知错误'));
    }
    return res.ok;
  }

  async returnTitle() {
    if (!this.running || this.returningToTitle) return;
    this.returningToTitle = true;
    $('btn-return-title').disabled = true;
    if (await this.save()) {
      const url = new URL(location.href);
      if (WORLD_SLOTS.includes(this.saveSlot)) url.searchParams.set('world', this.saveSlot);
      else url.searchParams.delete('world');
      history.replaceState({}, '', url);
      location.reload();
      return;
    }
    this.returningToTitle = false;
    $('btn-return-title').disabled = false;
  }

  markSaveDirty() {
    this.saveDirty = true;
    this.saveRevision++;
  }

  // 当前世界种子（YYYYYMMDD 的确定性数字）
  getDailySeed() {
    const d = new Date();
    return (d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()) | 0;
  }

  async copySeed() {
    const text = ($('seed-value')?.textContent || '').trim();
    if (!text || text === '-') {
      this.ui?.toast('暂无种子可复制');
      return false;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('no clipboard');
      }
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    this.ui?.toast('种子已复制：' + text);
    return text;
  }

  async screenshotToClipboard() {
    const canvas = this.renderer?.domElement;
    if (!canvas || !this.running) {
      this.ui?.toast('尚未开始游戏');
      return false;
    }
    return new Promise((resolve) => {
      this.graphics.render();
      canvas.toBlob(async (blob) => {
        if (!blob) {
          this.ui?.toast('截图失败');
          resolve(false);
          return;
        }
        try {
          if (navigator.clipboard?.write) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            this.ui?.toast('截图已复制到剪贴板');
            resolve(true);
          } else {
            throw new Error('no clipboard write');
          }
        } catch (e) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'myworld-' + Date.now() + '.png';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          this.ui?.toast('截图已下载');
          resolve('downloaded');
        }
      }, 'image/png');
    });
  }

  startDailyChallenge(restartDaily = false) {
    const seed = this.getDailySeed();
    history.replaceState({}, '', '?seed=' + seed);
    this.start(false, { seed, slot: `daily-${seed}`, mode: 'expedition', restartDaily });
  }

  // ---------- 维度传送 ----------
  teleportDimension() {
    this.boat.pack();
    this.fishing.reset();
    this.journeyPlay.cancelGuard();
    this.journeyPlay.cancelReturn();
    const current = this.dimManager.current;
    const inEndPortal = isInEndPortal(this.world, this.player.pos);
    let target;
    if (current === 'overworld') {
      target = inEndPortal ? 'end' : 'nether';
    } else if (current === 'nether') {
      target = 'overworld';
    } else if (current === 'end') {
      target = 'overworld';
    } else {
      target = 'overworld';
    }
    const from = this.player.pos.clone();
    this.captureDimensionLife();
    const res = this.dimManager.switchTo(target, from);
    this.switchActiveEntities(res.world);

    if (target === 'end') {
      // 末地：直接放在黑曜石平台上
      this.player.pos.set(0.5, res.y, 0.5);
      // 首次进入末地时生成末影龙
      this.spawnDragonIfAbsent();
      this.achievements.unlock('enter_end');
    } else {
      // 建造返程传送门（res.y 已是安全地面高度）
      const px = Math.floor(res.x) - 2;
      const pz = Math.floor(res.z);
      const py = Math.max(1, res.y - 1);
      const spot = buildReturnPortal(res.world, px, py, pz);
      this.player.pos.set(spot.x, spot.y, spot.z);
      if (target === 'nether') this.achievements.unlock('enter_nether');
      if (current === 'nether' && target === 'overworld') this.achievements.unlock('return_overworld');
    }
    this.player.vel.set(0, 0, 0);
    this.stats.rebasePosition();
    this.expeditionUI.updateHud();
    this.portalCooldown = 3;
    this.audio.levelup();
    this.ui.toast(target === 'nether' ? '进入了下界…' : target === 'end' ? '进入了末地…' : '回到了主世界');
    this.save().catch((e) => console.warn('save failed', e));
  }

  switchActiveEntities(world) {
    this.player.world = world;
    this.player.lastSafeGround = null;
    this.daynight.world = world;
    this.frontierSky?.hide();
    this.iceTrial.hide();
    this.siteSurveys.tick();
    this.settings.apply(this);
    for (const mob of this.mobs) { this.scene.remove(mob.group); disposeObject3D(mob.group); }
    for (const drop of this.drops) this.scene.remove(drop.sprite);
    for (const projectile of [...this.arrows, ...this.fireballs, ...this.dragonBreaths]) {
      this.scene.remove(projectile.mesh);
      disposeObject3D(projectile.mesh);
    }
    this.mobs = []; this.drops = []; this.arrows = []; this.fireballs = []; this.dragonBreaths = [];
    this.restoreDrops(world);
    restoreAnimals(this, world);
  }

  captureDimensionLife() {
    const { world } = this;
    world.dormantDrops = this.serializeDrops();
    world.dormantAnimals = captureAnimals(this, world);
    if (world.name === 'end') world.endBattle = captureEndBattle(this, world);
  }

  respawnAtShelter() {
    const overworld = this.dimManager.getOrCreate('overworld');
    if (this.world !== overworld) {
      this.captureDimensionLife();
      for (const chunk of this.world.chunks.values()) this.world.disposeMesh(chunk);
      this.dimManager.current = 'overworld';
      this.switchActiveEntities(overworld);
    }
    const bed = this.fieldwork.bed;
    if (bed) overworld.preload(bed.x, bed.z, null, 1);
    const landing = this.fieldwork.bedLanding(bed, overworld);
    this.player.respawn();
    if (landing) this.player.pos.set(...landing);
    else {
      const spawn = this.player.spawn;
      overworld.preload(spawn.x, spawn.z, null, 1);
      if (!this.fieldwork.standing(overworld, Math.floor(spawn.x), Math.floor(spawn.y), Math.floor(spawn.z))) {
        this.player.pos.y = Math.max(SEA_LEVEL + 1, overworld.surfaceY(spawn.x, spawn.z) + 1);
      }
      if (bed) this.ui.toast('安置点没有安全落脚处。已回到出生区域。');
    }
    this.expeditionUI.updateHud();
  }

  spawnDragonIfAbsent() {
    ensureEndBattle(this, this.world);
  }
  trySleep(target) {
    if (this.dimManager.current === 'nether') {
      this.ui.toast('床在下界无法使用');
      return;
    }
    const bound = target && this.fieldwork.bindBed(target);
    if (this.daynight.isDay) {
      this.ui.toast(bound ? '安置点已绑定' : '你只能在夜晚睡觉');
      return;
    }
    const monsterNear = this.mobs.some((m) => m.def.hostile && m.pos.distanceTo(this.player.pos) < 8);
    if (monsterNear) {
      this.ui.toast('附近有怪物游荡，无法入睡');
      return;
    }
    const time = this.daynight.time;
    this.daynight.time = Math.floor(time) + Number(time % 1 > 0.75) + 0.25;
    this.daynight.update(0, this.player.pos);
    this.ui.toast(bound ? '天亮了 · 安置点已绑定' : '天亮了');
    this.achievements.unlock('sleep');
  }

  // ---------- 刷怪笼 ----------
  updateSpawners(dtAccum) {
    const world = this.world;
    if (!world?.spawners?.size) return;
    const px = this.player.pos.x, py = this.player.pos.y, pz = this.player.pos.z;
    for (const [key, spawner] of world.spawners) {
      const [x, y, z] = key.split(',').map(Number);
      if (world.getBlock(x, y, z) !== B.mob_spawner) continue;
      spawner.cooldown -= dtAccum;
      if (spawner.cooldown > 0) continue;
      if (this.mobs.length >= 80) continue;
      const dx = x + 0.5 - px, dy = y + 0.5 - py, dz = z + 0.5 - pz;
      if (dx * dx + dy * dy + dz * dz > 16 * 16) continue;
      const mob = new Mob(world, spawner.type, x + 0.5, y + 1, z + 0.5);
      this.mobs.push(mob);
      this.scene.add(mob.group);
      spawner.cooldown = 8 + Math.random() * 12;
    }
  }

  // ---------- 目标方块 ----------
  getTarget(maxDistance = 6, includeFluids = false) {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    return raycast(this.world, this.camera.position, dir, maxDistance, includeFluids);
  }

  // ---------- 目标生物 ----------
  raycastMobs(maxDist = 5) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: 0, y: 0 }, this.camera);
    raycaster.far = maxDist;
    let best = null, bestDist = Infinity;
    for (const mob of this.mobs) {
      if (mob.dead) continue;
      const hits = raycaster.intersectObject(mob.group, true);
      if (hits.length && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
        best = mob;
      }
    }
    return best;
  }

  // ---------- 左键：挖掘/攻击 ----------
  attackOnce() {
    if (this.fishing.cast?.reeled && this.inventory.selectedStack === this.fishing.cast.rod) {
      this.mouseDown.left = false;
      this.fishing.slacken();
      return;
    }
    if (this.attackCooldown > 0) return;
    const held = this.inventory.selectedStack;
    const weapon = held?.def?.tool;
    const heavy = weapon === 'axe' || weapon === 'pickaxe';
    this.attackCooldown = held?.key === 'bow' ? 0.58 : heavy ? 0.66 : weapon === 'sword' ? 0.33 : 0.43;
    // 弓：消耗箭并发射
    if (held?.key === 'bow' && this.inventory.countOf('arrow_item') > 0) {
      this.inventory.remove('arrow_item', 1);
      const from = new THREE.Vector3().copy(this.camera.position);
      const to = new THREE.Vector3().copy(this.camera.position).add(
        new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 2).negate().multiplyScalar(60)
      );
      const aimed = this.bowAim?.item === held && this.bowAim.time >= 0.48 && !this.player.sprinting;
      this.bowAim = null;
      const a = new Arrow(this.world, from, to, true, aimed);
      this.arrows.push(a);
      this.scene.add(a.mesh);
      this.audio.arrow();
      this.ui.updateHotbar();
      return;
    }

    // 优先攻击生物
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const aimedBlock = this.getTarget();
    const openDoor = aimedBlock?.id === B.oak_door && this.redstone.isDoorOpen(aimedBlock.x, aimedBlock.y, aimedBlock.z);
    const reach = Math.min(weapon === 'sword' ? 4 : heavy ? 3.5 : 3.1, (openDoor ? 4 : aimedBlock?.dist ?? 4) + 0.15);
    let best = null, bestDot = 0.96;
    for (const mob of this.mobs) {
      const to = mob.pos.clone().add(new THREE.Vector3(0, 0.9, 0)).sub(this.camera.position);
      const d = to.length();
      if (d > reach || mob.dead) continue;
      const dot = to.normalize().dot(dir);
      if (dot > bestDot && clearSight(this.world, this.camera.position, mob.pos, 0, 0.9)) { bestDot = dot; best = mob; }
    }
    if (best) {
      const sharp = getEnchLevel(held, 'sharpness');
      const strength = this.player.getEffectLevel('strength');
      const dmg = (held?.def?.damage || 1) + sharp + (heavy ? 2 : 0);
      const finalDmg = strength > 0 ? dmg * (1 + 0.3 * strength) : dmg;
      if (best.damage(finalDmg, this.player.pos) === false) {
        this.audio.click();
        return;
      }
      if (heavy && best.guardPhase === 'windup' && best.def.fauna && !best.def.fauna.armor) {
        best.setGuardPhase('open', 0.9, 0x75f9ce);
      }
      this.audio.dig('wood');
      if (held?.def?.durability) this.inventory.damageSelectedTool();
      this.ui.updateHotbar();
    }
  }

  updateBreaking(dt, target) {
    if (!this.mouseDown.left || !target) {
      this.breakProgress = 0;
      this.crackMesh.visible = false;
      this.breakTarget = null;
      return;
    }
    const key = `${target.x},${target.y},${target.z}`;
    if (this.breakTarget !== key) {
      this.breakTarget = key;
      this.breakProgress = 0;
    }
    const def = BLOCKS[target.id];
    if (!def || def.hardness === Infinity) { this.crackMesh.visible = false; return; }

    const held = this.inventory.selectedStack;
    const time = breakTime(def, held?.def);
    this.breakProgress += dt / time;

    // 裂纹
    this.crackMesh.visible = true;
    this.crackMesh.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
    const stage = Math.min(5, Math.floor(this.breakProgress * 6));
    this.crackMesh.material = this.crackMats[stage];
    if (Math.floor(this.breakProgress * 8) !== Math.floor((this.breakProgress - dt / time) * 8)) {
      this.audio.dig(this.digSoundType(def));
    }

    if (this.breakProgress >= 1) {
      this.breakBlock(target.x, target.y, target.z, target.id, held);
      this.breakProgress = 0;
      this.crackMesh.visible = false;
      this.breakTarget = null;
    }
  }

  digSoundType(def) {
    if (def.tool === 'pickaxe') return 'stone';
    if (def.tool === 'axe') return 'wood';
    if (def.tool === 'shovel') return 'dirt';
    if (def.name === 'glass') return 'glass';
    return 'grass';
  }

  breakBlock(x, y, z, id, held) {
    const def = BLOCKS[id];
    this.world.setBlock(x, y, z, 0);
    this.audio.break(this.digSoundType(def));
    this.spawnBreakParticles(x, y, z, id);
    // 箱子破坏时掉落内容
    if (id === B.chest || id === B.camp_larder) {
      const slots = this.world.getTileEntity(x, y, z);
      if (slots) {
        for (const s of slots) {
          if (s) this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, s.key, s.count, s.durability, s.ench);
        }
      }
      this.world.removeTileEntity(x, y, z);
    }
    if (stationKind(id)) this.dropStation(x, y, z);
    // TNT 破坏即引爆
    if (id === B.tnt) { this.explode(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), 4); return; }
    // 末影水晶破坏即爆炸
    if (id === B.end_crystal) { this.explode(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), 2.5); return; }
    if (willDrop(def, held?.def)) {
      let dropKey = def.drops || def.name;
      let count = 1;
      if (id === B.redstone_ore) count = 3 + (Math.random() * 2 | 0);
      else if (id === B.glowstone) count = 2 + (Math.random() * 3 | 0);
      else if (id === B.gravel) { if (Math.random() < 0.15) dropKey = 'flint'; }
      if (this.rules?.resources > 1 && [B.coal_ore, B.iron_ore, B.gold_ore, B.diamond_ore].includes(id)) count *= this.rules.resources;
      this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, dropKey, count);
      if (id === B.coal_ore) this.fieldwork.record('coal');
    }
    if (held?.def?.durability && def.hardness > 0.1) {
      if (this.inventory.damageSelectedTool()) this.audio.break('glass');
    }
    this.ui.updateHotbar();
    // 上方重力方块下落
    this.checkGravity(x, y + 1, z);
    // 成就钩子
    if (id === B.stone) this.achievements.unlock('mine_stone');
    if (id === B.diamond_ore) this.achievements.unlock('mine_diamond');
    this.achievements.increment('blocksBroken');
    this.stats.record('blocksBroken');
  }

  checkGravity(x, y, z) {
    const id = this.world.getBlock(x, y, z);
    if (id === 0) return;
    const def = BLOCKS[id];
    if (!def?.gravity) return;
    let ny = y;
    while (ny > 1 && this.world.getBlock(x, ny - 1, z) === 0) ny--;
    if (ny !== y) {
      this.world.setBlock(x, y, z, 0);
      this.world.setBlock(x, ny, z, id);
    }
    this.checkGravity(x, y + 1, z);
  }

  // ---------- 右键：放置/交互/吃 ----------
  useOnce(currentTarget) {
    if (this.placeCooldown > 0) return;
    this.placeCooldown = 0.22;
    if (this.fishing.cast && this.inventory.selectedStack === this.fishing.cast.rod) {
      this.fishing.use();
      return;
    }
    const target = currentTarget === undefined ? this.getTarget() : currentTarget;
    const id = target ? this.world.getBlock(target.x, target.y, target.z) : 0;
    const held = this.inventory.selectedStack;
    const survey = !this.fishing.cast && this.siteSurveys.interaction(target);
    if (survey) {
      this.mouseDown.right = false;
      this.siteSurveys.collect(survey);
      return;
    }
    if (this.boat.riding && held?.key !== 'fishing_rod') {
      this.mouseDown.right = false;
      if (held?.key === 'survey_lantern' && this.fieldwork.locateWreck()) return;
      this.boat.dismount();
      return;
    }
    const event = this.worldEvents.interaction();
    if (event && !this.fishing.cast) {
      this.mouseDown.right = false;
      this.worldEvents.interact(event);
      return;
    }
    if (id === B.survey_beacon) {
      const site = this.player.expedition.atBeacon(this.world, target.x, target.y, target.z);
      if (site) {
        this.daily?.visit(site);
        if (this.player.expedition.visit(site)) {
          this.fieldwork.record('survey', 1, site.type);
          this.markSaveDirty();
          this.audio.levelup();
          this.expeditionUI.updateHud();
        }
        this.expeditionUI.open(site);
      }
      return;
    }

    // 实体交互优先于吃食物 / 方块交互
    const mob = held && this.raycastMobs(Math.min(5, target?.dist ?? 5));
    if (mob && held) {
      // 挤奶
      if (mob.type === 'cow' && held.key === 'bucket') {
        this.inventory.removeSelected(1);
        const left = this.inventory.add('milk_bucket', 1);
        if (left > 0) this.spawnDrop(this.player.pos.x, this.player.pos.y, this.player.pos.z, 'milk_bucket', left);
        this.audio.milk();
        this.ui.updateHotbar();
        this.achievements.unlock('milk_cow');
        return;
      }
      // 剪毛
      if (mob.type === 'sheep' && held.key === 'shears') {
        const count = mob.shear();
        if (count > 0) {
          this.spawnDrop(mob.pos.x, mob.pos.y + 0.5, mob.pos.z, 'wool_item', count);
          this.inventory.damageSelectedTool();
          this.audio.shear();
          this.ui.updateHotbar();
          this.achievements.unlock('shear_sheep');
        }
        return;
      }
      // 驯服狼
      if (mob.type === 'wolf' && held.key === 'bone' && !mob.tamed) {
        mob.tamed = true;
        mob.managed = true;
        mob.animalHome = mob.pos.toArray();
        mob.aggro = false;
        this.inventory.removeSelected(1);
        this.audio.levelup();
        this.ui.toast('你驯服了一只狼！');
        this.ui.updateHotbar();
        this.achievements.unlock('tame_wolf');
        return;
      }
      if (mob.tamed && held.key === 'bone') {
        mob.waiting = !mob.waiting;
        mob.animalHome = mob.pos.toArray();
        this.markSaveDirty();
        this.ui.toast(mob.waiting ? '狼会在这里等你。' : '狼开始跟随你。');
        return;
      }
      // 喂食/繁殖
      if (mob.def.foods && mob.def.foods.includes(held.key)) {
        if (mob.feed(held.key)) {
          mob.managed = true;
          mob.animalHome ??= mob.pos.toArray();
          this.inventory.removeSelected(1);
          this.audio.eat();
          this.ui.updateHotbar();
        }
        return;
      }
    }

    if (this.useInteractiveBlock(target, id)) {
      this.mouseDown.right = false;
      return;
    }
    if (held?.key === 'field_bait') {
      this.ecology.throwBait(target);
      return;
    }
    if (held?.key === 'return_compass') {
      this.journeyPlay.beginReturn();
      return;
    }
    if (held?.key === 'fishing_rod') {
      this.fishing.use();
      return;
    }
    if (held?.key === 'river_skiff') {
      this.boat.board();
      return;
    }
    if (held?.key === 'bow') {
      this.mouseDown.right = false;
      if (this.inventory.countOf('arrow_item') > 0) {
        this.bowAim = { item: held, time: 0, x: this.player.pos.x, z: this.player.pos.z };
        this.ui.toast('站稳拉弓，待提示后射击。');
      }
      return;
    }

    if (held?.key === 'bucket') {
      const directId = target && this.world.getBlock(target.x, target.y, target.z);
      const fluid = BLOCKS[directId]?.isFluid ? target : this.getTarget(6, true);
      if (fluid) {
        const id = this.world.getBlock(fluid.x, fluid.y, fluid.z);
        if (id === B.water || id === B.lava) {
          this.world.setBlock(fluid.x, fluid.y, fluid.z, 0);
          const filled = id === B.water ? 'water_bucket' : 'lava_bucket';
          this.inventory.removeSelected(1);
          const left = this.inventory.add(filled, 1);
          if (left) this.spawnDrop(this.player.pos.x, this.player.pos.y + 0.5, this.player.pos.z, filled, left);
          this.audio.place();
          this.ui.updateHotbar();
          return;
        }
      }
    }

    // 穿戴盔甲
    if (held?.def?.armorType) {
      const old = this.inventory.equipArmor(held);
      this.inventory.removeSelected(1);
      if (old) this.returnToInventory(old);
      this.audio.click();
      this.ui.updateHotbar();
      if (this.inventory.getArmorDefense() >= 8) this.achievements.unlock('full_iron');
      return;
    }

    // 吃食物
    if (held?.def?.food && this.player.eatFieldFood(held.key, held.def.food, this.fieldwork.inShelter())) {
      this.audio.eat();
      this.inventory.removeSelected(1);
      this.markSaveDirty();
      this.ui.updateHotbar();
      if (['cooked_pork', 'steak', 'cooked_chicken', 'cooked_mutton', 'baked_potato'].includes(held.key)) {
        this.achievements.unlock('eat_cooked');
      }
      if (held.key === 'chorus_fruit') this.achievements.unlock('eat_chorus_fruit');
      return;
    }

    // 喝药水
    const potionEffects = {
      potion_speed: ['speed', 180, 1],
      potion_strength: ['strength', 180, 1],
      potion_regeneration: ['regeneration', 120, 1],
      potion_instant_health: ['instant_health', 0, 1],
    };
    if (potionEffects[held?.key]) {
      const [type, sec, lvl] = potionEffects[held.key];
      this.player.addEffect(type, sec, lvl);
      this.audio.eat();
      this.inventory.removeSelected(1);
      this.ui.updateHotbar();
      return;
    }

    // 耕地/种植/收获（需要目标方块）
    if (target) {
      const tid = id;
      const tdef = BLOCKS[tid];
      // 锄地
      if (held?.def?.tool === 'hoe' && (tid === B.grass || tid === B.dirt)) {
        this.world.setBlock(target.x, target.y, target.z, B.farmland);
        this.inventory.damageSelectedTool();
        this.audio.dig('dirt');
        this.ui.updateHotbar();
        return;
      }
      // 种植
      if (tid === B.farmland && this.isPlantable(held?.key)) {
        const px = target.x, py = target.y + 1, pz = target.z;
        const above = this.world.getBlock(px, py, pz);
        if (above === 0 || BLOCKS[above]?.replaceable) {
          const cropType = this.plantTypeOf(held.key);
          const stage0 = CROP_STAGES[cropType][0];
          this.world.setBlock(px, py, pz, stage0);
          this.inventory.removeSelected(1);
          this.audio.place();
          this.ui.updateHotbar();
        }
        return;
      }
      // 收获
      if (tdef?.cropType) {
        if (tdef.mature) this.harvestCrop(target.x, target.y, target.z);
        return;
      }
    }

    if (held && this.useTrailMaterial(held, target)) return;
    if (!target) return;
    // 打火石点燃传送门
    if (held?.key === 'flint_and_steel' && id === B.obsidian) {
      if (tryIgnitePortal(this.world, target.x, target.y, target.z)) {
        this.audio.place();
        this.inventory.damageSelectedTool();
        this.ui.updateHotbar();
        this.ui.toast('传送门已点燃！');
        this.achievements.unlock('ignite_portal');
      }
      return;
    }

    // 末影之眼点燃末地传送门
    if (held?.key === 'ender_eye' && id === B.end_portal_frame) {
      if (tryIgniteEndPortal(this.world, target.x, target.y, target.z)) {
        this.audio.place();
        this.inventory.removeSelected(1);
        this.ui.updateHotbar();
        this.ui.toast('末地传送门已开启！');
      }
      return;
    }

    if (!held) return;
    const px = target.x + target.nx, py = target.y + target.ny, pz = target.z + target.nz;
    const existing = this.world.getBlock(px, py, pz);
    if (existing !== 0 && !BLOCKS[existing]?.replaceable && !BLOCKS[existing]?.isFluid) return;

    // 水桶/岩浆桶
    if (held.key === 'water_bucket') {
      this.world.setBlock(px, py, pz, B.water);
      this.inventory.slots[this.inventory.selected] = new ItemStack('bucket', 1);
      this.audio.place(); this.ui.updateHotbar();
      this.stats.record('blocksPlaced'); return;
    }
    if (held.key === 'lava_bucket') {
      this.world.setBlock(px, py, pz, B.lava);
      this.inventory.slots[this.inventory.selected] = new ItemStack('bucket', 1);
      this.audio.place(); this.ui.updateHotbar();
      this.stats.record('blocksPlaced'); return;
    }
    // 门的放置
    if (held.key === 'wooden_door_item') {
      if (this.world.getBlock(px, py, pz) === 0) {
        this.world.setBlock(px, py, pz, B.oak_door);
        this.inventory.removeSelected(1);
        this.audio.place(); this.ui.updateHotbar();
        this.stats.record('blocksPlaced');
      }
      return;
    }
    // 床的放置
    if (held.key === 'bed_item') {
      if (this.world.getBlock(px, py, pz) === 0 || BLOCKS[this.world.getBlock(px, py, pz)]?.replaceable || !BLOCKS[this.world.getBlock(px, py, pz)]?.solid) {
        this.world.setBlock(px, py, pz, B.bed);
        this.inventory.removeSelected(1);
        this.audio.place(); this.ui.updateHotbar();
        this.achievements.unlock('place_bed');
        this.stats.record('blocksPlaced');
      }
      return;
    }
    // 红石物品 → 红石粉
    if (held.key === 'redstone_item') {
      if (this.world.getBlock(px, py, pz) === 0 || BLOCKS[this.world.getBlock(px, py, pz)]?.replaceable) {
        this.world.setBlock(px, py, pz, B.redstone_dust);
        this.inventory.removeSelected(1);
        this.audio.place(); this.ui.updateHotbar();
        this.stats.record('blocksPlaced');
      }
      return;
    }
    // 箱子物品 → 箱子
    if (held.key === 'chest_item') {
      if (this.world.getBlock(px, py, pz) === 0 || BLOCKS[this.world.getBlock(px, py, pz)]?.replaceable) {
        this.world.setBlock(px, py, pz, B.chest);
        this.world.setTileEntity(px, py, pz, []);
        this.inventory.removeSelected(1);
        this.audio.place(); this.ui.updateHotbar();
        this.stats.record('blocksPlaced');
      }
      return;
    }

    // 方块放置
    const def = held.def;
    if (!def || def.isItem) return;
    const blockId = def.id;
    if (this.player.intersectsBlock(px, py, pz) && def.solid) return;
    // 需要支撑的检查（花/火把放在地上）
    if (['cross', 'torch', 'dust'].includes(def.render)) {
      const below = this.world.getBlock(px, py - 1, pz);
      if (below === 0 || !BLOCKS[below]?.opaque) return;
    }
    this.world.setBlock(px, py, pz, blockId);
    this.audio.place();
    this.inventory.removeSelected(1);
    this.ui.updateHotbar();
    if (blockId === B.torch) this.achievements.unlock('place_torch');
    this.stats.record('blocksPlaced');
  }

  useTrailMaterial(held, target) {
    const { world } = this;
    if (held.key === 'silk_rope') {
      if (!target || target.ny || Math.abs(target.nx) + Math.abs(target.nz) !== 1 || !world.isSolid(target.x, target.y, target.z)) return true;
      const x = target.x + target.nx, z = target.z + target.nz;
      let placed = 0;
      for (let y = target.y; y >= 1 && placed < Math.min(12, held.count); y--) {
        if (world.getBlock(x, y, z) !== 0 || !world.setBlock(x, y, z, B.silk_rope)) break;
        placed++;
      }
      this.mouseDown.right = false;
      if (placed) this.finishTrailPlacement(placed);
      else this.ui.toast('需要从岩壁侧面向空处垂下绳索。');
      return true;
    }
    if (held.key !== 'heatway') return false;
    const hit = target?.id === B.lava ? target : this.getTarget(4.5, true);
    if (!hit || hit.id !== B.lava || (target && target.dist < hit.dist)) return false;
    const { x, y, z } = hit;
    if (world.getBlock(x, y, z) === B.lava && !world.isSolid(x, y + 1, z) && !world.isFluidAt(x, y + 1, z) && !this.player.intersectsBlock(x, y, z) &&
        world.setBlock(x, y, z, B.heatway)) this.finishTrailPlacement(1);
    return true;
  }

  finishTrailPlacement(count) {
    this.inventory.removeSelected(count);
    this.stats.record('blocksPlaced', count);
    this.markSaveDirty();
    this.audio.place();
    this.ui.updateHotbar();
  }

  useInteractiveBlock(target, id) {
    if (!INTERACTION_LABELS.has(id)) return false;
    const station = stationKind(id);
    const { x, y, z } = target;
    if (station) this.ui.openStation(station, target);
    else if (id === B.crafting_table) this.ui.open('crafting');
    else if (id === B.chest || id === B.camp_larder) this.ui.openChest(x, y, z);
    else if (id === B.wild_trace) this.ecology.study(target);
    else if ([B.realm_valve, B.realm_prism, B.realm_cache, B.realm_shortcut].includes(id)) this.realmTrials.use(target, id);
    else if (id === B.sluice_valve) {
      const site = this.world.getLandmark(x, z);
      if (site?.type !== 'ruins' || site.layout !== 0 || !sluicePoint(site).every((n, i) => n === [x, y, z][i])) return true;
      const channel = sluiceChannel(site).filter(({ pos, id }) => this.world.getBlock(...pos) === id);
      if (channel.length) {
        this.world.setBlockBulk(channel.map(({ pos: [x, y, z] }) => ({ x, y, z, id: 0 })));
        this.audio.place();
        this.markSaveDirty();
      }
      this.ui.toast(channel.length ? '水位降下，闸室已经可以通行。' : '排水闸已经打开。');
    }
    else if (facilityLabel(id)) {
      if (this.world.name === 'overworld') this.expeditionUI.open(null, { name: this.world.name, x, y, z, id });
      else this.ui.toast('需要在主世界操作这项设施。');
    }
    else if (id === B.bed) this.trySleep(target);
    else if (id === B.lever) {
      const on = this.redstone.toggleLever(x, y, z);
      this.audio.click();
      this.ui.toast(on ? '拉杆：开' : '拉杆：关', 800);
    } else if (id === B.oak_door) {
      this.redstone.toggleDoor(x, y, z);
      this.audio.click();
    }
    return true;
  }

  updateInteractionHint(target) {
    const active = !this.controlsPaused && !this.ui.hasOpenPanel() && !this.fishing.cast;
    const survey = active && this.siteSurveys?.interaction(target);
    const event = active && this.worldEvents.interaction();
    const label = survey ? this.siteSurveys.status(survey).label : event ? this.worldEvents.hint(event) : active && INTERACTION_LABELS.get(target?.id);
    const control = this.touch.active ? '使用键' : '右键';
    const boat = this.boat.riding && !this.ui.hasOpenPanel() && !this.controlsPaused && this.inventory.selectedStack?.key !== 'fishing_rod';
    const text = boat && !survey ? `${control} · 靠岸收艇` : label ? `${control} · ${label}` : '';
    if (text === this.lastInteractionHint) return;
    this.lastInteractionHint = text;
    const hint = $('interaction-hint');
    hint.hidden = !text;
    hint.textContent = text;
  }

  // ---------- 掉落物 ----------
  spawnDrop(x, y, z, key, count = 1, durability = 0, ench = []) {
    const d = new ItemDrop(this.world, x, y, z, key, count, durability, ench);
    this.drops.push(d);
    this.scene.add(d.sprite);
    return d;
  }

  serializeDrops() {
    return this.drops.filter((drop) => !drop.dead).map((drop) => ({
      pos: drop.pos.toArray(),
      stack: new ItemStack(drop.key, drop.count, drop.durability, drop.ench).serialize(),
      age: drop.age,
      cacheId: drop.cacheId,
    }));
  }

  restoreDrops(world) {
    for (const { pos, stack, age, cacheId } of world.dormantDrops ?? []) {
      if (!Array.isArray(pos) || pos.length !== 3 || !pos.every(Number.isFinite) || !getDef(stack?.k) || !(stack.c > 0)) continue;
      const drop = this.spawnDrop(...pos, stack.k, stack.c, stack.d, stack.e);
      drop.age = age ?? 0;
      drop.cacheId = cacheId;
      drop.vel.set(0, 0, 0);
    }
    world.dormantDrops = undefined;
  }

  returnToInventory(stack) {
    const left = this.inventory.addStack(stack);
    if (left > 0) {
      const { x, y, z } = this.player.pos;
      this.spawnDrop(x, y + 0.5, z, stack.key, left, stack.durability, stack.ench);
    }
  }

  dropStation(x, y, z) {
    for (const stack of this.world.takeStation(x, y, z)) {
      this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, stack.key, stack.count, stack.durability, stack.ench);
    }
  }

  dropInventoryOnDeath() {
    const items = [...this.inventory.slots, ...this.inventory.armor].filter(Boolean);
    const cache = items.length ? this.fieldwork.createRecovery() : null;
    if (!cache) this.fieldwork.markRecovery(null);
    for (const [i, stack] of items.entries()) {
      const angle = i * 2.4;
      const d = this.spawnDrop(cache.x + Math.cos(angle) * 0.32, cache.y + 0.45,
        cache.z + Math.sin(angle) * 0.32, stack.key, stack.count, stack.durability, stack.ench);
      d.cacheId = cache.id;
    }
    this.inventory.slots.fill(null);
    this.inventory.armor.fill(null);
    this.ui.updateHotbar();
  }

  isPlantable(key) {
    return key === 'wheat_seeds' || key === 'carrot' || key === 'potato' || key === 'beetroot';
  }

  plantTypeOf(key) {
    return { wheat_seeds: 'wheat', carrot: 'carrots', potato: 'potatoes', beetroot: 'beetroots' }[key];
  }

  harvestCrop(x, y, z) {
    const def = BLOCKS[this.world.getBlock(x, y, z)];
    if (!def?.cropType || !def.mature) return;
    this.world.setBlock(x, y, z, 0);
    this.audio.break('grass');
    this.spawnBreakParticles(x, y, z, def.id);
    this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, def.produceDrop, 1);
    if (def.cropType === 'wheat') {
      this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, def.seedDrop, 1 + (Math.random() < 0.5 ? 1 : 0));
    } else if (Math.random() < 0.5) {
      this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, def.produceDrop, 1);
    }
    this.achievements.unlock('harvest_crop');
    this.stats.record('cropsHarvested');
    this.fieldwork.record('farm');
  }

  spawnBreakParticles(x, y, z, blockId) {
    const def = BLOCKS[blockId];
    const icon = getIconCanvas(typeof def.tex === 'string' ? def.tex : def.tex.side);
    const ctx = icon.getContext('2d');
    const data = ctx.getImageData(0, 0, 16, 16).data;
    const n = 20;
    let p = this._particlePool.pop();
    if (!p) {
      p = {
        points: new THREE.Points(new THREE.BufferGeometry(), this._particleMaterial),
        vels: new Float32Array(n * 3),
      };
    }
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = x + Math.random();
      pos[i * 3 + 1] = y + Math.random();
      pos[i * 3 + 2] = z + Math.random();
      const pi = Math.floor(Math.random() * 256) * 4;
      col[i * 3] = data[pi] / 255;
      col[i * 3 + 1] = data[pi + 1] / 255;
      col[i * 3 + 2] = data[pi + 2] / 255;
      p.vels[i * 3] = (Math.random() - 0.5) * 3;
      p.vels[i * 3 + 1] = Math.random() * 4;
      p.vels[i * 3 + 2] = (Math.random() - 0.5) * 3;
    }
    p.points.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    p.points.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    p.points.geometry.attributes.position.needsUpdate = true;
    p.points.geometry.attributes.color.needsUpdate = true;
    this.scene.add(p.points);
    this.particles.push({ points: p.points, vels: p.vels, life: 0.6 });
  }

  // ---------- 动物繁殖 ----------
  handleBreeding() {
    const inLove = this.mobs.filter((m) => m.loveTimer > 0 && !m.baby && m.breedCooldown <= 0 && !m.def.hostile && !m.def.neutral);
    const seen = new Set();
    for (let i = 0; i < inLove.length; i++) {
      const m = inLove[i];
      if (seen.has(m.id)) continue;
      let partner = null;
      for (let j = i + 1; j < inLove.length; j++) {
        const o = inLove[j];
        if (o.type !== m.type || seen.has(o.id)) continue;
        const dx = o.pos.x - m.pos.x, dy = o.pos.y - m.pos.y, dz = o.pos.z - m.pos.z;
        if (dx * dx + dy * dy + dz * dz > 64) continue;
        partner = o;
        break;
      }
      if (!partner) continue;
      seen.add(m.id);
      seen.add(partner.id);
      m.loveTimer = 0;
      partner.loveTimer = 0;
      m.breedCooldown = 300;
      partner.breedCooldown = 300;
      const x = (m.pos.x + partner.pos.x) / 2;
      const z = (m.pos.z + partner.pos.z) / 2;
      const y = Math.max(m.pos.y, partner.pos.y);
      const baby = new Mob(this.world, m.type, x, y, z, { baby: true });
      baby.managed = !!(m.managed || partner.managed);
      this.mobs.push(baby);
      this.scene.add(baby.group);
      this.audio.levelup();
      this.achievements.unlock('breed_animal');
      this.stats.record('animalsBred');
    }
  }

  // ---------- 爆炸 ----------
  explode(center, radius) {
    this.audio.explode();
    const toRemove = [];
    for (let x = -radius; x <= radius; x++) {
      for (let y = -radius; y <= radius; y++) {
        for (let z = -radius; z <= radius; z++) {
          const d = Math.sqrt(x * x + y * y + z * z);
          if (d > radius * (0.7 + Math.random() * 0.4)) continue;
          const bx = Math.floor(center.x + x), by = Math.floor(center.y + y), bz = Math.floor(center.z + z);
          const id = this.world.getBlock(bx, by, bz);
          if (id === 0 || id === B.obsidian || BLOCKS[id]?.hardness === Infinity) continue;
          toRemove.push({ x: bx, y: by, z: bz, id });
        }
      }
    }
    // 批量删除：统一重算光照与重建网格，避免逐块 setBlock 的巨额开销
    this.world.setBlockBulk(toRemove.map((p) => ({ x: p.x, y: p.y, z: p.z, id: 0 })));
    for (const { x, y, z, id } of toRemove) {
      if (id === B.chest || id === B.camp_larder) {
        for (const stack of this.world.getTileEntity(x, y, z) ?? []) {
          if (stack) this.spawnDrop(x + 0.5, y + 0.5, z + 0.5, stack.key, stack.count, stack.durability, stack.ench);
        }
        this.world.removeTileEntity(x, y, z);
      }
      if (stationKind(id)) this.dropStation(x, y, z);
      if (Math.random() < 0.3) this.spawnBreakParticles(x, y, z, id);
      if (id === B.tnt) this.explode(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), 4);
    }
    // 伤害
    const pd = this.player.pos.distanceTo(center);
    if (pd < radius * 2) this.player.damage(Math.ceil((radius * 2 - pd) * 4), '爆炸');
    for (const mob of this.mobs) {
      const md = mob.pos.distanceTo(center);
      if (md < radius * 2) mob.damage((radius * 2 - md) * 4, center);
    }
  }

  // ---------- 生物生成 ----------
  spawnMobs(dt) {
    this.mobSpawnTimer -= dt;
    if (this.mobSpawnTimer > 0) return;
    this.mobSpawnTimer = this.mode === 'expedition' && !this.daynight.isDay ? 2.8 : 4;
    const isNether = this.dimManager.current === 'nether';
    const isEnd = this.dimManager.current === 'end';
    const isDay = this.daynight.isDay;
    let hostileCount = 0, passiveCount = 0;
    let localCount = 0;
    this.mobs = this.mobs.filter((m) => {
      if (m.dead || m.def.boss || m.def.echoGuard || m.trial) return true;
      const distance = m.pos.distanceTo(this.player.pos);
      if (!m.def.fauna) {
        const managed = m.managed || m.tamed;
        if (protectAnimal(m, this.world)) {
          if (!managed) this.markSaveDirty();
          return true;
        }
      }
      if (!m.def.fauna && distance > 82) {
        this.scene.remove(m.group);
        disposeObject3D(m.group);
        return false;
      }
      if (distance > 50) return true;
      localCount++;
      if (m.def.fauna || m.tamed || m.managed) return true;
      if (m.def.hostile || m.def.neutral) hostileCount++;
      else passiveCount++;
      return true;
    });
    if (localCount >= 80 || this.player.dead) return;

    const trySpawn = (types, maxDist = 40, minDist = 18) => {
      const ang = Math.random() * Math.PI * 2;
      const dist = minDist + Math.random() * (maxDist - minDist);
      const x = Math.floor(this.player.pos.x + Math.cos(ang) * dist);
      const z = Math.floor(this.player.pos.z + Math.sin(ang) * dist);
      if (!this.world.getChunk(x >> 4, z >> 4)) return;
      const type = types[Math.floor(Math.random() * types.length)];
      let y;
      if (isNether) {
        y = this.netherSurfaceY(x, z);
        if (y === null) return;
      } else if (isEnd) {
        y = this.world.surfaceY(x, z) + 1;
        if (y <= 0) return;
      } else {
        y = this.world.surfaceY(x, z) + 1;
        if (y <= SEA_LEVEL) return;
      }
      const def = MOB_DEFS[type];
      const clear = def.w > 2 ? 3 : 2;
      for (let i = 0; i < clear; i++) {
        if (this.world.isSolid(x, y + i, z)) return;
      }
      // 敌对生物只在较暗处生成（亮度 > 7 不生成）
      if (def.hostile && this.world.getTotalLight(x, y, z) > 7) return;
      const mob = new Mob(this.world, type, x + 0.5, y, z + 0.5);
      this.mobs.push(mob);
      this.scene.add(mob.group);
    };

    if (isNether) {
      if (localCount < 8) {
        trySpawn(['zombie_piglin', 'zombie_piglin', 'magma_cube']);
        if (Math.random() < 0.15) this.spawnGhast();
      }
      return;
    }
    if (isEnd) {
      if (localCount < 6) {
        trySpawn(['enderman', 'enderman', 'enderman']);
      }
      return;
    }
    this.ecology.spawn(isDay, this.rules.wildlifeLimit);
    if (isDay || this.rules.hostileLimit === 0) {
      if (passiveCount < 5 && Math.random() < 0.6) trySpawn(['pig', 'cow', 'sheep', 'chicken', 'wolf']);
    } else {
      if (hostileCount < this.rules.hostileLimit) trySpawn(['zombie', 'zombie', 'skeleton', 'creeper', 'spider', 'enderman', 'slime']);
      if (Math.random() < 0.1) trySpawn(['bat'], 30, 10);
    }
  }

  // 下界地表（在基岩顶盖下找立足点）
  netherSurfaceY(x, z) {
    for (let y = 100; y > 34; y--) {
      const id = this.world.getBlock(x, y, z);
      if (id !== 0 && BLOCKS[id]?.solid) {
        if (!this.world.isSolid(x, y + 1, z) && !this.world.isSolid(x, y + 2, z)) {
          return y + 1;
        }
        return null;
      }
    }
    return null;
  }

  spawnGhast() {
    const ang = Math.random() * Math.PI * 2;
    const x = this.player.pos.x + Math.cos(ang) * 25;
    const z = this.player.pos.z + Math.sin(ang) * 25;
    if (!this.world.getChunk(Math.floor(x) >> 4, Math.floor(z) >> 4)) return;
    const y = 60 + Math.random() * 25;
    // 需要足够空间
    for (let dy = 0; dy < 3; dy++) {
      if (this.world.isSolid(x, y + dy, z)) return;
    }
    const mob = new Mob(this.world, 'ghast', x, y, z);
    this.mobs.push(mob);
    this.scene.add(mob.group);
  }

  // ---------- 主循环 ----------
  loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.loop());
    const frameStart = performance.now();
    const elapsed = (frameStart - this.lastFrameTime) / 1000;
    this.lastFrameTime = frameStart;
    const dt = Math.min(0.05, elapsed);

    // 暂停时保留当前画面，只推进已打开的工作站。
    if (this.paused || (this.controlsPaused && !this.touch.active)) {
      if (this.ui.openPanelName === 'furnace' || this.ui.openPanelName === 'brewing') this.ui.updateStations(dt);
      return;
    }

    const worldStart = performance.now();

    // 玩家
    const { x: previousX, z: previousZ } = this.player.pos;
    const sailing = this.boat.update(dt);
    if (!sailing) this.player.update(dt);
    const walked = Math.hypot(previousX - this.player.pos.x, previousZ - this.player.pos.z);
    const cargo = travelLoad(this.inventory, this.rules);
    this.player.updateTravel(dt, walked, this.fieldwork.inShelter(), this.frontierSky?.kind, sailing, cargo);
    const travelMeter = $('travel-reserve');
    const reserve = Math.ceil(this.player.travelReserve);
    travelMeter.hidden = this.rules.keepInventory || this.player.dead;
    const travelText = `行程余力 ${reserve} / 20${cargo > 64 ? ' · 重货' : ''}`;
    if (travelMeter.textContent !== travelText) {
      travelMeter.textContent = travelText;
    }
    const air = $('dive-air');
    air.hidden = this.player.air >= 18 || this.player.dead;
    if (!air.hidden) {
      const breath = `水下换气 ${Math.ceil(this.player.air)} 秒`;
      if (air.textContent !== breath) air.textContent = breath;
    }
    if (this.bowAim) {
      const aim = this.bowAim;
      if (aim.item !== this.inventory.selectedStack || Math.hypot(aim.x - this.player.pos.x, aim.z - this.player.pos.z) > 0.65) this.bowAim = null;
      else {
        aim.time += dt;
        if (aim.time >= 0.48 && aim.time - dt < 0.48) this.ui.toast('弓已拉稳 · 可以射击');
      }
    }
    this.stats.update(dt, this.player.pos);
    this.daily?.sail(sailing ? walked : null, previousX, previousZ);
    this.daily?.tick(dt);
    this.attackCooldown -= dt;
    this.placeCooldown -= dt;

    // 世界区块流
    this.world.update(this.player.pos.x, this.player.pos.z);
    this.iceTrial.tick(dt);
    this.expeditionUI.tick(dt);
    this.fishing.update(dt);
    this.journeyPlay.tick(dt);
    this.fieldwork.tickRecovery(dt);

    // 昼夜 / 下界 / 末地氛围
    const isNether = this.dimManager.current === 'nether';
    const isEnd = this.dimManager.current === 'end';
    if (isNether) {
      const fogCol = this._netherFog || (this._netherFog = new THREE.Color(0x330a08));
      this.scene.background = fogCol;
      this.scene.fog.color.copy(fogCol);
      this.scene.fog.near = 25;
      this.scene.fog.far = 90;
      this.world.setSkyLight(0.45, fogCol);
      this.daynight.sun.intensity = 0.3;
      this.daynight.ambient.intensity = 0.5;
      this.daynight.ambient.color.setHex(0xff9988);
    } else if (isEnd) {
      const fogCol = this._endFog || (this._endFog = new THREE.Color(0x0a0818));
      this.scene.background = fogCol;
      this.scene.fog.color.copy(fogCol);
      this.scene.fog.near = 20;
      this.scene.fog.far = 120;
      this.world.setSkyLight(0.5, fogCol);
      this.daynight.sun.intensity = 0;
      this.daynight.ambient.intensity = 0.55;
      this.daynight.ambient.color.setHex(0xaa99cc);
    } else {
      this.daynight.ambient.color.setHex(0xffffff);
      this.daynight.update(dt, this.player.pos);
      if (this.world.gen.localDecorations) {
        const view = this.world.renderDistance * CHUNK_SIZE;
        this.scene.fog.near = view * 0.6;
        this.scene.fog.far = view * 1.12;
      }
    }
    // 同步天空亮度系数，供 getTotalLight 使用
    this.world._skyBrightness = isNether ? 0.45 : isEnd ? 0.5 : this.daynight.lightLevel;

    // 水下/岩浆视觉效果：短距浓雾 + 亮度下限
    const camBlock = this.world.getBlock(
      Math.floor(this.camera.position.x),
      Math.floor(this.camera.position.y),
      Math.floor(this.camera.position.z)
    );
    const camFluid = camBlock !== 0 && BLOCKS[camBlock]?.isFluid;
    this.cameraFluid = camFluid;
    if (camFluid) {
      this.frontierSky?.hide();
      this._waterFog = this._waterFog || new THREE.Color(0x126271);
      this._lavaFog = this._lavaFog || new THREE.Color(0x8a2a08);
      const fogCol = camBlock === B.lava ? this._lavaFog : this._waterFog;
      const dayLight = isNether ? 0.45 : this.daynight.lightLevel;
      this.scene.fog.color.copy(fogCol);
      this.scene.fog.near = 0.3;
      this.scene.fog.far = camBlock === B.lava ? 8 : 18 + 14 * dayLight; // 白天看得更远
      this.scene.background = fogCol;
      this.world.setFog(this.scene.fog.near, this.scene.fog.far, fogCol);
      // 水下亮度下限：夜里也不会全黑
      const baseSkyB = isNether ? 0.45 : 0.12 + this.daynight.lightLevel * 0.88;
      this.world.setSkyLight(Math.max(baseSkyB, camBlock === B.lava ? 0.5 : 0.28), fogCol);
      // 太阳/月亮不透过水面显示
    } else {
      if (isNether || isEnd) this.frontierSky?.hide();
      else this.frontierSky?.update(dt, this.world, this.player.pos, this.daynight.lightLevel, this.daynight.time);
      const weather = this.frontierSky?.kind;
      const lantern = this.player.fieldGear.lantern;
      if (weather === 'fog') {
        this.scene.fog.near = lantern ? 12 : 4;
        this.scene.fog.far = lantern ? 39 : 19;
      } else if (weather === 'rain' || weather === 'snow') {
        this.scene.fog.near = Math.min(this.scene.fog.near, weather === 'snow' ? 13 : 21);
        this.scene.fog.far = Math.min(this.scene.fog.far, weather === 'snow' ? 45 : 60);
      }
      this.world.setFog(this.scene.fog.near, this.scene.fog.far, this.scene.fog.color);
    }
    this.ecology.tick(dt);
    this.siteSurveys.tick();
    this.worldEvents.tick(dt);
    this.realmTrials.tick(dt);

    // 传送门检测
    this.portalCooldown -= dt;
    if (this.portalCooldown <= 0 && (isInPortal(this.world, this.player.pos) || isInEndPortal(this.world, this.player.pos))) {
      this.portalTimer += dt;
      if (this.portalTimer > 1.5) {
        this.portalTimer = 0;
        this.teleportDimension();
      }
    } else {
      this.portalTimer = 0;
    }

    this.frameStats.world = performance.now() - worldStart;
    const entitiesStart = performance.now();

    // 刷怪笼（10 Hz 节流）
    this.spawnerTimer -= dt;
    if (this.spawnerTimer <= 0) {
      this.spawnerTimer = 0.1;
      this.updateSpawners(0.1);
    }

    // 目标高亮（每帧只计算一次射线）
    this.currentTarget = this.getTarget();
    this.updateInteractionHint(this.currentTarget);
    if (this.currentTarget && BLOCKS[this.currentTarget.id]?.hardness !== Infinity) {
      this.highlight.visible = !document.body.classList.contains('hide-hud');
      this.highlight.position.set(this.currentTarget.x + 0.5, this.currentTarget.y + 0.5, this.currentTarget.z + 0.5);
    } else this.highlight.visible = false;

    // 挖掘
    this.updateBreaking(dt, this.currentTarget);
    // 连续放置
    if (this.mouseDown.right && this.placeCooldown <= 0 && !this.boat.riding &&
        !['fishing_rod', 'return_compass', 'field_bait', 'river_skiff'].includes(this.inventory.selectedStack?.key)) {
      this.useOnce(this.currentTarget);
    }

    // 掉落物
    const pickupCenter = this._pickupCenter.copy(this.player.pos).add(this._pickupOffset);
    for (const d of this.drops) {
      d.update(dt, this.player.pos);
      if (!d.dead && d.pos.distanceToSquared(pickupCenter) < 0.81) {
        const left = this.inventory.addStack(new ItemStack(d.key, d.count, d.durability, d.ench));
        if (left === 0) {
          d.dead = true;
          this.audio.pickup();
          this.ui.updateHotbar();
        } else d.count = left;
      }
    }
    this.drops = this.drops.filter((d) => {
      if (d.dead) { this.scene.remove(d.sprite); return false; }
      return true;
    });

    // 生物
    this.spawnMobs(dt);
    for (const mob of this.mobs) {
      if ((mob.tamed || mob.managed) && mob.pos.distanceToSquared(this.player.pos) > 82 ** 2) continue;
      if ((mob.tamed || mob.managed) && !this.world.getChunk(Math.floor(mob.pos.x) >> 4, Math.floor(mob.pos.z) >> 4)) continue;
      mob.update(dt, this.player, this.daynight.isDay,
        (dmg, name) => { this.player.damage(dmg, name); },
        (pos, r) => this.explode(pos, r),
        (from, to) => {
          const a = new Arrow(this.world, from, to);
          this.arrows.push(a);
          this.scene.add(a.mesh);
          this.audio.arrow();
        },
        (from, to) => {
          const f = new Fireball(this.world, from, to);
          this.fireballs.push(f);
          this.scene.add(f.mesh);
          this.audio.arrow();
        }, this.mobs,
        (from, to) => {
          const b = new DragonBreath(this.world, from, to);
          this.dragonBreaths.push(b);
          this.scene.add(b.mesh);
        });
    }
    this.breedTimer -= dt;
    if (this.breedTimer <= 0) {
      this.breedTimer = 0.5;
      this.handleBreeding();
    }
    for (const mob of this.mobs) {
      if (mob.dead) {
        this.journeyPlay.guardFelled(mob);
        this.realmTrials.defeated(mob);
        this.scene.remove(mob.group);
        disposeObject3D(mob.group);
        if (mob.def.hostile) this.achievements.unlock('kill_hostile');
        if (mob.def.fauna) this.fieldwork?.record('hunt', 1, mob.type);
        this.stats.record('mobKills');
        // 末影龙死亡：生成返回门与龙蛋
        if (mob.type === 'ender_dragon') {
          if (this.world.endBattle?.defeated) continue;
          this.world.endBattle = { defeated: true };
          buildEndReturnPortal(this.world);
          this.spawnDrop(0.5, PLATFORM_Y + 1, 0.5, 'dragon_egg', 1);
          this.achievements.unlock('slay_dragon');
          this.ui.toast('末影龙被击败了！', 5000);
          this.markSaveDirty();
        }
        // 史莱姆/岩浆怪分裂
        if (mob.def.hops && mob.size > 1) {
          for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
            const child = new Mob(this.world, mob.type, mob.pos.x + (Math.random() - 0.5), mob.pos.y, mob.pos.z + (Math.random() - 0.5), { size: mob.size - 1 });
            this.mobs.push(child);
            this.scene.add(child.group);
          }
        }
        for (const [key, min, max] of mob.def.drops) {
          const n = min + Math.floor(Math.random() * (max - min + 1));
          if (n > 0) this.spawnDrop(mob.pos.x, mob.pos.y + 0.5, mob.pos.z, key, n);
        }
      }
    }
    this.mobs = this.mobs.filter((m) => !m.dead);

    // 火球
    for (const f of this.fireballs) {
      f.update(dt, this.player, (pos, r) => this.explode(pos, r));
    }
    this.fireballs = this.fireballs.filter((f) => {
      if (f.dead) { this.scene.remove(f.mesh); disposeObject3D(f.mesh); return false; }
      return true;
    });

    // 龙息
    for (const b of this.dragonBreaths) {
      b.update(dt, this.player, (dmg) => this.player.damage(dmg, '龙息'));
    }
    this.dragonBreaths = this.dragonBreaths.filter((b) => {
      if (b.dead) { this.scene.remove(b.mesh); disposeObject3D(b.mesh); return false; }
      return true;
    });

    // 箭（传入生物列表以支持玩家箭命中实体）
    for (const a of this.arrows) {
      a.update(dt, this.player, (dmg) => this.player.damage(dmg, '箭'), this.mobs);
    }
    this.arrows = this.arrows.filter((a) => {
      if (a.dead) { this.scene.remove(a.mesh); disposeObject3D(a.mesh); return false; }
      return true;
    });

    // 粒子
    for (const p of this.particles) {
      p.life -= dt;
      const pos = p.points.geometry.attributes.position;
      const vels = p.vels;
      for (let i = 0; i < vels.length; i += 3) {
        vels[i + 1] -= 15 * dt;
        pos.array[i] += vels[i] * dt;
        pos.array[i + 1] += vels[i + 1] * dt;
        pos.array[i + 2] += vels[i + 2] * dt;
      }
      pos.needsUpdate = true;
    }
    this.particles = this.particles.filter((p) => {
      if (p.life <= 0) {
        this.scene.remove(p.points);
        if (this._particlePool.length < this._maxParticlePool) {
          p.points.geometry.deleteAttribute('position');
          p.points.geometry.deleteAttribute('color');
          this._particlePool.push(p);
        } else {
          p.points.geometry.dispose();
        }
        return false;
      }
      return true;
    });

    // 流体扩散（简化，每 2 秒一次）
    this.fluidTimer += dt;
    if (this.fluidTimer > 2) {
      this.fluidTimer = 0;
      this.spreadFluids();
    }

    // 作物生长 tick
    this.cropTickTimer += dt;
    if (this.cropTickTimer > 2) {
      this.cropTickTimer = 0;
      this.world.tickCrops(this.daynight.time * DAY_LENGTH, this.frontierSky?.kind === 'rain');
    }

    this.ui.updateStations(dt);

    // 自动保存
    if (this.inventory.dirty) { this.markSaveDirty(); this.inventory.dirty = false; }
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) {
      this.saveTimer = 30;
      if (this.saveDirty || this.lastSavedWorldTime !== this.daynight.time) {
        this.save().catch((e) => console.warn('save failed', e));
      }
    }

    // 新手引导与目标条（2Hz 节流）
    this._tutorialAcc += dt;
    if (this._tutorialAcc >= 0.5) {
      this._tutorialAcc = 0;
      if(!this.iceTrial.visible)this.tutorialUpdate(dt);
      this.updateObjectiveStrip();
    }

    // HUD（只在数值变化时重绘）
    if (this.player.health !== this._lastHealth || this.player.hunger !== this._lastHunger) {
      this.ui.updateBars(this.player.health, this.player.hunger);
      this._lastHealth = this.player.health;
      this._lastHunger = this.player.hunger;
    }

    this.frameStats.entities = performance.now() - entitiesStart;

    // 调试
    if (this.debugOn) {
      const p = this.player.pos;
      const fs = this.frameStats;
      this.ui.setDebug(
        `XYZ: ${p.x.toFixed(1)} / ${p.y.toFixed(1)} / ${p.z.toFixed(1)}\n` +
        `维度: ${this.dimManager.current === 'nether' ? '下界' : this.dimManager.current === 'end' ? '末地' : '主世界'} 区块: ${Math.floor(p.x / CHUNK_SIZE)}, ${Math.floor(p.z / CHUNK_SIZE)}\n` +
        `时间: ${(this.daynight.time % 1).toFixed(2)} ${this.daynight.isDay ? '(白天)' : '(夜晚)'}\n` +
        `生物: ${this.mobs.length} 掉落物: ${this.drops.length}\n` +
        `帧: ${fs.total.toFixed(1)} ms  世界: ${fs.world.toFixed(1)} ms  实体: ${fs.entities.toFixed(1)} ms  渲染: ${fs.render.toFixed(1)} ms\n` +
        `FPS: ${(1 / Math.max(elapsed, 0.001)).toFixed(0)} · ${this.graphics.preset} · ${this.renderer.domElement.width}×${this.renderer.domElement.height}`
      );
    }

    const renderStart = performance.now();
    const shake=this.iceTrial.cameraShake();
    if(shake){
      // Offset only the displayed view, never the aim or collision model.
      const rotation=this.camera.rotation;
      const x=rotation.x,z=rotation.z;
      rotation.x+=shake.pitch;
      rotation.z+=shake.roll;
      try { this.graphics.render(dt); }
      finally { rotation.x=x;rotation.z=z;this.camera.updateMatrixWorld(); }
    } else this.graphics.render(dt);
    this.frameStats.render = performance.now() - renderStart;
    this.frameStats.total = performance.now() - frameStart;
  }

  // ---------- 新手引导 ----------
  tutorialUpdate(dt) {
    const st = this._tutorialState;
    const inv = this.inventory;
    const ui = this.ui;

    const hadLog = inv.countOf('oak_log') > 0;
    if (!st.log && hadLog) {
      st.log = true;
      if (!this.tutorial.isTipSeen('log')) {
        ui.toast('提示：按 E 打开背包，把原木放进 2×2 合成格做出木板', 5000);
        this.tutorial.markTipSeen('log');
      }
    }

    const hadTable = inv.countOf('crafting_table') > 0;
    if (!st.table && hadTable) {
      st.table = true;
      if (!this.tutorial.isTipSeen('craftingTable')) {
        ui.toast('提示：右键放置工作台，再右键打开 3×3 合成界面', 5000);
        this.tutorial.markTipSeen('craftingTable');
      }
    }

    const hadStone = inv.countOf('cobblestone') > 0;
    if (!st.stone && hadStone) {
      st.stone = true;
      if (!this.tutorial.isTipSeen('stone')) {
        ui.toast('提示：用镐挖掘石头，制作石制工具', 5000);
        this.tutorial.markTipSeen('stone');
      }
    }

    const isNight = !this.daynight.isDay;
    if (!st.night && isNight) {
      st.night = true;
      if (!this.tutorial.isTipSeen('night')) {
        ui.toast('提示：夜晚怪物出没，快建起避难所或睡过夜晚', 6000);
        this.tutorial.markTipSeen('night');
      }
    }
  }

  updateObjectiveStrip() {
    const el = $('objective-strip');
    if (!this._tutorialState.welcomeDismissed || this.daynight.time >= 1.0) {
      el.style.display = 'none';
      return;
    }
    const inv = this.inventory;
    const has = (k) => inv.countOf(k) > 0;
    let text = '目标：找到一棵树并获取原木';
    if (has('oak_log')) text = '目标：把原木合成成木板';
    if (has('oak_planks')) text = '目标：合成一个工作台';
    if (has('crafting_table')) text = '目标：用工作台制作木镐';
    if (has('wooden_pickaxe')) text = '目标：挖石头获取圆石';
    if (has('cobblestone')) text = '目标：在天黑前建造避难所';
    el.textContent = text;
    el.style.display = 'block';
  }

  // 简化水流：水向下/水平扩散（限量）
  spreadFluids() {
    const p = this.player.pos;
    const R = 24;
    let updates = 0;
    const cx = Math.floor(p.x), cz = Math.floor(p.z);
    for (let x = cx - R; x <= cx + R && updates < 30; x += 3) {
      for (let z = cz - R; z <= cz + R && updates < 30; z += 3) {
        for (let y = SEA_LEVEL + 20; y > 1 && updates < 30; y--) {
          const id = this.world.getBlock(x, y, z);
          if (id !== B.water) continue;
          // 向下流
          if (this.world.getBlock(x, y - 1, z) === 0) {
            this.world.setBlock(x, y - 1, z, B.water);
            updates++;
          }
        }
      }
    }
  }
}

new Game();
