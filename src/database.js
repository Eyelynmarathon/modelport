import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

export function openDatabase(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      key_prefix TEXT NOT NULL,
      balance_micros INTEGER NOT NULL DEFAULT 0 CHECK (balance_micros >= 0),
      reserved_micros INTEGER NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usage_events (
      id TEXT PRIMARY KEY,
      api_key_id TEXT NOT NULL REFERENCES api_keys(id),
      request_id TEXT NOT NULL UNIQUE,
      public_model TEXT NOT NULL,
      provider TEXT NOT NULL,
      upstream_model TEXT NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      cost_micros INTEGER NOT NULL DEFAULT 0,
      reserved_micros INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error_code TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_usage_api_key_created
      ON usage_events(api_key_id, created_at DESC);
  `);

  return createRepository(db);
}

function createRepository(db) {
  const statements = {
    insertKey: db.prepare(`
      INSERT INTO api_keys
        (id, name, key_hash, key_prefix, balance_micros, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    findKey: db.prepare(`
      SELECT id, name, key_prefix, balance_micros, reserved_micros, status, created_at
      FROM api_keys WHERE key_hash = ?
    `),
    listKeys: db.prepare(`
      SELECT id, name, key_prefix, balance_micros, reserved_micros, status, created_at, updated_at
      FROM api_keys ORDER BY created_at DESC
    `),
    getKey: db.prepare(`
      SELECT id, name, key_prefix, balance_micros, reserved_micros, status, created_at, updated_at
      FROM api_keys WHERE id = ?
    `),
    reserve: db.prepare(`
      UPDATE api_keys
      SET reserved_micros = reserved_micros + ?, updated_at = ?
      WHERE id = ? AND status = 'active' AND balance_micros - reserved_micros >= ?
    `),
    finalizeBalance: db.prepare(`
      UPDATE api_keys
      SET balance_micros = MAX(0, balance_micros - ?),
          reserved_micros = MAX(0, reserved_micros - ?),
          updated_at = ?
      WHERE id = ?
    `),
    releaseBalance: db.prepare(`
      UPDATE api_keys
      SET reserved_micros = MAX(0, reserved_micros - ?), updated_at = ?
      WHERE id = ?
    `),
    credit: db.prepare(`
      UPDATE api_keys
      SET balance_micros = balance_micros + ?, updated_at = ?
      WHERE id = ?
    `),
    status: db.prepare(`
      UPDATE api_keys SET status = ?, updated_at = ? WHERE id = ?
    `),
    insertUsage: db.prepare(`
      INSERT INTO usage_events
        (id, api_key_id, request_id, public_model, provider, upstream_model,
         prompt_tokens, completion_tokens, cost_micros, reserved_micros,
         status, error_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    usage: db.prepare(`
      SELECT request_id, public_model, provider, upstream_model, prompt_tokens,
             completion_tokens, cost_micros, status, error_code, created_at
      FROM usage_events WHERE api_key_id = ?
      ORDER BY created_at DESC LIMIT ?
    `)
  };

  return {
    createApiKey(name, creditMicros) {
      const plainKey = `sk_live_${crypto.randomBytes(24).toString('base64url')}`;
      const keyId = id('key');
      const timestamp = now();
      statements.insertKey.run(
        keyId,
        name,
        hashKey(plainKey),
        plainKey.slice(0, 14),
        creditMicros,
        timestamp,
        timestamp
      );
      return { ...statements.getKey.get(keyId), api_key: plainKey };
    },

    authenticate(plainKey) {
      if (!plainKey) return null;
      return statements.findKey.get(hashKey(plainKey)) || null;
    },

    listApiKeys() {
      return statements.listKeys.all();
    },

    getApiKey(keyId) {
      return statements.getKey.get(keyId) || null;
    },

    reserve(keyId, amountMicros) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = statements.reserve.run(amountMicros, now(), keyId, amountMicros);
        db.exec('COMMIT');
        return result.changes === 1;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    addCredit(keyId, amountMicros) {
      const result = statements.credit.run(amountMicros, now(), keyId);
      return result.changes === 1 ? statements.getKey.get(keyId) : null;
    },

    setStatus(keyId, status) {
      const result = statements.status.run(status, now(), keyId);
      return result.changes === 1 ? statements.getKey.get(keyId) : null;
    },

    finalizeUsage(event) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const timestamp = now();
        if (event.charge) {
          statements.finalizeBalance.run(
            event.costMicros || 0,
            event.reservedMicros || 0,
            timestamp,
            event.apiKeyId
          );
        } else {
          statements.releaseBalance.run(
            event.reservedMicros || 0,
            timestamp,
            event.apiKeyId
          );
        }
        statements.insertUsage.run(
          id('use'),
          event.apiKeyId,
          event.requestId,
          event.publicModel,
          event.provider,
          event.upstreamModel,
          event.promptTokens || 0,
          event.completionTokens || 0,
          event.costMicros || 0,
          event.reservedMicros || 0,
          event.status,
          event.errorCode || null,
          timestamp
        );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    getUsage(keyId, limit = 50) {
      return statements.usage.all(keyId, Math.min(Math.max(limit, 1), 200));
    },

    close() {
      db.close();
    }
  };
}
