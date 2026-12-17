/**
 * 旧 world id（`rss`）的配置迁移：只迁一次、不覆盖新段里已有的值。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrateLegacyConfig } from '../src/migrate.ts';

const root = join(process.cwd(), '.test-tmp');
let botDir: string;
let dataDir: string;

beforeEach(() => {
  mkdirSync(root, { recursive: true });
  botDir = mkdtempSync(join(root, 'mig-'));
  dataDir = mkdtempSync(join(root, 'migdata-'));
});

afterEach(() => {
  rmSync(botDir, { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
});

function writeConfig(worlds: Record<string, unknown>): void {
  writeFileSync(join(botDir, 'config.json'), JSON.stringify({ worlds }, null, 2), 'utf8');
}

function run(): { migrated: boolean; patches: Array<Record<string, unknown>> } {
  const patches: Array<Record<string, unknown>> = [];
  const migrated = migrateLegacyConfig({
    botDir,
    dataDir,
    cfg: {},
    persist: (patch) => patches.push(patch),
  });
  return { migrated, patches };
}

describe('旧配置迁移', () => {
  it('把 worlds.rss 的值搬进新段，并按需持久化', () => {
    writeConfig({
      rss: { enabled: true, lowCost: false, digestTime: '08:30', defaultMaxNewItems: 9 },
    });
    const { migrated, patches } = run();
    expect(migrated).toBe(true);
    expect(patches).toHaveLength(1);
    expect(patches[0]).toEqual({ enabled: true, lowCost: false, digestTime: '08:30', defaultMaxNewItems: 9 });
  });

  it('新段已经写过的键不覆盖', () => {
    writeConfig({
      rss: { enabled: true, digestTime: '08:30' },
      rssnews: { digestTime: '21:00' },
    });
    const { patches } = run();
    expect(patches[0]).toEqual({ enabled: true });
  });

  it('迁过一次就不再迁（标记文件挡住了第二次）', () => {
    writeConfig({ rss: { enabled: true } });
    expect(run().migrated).toBe(true);
    const second = run();
    expect(second.migrated).toBe(false);
    expect(second.patches).toHaveLength(0);
    expect(existsSync(join(dataDir, 'rssnews', 'config-migrated.json'))).toBe(true);
  });

  it('没有旧段时只留标记，不写配置', () => {
    writeConfig({ rssnews: { enabled: true } });
    const { migrated, patches } = run();
    expect(migrated).toBe(false);
    expect(patches).toHaveLength(0);
    const marker = JSON.parse(readFileSync(join(dataDir, 'rssnews', 'config-migrated.json'), 'utf8')) as {
      migrated: boolean; reason?: string;
    };
    expect(marker.migrated).toBe(false);
    expect(marker.reason).toBe('no-legacy-section');
  });

  it('config.json 坏了也只是跳过，不抛', () => {
    writeFileSync(join(botDir, 'config.json'), '{ 这不是 json', 'utf8');
    const { migrated, patches } = run();
    expect(migrated).toBe(false);
    expect(patches).toHaveLength(0);
  });
});
