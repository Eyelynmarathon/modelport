import crypto from 'node:crypto';
import http from 'node:http';
import { createStaticHandler } from './static.js';

const jsonHeaders = { 'content-type': 'application/json; charset=utf-8' };

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, value, extraHeaders = {}) {
  if (res.writableEnded) return;
  res.writeHead(status, { ...jsonHeaders, ...extraHeaders });
  res.end(JSON.stringify(value));
}

function sendError(res, error, requestId) {
  const status = error instanceof HttpError ? error.status : 500;
  const code = error instanceof HttpError ? error.code : 'internal_error';
  sendJson(res, status, {
    error: {
      message: status === 500 ? 'Internal server error' : error.message,
      type: code,
      code,
      request_id: requestId
    }
  });
}

function usdToMicros(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new HttpError(400, 'invalid_amount', 'USD amount must be a non-negative number');
  }
  return Math.round(amount * 1_000_000);
}

function microsToUsd(value) {
  return Number((value / 1_000_000).toFixed(6));
}

function calculateCost(model, promptTokens, completionTokens) {
  return Math.max(
    1,
    Math.ceil(
      promptTokens * model.inputUsdPerMillion +
        completionTokens * model.outputUsdPerMillion
    )
  );
}

function estimatePromptTokens(messages) {
  const serialized = JSON.stringify(messages || []);
  return Math.max(1, Math.ceil(serialized.length / 2));
}

function estimateCompletionTokens(data) {
  const content = data?.choices
    ?.map((choice) => choice?.message?.content || choice?.text || '')
    .join('') || '';
  return Math.max(1, Math.ceil(content.length / 2));
}

function normalizedUsage(usage, promptFallback, completionFallback) {
  const promptTokens = Number(usage?.prompt_tokens);
  const completionTokens = Number(usage?.completion_tokens);
  const exact = Number.isFinite(promptTokens) && Number.isFinite(completionTokens);
  return {
    promptTokens: exact ? Math.max(0, promptTokens) : promptFallback,
    completionTokens: exact ? Math.max(0, completionTokens) : completionFallback,
    exact
  };
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

async function readJson(req, maxBytes) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new HttpError(413, 'request_too_large', 'Request body is too large');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body must be valid JSON');
  }
}

