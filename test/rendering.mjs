// Run after npm run build. TEST_VIEWPORT=3440x1440 selects an ultrawide benchmark.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { launchBrowser, collectPageErrors } from './e2e-helper.mjs';

const server=await preview({preview:{host:'127.0.0.1',port:0},logLevel:'silent'});
const {browser,page}=await launchBrowser();
try {
  const errors=collectPageErrors(page);
  const warnings=[];
  page.on('console',message=>{
    if(/WebGL.*(ERROR|INVALID|Warning)|Shader Error|gradient instruction/i.test(message.text())) warnings.push(message.text());
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/?seed=22',{waitUntil:'networkidle'});
  const before=await page.evaluate(()=>JSON.stringify(localStorage));
  await page.locator('#btn-lookout').click();
  await page.waitForFunction(()=>window.__game.graphics.sea.material?.uniforms.detailed.value &&
    window.__game.graphics.sky.material.uniforms.skyReady.value && document.getElementById('lookout-load').hidden);
  await page.waitForTimeout(2500);
  const measure=async()=>page.evaluate(async()=>{
    const game=window.__game;
    const {renderer,graphics}=game;
    const gl=renderer.getContext();
    const sample=()=>new Promise(requestAnimationFrame);
    const dts=[], fences=[];
    // Measure completion, not just rAF dispatch. Poll previous frames without
    // forcing gl.finish() or introducing a CPU stall each frame.
    const drain=()=>{
      while(fences.length){
        const status=gl.clientWaitSync(fences[0],0,0);
        if(status===gl.TIMEOUT_EXPIRED) break;
        if(status===gl.WAIT_FAILED) throw Error('GPU fence failed');
        gl.deleteSync(fences.shift());
      }
    };
    let t0=await sample(),prev=t0;
    while (prev-t0<2800) {
      const now=await sample();
      fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0));
      gl.flush();
      drain();
      dts.push(now-prev);
      prev=now;
    }
    let end=prev;
    while(fences.length && end-prev<5000){end=await sample();drain();}
    if(fences.length) throw Error('GPU queue did not drain');
    const mean=1000*dts.length/(end-t0);
    dts.sort((a,b)=>a-b);
    const pixels=new Uint8Array(4*36*20);
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(renderer.domElement,0,0,36,20);
    pixels.set(ctx.getImageData(0,0,36,20).data);
    const luminances=[];
    for(let i=0;i<pixels.length;i+=4) luminances.push(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2]);
    const luminance=luminances.reduce((sum,v)=>sum+v,0)/luminances.length;
    return {
      size:[gl.drawingBufferWidth,gl.drawingBufferHeight],preset:graphics.preset,
      fps:+mean.toFixed(1),p95ms:+dts[Math.floor(dts.length*.95)].toFixed(1),frames:dts.length,
      brightness:Math.round(luminance),contrast:Math.round(Math.max(...luminances)-Math.min(...luminances)),
      shadow:graphics.depth.width,mirror:graphics.mirror.width,
      textures:renderer.info.memory.textures,glError:gl.getError(),
    };
  });
  const sunset=await measure();
  console.log('Sunset',sunset);
  assert.equal(sunset.glError,0);
  assert.ok(sunset.contrast>40 && sunset.brightness>12);
  await page.selectOption('#lookout-time','.95');
  await page.waitForTimeout(220);
  const night=await measure();
  console.log('Night',night);
  assert.ok(night.brightness < sunset.brightness && night.contrast>32);
  assert.equal(night.glError,0);
  assert.equal(night.shadow,1);
  // Staggered decoders must not clobber another material sheet's layers.
  await page.waitForFunction(()=>{
    const u=window.__game.graphics.sea.material.uniforms;
    return u.woodlandReady.value && u.mineralsReady.value && u.detailed.value;
  });
  const missing=await page.evaluate(()=>{
    const {data,depth,width,height}=window.__game.graphics.sea.material.uniforms.albedo.value.image;
    const empty=[];
    for(let i=0;i<depth;i++){
      let nonzero=0;
      for(let j=0;j<width*height;j+=41) nonzero+=data[(i*width*height+j)*4+3]>.5;
      if(nonzero<10)empty.push(i);
    }
    return empty;
  });
  assert.deepEqual(missing,[],'Texture array contains empty layers');
  await page.selectOption('#lookout-time','.5');
  const options=await page.locator('#lookout-place option').evaluateAll(nodes=>nodes.map(o=>o.value));
  assert.ok(['seabed','alpine','glacier','blizzard','spires','vault'].every(id=>options.includes(id)));
  for(const id of [...options.slice(1),'camp']){
    await page.selectOption('#lookout-place',id);
    await page.locator('#lookout-load').waitFor({state:'hidden'});
    const state=await page.evaluate(()=> {
      const {graphics:g,renderer:r}=window.__game;
      const grass=g.game.scene.children.filter(m=>m.visible && m.geometry?.attributes.root &&
        m.geometry.attributes.position.count>168);
      return [g.sea.material.uniforms.realm.value,r.getContext().getError(),r.info.memory.textures,
        g.motes.visible,grass.some(m=>m.geometry.drawRange.count>168)];
    });
    assert.equal(state[0],id==='nether'?1:id==='end'?2:0);
    assert.equal(state[1],0);
    assert.equal(state[3],sunset.preset==='cinematic' && (state[0]!==0 || id==='seabed'),'Atmosphere must follow dimension changes');
    if(id==='meadow' && sunset.preset==='cinematic')assert.ok(state[4],'Nearby grass must include tall blades');
    if(id==='camp')assert.ok(state[2]<=sunset.textures+2);
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)),before);
  assert.equal(await page.evaluate(()=>window.__game.running),false);
  await page.locator('#btn-play').click();
  await page.waitForFunction(()=>window.__game.running);
  await page.waitForTimeout(1250);
  if(sunset.preset==='cinematic'){
    const state=await page.evaluate(()=>{
      const game=window.__game;
      const {graphics:g,scene,renderer}=game;
      const original=scene.fog.color.clone();
      const dry=game.cameraFluid;
      try {
        scene.fog.color.setHex(0x126271);
        game.cameraFluid=true;
        g.render(0);
        const submerged=[g.motes.visible,g.sky.visible,g.mirror.width];
        game.cameraFluid=false;
        g.render(0);
        return [...submerged,g.motes.visible,renderer.getContext().getError()];
      } finally {
        scene.fog.color.copy(original);
        game.cameraFluid=dry;
      }
    });
    assert.deepEqual(state,[true,true,1,false,0],'Underwater haze and suspended particles must stop on surfacing');
  }
  await page.keyboard.press('F1');
  assert.equal(await page.locator('#hud').isVisible(),false);
  await page.keyboard.press('F1');
  assert.equal(await page.locator('#hud').isVisible(),true);
  await page.evaluate(()=>window.__game.ui.openSettings());
  const usage=[];
  const tiers=['performance','balanced','ultra'];
  if(sunset.preset==='cinematic') tiers.push('cinematic');
  for(const preset of [...tiers,...tiers]){
    await page.selectOption('#set-graphics',preset);
    const state=await page.evaluate(()=>{
      const {graphics:g,renderer}=window.__game;
      return [g.preset,g.depth.width,g.mirror.width,renderer.info.memory.textures,renderer.getContext().getError()];
    });
    assert.equal(state[0],preset);
    assert.equal(state[1],{performance:1,balanced:1024,ultra:2048,cinematic:4096}[preset]);
    if (['performance','balanced'].includes(preset)) assert.equal(state[2],1);
    if (preset==='cinematic') assert.equal(state[2],sunset.size[0]);
    assert.equal(state[4],0);
    usage.push(state[3]);
  }
  assert.ok(usage.at(-1)<=usage[tiers.length-1]+1, 'Repeated quality changes must not leak render targets');
  await page.locator('#set-exposure').fill('1.2');
  assert.equal(await page.locator('#val-exposure').innerText(),'120%');
  assert.deepEqual(errors.get(),[]);
  assert.deepEqual(warnings,[]);
  console.log('✅ 多场景预览、日夜、材质完整性、水下切换、跨维度粒子、草叶层次、退出预览、隐藏界面、画质切换、纹理数量和曝光通过');
} finally {
  await browser.close();
  await server.close();
}
