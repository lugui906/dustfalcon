// 尘隼行动 DUSTFALCON — 客户端主控：输入、物理、武器、联机、HUD
import '@fontsource/barlow-condensed/400.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import * as THREE from 'three';
import {
  GAME,
  WEAPONS,
  WEAPON_BY_ID,
  MAP,
  clamp,
  lerpAngle,
  weaponDamage,
} from './shared/gameData.js';
import { World } from './game/World.js';
import { BotManager, DIFFICULTIES } from './game/Bots.js';
import { Character } from './game/Character.js';
import { ViewModel } from './game/ViewModel.js';
import { AudioEngine } from './game/AudioEngine.js';
import { Net } from './net/Net.js';
import { PLAYER, stepMovement, raycastWorld, raycastPlayers } from './game/physics.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = (n) => Math.round(n * 100) / 100;
const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// ───────────────────────────── 基础对象 ─────────────────────────────

const world = new World(canvas);
const vm = new ViewModel(world.renderer, world.envTex);
const audio = new AudioEngine();
const net = new Net();
const cam = world.camera;

const STORE_CALLSIGN = 'dustfalcon.callsign';
const STORE_SETTINGS = 'dustfalcon.settings';

function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(STORE_SETTINGS) || '{}'); } catch { s = {}; }
  return { sens: 1, fov: 90, vol: 0.7, offlineDifficulty: 'normal', aimAssist: true, ...(s && typeof s === 'object' ? s : {}) };
}

// 单机 AI 遭遇战参数
const OFFLINE = { botCount: 5, killTarget: 20, durationSec: 300 };

const state = {
  screen: 'menu', // menu | lobby | match | ended
  joining: false,
  paused: true,
  myId: null,
  myName: '',
  myColor: '#ffb347',
  config: { countdownMs: 3000, respawnMs: GAME.respawnMs },
  roomInfo: null,
  meta: new Map(), // id -> {id,name,color}
  match: null,
  lastSnap: [],
  results: null,
  serverInfo: null,
  isHost: false,

  // 本地玩家
  alive: false,
  hp: 100,
  kills: 0,
  deaths: 0,
  ping: 0,
  weaponId: 'rifle',
  ammo: { rifle: { mag: 30, reserve: 150 }, dmr: { mag: 8, reserve: 40 } },
  reloadT: -1,
  reloadDur: 2,
  switchT: -1,
  switchDur: 0.35,
  pendingWeapon: null,
  ads: 0,
  rightHeld: false,
  mouseDown: false,
  spaceHeld: false,
  fireCooldown: 0,
  autoReloadAt: -1,
  emptySoundAt: 0,
  recoilPitch: 0,
  recoilYaw: 0,
  pos: new THREE.Vector3(0, 0, 24),
  vel: new THREE.Vector3(0, 0, 0),
  yaw: 0,
  pitch: 0,
  onGround: true,
  crouchToggle: false,
  crouch: false,
  crouchK: 0,
  bobPhase: 0,
  stepDist: 0,
  landDip: 0,
  lookDX: 0,
  lookDY: 0,
  strafe: 0,
  sprinting: false,
  speedNow: 0,
  respawnAt: 0,
  killerName: '',
  killerId: null,
  lastDamageDir: 0,
  keys: {},
  scoreboardOpen: false,
  scoreSig: '',
  settings: loadSettings(),
  time: 0,
  stateSendT: 0,
  lastCountdown: null,
  goUntil: 0,
  settingsMode: false,
  resupplyT: 0,
  revealUntil: new Map(),
  // 单机 AI 对战
  offline: false,
  botTotal: 0,
  lastDamagedAt: -99,
  scoped: false,
};

/** 角色（远端玩家 / 单机 AI） */
const chars = new Map(); // id -> remote record

/** 单机 AI 管理器（首次进入单机模式时创建，复用渲染 / 标签 / 小地图 / 命中判定） */
const bots = { manager: null };
function botManager() {
  if (!bots.manager) {
    bots.manager = new BotManager({
      colliders: world.colliders,
      hooks: {
        createRecord: (meta) => {
          const rec = ensureChar(meta);
          state.meta.set(meta.id, meta);
          return rec;
        },
        getPlayer: () => ({
          id: state.myId || 'me',
          name: state.myName,
          color: state.myColor,
          x: state.pos.x,
          y: state.pos.y,
          z: state.pos.z,
          vx: state.vel.x,
          vz: state.vel.z,
          yaw: state.yaw,
          crouch: state.crouch,
          alive: state.alive && state.screen === 'match',
          hp: state.hp,
        }),
        onBotShot: offlineBotShot,
        onHitPlayer: offlineBotHitPlayer,
      },
    });
  }
  return bots.manager;
}

// ───────────────────────────── DOM 引用 ─────────────────────────────

const dom = {
  hud: $('hud'),
  menu: $('menu'),
  pause: $('pause'),
  results: $('results'),
  scope: $('scope'),
  loading: $('loading'),
  loadingText: $('loading-text'),
  lobbyInfo: $('lobby-info'),
  lobbyCode: $('lobby-code'),
  lobbyUrl: $('lobby-url'),
  lobbyPlayers: $('lobby-players'),
  callsign: $('callsign'),
  roomCode: $('room-code'),
  btnCreate: $('btn-create'),
  btnJoin: $('btn-join'),
  btnQuick: $('btn-quick'),
  btnCopy: $('btn-copy'),
  btnStart: $('btn-start'),
  btnLeave: $('btn-leave'),
  btnResume: $('btn-resume'),
  btnPauseLeave: $('btn-pause-leave'),
  btnRematch: $('btn-rematch'),
  btnResultLeave: $('btn-result-leave'),
  toast: $('toast'),
  centerToast: $('center-toast'),
  killFeed: $('kill-feed'),
  hitmarker: $('hitmarker'),
  crosshair: $('crosshair'),
  damageFlash: $('damage-flash'),
  damageDirs: $('damage-dirs'),
  respawnPanel: $('respawn-panel'),
  killerName: $('killer-name'),
  respawnTime: $('respawn-time'),
  hpValue: $('hp-value'),
  hpFill: $('hp-fill'),
  pingPill: $('ping-pill'),
  roomPill: $('room-pill'),
  weaponName: $('weapon-name'),
  weaponMode: $('weapon-mode'),
  ammoMag: $('ammo-mag'),
  ammoReserve: $('ammo-reserve'),
  reloadHint: $('reload-hint'),
  slots: [...document.querySelectorAll('#weapon-slots .slot')],
  matchTime: $('match-time'),
  matchClock: document.querySelector('.match-clock'),
  scoreGoal: $('score-goal'),
  stripRows: $('strip-rows'),
  sbRows: $('sb-rows'),
  scoreboard: $('scoreboard'),
  labels: $('world-labels'),
  compassStrip: $('compass-strip'),
  minimap: $('minimap'),
  setSens: $('set-sens'),
  setFov: $('set-fov'),
  setVol: $('set-vol'),
  setAssist: $('set-assist'),
  outAssist: $('out-assist'),
  outSens: $('out-sens'),
  outFov: $('out-fov'),
  outVol: $('out-vol'),
  menuVersion: $('menu-version'),
  resultKicker: $('result-kicker'),
  resultTitle: $('result-title'),
  resultPlace: $('result-place'),
  resultMain: $('result-main'),
  resultSub: $('result-sub'),
  resultRows: $('result-rows'),
  resultsNote: $('results-note'),
  pauseKicker: $('pause-kicker'),
  pauseTitle: $('pause-title'),
  pauseDesc: $('pause-desc'),
  btnMenuSettings: $('btn-menu-settings'),
  scoreStrip: $('score-strip'),
  btnOffline: $('btn-offline'),
  diffChips: [...document.querySelectorAll('#offline-diff .diff-chip')],
};

// 倒计时大字（动态创建，样式已在 CSS 中）
const countEl = document.createElement('div');
countEl.id = 'countdown-big';
countEl.style.zIndex = '65';
document.body.appendChild(countEl);

// ───────────────────────────── 界面辅助 ─────────────────────────────

let toastTimer = 0;
function showToast(text, kind = '') {
  dom.toast.textContent = text;
  dom.toast.className = 'toast' + (kind ? ' ' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 3400);
}

let centerToastTimer = 0;
function showCenterToast(html, kind = '', ms = 1500) {
  dom.centerToast.innerHTML = html;
  dom.centerToast.className = 'show' + (kind ? ' ' + kind : '');
  clearTimeout(centerToastTimer);
  centerToastTimer = setTimeout(() => { dom.centerToast.className = ''; }, ms);
}

function setLoading(on, text = '正在接入战场…') {
  dom.loadingText.textContent = text;
  dom.loading.classList.toggle('hidden', !on);
}

function serverNow() {
  if (state.offline) return Date.now();
  return net.clockOffset ? net.serverNow() : Date.now();
}

function ensureAudio() {
  try {
    audio.setVolume(state.settings.vol);
    audio.init();
    audio.resume();
  } catch { /* 忽略音频初始化失败 */ }
}

function inviteUrlFor(code) {
  const host = location.hostname;
  const useLan = (host === 'localhost' || host === '127.0.0.1' || host === '::1') && state.serverInfo?.lanUrl;
  const base = useLan ? state.serverInfo.lanUrl : location.origin;
  return `${base}/?room=${code}`;
}

// ───────────────────────────── 设置 ─────────────────────────────

function applySettingsUI() {
  const s = state.settings;
  dom.setSens.value = String(s.sens);
  dom.setFov.value = String(s.fov);
  dom.setVol.value = String(s.vol);
  if (dom.setAssist) dom.setAssist.checked = s.aimAssist !== false;
  if (dom.outAssist) dom.outAssist.textContent = s.aimAssist !== false ? '开' : '关';
  dom.outSens.textContent = Number(s.sens).toFixed(2);
  dom.outFov.textContent = String(Math.round(s.fov));
  dom.outVol.textContent = String(Math.round(s.vol * 100));
  audio.setVolume(s.vol);
}
function saveSettings() {
  try { localStorage.setItem(STORE_SETTINGS, JSON.stringify(state.settings)); } catch { /* ignore */ }
}
dom.setSens.addEventListener('input', () => {
  state.settings.sens = clamp(Number(dom.setSens.value) || 1, 0.3, 2.5);
  applySettingsUI(); saveSettings();
});
dom.setFov.addEventListener('input', () => {
  state.settings.fov = clamp(Number(dom.setFov.value) || 90, 70, 110);
  applySettingsUI(); saveSettings();
});
dom.setVol.addEventListener('input', () => {
  state.settings.vol = clamp(Number(dom.setVol.value) || 0, 0, 1);
  applySettingsUI(); saveSettings();
});
dom.setAssist?.addEventListener('change', () => {
  state.settings.aimAssist = !!dom.setAssist.checked;
  applySettingsUI(); saveSettings();
});

// ───────────────────────────── 菜单 / 房间 ─────────────────────────────

function clearChars() {
  for (const c of chars.values()) {
    try { c.char.dispose(); } catch { /* ignore */ }
    c.label?.root?.remove();
  }
  chars.clear();
}

function resetToMenu() {
  state.joining = false;
  setLoading(false);
  state.screen = 'menu';
  state.paused = false;
  state.myId = null;
  state.roomInfo = null;
  state.match = null;
  state.alive = false;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.keys = {};
  state.scoreboardOpen = false;
  state.meta.clear();
  state.scoreSig = '';
  state.lastSnap = [];
  state.isHost = false;
  clearChars();
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch { /* ignore */ }
  }
  state.settingsMode = false;
  state.revealUntil?.clear?.();
  state.offline = false;
  state.botTotal = 0;
  state.lastDamagedAt = -99;
  state.scoped = false;
  bots.manager?.stop();
  resetPauseCopy();
  dom.hud.classList.add('hidden');
  dom.hud.classList.remove('scoped');
  dom.pause.classList.add('hidden');
  dom.results.classList.add('hidden');
  dom.scope.classList.add('hidden');
  dom.scoreboard.classList.add('hidden');
  dom.respawnPanel.classList.add('hidden');
  dom.menu.classList.remove('hidden');
  dom.lobbyInfo.classList.add('hidden');
  dom.killFeed.innerHTML = '';
  hideCountdown();
  document.title = `${GAME.title} · ${GAME.titleEn}`;
}

