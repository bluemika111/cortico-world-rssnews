/**
 * 每个源自己的关键词过滤：白名单只留命中的，黑名单丢掉命中的。
 * 只影响「递给她」的路径（定时事件与 rssnews_fetch）；`rssnews_index` 是她主动去翻，不受限制。
 */
import { oneLine } from './text.ts';
import type { FeedFilterMode, FeedRecord } from './types.ts';

export const FILTER_MODES: readonly FeedFilterMode[] = ['off', 'allow', 'deny'];

/** 关键词清洗：逗号/分号/换行都能分，去空白、去重、忽略大小写。 */
export function parseFilterKeywords(raw: unknown): string[] {
  const parts: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) parts.push(String(item ?? ''));
  } else if (typeof raw === 'string') {
    parts.push(...raw.split(/[,，;；\n]+/));
  } else if (raw !== undefined && raw !== null) {
    parts.push(String(raw));
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const word = part.trim();
    if (!word) continue;
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
}

/** 模式与关键词必须配套：没有关键词等于不过滤。 */
export function normalizeFilter(mode: unknown, keywords: readonly string[]): { filterMode: FeedFilterMode; filterKeywords: string[] } {
  const wanted = FILTER_MODES.includes(mode as FeedFilterMode) ? (mode as FeedFilterMode) : 'off';
  if (wanted === 'off' || !keywords.length) return { filterMode: 'off', filterKeywords: [] };
  return { filterMode: wanted, filterKeywords: [...keywords] };
}

/** 这条能不能递给她。 */
export function passesFilter(
  feed: Pick<FeedRecord, 'filterMode' | 'filterKeywords'>,
  entry: { title: string; summary: string; body: string },
): boolean {
  if (feed.filterMode === 'off' || !feed.filterKeywords.length) return true;
  const haystack = `${entry.title}\n${oneLine(entry.summary)}\n${entry.body}`.toLowerCase();
  const hit = feed.filterKeywords.some((keyword) => haystack.includes(keyword.toLowerCase()));
  return feed.filterMode === 'deny' ? !hit : hit;
}

/** 面板里显示成一句话。 */
export function describeFilter(feed: Pick<FeedRecord, 'filterMode' | 'filterKeywords'>): string {
  if (feed.filterMode === 'off' || !feed.filterKeywords.length) return '不过滤';
  const words = feed.filterKeywords.join('、');
  return feed.filterMode === 'allow' ? `只要含 ${words}` : `跳过含 ${words}`;
}
