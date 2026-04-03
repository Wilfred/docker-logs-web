import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import express from 'express';
import { EventEmitter } from 'node:events';
import { LogStore } from '../storage/log-store.js';
import { createApiRouter } from './api.js';

describe('API Routes', () => {
  let tmpDir: string;
  let logStore: LogStore;
  let app: express.Express;
  let mockDocker: { listContainers: ReturnType<typeof vi.fn> };
  let mockCollector: EventEmitter;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'api-test-'));
    logStore = new LogStore({ logDir: tmpDir, maxFileSizeBytes: 1024 * 1024 });

    mockDocker = {
      listContainers: vi.fn().mockResolvedValue([
        { Names: ['/nginx'], State: 'running' },
        { Names: ['/redis'], State: 'running' },
      ]),
    };

    mockCollector = new EventEmitter();

    app = express();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    app.use('/api', createApiRouter(mockDocker as any, logStore, mockCollector as any));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('GET /api/containers', () => {
    it('should return running containers', async () => {
      const res = await request(app).get('/api/containers');

      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { name: 'nginx', status: 'running', hasLogs: false },
        { name: 'redis', status: 'running', hasLogs: false },
      ]);
    });

    it('should merge on-disk logs with running containers', async () => {
      logStore.append('old-app', 'some old log');
      logStore.append('nginx', 'nginx log');

      const res = await request(app).get('/api/containers');

      expect(res.status).toBe(200);
      const names = res.body.map((c: { name: string }) => c.name);
      expect(names).toContain('old-app');
      expect(names).toContain('nginx');
      expect(names).toContain('redis');

      const oldApp = res.body.find((c: { name: string }) => c.name === 'old-app');
      expect(oldApp.status).toBe('stopped');
      expect(oldApp.hasLogs).toBe(true);
    });
  });

  describe('GET /api/logs/:name', () => {
    it('should return log lines', async () => {
      logStore.append('myapp', 'line 1');
      logStore.append('myapp', 'line 2');

      const res = await request(app).get('/api/logs/myapp');

      expect(res.status).toBe(200);
      expect(res.body.lines).toEqual(['line 1', 'line 2']);
    });

    it('should return empty lines for unknown container', async () => {
      const res = await request(app).get('/api/logs/unknown');

      expect(res.status).toBe(200);
      expect(res.body.lines).toEqual([]);
    });

    it('should respect tail parameter', async () => {
      for (let i = 0; i < 10; i++) {
        logStore.append('myapp', `line ${i}`);
      }

      const res = await request(app).get('/api/logs/myapp?tail=3');

      expect(res.status).toBe(200);
      expect(res.body.lines).toEqual(['line 7', 'line 8', 'line 9']);
    });
  });
});