function showLobby() {
  state.screen = 'lobby';
  state.paused = false;
  state.alive = false;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  dom.hud.classList.add('hidden');
  dom.pause.classList.add('hidden');
  dom.results.classList.add('hidden');
  dom.scope.classList.add('hidden');
  dom.respawnPanel.classList.add('hidden');
  dom.menu.classList.remove('hidden');
  dom.lobbyInfo.classList.remove('hidden');
  dom.lobbyInfo.classList.remove('hidden');
  renderLobby();
}

function hideCountdown() {
  countEl.className = '';
  countEl.textContent = '';
  state.lastCountdown = null;
}

function renderLobby() {
  const room = state.roomInfo;
  if (!room) {
    dom.lobbyInfo.classList.add('hidden');
    return;
  }
  if (state.screen !== 'lobby') {
    dom.lobbyInfo.classList.add('hidden');
    return;
  }
  dom.lobbyInfo.classList.remove('hidden');
  dom.lobbyCode.textContent = room.code;
  dom.lobbyUrl.textContent = inviteUrlFor(room.code);
  const players = room.players || [];
  dom.lobbyPlayers.innerHTML = players
    .map((p) => {
      const self = p.id === state.myId ? ' self' : '';
      const host = p.isHost || p.id === room.hostId ? '<em>房主</em>' : '';
      return `<span class="lobby-player${self}" style="--accent:${esc(p.color)}"><i></i>${esc(p.name)}${host}</span>`;
    })
    .join('');
  state.isHost = !!state.myId && room.hostId === state.myId;
  dom.btnStart.disabled = !state.isHost;
  const startMain = dom.btnStart.querySelector('.btn-main');
  if (startMain) startMain.textContent = state.isHost ? '进入战场' : '等待房主开始';
  dom.btnCreate.disabled = false;
  dom.btnJoin.disabled = false;
  dom.btnQuick.disabled = false;
}

async function doJoin(action) {
  if (state.joining) return;
  ensureAudio();
  const name = dom.callsign.value.trim();
  const code = dom.roomCode.value.trim().toUpperCase();
  if (action === 'join' && code.length !== 4) {
    showToast('请输入 4 位房间口令', 'error');
    dom.roomCode.focus();
    return;
  }
  state.joining = true;
  setLoading(true, action === 'create' ? '正在创建房间…' : action === 'join' ? '正在查找房间…' : '正在接入战场…');
  try {
    if (!net.connected) await net.connect();
  } catch (e) {
    state.joining = false;
    setLoading(false);
    // 没有联机服务器：自动切入单机 AI 对战，保证随时能玩
    showToast('无法连接联机服务器，已进入单机 AI 对战', 'ok');
    startOfflineMatch();
    return;
  }
  net.join(action, name, code);
  setTimeout(() => {
    if (state.joining && !state.offline) {
      state.joining = false;
      setLoading(false);
      showToast('服务器没有响应，请稍后再试（也可以直接点「单机对战 · AI」）', 'error');
    }
  }, 5000);
}

dom.btnCreate.addEventListener('click', () => doJoin('create'));
dom.btnJoin.addEventListener('click', () => doJoin('join'));
dom.btnQuick.addEventListener('click', () => doJoin('quick'));
dom.roomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doJoin('join');
});
dom.callsign.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    if (dom.roomCode.value.trim()) doJoin('join');
    else doJoin('quick');
  }
});

dom.btnCopy.addEventListener('click', async () => {
  const code = state.roomInfo?.code;
  if (!code) return;
  const text = `尘隼行动 DUSTFALCON · 局域网 3D 对战，房间口令 ${code}，打开 ${inviteUrlFor(code)} 加入`;
  try {
    await navigator.clipboard.writeText(text);
    showToast('邀请信息已复制，发给同一局域网的朋友吧', 'ok');
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('邀请信息已复制', 'ok');
    } catch {
      showToast('复制失败，请手动分享房间口令 ' + code, 'error');
    }
  }
});

dom.btnStart.addEventListener('click', () => {
  ensureAudio();
  audio.ui();
  if (!state.isHost) return;
  // 在用户点击的手势内先锁定鼠标：服务器立即开战，进入战斗后无需再点“继续战斗”
  if (state.screen === 'lobby' && !pointerLocked()) {
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* 浏览器不支持时由对局内暂停界面兜底 */ }
  }
  net.send({ type: 'start' });
});

// ── 单机 AI 对战入口 ──
function syncOfflineUI() {
  const cur = DIFFICULTIES[state.settings.offlineDifficulty] ? state.settings.offlineDifficulty : 'normal';
  for (const el of dom.diffChips) el.classList.toggle('active', el.dataset.diff === cur);
  const diff = DIFFICULTIES[cur];
  const sub = dom.btnOffline?.querySelector('.btn-sub');
  if (sub && diff) sub.textContent = `无需联机 · ${OFFLINE.botCount} 名 AI「${diff.name}」小队等你交火`;
}
dom.btnOffline?.addEventListener('click', () => startOfflineMatch());
for (const el of dom.diffChips) {
  el.addEventListener('click', () => {
    const id = el.dataset.diff;
    if (!DIFFICULTIES[id]) return;
    state.settings.offlineDifficulty = id;
    saveSettings();
    syncOfflineUI();
    audio.ui();
  });
}

// 从主菜单直接打开设置（复用暂停面板的设置区）
function openMenuSettings() {
  ensureAudio();
  audio.ui();
  state.settingsMode = true;
  dom.pauseKicker.textContent = 'SETTINGS · 作战设置';
  dom.pauseTitle.textContent = '设置';
  dom.pauseDesc.textContent = '调整鼠标灵敏度、视野、音量与瞄准辅助，修改会自动保存在本机，下一场对局仍然生效。';
  dom.btnPauseLeave.classList.add('hidden');
  dom.btnResume.querySelector('.btn-main').textContent = '完成';
  dom.pause.classList.remove('hidden');
}
function closeMenuSettings() {
  state.settingsMode = false;
  dom.pause.classList.add('hidden');
  dom.btnPauseLeave.classList.remove('hidden');
  dom.btnResume.querySelector('.btn-main').textContent = '继续战斗';
  applySettingsUI();
}
function resetPauseCopy() {
  const offline = state.offline;
  dom.pauseKicker.textContent = offline ? 'PAUSED · 单机暂停' : 'PAUSED · 战术暂停';
  dom.pauseTitle.textContent = '行动暂停';
  dom.pauseDesc.textContent = offline
    ? '单机对战中 AI 也会暂停。点击“继续战斗”、画面空白处或按 Enter 重新锁定视角；灵敏度 / 视野 / 音量 / 瞄准辅助可在下方调整。'
    : '鼠标已释放。点击“继续战斗”、画面任意空白处或按 Enter 重新锁定视角；你的士兵会留在原地待命。灵敏度 / 视野 / 音量 / 瞄准辅助可在下方调整。';
  dom.btnPauseLeave.classList.remove('hidden');
  const lv = dom.btnPauseLeave.querySelector('.btn-main');
  if (lv) lv.textContent = offline ? '退出单机对战' : '离开房间';
  dom.btnResume.querySelector('.btn-main').textContent = '继续战斗';
}
dom.btnMenuSettings.addEventListener('click', openMenuSettings);

function leaveRoom() {
  ensureAudio();
  audio.ui();
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  // 单机模式不通知服务器；联机模式正常离开房间
  if (!state.offline) net.send({ type: 'leave' });
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch { /* ignore */ }
  }
  resetToMenu();
  dom.callsign.value = state.myName || dom.callsign.value;
}
dom.btnLeave.addEventListener('click', leaveRoom);
dom.btnPauseLeave.addEventListener('click', leaveRoom);
dom.btnResultLeave.addEventListener('click', leaveRoom);
dom.btnRematch.addEventListener('click', () => {
  ensureAudio();
  audio.ui();
  if (state.offline) {
    startOfflineMatch();
    return;
  }
  if (!state.isHost) return;
  // 在点击手势内先锁定鼠标：服务器立即开战，新一局开始后无需再点“继续战斗”
  if (state.screen === 'ended' && !pointerLocked()) {
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* 失败时由对局内暂停界面兜底 */ }
  }
  net.send({ type: 'rematch' });
  // 兜底：若服务器未响应，1.5 秒后释放鼠标，避免停留在结算界面时无法点击
  setTimeout(() => {
    if (state.screen === 'ended' && pointerLocked()) {
      try { document.exitPointerLock(); } catch { /* ignore */ }
    }
  }, 1500);
});
dom.btnResume.addEventListener('click', () => {
  ensureAudio();
  audio.ui();
  if (state.settingsMode) {
    closeMenuSettings();
    return;
  }
  requestLock(true);
});
// 暂停/设置界面：点击空白处继续（或关闭设置）
dom.pause.addEventListener('click', (e) => {
  if (e.target.closest('button, input, label')) return;
  ensureAudio();
  audio.ui();
  if (state.settingsMode) closeMenuSettings();
  else if (state.screen === 'match') requestLock(true);
});

// ───────────────────────────── 输入 ─────────────────────────────

function pointerLocked() {
  return document.pointerLockElement === canvas;
}

function requestLock(showPauseOnFail = false) {
  if (state.screen !== 'match') return;
  if (pointerLocked()) {
    setPaused(false);
    return;
  }
  let asked = false;
  try {
    const p = canvas.requestPointerLock();
    asked = true;
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch { asked = false; }
  setTimeout(() => {
    if (state.screen !== 'match') return;
    if (pointerLocked()) {
      setPaused(false);
    } else if (showPauseOnFail) {
      setPaused(true);
    }
  }, 350);
}

function setPaused(on) {
  if (state.screen !== 'match') {
    state.paused = false;
    if (!state.settingsMode) dom.pause.classList.add('hidden');
    return;
  }
  if (on) resetPauseCopy();
  state.paused = on;
  dom.pause.classList.toggle('hidden', !on);
  if (on) {
    state.mouseDown = false;
    state.spaceHeld = false;
    state.rightHeld = false;
    state.keys = {};
    dom.scoreboard.classList.add('hidden');
    state.scoreboardOpen = false;
  }
}

document.addEventListener('pointerlockchange', () => {
  if (state.screen !== 'match') return;
  if (pointerLocked()) {
    setPaused(false);
    return;
  }
  // 失去鼠标锁定时立刻松开扳机与所有移动键，防止“持续射击”
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.keys = {};
  if (pointerLocked()) setPaused(false);
  else if (!state.alive && state.screen === 'match') {
    // 阵亡期间丢失指针锁定：显示暂停，重生后由玩家继续
    setPaused(true);
  } else setPaused(true);
});

document.addEventListener('pointerlockerror', () => {
  if (state.screen === 'match') setPaused(true);
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('mousedown', (e) => {
  ensureAudio();
  if (state.screen !== 'match' || !pointerLocked()) return;
  if (e.target !== canvas) return;
  if (state.paused) return;
  if (e.button === 0) {
    state.mouseDown = true;
    tryFire();
    e.preventDefault();
  } else if (e.button === 2) {
    state.rightHeld = true;
    e.preventDefault();
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) state.mouseDown = false;
  if (e.button === 2) state.rightHeld = false;
}, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    state.mouseDown = false;
    state.spaceHeld = false;
    state.rightHeld = false;
    state.keys = {};
  }
});
window.addEventListener('blur', () => {
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.keys = {};
  state.scoreboardOpen = false;
  dom.scoreboard.classList.add('hidden');
});

document.addEventListener('mousemove', (e) => {
  if (state.screen !== 'match' || state.paused || !pointerLocked()) return;
  const w = WEAPON_BY_ID[state.weaponId];
  // 辅助瞄准：准星贴近目标时降低镜头转速，方便微调跟枪（单机 / 联机都生效）
  let slow = 1;
  if (state.settings.aimAssist !== false && state.alive) {
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(state.pitch, state.yaw, 0, 'YXZ'));
    const near = aimAssistFind({ x: cam.position.x, y: cam.position.y, z: cam.position.z }, dir, 0.026);
    if (near) slow = near.veryClose ? 0.28 : 0.48;
  }
  const base = 0.0021 * state.settings.sens * (1 + (w.adsSens - 1) * state.ads) * slow;
  const dx = e.movementX || 0;
  const dy = e.movementY || 0;
  const dYaw = -dx * base;
  const dPitch = -dy * base;
  state.yaw += dYaw;
  state.pitch = clamp(state.pitch + dPitch, -1.48, 1.48);
  state.lookDX = clamp(state.lookDX + dYaw * 0.5, -0.16, 0.16);
  state.lookDY = clamp(state.lookDY + dPitch * 0.5, -0.16, 0.16);
});

