// 新手引导状态管理（基于 localStorage，headless 自动跳过）
export class Tutorial {
  static KEYS = {
    welcome: 'myworld_tutorial_welcome',
    log: 'myworld_tip_log',
    craftingTable: 'myworld_tip_crafting_table',
    stone: 'myworld_tip_stone',
    night: 'myworld_tip_night',
  };

  inHeadless() {
    return typeof navigator !== 'undefined' && !!navigator.webdriver;
  }

  isWelcomeSeen() {
    if (this.inHeadless()) return true;
    return localStorage.getItem(Tutorial.KEYS.welcome) === '1';
  }

  markWelcomeSeen() {
    localStorage.setItem(Tutorial.KEYS.welcome, '1');
  }

  isTipSeen(key) {
    if (this.inHeadless()) return true;
    return localStorage.getItem(`myworld_tip_${key}`) === '1';
  }

  markTipSeen(key) {
    localStorage.setItem(`myworld_tip_${key}`, '1');
  }

  reset() {
    Object.values(Tutorial.KEYS).forEach((k) => localStorage.removeItem(k));
  }
}
