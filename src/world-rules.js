export const WORLD_RULES = {
  building: { name: '建造', summary: '死亡保留物品 · 矿物产量翻倍 · 自建补给营地项目', keepInventory: true, hostileLimit: 0, wildlifeLimit: 0, sprintCost: Infinity, resources: 2, campProject: true },
  survival: { name: '生存', summary: '死亡掉落物品 · 夜间常规敌袭 · 标准补给', keepInventory: false, hostileLimit: 7, wildlifeLimit: 6, sprintCost: 4, resources: 1 },
  expedition: { name: '远行', summary: '夜间敌袭更强 · 重货增加余力消耗 · 已开通驿站可休整', keepInventory: false, hostileLimit: 11, wildlifeLimit: 8, sprintCost: 2.7, resources: 1, cargo: true },
};

export const worldMode = (name) => Object.hasOwn(WORLD_RULES, name) ? name : 'survival';

export function travelLoad(inventory, rules) {
  if (!rules.cargo) return 0;
  return inventory.slots.reduce((sum, stack) => sum + (stack?.def?.solid || /(_ore|_ingot)$/.test(stack?.key ?? '') ? stack.count : 0), 0);
}

export const loadRate = (cargo) => 1 + Math.min(0.65, Math.max(0, cargo - 64) / 256);
