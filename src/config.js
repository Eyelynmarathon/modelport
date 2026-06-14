import fs from 'node:fs';
import path from 'node:path';

function numberFromEnv(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return parsed;
}

function booleanFromEnv(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return value === 'true';
}

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const providersFile = path.resolve(env.PROVIDERS_FILE || './config/providers.json');
  const publicDir = path.resolve(env.PUBLIC_DIR || './public');
  const adminKey = env.ADMIN_KEY || '';

  if (adminKey.length < 24) {
    throw new Error('ADMIN_KEY must contain at least 24 characters');
  }

  return {
    host: env.HOST || '0.0.0.0',
    port: numberFromEnv(env.PORT, 3000, 'PORT'),
    dataDir,
    databasePath: path.join(dataDir, 'gateway.sqlite'),
    providersFile,
    publicDir,
    adminKey,
    adminApiEnabled: booleanFromEnv(env.ADMIN_API_ENABLED, true),
    adminRateLimitPerMinute: numberFromEnv(
      env.ADMIN_RATE_LIMIT_PER_MINUTE,
      10,
      'ADMIN_RATE_LIMIT_PER_MINUTE'
    ),
    rateLimitPerMinute: numberFromEnv(
      env.RATE_LIMIT_PER_MINUTE,
      30,
      'RATE_LIMIT_PER_MINUTE'
    ),
    maxBodyBytes: numberFromEnv(env.MAX_BODY_BYTES, 1_048_576, 'MAX_BODY_BYTES'),
    requestTimeoutMs: numberFromEnv(
      env.REQUEST_TIMEOUT_MS,
      180_000,
      'REQUEST_TIMEOUT_MS'
    ),
    corsOrigins: (env.CORS_ORIGINS || '*')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  };
}

export function loadProviders(filePath, env = process.env) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(raw.models)) {
    throw new Error('providers file must contain a models array');
  }

  const ids = new Set();
  return raw.models.map((model) => {
    if (!model.id || !model.provider || !model.upstreamModel) {
      throw new Error('each model requires id, provider and upstreamModel');
    }
    if (ids.has(model.id)) throw new Error(`duplicate public model id: ${model.id}`);
    ids.add(model.id);

    const baseUrl = model.baseUrlEnv ? env[model.baseUrlEnv] : model.baseUrl;
    const apiKey = env[model.apiKeyEnv];
    const explicitlyEnabled = !model.enableEnv || env[model.enableEnv] === 'true';
    const inputPrice = Number(model.inputUsdPerMillion);
    const outputPrice = Number(model.outputUsdPerMillion);

    if (model.enabled && apiKey && (!baseUrl || inputPrice <= 0 || outputPrice <= 0)) {
      throw new Error(`enabled model ${model.id} has invalid URL or billing prices`);
    }

    return {
      ...model,
      baseUrl: baseUrl?.replace(/\/$/, ''),
      apiKey,
      available: Boolean(model.enabled && explicitlyEnabled && baseUrl && apiKey),
      inputUsdPerMillion: inputPrice,
      outputUsdPerMillion: outputPrice,
      maxOutputTokens: Number(model.maxOutputTokens || 4096)
    };
  });
}
