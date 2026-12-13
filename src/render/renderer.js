import * as THREE from 'three';
import { atlas } from '../world/mesher.js';
import { SHADOW_LAYER, WATER_LAYER } from './layers.js';
import { env, updateEnvironment } from './environment.js';
import { casterMaterial } from './terrain.js';
import { waterInputs, openWater } from './water.js';
import { Horizon } from './horizon.js';
import { makeSky } from './sky.js';
import { Display } from './display.js';
import { updateMeadow } from './meadow.js';
import { makeMotes } from './motes.js';
import { iceUniforms } from './ice.js';

const profiles = {
  performance: { quality: 0, shadows: 0, reflection: 0 },
  balanced:    { quality: 1, shadows: 1024, reflection: 0 },
  ultra:       { quality: 2, shadows: 2048, reflection: 0.55 },
  cinematic:   { quality: 3, shadows: 4096, reflection: 1 },
};

function depthTexture(size, compare = false) {
  const tex = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  if (compare) {
    tex.compareFunction = THREE.LessEqualCompare;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
  }
  return tex;
}

export class WorldRenderer {
  constructor(game) {
    this.game = game;
    this.renderer = game.renderer;
    this.hdr = this.renderer.extensions.has('EXT_color_buffer_float');
    const target = options => new THREE.WebGLRenderTarget(1, 1, {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, ...options,
    });
    this.opaque = target({depthTexture:depthTexture(1)});
    this.liquid = target({depthTexture:depthTexture(1)});
    this.mirror = target();
    this.bright = target({depthBuffer:false});
    this.blur = target({depthBuffer:false});
    this.depth = new THREE.WebGLRenderTarget(1, 1, {depthTexture:depthTexture(1,true)});
    this.lightCamera = new THREE.OrthographicCamera(-44,44,44,-44,.1,256);
    this.lightCamera.layers.set(SHADOW_LAYER);
    this.caster = casterMaterial(atlas);
    this.reflected = new THREE.PerspectiveCamera();
    this.flip = new THREE.Matrix4().makeScale(1,-1,1);
    this.display = new Display(this.renderer);
    this.sky = makeSky();
    this.horizon = new Horizon(game.scene);
    this.sea = openWater();
    this.motes=makeMotes();
    game.scene.add(this.motes);
    game.scene.add(this.sea);
    game.scene.add(this.sky);
    this.lightFocus = new THREE.Vector3();
    this.size = new THREE.Vector2();
    this.pv = new THREE.Matrix4();
    this.frustum = new THREE.Frustum();
    this.setProfile('auto');
  }

