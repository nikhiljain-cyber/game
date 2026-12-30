import * as THREE from 'three';
import { applyDecalPolygonOffset } from './engineHardening.js';

const MAX_PARTICLES = 2400, AMBIENT_COUNT = 260, RING_POOL = 24, BOLT_POOL = 8, FLASH_POOL = 6, DECAL_POOL = 16;

const ELEMENT_COLORS = {
  Neutral: [0xf1f5f9, 0xcbd5e1], Fire: [0xff6b1a, 0xfef08a], Water: [0x38bdf8, 0xe0f2fe],
  Grass: [0x4ade80, 0xd9f99d], Electric: [0xfacc15, 0x7dd3fc], Ice: [0xa5f3fc, 0xffffff],
  Ground: [0xc29b6a, 0x78716c], Dark: [0xa855f7, 0x3b0764], Dragon: [0xf472b6, 0xfef08a]
};

const AMBIENT_CFG = {
  meadow:   { c1: 0xfef08a, c2: 0x86efac, vx: 0.4, vy: 0.65, vz: 0.3, size: 2.6, spread: 34 },
  autumn:   { c1: 0xf97316, c2: 0xfacc15, vx: 2.4, vy: -1.6, vz: 1.2, size: 3.4, spread: 36 },
  desert:   { c1: 0xfde68a, c2: 0xd6b48c, vx: 8.5, vy: 0.3,  vz: 3.2, size: 2.5, spread: 38 },
  volcanic: { c1: 0xff6b00, c2: 0x9ca3af, vx: 0.8, vy: 3.4,  vz: 0.6, size: 3.0, spread: 38 },
  tundra:   { c1: 0xffffff, c2: 0xbae6fd, vx: 1.8, vy: -2.2, vz: 1.1, size: 3.2, spread: 40 },
  ruins:    { c1: 0xbae6fd, c2: 0x5eead4, vx: 1.5, vy: 0.5,  vz: 0.9, size: 3.6, spread: 36 }
};

function makeSoftTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.65)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

function makeRuneTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineWidth = 4;
  x.beginPath(); x.arc(64, 64, 54, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 2; x.beginPath(); x.arc(64, 64, 42, 0, Math.PI * 2); x.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    x.beginPath(); x.moveTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
    x.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54); x.stroke();
  }
  return new THREE.CanvasTexture(c);
}

export class VFXEngine {
  constructor(scene) {
    this.scene = scene; this.time = 0; this._c = new THREE.Color();
    this._softTex = makeSoftTex(); this._runeTex = makeRuneTex();
    this._initParticles(); this._initAmbient(); this._initPools();
  }

