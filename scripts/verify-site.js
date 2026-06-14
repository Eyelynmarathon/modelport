import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, loadProviders } from '../src/config.js';
import { openDatabase } from '../src/database.js';
import { createGateway } from '../src/server.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'modelport-site-'));
const config = loadConfig();
const providers = loadProviders(config.providersFile);
const repository = openDatabase(path.join(tempDir, 'site.sqlite'));
const server = createGateway({ config, providers, repository });

try {
  const port = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const homepage = await fetch(baseUrl);
  const homepageText = await homepage.text();
  assert.equal(homepage.status, 200);
  assert.match(homepage.headers.get('content-type'), /^text\/html/);
  assert.match(homepage.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(homepageText, /ModelPort/);

  const css = await fetch(`${baseUrl}/assets/app.css`);
  const javascript = await fetch(`${baseUrl}/assets/app.js`);
  const health = await fetch(`${baseUrl}/health`).then((response) => response.json());
  assert.equal(css.status, 200);
  assert.equal(javascript.status, 200);
  assert.equal(health.status, 'ok');

  console.log(JSON.stringify({
    status: 'passed',
    homepage: homepage.status,
    stylesheet: css.status,
    javascript: javascript.status,
    health: health.status,
    models_available: health.models_available
  }, null, 2));
} finally {
  await new Promise((resolve) => server.close(resolve));
  repository.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
