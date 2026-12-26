// 尘隼行动 — 第一人称武器视图模型
import * as THREE from 'three';
import { reticleTexture, flashTexture } from './textures.js';
import { createEnvironment } from './env.js';

function bx(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cy(rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
function alongZ(m, x, y, z) {
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}
export class ViewModel {
  constructor(renderer, envTex) {
    this.scene = new THREE.Scene();
    // 与主场景共用环境贴图，枪身金属不再是一片死黑
    this.scene.environment = envTex || (renderer ? createEnvironment(renderer) : null);
    this.scene.environmentIntensity = 1.15;
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.01, 20);
    const hemi = new THREE.HemisphereLight(0xd8e6ff, 0x5a4632, 1.3);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe8c4, 2.4);
    key.position.set(1.2, 1.6, 0.9);
    this.scene.add(key);
const rim=new THREE.DirectionalLight(0x7fb2ff,1.0);rim.position.set(-1.4,0.4,-1.2);this.scene.add(rim);
const steel=new THREE.MeshStandardMaterial({color:0x2b3134,roughness:0.42,metalness:0.78});const dark=new THREE.MeshStandardMaterial({color:0x15181a,roughness:0.6,metalness:0.5});
const tan=new THREE.MeshStandardMaterial({color:0x77694b,roughness:0.86});const olive=new THREE.MeshStandardMaterial({color:0x4c5442,roughness:0.86});
const glove=new THREE.MeshStandardMaterial({color:0x2d322d,roughness:0.92});const amber=new THREE.MeshStandardMaterial({color:0xffb44a,roughness:0.5,metalness:0.25,emissive:0x4a2c00,emissiveIntensity:0.7});
this.mats={steel,dark,tan,olive,glove,amber};
this.root=new THREE.Group();this.scene.add(this.root);
this.dotTex=reticleTexture('dot');this.rifle=this._build(true);this.dmr=this._build(false);this.dmr.visible=false;this.root.add(this.rifle,this.dmr);
this.cur='rifle';this.kick=0;this.bobPhase=0;this.swayX=0;this.swayY=0;this.sprintK=0;this.muzzleT=0;this.root.position.set(0.22,-0.2,-0.5);
}
_build(rifle){
const {steel,dark,tan,olive,glove,amber}=this.mats;const g=new THREE.Group();const body=rifle?tan:olive;
g.add(bx(0.075,0.1,rifle?0.4:0.48,steel,0,0,-0.1));
g.add(bx(0.07,0.08,rifle?0.36:0.46,body,0,0.002,rifle?-0.46:-0.58));
g.add(alongZ(cy(0.012,0.012,rifle?0.26:0.4,steel),0,0.015,rifle?-0.77:-1.0));
g.add(alongZ(cy(0.024,0.022,0.08,dark),0,0.015,rifle?-0.9:-1.18));
if(rifle){const mag=bx(0.048,0.2,0.085,dark,0,-0.15,-0.06);mag.rotation.x=0.16;g.add(mag);}else g.add(bx(0.05,0.13,0.09,dark,0,-0.11,-0.08));
const grip=bx(0.05,0.13,0.065,dark,0,-0.1,0.1);grip.rotation.x=-0.32;g.add(grip);
g.add(bx(0.06,0.11,0.26,body,0,-0.005,0.27));g.add(bx(0.07,0.13,0.035,dark,0,-0.01,0.41));g.add(bx(0.08,0.022,0.12,amber,0,0.032,-0.25));
if(rifle){g.add(bx(0.06,0.03,0.1,steel,0,0.075,-0.02));
g.add(bx(0.012,0.075,0.02,dark,-0.04,0.125,-0.04));g.add(bx(0.012,0.075,0.02,dark,0.04,0.125,-0.04));g.add(bx(0.092,0.014,0.02,dark,0,0.166,-0.04));
const gl=new THREE.Mesh(new THREE.PlaneGeometry(0.07,0.06),new THREE.MeshBasicMaterial({color:0x66d8ff,transparent:true,opacity:0.12,side:THREE.DoubleSide,depthWrite:false}));gl.position.set(0,0.128,-0.045);g.add(gl);
const dot=new THREE.Sprite(new THREE.SpriteMaterial({map:this.dotTex,color:0xff4a3a,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));dot.position.set(0,0.128,-0.05);dot.scale.set(0.012,0.012,1);g.add(dot);
}else{g.add(bx(0.032,0.06,0.035,steel,0,0.08,-0.02));g.add(bx(0.032,0.06,0.035,steel,0,0.08,-0.22));
g.add(alongZ(cy(0.032,0.032,0.32,dark),0,0.105,-0.1));g.add(alongZ(cy(0.046,0.032,0.1,dark),0,0.105,-0.3));g.add(alongZ(cy(0.04,0.04,0.07,dark),0,0.105,0.075));g.add(alongZ(cy(0.02,0.02,0.07,steel),0,0.145,-0.1));
const lens=new THREE.Mesh(new THREE.CircleGeometry(0.044,16),new THREE.MeshStandardMaterial({color:0x0b1c22,roughness:0.05,metalness:0.9,emissive:0x0f3a4a,emissiveIntensity:0.6}));lens.position.set(0,0.105,0.112);g.add(lens);}
const sl=new THREE.MeshStandardMaterial({color:0x6f674c,roughness:0.95});const hz=rifle?-0.42:-0.5;
g.add(bx(0.085,0.11,0.1,glove,0.005,-0.14,0.1));const fR=bx(0.07,0.07,0.36,sl,0.035,-0.25,0.29);fR.rotation.set(0.55,0.12,0.1);g.add(fR);
g.add(bx(0.085,0.08,0.12,glove,0,-0.06,hz));const fL=bx(0.075,0.075,0.36,sl,-0.02,-0.19,hz+0.2);fL.rotation.set(0.85,-0.45,0);g.add(fL);
const fm=new THREE.SpriteMaterial({map:flashTexture(),color:0xffd28a,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false});
const fs=new THREE.Sprite(fm);fs.position.set(0,0.015,rifle?-0.96:-1.24);fs.scale.set(0.4,0.4,1);fs.visible=false;g.add(fs);
g.userData.flash=fs;g.userData.sightY=rifle?0.128:0.105;return g;}
fire(){this.kick=1;this.muzzleT=0.045;const f=this.curWeapon().userData.flash;f.visible=true;f.material.rotation=Math.random()*6.28;f.scale.setScalar(0.32+Math.random()*0.22);}
curWeapon(){return this.cur==='rifle'?this.rifle:this.dmr;}
setWeapon(id){this.cur=id;this.rifle.visible=id==='rifle';this.dmr.visible=id==='dmr';}
update(dt,s){const fin=(v,d)=>Number.isFinite(v)?v:d;const ads=fin(s.ads,0);const lookDX=fin(s.lookDX,0),lookDY=fin(s.lookDY,0);const speed=fin(s.speed,0);const sy=this.curWeapon().userData.sightY;const hipY=-0.2,adsY=-sy;
this.bobPhase+=dt*(speed>0.3?4+speed*1.7:0);const m=Math.min(1,speed/4.5)*(s.onGround?1:0.3);
this.sprintK+=((s.sprint?1:0)-this.sprintK)*Math.min(1,dt*10);
// 开镜时枪身移到右下角并让出画面中心，准星由 HUD 提供，避免巨大枪身挡住目标
let px=0.22-0.085*ads,pz=-0.5+0.05*ads;let py=hipY+0.02*ads;
px+=Math.sin(this.bobPhase)*0.005*m*(1-ads*0.85)-this.sprintK*0.05;
py+=Math.abs(Math.cos(this.bobPhase))*0.004*m*(1-ads*0.85)+Math.sin(s.time*1.6)*0.0015*(1-ads)-this.sprintK*0.05;
this.swayX+=((-lookDX)-this.swayX)*Math.min(1,dt*9);this.swayY+=((-lookDY)-this.swayY)*Math.min(1,dt*9);
px+=this.swayX*0.17*(1-ads*0.75);py+=this.swayY*0.15*(1-ads*0.75);
let rx=0,ry=0.05*(1-ads)+this.swayX*0.5,rz=0;rx+=this.sprintK*-0.12;ry+=this.sprintK*-0.55;rz+=this.sprintK*0.3;
const k=this.kick*this.kick;this.kick=Math.max(0,this.kick-dt*8);pz+=k*0.035;rx+=k*0.05*(1-ads*0.6)+this.swayY*0.55;
if(s.reload>=0){const w=Math.sin(Math.min(1,s.reload)*Math.PI);py-=w*0.13;rx-=w*0.4;rz+=w*0.55;}
if(s.switch>=0){const w=Math.sin(Math.min(1,s.switch)*Math.PI);py-=w*0.28;rx-=w*0.2;}
if(!s.alive){py-=0.25;}
this.root.position.set(Number.isFinite(px)?px:0.22,Number.isFinite(py)?py:-0.2,Number.isFinite(pz)?pz:-0.5);
this.root.rotation.set(Number.isFinite(rx)?rx:0,Number.isFinite(ry)?ry:0.05,Number.isFinite(rz)?rz:0);
if(this.muzzleT>0){this.muzzleT-=dt;if(this.muzzleT<=0)this.curWeapon().userData.flash.visible=false;}}
resize(w,h){this.camera.aspect=w/h;this.camera.updateProjectionMatrix();}
render(r){r.clearDepth();r.render(this.scene,this.camera);}
}
