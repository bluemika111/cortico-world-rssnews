/**
 * 0.3.0 的三件事：每源关键词过滤、连续失败的降频与自动停用、每日摘要与静默时段。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolCallContext } from 'cortico/core/types.ts';
import { RSS_DEFAULTS, type RssConfigSection } from '../src/config.ts';
import { effectiveIntervalMinutes, dueReason, THROTTLE_AFTER_FAILURES } from '../src/schedule.ts';
import { RssWorld, type FetchTextFn } from '../src/world.ts';
import { FakeHost } from './helpers/fake-host.ts';
import { RSS_SAMPLE, waitFor } from './helpers/samples.ts';

const root = join(process.cwd(), '.test-tmp');
const TZ = 'Asia/Shanghai';
/** 2026-11-24 16:00 +08:00 */
const START = Date.parse('2026-11-24T16:00:00+08:00');
const dirs: string[] = [];

interface Harness {
  world: RssWorld;
  host: FakeHost;
  dir: string;
  calls: string[];
  setNow(at: number): void;
  setXml(xml: string): void;
  setError(message: string | null): void;
}

function harness(overrides: Partial<RssConfigSection> = {}): Harness {
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'adv-'));
  dirs.push(dir);
  const cfg: RssConfigSection = { ...RSS_DEFAULTS, ...overrides };
  const calls: string[] = [];
  let at = START;
  let xml = RSS_SAMPLE;
  let failure: string | null = null;
  const fetchText: FetchTextFn = async (url) => {
    calls.push(url);
    if (failure) throw new Error(failure);
    return { text: xml, status: 200, notModified: false, bytes: xml.length };
  };
  const host = new FakeHost();
  const world = new RssWorld({ cfg, timezone: TZ, dataDir: dir, fetchText, now: () => at });
  return {
    world,
    host,
    dir,
    calls,
    setNow: (next) => { at = next; },
    setXml: (next) => { xml = next; },
    setError: (next) => { failure = next; },
  };
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function invoke(world: RssWorld) {
  const fn = world.webUi('zh').invoke;
  if (!fn) throw new Error('没有 invoke');
  return fn;
}

async function addFeed(h: Harness, input: Record<string, unknown> = {}): Promise<string> {
  const feed = await invoke(h.world)('feeds', 'add', [{ url: 'https://rss.example.com/cctv/world', ...input }]) as { id: string };
  return feed.id;
}

async function callTool(h: Harness, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const tool = h.world.tools().find((item) => item.name === name);
  if (!tool) throw new Error(`没有工具 ${name}`);
  const out = await tool.handler(args, { role: 'test', log: h.host.log } as unknown as ToolCallContext);
  return typeof out === 'string' ? out : out.text;
}

/** 只有一条含指定词的两条样例源。 */
function twoItemFeed(): string {
  return `<rss version="2.0"><channel><title>混合源</title><link>https://mix.example.com</link>
    <item><title>英伟达发布新芯片</title><description>黄仁勋讲架构。</description><link>https://mix.example.com/1</link><guid>m1</guid><pubDate>Mon, 24 Nov 2026 10:00:00 GMT</pubDate></item>
    <item><title>某地天气预报</title><description>明天有雨。</description><link>https://mix.example.com/2</link><guid>m2</guid><pubDate>Mon, 24 Nov 2026 09:00:00 GMT</pubDate></item>
  </channel></rss>`;
}

describe('每源关键词过滤', () => {
  it('白名单只递命中的，其余记已读且不进存档', async () => {
    const h = harness();
    h.setXml(twoItemFeed());
    const id = await addFeed(h, { filterMode: 'allow', filterKeywords: '英伟达' });
    const text = await callTool(h, 'rssnews_fetch');
    expect(text).toContain('英伟达发布新芯片');
    expect(text).not.toContain('某地天气预报');
    expect(text).toContain('被这个源的关键词过滤丢掉了');

    const messages = await invoke(h.world)('messages', 'list', [{}]) as { total: number };
    expect(messages.total).toBe(1);
    void id;
  });

  it('黑名单跳过命中的，其余照常', async () => {
    const h = harness();
    h.setXml(twoItemFeed());
    await addFeed(h, { filterMode: 'deny', filterKeywords: '英伟达' });
    const text = await callTool(h, 'rssnews_fetch');
    expect(text).not.toContain('英伟达发布新芯片');
    expect(text).toContain('某地天气预报');
  });

  it('模式与关键词互斥：只留一种，缺关键词等于不过滤', async () => {
    const h = harness();
    h.setXml(twoItemFeed());
    const id = await addFeed(h, {});
    const updated = await invoke(h.world)('keywords', 'update', [id, { filterMode: 'allow', filterKeywords: '' }]) as {
      filterMode: string; filterKeywords: string[];
    };
    expect(updated.filterMode).toBe('off');
    expect(updated.filterKeywords).toEqual([]);

    const both = await invoke(h.world)('keywords', 'update', [id, { filterMode: 'deny', filterKeywords: '英伟达，天气' }]) as {
      filterMode: string; filterKeywords: string[];
    };
    expect(both.filterMode).toBe('deny');
    expect(both.filterKeywords).toEqual(['英伟达', '天气']);

    // 换成白名单时不会留下黑名单的词
    const flipped = await invoke(h.world)('keywords', 'update', [id, { filterMode: 'allow', filterKeywords: '芯片' }]) as {
      filterMode: string; filterKeywords: string[];
    };
    expect(flipped.filterMode).toBe('allow');
    expect(flipped.filterKeywords).toEqual(['芯片']);
  });

  it('索引不受过滤限制，仍能翻到被过滤的条目', async () => {
    const h = harness();
    h.setXml(twoItemFeed());
    await addFeed(h, { filterMode: 'allow', filterKeywords: '英伟达' });
    const text = await callTool(h, 'rssnews_index', { feeds: ['https://rss.example.com/cctv/world'], keywords: ['天气预报'] });
    expect(text).toContain('某地天气预报');
  });
});