window.addEventListener('keydown', (e) => {
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.code === 'Tab') {
    e.preventDefault();
    if (state.screen === 'match' && !state.paused) {
      state.scoreboardOpen = true;
      dom.scoreboard.classList.remove('hidden');
    }
    return;
  }
  if (state.screen !== 'match') return;
  if (e.code === 'Space') e.preventDefault();
  ensureAudio();
  if (state.paused) {
    // 暂停时按 Enter / 空格 也能直接回到战斗（键盘事件同样算用户手势）
    if (e.repeat) return;
    if (!state.settingsMode && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) requestLock(true);
    return;
  }
  // 空格 = 射击：按下立即开火，按住持续连射（射速由武器 fireInterval 控制，长按不会连跳）
  if (e.code === 'Space') {
    state.spaceHeld = true;
    if (!e.repeat) tryFire();
    return;
  }
  state.keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyR') startReload();
  else if (e.code === 'Digit1') switchWeapon('rifle');
  else if (e.code === 'Digit2') switchWeapon('dmr');
  else if (e.code === 'KeyF') tryJump();
  else if (e.code === 'KeyC') {
    if (state.alive) state.crouchToggle = !state.crouchToggle;
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') state.spaceHeld = false;
  state.keys[e.code] = false;
  if (e.code === 'Tab') {
    state.scoreboardOpen = false;
    dom.scoreboard.classList.add('hidden');
  }
});

window.addEventListener('wheel', (e) => {
  if (state.screen !== 'match' || state.paused || !state.alive) return;
  if (Math.abs(e.deltaY) < 2) return;
  switchWeapon(state.weaponId === 'rifle' ? 'dmr' : 'rifle');
}, { passive: true });

// ───────────────────────────── 武器逻辑 ─────────────────────────────

function currentWeapon() {
  return WEAPON_BY_ID[state.weaponId];
}

function resetLoadout(weaponId = 'rifle') {
  for (const w of WEAPONS) {
    state.ammo[w.id] = { mag: w.magSize, reserve: w.reserveMax };
  }
  state.weaponId = weaponId;
  state.reloadT = -1;
  state.switchT = -1;
  state.pendingWeapon = null;
  state.ads = 0;
  state.rightHeld = false;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.fireCooldown = 0;
  state.autoReloadAt = -1;
  state.resupplyT = 0;
  state.recoilPitch = 0;
  state.recoilYaw = 0;
  vm.setWeapon(weaponId);
  vm.root.visible = true;
  updateWeaponUI();
}

function updateWeaponUI() {
  const w = currentWeapon();
  dom.weaponName.textContent = w.name;
  dom.weaponMode.textContent = w.mode;
  dom.slots.forEach((el, i) => el.classList.toggle('active', WEAPONS[i]?.id === state.weaponId));
}

function startReload() {
  if (state.screen !== 'match' || state.paused || !state.alive) return;
  if (state.reloadT >= 0 || state.switchT >= 0) return;
  const w = currentWeapon();
  const a = state.ammo[state.weaponId];
  if (a.mag >= w.magSize || a.reserve <= 0) return;
  state.reloadT = w.reloadTime;
  state.reloadDur = w.reloadTime;
  state.autoReloadAt = -1;
  audio.reload(w.reloadTime);
}

function finishReload() {
  const w = currentWeapon();
  const a = state.ammo[state.weaponId];
  const need = w.magSize - a.mag;
  const take = Math.min(need, a.reserve);
  a.mag += take;
  a.reserve -= take;
  state.reloadT = -1;
  updateWeaponUI();
}

function switchWeapon(id) {
  if (state.screen !== 'match' || state.paused || !state.alive) return;
  if (!WEAPON_BY_ID[id] || id === state.weaponId) return;
  if (state.switchT >= 0 && state.pendingWeapon === id) return;
  if (state.switchT >= 0) return;
  const target = WEAPON_BY_ID[id];
  state.pendingWeapon = id;
  state.switchT = target.switchTime;
  state.switchDur = target.switchTime;
  state.reloadT = -1;
  state.autoReloadAt = -1;
  audio.switch();
}

function finishSwitch() {
  const id = state.pendingWeapon;
  state.pendingWeapon = null;
  state.switchT = -1;
  if (!id) return;
  state.weaponId = id;
  state.reloadT = -1;
  vm.setWeapon(id);
  updateWeaponUI();
}

function tryJump() {
  if (state.screen !== 'match' || state.paused || !state.alive) return;
  if (!state.onGround) return;
  if (state.crouch) return;
  state.vel.y = PLAYER.jumpSpeed;
  state.onGround = false;
}

function remotePlayerList() {
  const list = [];
  for (const c of chars.values()) {
    if (!c.alive) continue;
    list.push({ id: c.id, x: c.x, y: c.y, z: c.z, yaw: c.yaw, crouch: c.crouch, alive: c.alive });
  }
  return list;
}

function firstPersonAim(adsK) {
  const ay = state.yaw + state.recoilYaw;
  const ap = clamp(state.pitch + state.recoilPitch, -1.52, 1.52);
  const euler = new THREE.Euler(ap, ay, 0, 'YXZ');
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(euler);
  return { dir, euler, ay, ap };
}

/** 当前可辅助瞄准的目标（单机为 AI 小队，联机为房间内其他玩家） */
function aimAssistTargets() {
  const list = [];
  if (state.offline) {
    if (!bots.manager) return list;
    for (const b of bots.manager.bots.values()) {
      if (b.alive) list.push({ x: b.pos.x, y: b.pos.y, z: b.pos.z, crouch: false });
    }
  } else {
    for (const c of chars.values()) {
      if (c.alive && c.init) list.push({ x: c.x, y: c.y, z: c.z, crouch: c.crouch });
    }
  }
  return list;
}

/**
 * 瞄准辅助：寻找准星附近、视线无遮挡的目标（单机 AI / 联机玩家通用）。
 * cone 为额外容差角（弧度）；返回目标胸口位置及“非常接近准星”标记。
 */
function aimAssistFind(origin, dir, cone = 0.02) {
  if (state.settings.aimAssist === false || !state.alive) return null;
  let best = null;
  let bestScore = Infinity;
  for (const t of aimAssistTargets()) {
    const tx = t.x - origin.x;
    const tz = t.z - origin.z;
    const hd = Math.hypot(tx, tz);
    if (hd < 1.5 || hd > 85) continue;
    const ty = t.y + (t.crouch ? 0.92 : 1.28) - origin.y;
    const len = Math.hypot(tx, ty, tz);
    if (len < 1) continue;
    const dot = (dir.x * tx + dir.y * ty + dir.z * tz) / len;
    const ang = Math.acos(clamp(dot, -1, 1));
    const hitRadius = 0.62 + len * 0.03; // 越远容差越宽，补偿远处目标过小
    const reach = Math.atan2(hitRadius, Math.max(3, hd)) + cone;
    if (ang > reach) continue;
    // 有墙体/集装箱遮挡则不辅助
    const wHit = raycastWorld(origin, { x: tx / len, y: ty / len, z: tz / len }, len - 0.3, world.colliders);
    if (wHit.hit && wHit.dist < len - 0.6) continue;
    const score = ang / reach;
    if (score < bestScore) {
      bestScore = score;
      best = {
        x: t.x,
        y: t.y + (t.crouch ? 0.92 : 1.28),
        z: t.z,
        len,
        veryClose: ang < reach * 0.45,
      };
    }
  }
  return best;
}

