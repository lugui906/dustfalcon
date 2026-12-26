#!/usr/bin/env node
import { createGameServer, getLanAddresses } from './gameServer.js';
import { GAME } from '../src/shared/gameData.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const game = createGameServer({ port, host });

try {
  const { info } = await game.listen(port, host);
  const lan = getLanAddresses();
  const line = '─'.repeat(52);
  console.log(`\n  ${GAME.title} · ${GAME.titleEn}  v${GAME.version}`);
  console.log(`  ${line}`);
  console.log(`  本机游玩   http://localhost:${info.port}`);
  for (const ip of lan.length ? lan : ['127.0.0.1']) {
    console.log(`  局域网地址 http://${ip}:${info.port}`);
  }
  console.log(`  ${line}`);
  console.log('  让同一 Wi-Fi / 路由器的朋友打开局域网地址，输入房间口令即可加入。');
  console.log('  按 Ctrl+C 关闭服务器。\n');
} catch (err) {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`\n端口 ${port} 已被占用。可以换一个端口：PORT=3100 npm start\n`);
  } else {
    console.error('服务器启动失败：', err);
  }
  process.exit(1);
}

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  console.log('\n正在关闭服务器…');
  await game.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
