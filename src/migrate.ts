/**
 * 从旧 world id（`rss`）迁到 `rssnews` 时，把部署配置里的 `worlds.rss` 段搬过来。
 *
 * 为什么需要：装配层按 `worlds.<id>` 取配置，id 一改，旧段就成了没人读的死数据，
 * 用过的人会突然发现订阅设置全变回默认。这里在首次挂载时搬一次，并写一个标记文件，
 * 之后不再碰——否则每次重启都会用旧段覆盖用户在新区里的修改。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LEGACY_SECTION = 'rss';
const NEW_SECTION = 'rssnews';
const MARKER = 'config-migrated.json';

export interface LegacyConfigMigration {
  /** 部署根目录（`WorldContext.botDir`），config.json 在这里。 */
  botDir: string;
  /** 本扩展的数据目录（`WorldContext.dataDir`），标记文件写在这里。 */
  dataDir: string;
  /** 当前生效的配置（活对象），迁移结果合进它。 */
  cfg: Record<string, unknown>;
  /** `WorldContext.persist`：深合并进 `worlds.<id>` 并落盘。 */
  persist(patch: Record<string, unknown>): void;
  log?: { warn(message: string, meta?: Record<string, unknown>): void; info(message: string, meta?: Record<string, unknown>): void };
}

/**
 * 返回是否真的迁移了。以下情况都直接返回 false：
 * 没有 dataDir、已经迁过、config.json 读不出来、旧段不存在或不是对象。
 */
export function migrateLegacyConfig(opts: LegacyConfigMigration): boolean {
  const { botDir, dataDir, cfg, persist, log } = opts;
  if (!botDir || !dataDir) return false;

  const markerDir = join(dataDir, 'rssnews');
  const marker = join(markerDir, MARKER);
  if (existsSync(marker)) return false;

  const configFile = join(botDir, 'config.json');
  if (!existsSync(configFile)) return false;

  let worlds: Record<string, unknown> | undefined;
  try {
    const parsed = JSON.parse(readFileSync(configFile, 'utf8')) as { worlds?: Record<string, unknown> };
    worlds = parsed.worlds;
  } catch (error) {
    log?.warn('读取 config.json 失败，跳过旧配置迁移', { error: String(error) });
    return false;
  }

  const legacy = worlds?.[LEGACY_SECTION];
  const hasLegacy = !!legacy && typeof legacy === 'object' && !Array.isArray(legacy) && Object.keys(legacy).length > 0;
  if (!hasLegacy) {
    // 没有旧段也要留标记：之后不会再有（用户可能手动加了旧段，那种情况让他自己处理更安全）。
    writeMarker(markerDir, marker, { migrated: false, reason: 'no-legacy-section' }, log);
    return false;
  }

  // 新段里用户已经显式写过的值优先；旧段只补空缺。
  // 注意要看 config.json 里的原始值——活对象里已经填好了默认值，
  // 拿它判断会得出「什么都不缺」，于是永远迁不过去。
  const existing = worlds?.[NEW_SECTION];
  const explicit = !!existing && typeof existing === 'object' && !Array.isArray(existing)
    ? existing as Record<string, unknown>
    : {};
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(legacy as Record<string, unknown>)) {
    if (explicit[key] === undefined) patch[key] = value;
  }
  if (Object.keys(patch).length) {
    persist(patch);
    log?.info(`已把旧配置 worlds.${LEGACY_SECTION} 迁移到新段`, { keys: Object.keys(patch) });
  }
  writeMarker(markerDir, marker, { migrated: true, keys: Object.keys(patch) }, log);
  return true;
}

function writeMarker(dir: string, file: string, data: Record<string, unknown>, log?: LegacyConfigMigration['log']): void {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${JSON.stringify({ ...data, at: new Date().toISOString() }, null, 2)}\n`, 'utf8');
  } catch (error) {
    log?.warn('写旧配置迁移标记失败', { error: String(error) });
  }
}
