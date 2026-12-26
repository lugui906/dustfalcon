// 尘隼行动 — 客户端物理：碰撞、射线、命中判定
import { MAP } from '../shared/gameData.js';

export const PLAYER = {
  radius: 0.32,
  standHeight: 1.8,
  crouchHeight: 1.25,
  standEye: 1.64,
  crouchEye: 1.06,
  stepHeight: 0.42,
  gravity: 22,
  jumpSpeed: 7.4,
  walkSpeed: 5.0,
  sprintSpeed: 7.2,
  crouchSpeed: 2.7,
  adsSpeed: 3.2,
  airControl: 0.55,
};

/** 把地图障碍与边界围墙转换为 AABB 碰撞体 */
export function buildColliders() {
  const list = [];
  for (const o of MAP.obstacles) {
    const y0 = o.y || 0;
    list.push({
      kind: o.kind,
      name: o.name || '',
      minX: o.x - o.w / 2,
      maxX: o.x + o.w / 2,
      minY: y0,
      maxY: y0 + o.h,
      minZ: o.z - o.d / 2,
      maxZ: o.z + o.d / 2,
    });
  }
  // 四周高墙（与场景中的围墙位置一致）
  const hw = MAP.wallHalf;
  const t = 0.7;
  const H = 7;
  list.push({ kind: 'wall', minX: -hw - t, maxX: hw + t, minY: 0, maxY: H, minZ: -hw - t, maxZ: -hw + t });
  list.push({ kind: 'wall', minX: -hw - t, maxX: hw + t, minY: 0, maxY: H, minZ: hw - t, maxZ: hw + t });
  list.push({ kind: 'wall', minX: -hw - t, maxX: -hw + t, minY: 0, maxY: H, minZ: -hw - t, maxZ: hw + t });
  list.push({ kind: 'wall', minX: hw - t, maxX: hw + t, minY: 0, maxY: H, minZ: -hw - t, maxZ: hw + t });
  return list;
}

/** 玩家是否与某个碰撞体相交（脚底 y，忽略顶面接触） */
function overlaps(x, z, y, r, h, c) {
  return (
    x + r > c.minX &&
    x - r < c.maxX &&
    z + r > c.minZ &&
    z - r < c.maxZ &&
    y + h > c.minY + 0.02 &&
    y + 0.02 < c.maxY
  );
}

/** 求 x,z 处、不高于 yLimit 的最高支撑面高度 */
export function supportAt(x, z, yLimit, r, colliders) {
  let top = 0;
  for (const c of colliders) {
    if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
      if (c.maxY <= yLimit && c.maxY > top) top = c.maxY;
    }
  }
  return top;
}

/**
 * 带碰撞与台阶/跳跃的移动积分。
 * pos / vel 为标准 {x,y,z} 对象（可传入 THREE.Vector3），pos 表示脚底位置。
 * 返回移动后的 onGround 状态。
 */
