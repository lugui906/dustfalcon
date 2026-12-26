import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { GAME, WEAPONS, WEAPON_BY_ID, PLAYER_COLORS, MAP, weaponDamage, clamp } from '../src/shared/gameData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATIC = path.resolve(__dirname, '../dist');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ZONES = new Set(['head', 'body', 'limb']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

const now = () => Date.now();
const round2 = (n) => Math.round(n * 100) / 100;
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

export function getLanAddresses() {
  const result = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        result.push({ address: net.address, score: scoreAddress(net.address) });
      }
    }
  }
  return result.sort((a, b) => b.score - a.score).map((n) => n.address);
}

function scoreAddress(ip) {
  if (ip.startsWith('192.168.')) return 4;
  if (ip.startsWith('10.')) return 3;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  if (ip.startsWith('169.254.')) return 0;
  return 1;
}

export function sanitizeName(input) {
  let name = String(input ?? '').replace(/[\u0000-\u001f\u007f<>`]/g, '').replace(/\s+/g, ' ').trim();
  name = Array.from(name).slice(0, 12).join('');
  if (!name) name = `游隼${Math.floor(10 + Math.random() * 89)}`;
  return name;
}

function sanitizeCode(input) {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function cleanVec(v, fallback = [0, 0, 0]) {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(isNum)) return null;
  if (Math.abs(v[0]) > 500 || Math.abs(v[1]) > 500 || Math.abs(v[2]) > 500) return null;
  return v.map((n) => round2(n));
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createGameServer(options = {}) {
  const config = {
    port: 3000,
    host: '0.0.0.0',
    staticDir: DEFAULT_STATIC,
    countdownMs: 3000,
    respawnMs: GAME.respawnMs,
    tickMs: 50,
    ...options,
  };

  const rooms = new Map();
  /** @type {Set<import('ws').WebSocket>} */
  const sockets = new Set();
  const startedAt = now();
  const stats = { totalJoins: 0, totalKills: 0, matches: 0 };

  // ───────────────────────────── HTTP ─────────────────────────────

  function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
  }

  function getInfo() {
    const lan = getLanAddresses();
    const port = addressInfo.port || config.port;
    const primary = lan[0] || '127.0.0.1';
    return {
      name: GAME.title,
      nameEn: GAME.titleEn,
      version: GAME.version,
      port,
      lanUrl: `http://${primary}:${port}`,
      addresses: lan.map((ip) => `http://${ip}:${port}`),
      rooms: [...rooms.values()].map((r) => ({
        code: r.code,
        status: r.status,
        players: r.players.size,
        max: GAME.maxPlayers,
      })),
      uptimeSec: Math.round((now() - startedAt) / 1000),
    };
  }

  function serveStatic(req, res, pathname) {
    const staticDir = path.resolve(config.staticDir);
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    let filePath = path.resolve(staticDir, rel);
    if (!filePath.startsWith(staticDir + path.sep) && filePath !== staticDir) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    let stat = null;
    try {
      stat = fs.statSync(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        stat = fs.statSync(filePath);
      }
    } catch {
      stat = null;
    }
    if (!stat) {
      // SPA 回退：没有扩展名的路径交给前端
      if (!path.extname(pathname) && pathname !== '/') {
        const indexPath = path.join(staticDir, 'index.html');
        if (fs.existsSync(indexPath)) {
          filePath = indexPath;
          stat = fs.statSync(indexPath);
        }
      }
    }
    if (!stat) {
      const hint = fs.existsSync(path.join(staticDir, 'index.html'))
        ? '资源不存在'
        : '尚未构建前端：请先运行 npm run build，或直接运行 npm run go';
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(hint);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  }

  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }
    if (pathname === '/api/info') return sendJson(res, 200, getInfo());
    if (pathname === '/api/health') return sendJson(res, 200, { ok: true, rooms: rooms.size, sockets: sockets.size });
    serveStatic(req, res, pathname);
  });

  const addressInfo = { port: 0 };

  // ───────────────────────────── Rooms ─────────────────────────────

  function newRoomCode() {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
    return `R${crypto.randomInt(1000, 9999)}`;
  }

  function createRoom() {
    const room = {
      code: newRoomCode(),
      hostId: null,
      status: 'lobby',
      players: new Map(),
      colorCursor: 0,
      createdAt: now(),
      countdownEnd: null,
      countdownMode: null,
      match: null,
      results: null,
      lastSnapshotAt: 0,
    };
    rooms.set(room.code, room);
    return room;
  }

  function colorFor(room) {
    const used = new Set([...room.players.values()].map((p) => p.color));
    for (let i = 0; i < PLAYER_COLORS.length; i++) {
      const c = PLAYER_COLORS[(room.colorCursor + i) % PLAYER_COLORS.length];
      if (!used.has(c)) {
        room.colorCursor = (room.colorCursor + i + 1) % PLAYER_COLORS.length;
        return c;
      }
    }
    return PLAYER_COLORS[room.colorCursor++ % PLAYER_COLORS.length];
  }

  function publicPlayer(p) {
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      isHost: p.room && p.room.hostId === p.id,
    };
  }

  function roomPublic(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      countdownEnd: room.countdownEnd,
      countdownMode: room.countdownMode,
      players: [...room.players.values()].map(publicPlayer),
      match: room.match
        ? {
            target: room.match.target,
            duration: room.match.duration,
            endsAt: room.match.endsAt,
            timeLeft: Math.max(0, room.match.endsAt - now()),
          }
        : null,
      results: room.status === 'ended' ? room.results : null,
    };
  }

  function snapshotPlayer(p) {
    return {
      id: p.id,
      x: round2(p.x),
      y: round2(p.y),
      z: round2(p.z),
      yaw: round2(p.yaw),
      pitch: round2(p.pitch),
      hp: Math.round(p.hp),
      kills: p.kills,
      deaths: p.deaths,
      alive: p.alive,
      crouch: p.crouch,
      speed: round2(p.speed),
      weapon: p.weapon,
      ping: p.ping,
    };
  }

  function safeSend(ws, data) {
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(typeof data === 'string' ? data : JSON.stringify(data));
    } catch {
      /* 连接已断开 */
    }
  }

  function broadcast(room, data, exceptId = null) {
    const raw = JSON.stringify(data);
    for (const p of room.players.values()) {
      if (p.id === exceptId) continue;
      safeSend(p.ws, raw);
    }
  }

  function broadcastRoom(room) {
    broadcast(room, { type: 'room', room: roomPublic(room), serverTime: now() });
  }

  function sendError(ws, message, code = null) {
    safeSend(ws, { type: 'error', message, code });
  }

  function pickSpawn(room, forPlayer) {
    const enemies = [...room.players.values()].filter(
      (p) => p.id !== forPlayer.id && p.alive && room.status === 'playing',
    );
    const scored = MAP.spawns.map((sp) => {
      let score;
      if (!enemies.length) {
        // 开局分散：尽量远离已经被分配出生点的玩家
        const placed = [...room.players.values()].filter(
          (p) => p.id !== forPlayer.id && p.spawnChosen && p.alive,
        );
        score = placed.length
          ? Math.min(...placed.map((p) => Math.hypot(p.x - sp.x, p.z - sp.z)))
          : Math.random() * 20;
      } else {
        score = Math.min(...enemies.map((p) => Math.hypot(p.x - sp.x, p.z - sp.z)));
      }
      return { sp, score: score + Math.random() * 1.5 };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[Math.floor(Math.random() * Math.min(3, scored.length))].sp;
  }

  function resetPlayerForMatch(p) {
    p.kills = 0;
    p.deaths = 0;
    p.hp = 100;
    p.alive = true;
    p.weapon = WEAPONS[0].id;
    p.lastDamagedAt = 0;
    p.lastShotAt = 0;
    p.lastHitAt = 0;
    p.respawnAt = 0;
    p.spawnChosen = false;
  }

  function placePlayer(room, p, sp) {
    p.x = sp.x;
    p.y = 0;
    p.z = sp.z;
    p.yaw = sp.yaw;
    p.pitch = 0;
    p.crouch = false;
    p.speed = 0;
    p.vy = 0;
    p.spawnChosen = true;
    p.lastDamagedAt = now();
  }

  function startMatch(room, at = now()) {
    for (const p of room.players.values()) resetPlayerForMatch(p);
    const order = shuffle([...room.players.values()]);
    for (const p of order) placePlayer(room, p, pickSpawn(room, p));

    room.status = 'playing';
    room.countdownEnd = null;
    room.countdownMode = null;
    room.results = null;
    room.lastSnapshotAt = 0;
    room.match = {
      target: GAME.killTarget,
      duration: GAME.matchDurationSec,
      startedAt: at,
      endsAt: at + GAME.matchDurationSec * 1000,
    };
    stats.matches++;

    const spawns = {};
    for (const p of room.players.values()) spawns[p.id] = [p.x, 0, p.z, p.yaw];

    broadcast(room, {
      type: 'start',
      match: { ...room.match, timeLeft: room.match.endsAt - at },
      spawns,
      hostId: room.hostId,
      serverTime: at,
    });
    broadcastRoom(room);
    broadcastSnapshot(room, at);
  }

  function endMatch(room, reason) {
    if (room.status !== 'playing') return;
    const players = [...room.players.values()];
    const results = players
      .map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        kills: p.kills,
        deaths: p.deaths,
        ping: p.ping,
      }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
    const winnerId = results[0]?.id || null;
    room.status = 'ended';
    room.results = { results, winnerId, reason, target: room.match?.target ?? GAME.killTarget };
    room.countdownEnd = null;
    room.countdownMode = null;
    broadcast(room, {
      type: 'matchEnd',
      results,
      winnerId,
      reason,
      hostId: room.hostId,
      target: room.match?.target ?? GAME.killTarget,
      t: now(),
    });
    broadcastRoom(room);
  }

  function respawnPlayer(room, p) {
    const sp = pickSpawn(room, p);
    placePlayer(room, p, sp);
    p.hp = 100;
    p.alive = true;
    p.weapon = WEAPONS[0].id;
    p.lastShotAt = 0;
    p.lastHitAt = 0;
    p.lastDamagedAt = 0;
    broadcast(room, {
      type: 'respawn',
      id: p.id,
      spawn: [sp.x, 0, sp.z, sp.yaw],
      hp: 100,
      weapon: p.weapon,
    });
  }

  function broadcastSnapshot(room, at = now()) {
    room.lastSnapshotAt = at;
    broadcast(room, {
      type: 'snap',
      t: at,
      status: room.status,
      hostId: room.hostId,
      match: room.match
        ? {
            target: room.match.target,
            duration: room.match.duration,
            endsAt: room.match.endsAt,
            timeLeft: Math.max(0, room.match.endsAt - at),
          }
        : null,
      players: [...room.players.values()].map(snapshotPlayer),
    });
  }

  function tick() {
    const t = now();
    for (const room of rooms.values()) {
      if (room.status === 'lobby') {
        // 大厅不再自动倒计时开战：只有房主发送 start 才立即开始
        continue;
      }
      if (room.status !== 'playing' || !room.match) continue;

      if (t >= room.match.endsAt) {
        endMatch(room, 'time');
        continue;
      }

      for (const p of room.players.values()) {
        if (!p.alive) {
          if (p.respawnAt && t >= p.respawnAt) respawnPlayer(room, p);
          continue;
        }
        if (p.hp < 100 && t - p.lastDamagedAt > GAME.regenDelayMs) {
          p.hp = Math.min(100, p.hp + (GAME.regenPerSec * config.tickMs) / 1000);
        }
      }

      if (t - room.lastSnapshotAt >= config.tickMs - 2) broadcastSnapshot(room, t);
    }
  }

  const tickTimer = setInterval(tick, config.tickMs);

  // ───────────────────────────── Player lifecycle ─────────────────────────────

  function makePlayer(ws, name, room) {
    return {
      id: crypto.randomUUID().slice(0, 8),
      name,
      color: colorFor(room),
      ws,
      room,
      joinedAt: now(),
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      vy: 0,
      hp: 100,
      alive: false,
      kills: 0,
      deaths: 0,
      weapon: WEAPONS[0].id,
      crouch: false,
      speed: 0,
      ping: 0,
      lastDamagedAt: 0,
      lastShotAt: 0,
      lastHitAt: 0,
      respawnAt: 0,
      spawnChosen: false,
    };
  }

  function removeFromRoom(ws) {
    const ctx = ws._df;
    if (!ctx || !ctx.room || !ctx.playerId) return;
    const room = ctx.room;
    const player = room.players.get(ctx.playerId);
    ctx.room = null;
    ctx.playerId = null;
    if (!player) return;
    room.players.delete(player.id);

    if (room.players.size === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === player.id) {
      // 房主离开后自动移交
      const next = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
      room.hostId = next.id;
    }

    if (room.status === 'playing') {
      broadcast(room, { type: 'system', text: `${player.name} 离开了战场`, tone: 'muted' });
    }
    broadcastRoom(room);
    if (room.status === 'playing') broadcastSnapshot(room);
  }

  function handleJoin(ws, msg) {
    if (ws._df.room) {
      removeFromRoom(ws);
    }
    const action = msg.action === 'create' || msg.action === 'join' || msg.action === 'quick' ? msg.action : 'quick';
    const name = sanitizeName(msg.name);
    let room = null;

    if (action === 'join') {
      const code = sanitizeCode(msg.code);
      if (!code) return sendError(ws, '请输入 4 位房间口令', 'BAD_CODE');
      room = rooms.get(code);
      if (!room) return sendError(ws, `没有找到口令为 ${code} 的房间，请核对后再试`, 'NO_ROOM');
    } else if (action === 'quick') {
      const candidates = [...rooms.values()]
        .filter((r) => r.status === 'lobby' && r.players.size < GAME.maxPlayers)
        .sort((a, b) => b.players.size - a.players.size || a.createdAt - b.createdAt);
      room = candidates[0] || null;
    }

    if (room && room.players.size >= GAME.maxPlayers) {
      return sendError(ws, `房间已满（最多 ${GAME.maxPlayers} 人）`, 'ROOM_FULL');
    }
    if (!room) room = createRoom();

    const player = makePlayer(ws, name, room);
    room.players.set(player.id, player);
    if (!room.hostId) room.hostId = player.id;
    ws._df.room = room;
    ws._df.playerId = player.id;
    stats.totalJoins++;

    const enteringMatch = room.status === 'playing';
    if (enteringMatch) {
      resetPlayerForMatch(player);
      placePlayer(room, player, pickSpawn(room, player));
      player.lastDamagedAt = 0;
    } else if (room.status === 'ended') {
      player.alive = false;
      player.hp = 0;
    }

    // 新玩家进入进行中的对局：立即获得自己的重生点
    if (enteringMatch) {
      placePlayer(room, player, pickSpawn(room, player));
    }

    safeSend(ws, {
      type: 'welcome',
      id: player.id,
      name: player.name,
      color: player.color,
      room: roomPublic(room),
      you: {
        spawn: enteringMatch ? [player.x, 0, player.z, player.yaw] : null,
        alive: enteringMatch,
      },
      config: { countdownMs: config.countdownMs, respawnMs: config.respawnMs },
      serverTime: now(),
    });

    if (enteringMatch) {
      broadcast(room, { type: 'system', text: `${player.name} 加入了战斗`, tone: 'info' }, player.id);
      broadcastRoom(room);
      broadcastSnapshot(room);
    } else if (room.status === 'lobby') {
      // 新玩家加入大厅后不自动开战，由房主点击「进入战场」手动开始
      broadcastRoom(room);
    } else {
      broadcastRoom(room);
    }
  }

  function handleState(ws, msg) {
    const ctx = ws._df;
    const room = ctx.room;
    if (!room) return;
    const p = room.players.get(ctx.playerId);
    if (!p) return;

    const num = (v, min, max, fallback) => (isNum(v) ? clamp(v, min, max) : fallback);
    p.x = num(msg.x, -MAP.half - 4, MAP.half + 4, p.x);
    p.y = num(msg.y, -3, 8, p.y);
    p.z = num(msg.z, -MAP.half - 4, MAP.half + 4, p.z);
    p.yaw = num(msg.yaw, -1000, 1000, p.yaw);
    p.pitch = num(msg.pitch, -1.55, 1.55, p.pitch);
    p.crouch = !!msg.crouch;
    p.speed = num(msg.speed, 0, 10, 0);
    if (typeof msg.weapon === 'string' && WEAPON_BY_ID[msg.weapon]) p.weapon = msg.weapon;
    if (isNum(msg.rtt)) p.ping = Math.round(clamp(msg.rtt, 0, 999));
  }

  function handleShot(ws, msg) {
    const ctx = ws._df;
    const room = ctx.room;
    if (!room || room.status !== 'playing') return;
    const p = room.players.get(ctx.playerId);
    if (!p || !p.alive) return;
    const weapon = WEAPON_BY_ID[msg.weapon];
    if (!weapon) return;
    const origin = cleanVec(msg.origin);
    const dir = cleanVec(msg.dir);
    const end = cleanVec(msg.end);
    if (!origin || !dir || !end) return;
    if (Math.hypot(dir[0], dir[1], dir[2]) < 0.5) return;
    const t = now();
    // 射速校验：留出网络抖动余量
    if (p.lastShotAt && t - p.lastShotAt < weapon.fireInterval * 1000 * 0.72) return;
    p.lastShotAt = t;
    broadcast(
      room,
      { type: 'shot', id: p.id, weapon: weapon.id, origin, dir, end, hit: !!msg.hit },
      p.id,
    );
  }

  function handleHit(ws, msg) {
    const ctx = ws._df;
    const room = ctx.room;
    if (!room || room.status !== 'playing') return;
    const attacker = room.players.get(ctx.playerId);
    if (!attacker || !attacker.alive) return;
    const target = room.players.get(String(msg.target));
    if (!target || target.id === attacker.id || !target.alive) return;
    const weapon = WEAPON_BY_ID[msg.weapon];
    if (!weapon) return;
    const zone = ZONES.has(msg.zone) ? msg.zone : 'body';
    const t = now();
    if (attacker.lastHitAt && t - attacker.lastHitAt < weapon.fireInterval * 1000 * 0.7) return;

    const distance = Math.hypot(target.x - attacker.x, target.z - attacker.z, (target.y || 0) - (attacker.y || 0));
    if (distance > weapon.range + 8) return;

    attacker.lastHitAt = t;
    const dmg = weaponDamage(weapon, zone, distance);
    target.hp = Math.max(0, target.hp - dmg);
    target.lastDamagedAt = t;

    broadcast(room, {
      type: 'damaged',
      target: target.id,
      attacker: attacker.id,
      hp: Math.round(target.hp),
      dmg,
      zone,
      weapon: weapon.id,
      t,
    });

    if (target.hp <= 0) {
      target.alive = false;
      target.hp = 0;
      target.deaths++;
      target.respawnAt = t + config.respawnMs;
      attacker.kills++;
      stats.totalKills++;
      broadcast(room, {
        type: 'kill',
        killer: { id: attacker.id, name: attacker.name, color: attacker.color, kills: attacker.kills },
        victim: { id: target.id, name: target.name, color: target.color, deaths: target.deaths },
        weapon: weapon.id,
        headshot: zone === 'head',
        t,
      });
      if (room.match && attacker.kills >= room.match.target) {
        endMatch(room, 'score');
      }
    }
  }

  function handleMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (!ws._df) ws._df = { room: null, playerId: null };

    switch (msg.type) {
      case 'join':
        handleJoin(ws, msg);
        break;
      case 'leave':
        removeFromRoom(ws);
        safeSend(ws, { type: 'left' });
        break;
      case 'state':
        handleState(ws, msg);
        break;
      case 'shot':
        handleShot(ws, msg);
        break;
      case 'hit':
        handleHit(ws, msg);
        break;
      case 'ping':
        safeSend(ws, { type: 'pong', t: msg.t, serverTime: now() });
        break;
      case 'start': {
        const room = ws._df.room;
        const p = room && room.players.get(ws._df.playerId);
        if (!room || !p) return;
        if (room.hostId !== p.id) return sendError(ws, '只有房主可以开始对局', 'NOT_HOST');
        if (room.status !== 'lobby') return;
        // 房主点击后立即开战，不再等待 3 秒倒计时
        startMatch(room, now());
        break;
      }
      case 'rematch': {
        const room = ws._df.room;
        const p = room && room.players.get(ws._df.playerId);
        if (!room || !p) return;
        if (room.hostId !== p.id) return sendError(ws, '只有房主可以开始下一局', 'NOT_HOST');
        if (room.status !== 'ended') return;
        // 房主点击“再来一局”立即开始新对局（不再回到大厅等 3 秒倒计时）
        startMatch(room, now());
        break;
      }
      default:
        break;
    }
  }

  // ───────────────────────────── WebSocket ─────────────────────────────

  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws) => {
    sockets.add(ws);
    ws._df = { room: null, playerId: null };
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => handleMessage(ws, data));
    ws.on('close', () => {
      removeFromRoom(ws);
      sockets.delete(ws);
    });
    ws.on('error', () => {
      /* close 事件会负责清理 */
    });
    safeSend(ws, { type: 'hello', serverTime: now(), version: GAME.version });
  });

  const heartbeat = setInterval(() => {
    for (const ws of sockets) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        /* ignore */
      }
    }
  }, 15000);

  server.on('listening', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object') addressInfo.port = addr.port;
    addressInfo.port = addressInfo.port || config.port;
  });

  function listen(port = config.port, host = config.host) {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        addressInfo.port = addr.port;
        resolve({ port: addr.port, info: getInfo() });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  }

  function close() {
    clearInterval(tickTimer);
    clearInterval(heartbeat);
    for (const ws of sockets) {
      try {
        ws.terminate();
      } catch {
        /* ignore */
      }
    }
    sockets.clear();
    return new Promise((resolve) => {
      wss.close(() => {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    });
  }

  return {
    server,
    wss,
    rooms,
    config,
    stats,
    listen,
    close,
    getInfo,
    addressInfo,
    _tick: tick,
  };
}
