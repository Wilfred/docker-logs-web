import { Router } from 'express';
import type Docker from 'dockerode';
import type { LogStore } from '../storage/log-store.js';
import type { LogCollector } from '../docker/collector.js';

export interface ContainerInfo {
  name: string;
  status: 'running' | 'stopped';
  hasLogs: boolean;
}

export function createApiRouter(
  docker: Docker,
  logStore: LogStore,
  collector: LogCollector,
): Router {
  const router = Router();

  router.get('/containers', async (_req, res) => {
    try {
      const running = await docker.listContainers({ all: false });
      const runningNames = new Set(running.map((c) => (c.Names[0] || '').replace(/^\//, '')));

      const onDisk = logStore.listContainers();
      const allNames = new Set([...runningNames, ...onDisk]);

      const containers: ContainerInfo[] = Array.from(allNames)
        .sort()
        .map((name) => ({
          name,
          status: runningNames.has(name) ? ('running' as const) : ('stopped' as const),
          hasLogs: onDisk.includes(name),
        }));

      res.json(containers);
    } catch (err) {
      res.status(500).json({ error: 'Failed to list containers' });
    }
  });

  router.get('/logs/:name', (req, res) => {
    const { name } = req.params;
    const tail = parseInt(req.query.tail as string) || 1000;

    const lines = logStore.readLines(name, tail);
    res.json({ lines });
  });

  router.get('/logs/:name/stream', (req, res) => {
    const { name } = req.params;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    res.write(':\n\n'); // SSE comment to establish connection

    const onLog = (line: string) => {
      res.write(`data: ${JSON.stringify(line)}\n\n`);
    };

    collector.on(`log:${name}`, onLog);

    const onContainerChange = () => {
      res.write(`event: containerChange\ndata: {}\n\n`);
    };

    collector.on('containerChange', onContainerChange);

    req.on('close', () => {
      collector.off(`log:${name}`, onLog);
      collector.off('containerChange', onContainerChange);
    });
  });

  return router;
}
