import { getDockerClient } from './docker/client.js';
import { LogStore } from './storage/log-store.js';
import { LogCollector } from './docker/collector.js';
import { createServer } from './server.js';

const PORT = parseInt(process.env.PORT || '3000', 10);
const LOG_DIR = process.env.LOG_DIR || './data';
const MAX_LOG_SIZE_MB = parseInt(process.env.MAX_LOG_SIZE_MB || '50', 10);

async function main() {
  const docker = getDockerClient();
  const logStore = new LogStore({
    logDir: LOG_DIR,
    maxFileSizeBytes: MAX_LOG_SIZE_MB * 1024 * 1024,
  });
  const collector = new LogCollector(docker, logStore);

  console.log('Starting log collector...');
  await collector.start();
  console.log(`Attached to ${collector.getActiveContainerNames().length} containers`);

  const app = createServer(docker, logStore, collector);
  app.listen(PORT, () => {
    console.log(`Docker Logs Web running at http://localhost:${PORT}`);
  });

  const shutdown = async () => {
    console.log('Shutting down...');
    await collector.stop();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
