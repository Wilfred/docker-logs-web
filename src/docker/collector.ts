import { EventEmitter } from 'node:events';
import type Docker from 'dockerode';
import type { LogStore } from '../storage/log-store.js';

export class LogCollector extends EventEmitter {
  private docker: Docker;
  private logStore: LogStore;
  private activeStreams = new Map<string, NodeJS.ReadableStream>();
  private eventStream: NodeJS.ReadableStream | null = null;

  constructor(docker: Docker, logStore: LogStore) {
    super();
    this.docker = docker;
    this.logStore = logStore;
    this.setMaxListeners(100);
  }

  async start(): Promise<void> {
    const containers = await this.docker.listContainers({ all: false });
    for (const info of containers) {
      const name = this.containerName(info.Names);
      await this.attachToContainer(info.Id, name);
    }

    this.eventStream = (await this.docker.getEvents({
      filters: { event: ['start', 'die'] },
    })) as unknown as NodeJS.ReadableStream;

    this.eventStream.on('data', (chunk: Buffer) => {
      try {
        const event = JSON.parse(chunk.toString());
        const name =
          event.Actor?.Attributes?.name || this.containerName(event.Actor?.Attributes?.name);
        if (event.Action === 'start') {
          this.attachToContainer(event.id, name).catch(() => {});
        } else if (event.Action === 'die') {
          this.detachFromContainer(name);
        }
        this.emit('containerChange');
      } catch {
        // Ignore malformed events
      }
    });
  }

  async stop(): Promise<void> {
    if (this.eventStream) {
      (this.eventStream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
      this.eventStream = null;
    }
    for (const [name] of this.activeStreams) {
      this.detachFromContainer(name);
    }
  }

  getActiveContainerNames(): string[] {
    return Array.from(this.activeStreams.keys());
  }

  private async attachToContainer(containerId: string, name: string): Promise<void> {
    if (this.activeStreams.has(name)) {
      return;
    }

    try {
      const container = this.docker.getContainer(containerId);
      const stream = (await container.logs({
        follow: true,
        stdout: true,
        stderr: true,
        since: 0,
        timestamps: true,
      })) as unknown as NodeJS.ReadableStream;

      this.activeStreams.set(name, stream);

      let buffer = '';
      stream.on('data', (chunk: Buffer) => {
        // Docker multiplexes stdout/stderr with 8-byte header
        // Process all frames in the chunk
        let offset = 0;
        const raw = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);

        while (offset < raw.length) {
          if (offset + 8 > raw.length) {
            // Not enough data for a header, treat rest as raw text
            buffer += raw.slice(offset).toString('utf-8');
            break;
          }

          const frameSize = raw.readUInt32BE(offset + 4);
          if (frameSize === 0) {
            offset += 8;
            continue;
          }

          if (offset + 8 + frameSize > raw.length) {
            // Incomplete frame, treat as raw text
            buffer += raw.slice(offset + 8).toString('utf-8');
            break;
          }

          const payload = raw.slice(offset + 8, offset + 8 + frameSize).toString('utf-8');
          buffer += payload;
          offset += 8 + frameSize;
        }

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.trim()) {
            this.logStore.append(name, line);
            this.emit(`log:${name}`, line);
          }
        }
      });

      stream.on('end', () => {
        if (buffer.trim()) {
          this.logStore.append(name, buffer);
          this.emit(`log:${name}`, buffer);
        }
        this.activeStreams.delete(name);
        this.emit('containerChange');
      });

      stream.on('error', () => {
        this.activeStreams.delete(name);
      });
    } catch {
      // Container may have exited between list and attach
    }
  }

  private detachFromContainer(name: string): void {
    const stream = this.activeStreams.get(name);
    if (stream) {
      (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
      this.activeStreams.delete(name);
    }
  }

  private containerName(names: string[] | string | undefined): string {
    if (!names) return 'unknown';
    if (typeof names === 'string') return names.replace(/^\//, '');
    return (names[0] || 'unknown').replace(/^\//, '');
  }
}
