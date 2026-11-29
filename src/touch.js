// 移动端触控输入层：虚拟摇杆、视角拖拽、动作按钮、快捷栏切换
export class TouchInput {
  constructor(game) {
    this.game = game;
    this.layer = document.getElementById('touch-layer');
    this.joystickZone = document.getElementById('touch-joystick-zone');
    this.lookZone = document.getElementById('touch-look-zone');
    this.knob = document.getElementById('touch-joystick-knob');

    this.sensitivity = 1.0;
    this.buttonScale = 1.0;
    this.enabledMode = 'auto'; // 'auto' | 'on' | 'off'

    this.joystickTouch = null;
    this.joystickOrigin = { x: 0, y: 0 };
    this.joystickVector = { x: 0, y: 0 };
    this.lookTouch = null;
    this.lastLook = { x: 0, y: 0 };

    this.maxRadius = 56;
    this.deadZone = 0.18;

    this.bindEvents();
  }

  detectTouch() {
    if (this.enabledMode === 'on') return true;
    if (this.enabledMode === 'off') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia?.('(pointer: coarse)').matches
    );
  }

  get active() { return this.detectTouch(); }

  setEnabled(mode) {
    this.enabledMode = mode;
    if (this.game.running) {
      this.active ? this.show() : this.hide();
    }
  }

  setSensitivity(v) { this.sensitivity = v; }
  setButtonScale(v) {
    this.buttonScale = v;
    this.layer.style.setProperty('--touch-scale', v);
    for (const btn of this.layer.querySelectorAll('.touch-btn')) {
      btn.style.transform = `scale(${v})`;
    }
  }

  show() {
    if (!this.active || this.game.ui?.hasOpenPanel() || this.game.player?.dead) return;
    this.layer.style.display = 'block';
  }

  hide() {
    this.layer.style.display = 'none';
    this.resetTouches();
  }

  resetTouches() {
    this.joystickTouch = null;
    this.lookTouch = null;
    this.knob.style.display = 'none';
    this.clearMovement();
    if (!this.game.player) return;
    this.game.player.keys.Space = false;
    this.game.player.keys.ControlLeft = false;
    document.getElementById('touch-sneak').setAttribute('aria-pressed', 'false');
    this.game.mouseDown.left = this.game.mouseDown.right = false;
  }

  onResize() {
    // 摇杆原点会在下一次 touchstart 重新计算
  }

  bindEvents() {
    // 摇杆区
    this.joystickZone.addEventListener('touchstart', (e) => this.onJoystickStart(e), { passive: false });
    this.joystickZone.addEventListener('touchmove', (e) => this.onJoystickMove(e), { passive: false });
    this.joystickZone.addEventListener('touchend', (e) => this.onJoystickEnd(e), { passive: false });
    this.joystickZone.addEventListener('touchcancel', (e) => this.onJoystickEnd(e), { passive: false });

    // 视角区
    this.lookZone.addEventListener('touchstart', (e) => this.onLookStart(e), { passive: false });
    this.lookZone.addEventListener('touchmove', (e) => this.onLookMove(e), { passive: false });
    this.lookZone.addEventListener('touchend', (e) => this.onLookEnd(e), { passive: false });
    this.lookZone.addEventListener('touchcancel', (e) => this.onLookEnd(e), { passive: false });

    // 动作按钮
    const attack = document.getElementById('touch-attack');
    const use = document.getElementById('touch-use');
    const jump = document.getElementById('touch-jump');
    const prev = document.getElementById('touch-prev');
    const next = document.getElementById('touch-next');

    this.bindAction(attack, 'left');
    this.bindAction(use, 'right');

    jump.addEventListener('touchstart', (e) => { e.preventDefault(); this.game.player.keys['Space'] = true; });
    const endJump = (e) => { e.preventDefault(); this.game.player.keys.Space = false; };
    jump.addEventListener('touchend', endJump);
    jump.addEventListener('touchcancel', endJump);

    prev.addEventListener('touchstart', (e) => { e.preventDefault(); this.shiftHotbar(-1); });
    next.addEventListener('touchstart', (e) => { e.preventDefault(); this.shiftHotbar(1); });

    const inventory = document.getElementById('touch-inventory');
    inventory.addEventListener('touchstart', (e) => { e.preventDefault(); this.game.ui.open('inventory'); });
    const sneak = document.getElementById('touch-sneak');
    sneak.addEventListener('click', () => {
      const keys = this.game.player?.keys;
      if (!keys) return;
      keys.ControlLeft = !keys.ControlLeft;
      sneak.setAttribute('aria-pressed', String(keys.ControlLeft));
    });

    // 阻止触控层上的默认行为（避免双指缩放、长按菜单）
    this.layer.addEventListener('contextmenu', (e) => e.preventDefault());
    this.layer.addEventListener('touchmove', (e) => { if (e.target === this.layer) e.preventDefault(); }, { passive: false });
  }

  bindAction(el, button) {
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.game.mouseDown[button] = true;
      if (button === 'left') this.game.attackOnce();
      if (button === 'right') this.game.useOnce();
    });
    const endAction = (e) => {
      e.preventDefault();
      this.game.mouseDown[button] = false;
      if (button === 'left') {
        this.game.breakProgress = 0;
        this.game.crackMesh.visible = false;
      }
    };
    el.addEventListener('touchend', endAction);
    el.addEventListener('touchcancel', endAction);
  }

  shiftHotbar(dir) {
    const inv = this.game.inventory;
    inv.selected = (inv.selected + dir + 9) % 9;
    this.game.ui.updateHotbar();
    this.game.audio?.click();
  }

  onJoystickStart(e) {
    if (this.joystickTouch !== null) return;
    const t = e.changedTouches[0];
    this.joystickTouch = t.identifier;
    this.joystickOrigin = { x: t.clientX, y: t.clientY };
    this.knob.style.display = 'block';
    this.knob.style.left = t.clientX + 'px';
    this.knob.style.top = t.clientY + 'px';
    this.updateJoystick(t.clientX, t.clientY);
    e.preventDefault();
  }

  onJoystickMove(e) {
    if (this.joystickTouch === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === this.joystickTouch) {
        this.updateJoystick(t.clientX, t.clientY);
        e.preventDefault();
        break;
      }
    }
  }

  onJoystickEnd(e) {
    if (this.joystickTouch === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === this.joystickTouch) {
        this.joystickTouch = null;
        this.knob.style.display = 'none';
        this.clearMovement();
        e.preventDefault();
        break;
      }
    }
  }

  updateJoystick(x, y) {
    let dx = x - this.joystickOrigin.x;
    let dy = y - this.joystickOrigin.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = this.joystickOrigin.x + Math.cos(angle) * clamped;
    const ky = this.joystickOrigin.y + Math.sin(angle) * clamped;
    this.knob.style.left = kx + 'px';
    this.knob.style.top = ky + 'px';

    this.joystickVector.x = dist > 0 ? (dx / dist) * (clamped / this.maxRadius) : 0;
    this.joystickVector.y = dist > 0 ? (dy / dist) * (clamped / this.maxRadius) : 0;

    this.applyMovement();
  }

  applyMovement() {
    const v = this.joystickVector;
    const player = this.game.player;
    if (!player) return;
    const fwd = -v.y; // 上推摇杆 = 前进
    const strafe = v.x;
    player.keys['KeyW'] = fwd > this.deadZone;
    player.keys['KeyS'] = -fwd > this.deadZone;
    player.keys['KeyA'] = -strafe > this.deadZone;
    player.keys['KeyD'] = strafe > this.deadZone;
  }

  clearMovement() {
    const player = this.game.player;
    if (!player) return;
    player.keys['KeyW'] = false;
    player.keys['KeyS'] = false;
    player.keys['KeyA'] = false;
    player.keys['KeyD'] = false;
    this.joystickVector.x = 0;
    this.joystickVector.y = 0;
  }

  onLookStart(e) {
    if (this.lookTouch !== null) return;
    const t = e.changedTouches[0];
    this.lookTouch = t.identifier;
    this.lastLook = { x: t.clientX, y: t.clientY };
    e.preventDefault();
  }

  onLookMove(e) {
    if (this.lookTouch === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === this.lookTouch) {
        const dx = t.clientX - this.lastLook.x;
        const dy = t.clientY - this.lastLook.y;
        this.lastLook = { x: t.clientX, y: t.clientY };
        this.game.player.look(dx * 0.8 * this.sensitivity, dy * 0.8 * this.sensitivity);
        e.preventDefault();
        break;
      }
    }
  }

  onLookEnd(e) {
    if (this.lookTouch === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === this.lookTouch) {
        this.lookTouch = null;
        e.preventDefault();
        break;
      }
    }
  }
}
