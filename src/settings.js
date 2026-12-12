// 玩家设置：渲染距离、灵敏度、音量、FOV、调试信息、全屏等
// 持久化到 localStorage，进入游戏时自动应用

const SETTINGS_KEY = 'myworld_settings';

export const DEFAULT_SETTINGS = {
  renderDistance: 6,
  renderScale: 1,
  graphics: 'auto',
  exposure: 1,
  sensitivity: 1.0,
  masterVolume: 1.0,
  fov: 70,
  showDebug: false,
  fullscreen: false,
  touchEnabled: 'auto',
  touchSensitivity: 1.0,
  touchButtonSize: 1.0,
};

export class Settings {
  constructor(game) {
    this.game = game;
    this.values = { ...DEFAULT_SETTINGS };
  }

  load() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.values = { ...DEFAULT_SETTINGS, ...parsed };
        if (!Number.isFinite(this.values.exposure) || this.values.exposure < .6 || this.values.exposure > 1.6) {
          this.values.exposure = DEFAULT_SETTINGS.exposure;
        }
        if (!['auto','performance','balanced','ultra','cinematic'].includes(this.values.graphics)) this.values.graphics = 'auto';
      }
    } catch (e) {
      console.warn('settings load failed', e);
    }
  }

  save() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.values));
    } catch (e) {
      console.warn('settings save failed', e);
    }
  }

  get(key) { return this.values[key]; }

  set(key, value) {
    this.values[key] = value;
    this.save();
  }

  // 把当前设置同步到运行时对象
  apply(game = this.game) {
    if (!game) return;

    if (game.dimManager?.world) {
      game.dimManager.world.renderDistance = this.values.renderDistance;
    }
    game.graphics?.setProfile(this.values.graphics);
    if (game.renderer) {
      const cap = game.touch?.active ? 1.5 : 2;
      const scale = [0.6, 0.8, 1].includes(this.values.renderScale) ? this.values.renderScale : 1;
      const ratio = Math.min(devicePixelRatio, cap) * scale;
      if (game.renderer.getPixelRatio() !== ratio) {
        game.renderer.setPixelRatio(ratio);
      }
    }

    if (game.player) {
      game.player.sensitivity = this.values.sensitivity;
      game.player.baseFov = this.values.fov;
    }

    if (game.audio) {
      game.audio.setMasterVolume(this.values.masterVolume);
    }

    if (game.camera) {
      game.camera.fov = this.values.fov;
      game.camera.updateProjectionMatrix();
      if (game.running && (game.paused || game.controlsPaused)) game.graphics?.render();
    }

    if (game.ui) {
      const debugEl = document.getElementById('debug');
      if (debugEl) debugEl.style.display = this.values.showDebug ? 'block' : 'none';
    }
    if (game.touch) {
      game.touch.setEnabled(this.values.touchEnabled);
      game.touch.setSensitivity(this.values.touchSensitivity);
      game.touch.setButtonScale(this.values.touchButtonSize);
    }
  }

  reset() {
    this.values = { ...DEFAULT_SETTINGS };
    this.save();
    this.apply();
  }
}
