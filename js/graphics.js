import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

export const QUALITY_PRESETS = {
  low:    { label: 'Low',    shadowMapSize: 512,  viewRadius: 2, grassDensity: 0.25, bloom: false, fxaa: false, depthOfField: false, resScale: 0.72, fogDensityScale: 1.35 },
  medium: { label: 'Medium', shadowMapSize: 1024, viewRadius: 3, grassDensity: 0.6,  bloom: true,  fxaa: true,  depthOfField: false, resScale: 0.9, fogDensityScale: 1.1 },
  high:   { label: 'High',   shadowMapSize: 2048, viewRadius: 4, grassDensity: 1.0,  bloom: true,  fxaa: true,  depthOfField: false, resScale: 0.9, fogDensityScale: 1.0 },
  ultra:  { label: 'Ultra',  shadowMapSize: 4096, viewRadius: 5, grassDensity: 1.35, bloom: true,  fxaa: true,  depthOfField: false, resScale: 1.0, fogDensityScale: 0.88 }
};

const BIOME_FOG = {
  meadow: new THREE.Color(0xc4e6ff), autumn: new THREE.Color(0xe6cfb3), desert: new THREE.Color(0xf0d5a8),
  volcanic: new THREE.Color(0x524044), tundra: new THREE.Color(0xd9ecfa), ruins: new THREE.Color(0x9fcad6)
};

