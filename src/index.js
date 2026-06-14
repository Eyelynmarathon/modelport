import fs from 'node:fs';
import { loadConfig, loadProviders } from './config.js';
import { openDatabase } from './database.js';
import { createGateway } from './server.js';

const config = loadConfig();
fs.mkdirSync(config.dataDir, { recursive: true });
const providers = loadProviders(config.providersFile);
const repository = openDatabase(config.databasePath);
const server = createGateway({ config, providers, repository });

server.on('error', (error) => {
  const address = `${config.host}:${config.port}`;
  if (error.code === 'EADDRINUSE') {
    console.error(`Cannot start ModelPort: ${address} is already in use.`);
  } else if (error.code === 'EACCES') {
    console.error(`Cannot start ModelPort: Windows denied access to ${address}. Try another PORT.`);
  } else {
    console.error('Cannot start ModelPort:', error);
  }
  repository.close();
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  const available = providers.filter((provider) => provider.available).map((provider) => provider.id);
  console.log(`ModelPort is ready: http://${config.host}:${config.port}`);
  console.log(`Available models: ${available.join(', ') || '(none configured)'}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    repository.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
