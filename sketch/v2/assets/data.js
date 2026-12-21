/* ExoRoute v2 sketch — deterministic mock dataset and localStorage store.
   Shared by every page so changes made on one screen are visible on the next. */
(function () {
  'use strict';

  var STORAGE_KEY = 'exoroute-v2-state-v1';
  var MIN = 60000, HOUR = 3600000, DAY = 86400000;
  var NOW = Date.now();

  /* ── Seeded PRNG so request logs and charts stay stable across reloads ── */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(rng, list) { return list[Math.floor(rng() * list.length)]; }
  function weightedPick(rng, items, weightOf) {
    var total = 0, i;
    for (i = 0; i < items.length; i++) total += weightOf(items[i]);
    var roll = rng() * total;
    for (i = 0; i < items.length; i++) {
      roll -= weightOf(items[i]);
      if (roll <= 0) return items[i];
    }
    return items[items.length - 1];
  }
  function hex(rng, len) {
    var out = '';
    for (var i = 0; i < len; i++) out += Math.floor(rng() * 16).toString(16);
    return out;
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  /* ── Seed builders ────────────────────────────────────────────────────── */
  function mkModel(id, context, inputPrice, outputPrice, opts) {
    opts = opts || {};
    return {
      id: id,
      context: context,
      inputPrice: inputPrice,
      outputPrice: outputPrice,
      enabled: opts.enabled !== false,
      vision: !!opts.vision,
      reasoning: !!opts.reasoning,
      addedAt: NOW - (opts.ageDays || 40) * DAY
    };
  }
  function mkQuota(label, usedPercent, resetMin, used, limit) {
    return { label: label, usedPercent: usedPercent, resetAt: NOW + resetMin * MIN, used: used, limit: limit };
  }
  function mkLocal(r24, t24, c24, r7, t7, c7, r30, t30, c30) {
    return {
      '24 giờ': { requests: r24, tokens: t24, costUsd: c24 },
      '7 ngày': { requests: r7, tokens: t7, costUsd: c7 },
      '30 ngày': { requests: r30, tokens: t30, costUsd: c30 }
    };
  }
  function mkKey(id, name, prefix, status, weight, opts) {
    opts = opts || {};
    return {
      id: id,
      name: name,
      prefix: prefix,
      secret: prefix + '-demo-' + id,
      status: status,
      weight: weight,
      enabled: opts.enabled !== false,
      requests: opts.requests || 0,
      tokens: opts.tokens || 0,
      lastUsedAt: opts.lastUsedMin == null ? null : NOW - opts.lastUsedMin * MIN,
      checkedAt: opts.checkedMin == null ? null : NOW - opts.checkedMin * MIN,
      quotas: opts.quotas || [],
      local: opts.local || null
    };
  }
  function mkW(c, u) { return mkQuota('5 giờ', Math.round(c), 60 + Math.round(u), Math.round(c * 5), 500); }

  function createSeed() {
    var providers = [
      {
        id: 'solar', name: 'Solar Labs', category: 'frontier', protocol: 'openai',
        baseUrl: 'https://api.solar-labs.example/v1', status: 'active', priority: 1,
        region: 'us-east', proxyGroupId: 'p_res', keyStrategy: 'weighted',
        timeoutMs: 30000, retries: 2, notes: 'Nhà cung cấp chính cho model solar-mini-4-5.',
        createdAt: NOW - 96 * DAY, updatedAt: NOW - 2 * DAY,
        customHeaders: [{ name: 'X-Title', value: 'ExoRoute' }],
        metrics: { requests: 7965, tokens: 48200000, latency: 386, errorRate: 0.3, uptime: 99.93 },
        quota: { plan: 'Team' },
        keys: [
          mkKey('k_solar_1', 'Khóa chính', 'sk-solar-a1b2', 'ok', 70, {
            requests: 6920, tokens: 42100000, lastUsedMin: 2, checkedMin: 3,
            quotas: [mkQuota('5 giờ', 72, 135, 360, 500), mkQuota('7 ngày', 41, 2880, 2870, 7000), mkQuota('Tháng', 38, 12000, 11400, 30000)],
            local: mkLocal(6420, 41.8e6, 38.2, 38420, 248e6, 226.4, 142300, 942e6, 860.1)
          }),
          mkKey('k_solar_2', 'Khóa dự phòng', 'sk-solar-c3d4', 'ok', 30, {
            requests: 1845, tokens: 6100000, lastUsedMin: 14, checkedMin: 3,
            quotas: [mkQuota('5 giờ', 18, 210, 90, 500), mkQuota('7 ngày', 12, 4200, 840, 7000)],
            local: mkLocal(1540, 9.6e6, 8.1, 9120, 57.2e6, 48.3, 32400, 214e6, 182.7)
          })
        ],
        models: [
          mkModel('solar-mini-4-5', 128000, 0.15, 0.60, { vision: true, ageDays: 64 }),
          mkModel('solar-pro-3', 256000, 1.25, 5.00, { vision: true, reasoning: true, ageDays: 88 }),
          mkModel('solar-lite-2', 64000, 0.06, 0.24, { enabled: false, ageDays: 140 })
        ]
      },
      {
        id: 'subq', name: 'SubQ', category: 'frontier', protocol: 'anthropic',
        baseUrl: 'https://api.subq.example/v1', status: 'active', priority: 2,
        region: 'eu-west', proxyGroupId: null, keyStrategy: 'failover',
        timeoutMs: 45000, retries: 2, notes: 'Mạnh về lập trình và suy luận dài.',
        createdAt: NOW - 88 * DAY, updatedAt: NOW - 1 * DAY,
        customHeaders: [],
        metrics: { requests: 2698, tokens: 18700000, latency: 452, errorRate: 0.5, uptime: 99.82 },
        quota: { plan: 'Pro' },
        keys: [
          mkKey('k_subq_1', 'Khóa chính', 'sk-subq-7e8f', 'ok', 100, {
            requests: 2698, tokens: 18700000, lastUsedMin: 3, checkedMin: 4,
            quotas: [mkQuota('5 giờ', 88, 42, 440, 500), mkQuota('7 ngày', 54, 2880, 3780, 7000), mkQuota('Tháng', 31, 12000, 9300, 30000)],
            local: mkLocal(2380, 16.4e6, 42.6, 14210, 96.8e6, 251.4, 52100, 342e6, 903.2)
          }),
          mkKey('k_subq_2', 'Khóa chờ kích hoạt', 'sk-subq-9a0b', 'untested', 0, {
            requests: 0, tokens: 0, lastUsedMin: null, checkedMin: null,
            quotas: [], local: mkLocal(0, 0, 0, 0, 0, 0, 0, 0, 0)
          })
        ],
        models: [
          mkModel('subq/subq-savant-1.4', 200000, 0.80, 3.20, { reasoning: true, ageDays: 30 }),
          mkModel('subq/subq-coder-2', 200000, 0.60, 2.40, { reasoning: true, ageDays: 52 })
        ]
      },
      {
        id: 'muse', name: 'Muse AI', category: 'frontier', protocol: 'openai',
        baseUrl: 'https://api.muse.example/v1', status: 'degraded', priority: 2,
        region: 'us-west', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 40000, retries: 1, notes: 'Đang suy giảm: tỷ lệ lỗi 5xx tăng trong 40 phút qua.',
        createdAt: NOW - 71 * DAY, updatedAt: NOW - 40 * MIN,
        customHeaders: [],
        metrics: { requests: 1542, tokens: 10100000, latency: 688, errorRate: 4.8, uptime: 98.6 },
        quota: { plan: 'Starter' },
        keys: [
          mkKey('k_muse_1', 'Khóa chính', 'sk-muse-21c3', 'ok', 60, {
            requests: 1020, tokens: 6800000, lastUsedMin: 5, checkedMin: 2,
            quotas: [mkQuota('5 giờ', 96, 18, 480, 500), mkQuota('7 ngày', 82, 2100, 5740, 7000)],
            local: mkLocal(960, 6.4e6, 22.4, 5120, 34.1e6, 119.4, 18900, 126e6, 441.0)
          }),
          mkKey('k_muse_2', 'Khóa phụ', 'sk-muse-44d5', 'ok', 40, {
            requests: 522, tokens: 3300000, lastUsedMin: 22, checkedMin: 2,
            quotas: [mkQuota('5 giờ', 61, 88, 305, 500), mkQuota('7 ngày', 47, 2800, 3290, 7000)],
            local: mkLocal(410, 2.8e6, 9.8, 2140, 14.2e6, 49.7, 8100, 54e6, 189.0)
          })
        ],
        models: [
          mkModel('muse-ember-1.1', 200000, 0.90, 3.60, { vision: true, ageDays: 26 }),
          mkModel('muse-ember-pro', 200000, 1.80, 7.20, { vision: true, reasoning: true, enabled: false, ageDays: 60 })
        ]
      },
      {
        id: 'qwen', name: 'Qwen Cloud', category: 'fast', protocol: 'openai',
        baseUrl: 'https://dashscope.example/compatible-mode/v1', status: 'active', priority: 3,
        region: 'ap-southeast', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 20000, retries: 2, notes: 'Chi phí thấp, độ trễ tốt cho tác vụ ngắn.',
        createdAt: NOW - 104 * DAY, updatedAt: NOW - 6 * DAY,
        customHeaders: [],
        metrics: { requests: 642, tokens: 7200000, latency: 198, errorRate: 0.2, uptime: 99.96 },
        quota: { plan: 'Plus' },
        keys: [
          mkKey('k_qwen_1', 'Khóa chính', 'sk-qwen-8f1a', 'ok', 100, {
            requests: 642, tokens: 7200000, lastUsedMin: 4, checkedMin: 5,
            quotas: [mkQuota('5 giờ', 34, 240, 170, 500), mkQuota('7 ngày', 26, 5200, 1820, 7000)],
            local: mkLocal(590, 6.6e6, 2.9, 3210, 36.4e6, 16.2, 12400, 141e6, 62.8)
          })
        ],
        models: [
          mkModel('qwen4-35b-a3b', 131072, 0.10, 0.35, { ageDays: 22 }),
          mkModel('qwen4-72b', 131072, 0.35, 1.10, { reasoning: true, ageDays: 45 })
        ]
      },
      {
        id: 'fireworks', name: 'Fireworks', category: 'fast', protocol: 'openai',
        baseUrl: 'https://api.fireworks.example/inference/v1', status: 'active', priority: 4,
        region: 'us-east', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 30000, retries: 2, notes: '', createdAt: NOW - 92 * DAY, updatedAt: NOW - 9 * DAY,
        customHeaders: [],
        metrics: { requests: 318, tokens: 2900000, latency: 310, errorRate: 0.4, uptime: 99.9 },
        keys: [
          mkKey('k_fw_1', 'Khóa chính', 'fw-3c9d', 'ok', 100, { requests: 318, tokens: 2900000, lastUsedMin: 26, checkedMin: 12 })
        ],
        models: [
          mkModel('fireworks/llama-4-70b', 131072, 0.20, 0.70, { ageDays: 70 }),
          mkModel('fireworks/qwen3-235b', 131072, 0.22, 0.88, { reasoning: true, ageDays: 58 })
        ]
      },
      {
        id: 'groq', name: 'Groq', category: 'fast', protocol: 'openai',
        baseUrl: 'https://api.groq.example/openai/v1', status: 'active', priority: 4,
        region: 'us-central', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 15000, retries: 2, notes: 'Suy luận rất nhanh.', createdAt: NOW - 120 * DAY, updatedAt: NOW - 15 * DAY,
        customHeaders: [],
        metrics: { requests: 214, tokens: 1600000, latency: 145, errorRate: 0.9, uptime: 99.7 },
        keys: [
          mkKey('k_groq_1', 'Khóa chính', 'gsk-5e6f', 'ok', 100, { requests: 214, tokens: 1600000, lastUsedMin: 38, checkedMin: 10 })
        ],
        models: [
          mkModel('groq/llama-4-scout', 131072, 0.11, 0.34, { vision: true, ageDays: 75 }),
          mkModel('groq/kimi-k2', 131072, 0.30, 1.20, { ageDays: 40 })
        ]
      },
      {
        id: 'cerebras', name: 'Cerebras', category: 'fast', protocol: 'openai',
        baseUrl: 'https://api.cerebras.example/v1', status: 'active', priority: 5,
        region: 'us-east', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 15000, retries: 1, notes: '', createdAt: NOW - 80 * DAY, updatedAt: NOW - 11 * DAY,
        customHeaders: [],
        metrics: { requests: 156, tokens: 1200000, latency: 130, errorRate: 0.6, uptime: 99.8 },
        keys: [
          mkKey('k_cb_1', 'Khóa chính', 'csk-7b8c', 'ok', 100, { requests: 156, tokens: 1200000, lastUsedMin: 52, checkedMin: 8 })
        ],
        models: [
          mkModel('cerebras/qwen4-coder', 131072, 0.18, 0.72, { reasoning: true, ageDays: 35 })
        ]
      },
      {
        id: 'openai', name: 'OpenAI', category: 'frontier', protocol: 'openai',
        baseUrl: 'https://api.openai.example/v1', status: 'active', priority: 2,
        region: 'us-east', proxyGroupId: 'p_res', keyStrategy: 'failover',
        timeoutMs: 60000, retries: 2, notes: 'Đi qua nhóm proxy dân cư.', createdAt: NOW - 150 * DAY, updatedAt: NOW - 3 * DAY,
        customHeaders: [{ name: 'X-Organization', value: 'org-exoroute' }],
        metrics: { requests: 128, tokens: 2100000, latency: 520, errorRate: 0.8, uptime: 99.75 },
        keys: [
          mkKey('k_openai_1', 'Khóa chính', 'sk-proj-4d5e', 'ok', 100, { requests: 128, tokens: 2100000, lastUsedMin: 46, checkedMin: 18 }),
          mkKey('k_openai_2', 'Khóa dự phòng', 'sk-proj-6f7a', 'untested', 0, { lastUsedMin: null, checkedMin: null })
        ],
        models: [
          mkModel('gpt-5.2-mini', 200000, 0.25, 2.00, { vision: true, ageDays: 20 }),
          mkModel('gpt-5.2', 400000, 1.25, 10.00, { vision: true, reasoning: true, ageDays: 34 })
        ]
      },
      {
        id: 'anthropic', name: 'Anthropic', category: 'frontier', protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.example/v1', status: 'active', priority: 2,
        region: 'us-east', proxyGroupId: 'p_dc', keyStrategy: 'round_robin',
        timeoutMs: 60000, retries: 2, notes: 'Hỗ trợ Messages API gốc.', createdAt: NOW - 140 * DAY, updatedAt: NOW - 5 * DAY,
        customHeaders: [],
        metrics: { requests: 96, tokens: 2500000, latency: 610, errorRate: 0.5, uptime: 99.85 },
        keys: [
          mkKey('k_anthropic_1', 'Khóa chính', 'sk-ant-api03-8c9d', 'ok', 100, { requests: 96, tokens: 2500000, lastUsedMin: 61, checkedMin: 20 })
        ],
        models: [
          mkModel('claude-sonnet-4.8', 200000, 3.00, 15.00, { vision: true, reasoning: true, ageDays: 18 }),
          mkModel('claude-opus-4.6', 200000, 5.00, 25.00, { vision: true, reasoning: true, ageDays: 48 })
        ]
      },
      {
        id: 'gemini', name: 'Google Gemini', category: 'frontier', protocol: 'openai',
        baseUrl: 'https://generativelanguage.example/v1beta/openai', status: 'active', priority: 3,
        region: 'global', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 45000, retries: 2, notes: '', createdAt: NOW - 110 * DAY, updatedAt: NOW - 7 * DAY,
        customHeaders: [],
        metrics: { requests: 142, tokens: 2600000, latency: 480, errorRate: 0.7, uptime: 99.8 },
        keys: [
          mkKey('k_gemini_1', 'Khóa chính', 'AIza-demo-1a2b', 'ok', 100, { requests: 142, tokens: 2600000, lastUsedMin: 33, checkedMin: 6 })
        ],
        models: [
          mkModel('gemini-3-pro', 1000000, 1.25, 10.00, { vision: true, reasoning: true, ageDays: 28 }),
          mkModel('gemini-3-flash', 1000000, 0.15, 0.60, { vision: true, ageDays: 28 })
        ]
      },
      {
        id: 'deepseek', name: 'DeepSeek', category: 'frontier', protocol: 'openai',
        baseUrl: 'https://api.deepseek.example/v1', status: 'active', priority: 3,
        region: 'ap-east', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 45000, retries: 2, notes: '', createdAt: NOW - 84 * DAY, updatedAt: NOW - 4 * DAY,
        customHeaders: [],
        metrics: { requests: 118, tokens: 2100000, latency: 430, errorRate: 0.6, uptime: 99.88 },
        keys: [
          mkKey('k_ds_1', 'Khóa chính', 'sk-ds-3e4f', 'ok', 100, { requests: 118, tokens: 2100000, lastUsedMin: 44, checkedMin: 9 })
        ],
        models: [
          mkModel('deepseek-v4', 128000, 0.28, 1.10, { reasoning: true, ageDays: 16 }),
          mkModel('deepseek-v4-lite', 128000, 0.10, 0.40, { ageDays: 16 })
        ]
      },
      {
        id: 'xai', name: 'xAI Grok', category: 'frontier', protocol: 'openai',
        baseUrl: 'https://api.xai.example/v1', status: 'active', priority: 4,
        region: 'us-west', proxyGroupId: 'p_mobile', keyStrategy: 'round_robin',
        timeoutMs: 45000, retries: 1, notes: 'Đi qua pool di động.', createdAt: NOW - 66 * DAY, updatedAt: NOW - 8 * DAY,
        customHeaders: [],
        metrics: { requests: 64, tokens: 900000, latency: 560, errorRate: 1.2, uptime: 99.5 },
        keys: [
          mkKey('k_xai_1', 'Khóa chính', 'xai-2a3b', 'ok', 100, { requests: 64, tokens: 900000, lastUsedMin: 92, checkedMin: 14 })
        ],
        models: [
          mkModel('grok-5', 256000, 1.50, 6.00, { vision: true, reasoning: true, ageDays: 25 }),
          mkModel('grok-5-mini', 131072, 0.20, 0.80, { ageDays: 25 })
        ]
      },
      {
        id: 'openrouter', name: 'OpenRouter', category: 'aggregator', protocol: 'openai',
        baseUrl: 'https://openrouter.example/api/v1', status: 'active', priority: 6,
        region: 'global', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 60000, retries: 1, notes: 'Cửa dự phòng tổng hợp nhiều model.', createdAt: NOW - 58 * DAY, updatedAt: NOW - 10 * DAY,
        customHeaders: [{ name: 'HTTP-Referer', value: 'http://127.0.0.1:8686' }],
        metrics: { requests: 38, tokens: 520000, latency: 690, errorRate: 1.6, uptime: 99.2 },
        keys: [
          mkKey('k_or_1', 'Khóa chính', 'sk-or-v1-9c0d', 'ok', 100, { requests: 38, tokens: 520000, lastUsedMin: 128, checkedMin: 25 })
        ],
        models: [
          mkModel('openrouter/auto', 200000, 0.50, 2.00, { ageDays: 55 }),
          mkModel('openrouter/claude-sonnet', 200000, 3.00, 15.00, { vision: true, ageDays: 55 })
        ]
      },
      {
        id: 'minimax', name: 'MiniMax', category: 'fast', protocol: 'openai',
        baseUrl: 'https://api.minimax.example/v1', status: 'paused', priority: 9,
        region: 'ap-east', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 30000, retries: 1, notes: 'Tạm dừng để bảo trì khóa.', createdAt: NOW - 49 * DAY, updatedAt: NOW - 2 * DAY,
        customHeaders: [],
        metrics: { requests: 0, tokens: 0, latency: 0, errorRate: 0, uptime: 0 },
        keys: [
          mkKey('k_mm_1', 'Khóa chính', 'sk-mm-7d8e', 'ok', 100, { requests: 88, tokens: 760000, lastUsedMin: 3120, checkedMin: 1380, enabled: false })
        ],
        models: [
          mkModel('minimax-m2', 200000, 0.30, 1.20, { ageDays: 50 })
        ]
      },
      {
        id: 'local-ollama', name: 'Ollama cục bộ', category: 'local', protocol: 'openai',
        baseUrl: 'http://127.0.0.1:11434/v1', status: 'paused', priority: 10,
        region: 'local', proxyGroupId: null, keyStrategy: 'round_robin',
        timeoutMs: 120000, retries: 0, notes: 'Model chạy cục bộ, không cần khóa.', createdAt: NOW - 36 * DAY, updatedAt: NOW - 1 * DAY,
        customHeaders: [],
        metrics: { requests: 0, tokens: 0, latency: 0, errorRate: 0, uptime: 0 },
        keys: [],
        models: [
          mkModel('llama3.3-local', 32768, 0, 0, { ageDays: 36 }),
          mkModel('qwen3-local', 32768, 0, 0, { ageDays: 36 })
        ]
      }
    ];

    var combos = [
      {
        id: 'smart-default', name: 'smart-default',
        description: 'Định tuyến thông minh cho hầu hết tác vụ chat và hỏi đáp.',
        strategy: 'priority', enabled: true,
        targets: [
          { providerId: 'solar', model: 'solar-mini-4-5', weight: 100, priority: 1 },
          { providerId: 'subq', model: 'subq/subq-savant-1.4', weight: 100, priority: 2 },
          { providerId: 'qwen', model: 'qwen4-35b-a3b', weight: 100, priority: 3 }
        ],
        metrics: { requests: 7451, successRate: 99.4, avgLatency: 412, share: 58 },
        createdAt: NOW - 90 * DAY, updatedAt: NOW - 3 * DAY
      },
      {
        id: 'coding-fast', name: 'coding-fast',
        description: 'Ưu tiên model lập trình nhanh, chia tải theo trọng số.',
        strategy: 'weighted', enabled: true,
        targets: [
          { providerId: 'subq', model: 'subq/subq-coder-2', weight: 60, priority: 1 },
          { providerId: 'cerebras', model: 'cerebras/qwen4-coder', weight: 25, priority: 1 },
          { providerId: 'qwen', model: 'qwen4-35b-a3b', weight: 15, priority: 2 }
        ],
        metrics: { requests: 3469, successRate: 99.1, avgLatency: 288, share: 27 },
        createdAt: NOW - 62 * DAY, updatedAt: NOW - 1 * DAY
      },
      {
        id: 'vision-fallback', name: 'vision-fallback',
        description: 'Chuỗi dự phòng cho yêu cầu có hình ảnh.',
        strategy: 'priority', enabled: true,
        targets: [
          { providerId: 'muse', model: 'muse-ember-1.1', weight: 100, priority: 1 },
          { providerId: 'gemini', model: 'gemini-3-pro', weight: 100, priority: 2 },
          { providerId: 'solar', model: 'solar-pro-3', weight: 100, priority: 3 }
        ],
        metrics: { requests: 1927, successRate: 97.6, avgLatency: 684, share: 15 },
        createdAt: NOW - 55 * DAY, updatedAt: NOW - 40 * MIN
      },
      {
        id: 'cheap-chat', name: 'cheap-chat',
        description: 'Luân phiên các model chi phí thấp cho tác vụ hành chính.',
        strategy: 'round_robin', enabled: true,
        targets: [
          { providerId: 'qwen', model: 'qwen4-35b-a3b', weight: 100, priority: 1 },
          { providerId: 'groq', model: 'groq/llama-4-scout', weight: 100, priority: 1 },
          { providerId: 'solar', model: 'solar-mini-4-5', weight: 100, priority: 1 }
        ],
        metrics: { requests: 0, successRate: 100, avgLatency: 210, share: 0 },
        createdAt: NOW - 6 * DAY, updatedAt: NOW - 6 * DAY
      },
      {
        id: 'frontier-reasoning', name: 'frontier-reasoning',
        description: 'Dành cho bài toán khó cần suy luận sâu.',
        strategy: 'priority', enabled: true,
        targets: [
          { providerId: 'anthropic', model: 'claude-sonnet-4.8', weight: 100, priority: 1 },
          { providerId: 'openai', model: 'gpt-5.2-mini', weight: 100, priority: 2 },
          { providerId: 'deepseek', model: 'deepseek-v4', weight: 100, priority: 3 }
        ],
        metrics: { requests: 0, successRate: 100, avgLatency: 560, share: 0 },
        createdAt: NOW - 4 * DAY, updatedAt: NOW - 4 * DAY
      }
    ];

    var proxies = [
      {
        id: 'p_res', name: 'Proxy dân cư', enabled: true, strategy: 'priority',
        endpoints: [
          { id: 'pe_res_1', type: 'url', url: 'http://10.0.0.1:8080', label: 'Chính', username: 'exo', hasSecret: true, secret: '', enabled: true },
          { id: 'pe_res_2', type: 'url', url: 'http://10.0.0.2:8080', label: 'Dự phòng', username: '', hasSecret: false, secret: '', enabled: true },
          { id: 'pe_res_3', type: 'ref', refProxyId: 'p_dc', label: 'Nhóm DC nhanh', enabled: true }
        ],
        lastCheck: { live: 3, die: 0, at: NOW - 15 * MIN }
      },
      {
        id: 'p_dc', name: 'DC nhanh', enabled: true, strategy: 'round_robin',
        endpoints: [
          { id: 'pe_dc_1', type: 'url', url: 'https://proxy.example:8443', label: 'Frankfurt', username: 'fast', hasSecret: true, secret: '', enabled: true },
          { id: 'pe_dc_2', type: 'url', url: 'http://203.0.113.10:3128', label: 'Singapore', username: '', hasSecret: false, secret: '', enabled: true }
        ],
        lastCheck: { live: 2, die: 0, at: NOW - 22 * MIN }
      },
      {
        id: 'p_office', name: 'VPN văn phòng', enabled: false, strategy: 'priority',
        endpoints: [
          { id: 'pe_off_1', type: 'url', url: 'http://192.168.10.5:8888', label: 'Nội bộ', username: '', hasSecret: false, secret: '', enabled: true }
        ],
        lastCheck: null
      },
      {
        id: 'p_mobile', name: 'Pool di động', enabled: true, strategy: 'priority',
        endpoints: [
          { id: 'pe_mob_1', type: 'url', url: 'http://198.51.100.24:8080', label: 'Chính', username: 'mob', hasSecret: true, secret: '', enabled: true },
          { id: 'pe_mob_2', type: 'url', url: 'http://198.51.100.25:8080', label: 'Dự phòng', username: '', hasSecret: false, secret: '', enabled: true }
        ],
        lastCheck: { live: 1, die: 1, at: NOW - 48 * MIN }
      }
    ];

    var apiKeys = [
      {
        id: 'k_prod', name: 'Cổng sản xuất', prefix: 'exo_live_9f2a',
        secret: 'exo_live_9f2a7c4e1b8d2f6a0c3e', enabled: true,
        description: 'Khóa chính cho cổng API sản xuất.',
        allowedProviders: [], allowedModels: [],
        rpm: 600, maxCostMicro: 400000000, spentCostMicro: 128400000,
        expiresAt: null, createdAt: NOW - 90 * DAY, lastUsedAt: NOW - 2 * MIN,
        requests: 8412, failedRequests: 68, avgLatencyMs: 402, tokens: 61200000
      },
      {
        id: 'k_coding', name: 'Công cụ lập trình', prefix: 'exo_live_4c1e',
        secret: 'exo_live_4c1e8b7a6f5d4c3b2a19', enabled: true,
        description: 'Dành cho IDE, CLI và agent lập trình.',
        allowedProviders: ['subq', 'qwen', 'cerebras', 'solar'],
        allowedModels: ['subq/subq-coder-2', 'qwen4-35b-a3b', 'qwen4-72b', 'solar-mini-4-5', 'cerebras/qwen4-coder'],
        rpm: 120, maxCostMicro: 120000000, spentCostMicro: 42600000,
        expiresAt: null, createdAt: NOW - 62 * DAY, lastUsedAt: NOW - 4 * MIN,
        requests: 3221, failedRequests: 41, avgLatencyMs: 356, tokens: 28400000
      },
      {
        id: 'k_mobile', name: 'Ứng dụng di động', prefix: 'exo_live_7a3c',
        secret: 'exo_live_7a3c5e9f1b2d4c6a8e0f', enabled: true,
        description: 'Khóa cho ứng dụng khách di động, giới hạn tốc độ thấp.',
        allowedProviders: ['solar', 'qwen'],
        allowedModels: ['solar-mini-4-5', 'qwen4-35b-a3b'],
        rpm: 60, maxCostMicro: 60000000, spentCostMicro: 12800000,
        expiresAt: null, createdAt: NOW - 45 * DAY, lastUsedAt: NOW - 11 * MIN,
        requests: 1090, failedRequests: 9, avgLatencyMs: 318, tokens: 5400000
      },
      {
        id: 'k_ci', name: 'CI / Pipeline', prefix: 'exo_live_2d5f',
        secret: 'exo_live_2d5f1a2b3c4d5e6f7a8b', enabled: true,
        description: 'Khóa tạm cho pipeline kiểm thử tự động.',
        allowedProviders: ['qwen', 'deepseek'], allowedModels: [],
        rpm: 30, maxCostMicro: 40000000, spentCostMicro: 6200000,
        expiresAt: NOW + 30 * DAY, createdAt: NOW - 12 * DAY, lastUsedAt: NOW - 48 * MIN,
        requests: 402, failedRequests: 3, avgLatencyMs: 242, tokens: 1800000
      },
      {
        id: 'k_staging', name: 'Kiểm thử staging', prefix: 'exo_live_6b8d',
        secret: 'exo_live_6b8d9e0f1a2b3c4d5e6f', enabled: false,
        description: 'Tạm dừng sau đợt kiểm thử tháng 11.',
        allowedProviders: [], allowedModels: [],
        rpm: 20, maxCostMicro: null, spentCostMicro: 0,
        expiresAt: null, createdAt: NOW - 30 * DAY, lastUsedAt: NOW - 6 * DAY,
        requests: 12, failedRequests: 2, avgLatencyMs: 512, tokens: 42000
      }
    ];

    var settings = {
      general: {
        gatewayHost: '127.0.0.1', gatewayPort: 8686, defaultCombo: 'smart-default',
        requestLogRetentionDays: 30, requestLogMaxRows: 100000,
        corsOrigins: ['http://localhost:5173']
      },
      limits: {
        connectTimeoutMs: 10000, requestTimeoutMs: 300000, streamIdleTimeoutMs: 120000,
        circuitBreakerEnabled: true, circuitBreakerThreshold: 5, circuitBreakerCooldownSeconds: 30,
        gatewayMaxInFlight: 64, upstreamResponseLimitMib: 16,
        adminApiMaxRequests: 300, adminApiWindowSeconds: 60,
        gatewayKeyCapacity: 5000, gatewayKeyRefillTokens: 1, gatewayKeyRefillIntervalMs: 1,
        serverRetryMaxAttempts: 3, serverRetryDelayFirstMs: 250, serverRetryDelaySecondMs: 500,
        continuityReplayBytesPerRunMib: 8, continuityReplayBytesTotalMib: 128
      },
      outputStyles: {
        enabled: false, revision: 7,
        selected: [{ id: 'terse-prose', level: 'full' }]
      },
      appearance: { accent: '', locale: 'vi', density: 'comfortable' },
      database: { lastExportAt: NOW - 2 * DAY, lastExportSize: 482344, lastImportAt: null }
    };

    return {
      version: 1, seedTime: NOW,
      providers: providers, combos: combos, proxies: proxies, apiKeys: apiKeys, settings: settings
    };
  }

  /* ── Load / persist ───────────────────────────────────────────────────── */
  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1 && Array.isArray(parsed.providers) && parsed.settings) return parsed;
      }
    } catch (e) { /* fall through to seed */ }
    var seeded = createSeed();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded)); } catch (e) {}
    return seeded;
  }

  var state = loadState();

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('er:state', { detail: state })); } catch (e) {}
  }
  function reset() {
    state = createSeed();
    save();
    return state;
  }
  function reload() {
    state = loadState();
    return state;
  }

  function provider(id) { return state.providers.find(function (p) { return p.id === id; }) || null; }
  function combo(id) { return state.combos.find(function (c) { return c.id === id; }) || null; }
  function apiKey(id) { return state.apiKeys.find(function (k) { return k.id === id; }) || null; }
  function proxy(id) { return state.proxies.find(function (p) { return p.id === id; }) || null; }

  function allModels() {
    var out = [];
    state.providers.forEach(function (p) {
      p.models.forEach(function (m) {
        out.push({ providerId: p.id, providerName: p.name, modelId: m.id, model: m });
      });
    });
    return out;
  }
  function pricing(modelId) {
    for (var i = 0; i < state.providers.length; i++) {
      var models = state.providers[i].models;
      for (var j = 0; j < models.length; j++) {
        if (models[j].id === modelId) return { inputPrice: models[j].inputPrice, outputPrice: models[j].outputPrice };
      }
    }
    return { inputPrice: 0, outputPrice: 0 };
  }
  function nextId(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 5);
  }

  /* ── Deterministic request history (30 days, ~420 rows, newest first) ── */
  var REQUEST_CACHE = null;

  var REQUEST_MODELS = [
    { providerId: 'solar', model: 'solar-mini-4-5', weight: 46, comboId: 'smart-default' },
    { providerId: 'subq', model: 'subq/subq-savant-1.4', weight: 17, comboId: 'smart-default' },
    { providerId: 'muse', model: 'muse-ember-1.1', weight: 11, comboId: 'vision-fallback' },
    { providerId: 'qwen', model: 'qwen4-35b-a3b', weight: 8, comboId: 'smart-default' },
    { providerId: 'subq', model: 'subq/subq-coder-2', weight: 6, comboId: 'coding-fast' },
    { providerId: 'cerebras', model: 'cerebras/cerebras/qwen4-coder', weight: 3, comboId: 'coding-fast' },
    { providerId: 'gemini', model: 'gemini-3-pro', weight: 2, comboId: 'vision-fallback' },
    { providerId: 'groq', model: 'groq/llama-4-scout', weight: 2, comboId: null },
    { providerId: 'fireworks', model: 'fireworks/llama-4-70b', weight: 1, comboId: null },
    { providerId: 'openai', model: 'gpt-5.2-mini', weight: 1, comboId: null },
    { providerId: 'anthropic', model: 'claude-sonnet-4.8', weight: 1, comboId: null },
    { providerId: 'deepseek', model: 'deepseek-v4', weight: 1, comboId: null },
    { providerId: 'xai', model: 'grok-5-mini', weight: 1, comboId: null }
  ];
  // cerebras model ids in seed use prefix 'cerebras/qwen4-coder'
  REQUEST_MODELS[5].model = 'cerebras/qwen4-coder';

  var SELECTED_KEYS = [
    { id: 'k_prod', weight: 56 },
    { id: 'k_coding', weight: 24 },
    { id: 'k_mobile', weight: 11 },
    { id: 'k_ci', weight: 5 },
    { id: 'k_staging', weight: 2 }
  ];

  var ERROR_TEXT = {
    400: 'Yêu cầu không hợp lệ: max_tokens vượt giới hạn của model.',
    401: 'Khóa nhà cung cấp không hợp lệ hoặc đã bị thu hồi.',
    429: 'Nhà cung cấp tạm thời giới hạn tốc độ (Retry-After: 8).',
    500: 'Máy chủ nội bộ của nhà cung cấp trả về lỗi.',
    502: 'Phản hồi không hợp lệ từ nhà cung cấp.',
    503: 'Không có mục tiêu khả dụng trong combo.'
  };

  function buildRequests() {
    if (REQUEST_CACHE) return REQUEST_CACHE;
    var rng = mulberry32(0x51F2A9);
    var list = [];
    var total = 420;
    var now = Date.now();
    for (var i = 0; i < total; i++) {
      var entry = weightedPick(rng, REQUEST_MODELS, function (m) { return m.weight; });
      var providerId = entry.providerId, model = entry.model;
      // moon-shot: if combo set, 82% keep combo; otherwise direct
      var comboId = entry.comboId && rng() < 0.9 ? entry.comboId : null;
      var keyRef = weightedPick(rng, SELECTED_KEYS, function (k) { return k.weight; });
      var ts = now - Math.pow(rng(), 1.55) * 30 * DAY;
      var statusRoll = rng();
      var status = 200;
      if (statusRoll > 0.985) status = 503;
      else if (statusRoll > 0.97) status = 502;
      else if (statusRoll > 0.955) status = 500;
      else if (statusRoll > 0.94) status = 429;
      else if (statusRoll > 0.93) status = 401;
      else if (statusRoll > 0.922) status = 400;
      // Provider-specific degradation: muse fails more often
      if (providerId === 'muse' && status === 200 && rng() < 0.12) status = rng() < 0.6 ? 500 : 502;

      var seedMetrics = provider(providerId) ? provider(providerId).metrics : { latency: 400 };
      var baseLatency = seedMetrics.latency || 400;
      var latency = Math.round(baseLatency * (0.65 + rng() * 1.0));
      if (status !== 200) latency = Math.round(900 + rng() * 3800);
      var tokensIn = Math.round((status === 429 || status === 401 ? 0 : 400 + rng() * 12000));
      var tokensOut = status === 200 ? Math.round(80 + rng() * 900) : 0;
      var cacheHit = status === 200 && rng() < 0.34;
      var pricingInfo = pricing(model);
      var inputBillable = cacheHit ? tokensIn * 0.25 : tokensIn;
      var costUsd = (inputBillable / 1e6) * pricingInfo.inputPrice + (tokensOut / 1e6) * pricingInfo.outputPrice;
      var stream = rng() < 0.58;
      var endpoint = rng() < 0.62 ? '/v1/chat/completions' : (model.indexOf('claude') >= 0 ? '/v1/messages' : '/v1/responses');
      list.push({
        id: 'req_' + hex(rng, 10),
        ts: Math.round(ts),
        keyId: keyRef.id,
        comboId: comboId,
        providerId: providerId,
        model: model,
        status: status,
        latencyMs: latency,
        tokensIn: tokensIn,
        tokensOut: tokensOut,
        cacheHit: cacheHit,
        stream: stream,
        costUsd: Math.round(costUsd * 1e6) / 1e6,
        endpoint: endpoint,
        ip: '127.0.0.1',
        error: status === 200 ? '' : (ERROR_TEXT[status] || 'Lỗi không xác định'),
        retries: status === 200 && rng() < 0.08 ? 1 : (status >= 500 ? 2 : 0)
      });
    }
    list.sort(function (a, b) { return b.ts - a.ts; });
    REQUEST_CACHE = list;
    return list;
  }

  function addLiveRequest() {
    var list = buildRequests();
    var rng = Math.random;
    var entry = weightedPick(rng, REQUEST_MODELS, function (m) { return m.weight; });
    var providerId = entry.providerId;
    var statusRoll = rng();
    var status = statusRoll > 0.96 ? (rng() < 0.5 ? 500 : 429) : 200;
    var seedMetrics = provider(providerId) ? provider(providerId).metrics : { latency: 400 };
    var latency = Math.round((seedMetrics.latency || 400) * (0.7 + rng() * 0.9));
    if (status !== 200) latency = Math.round(900 + rng() * 2400);
    var tokensIn = Math.round(300 + rng() * 9000);
    var tokensOut = status === 200 ? Math.round(60 + rng() * 700) : 0;
    var cacheHit = status === 200 && rng() < 0.34;
    var p = pricing(entry.model);
    var costUsd = ((cacheHit ? tokensIn * 0.25 : tokensIn) / 1e6) * p.inputPrice + (tokensOut / 1e6) * p.outputPrice;
    var keyRef = weightedPick(rng, SELECTED_KEYS, function (k) { return k.weight; });
    var req = {
      id: 'req_' + Math.random().toString(16).slice(2, 12),
      ts: Date.now(),
      keyId: keyRef.id,
      comboId: status === 200 ? entry.comboId : entry.comboId,
      providerId: providerId,
      model: entry.model,
      status: status,
      latencyMs: latency,
      tokensIn: tokensIn,
      tokensOut: tokensOut,
      cacheHit: cacheHit,
      stream: rng() < 0.6,
      costUsd: Math.round(costUsd * 1e6) / 1e6,
      endpoint: rng() < 0.6 ? '/v1/chat/completions' : '/v1/responses',
      ip: '127.0.0.1',
      error: status === 200 ? '' : (ERROR_TEXT[status] || 'Lỗi không xác định'),
      retries: status === 200 ? 0 : 1
    };
    list.unshift(req);
    return req;
  }

  function keyById(id) { return apiKey(id); }

  function refreshQuota(providerId, keyId) {
    var p = provider(providerId);
    if (!p) return false;
    var changed = false;
    p.keys.forEach(function (k) {
      if (keyId && k.id !== keyId) return;
      if (!k.quotas || !k.quotas.length) return;
      k.quotas.forEach(function (q) {
        var delta = (Math.random() * 6 - 2);
        q.usedPercent = Math.max(0, Math.min(100, Math.round(q.usedPercent + delta)));
        q.used = Math.min(q.limit, Math.round(q.limit * q.usedPercent / 100));
      });
      k.checkedAt = Date.now();
      changed = true;
    });
    if (changed) save();
    return changed;
  }

  window.ERData = {
    get state() { return state; },
    set state(next) { state = next; },
    save: save, reset: reset, reload: reload,
    provider: provider, combo: combo, apiKey: apiKey, proxy: proxy, keyById: keyById,
    allModels: allModels, pricing: pricing, nextId: nextId,
    requests: buildRequests, addLiveRequest: addLiveRequest,
    refreshQuota: refreshQuota,
    clone: clone
  };
})();