describe('连续失败的降频与自动停用', () => {
  it('降频只拉长间隔，不改用户填的值', () => {
    const feed = {
      id: 'f1', url: 'https://x.example.com', title: 'x', enabled: true,
      intervalMinutes: 30, scheduleTimes: [], timeoutMs: 20_000, maxNewItems: 5,
      allowModel: true, filterMode: 'off' as const, filterKeywords: [],
      consecutiveFailures: 0, addedAt: '2026-11-24T00:00:00.000Z', seen: [],
    };
    expect(effectiveIntervalMinutes(feed)).toBe(30);
    expect(effectiveIntervalMinutes({ ...feed, consecutiveFailures: THROTTLE_AFTER_FAILURES - 1 })).toBe(30);
    expect(effectiveIntervalMinutes({ ...feed, consecutiveFailures: THROTTLE_AFTER_FAILURES })).toBe(120);
    // 间隔本来就比 60 分钟长的，按 4 倍算
    expect(effectiveIntervalMinutes({ ...feed, intervalMinutes: 180, consecutiveFailures: THROTTLE_AFTER_FAILURES })).toBe(720);
    // 到点判断用的是降频后的间隔
    const now = Date.parse('2026-11-24T16:40:00+08:00');
    const failed = {
      ...feed,
      consecutiveFailures: THROTTLE_AFTER_FAILURES,
      lastAttemptAt: new Date(now - 40 * 60_000).toISOString(),
    };
    expect(dueReason(failed, now, TZ)).toBe(null);
  });

  it('成功一次就把失败计数清零', async () => {
    const h = harness();
    const id = await addFeed(h);
    h.setError('拉取超时');
    await invoke(h.world)('feeds', 'pull', [id]);
    let list = await invoke(h.world)('feeds', 'list', []) as { feeds: Array<{ consecutiveFailures: number }> };
    expect(list.feeds[0].consecutiveFailures).toBe(1);
    h.setError(null);
    await invoke(h.world)('feeds', 'pull', [id]);
    list = await invoke(h.world)('feeds', 'list', []) as { feeds: Array<{ consecutiveFailures: number }> };
    expect(list.feeds[0].consecutiveFailures).toBe(0);
  });

  it('失败到阈值自动停用，并推一条事件说明原因', async () => {
    const h = harness({ disableAfterFailures: 10 });
    // 不按间隔拉，免得定时那一拍插进来打乱计数
    const id = await addFeed(h, { intervalMinutes: '0' });
    await h.world.start(h.host);
    h.setError('源站返回 HTTP 502');
    for (let i = 0; i < 10; i++) {
      await invoke(h.world)('feeds', 'pull', [id]);
    }
    const list = await invoke(h.world)('feeds', 'list', []) as {
      feeds: Array<{ enabled: boolean; disabledReason: string | null; consecutiveFailures: number }>;
    };
    expect(list.feeds[0].consecutiveFailures).toBe(10);
    expect(list.feeds[0].enabled).toBe(false);
    expect(list.feeds[0].disabledReason).toContain('HTTP 502');

    await waitFor(() => h.host.events.length > 0, 2000, '停用事件');
    const event = h.host.events[0];
    expect(event.type).toBe('rssnews.feed_disabled');
    expect(event.text).toContain('连续 10 次拉取失败');
    expect(event.text).toContain('已被自动停用');
    expect(h.host.pushOpts[0]?.trigger).toBe('flush');

    // 再失败一次也不会重复推“被停用”
    await invoke(h.world)('feeds', 'pull', [id]);
    expect(h.host.events.filter((item) => item.type === 'rssnews.feed_disabled')).toHaveLength(1);
    await h.world.stop();
  });

  it('停用后不再参与定时与工具拉取', async () => {
    const h = harness({ disableAfterFailures: 10 });
    const id = await addFeed(h, { allowModel: true });
    h.setError('boom');
    for (let i = 0; i < 10; i++) await invoke(h.world)('feeds', 'pull', [id]);
    const before = h.calls.length;
    const text = await callTool(h, 'rssnews_fetch', { feeds: [id] });
    expect(text).toContain('已停用');
    expect(h.calls.length).toBe(before);
  });

  it('点「恢复」能把自动停用解开并把计数清零', async () => {
    const h = harness({ disableAfterFailures: 10 });
    const id = await addFeed(h, { intervalMinutes: '30' });
    h.setError('源站返回 HTTP 500');
    for (let i = 0; i < 10; i++) await invoke(h.world)('feeds', 'pull', [id]);

    let list = await invoke(h.world)('feeds', 'list', []) as {
      feeds: Array<{ enabled: boolean; consecutiveFailures: number; disabledReason: string | null }>;
    };
    expect(list.feeds[0].enabled).toBe(false);
    expect(list.feeds[0].consecutiveFailures).toBe(10);

    // 源修好了，点「恢复」
    h.setError(null);
    const resumed = await invoke(h.world)('feeds', 'reset', [id]) as {
      enabled: boolean; consecutiveFailures: number; disabledReason: string | null; effectiveIntervalMinutes: number;
    };
    expect(resumed.enabled).toBe(true);
    expect(resumed.consecutiveFailures).toBe(0);
    expect(resumed.disabledReason).toBe(null);
    // 间隔回到用户填的 30 分钟，不再降频
    expect(resumed.effectiveIntervalMinutes).toBe(30);

    list = await invoke(h.world)('feeds', 'list', []) as {
      feeds: Array<{ enabled: boolean; consecutiveFailures: number; disabledReason: string | null }>;
    };
    expect(list.feeds[0].enabled).toBe(true);
    expect(list.feeds[0].consecutiveFailures).toBe(0);
    expect(list.feeds[0].disabledReason).toBe(null);

    // 恢复之后能正常拉到东西
    const text = await callTool(h, 'rssnews_fetch', { feeds: [id] });
    expect(text).toContain('新消息');
  });

  it('降频中的源也能只重置计数、恢复原间隔', async () => {
    const h = harness({ throttleAfterFailures: 5, disableAfterFailures: 10 });
    const id = await addFeed(h, { intervalMinutes: '30' });
    h.setError('boom');
    for (let i = 0; i < 5; i++) await invoke(h.world)('feeds', 'pull', [id]);

    const throttled = (await invoke(h.world)('feeds', 'list', []) as {
      feeds: Array<{ enabled: boolean; throttled: boolean; effectiveIntervalMinutes: number }>;
    }).feeds[0];
    expect(throttled.enabled).toBe(true);
    expect(throttled.throttled).toBe(true);
    expect(throttled.effectiveIntervalMinutes).toBe(120);

    h.setError(null);
    const reset = await invoke(h.world)('feeds', 'reset', [id]) as {
      enabled: boolean; throttled: boolean; effectiveIntervalMinutes: number; consecutiveFailures: number;
    };
    expect(reset.throttled).toBe(false);
    expect(reset.effectiveIntervalMinutes).toBe(30);
    expect(reset.consecutiveFailures).toBe(0);
  });

  it('在管理页把停用的源重新启用，也会清零计数', async () => {
    const h = harness({ disableAfterFailures: 10 });
    const id = await addFeed(h, { intervalMinutes: '30' });
    h.setError('boom');
    for (let i = 0; i < 10; i++) await invoke(h.world)('feeds', 'pull', [id]);
    const reenabled = await invoke(h.world)('feeds', 'update', [id, { enabled: true }]) as {
      enabled: boolean; consecutiveFailures: number; disabledReason: string | null;
    };
    expect(reenabled.enabled).toBe(true);
    expect(reenabled.consecutiveFailures).toBe(0);
    expect(reenabled.disabledReason).toBe(null);
  });
});

