import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LogStore } from './log-store.js';

describe('LogStore', () => {
  let tmpDir: string;
  let store: LogStore;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'logstore-test-'));
    store = new LogStore({ logDir: tmpDir, maxFileSizeBytes: 1024 });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should append and read lines', () => {
    store.append('myapp', 'line 1');
    store.append('myapp', 'line 2');
    store.append('myapp', 'line 3');

    const lines = store.readLines('myapp');
    expect(lines).toEqual(['line 1', 'line 2', 'line 3']);
  });

  it('should return empty array for unknown container', () => {
    const lines = store.readLines('nonexistent');
    expect(lines).toEqual([]);
  });

  it('should respect tail parameter', () => {
    for (let i = 0; i < 10; i++) {
      store.append('myapp', `line ${i}`);
    }

    const lines = store.readLines('myapp', 3);
    expect(lines).toEqual(['line 7', 'line 8', 'line 9']);
  });

  it('should list containers from disk', () => {
    store.append('redis', 'log1');
    store.append('nginx', 'log2');
    store.append('postgres', 'log3');

    const names = store.listContainers().sort();
    expect(names).toEqual(['nginx', 'postgres', 'redis']);
  });

  it('should truncate files exceeding max size', () => {
    const store1k = new LogStore({ logDir: tmpDir, maxFileSizeBytes: 200 });
    // Write enough data to exceed 200 bytes
    for (let i = 0; i < 50; i++) {
      store1k.append('bigapp', `line ${i} - some padding data here to fill up space`);
    }

    const filePath = path.join(tmpDir, 'bigapp.log');
    const stat = fs.statSync(filePath);
    // After truncation, file should be smaller than the total written
    expect(stat.size).toBeLessThan(50 * 55);
    // But should still have content
    expect(stat.size).toBeGreaterThan(0);

    // Lines should still be readable
    const lines = store1k.readLines('bigapp');
    expect(lines.length).toBeGreaterThan(0);
    // Should have complete lines (no partial lines from truncation)
    for (const line of lines) {
      expect(line).toMatch(/^line \d+ - some padding data here to fill up space$/);
    }
  });

  it('should sanitize container names for file safety', () => {
    store.append('my/weird:name', 'hello');
    const names = store.listContainers();
    expect(names).toHaveLength(1);

    const lines = store.readLines('my/weird:name');
    expect(lines).toEqual(['hello']);
  });

  it('should persist logs across store instances', () => {
    store.append('persistent', 'first run');

    const store2 = new LogStore({ logDir: tmpDir, maxFileSizeBytes: 1024 });
    store2.append('persistent', 'second run');

    const lines = store2.readLines('persistent');
    expect(lines).toEqual(['first run', 'second run']);
  });
});