function createRateLimiter(limitPerMinute) {
  const buckets = new Map();
  let calls = 0;
  return (key) => {
    const minute = Math.floor(Date.now() / 60_000);
    calls += 1;
    if (calls % 1000 === 0) {
      for (const [bucketKey, bucket] of buckets) {
        if (bucket.minute < minute - 1) buckets.delete(bucketKey);
      }
    }
    const current = buckets.get(key);
    if (!current || current.minute !== minute) {
      buckets.set(key, { minute, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= limitPerMinute;
  };
}

function corsHeaders(req, origins) {
  const origin = req.headers.origin;
  if (origins.includes('*')) return { 'access-control-allow-origin': '*' };
  if (origin && origins.includes(origin)) {
    return { 'access-control-allow-origin': origin, vary: 'Origin' };
  }
  return {};
}

export function createGateway({ config, providers, repository, fetchImpl = fetch }) {
  const models = new Map(providers.filter((item) => item.available).map((item) => [item.id, item]));
  const rateLimit = createRateLimiter(config.rateLimitPerMinute);
  const adminRateLimit = createRateLimiter(config.adminRateLimitPerMinute || 10);
  const serveStatic = config.publicDir ? createStaticHandler(config.publicDir) : null;

  function requestAddress(req) {
    return String(
      req.headers['cf-connecting-ip'] ||
      req.headers['x-forwarded-for']?.split(',')[0] ||
      req.socket.remoteAddress ||
      'unknown'
    ).trim();
  }

  function requireAdmin(req) {
    if (config.adminApiEnabled === false) {
      throw new HttpError(404, 'not_found', 'Endpoint not found');
    }
    if (!adminRateLimit(requestAddress(req))) {
      throw new HttpError(429, 'rate_limit_exceeded', 'Admin rate limit exceeded');
    }
    const supplied = req.headers['x-admin-key'] || '';
    const expected = Buffer.from(config.adminKey);
    const actual = Buffer.from(String(supplied));
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      throw new HttpError(401, 'invalid_admin_key', 'Invalid admin key');
    }
  }

  function requireClient(req) {
    const key = repository.authenticate(bearerToken(req));
    if (!key || key.status !== 'active') {
      throw new HttpError(401, 'invalid_api_key', 'Invalid or disabled API key');
    }
    if (!rateLimit(key.id)) {
      throw new HttpError(429, 'rate_limit_exceeded', 'Rate limit exceeded');
    }
    return key;
  }

  async function proxyChat(req, res, requestId) {
    const key = requireClient(req);
    const body = await readJson(req, config.maxBodyBytes);
    const model = models.get(body.model);
    if (!model) throw new HttpError(400, 'model_not_found', 'Unknown or unavailable model');
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      throw new HttpError(400, 'invalid_messages', 'messages must be a non-empty array');
    }

    const requestedMax = Number(body.max_completion_tokens || body.max_tokens || 2048);
    const maxOutputTokens = Math.min(
      Number.isFinite(requestedMax) && requestedMax > 0 ? Math.floor(requestedMax) : 2048,
      model.maxOutputTokens
    );
    const estimatedPromptTokens = estimatePromptTokens(body.messages);
    const reservedMicros = calculateCost(model, estimatedPromptTokens, maxOutputTokens);

    if (!repository.reserve(key.id, reservedMicros)) {
      throw new HttpError(402, 'insufficient_credit', 'Insufficient credit');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs);
    const upstreamBody = {
      ...body,
      model: model.upstreamModel,
      max_tokens: maxOutputTokens
    };
    delete upstreamBody.max_completion_tokens;
    if (body.stream) {
      upstreamBody.stream_options = { ...(body.stream_options || {}), include_usage: true };
    }

    let settled = false;
    const usageBase = {
      apiKeyId: key.id,
      requestId,
      publicModel: model.id,
      provider: model.provider,
      upstreamModel: model.upstreamModel,
      reservedMicros
    };

    const settle = (usage, completionFallback = maxOutputTokens) => {
      if (settled) return;
      settled = true;
      const normalized = normalizedUsage(
        usage,
        estimatedPromptTokens,
        Math.max(1, completionFallback)
      );
      const actualMicros = calculateCost(
        model,
        normalized.promptTokens,
        normalized.completionTokens
      );
      repository.finalizeUsage({
        ...usageBase,
        promptTokens: normalized.promptTokens,
        completionTokens: normalized.completionTokens,
        costMicros: actualMicros,
        status: normalized.exact ? 'success' : 'success_estimated',
        charge: true
      });
    };

    const fail = (errorCode) => {
      if (settled) return;
      settled = true;
      repository.finalizeUsage({
        ...usageBase,
        status: 'failed',
        errorCode,
        charge: false
      });
    };

    try {
      const upstream = await fetchImpl(`${model.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${model.apiKey}`,
          'content-type': 'application/json',
          'x-request-id': requestId
        },
        body: JSON.stringify(upstreamBody),
        signal: controller.signal
      });

      if (!upstream.ok) {
        await upstream.body?.cancel();
        fail(`upstream_${upstream.status}`);
        const publicStatus = upstream.status === 429 ? 429 : upstream.status >= 500 ? 502 : 400;
        sendJson(res, publicStatus, {
          error: {
            message: 'Upstream provider rejected the request',
            type: 'upstream_error',
            code: `upstream_${upstream.status}`,
            request_id: requestId
          }
        });
        return;
      }

      if (!body.stream) {
        const data = await upstream.json();
        data.model = model.id;
        settle(data.usage, estimateCompletionTokens(data));
        sendJson(res, 200, data, { 'x-request-id': requestId });
        return;
      }

      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
        'x-request-id': requestId
      });

      let clientClosed = false;
      res.on('close', () => {
        clientClosed = true;
      });

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let usage = null;
      let streamedCharacters = 0;

      const writeSseLine = (line) => {
        if (!line.startsWith('data:')) {
          if (!clientClosed) res.write(`${line}\n`);
          return;
        }
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') {
          if (!clientClosed) res.write(`${line}\n`);
          return;
        }
        try {
          const chunk = JSON.parse(payload);
          if (chunk.usage) usage = chunk.usage;
          if (chunk.model) chunk.model = model.id;
          for (const choice of chunk.choices || []) {
            streamedCharacters += String(choice?.delta?.content || choice?.text || '').length;
          }
          if (!clientClosed) res.write(`data: ${JSON.stringify(chunk)}\n`);
        } catch {
          if (!clientClosed) res.write(`${line}\n`);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) writeSseLine(line.replace(/\r$/, ''));
      }

      buffer += decoder.decode();
      if (buffer) writeSseLine(buffer.replace(/\r$/, ''));

      settle(usage, Math.max(1, Math.ceil(streamedCharacters / 2)));
      if (!clientClosed) res.end();
    } catch (error) {
      fail(error.name === 'AbortError' ? 'upstream_timeout' : 'upstream_unavailable');
      if (!res.headersSent) {
        throw new HttpError(502, 'upstream_unavailable', 'Upstream provider is unavailable');
      }
      res.end();
    } finally {
      clearTimeout(timeout);
    }
  }

  const server = http.createServer(async (req, res) => {
    const requestId = `req_${crypto.randomBytes(12).toString('hex')}`;
    const url = new URL(req.url, 'http://localhost');
    const cors = corsHeaders(req, config.corsOrigins);
    Object.entries(cors).forEach(([name, value]) => res.setHeader(name, value));
    res.setHeader('x-request-id', requestId);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors,
        'access-control-allow-headers': 'Authorization, Content-Type, X-Admin-Key, X-Request-Id',
        'access-control-allow-methods': 'GET, POST, OPTIONS'
      });
      res.end();
      return;
    }

    try {
      if (serveStatic?.(req, res, url.pathname)) {
        return;
      }

      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, {
          status: 'ok',
          models_available: models.size,
          models_configured: providers.filter((provider) => provider.apiKey).length,
          admin_api_enabled: config.adminApiEnabled !== false
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/v1/models') {
        requireClient(req);
        sendJson(res, 200, {
          object: 'list',
          data: [...models.values()].map((model) => ({
            id: model.id,
            object: 'model',
            created: 0,
            owned_by: 'gateway'
          }))
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        await proxyChat(req, res, requestId);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/v1/usage') {
        const key = requireClient(req);
        const current = repository.getApiKey(key.id);
        const requestedLimit = Number(url.searchParams.get('limit') || 50);
        const limit = Number.isInteger(requestedLimit) ? requestedLimit : 50;
        sendJson(res, 200, {
          api_key: current.key_prefix,
          balance_usd: microsToUsd(current.balance_micros),
          reserved_usd: microsToUsd(current.reserved_micros),
          events: repository.getUsage(key.id, limit).map((event) => ({
            ...event,
            cost_usd: microsToUsd(event.cost_micros),
            cost_micros: undefined
          }))
        });
        return;
      }

      if (url.pathname.startsWith('/admin/')) requireAdmin(req);

      if (req.method === 'GET' && url.pathname === '/admin/keys') {
        sendJson(res, 200, {
          data: repository.listApiKeys().map((key) => ({
            ...key,
            balance_usd: microsToUsd(key.balance_micros),
            reserved_usd: microsToUsd(key.reserved_micros),
            balance_micros: undefined,
            reserved_micros: undefined
          }))
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/admin/keys') {
        const body = await readJson(req, config.maxBodyBytes);
        if (!body.name || String(body.name).length > 100) {
          throw new HttpError(400, 'invalid_name', 'name is required and must be under 100 characters');
        }
        const created = repository.createApiKey(String(body.name), usdToMicros(body.credit_usd || 0));
        sendJson(res, 201, {
          ...created,
          balance_usd: microsToUsd(created.balance_micros),
          balance_micros: undefined,
          reserved_micros: undefined
        });
        return;
      }

      const creditMatch = url.pathname.match(/^\/admin\/keys\/([^/]+)\/credits$/);
      if (req.method === 'POST' && creditMatch) {
        const body = await readJson(req, config.maxBodyBytes);
        const amountMicros = usdToMicros(body.amount_usd);
        if (amountMicros <= 0) throw new HttpError(400, 'invalid_amount', 'amount_usd must be greater than zero');
        const updated = repository.addCredit(creditMatch[1], amountMicros);
        if (!updated) throw new HttpError(404, 'key_not_found', 'API key not found');
        sendJson(res, 200, { id: updated.id, balance_usd: microsToUsd(updated.balance_micros) });
        return;
      }

      const statusMatch = url.pathname.match(/^\/admin\/keys\/([^/]+)\/status$/);
      if (req.method === 'POST' && statusMatch) {
        const body = await readJson(req, config.maxBodyBytes);
        if (!['active', 'disabled'].includes(body.status)) {
          throw new HttpError(400, 'invalid_status', 'status must be active or disabled');
        }
        const updated = repository.setStatus(statusMatch[1], body.status);
        if (!updated) throw new HttpError(404, 'key_not_found', 'API key not found');
        sendJson(res, 200, { id: updated.id, status: updated.status });
        return;
      }

      throw new HttpError(404, 'not_found', 'Endpoint not found');
    } catch (error) {
      sendError(res, error, requestId);
    }
  });

  return server;
}
