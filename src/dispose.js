// Three.js 对象释放助手
// 注意：对共享材质/纹理的对象（粒子、区块 mesh）应跳过 material 释放，只释放 geometry。
export function disposeObject3D(obj, options = {}) {
  if (!obj) return;
  const skipMaterial = options.skipMaterial === true;
  obj.traverse?.((o) => {
    if (o.geometry) {
      o.geometry.dispose();
      o.geometry = null;
    }
    if (skipMaterial) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.map) { m.map.dispose(); m.map = null; }
      m.dispose();
      o.material = null;
    }
  });
}
