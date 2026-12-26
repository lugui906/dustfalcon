// 尘隼行动 — 单机 AI 战斗：寻路网格、感知、战术移动与射击
import * as THREE from 'three';
import { MAP, WEAPON_BY_ID, weaponDamage, clamp } from '../shared/gameData.js';
import { PLAYER, stepMovement, raycastWorld, raycastPlayers } from './physics.js';

export const DIFFICULTIES = {
  easy: {
    id: 'easy', name: '新兵', desc: '反应较慢 · 枪法一般 · 适合熟悉操作',
    reaction: 0.95, aimError: 0.07, trackSpeed: 2.3, dmgMul: 0.7,
    moveSpeed: 3.2, aggroRange: 32, fireGap: [0.7, 1.3], burst: [2, 3],
  },
  normal: {
    id: 'normal', name: '老兵', desc: '有反应有枪法 · 会绕后与侧移',
    reaction: 0.55, aimError: 0.044, trackSpeed: 3.4, dmgMul: 0.88,
    moveSpeed: 3.6, aggroRange: 44, fireGap: [0.45, 0.95], burst: [3, 5],
  },
  hard: {
    id: 'hard', name: '王牌', desc: '反应迅速 · 压迫感强 · 建议开镜对枪',
    reaction: 0.32, aimError: 0.027, trackSpeed: 4.7, dmgMul: 1.0,
    moveSpeed: 4.2, aggroRange: 58, fireGap: [0.28, 0.6], burst: [4, 6],
  },
};

export const BOT_NAMES = ['赤蝎', '沙狐', '铁隼', '夜枭', '磐石', '苍狼', '灰烬', '风蚀'];
const BOT_COLORS = ['#ff6b6b', '#4fd8eb', '#9be564', '#c792ff', '#ffe066', '#ff8fc7', '#7ea6ff', '#5fe0b0'];

const TAU = Math.PI * 2;
function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

