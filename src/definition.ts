import { describeTools, type WorldDefinition } from 'cortico/world.ts';
import { RSS_DEFAULTS, type RssConfigSection } from './config.ts';
import { RSS_TOOL_DECLS, RssWorld } from './world.ts';

export const RSS: WorldDefinition<RssConfigSection> = {
  id: 'rss',
  label: 'RSS / Atom',
  defaults: () => ({ ...RSS_DEFAULTS }),
  create: (ctx) => new RssWorld({
    cfg: ctx.cfg,
    timezone: ctx.timezone,
    dataDir: ctx.dataDir,
    packageDir: ctx.packageDir,
    log: { info: () => {}, warn: () => {} },
  }),
  describe: {
    tools: describeTools(RSS_TOOL_DECLS, {
      rss_fetch: {
        zh: '立刻拉一轮订阅源，新消息优先，每个源给到它自己设定的条数。',
        en: 'Pulls the feeds right now, newest first, up to each feed\'s own item count.',
      },
      rss_index: {
        zh: '按关键词翻订阅源，每页最多 5 条，可翻页。',
        en: 'Searches the feeds by keyword, at most 5 matches per page, with paging.',
      },
      rss_read: {
        zh: '按编号读某几条消息的完整正文。',
        en: 'Reads the full text of the messages behind their numbers.',
      },
    }),
    events: [
      {
        type: 'rss.new_items',
        description: {
          zh: '某个订阅源到了拉取时间、抓到了新消息；正文带每条消息的编号、来源、时间、标题（不省上下文时还带摘要与链接），每个源一次最多给几条是它自己的设置。',
          en: 'A feed came round and had new items; the text carries each item\'s number, feed, time and title (plus summary and link when low-cost mode is off), up to that feed\'s own per-pull limit.',
        },
      },
      {
        type: 'rss.digest',
        description: {
          zh: '每日摘要：到点把过去 24 小时各源的新消息按源分组列成一条，只给编号与标题，想读全文再用 rss_read。',
          en: 'A daily digest: at the configured time, the past 24 hours of every feed grouped by feed, numbers and titles only; read any of them with rss_read.',
        },
        trigger: 'debounce',
      },
      {
        type: 'rss.feed_disabled',
        description: {
          zh: '某个订阅源连续拉取失败到阈值、被自动停用了；正文写明失败次数、最后一次的错误与怎么恢复。',
          en: 'A feed failed too many times in a row and was disabled; the text says how many failures, the last error and how to bring it back.',
        },
        trigger: 'flush',
      },
    ],
  },
};