function wrapPi(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * 辅助瞄准 · 准星粘附：视线靠近目标时让镜头轻轻跟住目标中心，
 * 对横向移动的目标也能稳定跟枪（单机 AI / 联机玩家通用，可在设置关闭）。
 */
function aimAssistMagnet(dt) {
  if (state.settings.aimAssist === false || !state.alive) return;
  if (state.reloadT >= 0 || state.switchT >= 0) return;
  const { dir } = firstPersonAim(0);
  const eyeY = state.pos.y + (state.crouch ? PLAYER.crouchEye : PLAYER.standEye);
  const origin = { x: state.pos.x, y: eyeY, z: state.pos.z };
  const near = aimAssistFind(origin, dir, 0.03);
  if (!near) return;
  const tx = near.x - origin.x, ty = near.y - origin.y, tz = near.z - origin.z;
  const targetYaw = Math.atan2(-tx, -tz);
  const targetPitch = Math.atan2(ty, Math.hypot(tx, tz));
  const dYaw = wrapPi(targetYaw - (state.yaw + state.recoilYaw));
  const dPitch = targetPitch - (state.pitch + state.recoilPitch);
  const k = (1 - Math.exp(-dt * (state.ads > 0.5 ? 7.5 : 4.6))) * 0.9;
  state.yaw += dYaw * k;
  state.pitch = clamp(state.pitch + dPitch * k, -1.48, 1.48);
}

function tryFire() {
  if (state.screen !== 'match' || state.paused || !state.alive) return false;
  if (state.reloadT >= 0 || state.switchT >= 0) return false;
  if (state.fireCooldown > 0) return false;
  const w = currentWeapon();
  const a = state.ammo[state.weaponId];
  if (a.mag <= 0) {
    if (state.time - state.emptySoundAt > 0.18) {
      state.emptySoundAt = state.time;
      audio.empty();
    }
    if (a.reserve > 0 && state.reloadT < 0) startReload();
    return false;
  }

  a.mag -= 1;
  state.fireCooldown = w.fireInterval;

  const adsK = state.ads;
  const { dir: baseDir, euler } = firstPersonAim(adsK);
  const right = new THREE.Vector3(1, 0, 0).applyEuler(euler);
  const up = new THREE.Vector3(0, 1, 0).applyEuler(euler);
  const hs = Math.hypot(state.vel.x, state.vel.z);
  let spread = adsK > 0.5 ? w.spreadAds : w.spreadHip;
  if (hs > 1.2) spread += w.spreadMove * clamp(hs / PLAYER.walkSpeed, 0, 1.2);
  if (!state.onGround) spread += w.spreadAir;
  const rx = (Math.random() - 0.5) * 2 * spread;
  const ry = (Math.random() - 0.5) * 2 * spread;
  let dir = baseDir.clone().addScaledVector(right, rx).addScaledVector(up, ry).normalize();

  // 枪口位于摄像机位置
  const origin = { x: cam.position.x, y: cam.position.y, z: cam.position.z };

  // 辅助瞄准：准星已大致对准目标时，把弹道向胸口轻拉，减少“明明打中了却不掉血”（单机 / 联机通用）
  if (state.settings.aimAssist !== false) {
    const assist = aimAssistFind(origin, dir, state.ads > 0.5 ? 0.026 : 0.036);
    if (assist) {
      const ax = assist.x - origin.x, ay = assist.y - origin.y, az = assist.z - origin.z;
      const al = Math.hypot(ax, ay, az) || 1;
      const k = state.ads > 0.5 ? 0.95 : 0.85;
      dir = dir
        .multiplyScalar(1 - k)
        .add(new THREE.Vector3(ax / al, ay / al, az / al).multiplyScalar(k))
        .normalize();
    }
  }

  const worldHit = raycastWorld(origin, dir, w.range, world.colliders);
  const playerHit = raycastPlayers(origin, dir, w.range, remotePlayerList());

  let hit = false;
  let hitTarget = null;
  let hitZone = null;
  let endDist = worldHit.dist;
  if (playerHit && playerHit.dist < worldHit.dist - 0.04) {
    hit = true;
    hitTarget = playerHit.id;
    hitZone = playerHit.zone;
    endDist = playerHit.dist;
  }
  const end = {
    x: origin.x + dir.x * endDist,
    y: origin.y + dir.y * endDist,
    z: origin.z + dir.z * endDist,
  };

  if (state.offline) {
    // 单机：本地直接结算命中与伤害
    if (hit && hitTarget) offlinePlayerHit(hitTarget, hitZone, w.id, endDist);
  } else {
    net.send({
      type: 'shot',
      weapon: w.id,
      origin: [round2(origin.x), round2(origin.y), round2(origin.z)],
      dir: [round2(dir.x * 1000) / 1000, round2(dir.y * 1000) / 1000, round2(dir.z * 1000) / 1000],
      end: [round2(end.x), round2(end.y), round2(end.z)],
      hit,
    });

    if (hit && hitTarget) {
      net.send({ type: 'hit', target: hitTarget, zone: hitZone, weapon: w.id });
    }
  }

  // ── 本地手感与特效 ──
  vm.fire();
  audio.shot(w.id, false);
  const muzzle = {
    x: origin.x + dir.x * 0.75 + right.x * 0.16 - up.x * 0.13,
    y: origin.y + dir.y * 0.75 + right.y * 0.16 - up.y * 0.13,
    z: origin.z + dir.z * 0.75 + right.z * 0.16 - up.z * 0.13,
  };
  world.flashAt(muzzle.x, muzzle.y, muzzle.z, 5.5);
  world.spawnTracer(muzzle, end, w.tracerColor);

  if (hit) {
    const n = { x: -dir.x, y: -dir.y, z: -dir.z };
    world.impact(end.x, end.y, end.z, n.x, n.y, n.z, 'ground', true);
  } else if (worldHit.hit) {
    const p = worldHit.point;
    world.impact(p.x, p.y, p.z, worldHit.normal.x, worldHit.normal.y, worldHit.normal.z, worldHit.kind, false);
  }

  const recoilMul = adsK > 0.5 ? 0.55 : 0.85;
  state.recoilPitch += w.recoilPitch * recoilMul;
  state.recoilYaw += (Math.random() - 0.5) * 2 * w.recoilYaw * recoilMul;

  if (a.mag === 0) {
    state.autoReloadAt = 0.4;
  }
  updateWeaponUI();
  return true;
}

// ───────────────────────────── 本地玩家生命周期 ─────────────────────────────

function setLocalSpawn(sp) {
  state.pos.set(sp[0], sp[1] || 0, sp[2]);
  state.vel.set(0, 0, 0);
  state.yaw = sp[3] || 0;
  state.pitch = 0;
  state.onGround = true;
  state.crouchToggle = false;
  state.crouch = false;
  state.crouchK = 0;
  state.bobPhase = 0;
  state.stepDist = 0;
  state.landDip = 0;
  state.lookDX = 0;
  state.lookDY = 0;
  state.recoilPitch = 0;
  state.recoilYaw = 0;
  state.speedNow = 0;
}

function enterMatch(spawn) {
  if (!spawn) return;
  state.screen = 'match';
  state.paused = true;
  state.alive = true;
  state.hp = 100;
  state.kills = 0;
  state.deaths = 0;
  state.killerName = '';
  state.killerId = null;
  state.respawnAt = 0;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.keys = {};
  state.scoreboardOpen = false;
  state.autoReloadAt = -1;
  state.lastDamagedAt = -99;
  state.lastSnap = [];
  state.scoreSig = '';
  state.lastCountdown = null;
  state.revealUntil.clear();
  clearChars();
  setLocalSpawn(spawn);
  resetLoadout('rifle');
  dom.menu.classList.add('hidden');
  dom.lobbyInfo.classList.add('hidden');
  dom.results.classList.add('hidden');
  dom.pause.classList.add('hidden');
  dom.scope.classList.add('hidden');
  dom.scoreboard.classList.add('hidden');
  dom.respawnPanel.classList.add('hidden');
  dom.scoreStrip.classList.add('hidden');
  dom.hud.classList.remove('hidden');
  dom.hud.classList.remove('low-hp');
  dom.crosshair.classList.remove('ads', 'target');
  dom.hitmarker.className = '';
  dom.killFeed.innerHTML = '';
  dom.labels.innerHTML = '';
  dom.damageDirs.innerHTML = '';
  document.title = `战斗中 · ${GAME.title}`;
  // 行动开始提示
  countEl.textContent = '行动开始';
  countEl.className = '';
  void countEl.offsetWidth;
  countEl.className = 'go';
  state.goUntil = performance.now() + 1150;
  ensureAudio();
  if (audio.ctx) audio.beep(true);
  // 让菜单按钮失去焦点，避免空格键误触按钮
  if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
  requestLock(true);
}

function applyRespawn(spawn, weapon, hp = 100) {
  if (state.screen !== 'match') {
    // 以房间内进行中对局身份加入时，由 enterMatch 接管
    return;
  }
  setLocalSpawn(spawn);
  state.alive = true;
  state.hp = hp;
  state.killerName = '';
  state.killerId = null;
  state.respawnAt = 0;
  state.reloadT = -1;
  state.switchT = -1;
  state.pendingWeapon = null;
  state.fireCooldown = 0;
  state.ads = 0;
  state.rightHeld = false;
  state.mouseDown = false;
  state.spaceHeld = false;
  resetLoadout(weapon || 'rifle');
  dom.respawnPanel.classList.add('hidden');
  dom.hud.classList.remove('low-hp');
  if (state.paused && !pointerLocked() && !dom.pause.classList.contains('hidden')) {
    // 若暂停界面正显示，保留它，由玩家点击“继续战斗”
  } else if (!pointerLocked()) {
    requestLock(false);
  }
}

function localDie(killInfo) {
  state.alive = false;
  state.hp = 0;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.killerName = killInfo.killer.name;
  state.killerId = killInfo.killer.id;
  const respawnMs = state.config?.respawnMs ?? GAME.respawnMs;
  state.respawnAt = (killInfo.t || serverNow()) + respawnMs;
  dom.killerName.textContent = state.killerName || '—';
  dom.respawnTime.textContent = String(Math.ceil(respawnMs / 1000));
  dom.respawnPanel.classList.remove('hidden');
  audio.death();
}

// ───────────────────────────── 远端角色 ─────────────────────────────

function ensureChar(meta) {
  let c = chars.get(meta.id);
  if (c) {
    if (meta.name && c.name !== meta.name) {
      c.name = meta.name;
      if (c.label) c.label.name.textContent = meta.name;
    }
    if (meta.color && c.color !== meta.color) {
      c.color = meta.color;
      if (c.label) c.label.root.style.setProperty('--accent', meta.color);
    }
    return c;
  }
  const char = new Character(world.scene, meta);
  char.setWeapon('rifle');
  const root = document.createElement('div');
  root.className = 'world-label';
  root.style.setProperty('--accent', meta.color || '#ffb347');
  root.innerHTML = '<div class="wl-name"></div><div class="wl-hp"><i></i></div><div class="wl-dist"></div>';
  const nameEl = root.querySelector('.wl-name');
  const hpEl = root.querySelector('.wl-hp i');
  const distEl = root.querySelector('.wl-dist');
  nameEl.textContent = meta.name || '';
  dom.labels.appendChild(root);
  c = {
    id: meta.id,
    name: meta.name || '',
    color: meta.color || '#ffb347',
    char,
    label: { root, name: nameEl, hp: hpEl, dist: distEl },
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
    tx: 0, ty: 0, tz: 0, tyaw: 0, tpitch: 0,
    speed: 0,
    crouch: false,
    alive: false,
    weapon: 'rifle',
    hp: 100,
    init: false,
  };
  chars.set(meta.id, c);
  return c;
}

function metaFor(id) {
  const m = state.meta.get(id);
  if (m) return m;
  const fromRoom = (state.roomInfo?.players || []).find((p) => p.id === id);
  if (fromRoom) {
    const meta = { id, name: fromRoom.name, color: fromRoom.color };
    state.meta.set(id, meta);
    return meta;
  }
  return null;
}

function updateRemoteFromSnap(p) {
  const meta = metaFor(p.id);
  if (!meta) return;
  const c = ensureChar(meta);
  const x = p.x, y = p.y, z = p.z;
  const moved = Math.hypot(x - c.tx, y - c.ty, z - c.tz);
  const teleported = !c.init || !p.alive === false && !c.alive ? !c.init : moved > 9;
  if (teleported || moved > 9) {
    c.x = x; c.y = y; c.z = z;
    c.yaw = p.yaw;
    c.pitch = p.pitch;
    c.init = true;
  }
  c.tx = x; c.ty = y; c.tz = z;
  c.tyaw = p.yaw;
  c.tpitch = p.pitch;
  c.speed = p.speed || 0;
  c.crouch = !!p.crouch;
  c.hp = p.hp;
  c.alive = !!p.alive;
  if (c.weapon !== p.weapon) {
    c.weapon = p.weapon;
    c.char.setWeapon(p.weapon);
  }
}

function updateRemotes(dt, time) {
  const k = 1 - Math.exp(-dt * 16);
  for (const c of chars.values()) {
    if (!c.init) continue;
    c.x += (c.tx - c.x) * k;
    c.y += (c.ty - c.y) * k;
    c.z += (c.tz - c.z) * k;
    c.pitch += (c.tpitch - c.pitch) * k;
    c.yaw = lerpAngle(c.yaw, c.tyaw, k);
    c.char.root.position.set(c.x, c.y, c.z);
    c.char.root.rotation.y = c.yaw;
    c.char.update(dt, time, {
      alive: c.alive,
      crouch: c.crouch,
      speed: c.alive ? c.speed : 0,
      pitch: c.pitch,
    });
  }
}

function updateLabels() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const v = new THREE.Vector3();
  for (const c of chars.values()) {
    const lab = c.label;
    if (!lab) continue;
    if (!c.alive || !c.init || state.screen === 'menu' || state.screen === 'lobby') {
      lab.root.classList.remove('visible');
      continue;
    }
    const headY = c.y + (c.crouch ? 1.25 : 1.8) + 0.42;
    v.set(c.x, headY, c.z);
    const dist = cam.position.distanceTo(v);
    v.project(cam);
    const onScreen = v.z < 1 && v.x > -1.02 && v.x < 1.02 && v.y > -1.04 && v.y < 1.04 && dist < 48;
    if (!onScreen) {
      lab.root.classList.remove('visible');
      continue;
    }
    const px = (v.x * 0.5 + 0.5) * w;
    const py = (-v.y * 0.5 + 0.5) * h;
    lab.root.style.transform = `translate(${Math.round(px)}px,${Math.round(py)}px) translate(-50%,-100%)`;
    lab.root.classList.add('visible');
    const hpPct = clamp(Math.round(c.hp), 0, 100);
    lab.hp.style.width = hpPct + '%';
    const distText = Math.round(dist) + 'm';
    if (lab.dist.textContent !== distText) lab.dist.textContent = distText;
  }
}

// ───────────────────────────── 单机 AI 对战 ─────────────────────────────

/** 选一个远离存活 AI 的出生点（单机玩家重生 / 开局用） */
function pickOfflineSpawn() {
  const mgr = bots.manager;
  const alive = mgr ? [...mgr.bots.values()].filter((b) => b.alive) : [];
  const scored = MAP.spawns.map((sp) => {
    let d = 20 + Math.random() * 8;
    if (alive.length) d = Math.min(...alive.map((b) => Math.hypot(b.pos.x - sp.x, b.pos.z - sp.z))) + Math.random() * 3;
    return { sp, d };
  }).sort((a, b) => b.d - a.d);
  return scored[Math.floor(Math.random() * Math.min(3, scored.length))].sp;
}

/** 把单机对局的玩家 + AI 战绩同步到排行榜 / 计分板 */
function syncOfflineSnap() {
  if (!state.offline) return;
  const mgr = bots.manager;
  const list = [{
    id: state.myId, x: round2(state.pos.x), y: round2(state.pos.y), z: round2(state.pos.z),
    kills: state.kills, deaths: state.deaths, ping: 0,
    alive: state.alive, hp: Math.round(state.hp), weapon: state.weaponId,
  }];
  if (mgr) {
    for (const b of mgr.bots.values()) {
      list.push({
        id: b.id, x: round2(b.pos.x), y: 0, z: round2(b.pos.z),
        kills: b.kills, deaths: b.deaths, ping: 0,
        alive: b.alive, hp: Math.round(b.hp), weapon: b.weapon,
      });
    }
  }
  state.lastSnap = list;
  updateScores(list);
}