const VignetteShader = {
  uniforms: { tDiffuse: { value: null }, darkness: { value: 0.34 }, offset: { value: 1.18 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float darkness,offset; varying vec2 vUv;
    void main(){ vec4 t=texture2D(tDiffuse,vUv); vec2 u=(vUv-0.5)*offset; gl_FragColor=vec4(t.rgb*clamp(1.0-dot(u,u)*darkness,0.0,1.0),t.a); }`
};

const LightweightDofFragment = `
  #include <packing>
  varying vec2 vUv;
  uniform sampler2D tColor, tDepth;
  uniform float focus, aspect, aperture, maxblur, nearClip, farClip;
  void main() {
    float depth = unpackRGBAToDepth(texture2D(tDepth, vUv));
    float viewZ = perspectiveDepthToViewZ(depth, nearClip, farClip);
    float blur = clamp(abs(focus + viewZ) * aperture, 0.0, maxblur);
    vec2 aspectCorrect = vec2(1.0, aspect);
    vec2 d = vec2(blur) * aspectCorrect;
    vec4 sharp = texture2D(tColor, vUv);
    vec4 soft = sharp * 0.2;
    soft += texture2D(tColor, vUv + vec2( 1.0, 0.0) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2(-1.0, 0.0) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2(0.0,  1.0) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2(0.0, -1.0) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2( 0.7,  0.7) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2(-0.7,  0.7) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2( 0.7, -0.7) * d) * 0.1;
    soft += texture2D(tColor, vUv + vec2(-0.7, -0.7) * d) * 0.1;
    float amount = maxblur > 0.0 ? clamp(blur / maxblur, 0.0, 1.0) : 0.0;
    gl_FragColor = mix(sharp, soft, amount * 0.7);
  }
`;

const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class GraphicsPipeline {
  constructor(renderer, scene, camera, options = {}) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    // EffectComposer invokes the renderer for several passes. Keep renderer
    // telemetry for the whole graph and reset it once per presented frame.
    this.renderer.info.autoReset = false;
    this.getTerrainHeight = options.getTerrainHeight || (() => 10);
    this.worldSize = options.worldSize || 12288;
    this.waterLevel = options.waterLevel ?? 0.0;
    this.dayDurationSec = options.dayDurationSec || 240;
    this.onRenderDistanceChange = options.onRenderDistanceChange || (() => {});
    this.onGrassDensityChange = options.onGrassDensityChange || (() => {});

    this.time = 0; this.timeOfDay = 0.36; this.dayCount = 1; this._dofFocusPoint = new THREE.Vector3();
    this.settings = { ...QUALITY_PRESETS.high };
    this._fogTarget = new THREE.Color(); this._nightFog = new THREE.Color(0x0c1930); this._sunsetFog = new THREE.Color(0xffa970);
    this._tmpColor = new THREE.Color(); this._sunDir = new THREE.Vector3(0.5, 0.7, 0.4).normalize();
    this._sunWarm = new THREE.Color(0xff9248); this._sunNeutral = new THREE.Color(0xfff4dd); this._moonTint = new THREE.Color(0x9ec5ff);
    this._negSunDir = new THREE.Vector3(); this._sunOffset = new THREE.Vector3();
    this.lastRenderMs = 0;

    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this._buildAtmosphere(); this._buildCloudLayer(); this._buildRealisticWater(); this._buildPostProcessing();
  }

  _buildAtmosphere() {
    this.skyUniforms = { uSunDir: { value: this._sunDir.clone() }, uMoonDir: { value: this._sunDir.clone().negate() }, uTime: { value: 0 }, uStarFade: { value: 0 } };
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.skyUniforms,
      vertexShader: `varying vec3 vD; void main(){ vD=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vD,1.0); }`,
      fragmentShader: `
        uniform vec3 uSunDir,uMoonDir; uniform float uTime,uStarFade; varying vec3 vD;
        float h3(vec3 p){ p=fract(p*0.3183099+vec3(0.11,0.17,0.23)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          vec3 d=normalize(vD), s=normalize(uSunDir), m=normalize(uMoonDir);
          float elev=s.y, df=smoothstep(-0.22,0.26,elev), tw=exp(-pow(elev/0.18,2.0));
          vec3 z=mix(vec3(0.015,0.03,0.08),vec3(0.08,0.34,0.82),df);
          vec3 h=mix(mix(vec3(0.06,0.1,0.2),vec3(0.68,0.84,0.98),df),vec3(1.0,0.44,0.18),tw*0.72);
          vec3 col=mix(h,z,pow(clamp(d.y,0.0,1.0),0.48));
          float mu=max(dot(d,s),0.0), g=0.78, mie=(1.0-g*g)/pow(max(1.0+g*g-2.0*g*mu,0.001),1.5);
          vec3 sCol=mix(vec3(1.0,0.46,0.18),vec3(1.0,0.95,0.84),smoothstep(-0.02,0.35,elev));
          col+=sCol*mie*0.12*smoothstep(-0.18,0.12,elev)+sCol*smoothstep(0.9982,0.9994,mu)*2.4*smoothstep(-0.08,0.08,elev);
          float mm=max(dot(d,m),0.0);
          col+=vec3(0.75,0.86,1.0)*smoothstep(0.9975,0.9989,mm)*1.15*uStarFade;
          if(uStarFade>0.02 && d.y>0.04){ float st=h3(floor(d*165.0)); col+=vec3(0.92,0.96,1.0)*smoothstep(0.993,0.9995,st)*(0.75+0.25*sin(uTime*2.4+st*60.0))*uStarFade*smoothstep(0.04,0.25,d.y); }
          gl_FragColor=vec4(col,1.0);
        }`
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(9500, 32, 20), skyMat); this.scene.add(this.skyDome);
    this.fog = new THREE.FogExp2(0xc4e6ff, 0.00085); this.scene.fog = this.fog;
    this.hemiLight = new THREE.HemisphereLight(0xc2e6ff, 0x5c6e46, 0.88); this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xfff4dd, 1.65); this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048); this.sunLight.shadow.camera.near = 15; this.sunLight.shadow.camera.far = 420;
    const d = 88; this.sunLight.shadow.camera.left = -d; this.sunLight.shadow.camera.right = d; this.sunLight.shadow.camera.top = d; this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045; this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight); this.scene.add(this.sunLight.target);
  }

  _buildCloudLayer() {
    this.cloudUniforms = { uTime: { value: 0 }, uDayFactor: { value: 1 }, uSunset: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: this.cloudUniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime,uDayFactor,uSunset; varying vec2 vUv;
        float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){ v+=n2(p)*a; p*=2.04; a*=0.5; } return v; }
        void main(){
          vec2 uv=(vUv-0.5)*10.0; float n=fbm(uv+vec2(uTime*0.012,uTime*0.005));
          float alpha=smoothstep(0.48,0.8,n)*(1.0-smoothstep(0.28,0.49,length(vUv-0.5)))*(0.42+uDayFactor*0.42);
          if(alpha<0.01) discard;
          vec3 col=mix(vec3(0.16,0.22,0.34),vec3(0.95,0.97,1.0),uDayFactor);
          col=mix(col,vec3(1.0,0.62,0.38),uSunset*0.7);
          gl_FragColor=vec4(col*mix(0.7,1.08,n),alpha);
        }`
    });
    this.cloudLayer = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), mat);
    this.cloudLayer.rotation.x = Math.PI / 2; this.cloudLayer.position.y = 420; this.scene.add(this.cloudLayer);
  }

  _buildRealisticWater() {
    const sz = 256, data = new Uint8Array(sz * sz * 4);
    for (let z = 0; z < sz; z++) for (let x = 0; x < sz; x++) {
      const h = this.getTerrainHeight((x / sz - 0.5) * this.worldSize, (z / sz - 0.5) * this.worldSize);
      const b = Math.round(Math.max(0, Math.min(1, (h + 30) / 250)) * 255), idx = (z * sz + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = b; data[idx + 3] = 255;
    }
    this.heightTex = new THREE.DataTexture(data, sz, sz, THREE.RGBAFormat);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.LinearFilter; this.heightTex.needsUpdate = true;

    this.waterUniforms = {
      uTime: { value: 0 }, uSunDir: { value: this._sunDir.clone() }, uSunColor: { value: new THREE.Color(0xfff4dd) },
      uSkyColor: { value: new THREE.Color(0x88c8ff) }, uHeightMap: { value: this.heightTex },
      uWorldSize: { value: this.worldSize }, uWaterLevel: { value: this.waterLevel },
      uFogColor: { value: this.fog.color }, uFogDensity: { value: this.fog.density }
    };
    const mat = new THREE.ShaderMaterial({
      transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, uniforms: this.waterUniforms,
      vertexShader: `uniform float uTime; varying vec3 vWP; void main(){ vec4 wp=modelMatrix*vec4(position,1.0); wp.y+=sin(wp.x*0.08+uTime*1.4)*0.14+cos(wp.z*0.07+uTime*1.1)*0.12; vWP=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
      fragmentShader: `
        uniform float uTime,uWorldSize,uWaterLevel,uFogDensity; uniform vec3 uSunDir,uSunColor,uSkyColor,uFogColor; uniform sampler2D uHeightMap; varying vec3 vWP;
        vec3 wN(vec2 p,float t){ float a=cos(p.x*0.22+t*1.6)*0.08, b=cos(p.y*0.19-t*1.3)*0.07, c=cos((p.x*0.14+p.y*0.17)+t*2.1)*0.05; return normalize(vec3(-(a+c),1.0,-(b+c))); }
        void main(){
          float tH=texture2D(uHeightMap,clamp(vWP.xz/uWorldSize+0.5,0.0,1.0)).r*250.0-30.0;
          float depth=max(0.0,uWaterLevel-tH);
          vec3 N=wN(vWP.xz,uTime), V=normalize(cameraPosition-vWP), L=normalize(uSunDir);
          float fres=0.04+0.96*pow(max(1.0-max(dot(N,V),0.0),0.0),4.0);
          vec3 col=mix(mix(vec3(0.14,0.72,0.78),vec3(0.03,0.16,0.34),smoothstep(0.0,18.0,depth)),uSkyColor*0.92,clamp(fres*0.85,0.0,0.82));
          col+=uSunColor*pow(max(dot(N,normalize(L+V)),0.0),180.0)*1.4;
          float foam=(1.0-smoothstep(0.0,3.2,depth))*smoothstep(0.32,0.75,0.55+0.45*sin(depth*4.5-uTime*3.0+vWP.x*0.35));
          col=mix(col,vec3(0.94,0.98,1.0),foam*0.78);
          float ff=clamp(1.0-exp(-pow(length(cameraPosition-vWP)*uFogDensity,2.0)),0.0,1.0);
          gl_FragColor=vec4(mix(col,uFogColor,ff),max(mix(0.62,0.95,smoothstep(0.0,4.5,depth)),foam*0.9));
        }`
    });
    const geo = new THREE.PlaneGeometry(this.worldSize * 1.55, this.worldSize * 1.55, 64, 64); geo.rotateX(-Math.PI / 2);
    this.waterMesh = new THREE.Mesh(geo, mat); this.waterMesh.position.y = this.waterLevel; this.scene.add(this.waterMesh);
  }

  _buildPostProcessing() {
    const w = window.innerWidth, h = window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bokehPass = new BokehPass(this.scene, this.camera, { focus: 7.5, aperture: 0.00011, maxblur: 0.0012 });
    this.bokehPass.materialBokeh.fragmentShader = LightweightDofFragment;
    this.bokehPass.materialBokeh.needsUpdate = true;
    this.composer.addPass(this.bokehPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.42, 0.92); this.composer.addPass(this.bloomPass);
    this.vignettePass = new ShaderPass(VignetteShader); this.composer.addPass(this.vignettePass);
    this.fxaaPass = new ShaderPass(FXAAShader); this.fxaaPass.material.uniforms.resolution.value.set(1 / w, 1 / h); this.composer.addPass(this.fxaaPass);
    this.composer.addPass(new OutputPass());
  }

  applyQualityPreset(k) { const p = QUALITY_PRESETS[k]; if (!p) return; this.settings = { ...p }; this._syncSettings(); }
  updateSetting(k, v) { this.settings[k] = v; this._syncSettings(); }
  _syncSettings() {
    const s = this.settings;
    if (this.sunLight.shadow.mapSize.x !== s.shadowMapSize) { this.sunLight.shadow.mapSize.set(s.shadowMapSize, s.shadowMapSize); this.sunLight.shadow.map?.dispose?.(); this.sunLight.shadow.map = null; }
    this.bokehPass.enabled = Boolean(s.depthOfField);
    this.bokehPass.uniforms.aperture.value = s.dofAperture || 0.00011;
    this.bokehPass.uniforms.maxblur.value = s.dofMaxBlur || 0.0012;
    this.bloomPass.enabled = Boolean(s.bloom); this.fxaaPass.enabled = Boolean(s.fxaa);
    this.resize(window.innerWidth, window.innerHeight);
    this.onRenderDistanceChange(s.viewRadius); this.onGrassDensityChange(s.grassDensity);
  }
  resize(w, h) {
    const scale = this.settings.resScale || 1.0, dpr = Math.min(window.devicePixelRatio || 1, 2) * scale;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h); this.fxaaPass.material.uniforms.resolution.value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
  }

  update(dt, playerPos, biomeKey = 'meadow', timeController = null, isPlaying = true) {
    this.time += dt;
    if (timeController) { this.timeOfDay = timeController.update(dt, isPlaying); this.dayCount = timeController.dayCount; }
    else if (isPlaying) { this.timeOfDay += dt / this.dayDurationSec; if (this.timeOfDay >= 1) { this.timeOfDay -= 1; this.dayCount++; } }

    const angle = (this.timeOfDay - 0.25) * Math.PI * 2;
    this._sunDir.set(Math.cos(angle) * 0.85, Math.sin(angle), 0.42).normalize();
    this._negSunDir.copy(this._sunDir).negate();
    const elev = this._sunDir.y, dayF = smoothstep(-0.18, 0.28, elev), sunset = Math.exp(-Math.pow(elev / 0.18, 2.0));

    this.skyUniforms.uSunDir.value.copy(this._sunDir); this.skyUniforms.uMoonDir.value.copy(this._negSunDir);
    this.skyUniforms.uTime.value = this.time; this.skyUniforms.uStarFade.value = smoothstep(0.32, 0.88, 1 - dayF);
    this.cloudUniforms.uTime.value = this.time; this.cloudUniforms.uDayFactor.value = dayF; this.cloudUniforms.uSunset.value = sunset;

    this._fogTarget.copy(this._nightFog).lerp(BIOME_FOG[biomeKey] || BIOME_FOG.meadow, dayF).lerp(this._sunsetFog, sunset * 0.48);
    this.fog.color.lerp(this._fogTarget, Math.min(1, dt * 1.4));
    this.fog.density = (0.00072 + (1 - dayF) * 0.00045 + (biomeKey === 'volcanic' ? 0.00035 : 0)) * (this.settings.fogDensityScale || 1);

    this._sunOffset.copy(elev >= -0.05 ? this._sunDir : this._negSunDir).multiplyScalar(140);
    if (playerPos) {
      this.sunLight.position.copy(playerPos).add(this._sunOffset);
      this.sunLight.target.position.copy(playerPos); this.sunLight.target.updateMatrixWorld();
      this.skyDome.position.copy(playerPos); this.cloudLayer.position.set(playerPos.x, 420, playerPos.z);
      this._dofFocusPoint.set(playerPos.x, playerPos.y + 1.65, playerPos.z);
      this.bokehPass.uniforms.focus.value = Math.max(this.camera.near + 0.1, this.camera.position.distanceTo(this._dofFocusPoint));
    }
    this.sunLight.color.copy(elev >= -0.05 ? this._tmpColor.copy(this._sunNeutral).lerp(this._sunWarm, sunset * 0.65) : this._tmpColor.copy(this._moonTint));
    this.sunLight.intensity = elev >= -0.05 ? (0.65 + Math.max(0, elev) * 1.25) : 0.42;
    this.hemiLight.intensity = 0.34 + dayF * 0.62;

    this.waterUniforms.uTime.value = this.time; this.waterUniforms.uSunDir.value.copy(this._sunDir);
    this.waterUniforms.uSunColor.value.copy(this.sunLight.color); this.waterUniforms.uSkyColor.value.copy(this.fog.color);
    this.waterUniforms.uFogColor.value.copy(this.fog.color); this.waterUniforms.uFogDensity.value = this.fog.density;
  }

  render() {
    const start = performance.now();
    this.renderer.info.reset();
    this.composer.render();
    this.lastRenderMs = performance.now() - start;
  }
  dispose() { this.heightTex?.dispose(); this.bokehPass?.dispose?.(); this.composer?.dispose(); }
}
