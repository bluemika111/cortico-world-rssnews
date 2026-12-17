import type { ConfigGroup } from 'cortico/core/types.ts';

/** config.json 的 worlds.rss 段；键扁平，WebUI 的配置接口写不了对象。 */
export interface RssConfigSection {
  enabled: boolean;
  /** 低消耗模式：只递编号、来源、时间、标题，正文用 rssnews_read 按编号去读。 */
  lowCost: boolean;
  /** 新消息到达时叫醒她（true）还是只排队等她下次活动（false）。 */
  wakeOnNewItems: boolean;
  /** 递给模型的正文最多多少字；0 表示只给标题与时间。 */
  maxBodyChars: number;
  /** 新加订阅源时的默认拉取间隔（分钟）。 */
  defaultIntervalMinutes: number;
  /** 新加订阅源时的默认超时（毫秒）。 */
  defaultTimeoutMs: number;
  /** 新加订阅源时一次最多递几条新消息。 */
  defaultMaxNewItems: number;
  /** 新加订阅源时默认允不允许模型主动拉取。 */
  defaultAllowModel: boolean;
  /** 消息存档最多留多少条。 */
  archiveLimit: number;
  /** 索引工具每个源最多翻多少条。 */
  indexFetchLimit: number;
  /** 索引工具每页给几条。 */
  indexPageSize: number;
  /** 每天到这个时刻给一次摘要；空串表示不摘要。 */
  digestTime: string;
  /** 摘要里每个源最多列几条。 */
  digestPerFeed: number;
  /** 摘要总共最多列几条。 */
  digestMaxItems: number;
  /** 静默时段开关：这段时间里抓到的新消息只排队，不叫醒她。 */
  quietEnabled: boolean;
  /** 静默开始时刻，`HH:MM`。 */
  quietFrom: string;
  /** 静默结束时刻，`HH:MM`。 */
  quietTo: string;
  /** 连续失败到几次开始降频。 */
  throttleAfterFailures: number;
  /** 连续失败到几次自动停用并告诉她。 */
  disableAfterFailures: number;
}

export const RSS_DEFAULTS: RssConfigSection = {
  enabled: false,
  lowCost: true,
  wakeOnNewItems: false,
  maxBodyChars: 1200,
  defaultIntervalMinutes: 30,
  defaultTimeoutMs: 20_000,
  defaultMaxNewItems: 5,
  defaultAllowModel: true,
  archiveLimit: 500,
  indexFetchLimit: 50,
  indexPageSize: 5,
  digestTime: '21:00',
  digestPerFeed: 5,
  digestMaxItems: 25,
  quietEnabled: true,
  quietFrom: '23:00',
  quietTo: '06:00',
  throttleAfterFailures: 5,
  disableAfterFailures: 10,
};

export function rssConfigGroup(): ConfigGroup {
  return {
    id: 'world:rssnews',
    owner: 'world:rssnews',
    schema: {
      type: 'object',
      title: 'RSS / Atom 订阅',
      properties: {
        'worlds.rssnews.lowCost': {
          type: 'boolean',
          title: '低消耗模式',
          description: '开着时，事件与工具回执只给编号、来源、时间、标题，不附正文；她自己用 rssnews_read 按编号读全文。省上下文，代价是多一次工具调用。',
          'x-hot': true,
        },
        'worlds.rssnews.wakeOnNewItems': {
          type: 'boolean',
          title: '新消息叫醒她',
          description: '开着时一抓到新消息就叫醒她；关着时只排队，等她下次活动一并知道。',
          'x-hot': true,
        },
        'worlds.rssnews.maxBodyChars': {
          type: 'integer',
          title: '递给模型的正文长度',
          description: '事件与 rssnews_fetch / rssnews_index 回执里每条正文最多带多少字（0 表示只给标题与时间）。rssnews_read 读全文不受这条限制，界面里的消息也不受。',
          minimum: 0,
          maximum: 4000,
          'x-hot': true,
        },
        'worlds.rssnews.defaultIntervalMinutes': {
          type: 'integer',
          title: '新订阅源的默认间隔（分钟）',
          description: '只在添加订阅源时当默认值；每个源自己的间隔在「Rss/Atom 管理」里改。0 表示不按间隔拉。',
          minimum: 0,
          maximum: 1440,
          'x-hot': true,
        },
        'worlds.rssnews.defaultTimeoutMs': {
          type: 'integer',
          title: '新订阅源的默认超时（毫秒）',
          description: '默认 20000。源慢的时候可以调大，单源上限 300000。',
          minimum: 1000,
          maximum: 300_000,
          'x-hot': true,
        },
        'worlds.rssnews.defaultMaxNewItems': {
          type: 'integer',
          title: '新订阅源的默认推送条数',
          description: '一次最多递几条新消息，默认 5。',
          minimum: 1,
          maximum: 50,
          'x-hot': true,
        },
        'worlds.rssnews.digestTime': {
          type: 'string',
          title: '每日摘要时间',
          description: '每天到这个时刻，把过去 24 小时各源的新消息合成一条摘要事件递给她；留空表示不摘要。',
          'x-hot': true,
        },
        'worlds.rssnews.digestPerFeed': {
          type: 'integer',
          title: '摘要里每个源几条',
          description: '摘要按源分组，每个源最多列这么多条（编号 + 标题），默认 5。',
          minimum: 1,
          maximum: 20,
          'x-hot': true,
        },
        'worlds.rssnews.digestMaxItems': {
          type: 'integer',
          title: '摘要总条数上限',
          description: '一次摘要最多列几条，默认 25；超出的按时间丢老的。',
          minimum: 5,
          maximum: 100,
          'x-hot': true,
        },
        'worlds.rssnews.quietEnabled': {
          type: 'boolean',
          title: '静默时段',
          description: '开着时，这段时间里抓到的新消息只排队，不叫醒她；消息照常进存档，摘要也会带上。',
          'x-hot': true,
        },
        'worlds.rssnews.quietFrom': {
          type: 'string',
          title: '静默开始',
          description: 'HH:MM，默认 23:00。可以跨午夜。',
          'x-hot': true,
        },
        'worlds.rssnews.quietTo': {
          type: 'string',
          title: '静默结束',
          description: 'HH:MM，默认 06:00。',
          'x-hot': true,
        },
        'worlds.rssnews.throttleAfterFailures': {
          type: 'integer',
          title: '连续失败几次开始降频',
          description: '到这么多连续失败后，拉取间隔拉长到 4 倍（不少于 60 分钟），默认 5。',
          minimum: 1,
          maximum: 50,
          'x-hot': true,
        },
        'worlds.rssnews.disableAfterFailures': {
          type: 'integer',
          title: '连续失败几次自动停用',
          description: '到这么多连续失败就停用这个源，并推一条事件告诉她原因，默认 10。改好地址后在管理页重新启用即可。',
          minimum: 2,
          maximum: 100,
          'x-hot': true,
        },
        'worlds.rssnews.defaultAllowModel': {
          type: 'boolean',
          title: '新订阅源默认允许模型拉取',
          description: '关掉后新加的源默认不允许模型主动拉取，需要在管理页里逐个打开。',
          'x-hot': true,
        },
        'worlds.rssnews.archiveLimit': {
          type: 'integer',
          title: '消息存档上限',
          description: '消息页签保留多少条；超出时丢最老的。',
          minimum: 50,
          maximum: 5000,
          'x-hot': true,
        },
      },
    },
  };
}
