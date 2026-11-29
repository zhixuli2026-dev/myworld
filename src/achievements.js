// 成就系统：跨存档持久化的解锁与计数管理
const STORAGE_KEY = 'myworld_achievements';

export const ACHIEVEMENTS = [
  { id: 'first_craft', name: '木匠学徒', desc: '合成一个工作台', icon: 'crafting_table' },
  { id: 'first_smelt', name: '熔炉专家', desc: '用熔炉冶炼出第一个物品', icon: 'furnace' },
  { id: 'mine_stone', name: '石器时代', desc: '挖到圆石', icon: 'cobblestone' },
  { id: 'mine_diamond', name: '闪闪发光', desc: '挖到钻石矿', icon: 'diamond_ore' },
  { id: 'place_bed', name: '温馨小窝', desc: '放置一张床', icon: 'bed' },
  { id: 'sleep', name: '早睡早起', desc: '睡过一晚', icon: 'bed' },
  { id: 'enter_nether', name: '地狱行者', desc: '进入下界', icon: 'portal' },
  { id: 'return_overworld', name: '平安归来', desc: '从下界返回主世界', icon: 'grass' },
  { id: 'milk_cow', name: '牧场主', desc: '挤一桶牛奶', icon: 'milk_bucket' },
  { id: 'shear_sheep', name: '理发师', desc: '剪羊毛', icon: 'wool_item' },
  { id: 'breed_animal', name: '动物之友', desc: '繁殖一只动物', icon: 'wheat' },
  { id: 'tame_wolf', name: '最佳伙伴', desc: '驯服一匹狼', icon: 'bone' },
  { id: 'kill_hostile', name: '怪物猎人', desc: '击杀一只敌对生物', icon: 'zombie_head' },
  { id: 'die', name: '第一次', desc: '在游戏中死亡', icon: 'skull' },
  { id: 'full_iron', name: '全副武装', desc: '装备全套铁甲', icon: 'iron_chestplate' },
  { id: 'eat_cooked', name: '美食家', desc: '吃一份熟食', icon: 'cooked_chicken' },
  { id: 'harvest_crop', name: '丰收', desc: '收获一次作物', icon: 'wheat' },
  { id: 'place_torch', name: '点亮黑暗', desc: '放置一根火把', icon: 'torch' },
  { id: 'ignite_portal', name: '维度之门', desc: '点燃一座下界传送门', icon: 'flint_and_steel' },
  { id: 'enter_end', name: '末地行者', desc: '进入末地', icon: 'end_portal' },
  { id: 'slay_dragon', name: '屠龙者', desc: '击败末影龙', icon: 'dragon_egg' },
  { id: 'brew_potion', name: '炼金术士', desc: '酿造一瓶药水', icon: 'potion_speed' },
  { id: 'enchant_item', name: '附魔师', desc: '给物品附魔', icon: 'enchanting_table' },
  { id: 'eat_chorus_fruit', name: '折跃滋味', desc: '食用 chorus fruit', icon: 'chorus_fruit' },
];

export class Achievements {
  constructor(opts = {}) {
    this.onUnlock = opts.onUnlock || null;
    this.unlocked = new Set();
    this.counters = {};
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        this.unlocked = new Set(data.unlocked || []);
        this.counters = data.counters || {};
      }
    } catch (e) {
      console.warn('成就加载失败', e);
      this.unlocked = new Set();
      this.counters = {};
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        unlocked: [...this.unlocked],
        counters: this.counters,
      }));
    } catch (e) {
      console.warn('成就保存失败', e);
    }
  }

  isUnlocked(id) {
    return this.unlocked.has(id);
  }

  progress() {
    return { unlocked: this.unlocked.size, total: ACHIEVEMENTS.length };
  }

  unlock(id) {
    if (this.unlocked.has(id)) return false;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return false;
    this.unlocked.add(id);
    this.save();
    if (this.onUnlock) {
      try { this.onUnlock(def); } catch (e) { console.warn('成就解锁回调失败', e); }
    }
    this.dispatch(id, def.name);
    return true;
  }

  increment(key, n = 1) {
    this.counters[key] = (this.counters[key] || 0) + n;
    this.save();
  }

  getCounter(key) {
    return this.counters[key] || 0;
  }

  dispatch(id, name) {
    try {
      document.dispatchEvent(new CustomEvent('achievement-unlock', { detail: { id, name } }));
    } catch (e) { /* ignore */ }
  }
}

export function resetAchievements() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
}
