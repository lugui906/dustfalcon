// 尘隼行动 DUSTFALCON — 3D 战场场景、地图搭建与战斗特效
import * as THREE from 'three';
import { MAP } from '../shared/gameData.js';
import { buildColliders } from './physics.js';
import * as TX from './textures.js';
import { createEnvironment } from './env.js';

const SUN_DIR = new THREE.Vector3(38, 52, 22).normalize();

function shadow(mesh, cast = true, receive = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

function cloneTex(t, rx, ry) {
  const c = t.clone();
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

function bannerCanvas() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#10161a';
  ctx.fillRect(0, 0, 1024, 192);
  ctx.fillStyle = '#ffb44a';
  ctx.fillRect(0, 0, 1024, 6);
  ctx.fillRect(0, 186, 1024, 6);
  // 隼形徽记
  ctx.save();
  ctx.translate(46, 20);
  ctx.scale(2.4, 2.4);
  ctx.fillStyle = '#ffb44a';
  ctx.fill(new Path2D('M10 38 L30 12 L36 28 L55 22 L41 39 L49 52 L31 45 L18 55 L23 41 Z'));
  ctx.fillStyle = '#10161a';
  ctx.beginPath();
  ctx.arc(31, 31, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff6e4';
  ctx.font = '700 74px "DejaVu Sans Condensed", "Arial Narrow", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('DUSTFALCON', 230, 82);
  ctx.fillStyle = '#ffb44a';
  ctx.font = '700 34px "Microsoft YaHei", "WenQuanYi Zen Hei", sans-serif';
  ctx.fillText('尘 隼 行 动  ·  SECTOR 07', 234, 148);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function holeTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(8,8,8,0.95)');
  g.addColorStop(0.28, 'rgba(20,18,16,0.85)');
  g.addColorStop(0.55, 'rgba(60,50,40,0.35)');
  g.addColorStop(1, 'rgba(60,50,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xc89b6c, 46, 430);

    // 环境反射贴图：没有它，金属材质（集装箱、枪身）会反射成纯黑
    this.envTex = createEnvironment(this.renderer);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.62;

    this.camera = new THREE.PerspectiveCamera(90, window.innerWidth / window.innerHeight, 0.08, 700);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.colliders = buildColliders();
    this.time = 0;
    this.tex = {
      sand: TX.sandTexture(),
      concrete: TX.concreteTexture(2),
      crate: TX.crateTexture(),
      wall: TX.wallTexture(),
      burlap: TX.burlapTexture(),
      metal: TX.metalTexture(),
      glow: TX.glowTexture(),
    };
    this.materials = {};
    this.beacons = [];
    this.blinkLights = [];

    this._buildLights();
    this._buildSky();
    this._buildGround();
    this._buildWalls();
    this._buildObstacles();
    this._buildDecor();
    this._initEffects();
    this._initAmbientDust();
  }

  _buildLights() {
    const scene = this.scene;
    const hemi = new THREE.HemisphereLight(0xc4d8f5, 0xa98a60, 1.15);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe0b2, 2.55);
    sun.position.copy(SUN_DIR).multiplyScalar(78);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -46;
    sun.shadow.camera.right = 46;
    sun.shadow.camera.top = 46;
    sun.shadow.camera.bottom = -46;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 180;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.035;
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;

    const rim = new THREE.DirectionalLight(0x86b4ff, 0.75);
    rim.position.set(-40, 26, -34);
    scene.add(rim);
    // 阴影侧补光：避免集装箱/枪身背光面死黑
    const fill = new THREE.DirectionalLight(0xffd8b0, 0.32);
    fill.position.set(-30, 18, 30);
    scene.add(fill);
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(440, 32, 18);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x3a6089) },
        horizonColor: { value: new THREE.Color(0xf0b777) },
        bottomColor: { value: new THREE.Color(0xc2946a) },
        sunDir: { value: SUN_DIR.clone() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDir = wp.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -1.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.42));
          col = mix(col, bottomColor, smoothstep(0.0, -0.3, h));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          col += vec3(1.0, 0.72, 0.42) * pow(sd, 42.0) * 0.85;
          col += vec3(1.0, 0.86, 0.62) * pow(sd, 5.0) * 0.24;
          // 地平线附近的暖色尘霭带，避免天空上冷下暖的割裂感
          float haze = exp(-abs(h) * 9.0);
          col = mix(col, vec3(0.95, 0.75, 0.52), haze * 0.22);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(geo, mat);
    dome.frustumCulled = false;
    this.scene.add(dome);
    this.skyDome = dome;

    // 太阳光晕
    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tex.glow,
        color: 0xfff0c8,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    sunSprite.position.copy(SUN_DIR).multiplyScalar(400);
    sunSprite.scale.set(110, 110, 1);
    this.scene.add(sunSprite);

    // 远景台地：平顶方山，压暗并入雾，避免亮色圆包显得突兀
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x5d483a, roughness: 1, metalness: 0 });
    const rockMat2 = new THREE.MeshStandardMaterial({ color: 0x6a5242, roughness: 1, metalness: 0 });
    let s = 1337;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 30; i++) {
      const ang = (i / 30) * Math.PI * 2 + rnd() * 0.14;
      const dist = 230 + rnd() * 120;
      const h = 30 + rnd() * 46;
      const r = 34 + rnd() * 52;
      const g = new THREE.CylinderGeometry(r * (0.5 + rnd() * 0.16), r, h, 9, 2);
      // 让侧面略带不规则起伏，轮廓不像规则圆柱
      const pa = g.attributes.position;
      for (let k = 0; k < pa.count; k++) {
        const kx = pa.getX(k), kz = pa.getZ(k), ky = pa.getY(k);
        const n = Math.sin(kx * 0.11 + i * 1.7) + Math.cos(kz * 0.09 - i * 0.9);
        pa.setX(k, kx + (n * 0.035) * kx);
        pa.setZ(k, kz + (n * 0.035) * kz);
        pa.setY(k, ky + Math.sin(ang * 3 + k) * 0.8);
      }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, rnd() > 0.5 ? rockMat : rockMat2);
      m.position.set(Math.cos(ang) * dist, h / 2 - 4, Math.sin(ang) * dist);
      m.rotation.y = rnd() * 6.28;
      this.scene.add(m);
      // 山脚薄雾带：一层干燥雾色圆台，把台地和地面衔接起来
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 1.25, r * 1.45, 6, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xd8a878, transparent: true, opacity: 0.32, depthWrite: false, fog: false }),
      );
      skirt.position.set(m.position.x, 2.5, m.position.z);
      this.scene.add(skirt);
    }
  }

  _buildGround() {
    const tex = cloneTex(this.tex.sand, 78, 78);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0, color: 0xffffff });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(640, 640), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // 场地区域标线
    const lineMat = new THREE.MeshStandardMaterial({
      color: 0xe8c14e,
      roughness: 0.8,
      transparent: true,
      opacity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const hw = MAP.half - 0.6;
    const mk = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, z);
      this.scene.add(m);
    };
    mk(hw * 2, 0.16, 0, hw);
    mk(hw * 2, 0.16, 0, -hw);
    mk(0.16, hw * 2, hw, 0);
    mk(0.16, hw * 2, -hw, 0);

    // 中央圆环
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 5.85, 64), lineMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.022;
    this.scene.add(ring);

    // 沙丘起伏（场外）
    const duneMat = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.sand, 16, 16), roughness: 1, color: 0xe4c899 });
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + 0.2;
      const dist = 78 + (i % 3) * 16;
      const dune = new THREE.Mesh(new THREE.SphereGeometry(26 + (i % 4) * 7, 12, 8), duneMat);
      dune.scale.set(1.5, 0.16, 1);
      dune.position.set(Math.cos(ang) * dist, -1.5, Math.sin(ang) * dist);
      dune.rotation.y = ang + 1.2;
      dune.receiveShadow = true;
      this.scene.add(dune);
    }
  }

  _buildWalls() {
    const hw = MAP.wallHalf;
    const H = 6.4;
    const wallMatLong = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.wall, 9, 1), roughness: 0.92, metalness: 0.04 });
    const wallMatSide = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.wall, 9, 1), roughness: 0.92, metalness: 0.04 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x3a3d3c, roughness: 0.7, metalness: 0.3 });
    const W = (hw + 0.8) * 2;

    const sides = [
      { x: 0, z: -hw, ry: 0, mat: wallMatLong },
      { x: 0, z: hw, ry: Math.PI, mat: wallMatLong },
      { x: -hw, z: 0, ry: Math.PI / 2, mat: wallMatSide },
      { x: hw, z: 0, ry: -Math.PI / 2, mat: wallMatSide },
    ];
    for (const sd of sides) {
      const wall = shadow(new THREE.Mesh(new THREE.BoxGeometry(W, H, 1.5), sd.mat));
      wall.position.set(sd.x, H / 2, sd.z);
      wall.rotation.y = sd.ry;
      this.scene.add(wall);
      const cap = shadow(new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.22, 1.9), capMat));
      cap.position.set(sd.x, H + 0.1, sd.z);
      cap.rotation.y = sd.ry;
      this.scene.add(cap);

      // 墙面支撑柱
      for (let i = -4; i <= 4; i++) {
        const px = i * 7.2;
        const post = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.55, H + 0.5, 0.7), capMat));
        post.position.set(sd.x + Math.cos(sd.ry) * px, H / 2, sd.z - Math.sin(sd.ry) * px);
        post.rotation.y = sd.ry;
        this.scene.add(post);
      }
    }

    // 角落哨塔
    const towerMat = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.concrete, 2, 2), roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x383c3d, roughness: 0.6, metalness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0e1a22, roughness: 0.15, metalness: 0.7, emissive: 0x2a1b08, emissiveIntensity: 0.8 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(sx * (hw + 0.5), 0, sz * (hw + 0.5));
        const base = shadow(new THREE.Mesh(new THREE.BoxGeometry(4.2, 9, 4.2), towerMat));
        base.position.y = 4.5;
        g.add(base);
        const roof = shadow(new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.35, 4.9), roofMat));
        roof.position.y = 9.15;
        g.add(roof);
        // 瞭望窗
        const win = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.1, 0.15), glassMat);
        win.position.set(-sx * 0.6, 7.2, -sz * 2.08);
        g.add(win);
        const win2 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.1, 0.15), glassMat);
        win2.position.set(-sx * 2.08, 7.2, -sz * 0.6);
        win2.rotation.y = Math.PI / 2;
        g.add(win2);
        // 天线
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 5, 6), roofMat);
        mast.position.set(0.8, 11.5, 0.6);
        g.add(mast);
        this.scene.add(g);
        this.blinkLights.push({ obj: mast, y: 14.05, phase: Math.random() * 6.28 });
      }
    }
    this._wallBanners(hw);
  }

  _wallBanners(hw) {
    const tex = bannerCanvas();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, emissive: 0x1a1208, emissiveIntensity: 0.35 });
    const geo = new THREE.PlaneGeometry(11.5, 2.15);
    const defs = [
      { x: 0, z: -hw + 0.78, ry: 0 },
      { x: 0, z: hw - 0.78, ry: Math.PI },
      { x: -hw + 0.78, z: 0, ry: Math.PI / 2 },
      { x: hw - 0.78, z: 0, ry: -Math.PI / 2 },
    ];
    for (const d of defs) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(d.x, 4.6, d.z);
      m.rotation.y = d.ry;
      this.scene.add(m);
    }
  }

  _buildObstacles() {
    for (const o of MAP.obstacles) {
      let g;
      const y0 = o.y || 0;
      if (o.kind === 'container') g = this._makeContainer(o);
      else if (o.kind === 'crate') g = this._makeCrate(o);
      else if (o.kind === 'concrete') g = this._makeConcrete(o);
      else if (o.kind === 'sandbag') g = this._makeSandbag(o);
      else if (o.kind === 'bunker') g = this._makeBunker(o);
      else if (o.kind === 'truck') g = this._makeTruck(o);
      else g = this._makeCrate(o);
      g.position.set(o.x, y0, o.z);
      g.traverse((m) => {
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      this.scene.add(g);
    }
  }

  _makeContainer(o) {
    const g = new THREE.Group();
    if (o.d > o.w) g.rotation.y = Math.PI / 2;
    const L = Math.max(o.w, o.d);
    const Wd = Math.min(o.w, o.d);
    const H = o.h;
    const hex = '#' + (o.color ?? 0x8f3b2e).toString(16).padStart(6, '0');
    const mat = new THREE.MeshStandardMaterial({ map: TX.containerTexture(hex), roughness: 0.58, metalness: 0.22 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(L - 0.1, H - 0.12, Wd - 0.1), mat);
    body.position.y = H / 2;
    g.add(body);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x252b2d, roughness: 0.55, metalness: 0.55 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, H, 0.16), frameMat);
        post.position.set(sx * (L / 2 - 0.08), H / 2, sz * (Wd / 2 - 0.08));
        g.add(post);
      }
    }
    for (const sz of [-1, 1]) {
      for (const sy of [0.07, H - 0.07]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(L, 0.14, 0.12), frameMat);
        rail.position.set(0, sy, sz * (Wd / 2 - 0.06));
        g.add(rail);
      }
    }
    for (let i = 0; i < 7; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, Wd - 0.22), frameMat);
      rib.position.set(-L / 2 + 0.6 + i * ((L - 1.2) / 6), H - 0.02, 0);
      g.add(rib);
    }
    // 端部门锁杆
    for (const dz of [-0.26, 0.26]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, H * 0.86, 6), frameMat);
      rod.position.set(L / 2 + 0.02, H / 2, dz * Wd);
      g.add(rod);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.3), frameMat);
      handle.position.set(L / 2 + 0.06, H * 0.52, dz * Wd);
      g.add(handle);
    }
    return g;
  }

  _makeCrate(o) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      map: cloneTex(this.tex.crate, Math.max(1, Math.round(o.w / 1.5)), Math.max(1, Math.round(o.h / 1.2))),
      roughness: 0.84,
      metalness: 0.04,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(o.w - 0.05, o.h - 0.04, o.d - 0.05), mat);
    body.position.y = o.h / 2;
    g.add(body);
    const batten = new THREE.MeshStandardMaterial({ color: 0x5b4226, roughness: 0.86, metalness: 0.03 });
    const bt = 0.09;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const v = new THREE.Mesh(new THREE.BoxGeometry(bt, o.h, bt), batten);
        v.position.set(sx * (o.w / 2 - bt / 2), o.h / 2, sz * (o.d / 2 - bt / 2));
        g.add(v);
      }
    }
    for (const sy of [bt / 2, o.h - bt / 2]) {
      for (const sz of [-1, 1]) {
        const hbar = new THREE.Mesh(new THREE.BoxGeometry(o.w, bt, bt), batten);
        hbar.position.set(0, sy, sz * (o.d / 2 - bt / 2));
        g.add(hbar);
      }
      for (const sx of [-1, 1]) {
        const hbar2 = new THREE.Mesh(new THREE.BoxGeometry(bt, bt, o.d), batten);
        hbar2.position.set(sx * (o.w / 2 - bt / 2), sy, 0);
        g.add(hbar2);
      }
    }
    // 金属包角
    const steel = new THREE.MeshStandardMaterial({ color: 0x3c4245, roughness: 0.5, metalness: 0.65 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.1, 0.17), steel);
        cap.position.set(sx * (o.w / 2 - 0.085), o.h - 0.03, sz * (o.d / 2 - 0.085));
        g.add(cap);
      }
    }
    return g;
  }

  _makeConcrete(o) {
    const g = new THREE.Group();
    const rep = Math.max(1, Math.round(Math.max(o.w, o.d) / 2.2));
    const mat = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.concrete, rep, 1), roughness: 0.93, metalness: 0.02 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(o.w, 0.36, o.d), mat);
    base.position.y = 0.18;
    g.add(base);
    const topH = o.h - 0.36;
    const longX = o.w >= o.d;
    const top = new THREE.Mesh(new THREE.BoxGeometry(longX ? o.w * 0.96 : o.w * 0.54, topH, longX ? o.d * 0.54 : o.d * 0.96), mat);
    top.position.y = 0.36 + topH / 2;
    g.add(top);
    // 磨损警示条
    const stripe = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.8 });
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(longX ? o.w * 0.22 : 0.02, 0.1, longX ? 0.02 : o.d * 0.22), stripe);
      st.position.set(longX ? s * o.w * 0.28 : s * o.w * 0.275, o.h - 0.16, longX ? s * o.d * 0.275 : s * o.d * 0.28);
      g.add(st);
    }
    return g;
  }
  _makeSandbag(o) {
    const g = new THREE.Group();
    const longX = o.w >= o.d;
    const L = longX ? o.w : o.d;
    const Wd = longX ? o.d : o.w;
    const bagMat = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.burlap, 2, 1), roughness: 0.96, metalness: 0 });
    const bagGeo = new THREE.SphereGeometry(0.5, 8, 6);
    const inner = new THREE.Group();
    if (!longX) inner.rotation.y = Math.PI / 2;
    const rows = 3;
    const rowH = o.h / rows;
    const count = Math.max(2, Math.round(L / 0.5));
    const step = L / count;
    let r = 7;
    const rnd = () => {
      r = (r * 1664525 + 1013904223) >>> 0;
      return r / 4294967296;
    };
    for (let row = 0; row < rows; row++) {
      const y = rowH * (row + 0.5);
      for (let i = 0; i < count; i++) {
        const bag = new THREE.Mesh(bagGeo, bagMat);
        let x = -L / 2 + step * (i + 0.5) + (row % 2 ? step * 0.5 : 0);
        if (row % 2 && x > L / 2 - step * 0.5) x = L / 2 - step * 0.5;
        bag.scale.set(step * 1.12, rowH * 1.1, Wd * 0.92);
        bag.position.set(x, y, (rnd() - 0.5) * 0.08);
        bag.rotation.y = (rnd() - 0.5) * 0.14;
        inner.add(bag);
      }
    }
    g.add(inner);
    return g;
  }

  _makeBunker(o) {
    const g = new THREE.Group();
    const W = o.w, D = o.d, H = o.h;
    const baseH = H - 0.3;
    const cMat = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.concrete, 3, 2), roughness: 0.92, metalness: 0.03 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(W, baseH, D), cMat);
    base.position.y = baseH / 2;
    g.add(base);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, 0.3, D + 0.8), new THREE.MeshStandardMaterial({ color: 0x4a4d4a, roughness: 0.85 }));
    slab.position.y = baseH + 0.15;
    g.add(slab);
    const steel = new THREE.MeshStandardMaterial({ color: 0x2b3134, roughness: 0.5, metalness: 0.6 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1b2022, roughness: 0.6, metalness: 0.45 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xffb44a, emissive: 0xff8a20, emissiveIntensity: 0.75, roughness: 0.4 });
    for (const sz of [-1, 1]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 2.15, 0.08), darkSteel);
      frame.position.set(0, 1.08, sz * (D / 2 + 0.01));
      g.add(frame);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.92, 0.08), steel);
      door.position.set(0, 0.98, sz * (D / 2 + 0.06));
      g.add(door);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.04), amber);
      bar.position.set(0.32, 1.32, sz * (D / 2 + 0.11));
      g.add(bar);
      for (const sx of [-1, 1]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.34, 0.09), darkSteel);
        vent.position.set(sx * 1.25, 2.1, sz * (D / 2 + 0.02));
        g.add(vent);
      }
    }
    // 侧面百叶窗
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const louver = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 1.4), darkSteel);
        louver.position.set(sx * (W / 2 + 0.02), 1.8 + i * 0.16, 0);
        g.add(louver);
      }
    }
    // 顶部设备
    const eq = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.55, 0.95), steel);
    eq.position.set(-0.8, H + 0.28, 0.55);
    g.add(eq);
    const eq2 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.32, 0.6), darkSteel);
    eq2.position.set(0.55, H + 0.16, 0.9);
    g.add(eq2);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.065, 2.9, 6), steel);
    mast.position.set(1.3, H + 1.45, -1.2);
    g.add(mast);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.045, 0.045), steel);
    cross.position.set(1.3, H + 2.25, -1.2);
    g.add(cross);
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.6),
      new THREE.MeshStandardMaterial({ color: 0xbfc3c0, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }),
    );
    dish.position.set(1.3, H + 1.85, -1.62);
    dish.rotation.x = -1.15;
    g.add(dish);
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2a1a, emissiveIntensity: 2.2, roughness: 0.4 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), beaconMat);
    beacon.position.set(1.3, H + 2.92, -1.2);
    g.add(beacon);
    this.beacons.push({ mat: beaconMat, phase: 0 });
    return g;
  }

  _makeTruck(o) {
    const g = new THREE.Group();
    const W = o.w,
      D = o.d;
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4c5447, roughness: 0.78, metalness: 0.18 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c2123, roughness: 0.7, metalness: 0.3 });
    const canvas = new THREE.MeshStandardMaterial({ map: cloneTex(this.tex.burlap, 4, 2), color: 0x857d62, roughness: 0.95 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x14222c, roughness: 0.12, metalness: 0.8, emissive: 0x1c1408, emissiveIntensity: 0.5 });
    const tire = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.95 });
    const hub = new THREE.MeshStandardMaterial({ color: 0x6b6f66, roughness: 0.6, metalness: 0.4 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.26, D * 0.94), dark);
    chassis.position.y = 0.78;
    g.add(chassis);

    const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.32, 14);
    const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.34, 10);
    for (const zz of [-D / 2 + 1.35, D / 2 - 2.0, D / 2 - 1.05]) {
      for (const sx of [-1, 1]) {
        const wm = new THREE.Mesh(wheelGeo, tire);
        wm.rotation.z = Math.PI / 2;
        wm.position.set(sx * (W / 2 - 0.16), 0.46, zz);
        g.add(wm);
        const hm = new THREE.Mesh(hubGeo, hub);
        hm.rotation.z = Math.PI / 2;
        hm.position.set(sx * (W / 2 - 0.16), 0.46, zz);
        g.add(hm);
      }
    }

    const cabZ = -D / 2 + 0.95;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 1.25, 1.55), bodyMat);
    cab.position.set(0, 1.42, cabZ);
    g.add(cab);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.12, 0.9), bodyMat);
    roof.position.set(0, 2.06, cabZ + 0.1);
    g.add(roof);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.58, 0.6), bodyMat);
    hood.position.set(0, 1.08, -D / 2 + 0.28);
    g.add(hood);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(W * 0.74, 0.5, 0.04), glass);
    ws.position.set(0, 1.7, cabZ - 0.79);
    g.add(ws);
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.9), glass);
      sw.position.set(sx * (W * 0.445), 1.7, cabZ);
      g.add(sw);
    }
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, 0.22, 0.2), dark);
    bumper.position.set(0, 0.66, -D / 2 + 0.06);
    g.add(bumper);
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffd27a, emissiveIntensity: 0.9, roughness: 0.3 });
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), lightMat);
      hl.rotation.x = Math.PI / 2;
      hl.position.set(sx * W * 0.32, 1.1, -D / 2 + 0.02);
      g.add(hl);
    }

    const bedZ = D * 0.17;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.2, D * 0.62), bodyMat);
    bed.position.set(0, 1.03, bedZ);
    g.add(bed);
    const tarpR = W * 0.465;
    const tarp = new THREE.Mesh(new THREE.CylinderGeometry(tarpR, tarpR, D * 0.59, 16), canvas);
    tarp.rotation.x = Math.PI / 2;
    tarp.scale.set(1, 1, 0.4);
    tarp.position.set(0, 1.13 + tarpR * 0.4, bedZ);
    g.add(tarp);
    for (let i = 0; i < 4; i++) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(tarpR + 0.015, 0.025, 4, 18), dark);
      strap.position.set(0, 1.13 + tarpR * 0.4, bedZ - D * 0.28 + i * (D * 0.56 / 3));
      strap.scale.set(1, 0.4, 1);
      g.add(strap);
    }
    // 排气管
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 8), dark);
    pipe.position.set(W * 0.42, 1.75, cabZ + 0.85);
    g.add(pipe);
    return g;
  }

  _buildDecor() {
    // 油桶
    const barrelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 14);
    const barrelDefs = [
      [-30.2, -28.4, 0x9b3a2b], [-30.2, -27.5, 0x2e5f78], [-29.2, -28.9, 0x9b3a2b],
      [30.1, 29.1, 0x8a6a2f], [29.3, 29.9, 0x9b3a2b],
      [30.0, -29.0, 0x2e5f78], [29.1, -29.8, 0x9b3a2b],
      [-29.9, 29.4, 0x8a6a2f], [-29.2, 29.0, 0x2e5f78],
      [9.6, 29.8, 0x9b3a2b], [-9.6, -29.8, 0x2e5f78],
    ];
    for (const [x, z, c] of barrelDefs) {
      const mat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0.35 });
      const b = new THREE.Mesh(barrelGeo, mat);
      b.position.set(x, 0.45, z);
      b.castShadow = true;
      b.receiveShadow = true;
      this.scene.add(b);
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.305, 0.305, 0.05, 14),
        new THREE.MeshStandardMaterial({ color: 0x25292b, roughness: 0.6, metalness: 0.4 }),
      );
      band.position.set(x, 0.62, z);
      this.scene.add(band);
    }
    // 四角照明灯杆
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a4042, roughness: 0.55, metalness: 0.55 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff4d0, emissive: 0xffe0a0, emissiveIntensity: 1.6, roughness: 0.3 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 10.5, 8), poleMat);
        pole.position.y = 5.25;
        g.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.12), poleMat);
        arm.position.set(-sx * 0.8, 10.4, 0);
        g.add(arm);
        const head = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.16, 0.5), poleMat);
        head.position.set(-sx * 1.55, 10.28, 0);
        g.add(head);
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.05, 0.4), lampMat);
        lens.position.set(-sx * 1.55, 10.18, 0);
        g.add(lens);
        g.position.set(sx * 31.0, 0, sz * 31.0);
        this.scene.add(g);
        this.blinkLights.push({ lamp: lens, phase: Math.random() * 6 });
      }
    }
  }

  _initEffects() {
    // 曳光弹
    this.tracers = [];
    const tGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const m = new THREE.Mesh(tGeo, mat);
      m.visible = false;
      m.frustumCulled = false;
      this.scene.add(m);
      this.tracers.push({ mesh: m, mat, life: 0, maxLife: 0.001 });
    }
    this.tracerCursor = 0;
    // 火花 / 碎屑粒子
    const P = 260;
    this.pCount = P;
    const pos = new Float32Array(P * 3);
    const col = new Float32Array(P * 3);
    for (let i = 0; i < P; i++) pos[i * 3 + 1] = -100;
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.pMat = new THREE.PointsMaterial({
      size: 0.085, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, sizeAttenuation: true, map: this.tex.glow, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(pGeo, this.pMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
    this.particles = [];
    for (let i = 0; i < P; i++) this.particles.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, r: 1, g: 1, b: 1 });
    this.pCursor = 0;
    // 尘土烟雾精灵
    this.puffs = [];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xd9bd93, transparent: true, opacity: 0, depthWrite: false });
      const s = new THREE.Sprite(mat);
      s.visible = false;
      this.scene.add(s);
      this.puffs.push({ sprite: s, mat, life: 0, maxLife: 1, grow: 1 });
    }
    this.puffCursor = 0;
    // 弹孔贴花
    const holeTex = holeTexture();
    const hGeo = new THREE.PlaneGeometry(0.11, 0.11);
    this.decals = [];
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
      const m = new THREE.Mesh(hGeo, mat);
      m.visible = false;
      this.scene.add(m);
      this.decals.push({ mesh: m, mat, life: 0 });
    }
    this.decalCursor = 0;
    this.flashLight = new THREE.PointLight(0xffc070, 0, 10, 2);
    this.scene.add(this.flashLight);
    this.flashLife = 0;
  }
  _initAmbientDust() {
    // 低空扬尘：细小的暖沙色颗粒，贴着地面飘动（不再飞到高空变成“星星”）
    const N = 240;
    const pos = new Float32Array(N * 3);
    this.dustVel = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = 0.15 + Math.random() * 3.8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
      this.dustVel[i * 3] = 0.5 + Math.random() * 0.8;
      this.dustVel[i * 3 + 1] = (Math.random() - 0.5) * 0.06;
      this.dustVel[i * 3 + 2] = 0.15 + Math.random() * 0.3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: this.tex.glow, color: 0xbfa27e, size: 0.07, transparent: true,
      opacity: 0.42, depthWrite: false, sizeAttenuation: true, blending: THREE.NormalBlending,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }
  spawnTracer(from, to, color = 0xffd27a) {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return;
    t.mesh.position.set(from.x + dx / 2, from.y + dy / 2, from.z + dz / 2);
    t.mesh.lookAt(to.x, to.y, to.z);
    t.mesh.scale.set(0.011, 0.011, len);
    t.mesh.visible = true;
    t.mat.color.setHex(color);
    t.mat.opacity = 0.55;
    t.life = t.maxLife = 0.06;
  }
  flashAt(x, y, z, intensity = 6) {
    this.flashLight.position.set(x, y, z);
    this.flashLight.intensity = intensity;
    this.flashLife = 0.06;
  }
  spawnSparks(x, y, z, nx, ny, nz, r = 1, g = 0.72, b = 0.32, count = 6, speed = 3.4) {
    const pa = this.points.geometry.attributes.position;
    const ca = this.points.geometry.attributes.color;
    for (let i = 0; i < count; i++) {
      const idx = this.pCursor;
      this.pCursor = (this.pCursor + 1) % this.pCount;
      const p = this.particles[idx];
      p.vx = nx * speed * (0.4 + Math.random()) + (Math.random() - 0.5) * speed;
      p.vy = ny * speed * (0.4 + Math.random()) + Math.random() * speed * 0.9;
      p.vz = nz * speed * (0.4 + Math.random()) + (Math.random() - 0.5) * speed; p.life = 0.2 + Math.random() * 0.32; p.maxLife = p.life; p.r = r; p.g = g; p.b = b;
      pa.setXYZ(idx, x, y, z); ca.setXYZ(idx, r, g, b); } pa.needsUpdate = true; ca.needsUpdate = true; }
  decalAt(x, y, z, nx, ny, nz) { const d = this.decals[this.decalCursor]; this.decalCursor = (this.decalCursor + 1) % this.decals.length; d.mesh.position.set(x + nx * 0.015, y + ny * 0.015, z + nz * 0.015); d.mesh.lookAt(x + nx, y + ny, z + nz); d.mesh.visible = true; d.life = 30; d.mat.opacity = 1; }
  impact(x, y, z, nx, ny, nz, kind = 'ground', playerHit = false) {
    const metal = kind === 'container' || kind === 'truck' || kind === 'bunker' || kind === 'wall';
    this.spawnSparks(x, y, z, nx, ny, nz, 1, 0.72, 0.34, playerHit ? 2 : metal ? 8 : 4, 3.2);
    if (!playerHit) { const s = this.puffs[this.puffCursor]; this.puffCursor = (this.puffCursor + 1) % this.puffs.length;
      s.sprite.position.set(x + nx * 0.1, y + ny * 0.1, z + nz * 0.1); s.life = 0.5 + Math.random() * 0.25; s.maxLife = s.life;
      s.grow = 1.1; s.sprite.visible = true; this.decalAt(x, y, z, nx, ny, nz); }
    if (metal || playerHit) this.flashAt(x + nx * 0.3, y + ny * 0.3, z + nz * 0.3, 1.6); }
  update(dt, time, focus) { this.time = time;
    for (const t of this.tracers) { if (!t.mesh.visible) continue; t.life -= dt; if (t.life <= 0) { t.mesh.visible = false; continue; } t.mat.opacity = (t.life / t.maxLife) * 0.6; }
    const pa = this.points.geometry.attributes.position; const paArr = pa.array;
    for (let i = 0; i < this.pCount; i++) {
      const p = this.particles[i]; if (p.life <= 0) continue;
      p.life -= dt; if (p.life <= 0) { paArr[i * 3 + 1] = -100; continue; }
      p.vy -= 9.5 * dt; paArr[i * 3] += p.vx * dt; paArr[i * 3 + 1] += p.vy * dt; paArr[i * 3 + 2] += p.vz * dt;
    }
    pa.needsUpdate = true;
    for (const s of this.puffs) { if (!s.sprite.visible) continue; s.life -= dt; if (s.life <= 0) { s.sprite.visible = false; continue; } const k = 1 - s.life / s.maxLife; s.mat.opacity = (1 - k) * 0.5; const size = 0.25 + k * s.grow * 1.5; s.sprite.scale.set(size, size, 1); }
    for (const d of this.decals) { if (!d.mesh.visible) continue; d.life -= dt; if (d.life <= 0) { d.mesh.visible = false; continue; } if (d.life < 3) d.mat.opacity = d.life / 3; }
    if (this.flashLife > 0) { this.flashLife -= dt; this.flashLight.intensity *= Math.max(0, 1 - dt * 18); if (this.flashLife <= 0) this.flashLight.intensity = 0; }
    for (const b of this.beacons) b.mat.emissiveIntensity = 1.2 + 1.6 * Math.max(0, Math.sin(time * 3.2 + b.phase));
    for (const b of this.blinkLights) { if (b.lamp) { b.lamp.material.emissiveIntensity = 0.75 + 0.45 * Math.sin(time * 2 + b.phase); b.lamp.material.color.setHex(0xfff1c0); } }
    const dp = this.dust.geometry.attributes.position; const arr = dp.array; const dv = this.dustVel;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] += dv[i] * dt; arr[i + 1] += dv[i + 1] * dt; arr[i + 2] += dv[i + 2] * dt;
      if (arr[i] > 30) arr[i] -= 60; if (arr[i + 2] > 30) arr[i + 2] -= 60;
      if (arr[i + 1] < 0.12) arr[i + 1] = 3.9; if (arr[i + 1] > 4.0) arr[i + 1] = 0.2;
    }
    dp.needsUpdate = true;
    // 扬尘跟随镜头，任何角落都有近处浮尘
    if (focus && Number.isFinite(focus.x) && Number.isFinite(focus.z)) this.dust.position.set(focus.x, 0, focus.z);
  }
  resize(w, h) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  render(cam) { this.renderer.render(this.scene, cam || this.camera); }
}
