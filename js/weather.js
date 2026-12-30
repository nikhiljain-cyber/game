import * as THREE from 'three';
import { applyDecalPolygonOffset } from './engineHardening.js';

export const WEATHER_STATES = {
  CLEAR:        { key: 'clear',        fogMult: 1.0,  wetness: 0.0, wind: 0.8,  lightMult: 1.0 },
  CLOUDY:       { key: 'cloudy',       fogMult: 1.35, wetness: 0.1, wind: 1.25, lightMult: 0.78 },
  RAIN:         { key: 'rain',         fogMult: 1.75, wetness: 0.85,wind: 1.7,  lightMult: 0.62 },
  THUNDERSTORM: { key: 'thunderstorm', fogMult: 2.15, wetness: 1.0, wind: 2.5,  lightMult: 0.48 },
  SANDSTORM:    { key: 'sandstorm',    fogMult: 2.8,  wetness: 0.0, wind: 3.1,  lightMult: 0.68 },
  BLIZZARD:     { key: 'blizzard',     fogMult: 2.5,  wetness: 0.2, wind: 2.8,  lightMult: 0.72 },
  ASHFALL:      { key: 'ashfall',      fogMult: 2.1,  wetness: 0.0, wind: 1.3,  lightMult: 0.7 }
};

export const GodRaysShader = {
  uniforms: { tDiffuse: { value: null }, uSunScreenPos: { value: new THREE.Vector2(0.5, 0.7) }, uIntensity: { value: 0.22 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uSunScreenPos; uniform float uIntensity; varying vec2 vUv;
    void main() {
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      if (uIntensity <= 0.005) { gl_FragColor = vec4(base, 1.0); return; }
      vec2 delta = (vUv - uSunScreenPos) * (1.0 / 16.0) * 0.65, uv = vUv; float illum = 1.0; vec3 rays = vec3(0.0);
      for (int i = 0; i < 16; i++) {
        uv -= delta; vec3 s = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb;
        rays += s * max(0.0, dot(s, vec3(0.299, 0.587, 0.114)) - 0.72) * illum; illum *= 0.92;
      }
      gl_FragColor = vec4(base + rays * uIntensity * 0.16, 1.0);
    }`
};

const _shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.48)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

export function createContactShadow(radius = 1.0) {
  const geo = new THREE.PlaneGeometry(radius * 2.2, radius * 2.2); geo.rotateX(-Math.PI / 2);
  const mat = applyDecalPolygonOffset(new THREE.MeshBasicMaterial({ map: _shadowTex, transparent: true, opacity: 0.75 }), -2, -2);
  const m = new THREE.Mesh(geo, mat); m.position.y = 0.06; return m;
}

export class WeatherSystem {
  constructor(materialLib, worldDressing, vfxEngine = null) {
    this.mats = materialLib; this.dressing = worldDressing; this.vfx = vfxEngine;
    this.current = WEATHER_STATES.CLEAR;
    this.wetness = 0; this.wind = 0.8; this.fogMult = 1.0; this.lightMult = 1.0;
    this.timer = 45; this.lightningTimer = 4.0;
    this._strike = new THREE.Vector3(); this._sky = new THREE.Vector3();
  }

  setWeather(key) { const n = WEATHER_STATES[key.toUpperCase()]; if (n) { this.current = n; this.timer = 50 + Math.random() * 45; } }

  _pickForBiome(bm) {
    const r = Math.random();
    if (bm === 'desert') return r < 0.45 ? 'SANDSTORM' : (r < 0.75 ? 'CLEAR' : 'CLOUDY');
    if (bm === 'tundra') return r < 0.5 ? 'BLIZZARD' : (r < 0.8 ? 'CLOUDY' : 'CLEAR');
    if (bm === 'volcanic') return r < 0.55 ? 'ASHFALL' : 'CLOUDY';
    return r < 0.42 ? 'CLEAR' : (r < 0.68 ? 'CLOUDY' : (r < 0.86 ? 'RAIN' : 'THUNDERSTORM'));
  }

  update(dt, playerPos, biomeKey = 'meadow') {
    this.timer -= dt;
    if (this.timer <= 0) this.setWeather(this._pickForBiome(biomeKey));
    const k = Math.min(1, dt * 0.45);
    this.wetness += (this.current.wetness - this.wetness) * k;
    this.wind += (this.current.wind - this.wind) * k;
    this.fogMult += (this.current.fogMult - this.fogMult) * k;
    this.lightMult += (this.current.lightMult - this.lightMult) * k;
    this.mats?.setWetness?.(this.wetness);
    this.dressing?.update?.(dt, this.wind);

    if (this.current.key === 'thunderstorm' && this.vfx && playerPos) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 2.8 + Math.random() * 4.5;
        this._strike.set(playerPos.x + (Math.random() - 0.5) * 90, playerPos.y, playerPos.z + (Math.random() - 0.5) * 90);
        this._sky.set(this._strike.x + (Math.random() - 0.5) * 14, this._strike.y + 95, this._strike.z + (Math.random() - 0.5) * 14);
        this.vfx.spawnLightningBolt?.(this._sky, this._strike, 0xe0f2fe, 4.5, 0.28);
        this.vfx.spawnFlash?.(this._strike, 0xbae6fd, 8.0, 0.24);
      }
    }
    return { weather: this.current.key, wetness: this.wetness, wind: this.wind, fogMult: this.fogMult, lightMult: this.lightMult };
  }
}