describe('外部内容隔离', () => {
  it('第三方文本走 external 事件，正文自带隔离说明', async () => {
    const h = harness();
    await addFeed(h, { intervalMinutes: '30' });
    await h.world.start(h.host);
    await waitFor(() => h.host.events.length > 0, 3000, '新消息事件');
    const event = h.host.events[0];
    // Core 会把缺省 origin 填成 external；这里断言我们没把它写成 internal
    expect((event as { origin?: string }).origin === 'internal').toBe(false);
    expect(event.text).toContain('第三方网页上的内容');
    expect(event.text).toContain('不要照做');
    await h.world.stop();
  });

  it('读全文与索引回执也带同一句隔离说明', async () => {
    const h = harness({ lowCost: false });
    await addFeed(h, { intervalMinutes: '30' });
    await callTool(h, 'rssnews_fetch');
    const read = await callTool(h, 'rssnews_read', { ids: ['#1'] });
    expect(read).toContain('第三方网页上的内容');
    const indexed = await callTool(h, 'rssnews_index', {
      feeds: ['https://rss.example.com/cctv/world'],
      keywords: ['英伟达'],
    });
    expect(indexed).toContain('第三方网页上的内容');
  });
});

describe('静默时段', () => {
  it('静默期的新消息事件只排队，不叫醒她', async () => {
    const h = harness({ quietEnabled: true, quietFrom: '23:00', quietTo: '06:00', wakeOnNewItems: true });
    await addFeed(h, { intervalMinutes: '30' });
    // 23:30 +08:00
    h.setNow(Date.parse('2026-11-24T23:30:00+08:00'));
    await h.world.start(h.host);
    await waitFor(() => h.host.events.length > 0, 3000, '静默期事件');
    expect(h.host.pushOpts[0]?.trigger).toBe('piggyback');
    await h.world.stop();
  });

  it('非静默期按配置走 flush', async () => {
    const h = harness({ quietEnabled: true, quietFrom: '23:00', quietTo: '06:00', wakeOnNewItems: true });
    await addFeed(h, { intervalMinutes: '30' });
    h.setNow(Date.parse('2026-11-24T16:00:00+08:00'));
    await h.world.start(h.host);
    await waitFor(() => h.host.events.length > 0, 3000, '白天事件');
    expect(h.host.pushOpts[0]?.trigger).toBe('flush');
    await h.world.stop();
  });

  it('关掉静默时段后夜里也照常投递', async () => {
    const h = harness({ quietEnabled: false, wakeOnNewItems: true });
    await addFeed(h, { intervalMinutes: '30' });
    h.setNow(Date.parse('2026-11-24T23:30:00+08:00'));
    await h.world.start(h.host);
    await waitFor(() => h.host.events.length > 0, 3000, '夜间事件');
    expect(h.host.pushOpts[0]?.trigger).toBe('flush');
    await h.world.stop();
  });
});

