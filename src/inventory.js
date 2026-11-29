// 物品栏：36 格（27 主栏 + 9 快捷栏），物品堆叠
import { getDef } from './blocks.js';

export class ItemStack {
  constructor(key, count = 1, durability = 0, ench = []) {
    this.key = key;           // 方块名或物品名
    this.count = count;
    this.durability = durability; // 已损耗
    this.ench = ench;         // [{id, lvl}]
  }
  get def() { return getDef(this.key); }
  get maxStack() { return this.def?.stack ?? 64; }
  clone(count = this.count) { return new ItemStack(this.key, count, this.durability, [...this.ench]); }
  canMerge(other) {
    return this.key === other?.key && this.count < this.maxStack && this.durability === other.durability &&
      this.ench.length === other.ench.length && this.ench.every((entry, index) =>
        entry.id === other.ench[index].id && entry.lvl === other.ench[index].lvl);
  }
  serialize() { return { k: this.key, c: this.count, d: this.durability, e: this.ench }; }
  static deserialize(o) { return o ? new ItemStack(o.k, o.c, o.d, o.e || []) : null; }
}

export class Inventory {
  constructor() {
    this.slots = new Array(36).fill(null); // 0-8 快捷栏
    this.selected = 0;
    this.armor = [null, null, null, null]; // 头/胸/腿/脚
    this.dirty = false;
  }

  get selectedStack() { return this.slots[this.selected]; }

  // 盔甲槽索引映射
  static ARMOR_SLOT = { helmet: 0, chestplate: 1, leggings: 2, boots: 3 };

  equipArmor(stack) {
    const type = stack?.def?.armorType;
    if (!type) return null;
    const idx = Inventory.ARMOR_SLOT[type];
    if (idx === undefined) return null;
    const old = this.armor[idx];
    this.armor[idx] = stack.clone(1);
    this.dirty = true;
    return old;
  }

  getArmorDefense() {
    let def = 0;
    for (const s of this.armor) {
      if (s) def += s.def?.defense || 0;
    }
    return def;
  }

  // 添加物品，返回剩余未放下的数量
  add(key, count = 1) {
    return this.addStack(new ItemStack(key, count));
  }

  addStack(stack) {
    const { key, durability, ench, maxStack } = stack;
    let count = stack.count;
    if (!stack.def) return count;
    // 先填充已有堆
    for (let i = 0; i < 36 && count > 0; i++) {
      const s = this.slots[i];
      if (s?.canMerge(stack)) {
        const take = Math.min(count, s.maxStack - s.count);
        s.count += take; count -= take;
      }
    }
    // 再占空位
    for (let i = 0; i < 36 && count > 0; i++) {
      if (!this.slots[i]) {
        const take = Math.min(count, maxStack);
        this.slots[i] = new ItemStack(key, take, durability, [...ench]);
        count -= take;
      }
    }
    this.dirty = true;
    return count;
  }

  // 从任意格子扣除指定数量，返回实际扣除数量
  remove(key, count = 1) {
    let removed = 0;
    for (let i = 0; i < 36 && count > 0; i++) {
      const s = this.slots[i];
      if (s && s.key === key && s.durability === 0) {
        const take = Math.min(count, s.count);
        s.count -= take;
        count -= take;
        removed += take;
        if (s.count <= 0) this.slots[i] = null;
      }
    }
    this.dirty = true;
    return removed;
  }

  removeSelected(n = 1) {
    const s = this.slots[this.selected];
    if (!s) return;
    s.count -= n;
    if (s.count <= 0) this.slots[this.selected] = null;
    this.dirty = true;
  }

  // 消耗工具耐久，返回是否损坏
  damageSelectedTool() {
    const s = this.slots[this.selected];
    if (!s || !s.def?.durability) return false;
    s.durability++;
    if (s.durability >= s.def.durability) {
      this.slots[this.selected] = null;
      this.dirty = true;
      return true;
    }
    this.dirty = true;
    return false;
  }

  countOf(key) {
    let n = 0;
    for (const s of this.slots) if (s && s.key === key) n += s.count;
    return n;
  }

  serialize() {
    return {
      slots: this.slots.map((s) => (s ? s.serialize() : null)),
      selected: this.selected,
      armor: this.armor.map((s) => (s ? s.serialize() : null)),
    };
  }

  deserialize(o) {
    this.slots = Array.from({ length: 36 }, (_, i) => ItemStack.deserialize(o?.slots?.[i]));
    this.selected = Number.isInteger(o?.selected) && o.selected >= 0 && o.selected < 9 ? o.selected : 0;
    this.armor = Array.from({ length: 4 }, (_, i) => ItemStack.deserialize(o?.armor?.[i]));
    this.dirty = false;
  }
}
