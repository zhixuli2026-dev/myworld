// 酿造配方与逻辑
// 输入：水瓶 + 材料 → 输出药水
export const BREW_RECIPES = {
  'water_bottle+sugar': 'potion_speed',
  'water_bottle+ghast_tear': 'potion_regeneration',
  'water_bottle+blaze_powder': 'potion_strength',
  'water_bottle+spider_eye': 'potion_instant_health',
};

export const BREW_FUEL = 'blaze_powder';
export const BREW_FUEL_TIME = 20; // 秒
export const BREW_TIME = 10; // 秒

export function getBrewOutput(inputKey, ingredientKey) {
  return BREW_RECIPES[`${inputKey}+${ingredientKey}`] || null;
}
