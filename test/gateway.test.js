import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/database.js';
import { createGateway } from '../src/server.js';

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('creates a key, proxies a completion and records cost', async (t) => {
  const upstream = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.equal(body.model, 'mock-upstream-model');
    if (body.stream) {
      assert.equal(body.stream_options.include_usage, true);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"id":"chunk_1","model":"mock-upstream-model","choices":[{"delta":{"content":"hello stream"}}]}\n\n');
      res.write('data: {"id":"chunk_2","model":"mock-upstream-model","choices":[],"usage":{"prompt_tokens":12,"completion_tokens":6,"total_tokens":18}}\n\n');
      res.end('data: [DONE]\n\n');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl_test',
      object: 'chat.completion',
      model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', content: 'hello' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    }));
  });
  const upstreamPort = await listen(upstream);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-gateway-'));
  const repository = openDatabase(path.join(directory, 'test.sqlite'));
  const config = {
    adminKey: 'test-admin-key-with-more-than-24-characters',
    rateLimitPerMinute: 30,
    maxBodyBytes: 100_000,
    requestTimeoutMs: 5_000,
    corsOrigins: ['*'],
    publicDir: path.resolve('public')
  };
  const providers = [{
    id: 'mock-model',
    provider: 'mock',
    upstreamModel: 'mock-upstream-model',
    baseUrl: `http://127.0.0.1:${upstreamPort}`,
    apiKey: 'upstream-secret',
    available: true,
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 2,
    maxOutputTokens: 100
  }];
  const gateway = createGateway({ config, providers, repository });
  const gatewayPort = await listen(gateway);
  const baseUrl = `http://127.0.0.1:${gatewayPort}`;

  t.after(async () => {
    await close(gateway);
    await close(upstream);
    repository.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const homepage = await fetch(baseUrl);
  assert.equal(homepage.status, 200);
  assert.match(homepage.headers.get('content-type'), /^text\/html/);
  assert.match(await homepage.text(), /ModelPort/);

  const stylesheet = await fetch(`${baseUrl}/assets/app.css`);
  assert.equal(stylesheet.status, 200);
  assert.match(stylesheet.headers.get('content-type'), /^text\/css/);

  const unauthorized = await fetch(`${baseUrl}/v1/models`);
  assert.equal(unauthorized.status, 401);

  const createResponse = await fetch(`${baseUrl}/admin/keys`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': config.adminKey },
    body: JSON.stringify({ name: 'test customer', credit_usd: 1 })
  });
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json();
  assert.match(created.api_key, /^sk_live_/);

  const completionResponse = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${created.api_key}` },
    body: JSON.stringify({
      model: 'mock-model',
      messages: [{ role: 'user', content: 'hello' }],
      max_tokens: 20
    })
  });
  assert.equal(completionResponse.status, 200);
  const completion = await completionResponse.json();
  assert.equal(completion.model, 'mock-model');

  const streamResponse = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${created.api_key}` },
    body: JSON.stringify({
      model: 'mock-model',
      messages: [{ role: 'user', content: 'stream please' }],
      max_tokens: 20,
      stream: true
    })
  });
  assert.equal(streamResponse.status, 200);
  const streamText = await streamResponse.text();
  assert.match(streamText, /hello stream/);
  assert.match(streamText, /"model":"mock-model"/);
  assert.doesNotMatch(streamText, /mock-upstream-model/);

  const usageResponse = await fetch(`${baseUrl}/v1/usage`, {
    headers: { authorization: `Bearer ${created.api_key}` }
  });
  const usage = await usageResponse.json();
  assert.equal(usage.events.length, 2);
  assert.equal(usage.events[0].prompt_tokens, 12);
  assert.equal(usage.events[1].prompt_tokens, 10);
  assert.ok(usage.balance_usd < 1);
});
