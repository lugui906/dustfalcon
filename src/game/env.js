// 尘隼行动 — 环境反射贴图（PBR 金属/高光需要环境贴图，否则金属材质会发黑）
import * as THREE from 'three';

/**
 * 以当前天空/沙漠配色生成一张 IBL 环境贴图。
 * 只在启动时执行一次，开销很小。
 */
export function createEnvironment(renderer) {
  const envScene = new THREE.Scene();

  // 渐变天穹：暖色地平线 + 冷色天顶 + 沙地反光
  const skyGeo = new THREE.SphereGeometry(50, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3d6590) },
      horizonColor: { value: new THREE.Color(0xf3c084) },
      groundColor: { value: new THREE.Color(0x8a6c4c) },
      sunDir: { value: new THREE.Vector3(-0.62, 0.32, -0.42).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = mix(horizonColor, topColor, pow(clamp(d.y, 0.0, 1.0), 0.5));
        col = mix(col, groundColor, smoothstep(0.0, -0.45, d.y));
        float sd = max(dot(d, normalize(sunDir)), 0.0);
        col += vec3(1.0, 0.78, 0.5) * (pow(sd, 48.0) * 2.2 + pow(sd, 6.0) * 0.35);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // 两块柔光板，给金属边缘一点高光层次
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff1d8 });
  const p1 = new THREE.Mesh(new THREE.PlaneGeometry(18, 7), panelMat);
  p1.position.set(-22, 16, -20);
  p1.lookAt(0, 0, 0);
  envScene.add(p1);
  const p2 = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.MeshBasicMaterial({ color: 0x9cc4ff }));
  p2.position.set(20, 13, 18);
  p2.lookAt(0, 0, 0);
  envScene.add(p2);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.03, 0.1, 200);
  pmrem.dispose();
  skyGeo.dispose();
  skyMat.dispose();
  p1.geometry.dispose();
  p2.geometry.dispose();
  panelMat.dispose();
  p2.material.dispose();
  return rt.texture;
}
