import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const envPath = path.resolve('.env');

if (fs.existsSync(envPath)) {
  console.log(`Existing ${envPath} was left unchanged.`);
  process.exit(0);
}

const adminKey = `admin_${crypto.randomBytes(32).toString('base64url')}`;
const content = `HOST=0.0.0.0
PORT=3000
DATA_DIR=./data
ADMIN_KEY=${adminKey}
ADMIN_API_ENABLED=true
ADMIN_RATE_LIMIT_PER_MINUTE=10
PROVIDERS_FILE=./config/providers.json
PUBLIC_DIR=./public
RATE_LIMIT_PER_MINUTE=30
MAX_BODY_BYTES=1048576
REQUEST_TIMEOUT_MS=180000
CORS_ORIGINS=*

DEEPSEEK_API_KEY=
DASHSCOPE_API_KEY=
MIMO_API_KEY=
ENABLE_MIMO_TOOL_MODE=false
`;

fs.writeFileSync(envPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
console.log(`Created ${envPath}`);
console.log('ADMIN_KEY was generated locally. Keep this file private.');