export function stepMovement(pos, vel, dt, opts) {
  const { colliders, radius = PLAYER.radius, height = PLAYER.standHeight, onGround = false, allowStep = true } = opts;
  const r = radius;
  const h = height;

  // 细分步长，避免高速穿墙
  const dist = Math.hypot(vel.x, vel.z) * dt;
  const steps = Math.max(1, Math.min(4, Math.ceil(dist / 0.18)));
  const sdt = dt / steps;
  let grounded = onGround;

  for (let s = 0; s < steps; s++) {
    // X 轴
    if (vel.x !== 0) {
      const nx = pos.x + vel.x * sdt;
      let blockers = null;
      for (const c of colliders) {
        if (overlaps(nx, pos.z, pos.y, r, h, c)) {
          if (!blockers) blockers = [];
          blockers.push(c);
        }
      }
      if (!blockers) {
        pos.x = nx;
      } else if (allowStep && grounded) {
        let maxTop = 0;
        for (const c of blockers) maxTop = Math.max(maxTop, c.maxY);
        const rise = maxTop - pos.y;
        if (rise > 0.005 && rise <= PLAYER.stepHeight) {
          let clear = true;
          for (const c of colliders) {
            if (overlaps(nx, pos.z, maxTop, r, h - 0.05, c)) {
              clear = false;
              break;
            }
          }
          if (clear) {
            pos.x = nx;
            pos.y = maxTop;
          } else {
            vel.x = 0;
          }
        } else {
          // 贴墙：卡到碰撞体边缘
          if (vel.x > 0) pos.x = Math.min(pos.x, blockers.reduce((m, c) => Math.min(m, c.minX - r), Infinity));
          else pos.x = Math.max(pos.x, blockers.reduce((m, c) => Math.max(m, c.maxX + r), -Infinity));
          vel.x = 0;
        }
      } else if (vel.x > 0) {
        pos.x = Math.min(pos.x, blockers.reduce((m, c) => Math.min(m, c.minX - r), Infinity));
        vel.x = 0;
      } else {
        pos.x = Math.max(pos.x, blockers.reduce((m, c) => Math.max(m, c.maxX + r), -Infinity));
        vel.x = 0;
      }
    }

    // Z 轴
    if (vel.z !== 0) {
      const nz = pos.z + vel.z * sdt;
      let blockers = null;
      for (const c of colliders) {
        if (overlaps(pos.x, nz, pos.y, r, h, c)) {
          if (!blockers) blockers = [];
          blockers.push(c);
        }
      }
      if (!blockers) {
        pos.z = nz;
      } else if (allowStep && grounded) {
        let maxTop = 0;
        for (const c of blockers) maxTop = Math.max(maxTop, c.maxY);
        const rise = maxTop - pos.y;
        if (rise > 0.005 && rise <= PLAYER.stepHeight) {
          let clear = true;
          for (const c of colliders) {
            if (overlaps(pos.x, nz, maxTop, r, h - 0.05, c)) {
              clear = false;
              break;
            }
          }
          if (clear) {
            pos.z = nz;
            pos.y = maxTop;
          } else {
            vel.z = 0;
          }
        } else {
          if (vel.z > 0) pos.z = Math.min(pos.z, blockers.reduce((m, c) => Math.min(m, c.minZ - r), Infinity));
          else pos.z = Math.max(pos.z, blockers.reduce((m, c) => Math.max(m, c.maxZ + r), -Infinity));
          vel.z = 0;
        }
      } else if (vel.z > 0) {
        pos.z = Math.min(pos.z, blockers.reduce((m, c) => Math.min(m, c.minZ - r), Infinity));
        vel.z = 0;
      } else {
        pos.z = Math.max(pos.z, blockers.reduce((m, c) => Math.max(m, c.maxZ + r), -Infinity));
        vel.z = 0;
      }
    }
  }

  // 垂直方向
  const support = supportAt(pos.x, pos.z, pos.y + 0.12, r, colliders);
  if (grounded) {
    const diff = pos.y - support;
    if (diff >= -0.02 && diff <= 0.45) {
      pos.y = support;
      vel.y = 0;
    } else {
      grounded = false;
    }
  }
  if (!grounded) {
    vel.y -= PLAYER.gravity * dt;
    const prevY = pos.y;
    pos.y += vel.y * dt;
    const landingLimit = Math.max(prevY, pos.y) + 0.08;
    const land = vel.y <= 0 ? supportAt(pos.x, pos.z, landingLimit, r, colliders) : 0;
    if (vel.y <= 0 && pos.y <= land) {
      pos.y = land;
      vel.y = 0;
      grounded = true;
    } else if (pos.y <= 0) {
      pos.y = 0;
      vel.y = 0;
      grounded = true;
    }
  }
  // 兜底：限制在地图外围之内
  const lim = MAP.wallHalf - 1.2;
  pos.x = Math.max(-lim, Math.min(lim, pos.x));
  pos.z = Math.max(-lim, Math.min(lim, pos.z));

  return grounded;
}

