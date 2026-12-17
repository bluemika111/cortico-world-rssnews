import { describeTools, type WorldDefinition } from 'cortico/world.ts';
import { RSS_DEFAULTS, type RssConfigSection } from './config.ts';
import { migrateLegacyConfig } from './migrate.ts';
import { RSS_TOOL_DECLS, RssWorld } from './world.ts';

/**
 * world id 用 `rssnews`：`rss` 已被另一个更早发布的扩展占用，同 id 两个包不能同时安装。
 * 工具名、事件名、配置段都跟着这个 id，避免同装时撞名。
 */
export const RSS: WorldDefinition<RssConfigSection> = {
  id: 'rssnews',
  label: 'RSS News',
  defaults: () => ({ ...RSS_DEFAULTS }),
  create: (ctx) => {
    // 从旧 id（`rss`）升级上来的部署：把 worlds.rss 的设置搬进 worlds.rssnews，只搬一次。
    try {
      migrateLegacyConfig({
        botDir: ctx.botDir,
        dataDir: ctx.dataDir,
        cfg: ctx.cfg as unknown as Record<string, unknown>,
        persist: (patch) => ctx.persist(patch as never),
      });
    } catch {
      // 迁移失败不该挡住挂载：新段用默认值也能跑，用户还能在设置里改。
    }
    return new RssWorld({
      cfg: ctx.cfg,
      timezone: ctx.timezone,
      dataDir: ctx.dataDir,
      packageDir: ctx.packageDir,
      log: { info: () => {}, warn: () => {} },
    });
  },
  describe: {
    tools: describeTools(RSS_TOOL_DECLS, {
      rssnews_fetch: {
        zh: '立刻拉一轮订阅源，新消息优先，每个源给到它自己设定的条数。',
        en: 'Pulls the feeds right now, newest first, up to each feed\'s own item count.',
      },
      rssnews_index: {
        zh: '按关键词翻订阅源，每页最多 5 条，可翻页。',
        en: 'Searches the feeds by keyword, at most 5 matches per page, with paging.',
      },
      rssnews_read: {
        zh: '按编号读某几条消息的完整正文。',
        en: 'Reads the full text of the messages behind their numbers.',
      },
    }),
    events: [
      {
        type: 'rssnews.new_items',
        description: {
          zh: '某个订阅源到了拉取时间、抓到了新消息；正文带每条消息的编号、来源、时间、标题（不省上下文时还带摘要与链接），每个源一次最多给几条是它自己的设置。',
          en: 'A feed came round and had new items; the text carries each item\'s number, feed, time and title (plus summary and link when low-cost mode is off), up to that feed\'s own per-pull limit.',
        },
      },
      {
        type: 'rssnews.digest',
        description: {
          zh: '每日摘要：到点把过去 24 小时各源的新消息按源分组列成一条，只给编号与标题，想读全文再用 rssnews_read。',
          en: 'A daily digest: at the configured time, the past 24 hours of every feed grouped by feed, numbers and titles only; read any of them with rssnews_read.',
        },
        trigger: 'debounce',
      },
      {
        type: 'rssnews.feed_disabled',
        description: {
          zh: '某个订阅源连续拉取失败到阈值、被自动停用了；正文写明失败次数、最后一次的错误与怎么恢复。',
          en: 'A feed failed too many times in a row and was disabled; the text says how many failures, the last error and how to bring it back.',
        },
        trigger: 'flush',
      },
    ],
  },
};
