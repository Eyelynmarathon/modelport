import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import { loadConfig, loadProviders } from '../src/config.js';

const config = loadConfig();
const domain = process.env.DOMAIN || 'rmxy-lyh.com';
const providers = loadProviders(config.providersFile);
const results = [];

function result(name, status, detail) {
  results.push({ name, status, detail });
}

result('生产配置', fs.existsSync('.env.production') ? 'ok' : 'error', '.env.production');
result('网页资源', fs.existsSync(`${config.publicDir}/index.html`) ? 'ok' : 'error', config.publicDir);
result(
  '上游模型',
  providers.some((provider) => provider.available) ? 'ok' : 'warning',
  providers.filter((provider) => provider.available).map((provider) => provider.id).join(', ') || '尚未配置可用模型'
);
result('管理员接口', config.adminApiEnabled ? 'warning' : 'ok', config.adminApiEnabled ? '已开启' : '生产环境已关闭');

const socketAvailable = await new Promise((resolve) => {
  const socket = net.connect({ host: '127.0.0.1', port: config.port });
  socket.setTimeout(1200);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
  socket.once('error', () => resolve(false));
});

if (socketAvailable) {
  try {
    const response = await fetch(`http://127.0.0.1:${config.port}/health`, { signal: AbortSignal.timeout(2000) });
    const health = await response.json();
    result('本机网站', health.status === 'ok' ? 'ok' : 'error', `http://127.0.0.1:${config.port}`);
  } catch (error) {
    result('本机网站', 'error', `端口已占用但健康检查失败: ${error.message}`);
  }
} else {
  result('本机网站', 'error', `未运行。执行 npm run local 后访问 http://127.0.0.1:${config.port}`);
}

try {
  const [addresses, nameservers] = await Promise.all([
    dns.resolve4(domain),
    dns.resolveNs(domain).catch(() => [])
  ]);
  const fakeIp = addresses.some((address) => {
    const parts = address.split('.').map(Number);
    return parts[0] === 198 && (parts[1] === 18 || parts[1] === 19);
  });
  if (fakeIp || !nameservers.length) {
    result('目标域名', 'error', `${domain} -> ${addresses.join(', ')}；无有效公共 NS 或解析到 Fake-IP`);
  } else {
    result('目标域名', 'ok', `${domain} -> ${addresses.join(', ')}; NS: ${nameservers.join(', ')}`);
  }
} catch (error) {
  result('目标域名', 'error', `${domain} 无法通过公共 DNS 解析: ${error.code || error.message}`);
}

const labels = { ok: '[ OK ]', warning: '[WARN]', error: '[FAIL]' };
for (const item of results) {
  console.log(`${labels[item.status]} ${item.name}: ${item.detail}`);
}

if (results.some((item) => item.status === 'error')) {
  console.log('\n本机网站失败时：运行 npm run local，并保持该终端窗口打开。');
  console.log('域名失败时：先修复域名注册、NS 和 DNS；代码无法替代公共 DNS。');
  process.exitCode = 1;
}