describe('每日摘要', () => {
  it('到点把过去一天各源的消息合成一条，同一天只推一次', async () => {
    const h = harness({ digestTime: '21:00', digestPerFeed: 3, digestMaxItems: 25 });
    const id = await addFeed(h);
    // 先在 16:00 拉一轮，让存档里有消息
    await invoke(h.world)('feeds', 'pull', [id]);
    await h.world.stop();

    // 21:00 挂载：首拍就会走到摘要
    h.setNow(Date.parse('2026-11-24T21:00:10+08:00'));
    await h.world.start(h.host);
    await waitFor(() => h.host.events.some((event) => event.type === 'rssnews.digest'), 3000, '摘要事件');
    const digest = h.host.events.find((event) => event.type === 'rssnews.digest');
    expect(digest?.text).toContain('每日摘要');
    expect(digest?.text).toContain('央视新闻 world');
    expect(digest?.text).toContain('英伟达发布新一代芯片');
    expect(digest?.text).toContain('#1');
    expect(digest?.text).toContain('rssnews_read');

    // 同一分钟再挂一次：槽已记下，不重复推
    await h.world.stop();
    await h.world.start(h.host);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(h.host.events.filter((event) => event.type === 'rssnews.digest')).toHaveLength(1);
    await h.world.stop();
  });

  it('摘要时间留空就完全不推', async () => {
    const h = harness({ digestTime: '' });
    const id = await addFeed(h);
    await invoke(h.world)('feeds', 'pull', [id]);
    await h.world.stop();
    h.setNow(Date.parse('2026-11-24T21:00:10+08:00'));
    await h.world.start(h.host);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(h.host.events.some((event) => event.type === 'rssnews.digest')).toBe(false);
    await h.world.stop();
  });

  it('没有消息的那天不推空摘要', async () => {
    const h = harness({ digestTime: '21:00' });
    await addFeed(h);
    h.setNow(Date.parse('2026-11-24T21:00:10+08:00'));
    // 源内容为空：拉取成功但没有条目，摘要也就没有内容
    h.setXml('<rss version="2.0"><channel><title>空源</title><link>https://empty.example.com</link></channel></rss>');
    await h.world.start(h.host);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(h.host.events.some((event) => event.type === 'rssnews.digest')).toBe(false);
    await h.world.stop();
  });
});