  setProfile(choice) {
    const mobile = this.game.touch?.active || matchMedia('(pointer: coarse)').matches;
    const gl = this.renderer.getContext();
    const canMax = this.hdr && this.renderer.capabilities.maxTextureSize >= 4096 &&
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) >= 4096;
    const preferred = mobile || !this.hdr ? 'performance' : canMax ? 'cinematic' : 'ultra';
    this.preset = Object.hasOwn(profiles,choice) ? choice : preferred;
    if (this.preset === 'cinematic' && !canMax) this.preset = 'ultra';
    this.profile = profiles[this.preset];
    env.quality.value = this.profile.quality;
  }

  shadowPass(scene, camera) {
    const size = env.sunFade.value > .005 ? this.profile.shadows : 0;
    env.shadowSize.value = size;
    // Even with shadows off, WebGL requires a valid compare sampler binding.
    this.depth.setSize(size || 1,size || 1);
    env.sunDepth.value = this.depth.depthTexture;
    if (!size) {
      this.renderer.initRenderTarget(this.depth);
      return;
    }
    const sun = this.lightCamera;
    const center = this.lightFocus.copy(camera.position);
    const spacing = 88 / size;
    sun.position.copy(center).addScaledVector(env.sunDir.value,128);
    sun.lookAt(center);
    sun.updateMatrixWorld();
    // Snap the light's projection to its texel grid to stabilize moving-camera shadows.
    const e = sun.matrixWorldInverse.elements;
    const x = Math.round(e[12]/spacing)*spacing-e[12], y = Math.round(e[13]/spacing)*spacing-e[13];
    sun.projectionMatrix.elements[12] = x/44;
    sun.projectionMatrix.elements[13] = y/44;
    env.shadowVP.value.multiplyMatrices(sun.projectionMatrix,sun.matrixWorldInverse);
    const previous = scene.overrideMaterial;
    scene.overrideMaterial = this.caster;
    this.renderer.setRenderTarget(this.depth);
    try { this.renderer.render(scene, sun); }
    finally { scene.overrideMaterial = previous; }
  }

  reflectionPass(scene, camera, w, h) {
    const ratio = this.profile.reflection;
    const above = camera.position.y > env.seaHeight.value;
    waterInputs.hasMirror.value = Boolean(ratio && above && !env.realm.value && !env.submerged.value);
    if (!waterInputs.hasMirror.value) {
      this.mirror.setSize(1,1);
      return;
    }
    this.mirror.setSize(Math.ceil(w*ratio),Math.ceil(h*ratio));
    const cam = this.reflected;
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // Leave a border for normal-based distortion at the edge of the screen.
    cam.projectionMatrix.elements[0]*=.93;
    cam.projectionMatrix.elements[5]*=.93;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.matrixAutoUpdate = false;
    cam.matrix.copy(this.flip).multiply(camera.matrixWorld).multiply(this.flip);
    cam.matrix.elements[13] += (env.polar.value>.95 ? 63 : env.seaHeight.value)*2;
    cam.matrixWorldNeedsUpdate = true;
    this.renderer.setRenderTarget(this.mirror);
    env.reflecting.value = true;
    try { this.renderer.render(scene,cam); }
    finally { env.reflecting.value = false; }
  }

  render(dt = 0, view = this.game) {
    const {scene, camera, world, settings} = view;
    const r = this.renderer;
    updateEnvironment(view, dt, !!view.cameraFluid);
    const underwater=env.submerged.value && !env.realm.value && scene.fog.color.b>scene.fog.color.r;
    this.sky.visible = !env.submerged.value || (underwater && this.profile.quality>=2);
    if(underwater) this.sky.material.uniforms.waterHaze.value.copy(scene.fog.color);
    this.horizon.update(world,camera.position);
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    this.sea.visible = this.profile.quality>0 && !env.realm.value && !env.submerged.value &&
      world.gen.localDecorations && camera.position.y>env.seaHeight.value;
    this.sea.material = world.matFluid;
    this.sea.position.set(camera.position.x,env.seaHeight.value-.012,camera.position.z);
    waterInputs.seaStart.value = world.renderDistance*13;
    let fluids = this.sea.visible;
    for (const chunk of world.chunks.values()) {
      if (chunk.meshGrass) {
        const d2 = (chunk.cx*16+8-camera.position.x)**2 + (chunk.cz*16+8-camera.position.z)**2;
        updateMeadow(chunk.meshGrass,d2,env.realm.value || env.submerged.value ? 0 : this.profile.quality);
      }
      if (!fluids && chunk.meshFluid && this.frustum.intersectsObject(chunk.meshFluid)) fluids=true;
    }
    const {x:w,y:h} = r.getDrawingBufferSize(this.size);
    if (w<=0 || h<=0) return;
    this.motes.visible=this.profile.quality===3 && (underwater || (env.realm.value!==0 && !env.submerged.value));
    this.motes.material.uniforms.pixelHeight.value=h;
    this.opaque.setSize(w,h);
    this.liquid.setSize(fluids?w:1,fluids?h:1);
    const glow = this.profile.quality>0;
    this.bright.setSize(glow?Math.ceil(w/4):1,glow?Math.ceil(h/4):1);
    this.blur.setSize(this.bright.width,this.bright.height);
    this.shadowPass(scene,camera);
    iceUniforms.iceMirror.value=null;
    iceUniforms.lakeReflection.value=false;
    if (fluids) this.reflectionPass(scene,camera,w,h);
    else {
      this.mirror.setSize(1,1);
      waterInputs.hasMirror.value=false;
    }
    if(waterInputs.hasMirror.value && env.polar.value>.95) {
      iceUniforms.iceView.value.set(w,h);
      iceUniforms.iceMirror.value=this.mirror.texture;
      iceUniforms.lakeReflection.value=true;
    }
    r.setRenderTarget(this.opaque);
    r.render(scene,camera);
    if (fluids) {
      // Keep the opaque scene and its depth immutable for refraction. The second
      // target has independent depth so intersecting fluid faces resolve correctly.
      this.display.draw(this.display.copy,this.opaque,this.liquid);
      waterInputs.opaque.value = this.opaque.texture;
      waterInputs.terrainDepth.value = this.opaque.depthTexture;
      waterInputs.mirror.value = waterInputs.hasMirror.value ? this.mirror.texture : null;
      waterInputs.clipping.value.set(camera.near,camera.far);
      waterInputs.viewport.value.set(w,h);
      const projection=camera.projectionMatrix.elements;
      waterInputs.inverseFocal.value.set(1/projection[0],1/projection[5]);
      const mask=camera.layers.mask, bg=scene.background;
      camera.layers.set(WATER_LAYER);
      scene.background=null;
      r.autoClear=false;
      try { r.render(scene,camera); }
      finally {
        r.autoClear=true;
        scene.background=bg;
        camera.layers.mask=mask;
      }
    }
    this.display.finish(fluids?this.liquid:this.opaque,this.opaque.depthTexture,
      this.bright,this.blur,camera,settings.get('exposure'));
  }
}
