import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/database.js';

const name = String(process.argv[2] || '').trim();
const creditUsd = Number(process.argv[3] || 0);

if (!name || name.length > 100) {
  throw new Error('Usage: npm run key:create:production -- <name> <credit_usd>');
}
if (!Number.isFinite(creditUsd) || creditUsd < 0) {
  throw new Error('credit_usd must be a non-negative number');
}

const config = loadConfig();
const repository = openDatabase(config.databasePath);
try {
  const created = repository.createApiKey(name, Math.round(creditUsd * 1_000_000));
  console.log(JSON.stringify({
    id: created.id,
    name: created.name,
    api_key: created.api_key,
    balance_usd: creditUsd
  }, null, 2));
  console.log('The plaintext API key is shown only once. Store it securely.');
} finally {
  repository.close();
}
