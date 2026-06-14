import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/database.js';
import { createGateway } from '../src/server.js';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

const upstream = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || '{}');
  assert.equal(req.url, '/v1/chat/completions');
  assert.equal(req.headers.authorization, 'Bearer mock-mimo-token');
  assert.equal(body.model, 'mimo-v2.5-pro');

  if (body.stream) {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"id":"chatcmpl_stream","model":"mimo-v2.5-pro","choices":[{"index":0,"delta":{"content":"stream ok"}}]}\n\n');
    res.write('data: {"id":"chatcmpl_stream","model":"mimo-v2.5-pro","choices":[],"usage":{"prompt_tokens":16,"completion_tokens":4,"total_tokens":20}}\n\n');
    res.end('data: [DONE]\n\n');
    return;
  }

  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    id: 'chatcmpl_smoke',
    object: 'chat.completion',
    model: 'mimo-v2.5-pro',
    choices: [{
      index: 0,
      message: { role: 'assistant', content: 'gateway ok' },
      finish_reason: 'stop'
    }],
    usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 }
  }));
});

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'china-llm-gateway-smoke-'));
const repository = openDatabase(path.join(tempDir, 'gateway.sqlite'));
let gateway;

try {
  const upstreamPort = await listen(upstream);
  const adminKey = 'smoke-admin-key-with-at-least-24-characters';
  gateway = createGateway({
    config: {
      adminKey,
      rateLimitPerMinute: 30,
      maxBodyBytes: 1_048_576,
      requestTimeoutMs: 5_000,
      corsOrigins: ['*']
    },
    providers: [{
      id: 'mimo-v2.5-pro',
      provider: 'xiaomi-mimo-mock',
      upstreamModel: 'mimo-v2.5-pro',
      baseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
      apiKey: 'mock-mimo-token',
      available: true,
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 4,
      maxOutputTokens: 32768
    }],
    repository
  });
  const gatewayPort = await listen(gateway);
  const baseUrl = `http://127.0.0.1:${gatewayPort}`;

  const health = await fetch(`${baseUrl}/health`).then((response) => response.json());
  assert.equal(health.status, 'ok');
  assert.equal(health.models_available, 1);

  const createdResponse = await fetch(`${baseUrl}/admin/keys`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': adminKey },
    body: JSON.stringify({ name: 'smoke-customer', credit_usd: 5 })
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  const auth = { authorization: `Bearer ${created.api_key}` };

  const models = await fetch(`${baseUrl}/v1/models`, { headers: auth }).then((response) => response.json());
  assert.deepEqual(models.data.map((model) => model.id), ['mimo-v2.5-pro']);

  const completionResponse = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'mimo-v2.5-pro',
      messages: [{ role: 'user', content: 'health check' }],
      max_tokens: 100
    })
  });
  assert.equal(completionResponse.status, 200);
  const completion = await completionResponse.json();
  assert.equal(completion.model, 'mimo-v2.5-pro');
  assert.equal(completion.choices[0].message.content, 'gateway ok');

  const streamResponse = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'mimo-v2.5-pro',
      messages: [{ role: 'user', content: 'stream health check' }],
      max_tokens: 100,
      stream: true
    })
  });
  assert.equal(streamResponse.status, 200);
  const stream = await streamResponse.text();
  assert.match(stream, /stream ok/);
  assert.match(stream, /"model":"mimo-v2.5-pro"/);

  const usage = await fetch(`${baseUrl}/v1/usage`, { headers: auth }).then((response) => response.json());
  assert.equal(usage.events.length, 2);
  assert.ok(usage.balance_usd < 5);
  assert.equal(usage.reserved_usd, 0);

  const disabledResponse = await fetch(`${baseUrl}/admin/keys/${created.id}/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': adminKey },
    body: JSON.stringify({ status: 'disabled' })
  });
  assert.equal(disabledResponse.status, 200);
  const denied = await fetch(`${baseUrl}/v1/models`, { headers: auth });
  assert.equal(denied.status, 401);

  console.log(JSON.stringify({
    status: 'passed',
    checks: [
      'health',
      'admin key creation',
      'model listing',
      'non-stream completion',
      'SSE completion',
      'usage settlement',
      'API key disable'
    ],
    usage_events: usage.events.length,
    remaining_balance_usd: usage.balance_usd
  }, null, 2));
} finally {
  if (gateway?.listening) await close(gateway);
  if (upstream.listening) await close(upstream);
  repository.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
