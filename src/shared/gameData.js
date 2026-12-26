// 尘隼行动 DUSTFALCON — 服务端与客户端共用的游戏数据

export const GAME = {
  title: '尘隼行动',
  titleEn: 'DUSTFALCON',
  version: '1.0.0',
  mapName: '尘隼哨站 · SECTOR 07',
  maxPlayers: 12,
  matchDurationSec: 360,
  killTarget: 25,
  respawnMs: 3500,
  regenDelayMs: 6000,
  regenPerSec: 9,
};

export const WEAPONS = [
  {
    id: 'rifle',
    slot: 1,
    name: '隼-I 突击步枪',
    short: '隼-I',
    mode: '全自动',
    auto: true,
    rpm: 600,
    fireInterval: 0.1,
    magSize: 30,
    reserveMax: 150,
    reloadTime: 2.05,
    switchTime: 0.32,
    range: 110,
    spreadHip: 0.0055,
    spreadAds: 0.001,
    spreadMove: 0.004,
    spreadAir: 0.016,
    recoilPitch: 0.0042,
    recoilYaw: 0.0015,
    adsFov: 50,
    adsTime: 0.15,
    adsSens: 0.72,
    headMult: 1.85,
    bodyMult: 1.0,
    limbMult: 0.76,
    baseDamage: 25,
    rangeFalloffStart: 45,
    rangeFalloffEnd: 110,
    rangeFalloffMin: 0.72,
    tracerColor: 0xffd27a,
    sound: 'rifle',
    zoom: false,
  },
  {
    id: 'dmr',
    slot: 2,
    name: '隼-II 精确射手步枪',
    short: '隼-II',
    mode: '半自动',
    auto: false,
    rpm: 214,
    fireInterval: 0.28,
    magSize: 8,
    reserveMax: 40,
    reloadTime: 2.5,
    switchTime: 0.42,
    range: 160,
    spreadHip: 0.01,
    spreadAds: 0.0004,
    spreadMove: 0.007,
    spreadAir: 0.024,
    recoilPitch: 0.015,
    recoilYaw: 0.0035,
    adsFov: 28,
    adsTime: 0.2,
    adsSens: 0.4,
    headMult: 2.0,
    bodyMult: 1.15,
    limbMult: 0.85,
    baseDamage: 48,
    rangeFalloffStart: 90,
    rangeFalloffEnd: 160,
    rangeFalloffMin: 0.85,
    tracerColor: 0xffb35c,
    sound: 'dmr',
    zoom: true,
  },
];

export const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

export function weaponDamage(weapon, zone, distance = 0) {
  const mult = zone === 'head' ? weapon.headMult : zone === 'limb' ? weapon.limbMult : weapon.bodyMult;
  let falloff = 1;
  if (distance > weapon.rangeFalloffStart) {
    const t = Math.min(1, (distance - weapon.rangeFalloffStart) / (weapon.rangeFalloffEnd - weapon.rangeFalloffStart));
    falloff = 1 - t * (1 - weapon.rangeFalloffMin);
  }
  return Math.max(1, Math.round(weapon.baseDamage * mult * falloff));
}

export const PLAYER_COLORS = [
  '#ffb347', '#4fd8eb', '#ff6b6b', '#9be564',
  '#c792ff', '#ffe066', '#ff8fc7', '#7ea6ff',
  '#5fe0b0', '#ff9f5a', '#d4e157', '#f48fb1',
];

// 地图：X 向东、Z 向南，原点为哨站中央。
// 所有碰撞体均为轴对齐长方体（AABB），h 为高度，y 为底部离地高度（默认 0）。
const O = (kind, x, z, w, d, h, extra = {}) => ({ kind, x, z, w, d, h, ...extra });

export const MAP = {
  half: 30,
  wallHalf: 32.2,
  obstacles: [
    // 中央继电器掩体与四周的攀爬箱
    O('bunker', 0, 0, 4.4, 4.4, 3.0, { color: 0x4a4f4a }),
    O('crate', 3.45, 0, 1.5, 2.2, 1.1),
    O('crate', -3.45, 0, 1.5, 2.2, 1.1),
    O('crate', 0, 3.45, 2.2, 1.5, 1.1),
    O('crate', 0, -3.45, 2.2, 1.5, 1.1),

    // 中圈混凝土矮墙
    O('concrete', -5.8, -7.4, 4.4, 0.65, 1.05),
    O('concrete', 5.8, 7.4, 4.4, 0.65, 1.05),
    O('concrete', -7.4, 5.8, 0.65, 4.4, 1.05),
    O('concrete', 7.4, -5.8, 0.65, 4.4, 1.05),

    // 中圈战术箱
    O('crate', -5.6, -3.9, 1.4, 1.4, 1.1),
    O('crate', 5.6, 3.9, 1.4, 1.4, 1.1),
    O('crate', 5.9, -3.6, 1.3, 1.3, 1.1),
    O('crate', -5.9, 3.6, 1.3, 1.3, 1.1),

    // 集装箱群（主掩体，高 2.8m 不可翻越）
    O('container', -14, -11, 8.0, 2.8, 2.8, { color: 0x8f3b2e, name: 'C1' }),
    O('container', 12, -12, 2.8, 8.0, 2.8, { color: 0x2e656b, name: 'C2' }),
    O('container', -13, 12, 2.8, 8.0, 2.8, { color: 0x334b6b, name: 'C3' }),
    O('container', 14, 12, 8.0, 2.8, 2.8, { color: 0x9a7b41, name: 'C4' }),
    O('container', 0, -21, 9.0, 2.8, 2.8, { color: 0x495a3a, name: 'C5' }),
    O('container', -21, 3, 2.8, 9.0, 2.8, { color: 0x7a4a32, name: 'C6' }),
    O('container', 21, -3, 2.8, 9.0, 2.8, { color: 0x2f5a63, name: 'C7' }),
    O('container', -6, 22, 7.0, 2.8, 2.8, { color: 0x8a6a3a, name: 'C8' }),

    // 军用卡车（侧翼掩体）
    O('truck', -24, -16, 3.0, 6.4, 2.25),
    O('truck', 24, 16, 3.0, 6.4, 2.25),

    // 沙袋工事
    O('sandbag', -9, -19.5, 3.8, 0.85, 1.0),
    O('sandbag', 9, 19.5, 3.8, 0.85, 1.0),
    O('sandbag', -25.5, 11.5, 0.85, 3.6, 1.0),
    O('sandbag', 25.5, -11.5, 0.85, 3.6, 1.0),

    // 外围散落箱体
    O('crate', -19.5, -24.5, 1.6, 1.6, 1.1),
    O('crate', -21.2, -24.2, 1.3, 1.3, 2.2),
    O('crate', 19.5, 24, 1.6, 1.6, 1.1),
    O('crate', 21.2, 24.3, 1.3, 1.3, 2.2),
    O('crate', -17.2, 6.6, 1.5, 1.5, 1.1),
    O('crate', 17.4, -6.8, 1.5, 1.5, 1.1),
    O('crate', 21.5, 1.2, 1.5, 1.5, 1.1),
    O('crate', -21.5, -6.4, 1.5, 1.5, 1.1),
  ],
  spawns: [
    [0, -27.5], [-26, -26], [26, -26],
    [0, 27.5], [-26, 26], [26, 26],
    [-28, 5.5], [28, -5.5], [-8.5, -24.5],
    [8.5, 24.5], [-7.5, -16], [7.5, 16],
  ].map(([x, z]) => ({ x, z, yaw: Math.atan2(x, z) })),
};

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