  _initParticles() {
    this.pPos = new Float32Array(MAX_PARTICLES * 3); this.pVel = new Float32Array(MAX_PARTICLES * 3);
    this.pCol = new Float32Array(MAX_PARTICLES * 3); this.pSize = new Float32Array(MAX_PARTICLES);
    this.pLife = new Float32Array(MAX_PARTICLES); this.pMax = new Float32Array(MAX_PARTICLES);
    this.pGrav = new Float32Array(MAX_PARTICLES); this.pMode = new Float32Array(MAX_PARTICLES);
    this.pTarget = new Float32Array(MAX_PARTICLES * 3); this.pCursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('aColor',   new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('aSize',    new THREE.BufferAttribute(this.pSize, 1));
    geo.setAttribute('aAlpha',   new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES), 1));
    this.pAlpha = geo.attributes.aAlpha.array; this.pGeo = geo;

    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTex: { value: this._softTex }, uPR: { value: Math.min(window.devicePixelRatio || 1, 2) } },
      vertexShader: `attribute vec3 aColor; attribute float aSize, aAlpha; uniform float uPR; varying vec3 vC; varying float vA;
        void main(){ vC=aColor; vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0);
        gl_PointSize=aAlpha>0.001?clamp(aSize*uPR*(260.0/max(-mv.z,1.0)),1.0,96.0):0.0; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uTex; varying vec3 vC; varying float vA;
        void main(){ if(vA<=0.002) discard; gl_FragColor=vec4(vC, texture2D(uTex,gl_PointCoord).a*vA); }`
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
  }

  _initAmbient() {
    this.currentBiome = 'meadow';
    this.aPos = new Float32Array(AMBIENT_COUNT * 3); this.aCol = new Float32Array(AMBIENT_COUNT * 3);
    this.aPhase = new Float32Array(AMBIENT_COUNT);
    for (let i = 0; i < AMBIENT_COUNT; i++) {
      this.aPos[i * 3] = (Math.random() - 0.5) * 60; this.aPos[i * 3 + 1] = Math.random() * 18;
      this.aPos[i * 3 + 2] = (Math.random() - 0.5) * 60; this.aPhase[i] = Math.random() * 6.28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.aCol, 3));
    this.aGeo = geo;
    this.aMat = new THREE.PointsMaterial({ size: 0.42, map: this._softTex, vertexColors: true, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, this.aMat); pts.frustumCulled = false; this.scene.add(pts);
    this._recolorAmbient('meadow');
  }

  _recolorAmbient(bm) {
    const cfg = AMBIENT_CFG[bm] || AMBIENT_CFG.meadow;
    this.aMat.size = cfg.size * 0.16;
    for (let i = 0; i < AMBIENT_COUNT; i++) {
      this._c.setHex(i % 2 === 0 ? cfg.c1 : cfg.c2);
      this.aCol[i * 3] = this._c.r; this.aCol[i * 3 + 1] = this._c.g; this.aCol[i * 3 + 2] = this._c.b;
    }
    this.aGeo.attributes.color.needsUpdate = true;
  }

  _initPools() {
    this.rings = []; const rGeo = new THREE.PlaneGeometry(2, 2); rGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < RING_POOL; i++) {
      const m = applyDecalPolygonOffset(new THREE.MeshBasicMaterial({ map: this._runeTex, color: 0x38bdf8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), -2, -2);
      const mesh = new THREE.Mesh(rGeo, m); mesh.visible = false; this.scene.add(mesh);
      this.rings.push({ mesh, life: 0, maxLife: 1, startR: 1, endR: 8, spin: 1 });
    }
    this.ringCursor = 0;

    this.bolts = [];
    for (let i = 0; i < BOLT_POOL; i++) {
      const arr = new Float32Array(13 * 3), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xfff08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
      line.visible = false; this.scene.add(line); this.bolts.push({ line, arr, segs: 12, life: 0, maxLife: 0.22 });
    }
    this.boltCursor = 0;

    this.flashes = [];
    for (let i = 0; i < FLASH_POOL; i++) {
      const light = new THREE.PointLight(0xffa040, 0, 18, 1.8); light.visible = false; this.scene.add(light);
      this.flashes.push({ light, life: 0, maxLife: 0.28, maxInt: 5 });
    }
    this.flashCursor = 0;

    this.decals = []; const dGeo = new THREE.CircleGeometry(1, 16); dGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < DECAL_POOL; i++) {
      const m = applyDecalPolygonOffset(new THREE.MeshBasicMaterial({ map: this._softTex, color: 0x1e1916, transparent: true, opacity: 0 }), -2, -2);
      const mesh = new THREE.Mesh(dGeo, m); mesh.visible = false; this.scene.add(mesh);
      this.decals.push({ mesh, life: 0, maxLife: 6, baseOp: 0.7 });
    }
    this.decalCursor = 0;

    this.ribbonArr = new Float32Array(28 * 3);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(this.ribbonArr, 3));
    this.captureRibbon = new THREE.Line(rg, new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }));
    this.captureRibbon.visible = false; this.scene.add(this.captureRibbon);

    this.beamArr = new Float32Array(6);
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(this.beamArr, 3));
    this.beamLine = new THREE.Line(bg, new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
    this.beamLine.visible = false; this.beamLife = 0; this.scene.add(this.beamLine);
  }

  emit(x, y, z, vx, vy, vz, hex, size = 1.6, life = 0.65, gravity = 6, mode = 0, tx = 0, ty = 0, tz = 0) {
    const i = this.pCursor; this.pCursor = (this.pCursor + 1) % MAX_PARTICLES; const i3 = i * 3;
    this.pPos[i3] = x; this.pPos[i3 + 1] = y; this.pPos[i3 + 2] = z;
    this.pVel[i3] = vx; this.pVel[i3 + 1] = vy; this.pVel[i3 + 2] = vz;
    this._c.setHex(hex); this.pCol[i3] = this._c.r; this.pCol[i3 + 1] = this._c.g; this.pCol[i3 + 2] = this._c.b;
    this.pSize[i] = size; this.pLife[i] = this.pMax[i] = life; this.pAlpha[i] = 1;
    this.pGrav[i] = gravity; this.pMode[i] = mode;
    this.pTarget[i3] = tx; this.pTarget[i3 + 1] = ty; this.pTarget[i3 + 2] = tz;
  }

  spawnFlash(pos, hex, intensity = 5.5, dur = 0.25) {
    const f = this.flashes[this.flashCursor]; this.flashCursor = (this.flashCursor + 1) % FLASH_POOL;
    f.light.color.setHex(hex); f.light.position.set(pos.x, pos.y + 0.8, pos.z);
    f.light.intensity = f.maxInt = intensity; f.light.visible = true; f.life = f.maxLife = dur;
  }
  spawnRing(pos, hex, startR = 0.6, endR = 7.5, dur = 0.6, spin = 1.6) {
    const r = this.rings[this.ringCursor]; this.ringCursor = (this.ringCursor + 1) % RING_POOL;
    r.mesh.material.color.setHex(hex); r.mesh.position.set(pos.x, pos.y + 0.16, pos.z);
    r.mesh.scale.setScalar(startR); r.mesh.visible = true; r.startR = startR; r.endR = endR; r.spin = spin; r.life = r.maxLife = dur;
  }
  spawnDecal(pos, hex, radius = 2.4, dur = 6, op = 0.68) {
    const d = this.decals[this.decalCursor]; this.decalCursor = (this.decalCursor + 1) % DECAL_POOL;
    d.mesh.material.color.setHex(hex); d.mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    d.mesh.scale.setScalar(radius); d.mesh.visible = true; d.baseOp = op; d.life = d.maxLife = dur;
  }
  spawnLightningBolt(a, b, hex = 0xfef08a, jitter = 1.35, dur = 0.22) {
    const bt = this.bolts[this.boltCursor]; this.boltCursor = (this.boltCursor + 1) % BOLT_POOL;
    for (let i = 0; i <= bt.segs; i++) {
      const t = i / bt.segs, j = i === 0 || i === bt.segs ? 0 : jitter;
      bt.arr[i*3] = a.x+(b.x-a.x)*t+(Math.random()-0.5)*j; bt.arr[i*3+1] = a.y+(b.y-a.y)*t+(Math.random()-0.5)*j; bt.arr[i*3+2] = a.z+(b.z-a.z)*t+(Math.random()-0.5)*j;
    }
    bt.line.geometry.attributes.position.needsUpdate = true; bt.line.material.color.setHex(hex); bt.line.visible = true; bt.life = bt.maxLife = dur;
  }
  spawnEnergyBeam(a, b, element = 'Dragon', dur = 0.28) {
    const [cA] = ELEMENT_COLORS[element] || ELEMENT_COLORS.Dragon;
    this.beamArr[0] = a.x; this.beamArr[1] = a.y; this.beamArr[2] = a.z;
    this.beamArr[3] = b.x; this.beamArr[4] = b.y; this.beamArr[5] = b.z;
    this.beamLine.geometry.attributes.position.needsUpdate = true;
    this.beamLine.material.color.setHex(cA); this.beamLine.visible = true; this.beamLife = dur;
    this.spawnFlash(b, cA, 4.5, 0.22); this.spawnElementalBurst(element, b, 0.9);
  }
  spawnElementalBurst(element, pos, intensity = 1.0) {
    const [cA, cB] = ELEMENT_COLORS[element] || ELEMENT_COLORS.Neutral;
    const n = Math.round(24 * intensity), grav = element === 'Fire' || element === 'Dark' ? -2.2 : 4.5;
    const spd = (element === 'Electric' ? 9.5 : 6.2) * intensity;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, e = (Math.random() - 0.2) * 2.2, s = (0.35 + Math.random() * 0.75) * spd;
      this.emit(pos.x, pos.y + 0.6, pos.z, Math.cos(a)*Math.cos(e)*s, Math.abs(Math.sin(e))*s+1.4, Math.sin(a)*Math.cos(e)*s, i % 2 ? cB : cA, (1.6+Math.random()*1.4)*intensity, 0.42+Math.random()*0.4, grav);
    }
    if (element === 'Fire') { this.spawnFlash(pos, 0xff7b1a, 6*intensity, 0.28); this.spawnDecal(pos, 0x1a1210, 2.2*intensity, 7, 0.72); this.spawnRing(pos, 0xff6b00, 0.6, 5.5*intensity, 0.45, 2.2); }
    else if (element === 'Ice') { this.spawnDecal(pos, 0xbae6fd, 2.8*intensity, 6.5, 0.62); this.spawnRing(pos, 0x7dd3fc, 0.5, 6*intensity, 0.5, -1.8); }
    else this.spawnRing(pos, cA, 0.5, 6*intensity, 0.5, 1.5);
  }
  updateCaptureRibbon(pts) {
    if (!pts || pts.length < 2) { this.captureRibbon.visible = false; return; }
    const n = Math.min(28, pts.length);
    for (let i = 0; i < n; i++) { this.ribbonArr[i*3]=pts[i].x; this.ribbonArr[i*3+1]=pts[i].y; this.ribbonArr[i*3+2]=pts[i].z; }
    this.captureRibbon.geometry.setDrawRange(0, n); this.captureRibbon.geometry.attributes.position.needsUpdate = true; this.captureRibbon.visible = true;
  }
  spawnCaptureSuction(pos, r = 3.2) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * 6.28;
      this.emit(pos.x+Math.cos(a)*r, pos.y+(Math.random()-0.3)*2, pos.z+Math.sin(a)*r, -Math.sin(a)*2, 0.4, Math.cos(a)*2, 0x67e8f9, 1.5, 0.48, 0, 1, pos.x, pos.y+0.8, pos.z);
    }
  }
  spawnCaptureFirework(pos) {
    this.spawnFlash(pos, 0x6ee7b7, 7, 0.35); this.spawnRing(pos, 0x34d399, 0.5, 7.5, 0.65, 2.5);
    const cols = [0x34d399, 0x38bdf8, 0xfef08a, 0xf472b6];
    for (let i = 0; i < 32; i++) {
      const a = Math.random()*6.28, e = Math.random()*1.8, s = 3 + Math.random()*7;
      this.emit(pos.x, pos.y+1, pos.z, Math.cos(a)*Math.cos(e)*s, Math.sin(e)*s+3, Math.sin(a)*Math.cos(e)*s, cols[i%4], 2.2, 0.8, 7.5);
    }
  }
  spawnAlphaAura(pos, element = 'Fire') {
    const [cA, cB] = ELEMENT_COLORS[element] || ELEMENT_COLORS.Dark, a = Math.random()*6.28;
    this.emit(pos.x+Math.cos(a)*1.4, pos.y+0.3, pos.z+Math.sin(a)*1.4, -Math.sin(a), 2.1, Math.cos(a), Math.random()>0.5?cA:cB, 2.0, 0.75, -0.5);
  }
  spawnBossTelegraph(pos, element = 'Ground', r = 9.5, dur = 1.05) {
    this.spawnRing(pos, (ELEMENT_COLORS[element] || ELEMENT_COLORS.Fire)[0], 1, r, dur, 1.9);
  }

  update(dt, playerPos, biomeKey = 'meadow') {
    this.time += dt;
    let any = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.pLife[i] <= 0) { this.pAlpha[i] = 0; continue; }
      any = true; this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) { this.pAlpha[i] = 0; continue; }
      const i3 = i * 3;
      if (this.pMode[i] === 1) {
        this.pPos[i3] += (this.pTarget[i3]-this.pPos[i3])*dt*7;
        this.pPos[i3+1] += (this.pTarget[i3+1]-this.pPos[i3+1])*dt*7;
        this.pPos[i3+2] += (this.pTarget[i3+2]-this.pPos[i3+2])*dt*7;
      } else {
        this.pVel[i3+1] -= this.pGrav[i]*dt;
        this.pPos[i3] += this.pVel[i3]*dt; this.pPos[i3+1] += this.pVel[i3+1]*dt; this.pPos[i3+2] += this.pVel[i3+2]*dt;
      }
      this.pAlpha[i] = Math.max(0, this.pLife[i] / this.pMax[i]);
    }
    if (any) { this.pGeo.attributes.position.needsUpdate = true; this.pGeo.attributes.aColor.needsUpdate = true; this.pGeo.attributes.aSize.needsUpdate = true; this.pGeo.attributes.aAlpha.needsUpdate = true; }

    if (biomeKey !== this.currentBiome) { this.currentBiome = biomeKey; this._recolorAmbient(biomeKey); }
    if (playerPos) {
      const cfg = AMBIENT_CFG[this.currentBiome] || AMBIENT_CFG.meadow, half = cfg.spread * 0.5;
      for (let i = 0; i < AMBIENT_COUNT; i++) {
        const i3 = i * 3, sw = Math.sin(this.time * 1.4 + this.aPhase[i]) * 0.6;
        let x = this.aPos[i3]+(cfg.vx+sw)*dt, y = this.aPos[i3+1]+cfg.vy*dt, z = this.aPos[i3+2]+cfg.vz*dt;
        if (x-playerPos.x>half) x-=cfg.spread; else if (x-playerPos.x<-half) x+=cfg.spread;
        if (z-playerPos.z>half) z-=cfg.spread; else if (z-playerPos.z<-half) z+=cfg.spread;
        if (y-playerPos.y>14) y-=18; else if (y-playerPos.y<-4) y+=18;
        this.aPos[i3]=x; this.aPos[i3+1]=y; this.aPos[i3+2]=z;
      }
      this.aGeo.attributes.position.needsUpdate = true;
    }

    for (const r of this.rings) if (r.life > 0) { r.life -= dt; if (r.life <= 0) r.mesh.visible = false; else { const t = 1-r.life/r.maxLife; r.mesh.scale.setScalar(r.startR+(r.endR-r.startR)*t); r.mesh.rotation.y += r.spin*dt; r.mesh.material.opacity = (1-t)*0.9; } }
    for (const b of this.bolts) if (b.life > 0) { b.life -= dt; if (b.life <= 0) b.line.visible = false; else b.line.material.opacity = Math.random()>0.25 ? b.life/b.maxLife : 0.2; }
    for (const f of this.flashes) if (f.life > 0) { f.life -= dt; if (f.life <= 0) f.light.visible = false; else f.light.intensity = f.maxInt*(f.life/f.maxLife); }
    for (const d of this.decals) if (d.life > 0) { d.life -= dt; if (d.life <= 0) d.mesh.visible = false; else d.mesh.material.opacity = d.baseOp*Math.min(1, d.life/1.5); }
    if (this.beamLife > 0) { this.beamLife -= dt; if (this.beamLife <= 0) this.beamLine.visible = false; else this.beamLine.material.opacity = this.beamLife / 0.28; }
  }
}