/** 射线与 AABB 求交，返回最近正向距离 t（无交返回 Infinity） */
export function rayAABB(ox, oy, oz, dx, dy, dz, c, maxT = Infinity) {
  let tmin = 0;
  let tmax = maxT;
  // X
  if (Math.abs(dx) < 1e-9) {
    if (ox < c.minX || ox > c.maxX) return Infinity;
  } else {
    let t1 = (c.minX - ox) / dx;
    let t2 = (c.maxX - ox) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  // Y
  if (Math.abs(dy) < 1e-9) {
    if (oy < c.minY || oy > c.maxY) return Infinity;
  } else {
    let t1 = (c.minY - oy) / dy;
    let t2 = (c.maxY - oy) / dy;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  // Z
  if (Math.abs(dz) < 1e-9) {
    if (oz < c.minZ || oz > c.maxZ) return Infinity;
  } else {
    let t1 = (c.minZ - oz) / dz;
    let t2 = (c.maxZ - oz) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

/** 射线与轴对齐包围盒求交并返回法线 */
export function rayAABBNormal(ox, oy, oz, dx, dy, dz, c, maxT = Infinity) {
  let tmin = -Infinity;
  let tmax = Infinity;
  let axis = 0;
  let sign = 1;
  const o = [ox, oy, oz];
  const d = [dx, dy, dz];
  const mins = [c.minX, c.minY, c.minZ];
  const maxs = [c.maxX, c.maxY, c.maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return null;
      continue;
    }
    let t1 = (mins[i] - o[i]) / d[i];
    let t2 = (maxs[i] - o[i]) / d[i];
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0 || tmin > maxT || tmin < 0) return null;
  const n = [0, 0, 0];
  n[axis] = sign;
  return { t: tmin, normal: { x: n[0], y: n[1], z: n[2] } };
}

/** 对场景静态碰撞体 + 地面做射线检测 */
export function raycastWorld(origin, dir, maxDist, colliders) {
  let best = maxDist;
  let hit = false;
  let normal = { x: 0, y: 1, z: 0 };
  let kind = 'none';
  let name = '';

  // 地面 y=0
  if (dir.y < -1e-6) {
    const t = -origin.y / dir.y;
    if (t >= 0 && t < best) {
      best = t;
      hit = true;
      normal = { x: 0, y: 1, z: 0 };
      kind = 'ground';
    }
  }
  // 天空/地面另一侧（向上射线不会命中地面）
  for (const c of colliders) {
    const r = rayAABBNormal(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, c, best);
    if (r && r.t < best) {
      best = r.t;
      hit = true;
      normal = r.normal;
      kind = c.kind;
      name = c.name;
    }
  }
  return {
    hit,
    dist: best,
    point: { x: origin.x + dir.x * best, y: origin.y + dir.y * best, z: origin.z + dir.z * best },
    normal,
    kind,
    name,
  };
}

function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, radius, maxT) {
  const ocx = ox - cx;
  const ocy = oy - cy;
  const ocz = oz - cz;
  const b = ocx * dx + ocy * dy + ocz * dz;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  if (t < 0 || t > maxT) return Infinity;
  return t;
}

/**
 * 对远程玩家做命中判定（头/躯干/四肢），返回最近命中。
 * players: [{id, x,y,z, yaw, crouch, alive}]
 */
export function raycastPlayers(origin, dir, maxDist, players) {
  let bestT = maxDist;
  let result = null;
  for (const p of players) {
    if (!p.alive) continue;
    const px = origin.x - p.x;
    const py = p.y - origin.y;
    const pz = origin.z - p.z;
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    // 世界 → 玩家局部坐标（局部朝向 -Z）
    const lox = px * cos - pz * sin;
    const loz = px * sin + pz * cos;
    const loy = -py; // 局部原点在玩家脚底：原点高度 = origin.y - p.y
    const ldx = dir.x * cos - dir.z * sin;
    const ldz = dir.x * sin + dir.z * cos;
    const ldy = dir.y;

    // 快速水平距离剔除
    if (Math.hypot(lox, loz) > maxDist + 1.2) continue;

    const c = p.crouch ? 0.4 : 0;
    // 头部（球）
    let zone = null;
    let tHead = raySphere(lox, loy, loz, ldx, ldy, ldz, 0, 1.64 - c, 0, 0.19, bestT);
    if (tHead < bestT) {
      bestT = tHead;
      result = { id: p.id, dist: tHead, zone: 'head' };
      zone = 'head';
    }
    // 躯干
    const torso = {
      minX: -0.3, maxX: 0.3, minY: 0.92 - c, maxY: 1.5 - c, minZ: -0.24, maxZ: 0.24,
    };
    const tTorso = rayAABB(lox, loy, loz, ldx, ldy, ldz, torso, bestT);
    if (tTorso < bestT) {
      bestT = tTorso;
      result = { id: p.id, dist: tTorso, zone: 'body' };
    }
    // 手臂
    for (const s of [-1, 1]) {
      const arm = {
        minX: s > 0 ? 0.28 : -0.5, maxX: s > 0 ? 0.5 : -0.28,
        minY: 0.95 - c, maxY: 1.5 - c, minZ: -0.3, maxZ: 0.2,
      };
      const tArm = rayAABB(lox, loy, loz, ldx, ldy, ldz, arm, bestT);
      if (tArm < bestT) {
        bestT = tArm;
        result = { id: p.id, dist: tArm, zone: 'limb' };
      }
    }
    // 腿部
    const legs = {
      minX: -0.28, maxX: 0.28, minY: 0.0, maxY: 0.92 - c, minZ: -0.24, maxZ: 0.24,
    };
    const tLegs = rayAABB(lox, loy, loz, ldx, ldy, ldz, legs, bestT);
    if (tLegs < bestT) {
      bestT = tLegs;
      result = { id: p.id, dist: tLegs, zone: 'limb' };
    }
    void zone;
  }
  if (result) {
    result.point = {
      x: origin.x + dir.x * result.dist,
      y: origin.y + dir.y * result.dist,
      z: origin.z + dir.z * result.dist,
    };
  }
  return result;
}