/** 进入单机 AI 遭遇战（不依赖服务器 / 房间） */
function startOfflineMatch(diffId) {
  ensureAudio();
  audio.ui();
  const wanted = DIFFICULTIES[diffId]
    ? diffId
    : DIFFICULTIES[state.settings.offlineDifficulty]
      ? state.settings.offlineDifficulty
      : 'normal';
  const diff = DIFFICULTIES[wanted];
  // 若此前在联机房间 / 结算 / 暂停界面，先脱离房间并清理状态
  if (!state.offline && state.roomInfo) {
    try { net.send({ type: 'leave' }); } catch { /* ignore */ }
  }
  resetToMenu();
  state.offline = true;
  state.isHost = true;
  state.myId = 'me';
  state.myColor = '#ffb347';
  let name = String(dom.callsign.value || '').replace(/[\u0000-\u001f\u007f<>`]/g, '').replace(/\s+/g, ' ').trim();
  name = Array.from(name).slice(0, 12).join('') || '沙暴';
  state.myName = name;
  dom.callsign.value = name;
  try { localStorage.setItem(STORE_CALLSIGN, name); } catch { /* ignore */ }
  state.meta.set('me', { id: 'me', name, color: state.myColor });
  state.settings.offlineDifficulty = diff.id;
  saveSettings();
  syncOfflineUI();
  state.botTotal = OFFLINE.botCount;
  const nowMs = Date.now();
  state.match = {
    target: OFFLINE.killTarget,
    duration: OFFLINE.durationSec,
    startedAt: nowMs,
    endsAt: nowMs + OFFLINE.durationSec * 1000,
  };
  state.roomInfo = {
    code: 'AI', status: 'playing', hostId: 'me',
    players: [{ id: 'me', name, color: state.myColor, isHost: true }],
    match: state.match,
  };
  state.config.respawnMs = GAME.respawnMs;
  const sp = pickOfflineSpawn();
  // enterMatch 会重置本地玩家状态并锁定鼠标；之后创建 AI 小队
  enterMatch([sp.x, 0, sp.z, sp.yaw]);
  botManager().start(diff, OFFLINE.botCount);
  syncOfflineSnap();
  showCenterToast(`单机遭遇战 · <b>${esc(diff.name)}</b>难度<br><small>击败 ${OFFLINE.killTarget} 名 AI，或坚持到时间结束</small>`, '', 2600);
  document.title = `单机对战 · ${GAME.title}`;
}

/** AI 开火：枪口焰、曳光、弹着点与枪声（纯本地表现） */
function offlineBotShot(b, w, muzzle, end, playerHit, worldImpact) {
  const rec = b.record;
  if (rec?.char) rec.char.muzzleFlash();
  world.flashAt(muzzle.x, muzzle.y, muzzle.z, 3.2);
  world.spawnTracer(muzzle, end, w.tracerColor);
  const dist = Math.hypot(b.pos.x - state.pos.x, b.pos.z - state.pos.z);
  audio.shot(w.id, true, dist);
  // 开火会在小地图上暴露位置 3.5 秒
  state.revealUntil.set(b.id, state.time + 3.5);
  if (worldImpact) {
    world.impact(worldImpact.x, worldImpact.y, worldImpact.z, worldImpact.nx, worldImpact.ny, worldImpact.nz, worldImpact.kind, false);
  } else if (playerHit) {
    const dx = end.x - muzzle.x, dy = end.y - muzzle.y, dz = end.z - muzzle.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    world.impact(end.x, end.y, end.z, -dx / l, -dy / l, -dz / l, 'ground', true);
  }
}

/** AI 命中玩家：扣血、受伤反馈、阵亡结算 */
function offlineBotHitPlayer(b, dmg, zone, weaponId, dist) {
  if (!state.alive || state.screen !== 'match' || !state.offline) return;
  state.hp = Math.max(0, state.hp - dmg);
  state.lastDamagedAt = state.time;
  dom.damageFlash.classList.remove('show');
  void dom.damageFlash.offsetWidth;
  dom.damageFlash.classList.add('show');
  setTimeout(() => dom.damageFlash.classList.remove('show'), 90);
  audio.hurt();
  addDamageDir(b.pos.x, b.pos.z);
  state.killerName = b.name;
  state.killerId = b.id;
  if (state.hp <= 0) {
    b.kills += 1;
    state.deaths += 1;
    const t = Date.now();
    localDie({ killer: { id: b.id, name: b.name }, t });
    pushKillFeed({
      killer: { id: b.id, name: b.name, color: b.color, kills: b.kills },
      victim: { id: state.myId, name: state.myName, color: state.myColor, deaths: state.deaths },
      weapon: weaponId,
      headshot: zone === 'head',
      t,
    });
    syncOfflineSnap();
  }
}

/** 玩家命中 AI */
function offlinePlayerHit(botId, zone, weaponId, distance) {
  if (!state.offline) return;
  const mgr = bots.manager;
  const b = mgr?.get(botId);
  if (!b || !b.alive || !state.alive) return;
  const weapon = WEAPON_BY_ID[weaponId] || WEAPONS[0];
  const z = zone === 'head' ? 'head' : zone === 'limb' ? 'limb' : 'body';
  const dmg = weaponDamage(weapon, z, distance);
  b.hp = Math.max(0, b.hp - dmg);
  b.record.hp = b.hp;
  b.record.char.flash();
  mgr.notifyDamaged(botId, state.time);
  const killed = b.hp <= 0;
  showHitmarker(z === 'head', killed);
  audio.hit(z === 'head', killed);
  if (killed) offlineKillBot(b, weaponId, z === 'head');
  else syncOfflineSnap();
}

/** AI 被击倒：计入战绩、播报击杀，并安排稍后重生 */
function offlineKillBot(b, weaponId, headshot) {
  b.alive = false;
  b.hp = 0;
  b.deaths += 1;
  b.vel.set(0, 0, 0);
  b.path = null;
  b.canSee = false;
  b.goal = null;
  const respawnMs = state.config?.respawnMs ?? GAME.respawnMs;
  b.respawnAt = state.time + respawnMs / 1000;
  b.respawnAtReal = performance.now() + respawnMs; // 用真实时间，低帧率下也准时重生
  const rec = b.record;
  rec.alive = false;
  rec.hp = 0;
  rec.speed = 0;
  state.kills += 1;
  const t = Date.now();
  pushKillFeed({
    killer: { id: state.myId, name: state.myName, color: state.myColor, kills: state.kills },
    victim: { id: b.id, name: b.name, color: b.color, deaths: b.deaths },
    weapon: weaponId,
    headshot,
    t,
  });
  showCenterToast(`击倒 <b>${esc(b.name)}</b>${headshot ? ' <small>爆头</small>' : ''}`, 'kill', 1600);
  if (state.match && state.kills >= state.match.target) {
    finishOfflineMatch('score');
  } else {
    syncOfflineSnap();
  }
}

/** 单机玩家重新部署 */
function offlineRespawnPlayer() {
  if (state.screen !== 'match' || !state.offline) return;
  const sp = pickOfflineSpawn();
  applyRespawn([sp.x, 0, sp.z, sp.yaw], 'rifle', 100);
  state.lastDamagedAt = -99;
  audio.respawn();
  showCenterToast('重新部署 · 返回战场', '', 1300);
  if (!pointerLocked() && dom.pause.classList.contains('hidden')) requestLock(false);
  syncOfflineSnap();
}

/** 单机对局结束：本地生成战绩并复用结算面板 */
function finishOfflineMatch(reason) {
  if (state.screen !== 'match' || !state.offline) return;
  state.screen = 'ended';
  state.paused = false;
  state.alive = false;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.keys = {};
  state.isHost = true;
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch { /* ignore */ }
  }
  dom.pause.classList.add('hidden');
  dom.scope.classList.add('hidden');
  dom.respawnPanel.classList.add('hidden');
  dom.scoreboard.classList.add('hidden');
  const mgr = bots.manager;
  const results = [
    { id: state.myId, name: state.myName, color: state.myColor, kills: state.kills, deaths: state.deaths, ping: 0 },
    ...[...(mgr ? mgr.bots.values() : [])].map((b) => ({
      id: b.id, name: b.name, color: b.color, kills: b.kills, deaths: b.deaths, ping: 0,
    })),
  ].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
  const m = {
    results,
    winnerId: results[0]?.id || null,
    reason,
    hostId: state.myId,
    target: state.match?.target ?? OFFLINE.killTarget,
    t: Date.now(),
  };
  state.results = m;
  showResults(m);
  document.title = `对局结束 · ${GAME.title}`;
}

// ───────────────────────────── 联机事件 ─────────────────────────────

net.on('welcome', (m) => {
  if (state.offline) return;
  state.joining = false;
  setLoading(false);
  state.myId = m.id;
  state.myName = m.name;
  state.myColor = m.color;
  state.roomInfo = m.room;
  if (m.config) state.config = { ...state.config, ...m.config };
  state.meta.clear();
  state.meta.set(m.id, { id: m.id, name: m.name, color: m.color });
  try { localStorage.setItem(STORE_CALLSIGN, m.name); } catch { /* ignore */ }
  dom.callsign.value = m.name;
  dom.roomCode.value = m.room.code;
  if (m.room.status === 'playing' && m.you?.spawn) {
    state.match = m.room.match;
    enterMatch(m.you.spawn);
    showCenterToast('已加入进行中的战斗', '', 1500);
  } else {
    showLobby();
  }
});

net.on('room', (m) => {
  if (state.offline) return;
  const prev = state.roomInfo;
  state.roomInfo = m.room;
  state.meta.clear();
  for (const p of m.room.players || []) state.meta.set(p.id, { id: p.id, name: p.name, color: p.color });
  state.isHost = !!state.myId && m.room.hostId === state.myId;
  if (m.room.status === 'lobby') {
    if (state.screen === 'ended' || state.screen === 'match') {
      // 上一局结束 / 房主发起再来一局
      clearChars();
      state.match = null;
      state.results = null;
      if (document.pointerLockElement === canvas) {
        try { document.exitPointerLock(); } catch { /* ignore */ }
      }
      showLobby();
    } else if (state.screen === 'menu') {
      showLobby();
    } else {
      renderLobby();
    }
  } else if (m.room.status === 'playing') {
    state.match = m.room.match || state.match;
    if (state.screen === 'lobby') renderLobby();
  } else if (m.room.status === 'ended') {
    renderLobby();
  }
  updateHostUI();
});

net.on('start', (m) => {
  if (state.offline) return;
  state.match = m.match;
  state.roomInfo = { ...(state.roomInfo || {}), status: 'playing', hostId: m.hostId, match: m.match };
  state.isHost = m.hostId === state.myId;
  const sp = m.spawns?.[state.myId];
  if (sp) enterMatch(sp);
  else showToast('未收到重生点，请重新加入房间', 'error');
});

net.on('snap', (m) => {
  if (state.offline) return;
  if (state.screen !== 'match' && state.screen !== 'ended') return;
  if (m.match) state.match = m.match;
  if (m.hostId) {
    state.roomInfo = { ...(state.roomInfo || {}), hostId: m.hostId };
    state.isHost = m.hostId === state.myId;
  }
  const list = m.players || [];
  state.lastSnap = list;
  state.snapAt = m.t;
  const seen = new Set();
  for (const p of list) {
    seen.add(p.id);
    if (p.id === state.myId) {
      state.kills = p.kills;
      state.deaths = p.deaths;
      state.ping = p.ping;
      if (state.screen === 'match') {
        if (p.alive && !state.alive) {
          applyRespawn([p.x, p.y, p.z, p.yaw], p.weapon || 'rifle', p.hp || 100);
        } else if (!p.alive && state.alive) {
          localDie({
            killer: { id: state.killerId || '', name: state.killerName || '战场' },
            t: m.t || serverNow(),
          });
        } else if (p.alive) {
          // 服务端权威血量（升级回血 / 受击）
          state.hp = p.hp;
        }
      }
    } else if (state.screen === 'match' || state.screen === 'ended') {
      updateRemoteFromSnap(p);
    }
  }
  // 清理离开的玩家
  for (const [id, c] of [...chars.entries()]) {
    if (id === state.myId) continue;
    if (!seen.has(id)) {
      try { c.char.dispose(); } catch { /* ignore */ }
      c.label?.root?.remove();
      chars.delete(id);
    }
  }
  updateScores(list);
});

net.on('shot', (m) => {
  if (state.offline) return;
  if (m.id === state.myId) return;
  // 开火会在小地图上暴露 3.5 秒位置
  state.revealUntil.set(m.id, state.time + 3.5);
  const c = chars.get(m.id);
  const w = WEAPON_BY_ID[m.weapon] || WEAPONS[0];
  const [ox, oy, oz] = m.origin || [0, 0, 0];
  const [dx, dy, dz] = m.dir || [0, 0, -1];
  const [ex, ey, ez] = m.end || [ox, oy, oz];
  if (c) {
    c.char.muzzleFlash();
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    const muzzle = {
      x: c.x + fx * 0.8 - fz * 0.18,
      y: c.y + (c.crouch ? 1.05 : 1.55),
      z: c.z + fz * 0.8 + fx * 0.18,
    };
    world.spawnTracer(muzzle, { x: ex, y: ey, z: ez }, w.tracerColor);
    const d = Math.hypot(c.x - state.pos.x, c.z - state.pos.z);
    audio.shot(m.weapon, true, d);
  }
  if (!m.hit) {
    const wh = raycastWorld({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, w.range, world.colliders);
    if (wh.hit) {
      const p = wh.point;
      world.impact(p.x, p.y, p.z, wh.normal.x, wh.normal.y, wh.normal.z, wh.kind, false);
    } else {
      world.impact(ex, ey, ez, 0, 1, 0, 'ground', false);
    }
  } else {
    world.impact(ex, ey, ez, -dx, -dy, -dz, 'ground', true);
  }
});

let hitmarkerTimer = 0;
function showHitmarker(head, kill) {
  dom.hitmarker.className = '';
  void dom.hitmarker.offsetWidth;
  dom.hitmarker.className = 'show' + (head ? ' head' : '') + (kill ? ' kill' : '');
  clearTimeout(hitmarkerTimer);
  hitmarkerTimer = setTimeout(() => { dom.hitmarker.className = ''; }, 200);
}

net.on('damaged', (m) => {
  if (state.offline) return;
  if (m.target === state.myId) {
    state.hp = m.hp;
    dom.damageFlash.classList.remove('show');
    void dom.damageFlash.offsetWidth;
    dom.damageFlash.classList.add('show');
    setTimeout(() => dom.damageFlash.classList.remove('show'), 90);
    audio.hurt();
    if (m.attacker && m.attacker !== state.myId) {
      const attacker = state.meta.get(m.attacker);
      const c = chars.get(m.attacker);
      let ax = c?.x, az = c?.z;
      if (ax === undefined) {
        const snapP = state.lastSnap.find((p) => p.id === m.attacker);
        if (snapP) { ax = snapP.x; az = snapP.z; }
      }
      if (ax !== undefined && typeof ax === 'number') addDamageDir(ax, az);
      if (attacker) state.killerName = attacker.name;
    }
  } else {
    const c = chars.get(m.target);
    if (c) {
      c.hp = m.hp;
      c.char.flash();
    }
  }
  if (m.attacker === state.myId && m.target !== state.myId) {
    showHitmarker(m.zone === 'head', m.hp <= 0);
    audio.hit(m.zone === 'head', m.hp <= 0);
  }
});

function addDamageDir(ax, az) {
  if (typeof ax !== 'number' || typeof az !== 'number') return;
  const dx = ax - state.pos.x;
  const dz = az - state.pos.z;
  const bearing = Math.atan2(dx, -dz);
  const heading = -state.yaw;
  const rel = bearing - heading;
  const el = document.createElement('div');
  el.className = 'dmg-dir';
  el.style.transform = `rotate(${rel}rad)`;
  dom.damageDirs.appendChild(el);
  setTimeout(() => el.classList.add('fade'), 40);
  setTimeout(() => el.remove(), 1350);
}

const WEAPON_SHORT = Object.fromEntries(WEAPONS.map((w) => [w.id, w.short]));

function pushKillFeed(k) {
  const mine = k.killer.id === state.myId;
  const victimMe = k.victim.id === state.myId;
  const entry = document.createElement('div');
  entry.className = 'kf-entry' + (mine ? ' mine' : '') + (victimMe ? ' victim-me' : '');
  const wName = WEAPON_SHORT[k.weapon] || '隼-I';
  entry.innerHTML =
    `<span class="kf-killer" style="color:${esc(k.killer.color)}">${esc(k.killer.name)}</span>` +
    `<span class="kf-weapon">${esc(wName)}</span>` +
    (k.headshot ? '<span class="kf-head">爆头</span>' : '') +
    `<span class="kf-victim" style="color:${esc(k.victim.color)}">${esc(k.victim.name)}</span>`;
  dom.killFeed.prepend(entry);
  while (dom.killFeed.children.length > 6) dom.killFeed.lastElementChild.remove();
  setTimeout(() => entry.classList.add('out'), 5200);
  setTimeout(() => entry.remove(), 5650);
}

net.on('kill', (m) => {
  if (state.offline) return;
  pushKillFeed(m);
  state.kills = m.killer.id === state.myId ? m.killer.kills : state.kills;
  state.deaths = m.victim.id === state.myId ? m.victim.deaths : state.deaths;
  if (m.killer.id === state.myId) {
    const wName = WEAPON_SHORT[m.weapon] || '';
    showCenterToast(`击倒 <b>${esc(m.victim.name)}</b>${m.headshot ? ' <small>爆头</small>' : ''}`, 'kill', 1600);
  }
  if (m.victim.id === state.myId) {
    localDie(m);
  } else {
    const c = chars.get(m.victim.id);
    if (c) {
      c.alive = false;
      c.hp = 0;
    }
  }
});

net.on('respawn', (m) => {
  if (state.offline) return;
  if (m.id === state.myId) {
    applyRespawn(m.spawn, m.weapon, m.hp || 100);
    audio.respawn();
    showCenterToast('重新部署 · 返回战场', '', 1300);
    if (state.screen === 'match' && !pointerLocked() && dom.pause.classList.contains('hidden')) {
      requestLock(false);
    }
  } else {
    const c = chars.get(m.id);
    if (c && m.spawn) {
      const [x, y, z, yaw] = m.spawn;
      c.x = c.tx = x; c.y = c.ty = y; c.z = c.tz = z;
      c.yaw = c.tyaw = yaw; c.pitch = c.tpitch = 0;
      c.alive = true; c.hp = m.hp || 100; c.init = true; c.speed = 0; c.crouch = false;
      if (m.weapon && c.weapon !== m.weapon) {
        c.weapon = m.weapon;
        c.char.setWeapon(m.weapon);
      }
    }
  }
});

net.on('matchEnd', (m) => {
  if (state.offline) return;
  if (state.screen !== 'match') return;
  state.screen = 'ended';
  state.results = m;
  state.paused = false;
  state.alive = false;
  state.mouseDown = false;
  state.spaceHeld = false;
  state.rightHeld = false;
  state.keys = {};
  state.isHost = m.hostId === state.myId;
  if (document.pointerLockElement === canvas) {
    try { document.exitPointerLock(); } catch { /* ignore */ }
  }
  dom.pause.classList.add('hidden');
  dom.scope.classList.add('hidden');
  dom.respawnPanel.classList.add('hidden');
  dom.scoreboard.classList.add('hidden');
  showResults(m);
  document.title = `对局结束 · ${GAME.title}`;
});

net.on('system', (m) => {
  if (state.offline) return;
  if (!m?.text) return;
  showCenterToast(esc(m.text), '', 1800);
});

net.on('error', (m) => {
  if (state.offline) return;
  if (!m || typeof m.message !== 'string') return;
  state.joining = false;
  setLoading(false);
  dom.btnCreate.disabled = false;
  dom.btnJoin.disabled = false;
  dom.btnQuick.disabled = false;
  showToast(m.message || '发生未知错误', 'error');
  if (state.screen === 'lobby') renderLobby();
});

net.on('left', () => {
  if (state.offline) return;
  resetToMenu();
});

net.on('close', () => {
  // 单机模式不依赖服务器，断线不影响本地 AI 对战
  if (state.offline) return;
  if (state.joining || state.screen === 'match' || state.screen === 'lobby' || state.screen === 'ended') {
    resetToMenu();
    showToast('与服务器的连接已断开', 'error');
  }
});

// ───────────────────────────── 结算 ─────────────────────────────

function showResults(m) {
  const results = m.results || [];
  const myIdx = results.findIndex((r) => r.id === state.myId);
  const place = myIdx >= 0 ? myIdx + 1 : results.length;
  const won = m.winnerId === state.myId;
  dom.resultKicker.textContent = m.reason === 'score' ? 'KILL TARGET REACHED' : 'MATCH COMPLETE';
  dom.resultTitle.textContent = m.reason === 'score' ? '击杀目标达成' : '时间到 · 对局结束';
  dom.resultPlace.textContent = String(place);
  dom.resultMain.textContent = won ? '胜利' : `第 ${place} 名`;
  const mine = results[myIdx];
  dom.resultSub.textContent = mine ? `${mine.kills} 击杀 · ${mine.deaths} 阵亡` : '';
  dom.resultRows.innerHTML = results
    .map((r, i) => {
      const cls = 'result-row' + (r.id === state.myId ? ' me' : '');
      const crown = i === 0 ? ' <span class="r-crown">♛</span>' : '';
      return `<div class="${cls}"><span>${i + 1}</span><span class="r-name"><i class="strip-dot" style="background:${esc(r.color)}"></i>${esc(r.name)}${crown}</span><span class="r-kills">${r.kills}</span><span class="r-deaths">${r.deaths}</span></div>`;
    })
    .join('');
  dom.btnRematch.disabled = !state.isHost;
  const rematchMain = dom.btnRematch.querySelector('.btn-main');
  if (rematchMain) rematchMain.textContent = state.isHost ? '再来一局' : '等待房主';
  const leaveMain = dom.btnResultLeave.querySelector('.btn-main');
  if (leaveMain) leaveMain.textContent = state.offline ? '返回主菜单' : '离开房间';
  dom.resultsNote.textContent = state.offline
    ? '单机 AI 对战 · 点击“再来一局”立即重新开始，AI 小队会重新部署'
    : state.isHost
      ? '你是房主：点击“再来一局”立即重新开战'
      : `等待房主 ${results.find((r) => r.id === m.hostId)?.name || ''} 开始下一局…`;
  dom.results.classList.remove('hidden');
  dom.hud.classList.add('hidden');
  if (audio.ctx) audio.beep(won);
}

// ───────────────────────────── HUD：排行榜 ─────────────────────────────

function updateHostUI() {
  if (state.screen === 'lobby') renderLobby();
}

function updateScores(list) {
  if (!list) return;
  const sorted = [...list].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id.localeCompare(b.id));
  // 单人热身时不显示底部“实时排名”条，避免遮挡视野
  dom.scoreStrip?.classList.toggle('hidden', sorted.length < 2);
  const sig = sorted.map((p) => `${p.id}:${p.kills}:${p.deaths}`).join('|');
  if (sig === state.scoreSig) return;
  state.scoreSig = sig;
  const rowHtml = (p, i, mode) => {
    const meta = metaFor(p.id) || { name: '玩家', color: '#ffb347' };
    const me = p.id === state.myId ? ' me' : '';
    if (mode === 'strip') {
      return `<div class="strip-row${me}"><span class="strip-rank">${i + 1}</span><span class="strip-name"><i class="strip-dot" style="background:${esc(meta.color)}"></i>${esc(meta.name)}</span><span class="strip-kills">${p.kills}</span></div>`;
    }
    return `<div class="sb-row${me}"><span class="sb-rank">${i + 1}</span><span class="sb-name"><i class="strip-dot" style="background:${esc(meta.color)}"></i>${esc(meta.name)}</span><span>${p.kills}</span><span>${p.deaths}</span><span>${p.ping ?? 0} ms</span></div>`;
  };
  // 实时排名取前 5；若自己不在前 5，则用自己替换最后一行，保证随时能看到自己的名次
  const stripList = sorted.slice(0, 5).map((p) => ({ p, rank: sorted.indexOf(p) }));
  const myRank = sorted.findIndex((p) => p.id === state.myId);
  if (myRank >= 5 && stripList.length) {
    stripList[stripList.length - 1] = { p: sorted[myRank], rank: myRank };
  }
  dom.stripRows.innerHTML = stripList.map(({ p, rank }) => rowHtml(p, rank, 'strip')).join('') ||
    '<div class="strip-empty">等待玩家…</div>';
  dom.sbRows.innerHTML = sorted.map((p, i) => rowHtml(p, i, 'sb')).join('');
}

// ───────────────────────────── HUD：罗盘 / 小地图 ─────────────────────────────

function buildCompass() {
  const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 72; i++) {
    const ang = (((i - 24) * 15) % 360 + 360) % 360;
    const d = document.createElement('div');
    d.className = 'comp-tick' + (ang % 90 === 0 ? ' major' : '') + (ang === 0 ? ' north' : '');
    d.textContent = labels[ang] || String(ang);
    frag.appendChild(d);
  }
  dom.compassStrip.appendChild(frag);
}

function updateCompass() {
  const heading = (((-state.yaw * 180) / Math.PI) % 360 + 360) % 360;
  const x = -((heading / 15 + 24) * 48 + 24);
  dom.compassStrip.style.transform = `translateX(${x.toFixed(2)}px)`;
}

const mm = dom.minimap.getContext('2d');
const MM_SIZE = 188;
const MM_SCALE = MM_SIZE / (MAP.wallHalf * 2 + 1.6);
function drawMinimap() {
  const c = mm;
  const S = MM_SIZE;
  const half = S / 2;
  c.clearRect(0, 0, S, S);
  c.fillStyle = 'rgba(7, 12, 15, 0.72)';
  c.fillRect(0, 0, S, S);
  // 网格
  c.strokeStyle = 'rgba(255,255,255,0.055)';
  c.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = Math.round((S * i) / 4) + 0.5;
    c.beginPath(); c.moveTo(p, 0); c.lineTo(p, S); c.stroke();
    c.beginPath(); c.moveTo(0, p); c.lineTo(S, p); c.stroke();
  }
  // 边界
  const b = MAP.wallHalf * MM_SCALE;
  c.strokeStyle = 'rgba(255,180,74,0.38)';
  c.strokeRect(half - b, half - b, b * 2, b * 2);
  // 障碍
  const colors = {
    container: '#a06a45', crate: '#a5854f', concrete: '#7b8588', sandbag: '#9a8a63',
    bunker: '#6f7770', truck: '#6d7f88',
  };
  for (const o of MAP.obstacles) {
    const w = Math.max(2, o.w * MM_SCALE);
    const d = Math.max(2, o.d * MM_SCALE);
    c.fillStyle = colors[o.kind] || '#7c8588';
    c.globalAlpha = 0.92;
    c.fillRect(half + o.x * MM_SCALE - w / 2, half + o.z * MM_SCALE - d / 2, w, d);
  }
  c.globalAlpha = 1;

  const toMap = (x, z) => [half + x * MM_SCALE, half + z * MM_SCALE];

  // 其他玩家：仅显示附近（18m 内）或刚开过火的敌人，避免小地图变成全场透视
  for (const ch of chars.values()) {
    if (!ch.alive || !ch.init) continue;
    const near = Math.hypot(ch.x - state.pos.x, ch.z - state.pos.z) < 18;
    const revealed = near || (state.revealUntil.get(ch.id) || 0) > state.time;
    if (!revealed) continue;
    const [px, pz] = toMap(ch.x, ch.z);
    c.fillStyle = ch.color || '#ffb347';
    c.beginPath();
    c.arc(px, pz, 3.2, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 1;
    c.stroke();
  }

  // 自己（箭头）
  if (state.alive) {
    const [px, pz] = toMap(state.pos.x, state.pos.z);
    const fx = -Math.sin(state.yaw);
    const fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw);
    const rz = -Math.sin(state.yaw);
    // 视野扇形
    c.save();
    c.translate(px, pz);
    c.rotate(Math.atan2(fz, fx) + Math.PI / 2);
    const grad = c.createRadialGradient(0, 0, 2, 0, 0, 36);
    grad.addColorStop(0, 'rgba(255,180,74,0.28)');
    grad.addColorStop(1, 'rgba(255,180,74,0)');
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 36, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
    c.closePath();
    c.fill();
    c.restore();
    // 箭头
    c.fillStyle = '#fff3dc';
    c.strokeStyle = 'rgba(0,0,0,0.7)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(px + fx * 7, pz + fz * 7);
    c.lineTo(px - fx * 4 + rx * 4.2, pz - fz * 4 + rz * 4.2);
    c.lineTo(px - fx * 2, pz - fz * 2);
    c.lineTo(px - fx * 4 - rx * 4.2, pz - fz * 4 - rz * 4.2);
    c.closePath();
    c.fill();
    c.stroke();
  }
}

// ───────────────────────────── 本地更新 ─────────────────────────────

function updateLocal(dt) {
  const w = currentWeapon();
  const a = state.ammo[state.weaponId];

  // 单机：脱战 6 秒后缓慢回血（与联机服务器规则一致）
  if (state.offline && state.hp < 100 && state.time - state.lastDamagedAt > GAME.regenDelayMs / 1000) {
    state.hp = Math.min(100, state.hp + GAME.regenPerSec * dt);
  }

  // 计时器
  if (state.fireCooldown > 0) state.fireCooldown = Math.max(0, state.fireCooldown - dt);
  if (state.reloadT >= 0) {
    state.reloadT -= dt;
    if (state.reloadT <= 0) finishReload();
  }
  if (state.switchT >= 0) {
    state.switchT -= dt;
    if (state.switchT <= 0) finishSwitch();
  }
  if (state.autoReloadAt >= 0 && state.reloadT < 0 && state.switchT < 0) {
    if (a.mag > 0) state.autoReloadAt = -1;
    else {
      state.autoReloadAt -= dt;
      if (state.autoReloadAt <= 0) {
        state.autoReloadAt = -1;
        if (a.reserve > 0) startReload();
      }
    }
  }
  // 弹药彻底打光时自动补给，避免“空枪罚站”
  if (a.mag === 0 && a.reserve === 0 && state.reloadT < 0 && state.switchT < 0) {
    state.resupplyT += dt;
    if (state.resupplyT >= 3.5) {
      state.resupplyT = 0;
      a.reserve = Math.ceil(w.reserveMax * 0.4);
      showCenterToast('补给到达 · 备用弹药已补充', '', 1200);
      startReload();
    }
  } else if (a.mag > 0 || a.reserve > 0) {
    state.resupplyT = 0;
  }

  const keys = state.keys;
  state.crouch = state.crouchToggle || !!keys.ControlLeft || !!keys.ControlRight;
  state.crouchK += ((state.crouch ? 1 : 0) - state.crouchK) * Math.min(1, dt * 11);

  // 输入方向
  let f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  let s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (f !== 0 && s !== 0) {
    f *= 0.70710678;
    s *= 0.70710678;
  }
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  const wishX = -sinY * f + cosY * s;
  const wishZ = -cosY * f - sinY * s;

  const wantAds = state.rightHeld && state.reloadT < 0 && state.switchT < 0 && f >= 0;
  const adsTarget = wantAds ? 1 : 0;
  const adsRate = dt / Math.max(0.06, w.adsTime);
  state.ads += clamp(adsTarget - state.ads, -adsRate * 1.6, adsRate * 1.6);
  state.ads = clamp(state.ads, 0, 1);

  state.sprinting =
    !!keys.ShiftLeft && f > 0.5 && !state.crouch && state.ads < 0.25 && state.reloadT < 0 && state.switchT < 0 && state.onGround;

  let targetSpeed = PLAYER.walkSpeed;
  if (state.crouch) targetSpeed = PLAYER.crouchSpeed;
  else if (state.ads > 0.35) targetSpeed = PLAYER.adsSpeed;
  else if (state.sprinting) targetSpeed = PLAYER.sprintSpeed;

  const hasInput = f !== 0 || s !== 0;
  const accel = state.onGround ? 15 : 15 * PLAYER.airControl;
  const k = 1 - Math.exp(-accel * dt);
  if (hasInput) {
    state.vel.x += (wishX * targetSpeed - state.vel.x) * k;
    state.vel.z += (wishZ * targetSpeed - state.vel.z) * k;
  } else if (state.onGround) {
    const fr = Math.exp(-13 * dt);
    state.vel.x *= fr;
    state.vel.z *= fr;
  }

  // 跳跃（F）只由 keydown 边沿触发（见 tryJump），不在这里检测按住不放，避免长按连续起跳

  const wasGround = state.onGround;
  const vyBefore = state.vel.y;
  const height = state.crouch ? PLAYER.crouchHeight : PLAYER.standHeight;
  const grounded = stepMovement(state.pos, state.vel, dt, {
    colliders: world.colliders,
    radius: PLAYER.radius,
    height,
    onGround: state.onGround,
    allowStep: true,
  });
  state.onGround = grounded;
  if (!wasGround && grounded) {
    state.landDip = clamp(Math.abs(vyBefore) * 0.012, 0, 0.1);
    audio.step(1.1);
  }
  state.landDip += (0 - state.landDip) * Math.min(1, dt * 12);

  const hs = Math.hypot(state.vel.x, state.vel.z);
  state.speedNow = hs;

  // 脚步与镜头起伏
  if (state.onGround && hs > 1.2) {
    state.stepDist += hs * dt;
    state.bobPhase += dt * hs * 1.45;
    const stride = state.sprinting ? 2.55 : state.crouch ? 1.8 : 2.2;
    if (state.stepDist > stride) {
      state.stepDist = 0;
      audio.step(clamp(hs / 5, 0.45, 1));
    }
  } else {
    state.stepDist = Math.min(state.stepDist, 1.2);
  }

  // 后坐力恢复
  const rk = Math.exp(-dt * 10.5);
  state.recoilPitch *= rk;
  state.recoilYaw *= rk;
  if (Math.abs(state.recoilPitch) < 0.0001) state.recoilPitch = 0;
  if (Math.abs(state.recoilYaw) < 0.0001) state.recoilYaw = 0;

  // 武器晃动输入衰减
  const lk = Math.exp(-dt * 9);
  state.lookDX *= lk;
  state.lookDY *= lk;

  // 扫射倾斜
  const strafeTarget = hasInput && state.onGround ? -s * 0.005 : 0;
  state.strafe += (strafeTarget - state.strafe) * Math.min(1, dt * 8);

  // 辅助瞄准：开火前先把镜头轻轻粘向视线附近的 AI
  aimAssistMagnet(dt);

  // 持续开火：左键按住连射（全自动武器），空格按住连射（任意武器，按射速节流）
  if ((state.mouseDown && w.auto) || state.spaceHeld) tryFire();

  // 广播自身状态（20Hz，单机无需上报）
  if (!state.offline) {
    state.stateSendT += dt;
    if (state.stateSendT >= 0.05) {
      state.stateSendT = 0;
      net.send({
        type: 'state',
        x: round2(state.pos.x),
        y: round2(state.pos.y),
        z: round2(state.pos.z),
        yaw: round2(state.yaw),
        pitch: round2(state.pitch),
        crouch: state.crouch,
        speed: round2(hs),
        weapon: state.weaponId,
        rtt: net.rtt,
      });
    }
  }
}

function updateLocalDead(dt) {
  // 单机：到点自动在远离 AI 的安全位置重新部署
  if (state.offline && state.respawnAt && serverNow() >= state.respawnAt) {
    offlineRespawnPlayer();
    return;
  }
  state.crouchK += (0 - state.crouchK) * Math.min(1, dt * 8);
  state.ads += (0 - state.ads) * Math.min(1, dt * 10);
  state.vel.x *= Math.exp(-10 * dt);
  state.vel.z *= Math.exp(-10 * dt);
  if (!state.onGround) {
    state.onGround = stepMovement(state.pos, state.vel, dt, {
      colliders: world.colliders,
      radius: PLAYER.radius,
      height: PLAYER.standHeight,
      onGround: state.onGround,
      allowStep: true,
    });
  }
  if (state.offline) return;
  state.stateSendT += dt;
  if (state.stateSendT >= 0.15) {
    state.stateSendT = 0;
    net.send({
      type: 'state',
      x: round2(state.pos.x),
      y: round2(state.pos.y),
      z: round2(state.pos.z),
      yaw: round2(state.yaw),
      pitch: round2(state.pitch),
      crouch: false,
      speed: 0,
      weapon: state.weaponId,
      rtt: net.rtt,
    });
  }
}

function updateCamera(dt) {
  if (state.screen === 'menu' || state.screen === 'lobby') {
    const ang = state.time * 0.055 + 0.8;
    const rad = 25;
    cam.position.set(Math.cos(ang) * rad, 8.2 + Math.sin(ang * 0.7) * 1.2, Math.sin(ang) * rad);
    cam.lookAt(0, 1.4, 0);
    cam.rotation.z = 0;
    if (Math.abs(cam.fov - state.settings.fov) > 0.05) {
      cam.fov = state.settings.fov;
      cam.updateProjectionMatrix();
    }
    return;
  }
  const w = currentWeapon();
  const cm = clamp(state.crouchK, 0, 1);
  const eye = PLAYER.standEye + (PLAYER.crouchEye - PLAYER.standEye) * cm;
  const moveAmt = Math.min(1, state.speedNow / PLAYER.walkSpeed) * (state.onGround ? 1 : 0.25);
  const adsDamp = 1 - state.ads * 0.88;
  const bobY = Math.abs(Math.sin(state.bobPhase)) * 0.014 * moveAmt * adsDamp;
  const bobX = Math.cos(state.bobPhase) * 0.007 * moveAmt * adsDamp;
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);
  cam.position.set(
    state.pos.x + rightX * bobX,
    state.pos.y + eye + bobY - state.landDip,
    state.pos.z + rightZ * bobX,
  );
  cam.rotation.set(state.pitch + state.recoilPitch, state.yaw + state.recoilYaw, state.strafe);
  const targetFov = state.settings.fov + (w.adsFov - state.settings.fov) * state.ads;
  if (Math.abs(cam.fov - targetFov) > 0.03) {
    cam.fov = targetFov;
    cam.updateProjectionMatrix();
  }
}

// ───────────────────────────── HUD 更新 ─────────────────────────────

const hudCache = {};
function setText(el, key, value) {
  if (hudCache[key] === value) return;
  hudCache[key] = value;
  el.textContent = value;
}

function updateHUD() {
  const inMatch = state.screen === 'match' || state.screen === 'ended';
  if (!inMatch) return;
  const w = currentWeapon();
  const a = state.ammo[state.weaponId];

  // 生命
  const hp = Math.max(0, Math.round(state.hp));
  setText(dom.hpValue, 'hp', String(hp));
  const fill = clamp(hp, 0, 100) + '%';
  if (hudCache.hpFill !== fill) {
    hudCache.hpFill = fill;
    dom.hpFill.style.width = fill;
  }
  dom.hud.classList.toggle('low-hp', state.alive && hp <= 38);

  // 弹药与武器
  setText(dom.ammoMag, 'mag', String(a.mag));
  setText(dom.ammoReserve, 'res', String(a.reserve));
  dom.ammoMag.classList.toggle('low', a.mag <= Math.max(1, Math.floor(w.magSize * 0.25)));
  const needReload = state.reloadT < 0 && state.switchT < 0 && a.reserve > 0 && a.mag <= Math.max(1, Math.ceil(w.magSize * 0.2));
  const reloading = state.reloadT >= 0;
  const noAmmo = a.mag === 0 && a.reserve === 0 && state.alive;
  const hintMode = reloading ? 'reloading' : noAmmo ? 'resupply' : needReload ? 'low' : '';
  if (hudCache.reloadHint !== hintMode) {
    hudCache.reloadHint = hintMode;
    if (hintMode === 'reloading') dom.reloadHint.innerHTML = '换弹中…';
    else if (hintMode === 'resupply') dom.reloadHint.innerHTML = '弹药耗尽 · 自动补给中…';
    else dom.reloadHint.innerHTML = '<kbd>R</kbd> 换弹';
  }
  dom.reloadHint.classList.toggle('show', (needReload || reloading || noAmmo) && state.alive);

  // 延迟与房间
  if (state.offline) {
    const mgr = bots.manager;
    setText(dom.pingPill, 'ping', '单机 · 本地 AI');
    setText(dom.roomPill, 'room', `AI 存活 ${mgr ? mgr.aliveCount() : 0}/${state.botTotal || 0}`);
  } else {
    setText(dom.pingPill, 'ping', `LAN · ${state.ping || net.rtt || 0} ms`);
    setText(dom.roomPill, 'room', `房间 ${state.roomInfo?.code || '----'}`);
  }

  // 对局时间
  if (state.match?.endsAt) {
    const left = Math.max(0, state.match.endsAt - serverNow());
    setText(dom.matchTime, 'time', fmtClock(left));
    dom.matchClock.classList.toggle('urgent', left <= 30000);
  }
  if (state.match?.target) setText(dom.scoreGoal, 'goal', String(state.match.target));

  // 准星状态
  const adsOn = state.ads > 0.6;
  dom.crosshair.classList.toggle('ads', adsOn);
  if (state.alive) {
    // 准星随移动 / 腾空适度张开，开镜时收紧；给玩家“当前散布”的直观反馈
    const gap = adsOn ? 3 : 6 + clamp(state.speedNow / PLAYER.walkSpeed, 0, 1) * 5 + (state.onGround ? 0 : 5);
    dom.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
  }

  // 复活倒计时
  if (!state.alive && state.screen === 'match' && state.respawnAt) {
    const left = Math.max(0, state.respawnAt - serverNow());
    setText(dom.respawnTime, 'respawn', String(Math.ceil(left / 1000)));
  }

  // 狙击镜
  const scoped = state.screen === 'match' && state.alive && w.zoom && state.ads > 0.82 && state.reloadT < 0 && state.switchT < 0;
  dom.scope.classList.toggle('hidden', !scoped);
  dom.hud.classList.toggle('scoped', scoped);
  state.scoped = scoped;
  if (scoped) vm.root.visible = false;
  else if (state.screen === 'match') vm.root.visible = true;
}

// 准星目标高亮
const _aimTmp = new THREE.Vector3();
let aimCheckT = 0;
function updateAimTarget(dt) {
  aimCheckT += dt;
  if (aimCheckT < 0.05) return;
  aimCheckT = 0;
  if (state.screen !== 'match' || !state.alive || state.scoped) {
    dom.crosshair.classList.remove('target');
    return;
  }
  const w = currentWeapon();
  const { dir } = firstPersonAim(state.ads);
  const origin = { x: cam.position.x, y: cam.position.y, z: cam.position.z };
  const wh = raycastWorld(origin, dir, w.range, world.colliders);
  const ph = raycastPlayers(origin, dir, w.range, remotePlayerList());
  const aimed = !!(ph && ph.dist < wh.dist - 0.04);
  dom.crosshair.classList.toggle('target', aimed);
}

function updateCountdown() {
  const room = state.roomInfo;
  if (state.screen === 'lobby' && room?.status === 'lobby' && room.countdownEnd) {
    const left = Math.max(0, room.countdownEnd - serverNow());
    const n = Math.ceil(left / 1000);
    if (n > 0 && n !== state.lastCountdown) {
      state.lastCountdown = n;
      countEl.textContent = String(n);
      countEl.className = '';
      void countEl.offsetWidth;
      countEl.className = 'tick';
      if (audio.ctx) audio.beep(false);
    }
  } else if (state.screen !== 'match' && state.lastCountdown !== null) {
    state.lastCountdown = null;
  }
  if (state.goUntil && performance.now() > state.goUntil) {
    state.goUntil = 0;
    if (state.screen === 'match') countEl.className = '';
  }
}

// ───────────────────────────── 渲染循环 ─────────────────────────────

let lastFrame = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.0001, (now - lastFrame) / 1000));
  lastFrame = now;
  state.time += dt;

  // 1) 本地模拟
  if (state.screen === 'match' && !state.paused) {
    if (state.alive) updateLocal(dt);
    else updateLocalDead(dt);
    // 单机 AI 对战：暂停时 AI 也暂停
    if (state.offline && state.screen === 'match') {
      bots.manager?.update(dt, state.time);
      syncOfflineSnap();
      if (state.match?.endsAt && Date.now() >= state.match.endsAt) finishOfflineMatch('time');
    }
  }

  // 2) 远端角色更新
  if (state.screen === 'match' || state.screen === 'ended') updateRemotes(dt, state.time);
  world.update(dt, state.time, cam.position);

  // 3) 镜头
  updateCamera(dt);

  // 4) 武器视图模型
  if (state.screen === 'match') {
    const w = currentWeapon();
    const adsSway = 1 - state.ads * 0.6;
    vm.update(dt, {
      ads: state.ads,
      speed: state.alive ? state.speedNow : 0,
      onGround: state.onGround,
      sprint: state.sprinting && state.alive,
      time: state.time,
      lookDX: state.lookDX * adsSway,
      lookDY: state.lookDY * adsSway,
      reload: state.reloadT >= 0 ? clamp(1 - state.reloadT / state.reloadDur, 0, 1) : -1,
      switch: state.switchT >= 0 ? clamp(1 - state.switchT / state.switchDur, 0, 1) : -1,
      alive: state.alive,
    });
  }

  // 5) 渲染
  world.render();
  if (state.screen === 'match' && vm.root.visible) {
    const r = world.renderer;
    r.autoClear = false;
    vm.render(r);
    r.autoClear = true;
  }

  // 6) HUD / 场景叠加
  if (state.screen === 'match' || state.screen === 'ended') {
    updateHUD();
    updateCompass();
    drawMinimap();
    updateLabels();
    updateAimTarget(dt);
    updateScores(state.lastSnap);
  }
  updateCountdown();

  requestAnimationFrame(frame);
}

// ───────────────────────────── 初始化 ─────────────────────────────

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  world.resize(w, h);
  vm.resize(w, h);
}
window.addEventListener('resize', onResize);

async function init() {
  // 读取本地代号 / 房间口令
  let saved = '';
  try { saved = localStorage.getItem(STORE_CALLSIGN) || ''; } catch { /* ignore */ }
  const params = new URLSearchParams(location.search);
  const roomFromUrl = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (saved) dom.callsign.value = saved;
  if (roomFromUrl) dom.roomCode.value = roomFromUrl;
  applySettingsUI();
  syncOfflineUI();
  buildCompass();
  updateWeaponUI();
  onResize();

  // 服务器信息（局域网地址 / 版本）
  try {
    const res = await fetch('/api/info', { cache: 'no-store' });
    if (res.ok) {
      state.serverInfo = await res.json();
      dom.menuVersion.textContent = `v${state.serverInfo.version || GAME.version} · ${(state.serverInfo.lanUrl || '').replace(/^https?:\/\//, '') || location.host}`;
    }
  } catch { /* 开发模式下可能没有 /api/info */ }
  if (!state.serverInfo) dom.menuVersion.textContent = `v${GAME.version} · ${location.host}`;

  // 建立 WebSocket（尽早连接以测量延迟）
  try { await net.connect(); } catch { /* 用户点击时再重试 */ }

  // 若 URL 带邀请口令：本机已保存代号时直接加入；否则引导填写代号
  if (roomFromUrl) {
    if (saved && net.connected) {
      showToast(`已识别邀请口令 ${roomFromUrl}，正在加入…`, 'ok');
      doJoin('join');
    } else {
      showToast(`已从邀请链接填入口令 ${roomFromUrl}，填写代号后点「加入房间」即可`, 'ok');
      (saved ? dom.btnJoin : dom.callsign).focus();
    }
  }

  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

// 方便自动化测试 / 调试
window.__df = {
  state,
  net,
  world,
  vm,
  audio,
  chars,
  tryFire,
  startReload,
  switchWeapon,
  enterMatch,
  serverNow,
  requestLock,
  bots,
  startOfflineMatch,
};

init();
