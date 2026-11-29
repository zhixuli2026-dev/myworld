// 昼夜循环：天空颜色渐变、太阳/月亮、光照强度
import * as THREE from 'three';

export const DAY_LENGTH = 600; // 一整天 10 分钟（现实秒）

export class DayNight {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.time = 0.3; // 0-1，0.25=清晨 0.5=正午 0.75=黄昏 1.0/0=午夜
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(this.sun, this.ambient);

    // 太阳和月亮（简单球体，跟随玩家高空）
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(6, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffee88, fog: false })
    );
    this.moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(4.5, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xdde4f0, fog: false })
    );
    scene.add(this.sunMesh, this.moonMesh);

    this.skyDay = new THREE.Color(0x87ceeb);
    this.skyNight = new THREE.Color(0x0a0a1a);
    this.skyDusk = new THREE.Color(0xff8844);
    this.skyColor = new THREE.Color();
    this.fog = new THREE.Fog(0x87ceeb, 60, 140);
    scene.fog = this.fog;
  }

  get isDay() {
    const t = this.time % 1;
    return t > 0.23 && t < 0.77;
  }

  // 光照强度 0.05 - 1
  get lightLevel() {
    const t = this.time % 1;
    // 0.25 日出 0.75 日落
    const dayness = Math.max(0, Math.sin((t - 0.25) * Math.PI * 2) * 0.5 + 0.5);
    // 平滑过渡
    return 0.06 + 0.94 * Math.min(1, dayness * 1.4);
  }

  update(dt, playerPos) {
    this.time += dt / DAY_LENGTH;
    const t = this.time % 1;
    const angle = (t - 0.25) * Math.PI * 2;
    const elevation = Math.sin(angle); // 太阳高度角 -1..1

    // 天空颜色：白天↔黑夜按太阳高度，黄昏色只出现在日出落附近
    const light = this.lightLevel;
    const dayF = Math.max(0, Math.min(1, (elevation + 0.08) * 4)); // -0.08..0.17 过渡
    const duskF = Math.max(0, 1 - Math.abs(elevation) * 5) * (elevation > -0.15 ? 1 : 0.3);
    this.skyColor.lerpColors(this.skyNight, this.skyDay, dayF);
    if (duskF > 0) {
      this._dusk = this._dusk || new THREE.Color();
      this._dusk.copy(this.skyColor).lerp(this.skyDusk, Math.min(0.75, duskF * 0.9));
      this.skyColor.copy(this._dusk);
    }
    this.scene.background = this.skyColor;
    this.fog.color.copy(this.skyColor);
    this.world.setSkyLight(0.12 + light * 0.88, this.skyColor);

    // 太阳/月亮位置
    const r = 120;
    this.sunMesh.position.set(
      playerPos.x + Math.cos(angle) * r,
      Math.sin(angle) * r,
      playerPos.z
    );
    this.moonMesh.position.set(
      playerPos.x - Math.cos(angle) * r,
      -Math.sin(angle) * r,
      playerPos.z
    );
    this.sun.position.set(Math.cos(angle), Math.sin(angle), 0.3).normalize();
    this.sun.intensity = 0.3 + light * 0.8;
    this.ambient.intensity = 0.25 + light * 0.5;

    // 雾随时间调整
    this.fog.near = 50 + light * 20;
    this.fog.far = 110 + light * 50;
  }
}
