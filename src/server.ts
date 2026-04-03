import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type Docker from 'dockerode';
import type { LogStore } from './storage/log-store.js';
import type { LogCollector } from './docker/collector.js';
import { createApiRouter } from './routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createServer(docker: Docker, logStore: LogStore, collector: LogCollector) {
  const app = express();

  app.use('/api', createApiRouter(docker, logStore, collector));

  // Serve static frontend files
  const publicDir = path.resolve(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  return app;
}
