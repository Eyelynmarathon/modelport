import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve('.env.production');
const domain = process.argv[2] || 'rmxy-lyh.com';

if (fs.existsSync(target)) {
  console.log(`${target} already exists and was left unchanged.`);
  process.exit(0);
}

const adminKey = `admin_${crypto.randomBytes(36).toString('base64url')}`;
const content = `DOMAIN=${domain}
HOST=127.0.0.1
PORT=8787
DATA_DIR=./data
PUBLIC_DIR=./public
PROVIDERS_FILE=./config/providers.json
ADMIN_KEY=${adminKey}
ADMIN_API_ENABLED=false
ADMIN_RATE_LIMIT_PER_MINUTE=5
RATE_LIMIT_PER_MINUTE=30
MAX_BODY_BYTES=1048576
REQUEST_TIMEOUT_MS=180000
CORS_ORIGINS=https://${domain}

DEEPSEEK_API_KEY=
DASHSCOPE_API_KEY=
MIMO_API_KEY=
ENABLE_MIMO_TOOL_MODE=false
`;

fs.writeFileSync(target, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
console.log(`Created ${target} for https://${domain}`);
console.log('Remote admin API is disabled. Use npm run key:create:production to create customer keys.');