function randInt([min, max]) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/** 极简二叉堆（A* 开放列表） */
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(node) {
    const a = this.a;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export class BotManager {
  /**
   * @param {object} opts
   * @param {Array} opts.colliders 世界碰撞体（AABB）
   * @param {{createRecord:Function,getPlayer:Function,onBotShot:Function,onHitPlayer:Function}} opts.hooks
   */
  constructor({ colliders, hooks }) {
    this.colliders = colliders;
    this.hooks = hooks;
    this.cell = 1;
    this.N = 63;
    this.origin = -31.5; // 单元格中心 = origin + (i + 0.5) * cell → -31 .. 31
    this.half = 31;
    this.blocked = new Uint8Array(this.N * this.N);
    this._buildGrid();
    this.bots = new Map();
    this.diff = DIFFICULTIES.normal;
    this.time = 0;
  }

  // ───────────────────────────── 寻路网格 ─────────────────────────────

  _buildGrid() {
    const { N, cell, origin, colliders, blocked } = this;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const x = origin + (ix + 0.5) * cell;
        const z = origin + (iz + 0.5) * cell;
        let b = Math.abs(x) > 30.4 || Math.abs(z) > 30.4;
        if (!b) {
          for (const c of colliders) {
            if (c.maxY <= 0.5) continue;
            if (x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5) {
              b = true;
              break;
            }
          }
        }
        blocked[iz * N + ix] = b ? 1 : 0;
      }
    }
  }

  _cellIndex(x, z) {
    const ix = clamp(Math.floor((x - this.origin) / this.cell), 0, this.N - 1);
    const iz = clamp(Math.floor((z - this.origin) / this.cell), 0, this.N - 1);
    return { ix, iz };
  }

  _cellCenter(ix, iz) {
    return { x: this.origin + (ix + 0.5) * this.cell, z: this.origin + (iz + 0.5) * this.cell };
  }

  _isBlockedAt(x, z) {
    const { ix, iz } = this._cellIndex(x, z);
    return this.blocked[iz * this.N + ix] === 1;
  }

  _nearestFree(ix, iz) {
    const { N } = this;
    if (!this.blocked[iz * N + ix]) return { ix, iz };
    for (let r = 1; r <= 4; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const nx = ix + dx, nz = iz + dz;
          if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
          if (!this.blocked[nz * N + nx]) return { ix: nx, iz: nz };
        }
      }
    }
    return null;
  }

  _lineWalkable(ax, az, bx, bz) {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(dist / 0.4));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this._isBlockedAt(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /** A*（8 方向 + 拉直平滑），返回从当前位置之后开始的航点世界坐标数组 */
  findPath(sx, sz, gx, gz) {
    const { N, blocked } = this;
    const s = this._cellIndex(sx, sz);
    const g = this._cellIndex(gx, gz);
    const startFree = this._nearestFree(s.ix, s.iz);
    const goalFree = this._nearestFree(g.ix, g.iz);
    if (!startFree || !goalFree) return [];
    const start = startFree.iz * N + startFree.ix;
    const goal = goalFree.iz * N + goalFree.ix;
    if (start === goal) return [];

    const total = N * N;
    const gScore = new Float32Array(total).fill(Infinity);
    const came = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const heap = new MinHeap();
    const h = (idx) => {
      const ix = idx % N, iz = (idx / N) | 0;
      const dx = Math.abs(ix - goalFree.ix);
      const dz = Math.abs(iz - goalFree.iz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    gScore[start] = 0;
    heap.push({ idx: start, f: h(start) });

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
    ];
    let found = false;
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur.idx]) continue;
      if (cur.idx === goal) { found = true; break; }
      closed[cur.idx] = 1;
      const cix = cur.idx % N, ciz = (cur.idx / N) | 0;
      for (const [dx, dz, cost] of dirs) {
        const nx = cix + dx, nz = ciz + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const nidx = nz * N + nx;
        if (blocked[nidx] || closed[nidx]) continue;
        if (dx !== 0 && dz !== 0) {
          // 禁止斜穿墙角
          if (blocked[ciz * N + nx] || blocked[nz * N + cix]) continue;
        }
        const ng = gScore[cur.idx] + cost;
        if (ng < gScore[nidx]) {
          gScore[nidx] = ng;
          came[nidx] = cur.idx;
          heap.push({ idx: nidx, f: ng + h(nidx) });
        }
      }
    }
    if (!found) return [];

    const cells = [];
    for (let idx = goal; idx !== -1; idx = came[idx]) {
      cells.push(idx);
      if (idx === start) break;
    }
    cells.reverse();
    const pts = cells.map((idx) => this._cellCenter(idx % N, (idx / N) | 0));
    if (pts.length <= 1) return [];
    // 拉直：跳过中间不需要的拐点
    const out = [];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this._lineWalkable(pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }

  _randomRoamGoal(pos) {
    const { N, blocked } = this;
    for (let k = 0; k < 80; k++) {
      const ix = Math.floor(Math.random() * N);
      const iz = Math.floor(Math.random() * N);
      if (blocked[iz * N + ix]) continue;
      const c = this._cellCenter(ix, iz);
      if (Math.abs(c.x) > 28.5 || Math.abs(c.z) > 28.5) continue;
      // 一半以上概率在中圈附近找目标，避免 AI 满地图边缘散步
      if (k < 50 && (Math.abs(c.x) > 21 || Math.abs(c.z) > 21)) continue;
      if (Math.hypot(c.x - pos.x, c.z - pos.z) < 5) continue;
      return c;
    }
    return { x: 0, z: 0 };
  }

  _pickSpawn(px, pz, taken, minFromPlayer = 14) {
    const list = MAP.spawns.filter((sp) => {
      if (Math.hypot(sp.x - px, sp.z - pz) < minFromPlayer) return false;
      if (this._isBlockedAt(sp.x, sp.z)) return false;
      for (const t of taken) {
        if (Math.hypot(sp.x - t.x, sp.z - t.z) < 4.5) return false;
      }
      return true;
    });
    if (!list.length) {
      const all = MAP.spawns.filter((sp) => !this._isBlockedAt(sp.x, sp.z));
      return all[Math.floor(Math.random() * all.length)] || MAP.spawns[0];
    }
    list.sort((a, b) => Math.hypot(b.x - px, b.z - pz) - Math.hypot(a.x - px, a.z - pz));
    return list[Math.floor(Math.random() * Math.min(4, list.length))];
  }

  // ───────────────────────────── 生命周期 ─────────────────────────────

  start(diff, count) {
    this.stop();
    this.diff = diff || DIFFICULTIES.normal;
    const pl = this.hooks.getPlayer();
    const taken = [];
    const usedNames = new Set([pl.name]);
    const usedColors = new Set([pl.color]);
    for (let i = 0; i < count; i++) {
      const name = BOT_NAMES.find((n) => !usedNames.has(n)) || `AI-${i + 1}`;
      usedNames.add(name);
      const color = BOT_COLORS.find((c) => !usedColors.has(c)) || '#ff6b6b';
      usedColors.add(color);
      const sp = this._pickSpawn(pl.x, pl.z, taken, 16);
      taken.push(sp);
      const id = `bot-${i + 1}`;
      const meta = { id, name, color };
      const rec = this.hooks.createRecord(meta);
      // 至少安排一名精确射手，其余为突击步枪手
      const weapon = count >= 4 && i === count - 1 ? 'dmr' : 'rifle';
      rec.init = true;
      rec.alive = true;
      rec.hp = 100;
      rec.x = rec.tx = sp.x;
      rec.y = rec.ty = 0;
      rec.z = rec.tz = sp.z;
      rec.yaw = rec.tyaw = sp.yaw;
      rec.pitch = rec.tpitch = 0;
      rec.speed = 0;
      rec.crouch = false;
      rec.weapon = weapon;
      rec.char.setWeapon(weapon);
      rec.char.root.position.set(sp.x, 0, sp.z);
      rec.char.root.rotation.y = sp.yaw;

      const w = WEAPON_BY_ID[weapon];
      const brain = {
        id, name, color, weapon, record: rec,
        pos: new THREE.Vector3(sp.x, 0, sp.z),
        vel: new THREE.Vector3(0, 0, 0),
        yaw: sp.yaw, pitch: 0,
        hp: 100, alive: true, kills: 0, deaths: 0,
        respawnAt: 0,
        mode: 'roam', goal: null, goalType: null, goalUntil: 0,
        path: null, pathIdx: 0, pathGoal: null, repathAt: 0,
        lastSeen: null, lastSeenAt: -99, alertUntil: 0, canSee: false,
        // 开局 2 秒缓冲：给玩家看清局势与寻找掩体的时间
        senseAt: 0, reactAt: 2 + Math.random() * 1.2, nextShotAt: 2.2 + Math.random() * 0.8, reloadUntil: 0,
        burstLeft: randInt(this.diff.burst), mag: w.magSize,
        strafeDir: Math.random() < 0.5 ? -1 : 1, strafeUntil: 0,
        stuckT: 0, stuckFlip: 0,
        lastDamagedAt: -99,
      };
      this.bots.set(id, brain);
    }
  }

  stop() {
    this.bots.clear();
  }

  get(id) {
    return this.bots.get(id);
  }

  aliveCount() {
    let n = 0;
    for (const b of this.bots.values()) if (b.alive) n++;
    return n;
  }

  /** 被玩家命中后立刻警觉（转向并还击） */
  notifyDamaged(id, time) {
    const b = this.bots.get(id);
    if (!b || !b.alive) return;
    const pl = this.hooks.getPlayer();
    b.lastDamagedAt = time;
    b.alertUntil = time + 8;
    if (pl && pl.alive) b.lastSeen = { x: pl.x, z: pl.z };
    b.reactAt = Math.min(b.reactAt || Infinity, time + 0.18);
    // 下次感知立即执行，便于掉头
    b.senseAt = Math.min(b.senseAt || 0, time + 0.02);
    // 被打时如果正在远距离游荡，朝玩家方向看一眼
    if (pl) {
      const dx = pl.x - b.pos.x, dz = pl.z - b.pos.z;
      if (Math.hypot(dx, dz) < 40) b.faceHint = Math.atan2(-dx, -dz);
    }
  }

  _respawn(b, pl, time) {
    const taken = [];
    for (const o of this.bots.values()) if (o !== b && o.alive) taken.push(o.pos);
    const sp = this._pickSpawn(pl.x, pl.z, taken, 16);
    b.pos.set(sp.x, 0, sp.z);
    b.vel.set(0, 0, 0);
    b.yaw = sp.yaw;
    b.pitch = 0;
    b.hp = 100;
    b.alive = true;
    b.mag = WEAPON_BY_ID[b.weapon].magSize;
    b.path = null; b.pathIdx = 0; b.pathGoal = null; b.repathAt = 0;
    b.goal = null; b.goalType = null; b.goalUntil = 0;
    b.canSee = false; b.alertUntil = 0; b.lastSeen = null; b.lastSeenAt = -99;
    b.respawnAt = 0; b.respawnAtReal = 0;
    b.lastDamagedAt = -99; b.stuckT = 0; b.stuckFlip = 0;
    b.senseAt = 0; b.reactAt = time + 0.9 + Math.random() * 0.6;
    b.nextShotAt = time + 1.0 + Math.random() * 0.6;
    b.reloadUntil = 0; b.burstLeft = randInt(this.diff.burst);
    b.strafeDir = Math.random() < 0.5 ? -1 : 1; b.strafeUntil = 0;
    const rec = b.record;
    rec.x = rec.tx = sp.x;
    rec.y = rec.ty = 0;
    rec.z = rec.tz = sp.z;
    rec.yaw = rec.tyaw = sp.yaw;
    rec.pitch = rec.tpitch = 0;
    rec.init = true; rec.alive = true; rec.hp = 100; rec.speed = 0;
    rec.char.root.position.set(sp.x, 0, sp.z);
    rec.char.root.rotation.y = sp.yaw;
  }

  _canSeePlayer(b, pl, time) {
    if (!pl.alive) return false;
    const dx = pl.x - b.pos.x;
    const dz = pl.z - b.pos.z;
    const dist = Math.hypot(dx, dz);
    const range = time < b.alertUntil ? 72 : this.diff.aggroRange;
    if (dist > range) return false;
    const ey = b.pos.y + 1.55;
    const ty = pl.y + (pl.crouch ? 0.88 : 1.32);
    const dy = ty - ey;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return true;
    const dir = { x: dx / len, y: dy / len, z: dz / len };
    const hit = raycastWorld({ x: b.pos.x, y: ey, z: b.pos.z }, dir, len, this.colliders);
    return !hit.hit || hit.dist > len - 0.35;
  }

  // ───────────────────────────── 每帧更新 ─────────────────────────────

  update(dt, time) {
    this.time = time;
    const pl = this.hooks.getPlayer();
    if (!pl || !this.bots.size) return;
    const diff = this.diff;
    const colliders = this.colliders;
    const bots = [...this.bots.values()];
    const playerObj = {
      id: pl.id, x: pl.x, y: pl.y, z: pl.z, yaw: pl.yaw, crouch: pl.crouch, alive: pl.alive,
    };
    void playerObj;

    for (const b of bots) {
      const rec = b.record;
      if (!b.alive) {
        rec.alive = false;
        rec.hp = 0;
        rec.speed = 0;
        if (b.respawnAtReal ? performance.now() >= b.respawnAtReal : time >= b.respawnAt) this._respawn(b, pl, time);
        continue;
      }

      // 脱战回血（与玩家一致：6 秒未受伤后每秒 +9）
      if (b.hp < 100 && time - b.lastDamagedAt > 6) {
        b.hp = Math.min(100, b.hp + 9 * dt);
      }

      // ── 感知（10Hz）──
      if (time >= b.senseAt) {
        b.senseAt = time + 0.1;
        const visible = this._canSeePlayer(b, pl, time);
        if (visible) {
          if (!b.canSee) {
            b.reactAt = Math.max(b.reactAt, time + diff.reaction * (0.85 + Math.random() * 0.3));
          }
          b.canSee = true;
          b.lastSeen = { x: pl.x, z: pl.z };
          b.lastSeenAt = time;
          b.alertUntil = Math.max(b.alertUntil, time + 4);
        } else {
          b.canSee = false;
        }
      }

      const dxp = pl.x - b.pos.x;
      const dzp = pl.z - b.pos.z;
      const dist = Math.hypot(dxp, dzp);
      const engaging = b.canSee && pl.alive;

      // ── 行为决策 ──
      let moveMode = 'path';
      let steer = null;
      let speedMul = 0.7;

      if (engaging) {
        b.mode = 'engage';
        const weapon = WEAPON_BY_ID[b.weapon];
        const [minR, maxR] = b.weapon === 'dmr' ? [16, 36] : [8, 20];
        if (dist > maxR) {
          b.goal = { x: pl.x, z: pl.z };
          b.goalType = 'chase';
          speedMul = 0.92;
          moveMode = 'path';
        } else if (dist < minR) {
          if (time >= b.strafeUntil) {
            b.strafeDir = Math.random() < 0.5 ? -1 : 1;
            b.strafeUntil = time + 1.1 + Math.random() * 1.2;
          }
          const nx = dist > 0.01 ? dxp / dist : 0;
          const nz = dist > 0.01 ? dzp / dist : 1;
          // 边退边侧移，不要让 AI 直线后退贴墙发呆
          steer = { x: -nx * 0.85 - nz * b.strafeDir * 0.75, z: -nz * 0.85 + nx * b.strafeDir * 0.75 };
          moveMode = 'steer';
          speedMul = 0.86;
        } else {
          if (time >= b.strafeUntil) {
            if (Math.random() < 0.34) {
              b.strafeDir = 0; // 短暂站定举枪，给玩家留出瞄准窗口
              b.strafeUntil = time + 0.55 + Math.random() * 0.6;
            } else {
              b.strafeDir = Math.random() < 0.5 ? -1 : 1;
              b.strafeUntil = time + 0.9 + Math.random() * 1.1;
            }
          }
          if (b.strafeDir === 0) {
            steer = null;
          } else {
            const nx = dist > 0.01 ? dxp / dist : 0;
            const nz = dist > 0.01 ? dzp / dist : 1;
            steer = { x: -nz * b.strafeDir, z: nx * b.strafeDir };
          }
          moveMode = 'steer';
          speedMul = 0.52;
        }
        void weapon;
      } else if (time < b.alertUntil && b.lastSeen) {
        b.mode = 'hunt';
        b.goal = { x: b.lastSeen.x, z: b.lastSeen.z };
        b.goalType = 'hunt';
        moveMode = 'path';
        speedMul = 0.88;
        if (Math.hypot(b.goal.x - b.pos.x, b.goal.z - b.pos.z) < 1.6) {
          b.alertUntil = 0;
          b.lastSeen = null;
          b.goal = null;
        }
      } else {
        b.mode = 'roam';
        moveMode = 'path';
        speedMul = 0.66;
        if (
          !b.goal || b.goalType !== 'roam' || time >= b.goalUntil ||
          Math.hypot(b.goal.x - b.pos.x, b.goal.z - b.pos.z) < 1.3
        ) {
          b.goal = this._randomRoamGoal(b.pos);
          b.goalType = 'roam';
          b.goalUntil = time + 9 + Math.random() * 6;
          b.path = null;
          b.pathIdx = 0;
        }
      }

      // ── 路径跟随 ──
      if (moveMode === 'path' && b.goal) {
        const needRepath =
          !b.path || !b.path.length || !b.pathGoal ||
          Math.hypot(b.goal.x - b.pathGoal.x, b.goal.z - b.pathGoal.z) > 2.4 ||
          time >= b.repathAt;
        if (needRepath) {
          b.path = this.findPath(b.pos.x, b.pos.z, b.goal.x, b.goal.z);
          b.pathIdx = 0;
          b.pathGoal = { x: b.goal.x, z: b.goal.z };
          b.repathAt = time + 0.9 + Math.random() * 0.5;
        }
        if (b.path && b.path.length) {
          while (
            b.pathIdx < b.path.length - 1 &&
            Math.hypot(b.path[b.pathIdx].x - b.pos.x, b.path[b.pathIdx].z - b.pos.z) < 0.55
          ) {
            b.pathIdx++;
          }
          const wp = b.path[b.pathIdx];
          const dx = wp.x - b.pos.x;
          const dz = wp.z - b.pos.z;
          const dl = Math.hypot(dx, dz);
          if (dl > 0.05) steer = { x: dx / dl, z: dz / dl };
        }
      }

      // ── 与队友保持间距 ──
      let sepX = 0, sepZ = 0;
      for (const o of bots) {
        if (o === b || !o.alive) continue;
        const dx = b.pos.x - o.pos.x;
        const dz = b.pos.z - o.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 1.35) {
          const f = (1.35 - d) / 1.35;
          sepX += (dx / d) * f;
          sepZ += (dz / d) * f;
        }
      }

      // ── 速度与碰撞移动 ──
      let desX, desZ;
      if (steer) {
        const sp = diff.moveSpeed * speedMul;
        desX = steer.x * sp + sepX * 2.6;
        desZ = steer.z * sp + sepZ * 2.6;
      } else {
        desX = sepX * 1.8;
        desZ = sepZ * 1.8;
      }
      const acc = 1 - Math.exp(-dt * 9);
      b.vel.x += (desX - b.vel.x) * acc;
      b.vel.z += (desZ - b.vel.z) * acc;
      const px = b.pos.x, pz = b.pos.z;
      stepMovement(b.pos, b.vel, dt, {
        colliders,
        radius: 0.34,
        height: PLAYER.standHeight,
        onGround: true,
        allowStep: true,
      });
      const moved = Math.hypot(b.pos.x - px, b.pos.z - pz);
      const wantMove = Math.hypot(desX, desZ) * dt;
      if (steer && wantMove > 0.002 && moved < wantMove * 0.3) {
        b.stuckT += dt;
        if (b.stuckT > 0.4) {
          b.stuckT = 0;
          b.stuckFlip = (b.stuckFlip || 0) + 1;
          b.path = null;
          b.repathAt = 0;
          if (engaging) {
            b.strafeDir = -(b.strafeDir || 1);
            b.strafeUntil = time + 0.9 + Math.random() * 0.8;
          } else if (b.stuckFlip >= 2) {
            b.stuckFlip = 0;
            b.goal = null;
            b.alertUntil = 0;
            b.lastSeen = null;
            b.path = null;
          }
        }
      } else if (b.stuckT > 0) {
        b.stuckT = Math.max(0, b.stuckT - dt * 1.5);
      }

      // ── 朝向 ──
      let wantYaw = b.yaw;
      let wantPitch = 0;
      if (engaging) {
        const dy = (pl.y + (pl.crouch ? 0.9 : 1.32)) - (b.pos.y + 1.52);
        wantYaw = Math.atan2(-dxp, -dzp);
        wantPitch = Math.atan2(dy, Math.max(0.1, dist));
      } else if (Math.hypot(b.vel.x, b.vel.z) > 0.45) {
        wantYaw = Math.atan2(-b.vel.x, -b.vel.z);
      } else if (b.faceHint !== undefined && time < b.alertUntil) {
        wantYaw = b.faceHint;
      }
      const turn = (engaging ? diff.trackSpeed : 4.6) * dt;
      b.yaw += clamp(wrapAngle(wantYaw - b.yaw), -turn, turn);
      b.pitch += clamp(wantPitch - b.pitch, -turn, turn);

      // ── 射击 ──
      if (engaging) {
        const weapon = WEAPON_BY_ID[b.weapon];
        const aimOk = Math.abs(wrapAngle(wantYaw - b.yaw)) < 0.14 && Math.abs(wantPitch - b.pitch) < 0.18;
        if (
          time >= b.reloadUntil && time >= b.reactAt && aimOk &&
          dist < weapon.range * 0.95 && time >= b.nextShotAt
        ) {
          this._shoot(b, pl, time, playerObj);
        }
      } else if (time >= b.reloadUntil) {
        const weapon = WEAPON_BY_ID[b.weapon];
        if (b.mag < weapon.magSize * 0.5) {
          b.reloadUntil = time + weapon.reloadTime;
          b.mag = weapon.magSize;
          b.burstLeft = randInt(diff.burst);
          b.nextShotAt = b.reloadUntil;
        }
      }

      // ── 同步角色记录（供渲染 / 标签 / 小地图 / 射线命中）──
      const spd = Math.hypot(b.vel.x, b.vel.z);
      rec.x = rec.tx = b.pos.x;
      rec.y = rec.ty = b.pos.y;
      rec.z = rec.tz = b.pos.z;
      rec.yaw = rec.tyaw = b.yaw;
      rec.pitch = rec.tpitch = b.pitch;
      rec.hp = Math.max(0, b.hp);
      rec.alive = b.alive;
      rec.speed = spd;
      rec.crouch = false;
    }
  }

  _shoot(b, pl, time, playerObj) {
    const w = WEAPON_BY_ID[b.weapon];
    if (b.mag <= 0) {
      b.reloadUntil = time + w.reloadTime + 0.15;
      b.nextShotAt = b.reloadUntil;
      b.mag = w.magSize;
      b.burstLeft = randInt(this.diff.burst);
      return;
    }

    const ey = b.pos.y + 1.52;
    const eye = { x: b.pos.x, y: ey, z: b.pos.z };
    const dx = pl.x - b.pos.x;
    const dz = pl.z - b.pos.z;
    const hdist = Math.hypot(dx, dz);
    const ty = pl.y + (pl.crouch ? 0.86 : 1.3);
    const dy = ty - ey;
    const aimYaw = Math.atan2(-dx, -dz);
    const aimPitch = Math.atan2(dy, Math.max(0.1, hdist));

    // 随距离 / 玩家移动增大的瞄准误差
    const moving = Math.hypot(pl.vx || 0, pl.vz || 0);
    const errBase = this.diff.aimError * (1 + hdist * 0.012) * (moving > 1.5 ? 1.5 : 1);
    const errYaw = (Math.random() * 2 - 1) * errBase;
    const errPitch = (Math.random() * 2 - 1) * errBase * 0.65;
    const yaw = aimYaw + errYaw;
    const pitch = clamp(aimPitch + errPitch, -1.4, 1.4);
    const dir = {
      x: -Math.sin(yaw) * Math.cos(pitch),
      y: Math.sin(pitch),
      z: -Math.cos(yaw) * Math.cos(pitch),
    };

    const wHit = raycastWorld(eye, dir, w.range, this.colliders);
    const pHit = raycastPlayers(eye, dir, w.range, [playerObj]);
    let end, playerHit = false, zone = null, hitDist = 0, worldImpact = null;
    if (pHit && pHit.dist < wHit.dist - 0.04) {
      playerHit = true;
      zone = pHit.zone;
      hitDist = pHit.dist;
      end = pHit.point;
    } else if (wHit.hit) {
      end = wHit.point;
      worldImpact = {
        x: wHit.point.x, y: wHit.point.y, z: wHit.point.z,
        nx: wHit.normal.x, ny: wHit.normal.y, nz: wHit.normal.z,
        kind: wHit.kind,
      };
    } else {
      end = { x: eye.x + dir.x * w.range, y: eye.y + dir.y * w.range, z: eye.z + dir.z * w.range };
    }

    // 枪口位置（与角色持枪模型大致对应）
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
    const muzzle = {
      x: b.pos.x + fx * 0.8 - fz * 0.16,
      y: ey - 0.34,
      z: b.pos.z + fz * 0.8 + fx * 0.16,
    };

    this.hooks.onBotShot(b, w, muzzle, end, playerHit, worldImpact);

    b.mag -= 1;
    b.nextShotAt = time + w.fireInterval * (1.08 + Math.random() * 0.3);
    b.burstLeft -= 1;
    if (b.burstLeft <= 0) {
      b.burstLeft = w.auto ? randInt(this.diff.burst) : 1;
      const gapMul = b.weapon === 'dmr' ? 1.9 : 1;
      const gap = (this.diff.fireGap[0] + Math.random() * (this.diff.fireGap[1] - this.diff.fireGap[0])) * gapMul;
      b.nextShotAt = Math.max(b.nextShotAt, time + gap);
    }

    if (playerHit) {
      const dmg = Math.max(1, Math.round(weaponDamage(w, zone, hitDist) * this.diff.dmgMul));
      this.hooks.onHitPlayer(b, dmg, zone, w.id, hitDist);
    }
  }
}
