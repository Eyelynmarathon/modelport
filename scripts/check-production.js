import fs from 'node:fs';
import { loadConfig, loadProviders } from '../src/config.js';

const requiredFile = '.env.production';
if (!fs.existsSync(requiredFile)) throw new Error(`Missing ${requiredFile}. Run npm run setup:production.`);

const config = loadConfig();
const providers = loadProviders(config.providersFile);
const domain = process.env.DOMAIN || '';
const errors = [];
const warnings = [];

if (!domain || !domain.includes('.')) errors.push('DOMAIN is missing or invalid');
if (config.host !== '127.0.0.1' && config.host !== '0.0.0.0') errors.push('HOST must be 127.0.0.1 or 0.0.0.0');
if (config.adminApiEnabled) errors.push('ADMIN_API_ENABLED must be false in production');
if (config.corsOrigins.includes('*')) errors.push('CORS_ORIGINS must not be * in production');
if (!config.corsOrigins.includes(`https://${domain}`)) warnings.push('CORS_ORIGINS does not include the production domain');

const available = providers.filter((provider) => provider.available);
if (!available.length) warnings.push('No upstream model is enabled; the website will load but chat will be unavailable');

console.log(JSON.stringify({
  status: errors.length ? 'failed' : 'passed',
  domain,
  admin_api_enabled: config.adminApiEnabled,
  cors_origins: config.corsOrigins,
  available_models: available.map((provider) => provider.id),
  warnings,
  errors
}, null, 2));

if (errors.length) process.exitCode = 1;
