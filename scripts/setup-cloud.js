import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve('.env.cloud');
const dataDir = path.resolve('data/cloud');
const runtimeDir = path.resolve('.cloud-runtime');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(runtimeDir, { recursive: true });

if (!fs.existsSync(target)) {
  const adminKey = `admin_${crypto.randomBytes(36).toString('base64url')}`;
  const content = `HOST=0.0.0.0
PORT=3000
DATA_DIR=./data/cloud
PUBLIC_DIR=./public
PROVIDERS_FILE=./config/providers.json
ADMIN_KEY=${adminKey}
ADMIN_API_ENABLED=false
ADMIN_RATE_LIMIT_PER_MINUTE=5
RATE_LIMIT_PER_MINUTE=30
MAX_BODY_BYTES=1048576
REQUEST_TIMEOUT_MS=180000
CORS_ORIGINS=*
ENABLE_MIMO_TOOL_MODE=false
`;
  fs.writeFileSync(target, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  console.log('Created .env.cloud with secure cloud defaults.');
} else {
  console.log('.env.cloud already exists and was left unchanged.');
}

console.log('Cloud workspace is ready. Secrets remain in the environment and are not copied into files.');
