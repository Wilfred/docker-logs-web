import fs from 'node:fs';
import path from 'node:path';

export interface LogStoreOptions {
  logDir: string;
  maxFileSizeBytes: number;
}

export class LogStore {
  private logDir: string;
  private maxFileSizeBytes: number;

  constructor(options: LogStoreOptions) {
    this.logDir = options.logDir;
    this.maxFileSizeBytes = options.maxFileSizeBytes;
    fs.mkdirSync(this.logDir, { recursive: true });
  }

  private filePath(containerName: string): string {
    const safeName = containerName.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.logDir, `${safeName}.log`);
  }

  append(containerName: string, line: string): void {
    const filePath = this.filePath(containerName);
    fs.appendFileSync(filePath, line + '\n', 'utf-8');
    this.maybeTruncate(filePath);
  }

  readLines(containerName: string, tail = 1000): string[] {
    const filePath = this.filePath(containerName);
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split('\n').filter((l) => l.length > 0);
    return lines.slice(-tail);
  }

  listContainers(): string[] {
    if (!fs.existsSync(this.logDir)) {
      return [];
    }
    return fs
      .readdirSync(this.logDir)
      .filter((f) => f.endsWith('.log'))
      .map((f) => f.replace(/\.log$/, ''));
  }

  private maybeTruncate(filePath: string): void {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size <= this.maxFileSizeBytes) {
        return;
      }

      // Keep the last 75% of the file
      const keepBytes = Math.floor(this.maxFileSizeBytes * 0.75);
      const buffer = Buffer.alloc(keepBytes);
      const fd = fs.openSync(filePath, 'r');
      fs.readSync(fd, buffer, 0, keepBytes, stat.size - keepBytes);
      fs.closeSync(fd);

      let content = buffer.toString('utf-8');
      // Skip to the first complete line
      const firstNewline = content.indexOf('\n');
      if (firstNewline !== -1) {
        content = content.slice(firstNewline + 1);
      }

      fs.writeFileSync(filePath, content, 'utf-8');
    } catch {
      // Truncation is best-effort
    }
  }
}
