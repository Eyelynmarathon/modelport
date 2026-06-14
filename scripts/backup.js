import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.js';

const config = loadConfig();
const source = config.databasePath;
if (!fs.existsSync(source)) throw new Error(`Database not found: ${source}`);

const backupDir = path.resolve('backups');
fs.mkdirSync(backupDir, { recursive: true });
const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
const destination = path.join(backupDir, `gateway-${timestamp}.sqlite`);
const escapedDestination = destination.replaceAll("'", "''");
const db = new DatabaseSync(source);
try {
  db.exec(`VACUUM INTO '${escapedDestination}'`);
} finally {
  db.close();
}
console.log(`Backup created: ${destination}`);
