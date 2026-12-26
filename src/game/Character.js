// 尘隼行动 — 远端士兵模型与程序化动画
import * as THREE from 'three';
import { camoTexture, flashTexture } from './textures.js';

const SKIN = 0xb98a66;

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function capsule(r, len, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 8), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export class Character {
  constructor(scene, info) {
    this.scene = scene;
    this.id = info.id;
    this.name = info.name || '';
    this.color = info.color || '#ffb347';
    this.mats = [];
    this.flashMats = [];
    const reg = (m, flash = true) => {
      this.mats.push({ m, e: m.emissive ? m.emissive.getHex() : 0, i: m.emissiveIntensity ?? 1 });
      if (flash) this.flashMats.push(m);
      return m;
    };
    const accent = new THREE.Color(this.color);
    const camo = reg(new THREE.MeshStandardMaterial({ map: camoTexture(), roughness: 0.92 }));
    const vest = reg(new THREE.MeshStandardMaterial({ color: 0x2c2f2b, roughness: 0.8, metalness: 0.08 }));
    const dark = reg(new THREE.MeshStandardMaterial({ color: 0x1d2124, roughness: 0.7, metalness: 0.25 }));
    const skin = reg(new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.7 }));
    const acc = reg(new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55, emissive: accent.clone().multiplyScalar(0.22), emissiveIntensity: 0.7 }));
    const gun = reg(new THREE.MeshStandardMaterial({ color: 0x2b3033, roughness: 0.45, metalness: 0.7 }));
    const boot = reg(new THREE.MeshStandardMaterial({ color: 0x25201b, roughness: 0.85 }));
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    // 双腿：髋关节 + 膝关节
    const mkLeg = (sx) => {
      const hip = new THREE.Group();
      hip.position.set(sx * 0.11, 0.92, 0);
      hip.add(capsule(0.082, 0.3, camo, 0, -0.2, 0));
      if (sx > 0) hip.add(box(0.07, 0.15, 0.1, dark, sx * 0.09, -0.24, 0));
      const knee = new THREE.Group();
      knee.position.set(0, -0.44, 0);
      hip.add(knee);
      knee.add(capsule(0.068, 0.28, camo, 0, -0.18, 0));
      knee.add(box(0.13, 0.1, 0.06, dark, 0, -0.02, -0.075));
      knee.add(box(0.125, 0.1, 0.27, boot, 0, -0.4, -0.045));
      this.body.add(hip);
      return { hip, knee };
    };
    this.legL = mkLeg(-1);
    this.legR = mkLeg(1);
    this.body.add(box(0.34, 0.16, 0.22, camo, 0, 0.97, 0));
    this.body.add(box(0.37, 0.06, 0.24, dark, 0, 1.03, 0));

    this.upper = new THREE.Group();
    this.upper.position.set(0, 0.92, 0);
    this.body.add(this.upper);
    this.upper.add(capsule(0.2, 0.24, camo, 0, 0.3, 0));
    this.upper.add(box(0.46, 0.42, 0.34, vest, 0, 0.33, 0));
    for (const dx of [-0.14, 0, 0.14]) this.upper.add(box(0.11, 0.15, 0.07, dark, dx, 0.21, -0.19));
    for (const sx of [-1, 1]) this.upper.add(box(0.055, 0.5, 0.24, acc, sx * 0.232, 0.3, 0.01));
    this.upper.add(box(0.3, 0.05, 0.02, acc, 0, 0.43, -0.176));
    this.upper.add(box(0.34, 0.4, 0.2, dark, 0, 0.33, 0.26));
    this.upper.add(box(0.3, 0.1, 0.16, camo, 0, 0.57, 0.24));
    this.upper.add(box(0.12, 0.05, 0.03, acc, 0, 0.5, 0.37));

    // 头部：巴拉克拉法面罩 + 战术头盔 + 护目镜
    this.head = new THREE.Group();
    this.head.position.set(0, 0.64, 0);
    this.upper.add(this.head);
    this.head.add(capsule(0.06, 0.05, skin, 0, 0.03, 0));
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), skin);
    headMesh.position.set(0, 0.19, 0);
    headMesh.scale.set(0.92, 1.05, 0.98);
    headMesh.castShadow = true;
    this.head.add(headMesh);
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48), dark);
    mask.position.set(0, 0.19, -0.008);
    mask.scale.set(0.95, 1.02, 0.99);
    this.head.add(mask);
    const helmetMat = reg(new THREE.MeshStandardMaterial({ color: 0x3a3f38, roughness: 0.75 }));
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.168, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), helmetMat);
    helmet.position.set(0, 0.215, 0.006);
    helmet.castShadow = true;
    this.head.add(helmet);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.171, 0.172, 0.038, 14, 1, true), acc);
    band.position.set(0, 0.24, 0.006);
    band.material.side = THREE.DoubleSide;
    this.head.add(band);
    this.head.add(box(0.06, 0.05, 0.09, dark, 0, 0.36, -0.09));
    const lensMat = reg(new THREE.MeshStandardMaterial({ color: 0x0e1a20, roughness: 0.1, metalness: 0.8, emissive: 0x3ad0ff, emissiveIntensity: 0.35 }), false);
    for (const sx of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 10), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(sx * 0.055, 0.22, -0.115);
      this.head.add(lens);
    }
    this.head.add(box(0.19, 0.032, 0.03, dark, 0, 0.22, -0.108));

    // 双臂：持枪姿态
    const mkArm = (sx) => {
      const sh = new THREE.Group();
      sh.position.set(sx * 0.27, 0.485, 0);
      this.upper.add(sh);
      sh.add(capsule(0.07, 0.2, camo, 0, -0.15, 0));
      sh.add(box(0.06, 0.1, 0.13, acc, sx * 0.035, -0.06, 0));
      const el = new THREE.Group();
      el.position.set(0, -0.3, 0);
      sh.add(el);
      el.add(capsule(0.06, 0.2, camo, 0, -0.14, 0));
      el.add(box(0.085, 0.1, 0.09, dark, 0, -0.3, 0));
      return { sh, el };
    };
    this.armR = mkArm(1);
    this.armL = mkArm(-1);
    this.armR.sh.rotation.set(1.05, 0, -0.3);
    this.armR.el.rotation.set(0.45, 0, -0.15);
    this.armL.sh.rotation.set(1.28, 0, 0.55);
    this.armL.el.rotation.set(0.35, 0, 0.25);
    this.weapon = new THREE.Group();
    this.weapon.position.set(0.15, 0.42, -0.22);
    this.upper.add(this.weapon);
    this.gunRifle = new THREE.Group();
    this.gunDmr = new THREE.Group();
    this.weapon.add(this.gunRifle, this.gunDmr);
    this.gunRifle.add(box(0.07, 0.1, 0.42, gun, 0, 0, -0.1));
    this.gunRifle.add(box(0.05, 0.06, 0.34, gun, 0, 0.005, -0.47));
    this.gunRifle.add(box(0.05, 0.16, 0.07, gun, 0, -0.12, -0.08));
    this.gunRifle.add(box(0.06, 0.11, 0.24, gun, 0, -0.01, 0.2));
    const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 6), gun);
    b1.rotation.x = Math.PI / 2;
    b1.position.set(0, 0.01, -0.75);
    this.gunRifle.add(b1);
    this.gunRifle.add(box(0.05, 0.07, 0.09, dark, 0, 0.085, -0.05));
    this.gunRifle.add(box(0.074, 0.025, 0.14, acc, 0, 0.02, -0.2));
    this.gunRifle.add(box(0.05, 0.16, 0.07, gun, 0, -0.12, -0.08));
    this.gunRifle.add(box(0.06, 0.11, 0.24, gun, 0, -0.01, 0.2));
    const rb = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 6), gun);
    rb.rotation.x = Math.PI / 2;
    rb.position.set(0, 0.01, -0.78);
    this.gunRifle.add(rb);
    this.gunDmr.add(box(0.066, 0.1, 0.5, gun, 0, 0, -0.12));
    this.gunDmr.add(box(0.056, 0.075, 0.5, gun, 0, 0, -0.56));
    this.gunDmr.add(box(0.06, 0.13, 0.3, gun, 0, -0.02, 0.26));
    const db = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.36, 6), gun);
    db.rotation.x = Math.PI / 2;
    db.position.set(0, 0.01, -0.98);
    this.gunDmr.add(db);
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.34, 10), gun);
    sc.rotation.x = Math.PI / 2;
    sc.position.set(0, 0.105, -0.12);
    this.gunDmr.add(sc);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.1, 10), gun);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(0, 0.105, -0.31);
    this.gunDmr.add(bell);
    this.gunDmr.add(box(0.07, 0.025, 0.16, acc, 0, 0.2, 0.06));
    this.gunDmr.visible = false;
    const fm = new THREE.SpriteMaterial({ map: flashTexture(), color: 0xffd28a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.muzzle = new THREE.Sprite(fm);
    this.muzzle.position.set(0, 0.02, -0.98);
    this.muzzle.scale.set(0.55, 0.55, 1);
    this.muzzle.visible = false;
    this.weapon.add(this.muzzle);
    this.phase = Math.random() * 6.28;
    this.crouchK = 0;
    this.flashT = 0;
    this.deadK = 0;
    this.muzzleT = 0;
    this.seed = Math.random() * 10;
    scene.add(this.root);
  }
  setWeapon(id) {
    this.gunRifle.visible = id !== 'dmr';
    this.gunDmr.visible = id === 'dmr';
    this.muzzle.position.z = id === 'dmr' ? -1.18 : -0.98;
  }
  muzzleFlash() {
    this.muzzle.visible = true;
    this.muzzleT = 0.055;
    this.muzzle.material.rotation = Math.random() * 6.28;
    this.muzzle.scale.setScalar(0.45 + Math.random() * 0.3);
  }
  flash() {
    this.flashT = 0.1;
  }
  update(dt, time, s) {
    const alive = s.alive !== false;
    this.crouchK += ((s.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 12);
    const speed = Math.min(6.5, s.speed || 0);
    const moving = Math.min(1, speed / 4.6);
    if (moving > 0.05) this.phase += dt * (4.6 + speed * 1.75);
    const swing = Math.sin(this.phase) * 0.72 * moving;
    const c = this.crouchK;
    this.legL.hip.rotation.x = swing - c * 0.95;
    this.legR.hip.rotation.x = -swing - c * 0.95;
    this.legL.knee.rotation.x = Math.max(0, -Math.sin(this.phase - 0.45)) * 1.05 * moving + c * 1.7;
    this.legR.knee.rotation.x = Math.max(0, Math.sin(this.phase - 0.45)) * 1.05 * moving + c * 1.7;
    const bob = Math.abs(Math.sin(this.phase)) * 0.03 * moving;
    this.body.position.y = -0.36 * c + bob;
    this.body.position.x = Math.sin(this.phase) * 0.018 * moving;
    this.upper.rotation.x = THREE.MathUtils.clamp(s.pitch || 0, -1.1, 1.1) * 0.8;
    this.upper.rotation.y = Math.sin(this.phase) * 0.07 * moving;
    this.upper.rotation.z = Math.sin(time * 1.7 + this.seed) * 0.012;
    if (!alive) {
      this.deadK = Math.min(1, this.deadK + dt * 3);
      const e = 1 - (1 - this.deadK) * (1 - this.deadK);
      this.body.rotation.x = -e * 1.5;
      this.body.position.y = -0.36 * c + 0.1 * e;
    } else {
      this.deadK = 0;
      this.body.rotation.x = 0;
    }
    this.armL.sh.rotation.x = 1.28 + Math.sin(this.phase * 0.5) * 0.03 * moving - c * 0.1;
    if (this.muzzleT > 0) {
      this.muzzleT -= dt;
      if (this.muzzleT <= 0) this.muzzle.visible = false;
    }
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.setFlash(true);
    } else if (this.flashT > -0.05) {
      this.setFlash(false);
    }
  }
  setFlash(on) {
    for (const it of this.mats) {
      const hit = on && this.flashMats.includes(it.m);
      it.m.emissive.setHex(hit ? 0xff3a24 : it.e);
      it.m.emissiveIntensity = hit ? 1.0 : it.i;
    }
  }
  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.isMesh || o.isSprite) o.geometry?.dispose?.();
    });
  }
}
