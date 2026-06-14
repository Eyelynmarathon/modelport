import fs from 'node:fs';

const checks = [];
const add = (name, status, detail) => checks.push({ name, status, detail });

add('cloud config', fs.existsSync('.env.cloud') ? 'ok' : 'error', '.env.cloud');
add('cloud runtime', process.env.MODELPORT_CLOUD === 'true' ? 'ok' : 'warning', process.env.MODELPORT_CLOUD || 'not detected');
add('DeepSeek secret', process.env.DEEPSEEK_API_KEY ? 'ok' : 'warning', process.env.DEEPSEEK_API_KEY ? 'configured' : 'missing');
add('DashScope secret', process.env.DASHSCOPE_API_KEY ? 'ok' : 'warning', process.env.DASHSCOPE_API_KEY ? 'configured' : 'missing');
add('Tunnel token', process.env.CLOUDFLARE_TUNNEL_TOKEN ? 'ok' : 'warning', process.env.CLOUDFLARE_TUNNEL_TOKEN ? 'configured' : 'custom domain disabled');

try {
  const response = await fetch('http://127.0.0.1:3000/health', { signal: AbortSignal.timeout(2500) });
  const health = await response.json();
  add('website', health.status === 'ok' ? 'ok' : 'error', JSON.stringify(health));
} catch (error) {
  add('website', 'error', error.message);
}

for (const check of checks) {
  const label = { ok: '[ OK ]', warning: '[WARN]', error: '[FAIL]' }[check.status];
  console.log(`${label} ${check.name}: ${check.detail}`);
}
if (checks.some((check) => check.status === 'error')) process.exitCode = 1;
