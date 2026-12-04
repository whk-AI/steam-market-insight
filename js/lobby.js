(function () {
  'use strict';

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const number = new Intl.NumberFormat('zh-CN');
  const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
  const state = {
    agg: null,
    reviews: [],
    top500: [],
    online: null,
    newReleases: null,
    model: null,
    characters: [],
    selectedGenre: null,
    seasonYear: 2024,
    seasonTimer: null,
    repGrade: 'S',
    archiveGenre: '',
    diceTimer: null,
    // 2026-11-25 新增：四张新图与查询页所需的派生数据
    typeStack: null,
    yearRating: null,
    platformShare: null,
    repMatrix: null,
    devTop: null,
    repPoints: [],
    repTop: null,
    tagCloud: null,
    archiveEnrich: null,
    archiveFilters: { genre: '', platform: '', price: '', rating: '' },
    onlinePrev: null,
    onlineTimer: null,
  };

  const GRADE = {
    S: { label: '好评如潮', min: 95, max: 100, color: '#ffc857' },
    A: { label: '特别好评', min: 85, max: 95, color: '#b6f34a' },
    B: { label: '多半好评', min: 70, max: 85, color: '#66c0f4' },
    C: { label: '褒贬不一', min: 0, max: 70, color: '#ff6b6b' },
  };

  const ONLINE_NAMES = {
    730: 'Counter-Strike 2',
    570: 'Dota 2',
    578080: 'PUBG: BATTLEGROUNDS',
    4115450: 'Phantom Blade Zero',
    3419430: 'Bongo Cat',
    431960: 'Wallpaper Engine',
    1422450: 'Deadlock',
    1172470: 'Apex Legends™',
    1938090: 'Call of Duty®',
    440: 'Team Fortress 2',
    2507950: 'Delta Force',
    252490: 'Rust',
    1867240: 'WARDOGS',
    3393110: 'AION 2',
    2868840: 'Slay the Spire 2',
    4262460: 'ROB RUN',
    4348910: 'Probably Stolen - Cyberpunk Shopkeeper Sim',
    322170: 'Geometry Dash',
    271590: 'Grand Theft Auto V',
  };
  const PARTIAL_YEARS = new Set([2026]);

  const TYPE_CN = {
    Action: '动作', Casual: '休闲', Adventure: '冒险', Indie: '独立',
    Simulation: '模拟', RPG: '角色扮演', Strategy: '策略', Sports: '体育',
    'Free To Play': '免费开玩', Racing: '竞速', '其他': '其他',
  };

  const GENRE_CN = {
    Indie: '独立', Action: '动作', Adventure: '冒险', Casual: '休闲',
    Simulation: '模拟', Strategy: '策略', RPG: '角色扮演',
    'Free To Play': '免费开玩', Sports: '体育', Racing: '竞速',
    'Massively Multiplayer': '大型多人在线', 'Early Access': '抢先体验',
    'Animation & Modeling': '动画与建模', 'Audio Production': '音频制作',
    'Design & Illustration': '设计与插画', Education: '教育',
    'Game Development': '游戏开发', 'Photo Editing': '图片编辑',
    'Software Training': '软件培训', Utilities: '工具',
    'Video Production': '视频制作', 'Web Publishing': '网页发布',
  };

  function genreLabel(value) {
    const raw = String(value == null ? '' : value).trim();
    if (TYPE_CN[raw]) return TYPE_CN[raw];
    if (GENRE_CN[raw]) return GENRE_CN[raw];
    // archive 里有一批历史字段是 GBK 被当 UTF-8 读出的替换字符；
    // 这些行不强行猜具体类型，统一标成“未知”，但保留原值参与模型计算。
    if (!raw || raw === '未知' || raw === 'δ֪' || /[\uFFFD]/.test(raw)) return '未知';
    return raw;
  }

  const CHARACTER_ORDER = ['Indie', 'Casual', 'Adventure', 'Action', 'RPG', 'Free To Play', 'Strategy', 'Simulation', 'Sports', 'Racing'];

  function fmt(value, digits) {
    if (value == null || Number.isNaN(Number(value))) return '—';
    return Number(value).toLocaleString('zh-CN', { maximumFractionDigits: digits == null ? 0 : digits });
  }

  function price(value) {
    if (value == null || Number.isNaN(Number(value))) return '—';
    if (Number(value) === 0) return '免费';
    return '$' + Number(value).toFixed(2);
  }

  function share(value) {
    return (Number(value) || 0).toFixed(1) + '%';
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  async function apiWithFallback(primary, fallback) {
    try {
      const response = await fetch(primary, { cache: 'no-store' });
      if (response.ok) return await response.json();
    } catch (error) {
      // 静态服务器没有 /api 路由时，继续尝试数据文件
    }
    const response = await fetch(fallback, { cache: 'no-store' });
    if (!response.ok) throw new Error(fallback + ' ' + response.status);
    return response.json();
  }

  async function loadData(primary, fallback, bundleKey) {
    // file:// 下浏览器不允许 fetch 本地 JSON，优先读取离线 bundle；
    // http(s) 下仍读最新 JSON，保证每日更新后刷新页面就能看到新数据。
    if (location.protocol === 'file:' && bundleKey && window.__LOBBY_DATA__ && window.__LOBBY_DATA__[bundleKey]) {
      return window.__LOBBY_DATA__[bundleKey];
    }
    // 静态页默认只读本地 JSON，避免没有后端时每次打开都产生 6 条 404。
    // 若部署了接口，在页面里设置 window.__USE_API__ = true 再启用接口。
    if (window.__USE_API__ !== true) {
      const response = await fetch(fallback, { cache: 'no-store' });
      if (!response.ok) throw new Error(fallback + ' ' + response.status);
      return response.json();
    }
    return apiWithFallback(primary, fallback);
  }

  function setBootError(message) {
    const hint = $('#boot-hint');
    if (hint) {
      hint.textContent = message;
      hint.classList.add('is-error');
    }
  }

  function hideBoot() {
    const boot = $('#boot');
    if (!boot) return;
    const video = $('#boot-video');
    if (video) video.pause();
    if (window.Intro3D) window.Intro3D.destroy();
    document.body.classList.remove('is-booting');
    boot.classList.add('is-gone');
    window.setTimeout(() => { boot.remove(); }, 600);
  }

  // 进入页优先使用实时 3D；WebGL 不可用时才回退到预渲染视频。
  function initBootVideo() {
    const video = $('#boot-video');
    if (!video) return;
    if (window.__INTRO_3D_ACTIVE__ || document.documentElement.classList.contains('has-3d')) {
      video.pause();
      video.classList.add('is-hidden');
      return;
    }
    document.body.classList.add('is-booting');
    const play = () => {
      if (video.paused) video.play().catch(() => {});
    };
    video.addEventListener('error', () => {
      video.classList.add('is-error');
    });
    play();
    document.addEventListener('pointerdown', play, { once: true });
  }

  function typeOf(genre) {
    const row = state.agg.type_dist.find((item) => item.name === genre);
    return row || { name: genre, name_cn: TYPE_CN[genre] || genre, count: 0, share: 0, avgPrice: 0, avgRating: 0, ratingCount: 0 };
  }

  function onlineName(appid, fallback) {
    if (fallback) return fallback;
    const top = state.top500.find((item) => Number(item.appid) === Number(appid));
    if (top) return top.name;
    if (ONLINE_NAMES[appid]) return ONLINE_NAMES[appid];
    const lookup = state.agg.name_lookup || {};
    return lookup[appid] || lookup[String(appid)] || 'APP ' + appid;
  }

  // 本地封面优先：先读 assets/covers/{appid}.jpg；缺失时回退 Steam header，
  // 再失败才使用本地 Steam 标识，避免断网/新游缺图时出现破图或空行。
  window.__steamCoverFallback = function (img) {
    if (!img) return;
    const stage = img.dataset.fb || 'local';
    if (stage === 'local') {
      img.dataset.fb = 'remote';
      img.src = img.dataset.remote || ('https://cdn.akamai.steamstatic.com/steam/apps/' + img.dataset.appid + '/header.jpg');
      return;
    }
    if (stage === 'remote') {
      img.dataset.fb = 'logo';
      img.classList.add('is-fallback');
      img.src = 'assets/steam-logo.png';
      return;
    }
    img.style.visibility = 'hidden';
  };

  function coverMarkup(appid, cls, alt) {
    const local = 'assets/covers/' + appid + '.jpg';
    const remote = 'https://cdn.akamai.steamstatic.com/steam/apps/' + appid + '/header.jpg';
    return '<img class="' + cls + '" data-appid="' + appid + '" data-fb="local" data-remote="' + remote + '" src="' + local + '" alt="' + esc(alt || '') + '" loading="eager" onerror="window.__steamCoverFallback(this)">';
  }

  // 统一 TOP10 口径：缺失名次用第 11 名补位；显示时按“当前在线”重排，并保留来源榜位。
  function normalizedTop(online) {
    const all = online && Array.isArray(online.top) ? online.top.slice() : [];
    const rows = all.slice(0, 10).map((row) => Object.assign({}, row));
    const pool = all.slice(10);
    if (online && online.next) pool.push(Object.assign({ rank: 11 }, online.next));
    const used = new Set(rows.filter((row) => Number(row.current_players) > 0).map((row) => Number(row.appid)));
    rows.forEach((row, index) => {
      if (Number(row.current_players) > 0) return;
      const candidate = pool.find((item) => Number(item.current_players) > 0 && !used.has(Number(item.appid)));
      if (!candidate) return;
      rows[index] = Object.assign({}, candidate, { rank: row.rank || index + 1, promoted_from: candidate.rank || 11 });
      used.add(Number(candidate.appid));
    });
    return rows
      .map((row) => Object.assign({}, row, { source_rank: Number(row.rank) || 0 }))
      .sort((a, b) => (Number(b.current_players) || 0) - (Number(a.current_players) || 0))
      .map((row, index) => Object.assign({}, row, { rank: index + 1 }));
  }

  function isPartialYear(year) {
    return PARTIAL_YEARS.has(Number(year));
  }

  function typeGames(genre) {
    return (state.agg.top_by_type && state.agg.top_by_type[genre]) || [];
  }

  function initMeta() {
    const agg = state.agg;
    const online = state.online;
    const total = agg.meta.totalGames;
    $('#hall-total').textContent = fmt(total);
    $('#hall-types').textContent = '10';
    $('#hall-reviewed').textContent = fmt((state.repMatrix && state.repMatrix.sample) || agg.meta.reviewsUpdated);
    $('#snapshot-label').textContent = agg.meta.builtAt ? '全量快照' : '本地快照';
    $('#snapshot-time').textContent = agg.meta.builtAt
      ? agg.meta.builtAt.slice(0, 10)
      : '2026-10-18';
    $('#season-year').textContent = String(state.seasonYear);
    $('#archive-count').textContent = fmt(state.top500.length) + ' 条';

    if (online && online.top && online.top.length) {
      const time = new Date(online.fetchedAt);
      const text = Number.isNaN(time.getTime())
        ? online.fetchedAt
        : time.toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-');
      $('#arena-updated').textContent = text;

      const rows = normalizedTop(online);
      const valid = rows.filter((row) => Number(row.current_players) > 0);
      const missing = rows.filter((row) => !(Number(row.current_players) > 0));
      const promoted = rows.find((row) => Number(row.promoted_from) > 0);
      const promotedText = promoted
        ? '源榜第 ' + promoted.source_rank + ' 名缺数，用第 ' + promoted.promoted_from + ' 名补足 10 行'
        : '';
      const sourceNote = /GetMostPlayedGames/i.test(online.source || '')
        ? '（榜单与在线数：Steam 官方接口）'
        : /Steam\s*charts/i.test(online.source || '')
          ? '（榜单：SteamCharts；在线数：Steam 官方接口）'
          : '';
      const total = valid.reduce((sum, row) => sum + Number(row.current_players), 0);
      if (valid.length && total) {
        const top3 = valid.slice(0, 3).reduce((sum, row) => sum + Number(row.current_players), 0);
        const share = (top3 / total) * 100;
        $('#brief-attention').textContent = share.toFixed(1) + '%';
        const thesisAttention = $('#thesis-attention');
        if (thesisAttention) thesisAttention.textContent = share.toFixed(1) + '%';
        $('#brief-attention-text').textContent =
          'TOP3 占 TOP10 在线 ' + compact.format(total) + ' 中的 ' + share.toFixed(1) + '%；'
          + '10 名有效（按当前在线重排' + (promotedText ? '；' + promotedText : '') + '）。';
        const y = time.getFullYear();
        const m = String(time.getMonth() + 1).padStart(2, '0');
        const d = String(time.getDate()).padStart(2, '0');
        const hh = String(time.getHours()).padStart(2, '0');
        const mm = String(time.getMinutes()).padStart(2, '0');
        const stamp = Number.isNaN(time.getTime()) ? online.fetchedAt : y + '-' + m + '-' + d + ' ' + hh + ':' + mm;
        $('#brief-live').textContent = 'TOP10 为 ' + stamp + ' 快照'
          + '（10 名有效，按当前在线重排' + (promotedText ? '；' + promotedText : '') + '）';
        $('#arena-intro').textContent =
          '只统计 Steam 实时在线 TOP10，不叫“平台总在线”；这是 ' + stamp + ' 的'
          + '10 名有效快照（按当前在线重排' + (promotedText ? '；' + promotedText : '') + '）'
          + sourceNote + '。';
      }
    }

    const liveNode = $('#live-time');
    if (liveNode && online && online.top && online.top.length) {
      const liveTime = new Date(online.fetchedAt);
      if (!Number.isNaN(liveTime.getTime())) {
        const mmdd = `${String(liveTime.getMonth() + 1).padStart(2, '0')}-${String(liveTime.getDate()).padStart(2, '0')}`;
        const hhmm = `${String(liveTime.getHours()).padStart(2, '0')}:${String(liveTime.getMinutes()).padStart(2, '0')}`;
        liveNode.textContent = `· 在线数据 ${mmdd} ${hhmm}`;
        liveNode.hidden = false;
      }
    }
  }

  function initLobby() {
    state.characters = CHARACTER_ORDER.map((genre) => typeOf(genre));
    $$('.char').forEach((button) => {
      const genre = button.dataset.genre;
      if (!genre) return;
      const row = typeOf(genre);
      const count = button.querySelector('.char__count');
      if (count) count.textContent = fmt(row.count);
      button.addEventListener('click', () => openDossier(genre));
      button.addEventListener('mouseenter', () => {
        if (state.diceTimer) window.clearTimeout(state.diceTimer);
        state.diceTimer = window.setTimeout(() => setStageGlow(genre), 60);
      });
    });
    initWorld();
    initHallLinks();
    initHallMatrix();
    bindHallView();
  }

  function initHallMatrix() {
    const wrap = $('#hall-matrix');
    if (!wrap || !state.agg || !state.agg.type_pairs) return;
    const genres = CHARACTER_ORDER.filter((genre) => typeOf(genre).count > 0);
    const pairMap = new Map();
    state.agg.type_pairs.forEach((pair) => {
      pairMap.set(pair.a + '|' + pair.b, pair.count);
      pairMap.set(pair.b + '|' + pair.a, pair.count);
    });
    const max = Math.max.apply(null, state.agg.type_pairs.map((pair) => pair.count).concat([1]));
    wrap.innerHTML = '<div class="matrix-grid" style="--n:' + genres.length + '">' +
      '<span class="matrix-cell matrix-corner">类型 × 类型</span>' +
      genres.map((genre) => '<span class="matrix-label matrix-label--col">' + esc(TYPE_CN[genre] || genre) + '</span>').join('') +
      genres.map((row) => '<span class="matrix-label">' + esc(TYPE_CN[row] || row) + '</span>' +
        genres.map((col) => {
          if (row === col) return '<span class="matrix-cell matrix-cell--diag">—</span>';
          const count = pairMap.get(row + '|' + col) || 0;
          const alpha = (count / max).toFixed(2);
          const label = (TYPE_CN[row] || row) + ' × ' + (TYPE_CN[col] || col);
          return '<span class="matrix-cell" data-a="' + row + '" data-b="' + col + '" data-count="' + count + '" title="' + esc(label + '：' + fmt(count) + ' 款') + '" style="--a:' + alpha + '">' + (count ? fmt(count) : '') + '</span>';
        }).join('')).join('') +
      '</div><p class="matrix-result" id="matrix-result">颜色越深，共享游戏越多；点格子看精确数量。</p>';
    wrap.addEventListener('click', (event) => {
      const cell = event.target.closest('.matrix-cell[data-a]');
      if (!cell) return;
      $$('.matrix-cell').forEach((node) => node.classList.remove('is-hot'));
      cell.classList.add('is-hot');
      const a = TYPE_CN[cell.dataset.a] || cell.dataset.a;
      const b = TYPE_CN[cell.dataset.b] || cell.dataset.b;
      const result = $('#matrix-result');
      if (result) result.textContent = a + ' × ' + b + '：' + fmt(cell.dataset.count) + ' 款游戏同时属于两个类型（可重叠计数）。';
    });
  }

  function bindHallView() {
    const stage = $('#hall-stage');
    const matrix = $('#hall-matrix');
    const buttons = $$('[data-hall-view]');
    if (!stage || !matrix || !buttons.length) return;
    const hint = $('.hall__hint');
    const networkHint = hint ? hint.innerHTML : '';
    const matrixHint = '<span>颜色深 = 共享多</span><span>CLICK 定格</span><span>TOGGLE 回关系网</span>';
    buttons.forEach((button) => {
      button.addEventListener('click', () => {
        const view = button.dataset.hallView;
        buttons.forEach((node) => node.classList.toggle('is-active', node === button));
        stage.hidden = view !== 'network';
        matrix.hidden = view !== 'matrix';
        if (hint) hint.innerHTML = view === 'matrix' ? matrixHint : networkHint;
      });
    });
  }

  function initHallLinks() {
    const svg = $('#hall-links');
    const stage = $('#hall-stage');
    const hall = $('.hall');
    if (!svg || !stage || !hall || !state.agg || !state.agg.type_pairs) return;

    const chars = $$('.char');
    const genres = new Set(chars.map((node) => node.dataset.genre));
    const pairs = state.agg.type_pairs
      .filter((pair) => genres.has(pair.a) && genres.has(pair.b))
      .slice(0, 20);
    if (!pairs.length) return;

    let frame = 0;
    const draw = () => {
      frame = 0;
      const rect = stage.getBoundingClientRect();
      const pos = {};
      chars.forEach((node) => {
        const box = node.getBoundingClientRect();
        pos[node.dataset.genre] = {
          x: box.left - rect.left + box.width / 2,
          y: box.top - rect.top + box.height * 0.5,
        };
      });
      svg.setAttribute('viewBox', '0 0 ' + rect.width + ' ' + rect.height);
      const max = Math.max.apply(null, pairs.map((pair) => pair.count)) || 1;
      svg.innerHTML = pairs.map((pair) => {
        const a = pos[pair.a];
        const b = pos[pair.b];
        if (!a || !b) return '';
        const width = (0.8 + (pair.count / max) * 1.8).toFixed(2);
        return '<line data-a="' + pair.a + '" data-b="' + pair.b + '" x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) + '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) + '" style="stroke-width:' + width + ';opacity:' + (0.3 + (pair.count / max) * 0.35).toFixed(2) + '"></line>';
      }).join('');
    };

    const highlight = (genre, active) => {
      hall.classList.toggle('links-hover', active);
      const related = new Set([genre]);
      pairs.forEach((pair) => {
        if (pair.a === genre) related.add(pair.b);
        if (pair.b === genre) related.add(pair.a);
      });
      $$('.hall-links line').forEach((line) => {
        const hot = active && (line.dataset.a === genre || line.dataset.b === genre);
        line.classList.toggle('is-hot', hot);
        line.classList.toggle('is-dim', active && !hot);
      });
      chars.forEach((node) => {
        node.classList.toggle('is-related', active && related.has(node.dataset.genre));
      });
    };

    chars.forEach((node) => {
      node.addEventListener('mouseenter', () => highlight(node.dataset.genre, true));
      node.addEventListener('focus', () => highlight(node.dataset.genre, true));
      node.addEventListener('mouseleave', () => highlight(node.dataset.genre, false));
      node.addEventListener('blur', () => highlight(node.dataset.genre, false));
    });
    window.addEventListener('resize', () => {
      if (frame) return;
      frame = window.requestAnimationFrame(draw);
    });
    draw();
  }

  function initWorld() {
    const world = $('#world');
    if (!world) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const spot = $('#world-spot');
    const cursor = $('#world-cursor');
    const ring = $('#pointer-ring');
    const root = document.documentElement;
    let raf = 0;
    let mx = 0;
    let my = 0;
    document.addEventListener('pointermove', (event) => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        mx = (event.clientX / window.innerWidth - 0.5) * 36;
        my = (event.clientY / window.innerHeight - 0.5) * 18;
        world.style.setProperty('--wx', mx.toFixed(1) + 'px');
        world.style.setProperty('--wy', my.toFixed(1) + 'px');
        root.style.setProperty('--mx', (event.clientX / window.innerWidth - 0.5).toFixed(3));
        root.style.setProperty('--my', (event.clientY / window.innerHeight - 0.5).toFixed(3));
        if (spot) {
          spot.style.setProperty('--sx', event.clientX + 'px');
          spot.style.setProperty('--sy', event.clientY + 'px');
        }
        if (cursor) {
          cursor.style.setProperty('--sx', event.clientX + 'px');
          cursor.style.setProperty('--sy', event.clientY + 'px');
        }
        if (ring) {
          ring.style.setProperty('--sx', event.clientX + 'px');
          ring.style.setProperty('--sy', event.clientY + 'px');
          ring.classList.add('is-active');
        }
      });
    });
    document.addEventListener('pointerdown', (event) => {
      if (cursor) cursor.classList.add('is-down');
      if (ring) ring.classList.add('is-down');
      if (event.target.closest('button, a, input, select, .dossier, .topbar, .boot')) return;
      const ripple = document.createElement('span');
      ripple.className = 'world__ripple';
      ripple.style.left = event.clientX + 'px';
      ripple.style.top = event.clientY + 'px';
      world.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 900);
    });
    document.addEventListener('pointerup', () => {
      if (cursor) cursor.classList.remove('is-down');
      if (ring) ring.classList.remove('is-down');
    });
  }

  function setStageGlow(genre) {
    $$('.char').forEach((node) => node.classList.toggle('is-active', node.dataset.genre === genre));
  }

  function initSeason() {
    const rows = state.agg.year_price_rating.filter((row) => row.year >= 2010 && row.year <= 2025);
    const max = Math.max.apply(null, rows.map((row) => row.count)) || 1;
    const eventYears = new Set([2017, 2020, 2024, 2025]);
    const bars = $('#season-bars');
    bars.innerHTML = rows.map((row) => {
      const height = Math.max(3, (row.count / max) * 100);
      return '<button class="season-bar' + (eventYears.has(row.year) ? ' is-event' : '') + '" type="button" data-year="' + row.year + '" title="' + row.year + ' · ' + fmt(row.count) + ' 款">' +
        '<i style="height:' + height.toFixed(2) + '%"></i><span>' + row.year + '</span></button>';
    }).join('');
    bars.addEventListener('click', (event) => {
      const button = event.target.closest('.season-bar');
      if (!button) return;
      setSeason(Number(button.dataset.year));
    });
    const events = $('#season-events');
    if (events) {
      events.addEventListener('click', (event) => {
        const button = event.target.closest('.season-event');
        if (!button) return;
        stopSeason();
        setSeason(Number(button.dataset.year));
      });
    }
    $('#season-play').addEventListener('click', toggleSeason);
    setSeason(state.seasonYear);
  }

  function setSeason(year) {
    const rows = state.agg.year_price_rating;
    const row = rows.find((item) => item.year === year);
    if (!row) return;
    state.seasonYear = year;
    const partial = isPartialYear(year);
    $('#season-year').textContent = String(year) + (partial ? '*' : '');
    const partialNode = $('#season-partial');
    if (partialNode) partialNode.hidden = !partial;
    $('#season-count').textContent = fmt(row.count);
    $('#season-hits').textContent = fmt(row.hits);
    $('#season-price').textContent = Number(row.avgPrice || 0).toFixed(2);
    $('#season-free').textContent = fmt(row.free);
    $$('.season-bar').forEach((bar) => bar.classList.toggle('is-active', Number(bar.dataset.year) === year));
    $$('.season-event').forEach((card) => card.classList.toggle('is-active', Number(card.dataset.year) === year));
    const play = $('#season-play');
    if (year >= 2025) {
      stopSeason();
    }
    void play;
  }

  function toggleSeason() {
    if (state.seasonTimer) {
      stopSeason();
      return;
    }
    setSeason(2010);
    $('#season-play').textContent = '⏸ 暂停回放';
    $('#season-play').classList.add('is-playing');
    state.seasonTimer = window.setInterval(() => {
      if (state.seasonYear >= 2025) {
        stopSeason();
        return;
      }
      setSeason(state.seasonYear + 1);
    }, 760);
  }

  function stopSeason() {
    if (state.seasonTimer) window.clearInterval(state.seasonTimer);
    state.seasonTimer = null;
    const button = $('#season-play');
    if (button) {
      button.textContent = '▶ 播放 16 年';
      button.classList.remove('is-playing');
    }
  }

  function initPrice() {
    if (!state.agg || !window.echarts) return;
    // 未定价 40,974 款也画进去，六档之和才能对到 155,372；用灰色与定价档区分。
    const bands = (state.agg.price_bands || []).slice();
    const bandBox = $('#price-bands');
    if (bandBox && bands.length) {
      const chart = window.echarts.getInstanceByDom(bandBox) || window.echarts.init(bandBox);
      chart.setOption({
        animation: false,
        grid: { left: 44, right: 18, top: 26, bottom: 34 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(8,16,24,.97)',
          borderColor: 'rgba(102,192,244,.4)',
          textStyle: { color: '#eaf4fb', fontSize: 11 },
          formatter: (params) => '<b>' + esc(params[0].name) + '</b><br>游戏数：' + fmt(params[0].value) + ' 款',
        },
        xAxis: {
          type: 'category',
          data: bands.map((row) => row.band),
          axisLabel: { color: '#8da4b5', fontSize: 10 },
          axisLine: { lineStyle: { color: 'rgba(142,163,184,.3)' } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          name: '款',
          nameTextStyle: { color: '#5f788b', fontSize: 10 },
          axisLabel: { color: '#8da4b5', fontSize: 10 },
          splitLine: { lineStyle: { color: 'rgba(142,163,184,.12)' } },
        },
        series: [{
          type: 'bar',
          barWidth: 26,
          data: bands.map((row, index) => ({
            value: row.count,
            itemStyle: {
              color: row.band === '未定价'
                ? '#3f5566'
                : ['#c63b2f', '#d99b2b', '#66c0f4', '#2ec4b6', '#b48cff', '#ff9b8a'][index],
            },
          })),
          label: { show: true, position: 'top', color: '#dce9f3', fontSize: 9, formatter: (params) => fmt(params.value) },
        }],
      }, true);
    }

    const typeBox = $('#price-type');
    if (!typeBox) return;
    // 类型均价 × 类型口碑均分：都换成全量口径（rep_matrix 的 genre_stats），不再用旧 1,964 样本
    const stats = (state.repMatrix && state.repMatrix.genre_stats) || {};
    const rows = Object.keys(stats).filter((genre) => genre !== '其他').map((genre) => ({
      name_cn: TYPE_CN[genre] || genre,
      avgPrice: Number(stats[genre].avg_price) || 0,
      avgRating: Number(stats[genre].avg_rating) || 0,
      count: Number(stats[genre].n) || 0,
    })).filter((row) => row.avgPrice > 0 && row.avgRating > 0);
    if (!rows.length) {
      emptyChart(typeBox, '类型×价格×口碑数据未加载');
      return;
    }
    const chart = window.echarts.getInstanceByDom(typeBox) || window.echarts.init(typeBox);
    chart.setOption({
      animation: false,
      grid: { left: 44, right: 20, top: 24, bottom: 36 },
      tooltip: {
        backgroundColor: 'rgba(8,16,24,.97)',
        borderColor: 'rgba(102,192,244,.4)',
        textStyle: { color: '#eaf4fb', fontSize: 11 },
        formatter: (params) => '<b>' + esc(params.name) + '</b><br>有价均价：$' + params.value[0]
          + '<br>全量口碑均分：' + params.value[1] + '%<br>有真实好评率的样本：' + fmt(params.value[2]) + ' 款',
      },
      xAxis: {
        type: 'value',
        min: 6,
        max: 19,
        name: '有价均价 / USD',
        nameTextStyle: { color: '#5f788b', fontSize: 10 },
        axisLabel: { color: '#8da4b5', fontSize: 10, formatter: '${value}' },
        splitLine: { lineStyle: { color: 'rgba(142,163,184,.12)' } },
      },
      yAxis: {
        type: 'value',
        name: '口碑均分 / %',
        min: 62,
        max: 88,
        nameTextStyle: { color: '#5f788b', fontSize: 10 },
        axisLabel: { color: '#8da4b5', fontSize: 10 },
        splitLine: { lineStyle: { color: 'rgba(142,163,184,.12)' } },
      },
      series: [{
        type: 'scatter',
        data: rows.map((row, index) => ({
          name: row.name_cn || row.name,
          value: [row.avgPrice, row.avgRating, row.count],
          itemStyle: { color: ['#c63b2f', '#d99b2b', '#66c0f4', '#2ec4b6', '#b48cff', '#ff9b8a', '#c7f36b', '#ffd166', '#8fb9ff', '#f28b82'][index % 10], opacity: .9 },
        })),
        symbolSize: (value) => Math.max(8, Math.min(26, 6 + Math.sqrt(value[2]) / 34)),
        label: { show: true, position: 'top', distance: 6, formatter: (params) => params.name, color: '#dce9f3', fontSize: 10 },
        labelLayout: (params) => {
          // 动作 ($15.05/78.0) 与 冒险 ($15.38/78.6) 几乎重叠，手动上下错开，避免文字压在一起
          if (params.text === '冒险') return { dy: -26 };
          if (params.text === '动作') return { dy: 16 };
          return { dy: 0 };
        },
      }],
    }, true);
  }

  function renderOnline(online, prev) {
    const list = $('#arena-list');
    if (!list) return;
    if (!online || !online.top || !online.top.length) {
      list.innerHTML = '<div class="rep-item"><b>实时接口暂不可用</b><span>—</span></div>';
      $('#arena-total').textContent = '—';
      return;
    }
    const top = normalizedTop(online).filter((row) => Number(row.current_players) > 0);
    const valid = top.filter((row) => Number(row.current_players) > 0);
    const missing = top.filter((row) => !(Number(row.current_players) > 0));
    const promoted = top.find((row) => Number(row.promoted_from) > 0);
    const promotedText = promoted
      ? '源榜第 ' + promoted.source_rank + ' 名缺数，用第 ' + promoted.promoted_from + ' 名补足 10 行'
      : '';
    const max = Math.max.apply(null, valid.map((row) => Number(row.current_players) || 0)) || 1;
    const total = valid.reduce((sum, row) => sum + (Number(row.current_players) || 0), 0);
    const top3 = valid.slice(0, 3).reduce((sum, row) => sum + (Number(row.current_players) || 0), 0);
    const lastValid = valid[valid.length - 1];
    const ratio = lastValid && Number(lastValid.current_players) > 0
      ? (Number(valid[0].current_players) / Number(lastValid.current_players)).toFixed(1)
      : '—';
    $('#arena-total').textContent = valid.length ? compact.format(total) : '—';
    $('#arena-total-label').textContent = missing.length
      ? 'TOP10 在线合计（' + valid.length + ' 款有效）'
      : 'TOP10 在线合计';
    const stamp = $('#arena-updated');
    if (stamp) {
      const when = online.fetchedAt ? new Date(online.fetchedAt) : null;
      stamp.textContent = when && !Number.isNaN(when.getTime())
        ? when.toLocaleString('zh-CN', { hour12: false })
        : '快照时间未知';
    }
    const takeaway = $('#arena-takeaway');
    if (takeaway && valid.length) {
      const pct = total ? ((top3 / total) * 100).toFixed(1) : '—';
      takeaway.innerHTML = '<b>结论</b> 前 3 名占 TOP10 在线的 ' + pct + '%，第 1 名是第 '
        + valid.length + ' 名的 ' + ratio + ' 倍。这个差距不是“谁更好玩”造成的，是结构差：榜首这类长期运营的竞技服靠赛季、饰品和社区把人留住，新游再热也攒不够这种常年在线。'
        + (promotedText ? '（' + promotedText + '；显示顺序按当前在线重排，补位者不是原榜第 ' + promoted.source_rank + ' 名。）' : '')
        + (missing.length ? '（有 ' + missing.length + ' 个名次接口没返回，显示“—”，不当作 0 混进总数。）' : '')
        + (prev ? '（本次刷新已与上一快照对比，变化项高亮。)' : '');
    }
    const medals = ['🥇', '🥈', '🥉'];
    // 快照里没有 last_week_rank 时，周环比列全是“—”，属于假信息，整列不渲染。
    const hasTrend = top.some((row) => Number(row.last_week_rank) > 0);
    list.innerHTML = top.map((row) => {
      const appid = String(row.appid);
      const displayRank = Number(row.rank) || 0;
      const sourceRank = Number(row.source_rank) || displayRank;
      const last = Number(row.last_week_rank) || sourceRank;
      const trend = last > sourceRank ? 'up' : last < sourceRank ? 'down' : '';
      const trendText = trend === 'up' ? '↑' : trend === 'down' ? '↓' : '—';
      const players = Number(row.current_players) || 0;
      const width = players > 0 ? Math.max(2, (players / max) * 100) : 0;
      const before = prev && prev[appid];
      let deltaHtml = '';
      let changed = '';
      if (before) {
        const diff = players - (Number(before.players) || 0);
        if (Math.abs(diff) >= 500) {
          deltaHtml = '<span class="arena-row__delta ' + (diff > 0 ? 'is-up' : 'is-down') + '">'
            + (diff > 0 ? '+' : '') + compact.format(diff) + '</span>';
          changed = ' is-changed';
        }
        if (before.rank && before.rank !== displayRank) {
          deltaHtml += '<span class="arena-row__delta ' + (before.rank > displayRank ? 'is-up' : 'is-down') + '">'
            + (before.rank > displayRank ? '↑' : '↓') + Math.abs(before.rank - displayRank) + ' 位</span>';
          changed = ' is-changed';
        }
      }
      return '<div class="arena-row' + changed + '">' +
        '<span class="arena-row__rank">' + String(displayRank).padStart(2, '0') + '</span>' +
        '<span class="arena-row__medal">' + (medals[displayRank - 1] || '') + '</span>' +        coverMarkup(row.appid, 'arena-thumb', onlineName(row.appid, row.name)) +
        '<span class="arena-row__name">' + esc(onlineName(row.appid, row.name)) + deltaHtml + '</span>' +
        '<span class="arena-row__bar"><i style="width:' + width + '%"></i></span>' +
        '<span class="arena-row__num">' + (players > 0 ? compact.format(players) : '—') + '</span>' +
        (hasTrend ? '<span class="arena-row__trend ' + trend + '">' + trendText + '</span>' : '') + '</div>';
    }).join('');
  }

  function onlineSnapshot(online) {
    const map = {};
    normalizedTop(online || {}).forEach((row) => {
      map[String(row.appid)] = { rank: Number(row.rank) || 0, players: Number(row.current_players) || 0 };
    });
    return map;
  }

  function initOnline() {
    const online = state.online;
    renderOnline(online, null);
    state.onlinePrev = onlineSnapshot(online);
    // file:// 下 fetch 本地 JSON 会被浏览器拦，定时刷新只会制造无意义的失败，直接跳过。
    if (location.protocol === 'file:') return;
    // 每 60 秒重新拉一次；失败保留旧榜，不清空、不报错。
    if (state.onlineTimer) window.clearInterval(state.onlineTimer);
    state.onlineTimer = window.setInterval(async () => {
      try {
        let next = null;
        if (window.__USE_API__ === true) {
          const response = await fetch('/api/online', { cache: 'no-store' });
          if (response.ok) next = await response.json();
        }
        if (!next) {
          const response = await fetch('data/online.json', { cache: 'no-store' });
          if (response.ok) next = await response.json();
        }
        if (!next || !next.top || !next.top.length) throw new Error('empty');
        renderOnline(next, state.onlinePrev);
        state.online = next;
        state.onlinePrev = onlineSnapshot(next);
        const stamp = $('#arena-updated');
        if (stamp) stamp.textContent = '刚刷新 · ' + new Date().toLocaleString('zh-CN', { hour12: false });
      } catch (error) {
        const stamp = $('#arena-updated');
        if (stamp) stamp.textContent = '快照未更新 · 保留上一次结果';
      }
    }, 60000);
  }

  function initNewReleases() {
    const data = state.newReleases || {};
    const list = $('#new-release-list');
    const note = $('#new-release-note');
    const eyebrow = $('#nr-eyebrow');
    const title = $('#nr-title');
    const desc = $('#nr-desc');
    const takeaway = $('#nr-takeaway');
    if (!list) return;
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      list.innerHTML = '<p class="new-release__empty">新游快照暂未接通。</p>';
      if (note) note.textContent = '没有可用的新游窗口数据。';
      return;
    }
    const win = data.window || {};
    const md = (d) => String(d || '').slice(5).replace('-', '.');
    const cn = (d) => {
      const parts = String(d || '').split('-');
      return Number(parts[1]) + ' 月 ' + Number(parts[2]) + ' 日';
    };
    const dates = items.map((i) => String(i.date || ''));
    const unique = [...new Set(dates)];
    const fetched = data.fetchedAt ? new Date(data.fetchedAt) : null;
    const fetchedLabel = fetched ? (fetched.getMonth() + 1) + ' 月 ' + fetched.getDate() + ' 日' : '—';

    if (eyebrow) {
      eyebrow.textContent = '05B / 新游窗口 · ' + md(win.from) + '—' + md(win.to) + ' 快照';
    }
    if (title) {
      if (unique.length === 1) {
        title.innerHTML = '窗口内 ' + items.length + ' 款新游，<span>都落在 ' + esc(cn(unique[0])) + '</span>';
      } else {
        title.textContent = '窗口内 ' + items.length + ' 款新游，按上架日期倒序';
      }
    }
    if (desc) {
      desc.textContent = '按 Steam Store 上线日期倒序，取 ' + md(win.from) + '—' + md(win.to) +
        ' 窗口内最新上线的 ' + items.length + ' 款；这是“上线窗口”，不是下载量榜。快照抓于 ' +
        fetchedLabel + '，之后的新游不在本表。';
    }
    if (takeaway) {
      const dayLine = unique.length === 1
        ? '这个窗口里最新的 ' + items.length + ' 款都落在 ' + cn(unique[0])
        : '这个窗口里最新的 ' + items.length + ' 款集中在这几天上架';
      takeaway.innerHTML = '<b>结论</b> ' + dayLine +
        '——只能说明当天是上架高峰，不能说明游戏质量或销量。Steam 不公开下载量，窗口里不存在“谁下载最多”的可比数据，能确认的只有上线时点和商店入口。所谓“新游榜”本身就是伪命题：没有下载量，就没有真榜。';
    }
    list.innerHTML = items.map((item) => {
      const date = String(item.date || '').slice(5).replace('-', '/');
      const price = item.price ? item.price : '以商店为准';
      return '<div class="new-release__row">' +
        '<span class="new-release__rank">' + String(item.rank).padStart(2, '0') + '</span>' +
        '<span class="new-release__date">' + esc(date) + '</span>' +
        '<div class="new-release__game">' + coverMarkup(item.appid, 'new-release__thumb', item.name) +
          '<div><div class="new-release__name">' + esc(item.name) + '</div>' +
          '<div class="new-release__sub">APP ' + item.appid + ' · ' + esc(price) + '</div></div></div>' +
        '<a class="new-release__store" href="' + esc(item.store || ('https://store.steampowered.com/app/' + item.appid + '/')) + '" target="_blank" rel="noopener">打开商店 ↗</a>' +
        '</div>';
    }).join('');
    if (note) {
      const when = data.fetchedAt ? new Date(data.fetchedAt).toLocaleString('zh-CN', { hour12: false }) : '—';
      note.textContent = (data.downloadsNote || 'Steam 不公开下载量；本页只提供商店下载入口。') + ' 抓取：' + when + '。';
    }
  }

  function initModelLab() {
    const root = $('#model-lab');
    if (!root) return;
    const model = window.MODEL_DATA || state.model;
    const prob = $('#model-prob');
    const bar = $('#model-bar');
    const mark = $('#model-base-mark');
    const verdict = $('#model-verdict');
    const metrics = $('#model-metrics');
    const note = $('#model-note');
    const form = $('#model-form');
    const mainSelect = $('#model-main');
    const freeSelect = $('#model-free');
    const priceInput = $('#model-price');
    const monthSelect = $('#model-month');
    const devNInput = $('#model-dev-n');
    const devMaxInput = $('#model-dev-max');
    const devRatingInput = $('#model-dev-rating');
    const achInput = $('#model-ach');
    const langInput = $('#model-lang');
    const winBox = $('#model-win');
    const macBox = $('#model-mac');
    const linuxBox = $('#model-linux');
    const mpBox = $('#model-mp');
    const dlcBox = $('#model-dlc');
    const heads = $('#model-heads');
    const bandText = $('#model-band');
    const drivers = $('#model-drivers');
    const explain = $('#model-explain');
    const presets = $('#model-presets');
    const ladder = $('#model-ladder');

    if (!model || !model.heads || typeof window.ModelLabA1 === 'undefined') {
      root.classList.add('is-missing');
      prob.textContent = '—';
      verdict.textContent = '模型文件尚未接通；页面不显示假概率。';
      note.textContent = '运行 scripts/train_a1.py 生成 data/ml/a1_model.json，再运行 scripts/build_model_bundle.py 后，本区自动出现试算。';
      const crystalBox = $('#model-3d');
      if (crystalBox) crystalBox.classList.add('is-unavailable');
      return;
    }

    const crystalCanvas = $('#model-3d-canvas');
    if (crystalCanvas && window.ModelCrystal3D) {
      window.ModelCrystal3D.init(crystalCanvas);
    }

    if (!mainSelect.options.length) {
      mainSelect.innerHTML = (model.genres || []).map((value) =>
        '<option value="' + esc(value) + '">' + esc(genreLabel(value)) + '</option>'
      ).join('');
    }
    if (!monthSelect.options.length) {
      monthSelect.innerHTML = Array.from({ length: 12 }, (_, i) =>
        '<option value="' + (i + 1) + '">' + (i + 1) + ' 月</option>'
      ).join('');
      monthSelect.value = '6';
    }

    const readInput = () => ({
      main_genre: mainSelect.value,
      is_free: Number(freeSelect.value) || 0,
      price: Number(priceInput.value) || 0,
      release_month: Number(monthSelect.value) || 6,
      dev_n: Math.max(0, Number(devNInput.value) || 0),
      dev_max_rev: Math.max(0, Number(devMaxInput.value) || 0),
      dev_mean_rating: Number(devRatingInput.value) || 0,
      achievements: Math.max(0, Number(achInput.value) || 0),
      langs: Math.max(1, Number(langInput.value) || 1),
      windows: winBox.checked ? 1 : 0,
      mac: macBox.checked ? 1 : 0,
      linux: linuxBox.checked ? 1 : 0,
      multiplayer: mpBox.checked ? 1 : 0,
      dlc_count: dlcBox.checked ? 1 : 0,
    });

    const FEATURE_LABELS = {
      dev_prior_n: '开发商历史作品数',
      dev_log_max_rev: '开发商最热作品评论量',
      dev_mean_rating: '开发商历史均分',
      achievements: '成就数',
      dlc_count: 'DLC 数',
      supported_languages_count: '语言数',
      price: '售价',
      is_free: '免费模式',
      release_month: '发售月份',
      windows: 'Windows',
      mac: 'Mac',
      linux: 'Linux',
      has_multiplayer: '多人/联机',
    };

    const contributions = (input) => {
      const hot = model.heads.hot;
      const feats = window.ModelLabA1.featurize(input);
      const rows = [];
      hot.features.forEach((name, i) => {
        const mean = Number((hot.scaler.mean || {})[name] || 0);
        const std = Number((hot.scaler.std || {})[name] || 1) || 1;
        const z = (Number(feats[name]) - mean) / std;
        const value = Number(hot.coef[i] || 0) * z;
        if (Math.abs(value) >= 0.02) {
          rows.push({ label: FEATURE_LABELS[name] || name, value: value });
        }
      });
      if (input.main_genre && input.main_genre !== hot.baseline_genre) {
        const idx = (hot.genres || []).indexOf(input.main_genre);
        if (idx > 0) {
          rows.push({ label: '主类型 · ' + genreLabel(input.main_genre), value: Number(hot.coef[hot.features.length + idx - 1] || 0) });
        }
      }
      return rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    };

    const renderDrivers = (rows) => {
      if (!rows.length) {
        drivers.innerHTML = '<p class="model-drivers__title">为什么是这个数</p>' +
          '<p class="model-drivers__empty">这次输入没有触发明显的正/负向特征，模型基本停在截距附近。</p>';
        return;
      }
      const max = Math.max.apply(null, rows.map((row) => Math.abs(row.value)).concat([0.01]));
      drivers.innerHTML = '<p class="model-drivers__title">为什么是这个数 <small>对数几率贡献，不是因果</small></p>' +
        rows.slice(0, 5).map((row) => {
          const width = Math.max(3, Math.round(Math.abs(row.value) / max * 100));
          const up = row.value >= 0;
          return '<div class="model-driver">' +
            '<span class="model-driver__name">' + esc(row.label) + '</span>' +
            '<i class="model-driver__track"><b class="' + (up ? 'is-up' : 'is-down') +
              '" style="width:' + width + '%"></b></i>' +
            '<b class="model-driver__value ' + (up ? 'is-up' : 'is-down') + '">' +
              (up ? '+' : '') + row.value.toFixed(2) + '</b>' +
          '</div>';
        }).join('');
    };

    const renderHeads = (pred) => {
      const cards = [];
      if (pred.long != null) {
        cards.push({
          kicker: '首年后长尾',
          value: (pred.long * 100).toFixed(1) + '%',
          hint: '第 13–36 个月评论量 ≥ 首年的 50%',
        });
      } else {
        cards.push({
          kicker: '首年后长尾',
          value: '未上线',
          hint: '需要满 36 个月的逐月曲线；本轮抓取被 Steam 限流，样本不足',
        });
      }
      cards.push({
        kicker: '同年口碑前 25%',
        value: '未上线',
        hint: '试过：测试 AUC 0.58、lift 1.4，信号太弱，只在线下记录，不单独立论',
      });
      heads.innerHTML = cards.map((card) =>
        '<div class="model-head">' +
          '<span>' + esc(card.kicker) + '</span>' +
          '<b>' + card.value + '</b>' +
          '<small>' + esc(card.hint) + '</small>' +
        '</div>'
      ).join('');
    };

    const renderLadder = (bins, activeBand) => {
      if (!ladder) return;
      if (!bins || !bins.length) { ladder.innerHTML = ''; return; }
      const maxHit = Math.max.apply(null, bins.map((b) => Number(b.hit_rate) || 0).concat([0.001]));
      const activeIdx = activeBand ? bins.indexOf(activeBand) : -1;
      ladder.innerHTML = '<p class="model-ladder__title">概率参照阶梯 <small>柱高 = 该档实测进 P90 比例，高亮为当前输入所在档</small></p>' +
        '<div class="model-ladder__bars">' +
        bins.map((b, i) => {
          const hit = Number(b.hit_rate) || 0;
          const h = Math.max(4, Math.round(hit / maxHit * 100));
          const on = i === activeIdx ? ' is-on' : '';
          return '<div class="ladder-col' + on + '">' +
            '<b>' + share(hit * 100) + '</b>' +
            '<i class="ladder-col__track"><i class="ladder-col__bar" style="height:' + h + '%"></i></i>' +
            '<span>中位 ' + fmt(b.rev_p50) + ' 条</span>' +
          '</div>';
        }).join('') + '</div>';
    };

    const render = () => {
      try {
        const input = readInput();
        const pred = window.ModelLabA1.predictAll(model, input);
        const hotModel = model.heads.hot;
        const m = (hotModel && hotModel.metrics_test) || {};
        const base = Number(m.base_rate || 0);
        const pct = Math.max(0, Math.min(100, (pred.hot || 0) * 100));
        prob.textContent = pct.toFixed(1) + '%';
        bar.style.width = pct.toFixed(1) + '%';
        mark.style.left = Math.max(0, Math.min(100, base * 100)).toFixed(1) + '%';
        const delta = (pct - base * 100).toFixed(1);
        verdict.textContent = (pct >= base * 100 ? '高于' : '低于') + '测试集基准的同年 P90 率 ' +
          Math.abs(delta) + ' 个百分点；概率是样本估计，不是保证，也不是因果。';

        if (pred.band) {
          bandText.textContent = '同概率段训练集实测：近 12 个月评论量中位 ' + fmt(pred.band.rev_p50) +
            ' 条、P90 ' + fmt(pred.band.rev_p90) + ' 条；这一档里 ' +
            share(pred.band.hit_rate * 100) + ' 真的进了同年 P90（该档 ' + fmt(pred.band.n) + ' 款）。';
        } else {
          bandText.textContent = '量级分箱未生成。';
        }

        renderLadder(model.magnitude_bins || [], pred.band);

        renderHeads(pred);
        const rows = contributions(input);
        renderDrivers(rows);
        if (window.ModelCrystal3D) {
          window.ModelCrystal3D.update({
            probability: pred.hot || 0,
            baseline: base,
            drivers: rows.slice(0, 5),
          });
        }
        const positives = rows.filter((row) => row.value > 0).slice(0, 2).map((row) => row.label);
        const negatives = rows.filter((row) => row.value < 0).slice(0, 2).map((row) => row.label);
        explain.textContent = '按这套输入，模型估计有 ' + pct.toFixed(1) +
          '% 的概率进入同年发布作品的前 10%（近 12 个月评论量）。' +
          (positives.length ? '往上推的是 ' + positives.join('、') + '；' : '') +
          (negatives.length ? '往下拉的是 ' + negatives.join('、') + '。' : '') +
          ' 这些是模型相关性，不是“类型决定成败”。';

        metrics.innerHTML = [
          ['测试样本', fmt(m.n)],
          ['测试正例', fmt(m.positives)],
          ['基准正例率', share(base * 100)],
          ['PR-AUC', m.pr_auc == null ? '—' : Number(m.pr_auc).toFixed(3)],
          ['ROC-AUC', m.roc_auc == null ? '—' : Number(m.roc_auc).toFixed(3)],
          ['Brier', m.brier == null ? '—' : Number(m.brier).toFixed(3)],
          ['Top10% 命中', m.top10_precision == null ? '—' : share(m.top10_precision * 100)],
          ['Lift@10%', m.top10_lift == null ? '—' : Number(m.top10_lift).toFixed(2) + '×'],
        ].map(([key, value]) => '<div><span>' + key + '</span><b>' + value + '</b></div>').join('');

        const sample = model.sample || {};
        note.textContent = '训练 2015–2021 / 验证 2022 / 测试 2023–2025；样本 ' + fmt(sample.n) + ' 款。' +
          ' 特征只用发售时可知道的东西：主类型、免费/付费、售价、发售月份、成就数、语言数、平台、多人、DLC，加上开发商历史战绩（此前作品最热评论量、历史均分、作品数）。' +
          ' 标签：热度=近 12 个月评论量 ≥ 同发布年 P90；口碑=同年好评率 ≥ P75（也训练过，但测试 AUC 0.58、lift 1.4，区分力太弱，没放到页面上）；长尾需要满 36 个月逐月曲线，本轮抓取被 Steam 限流、样本不足，暂不上线。' +
          ' 评论量来自 Steam appreviewhistogram（days=365，2026-11-20 抓取），好评率来自 Fronk 2026-09-08 快照。' +
          ' 页面推理用逻辑回归 + Platt 校准（测试 PR-AUC 0.269），HistGB 离线能到 0.446，但页面只做点积推理。';
      } catch (error) {
        console.error(error);
        prob.textContent = '—';
        verdict.textContent = '输入无法计算；请检查模型文件和输入值。';
      }
    };

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      render();
    });

    const presetData = {
      indie: {
        main: 'Indie', free: '0', price: '9.99', month: '6', devN: '0', devMax: '0', devRating: '80',
        ach: '10', lang: '2', win: true, mac: false, linux: false, mp: false, dlc: false,
      },
      veteran: {
        main: 'Action', free: '0', price: '19.99', month: '10', devN: '8', devMax: '90000', devRating: '88',
        ach: '50', lang: '10', win: true, mac: false, linux: false, mp: true, dlc: true,
      },
      liveops: {
        main: 'Action', free: '1', price: '0', month: '3', devN: '3', devMax: '20000', devRating: '82',
        ach: '0', lang: '14', win: true, mac: true, linux: false, mp: true, dlc: true,
      },
    };
    const setPresetActive = (key) => {
      $$('.model-presets button', presets).forEach((button) => {
        button.classList.toggle('is-active', button.dataset.preset === key);
      });
    };
    const applyPreset = (key) => {
      const preset = presetData[key];
      if (!preset) return;
      if (Array.prototype.some.call(mainSelect.options, (option) => option.value === preset.main)) {
        mainSelect.value = preset.main;
      }
      freeSelect.value = preset.free;
      priceInput.value = preset.price;
      monthSelect.value = preset.month;
      devNInput.value = preset.devN;
      devMaxInput.value = preset.devMax;
      devRatingInput.value = preset.devRating;
      achInput.value = preset.ach;
      langInput.value = preset.lang;
      winBox.checked = preset.win;
      macBox.checked = preset.mac;
      linuxBox.checked = preset.linux;
      mpBox.checked = preset.mp;
      dlcBox.checked = preset.dlc;
      setPresetActive(key);
      render();
    };
    presets.addEventListener('click', (event) => {
      const button = event.target.closest('[data-preset]');
      if (button) applyPreset(button.dataset.preset);
    });
    form.addEventListener('input', () => {
      setPresetActive('');
      render();
    });

    $('#model-reset').addEventListener('click', () => {
      mainSelect.value = model.genres.indexOf('Indie') !== -1 ? 'Indie' : (model.genres[0] || '');
      freeSelect.value = '0';
      priceInput.value = '14.99';
      monthSelect.value = '6';
      devNInput.value = '0';
      devMaxInput.value = '0';
      devRatingInput.value = '80';
      achInput.value = '0';
      langInput.value = '1';
      winBox.checked = true;
      macBox.checked = false;
      linuxBox.checked = false;
      mpBox.checked = false;
      dlcBox.checked = false;
      setPresetActive('');
      render();
    });
    render();
  }

  function initReputation() {
    const meta = state.repMatrix || {};
    const bandMap = {};
    (meta.bands || []).forEach((band) => { bandMap[band.key] = band; });
    const counts = {
      S: (bandMap.ge95 || {}).count || 0,
      A: (bandMap.b85 || {}).count || 0,
      B: (bandMap.b70 || {}).count || 0,
      C: (bandMap.lt70 || {}).count || 0,
    };
    const unrated = (bandMap.nr || {}).count || ((meta.unrated || {}).n) || 0;
    const total = meta.total_games || 155372;
    const wrap = $('#rep-grades');
    wrap.innerHTML = Object.keys(GRADE).map((key) => {
      const grade = GRADE[key];
      return '<button class="grade grade--' + key.toLowerCase() + (state.repGrade === key ? ' is-active' : '') + '" data-grade="' + key + '" type="button">' +
        '<b>' + key + '</b><span>' + grade.label + '</span><span>' + fmt(counts[key]) + ' 款 · 占全量 '
        + (counts[key] / total * 100).toFixed(1) + '%</span></button>';
    }).join('') +
      '<div class="grade grade--n" title="评论不足 10 条，好评率噪声太大，不参与分档"><b>—</b><span>无评级</span>'
      + '<span>' + fmt(unrated) + ' 款 · 占全量 ' + (unrated / total * 100).toFixed(1) + '%</span></div>';
    wrap.addEventListener('click', (event) => {
      const button = event.target.closest('[data-grade]');
      if (!button) return;
      state.repGrade = button.dataset.grade;
      $$('.grade').forEach((node) => node.classList.toggle('is-active', node === button));
      renderReputation(counts);
    });
    renderReputation(counts);
    renderReputationCloud();
    initRepMatrix();
    initDevTop();
    initRepScatter();
  }

  function renderReputationCloud() {
    const cloud = $('#rep-cloud');
    if (!cloud || !window.echarts) return;
    const data = state.tagCloud;
    const items = (data && data.items) || [];
    if (!items.length) {
      cloud.innerHTML = '<p class="dev-top__empty">标签数据未加载</p>';
      return;
    }
    const minR = Number(data.min_rating) || 60;
    const maxR = Number(data.max_rating) || 100;
    // 色阶：均分低=青，均分高=琥珀；样本不足 20 款的不着色，保持灰。
    const colorOf = (rating) => {
      if (rating == null) return 'rgba(126,149,166,.55)';
      const t = Math.max(0, Math.min(1, (rating - minR) / Math.max(1, maxR - minR)));
      // 中段整体往两极推，避免一半标签都糊成灰绿
      const k = 0.5 + (t - 0.5) * 1.35;
      const cold = [86, 182, 245];
      const warm = [255, 179, 64];
      const mix = cold.map((v, i) => Math.round(v + (warm[i] - v) * Math.max(0, Math.min(1, k))));
      return 'rgb(' + mix.join(',') + ')';
    };
    const tags = items.map((item) => ({
      name: item.name,
      value: item.count,
      textStyle: { color: colorOf(item.avg_rating) },
    }));
    const option = {
      animation: false,
      tooltip: {
        backgroundColor: 'rgba(8,16,24,.97)',
        borderColor: 'rgba(102,192,244,.4)',
        textStyle: { color: '#eaf4fb', fontSize: 11 },
        formatter: (params) => {
          const item = items.find((row) => row.name === params.name) || {};
          return '<b>#' + esc(params.name) + '</b><br>全量 ' + fmt(item.count || 0) + ' 款带这个标签'
            + '<br>其中 ' + fmt(item.n_rated || 0) + ' 款有真实好评率'
            + (item.avg_rating == null ? '<br>样本 <20 款，不算均分' : '<br>均分 ' + Number(item.avg_rating).toFixed(1) + ' 分');
        },
      },
      series: [{
        type: 'wordCloud',
        shape: 'circle',
        left: 'center',
        top: 'center',
        width: '96%',
        height: '96%',
        sizeRange: [14, 56],
        rotationRange: [0, 0],
        gridSize: 5,
        drawOutOfBound: false,
        textStyle: {
          fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
          fontWeight: 700,
        },
        emphasis: { textStyle: { textShadowBlur: 14, textShadowColor: 'rgba(102,192,244,.55)' } },
        data: tags,
      }],
    };
    let chart = window.echarts.getInstanceByDom(cloud);
    if (!chart) chart = window.echarts.init(cloud);
    chart.setOption(option, true);
    chart.off('click');
    chart.on('click', (params) => {
      const item = items.find((row) => row.name === params.name) || {};
      showTagResult(params.name, item.count || 0, item);
    });

    const pills = $('#tag-pills');
    if (pills) {
      pills.innerHTML = items.slice(0, 8).map((item) => '<button type="button" data-tag="' + esc(item.name) + '">#' + esc(item.name) + ' <b>' + fmt(item.count) + '</b></button>').join('');
      pills.querySelectorAll('[data-tag]').forEach((button) => {
        button.addEventListener('click', () => {
          pills.querySelectorAll('[data-tag]').forEach((node) => node.classList.toggle('is-active', node === button));
          const item = items.find((row) => row.name === button.dataset.tag) || {};
          showTagResult(button.dataset.tag, item.count || 0, item);
        });
      });
    }
  }

  function showTagResult(tag, sampleCount, item) {
    const result = $('#tag-result');
    if (!result) return;
    const rows = state.top500.filter((game) => String(game.sub_tags || '').includes(tag)).slice(0, 6);
    const ratingText = item && item.avg_rating != null
      ? '；其中 ' + fmt(item.n_rated || 0) + ' 款有真实好评率，均分 ' + Number(item.avg_rating).toFixed(1)
      : '；有真实好评率的样本不足 20 款，不算均分';
    const countText = rows.length
      ? 'TOP500 里找到 ' + rows.length + ' 款；全量带这个标签 ' + fmt(sampleCount) + ' 款' + ratingText + '。'
      : 'TOP500 里暂无代表作品；全量带这个标签 ' + fmt(sampleCount) + ' 款' + ratingText + '。';
    result.innerHTML = '<b>#' + esc(tag) + '</b> · ' + countText +
      (rows.length ? '<br>' + rows.map((game) => '<span class="tag-game">' + esc(game.name) + ' · ' + (Number(game.rating) ? Number(game.rating).toFixed(1) : '—') + '</span>').join('') : '');
  }

  function renderReputation(counts) {
    const list = $('#rep-list');
    const bands = (state.repTop && state.repTop.bands) || {};
    const rows = bands[state.repGrade] || [];
    list.innerHTML = rows.slice(0, 8).map((game) => (
      '<div class="rep-item"><span><b>' + esc(game.name) + '</b><small>' + esc(TYPE_CN[game.genre] || game.genre) + ' · 推荐 ' + compact.format(game.recommendations || 0) + '</small></span><span>' + Number(game.rating || 0).toFixed(1) + '</span></div>'
    )).join('') || '<div class="rep-item"><b>暂无该段位样本</b></div>';
    const gradesEl = $('#rep-grades');
    if (gradesEl) {
      const subtitle = gradesEl.parentElement && gradesEl.parentElement.querySelector('.grades-note');
      if (subtitle) subtitle.textContent = '全量 ' + fmt(counts.S + counts.A + counts.B + counts.C)
        + ' 款可评级，' + fmt(counts[state.repGrade] || 0) + ' 款落在 ' + state.repGrade
        + ' 档 · 下面是其中推荐数最高的 8 款';
    }
  }

  /* ---------- 2026-11-25 新增：四张图 + 查询页扩展 ---------- */
  const STACK_COLORS = ['#66c0f4', '#c7f36b', '#ffd166', '#b48cff', '#2ec4b6', '#ff9b8a',
    '#7fd1b9', '#f2c94c', '#8ea5b7', '#e07a5f', '#4f6d7a', '#3d5a80'];

  function chartOf(dom) {
    if (!dom || !window.echarts) return null;
    return window.echarts.getInstanceByDom(dom) || window.echarts.init(dom);
  }

  function emptyChart(dom, message) {
    if (!dom) return;
    dom.innerHTML = '<p class="dev-top__empty">' + message + '</p>';
  }

  function initTypeStack() {
    const data = state.typeStack;
    const dom = $('#cycle-stack');
    const note = $('#cycle-stack-note');
    if (!data || !data.rows || !data.rows.length) {
      emptyChart(dom, '类型演变数据未加载');
      if (note) note.textContent = '堆叠图数据缺失，未渲染。';
      return;
    }
    const chart = chartOf(dom);
    if (!chart) return;
    const series = data.series.map((key, index) => ({
      name: data.series_cn[index],
      type: 'line',
      stack: 'type',
      smooth: false,
      symbol: 'none',
      lineStyle: { width: 0.8, color: STACK_COLORS[index % STACK_COLORS.length] },
      areaStyle: { opacity: 0.82, color: STACK_COLORS[index % STACK_COLORS.length] },
      emphasis: { focus: 'series' },
      data: data.rows.map((row) => row.counts[index]),
    }));
    chart.setOption({
      backgroundColor: 'transparent',
      animationDuration: 500,
      grid: { left: 52, right: 18, top: 16, bottom: 34 },
      legend: { type: 'scroll', bottom: 0, textStyle: { color: '#8ea5b7', fontSize: 9 }, itemWidth: 8, itemHeight: 6 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(7,15,22,.96)',
        borderColor: 'rgba(102,192,244,.35)',
        textStyle: { color: '#e7f2fa', fontSize: 11 },
        formatter: (params) => {
          const year = params[0].axisValue;
          const row = data.rows.find((item) => String(item.year) === String(year));
          const lines = params.filter((p) => p.value > 0)
            .map((p) => p.marker + p.seriesName + '：' + fmt(p.value) + ' 款');
          return '<b>' + year + ' 年</b> 共 ' + (row ? fmt(row.total) : '—') + ' 款<br>' + lines.join('<br>');
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: data.rows.map((row) => String(row.year)),
        axisLabel: { color: '#8ea5b7', fontSize: 9 },
        axisLine: { lineStyle: { color: 'rgba(142,165,183,.24)' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        name: '上架款数',
        nameTextStyle: { color: '#8ea5b7', fontSize: 9 },
        axisLabel: { color: '#8ea5b7', fontSize: 9, formatter: (value) => compact.format(value) },
        splitLine: { lineStyle: { color: 'rgba(142,165,183,.12)' } },
      },
      series: series,
    }, true);
    if (note) {
      note.textContent = '口径：按主类型各计一次，各年各段相加等于当年上架款数（校验' +
        (data.checksum_ok ? '通过' : '未通过') + '）；「未归入」为没有任何大类命中的游戏。2025/2026 不进图。';
    }
  }

  function initYearRating() {
    const data = state.yearRating;
    const dom = $('#cycle-rating');
    const note = $('#cycle-rating-note');
    if (!data || !data.years || !data.years.length) {
      emptyChart(dom, '年度好评率数据未加载');
      if (note) note.textContent = '年度好评率数据缺失，未渲染。';
      return;
    }
    const chart = chartOf(dom);
    if (!chart) return;
    const small = data.years.filter((row) => row.n < 20).map((row) => row.year);
    chart.setOption({
      backgroundColor: 'transparent',
      animationDuration: 500,
      grid: { left: 52, right: 18, top: 16, bottom: 34 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(7,15,22,.96)',
        borderColor: 'rgba(102,192,244,.35)',
        textStyle: { color: '#e7f2fa', fontSize: 11 },
        formatter: (params) => {
          const item = params[0];
          const row = data.years.find((r) => String(r.year) === String(item.axisValue));
          if (!row) return item.axisValue;
          return '<b>' + item.axisValue + ' 年</b><br>平均好评率：' + row.avg_rating + '%<br>样本：'
            + fmt(row.n) + ' 款' + (row.n < 20 ? '（样本少，参考价值有限）' : '');
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: data.years.map((row) => String(row.year)),
        axisLabel: { color: '#8ea5b7', fontSize: 9 },
        axisLine: { lineStyle: { color: 'rgba(142,165,183,.24)' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        name: '好评率 %',
        min: 60,
        max: 95,
        nameTextStyle: { color: '#8ea5b7', fontSize: 9 },
        axisLabel: { color: '#8ea5b7', fontSize: 9 },
        splitLine: { lineStyle: { color: 'rgba(142,165,183,.12)' } },
      },
      series: [{
        name: '年度平均好评率',
        type: 'line',
        symbol: 'circle',
        symbolSize: 6,
        data: data.years.map((row) => ({
          value: row.avg_rating,
          itemStyle: { color: row.n < 20 ? '#8ea5b7' : '#c7f36b' },
          label: row.n < 20 ? { show: true, formatter: '样本少', color: '#8ea5b7', fontSize: 8 } : { show: false },
        })),
        lineStyle: { color: '#c7f36b', width: 1.6 },
        areaStyle: { color: 'rgba(199,243,107,.10)' },
      }],
    }, true);
    if (note) {
      note.textContent = '口径：全量 ' + (data.sample ? fmt(data.sample) : '56,484') + ' 款有真实好评率（评论 ≥10 条）的游戏按发售年份取均值；'
        + '2025/2026 快照好评率未稳定，不进曲线。'
        + (small.length ? '样本 <20 款的年份：' + small.join('、') + '。' : '2010—2024 每年样本都 ≥20 款。');
    }
  }

  function initPlatformShare() {
    const data = state.platformShare;
    const dom = $('#platform-share');
    const note = $('#platform-share-note');
    if (!data || !data.total) {
      emptyChart(dom, '平台数据未加载');
      if (note) note.textContent = '平台数据缺失，未渲染。';
      return;
    }
    const chart = chartOf(dom);
    if (!chart) return;
    const rows = [
      { name: 'Windows', value: data.windows, color: '#66c0f4' },
      { name: 'Mac', value: data.mac, color: '#c7f36b' },
      { name: 'Linux', value: data.linux, color: '#ffd166' },
      { name: '未知平台', value: data.unknown, color: '#5f788b' },
    ];
    chart.setOption({
      backgroundColor: 'transparent',
      animationDuration: 500,
      grid: { left: 66, right: 56, top: 16, bottom: 30 },
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(7,15,22,.96)',
        borderColor: 'rgba(102,192,244,.35)',
        textStyle: { color: '#e7f2fa', fontSize: 11 },
        formatter: (params) => '<b>' + params.name + '</b><br>' + fmt(params.data.count) + ' 款 · '
          + params.value.toFixed(1) + '%（占全量 155,372 款）',
      },
      xAxis: {
        type: 'value',
        max: 100,
        axisLabel: { color: '#8ea5b7', fontSize: 9, formatter: '{value}%' },
        splitLine: { lineStyle: { color: 'rgba(142,165,183,.12)' } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((row) => row.name),
        axisLabel: { color: '#cfe0ec', fontSize: 10 },
        axisLine: { lineStyle: { color: 'rgba(142,165,183,.24)' } },
        axisTick: { show: false },
      },
      series: [{
        type: 'bar',
        barWidth: 16,
        data: rows.map((row) => ({
          value: row.value / data.total * 100,
          count: row.value,
          name: row.name,
          itemStyle: { color: row.color, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: 'right',
            color: '#cfe0ec',
            fontSize: 9,
            formatter: (p) => p.value.toFixed(1) + '% · ' + compact.format(p.data.count) + ' 款',
          },
        })),
      }],
    }, true);
    if (note) {
      note.textContent = '口径：' + fmt(data.matched) + ' 款可判定平台（占全量 '
        + (data.matched / data.total * 100).toFixed(1) + '%），其余 ' + fmt(data.unknown)
        + ' 款 Fronk 快照未覆盖，单列「未知平台」。三平台可重叠，占比不可相加。';
    }
  }

  function initRepMatrix() {
    const data = state.repMatrix;
    const dom = $('#rep-matrix');
    const note = $('#rep-matrix-note');
    if (!data || !data.rows || !data.rows.length) {
      emptyChart(dom, '类型×好评率数据未加载');
      if (note) note.textContent = '热力图数据缺失，未渲染。';
      return;
    }
    const chart = chartOf(dom);
    if (!chart) return;
    const bands = data.bands.map((band) => band.label);
    const nrIndex = data.bands.findIndex((band) => band.key === 'nr');
    const ratedCols = nrIndex >= 0 ? data.bands.length - 1 : data.bands.length;
    const ratedCells = [];
    const nrCells = [];
    // 色阶只按四档计数定上限；“无评级”单独一列、固定中性灰，不参与比色
    const max = Math.max.apply(null, data.rows.map((row) => Math.max.apply(null, row.counts.slice(0, ratedCols))));
    data.rows.forEach((row, yi) => {
      row.counts.forEach((count, xi) => {
        const cell = { value: [xi, yi, count], row: row, xi: xi };
        if (nrIndex >= 0 && xi === nrIndex) nrCells.push(cell);
        else ratedCells.push(cell);
      });
    });
    chart.setOption({
      backgroundColor: 'transparent',
      animationDuration: 420,
      grid: { left: 78, right: 58, top: 14, bottom: 48 },
      tooltip: {
        backgroundColor: 'rgba(7,15,22,.96)',
        borderColor: 'rgba(102,192,244,.35)',
        textStyle: { color: '#e7f2fa', fontSize: 11 },
        formatter: (params) => {
          const xi = params.value[0];
          const row = data.rows[params.value[1]];
          const share = row && row.total ? (params.value[2] / row.total * 100).toFixed(1) : '0.0';
          if (nrIndex >= 0 && xi === nrIndex) {
            return row.name_cn + ' · 无评级<br>' + fmt(params.value[2]) + ' 款评论不足 10 条，占该类型全量 ' + share + '%';
          }
          return row.name_cn + ' · 好评率 ' + bands[xi] + '<br>' + fmt(params.value[2])
            + ' 款 · 占该类型全量 ' + share + '%';
        },
      },
      xAxis: {
        type: 'category',
        data: bands,
        axisLabel: { color: '#cfe0ec', fontSize: 9, margin: 8 },
        axisLine: { lineStyle: { color: 'rgba(142,165,183,.24)' } },
        axisTick: { show: false },
        splitArea: { show: false },
      },
      yAxis: {
        type: 'category',
        data: data.rows.map((row) => row.name_cn),
        axisLabel: { color: '#cfe0ec', fontSize: 10 },
        axisLine: { lineStyle: { color: 'rgba(142,165,183,.24)' } },
        axisTick: { show: false },
      },
      visualMap: {
        min: 0,
        max: max || 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 4,
        itemWidth: 9,
        itemHeight: 70,
        text: ['多', '少'],
        textStyle: { color: '#8ea5b7', fontSize: 9 },
        seriesIndex: 0,
        inRange: { color: ['#0b1a24', '#15445b', '#2f8fae', '#66c0f4', '#f2c94c'] },
      },
      series: [{
        type: 'heatmap',
        data: ratedCells,
        itemStyle: { borderColor: 'rgba(6,14,21,.8)', borderWidth: 2 },
        label: {
          show: true,
          color: '#eaf4fb',
          fontSize: 9,
          formatter: (params) => (params.value[2] ? fmt(params.value[2]) : '0'),
        },
        emphasis: { itemStyle: { borderColor: '#f2c94c', borderWidth: 1 } },
      }, {
        type: 'heatmap',
        data: nrCells,
        itemStyle: { color: 'rgba(142,165,183,.20)', borderColor: 'rgba(6,14,21,.8)', borderWidth: 2 },
        label: {
          show: true,
          color: '#9db2c4',
          fontSize: 9,
          formatter: (params) => (params.value[2] ? fmt(params.value[2]) : '—'),
        },
        emphasis: { itemStyle: { borderColor: '#8ea5b7', borderWidth: 1 } },
      }],
    }, true);
    if (note) note.textContent = data.note;
  }

  function initDevTop() {
    const data = state.devTop;
    const box = $('#dev-top');
    const note = $('#dev-top-note');
    if (!box) return;
    const items = data && Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      box.innerHTML = '<p class="dev-top__empty">开发商榜数据未加载：缺少可用的开发商字段。</p>';
      if (note) note.textContent = '未渲染，避免给出无依据排名。';
      return;
    }
    box.innerHTML = items.map((item, index) => {
      const rating = Number(item.avg_rating) || 0;
      const letter = (String(item.developer || '').match(/[A-Za-z0-9一-龥]/) || ['?'])[0].toUpperCase();
      const tier = rating >= 95 ? 'is-high' : rating >= 90 ? 'is-mid' : 'is-low';
      const barW = Math.max(3, Math.min(100, rating));
      return '<div class="dev-row">' +
        '<span class="dev-row__no">' + String(index + 1).padStart(2, '0') + '</span>' +
        '<span class="dev-row__avatar ' + tier + '">' + esc(letter) + '</span>' +
        '<span class="dev-row__name">' + esc(item.developer) + '<small>代表作：' + esc(item.top_game) + '</small></span>' +
        '<span class="dev-row__n">' + fmt(item.n) + ' 款</span>' +
        '<span class="dev-row__score"><b>' + rating.toFixed(1) + '</b>' +
          '<i class="dev-row__track"><i class="dev-row__fill" style="width:' + barW + '%"></i></i></span>' +
        '</div>';
    }).join('');
    if (note) {
      note.textContent = '口径：全量 ' + fmt((state.repMatrix && state.repMatrix.sample) || 0)
        + ' 款有真实好评率（评论 ≥10 条）的游戏里，共 ' + fmt(data.covered) + ' 个开发商名有记录，其中 '
        + fmt(data.eligible) + ' 家名下 ≥' + (data.threshold || 10) + ' 款可参与排名；按好评率均值降序。'
        + '门槛卡在这里是为了不让 2 款满分的小工作室冲上第一。';
    }
  }

  function initRepScatter() {
    const box = $('#rep-scatter');
    const note = $('#rep-scatter-note');
    if (!box) return;
    // rep_points 里每条是紧凑数组 [appid, name, price, rating, recommendations]
    const items = (state.repPoints || []).filter((row) => Number(row[2]) > 0 && Number(row[3]) > 0);
    if (!items.length) {
      emptyChart(box, '价格×好评率数据未加载');
      if (note) note.textContent = '没有可用的付费样本价格，未渲染。';
      return;
    }
    const chart = chartOf(box);
    if (!chart) return;
    const prices = items.map((row) => Number(row[2])).sort((a, b) => a - b);
    const p99 = prices[Math.floor(prices.length * 0.99)] || 60;
    const kept = items.filter((row) => Number(row[2]) <= p99);
    const dropped = items.length - kept.length;
    // 近 5 万个点：底图用 large 模式一次画完，热门款另起一层金色，避免逐点 symbolSize 拖慢渲染
    const base = kept.map((row) => [Number(row[2]), Number(row[3]), Number(row[4]) || 0, row[1], row[0]]);
    const hot = kept.filter((row) => Number(row[4]) >= 100000);
    chart.setOption({
      backgroundColor: 'transparent',
      animation: false,
      grid: { left: 56, right: 30, top: 18, bottom: 44 },
      tooltip: {
        backgroundColor: 'rgba(7,15,22,.96)',
        borderColor: 'rgba(102,192,244,.35)',
        textStyle: { color: '#e7f2fa', fontSize: 11 },
        trigger: 'item',
        formatter: (params) => '<b>' + esc(params.value[3] || '') + '</b><br>价格 $' + Number(params.value[0]).toFixed(2)
          + '<br>好评率 ' + Number(params.value[1]).toFixed(1) + '%<br>推荐 ' + fmt(params.value[2] || 0),
      },
      xAxis: {
        type: 'value',
        max: Math.ceil(p99),
        axisLabel: { color: '#8ea5b7', fontSize: 9, formatter: '${value}' },
        splitLine: { lineStyle: { color: 'rgba(142,165,183,.12)' } },
      },
      yAxis: {
        type: 'value',
        min: 20,
        max: 100,
        axisLabel: { color: '#8ea5b7', fontSize: 9 },
        splitLine: { lineStyle: { color: 'rgba(142,165,183,.12)' } },
      },
      series: [
        {
          name: '全部付费口碑样本',
          type: 'scatter',
          large: true,
          largeThreshold: 2000,
          symbolSize: 4,
          data: base,
          itemStyle: { color: 'rgba(102,192,244,.52)', borderWidth: 0 },
          emphasis: { disabled: true },
          z: 2,
        },
        {
          name: '热门款（推荐 ≥10 万）',
          type: 'scatter',
          symbolSize: 9,
          data: hot.map((row) => [Number(row[2]), Number(row[3]), Number(row[4]) || 0, row[1], row[0]]),
          itemStyle: { color: '#f2c94c', opacity: .9, borderColor: 'rgba(6,14,21,.7)', borderWidth: 1 },
          emphasis: { focus: 'self', itemStyle: { opacity: 1, borderColor: '#fff', borderWidth: 1 } },
          z: 3,
        },
      ],
    }, true);
    if (note) {
      note.textContent = '口径：横轴价格 USD，纵轴好评率；全部 ' + fmt(kept.length) + ' 款有价（price>0）的付费口碑样本都画了，'
        + '免费游戏不在此图；密集点用 ECharts large 模式绘制，金色另起一层 = 推荐 ≥10 万的热门款；'
        + '价格超过 P99（$' + Math.ceil(p99) + '）的 ' + dropped + ' 款未画，避免拉扁坐标。'
        + '价格是离散档位、不是连续变量，纵向散开说明同价位口碑差异极大，贵的并不更好。';
    }
  }

  function priceBand(row) {
    if (row.is_free) return 'free';
    if (row.price_unknown) return 'unknown';
    const value = Number(row.price) || 0;
    if (!value) return 'unknown';
    if (value <= 5) return '0-5';
    if (value <= 15) return '5-15';
    if (value <= 30) return '15-30';
    return '30+';
  }

  function ratingBand(value) {
    const rating = Number(value) || 0;
    if (!rating) return 'none';
    if (rating < 70) return 'lt70';
    if (rating < 85) return '70-85';
    if (rating < 95) return '85-95';
    return 'ge95';
  }

  function initArchive() {
    const genres = Array.from(new Set(state.top500.map((row) => row.main_genre).filter(Boolean))).sort();
    const select = $('#archive-genre');
    select.innerHTML = '<option value="">全部大类</option>' + genres.map((genre) => '<option value="' + esc(genre) + '">' + esc(TYPE_CN[genre] || genre) + '</option>').join('');
    const input = $('#archive-search');
    const platformSel = $('#archive-platform');
    const priceSel = $('#archive-price');
    const ratingSel = $('#archive-rating');
    const detailBox = $('#archive-detail');
    const enrich = (state.archiveEnrich && state.archiveEnrich.items) || {};
    // 同类型均值：直接用全量口碑口径（rep_matrix 的 genre_stats），不再依赖旧 1,964 明细
    const genreStats = (state.repMatrix && state.repMatrix.genre_stats) || {};

    const renderDetail = (game) => {
      if (!detailBox) return;
      const extra = enrich[String(game.appid)] || {};
      const dev = extra.developers || '';
      const platforms = extra.platforms || [];
      const playtime = extra.median_playtime != null ? extra.median_playtime : null;
      const stat = genreStats[game.main_genre] || null;
      const rating = Number(game.rating) || 0;
      const avgRating = stat ? Number(stat.avg_rating) || 0 : 0;
      const rowPrice = Number(game.price) || 0;
      const genreAvgPrice = stat ? Number(stat.avg_price) || 0 : 0;
      const ratingCls = rating && avgRating ? (rating >= avgRating ? 'is-up' : 'is-down') : '';
      const priceCls = rowPrice && genreAvgPrice ? (rowPrice >= genreAvgPrice ? 'is-up' : 'is-down') : '';
      detailBox.hidden = false;
      detailBox.innerHTML =
        '<div class="archive-detail__head"><b>' + esc(game.name) + '</b><span>APP ' + game.appid
        + ' · ' + esc(TYPE_CN[game.main_genre] || game.main_genre) + ' · ' + (game.year || '年份未知') + '</span></div>' +
        '<div class="archive-detail__grid">' +
        '<div class="archive-detail__cell"><span>价格</span><b class="' + priceCls + '">' + price(game.price) + '</b></div>' +
        '<div class="archive-detail__cell"><span>好评率</span><b class="' + ratingCls + '">'
        + (rating ? rating.toFixed(1) + '%' : '快照未收录') + '</b></div>' +
        '<div class="archive-detail__cell"><span>中位游戏时长</span><b>'
        + (playtime != null ? fmt(playtime) + ' 分钟' : '暂无') + '</b></div>' +
        '<div class="archive-detail__cell"><span>开发商</span><b>' + (dev ? esc(dev) : '暂无') + '</b></div>' +
        '<div class="archive-detail__cell"><span>平台</span><b>' + (platforms.length ? esc(platforms.join(' / ')) : '暂无') + '</b></div>' +
        '<div class="archive-detail__cell"><span>推荐数</span><b>' + fmt(game.recommendations || 0) + '</b></div>' +
        '</div>' +
        '<p class="archive-detail__note">同类型均值（' + esc(TYPE_CN[game.main_genre] || game.main_genre) + ' · 该类型全量 '
        + (stat ? fmt(stat.n_all) + ' 款，其中 ' + fmt(stat.n) + ' 款可评级' : '无样本') + '）：好评率 '
        + (avgRating ? avgRating.toFixed(1) + '%' : '—') + '，均价 '
        + (genreAvgPrice ? '$' + genreAvgPrice.toFixed(2) : '—（该类型都是免费）') + '。'
        + (rating && avgRating ? (rating >= avgRating ? '本作高于同类均值。' : '本作低于同类均值。') : '')
        + '好评率与开发商/平台/时长同源 Fronk 2026-09-08 快照（和 06 节同一套计数）；快照里没有的款显示“快照未收录”，不补估分。</p>';
      detailBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };

    const render = () => {
      const query = input.value.trim().toLowerCase();
      const rows = state.top500.filter((row) => {
        if (state.archiveFilters.genre && row.main_genre !== state.archiveFilters.genre) return false;
        if (state.archiveFilters.platform) {
          const extra = enrich[String(row.appid)] || {};
          const platforms = extra.platforms || [];
          if (state.archiveFilters.platform === '__unknown') {
            if (platforms.length) return false;
          } else if (platforms.indexOf(state.archiveFilters.platform) < 0) {
            return false;
          }
        }
        if (state.archiveFilters.price && priceBand(row) !== state.archiveFilters.price) return false;
        if (state.archiveFilters.rating && ratingBand(row.rating) !== state.archiveFilters.rating) return false;
        if (!query) return true;
        return String(row.name).toLowerCase().includes(query) || String(row.appid).includes(query);
      });
      const body = $('#archive-body');
      body.innerHTML = rows.slice(0, 500).map((row, index) => (
        '<tr data-appid="' + row.appid + '"><td class="dim">' + String(index + 1).padStart(3, '0') + '</td>' +
        '<td><span class="archive-game"><img class="game-thumb" src="https://cdn.akamai.steamstatic.com/steam/apps/' + row.appid + '/header.jpg" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'"><span>' + esc(row.name) + '</span></span></td><td>' + esc(TYPE_CN[row.main_genre] || row.main_genre) + '</td>' +
        '<td class="dim">' + (row.year || '—') + '</td><td class="gold">' + price(row.price) + '</td>' +
        '<td>' + (row.rating ? Number(row.rating).toFixed(1) + '%' : '—') + '</td>' +
        '<td class="gold">' + compact.format(row.recommendations || 0) + '</td></tr>'
      )).join('') || '<tr><td colspan="7" class="dim">当前条件下 0 款，放宽一个条件再试。</td></tr>';
      $('#archive-count').textContent = fmt(rows.length) + ' / ' + fmt(state.top500.length) + ' 条';
      if (!rows.length || !state.archiveFilters.genre) {
        // 条件变化后旧详情卡可能对新结果不成立，先收起
        if (detailBox) detailBox.hidden = true;
      }
    };
    input.addEventListener('input', render);
    select.addEventListener('change', () => { state.archiveFilters.genre = select.value; render(); });
    if (platformSel) platformSel.addEventListener('change', () => { state.archiveFilters.platform = platformSel.value; render(); });
    if (priceSel) priceSel.addEventListener('change', () => { state.archiveFilters.price = priceSel.value; render(); });
    if (ratingSel) ratingSel.addEventListener('change', () => { state.archiveFilters.rating = ratingSel.value; render(); });
    $('#archive-body').addEventListener('click', (event) => {
      const row = event.target.closest('tr[data-appid]');
      if (!row) return;
      const game = state.top500.find((item) => Number(item.appid) === Number(row.dataset.appid));
      if (!game) return;
      $('#archive-body').querySelectorAll('tr.is-active').forEach((tr) => tr.classList.remove('is-active'));
      row.classList.add('is-active');
      renderDetail(game);
    });
    render();
  }

  function openDossier(genre, focusTag) {
    const row = typeOf(genre);
    if (!row) return;
    state.selectedGenre = genre;
    setStageGlow(genre);
    $('#dossier').classList.add('is-open');
    $('#dossier').setAttribute('aria-hidden', 'false');
    $('#dossier-backdrop').classList.add('is-open');
    $('#dossier-kicker').textContent = 'ROLE FILE · ' + String(CHARACTER_ORDER.indexOf(genre) + 1).padStart(2, '0');
    $('#dossier-glyph').textContent = genre === '其他' ? '?' : genre.slice(0, 1);
    $('#dossier-name').textContent = row.name_cn || TYPE_CN[genre] || genre;
    $('#dossier-en').textContent = (row.name || genre).toUpperCase() + ' · ' + fmt(row.count) + ' GAMES';
    $('#dossier-count').textContent = fmt(row.count);
    $('#dossier-share').textContent = share(row.share);
    $('#dossier-price').textContent = price(row.avgPrice);
    $('#dossier-rating').textContent = row.avgRating ? Number(row.avgRating).toFixed(1) + '%' : '—';
    ensureDossierNote();
    renderDossierTrend(genre);
    renderDossierTags(genre, focusTag);
    renderDossierGames(genre, focusTag);
  }

  function closeDossier() {
    $('#dossier').classList.remove('is-open');
    $('#dossier').setAttribute('aria-hidden', 'true');
    $('#dossier-backdrop').classList.remove('is-open');
    setStageGlow(null);
  }

  function renderDossierTrend(genre) {
    const chart = window.echarts && window.echarts.getInstanceByDom($('#dossier-trend'));
    const source = (state.agg.type_x_year || []).find((row) => row.name === genre);
    const values = source ? source.values : {};
    const years = [];
    for (let year = 2010; year <= 2025; year += 1) years.push(String(year));
    const option = {
      animation: false,
      grid: { left: 28, right: 8, top: 12, bottom: 20 },
      xAxis: { type: 'category', data: years, axisLabel: { color: '#9a8062', fontSize: 7, interval: 3 }, axisLine: { show: false }, axisTick: { show: false } },
      yAxis: { type: 'value', axisLabel: { color: '#9a8062', fontSize: 7 }, splitLine: { lineStyle: { color: 'rgba(36,31,24,.09)' } } },
      tooltip: { trigger: 'axis', backgroundColor: 'rgba(36,31,24,.95)', textStyle: { color: '#f8efd9', fontSize: 10 } },
      series: [{ type: 'line', data: years.map((year) => Number(values[year]) || 0), symbol: 'none', lineStyle: { color: '#c4583b', width: 1.6 }, areaStyle: { color: 'rgba(196,88,59,.18)' } }],
    };
    if (chart) chart.setOption(option, true);
    else if (window.echarts) window.echarts.init($('#dossier-trend')).setOption(option);
  }

  function renderDossierTags(genre, focusTag) {
    const tags = ((state.agg.sub_tag_dist[genre] || []).slice(0, 12));
    const wrap = $('#dossier-tags');
    wrap.innerHTML = tags.map((item) => '<button class="chip" data-tag="' + esc(item.tag) + '">' + esc(item.tag) + '<b>' + fmt(item.count) + '</b></button>').join('') || '<span class="dossier__note">该类型暂无小标签统计</span>';
    wrap.querySelectorAll('[data-tag]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.tag === focusTag);
      button.addEventListener('click', () => {
        $('#dossier-tags').querySelectorAll('[data-tag]').forEach((node) => node.classList.toggle('is-active', node === button));
        renderDossierGames(genre, button.dataset.tag);
      });
    });
  }

  function renderDossierGames(genre, focusTag) {
    const games = typeGames(genre);
    const rows = games.filter((game) => Number(game.recommendations) > 0 && game.rating != null && (!focusTag || String(game.sub_tags || '').includes(focusTag)));
    const wrap = $('#dossier-games');
    $('#dossier-games-count').textContent = rows.length + ' 款 · 按推荐数';
    if (!rows.length) {
      const tagRow = (state.agg.sub_tag_dist[genre] || []).find((item) => item.tag === focusTag);
      const totalTag = tagRow ? Number(tagRow.count) : 0;
      wrap.innerHTML = '<div class="dossier__note">' + (totalTag
        ? 'TOP 榜内暂无代表作品（全量 ' + fmt(totalTag) + ' 款，未进前 50）'
        : '该小标签下无匹配游戏') + '</div>';
      return;
    }
    wrap.innerHTML = rows.slice(0, 6).map((game) => (
      '<a class="game-row" href="' + esc(game.url || '#') + '" target="_blank" rel="noreferrer"><img class="game-thumb game-thumb--row" src="https://cdn.akamai.steamstatic.com/steam/apps/' + game.appid + '/header.jpg" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'"><span><b>' + esc(game.name) + '</b><small>' + esc(game.genres || '') + ' · ' + (game.year || '年份未知') + '</small></span><span>' + (game.rating ? Number(game.rating).toFixed(1) : '—') + '</span></a>'
    )).join('');
  }

  function ensureDossierNote() {
    if ($('#dossier-tags-note')) return;
    const tags = $('#dossier-tags');
    if (!tags) return;
    const note = document.createElement('p');
    note.id = 'dossier-tags-note';
    note.className = 'dossier__note';
    note.textContent = '类型统计与代表作品按 Steam 多主类型归属，数量可重叠；小标签数量基于描述关键词推断，非官方精确值';
    tags.insertAdjacentElement('afterend', note);
  }

  function initArchiveGenreScroll() {
    $$('.char').forEach((button) => {
      if (button.dataset.genre) button.addEventListener('mouseleave', () => setStageGlow(null));
    });
    $('#dossier-close').addEventListener('click', closeDossier);
    $('#dossier-backdrop').addEventListener('click', closeDossier);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeDossier();
    });
  }

  function initCycle() {
    const box = $('#cycle-chart');
    if (!box || !window.echarts || !state.agg) return;
    const years = (state.agg.type_x_year_years || []).filter((y) => /^\d+$/.test(y) && Number(y) >= 2010 && Number(y) <= 2024);
    const rows = (state.agg.type_x_year || []).filter((row) => row.name !== '其他');
    if (!years.length || !rows.length) return;
    const counts = rows.map((row) => years.map((year) => Number(row.values[year]) || 0));
    const yearlyTotal = years.map((_, xi) => counts.reduce((sum, row) => sum + row[xi], 0));
    const maxCount = Math.max(...counts.flat());
    let mode = 'share';
    const chart = window.echarts.init(box);

    function render() {
      const data = [];
      rows.forEach((row, yi) => years.forEach((year, xi) => {
        const count = counts[yi][xi];
        const share = yearlyTotal[xi] ? (count / yearlyTotal[xi]) * 100 : 0;
        data.push({
          value: [xi, yi, mode === 'share' ? Number(share.toFixed(1)) : count],
          raw: count,
          share: share,
          year: year,
          row: yi,
        });
      }));
      const max = mode === 'share'
        ? Math.max(...data.map((item) => item.value[2]))
        : maxCount;
      chart.setOption({
        backgroundColor: 'transparent',
        animationDuration: 420,
        grid: { left: 86, right: 44, top: 18, bottom: 56 },
        tooltip: {
          backgroundColor: 'rgba(7, 15, 22, .96)',
          borderColor: 'rgba(102, 192, 244, .35)',
          textStyle: { color: '#e7f2fa', fontSize: 11 },
          formatter: (params) => {
            const item = data[params.dataIndex];
            const row = rows[item.row];
            return row.name_cn + ' · ' + item.year + '<br>上架：' + item.raw.toLocaleString('en-US') + ' 款<br>份额：' + item.share.toFixed(1) + '%';
          },
        },
        xAxis: {
          type: 'category',
          data: years,
          axisLabel: { color: '#8ea5b7', fontSize: 9, rotate: 45 },
          axisLine: { lineStyle: { color: 'rgba(142, 165, 183, .24)' } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'category',
          data: rows.map((row) => row.name_cn),
          axisLabel: { color: '#cfe0ec', fontSize: 10 },
          axisLine: { lineStyle: { color: 'rgba(142, 165, 183, .24)' } },
          axisTick: { show: false },
        },
        visualMap: {
          min: 0,
          max: max || 1,
          calculable: false,
          orient: 'vertical',
          right: 4,
          top: 'center',
          itemWidth: 9,
          itemHeight: 88,
          text: mode === 'share' ? ['份额高', '份额低'] : ['上架多', '上架少'],
          textStyle: { color: '#8ea5b7', fontSize: 9 },
          inRange: { color: ['#0b1a24', '#15445b', '#2f8fae', '#66c0f4', '#f2c94c'] },
        },
        series: [{
          type: 'heatmap',
          data: data,
          itemStyle: { borderColor: 'rgba(6, 14, 21, .8)', borderWidth: 2 },
          emphasis: { itemStyle: { borderColor: '#f2c94c', borderWidth: 1 } },
        }],
      }, true);
    }

    $('#cycle-top').innerHTML = rows.map((row) => {
      const first = Number(row.values[years[0]]) || 0;
      const last = Number(row.values[years[years.length - 1]]) || 0;
      return { name: row.name_cn, delta: last - first, last: last };
    }).sort((a, b) => b.delta - a.delta).slice(0, 4).map((row, index) => (
      '<li><span>' + String(index + 1).padStart(2, '0') + '</span><b>' + esc(row.name) + '</b><em>+' + row.delta.toLocaleString('en-US') + '</em></li>'
    )).join('');

    $$('[data-cycle-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        mode = button.dataset.cycleMode;
        $$('[data-cycle-mode]').forEach((node) => node.classList.toggle('is-on', node === button));
        render();
      });
    });
    chart.on('click', (params) => {
      const item = data[params.dataIndex];
      if (item) openDossier(rows[item.row].name);
    });
    window.addEventListener('resize', () => chart.resize());
    render();
  }

  function renderSensitivity() {
    const box = $('#sensitivity');
    const rows = (state.repMatrix && state.repMatrix.thresholds) || [];
    if (!box || !rows.length) return;
    const lines = rows.map((row) => '≥' + row.min + ' 评：S ' + fmt(row.S) + ' / A ' + fmt(row.A)
      + ' / B ' + fmt(row.B) + ' / C ' + fmt(row.C) + '（n=' + fmt(row.n) + '，占全量 ' + row.share + '%）');
    const base = rows.find((row) => row.min === 10);
    box.textContent = '门槛敏感性：' + lines.join('；') + '。门槛从 1 提到 50 条，样本从 '
      + fmt(rows[0].n) + ' 掉到 ' + fmt(rows[rows.length - 1].n) + ' 款，但 S/A/B/C 的相对形状基本不变；'
      + (base ? '本页取 ≥10 条（' + fmt(base.n) + ' 款），是“样本够大”和“不留噪声”之间的折中。' : '');
  }

  function initNav() {
    const links = $$('.topnav a');
    const wings = ['brief', 'lobby', 'cycle', 'season', 'price', 'reputation', 'archive'].map((id) => document.getElementById(id)).filter(Boolean);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        links.forEach((link) => link.classList.toggle('is-active', link.getAttribute('href') === '#' + visible.target.id));
      }, { rootMargin: '-30% 0px -55% 0px', threshold: [0.05, 0.3, 0.6] });
      wings.forEach((wing) => observer.observe(wing));

      // 单独一个宽松的观察器：wing 一进入视口大半就加 is-live，触发两侧角色入场
      const enterObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.classList.add('is-live');
        });
      }, { rootMargin: '0px 0px -15% 0px', threshold: 0.2 });
      wings.forEach((wing) => enterObserver.observe(wing));
    }
  }

  function bindEnter() {
    const print = $('#print-report');
    if (print) print.addEventListener('click', () => window.print());
    const button = $('#enter-hall');
    if (!button) return;
    button.addEventListener('click', () => {
      hideBoot();
      const stage = $('#hall-stage');
      if (stage) stage.classList.add('is-live');
      $('#brief').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // 封面放大：用 fixed 预览层，不改变表格/榜单布局，也不会被 overflow 裁切。
  function initThumbZoom() {
    if ($('.thumb-zoom')) return;
    const box = document.createElement('div');
    box.className = 'thumb-zoom';
    box.setAttribute('aria-hidden', 'true');
    const image = document.createElement('img');
    image.alt = '';
    box.appendChild(image);
    document.body.appendChild(box);

    const move = (event) => {
      const width = 360;
      const height = 190;
      // 跟随鼠标：右下偏移；靠边时翻到左侧/上方，保证不出视口。
      let left = event.clientX + 18;
      let top = event.clientY + 18;
      if (left + width > window.innerWidth - 12) left = event.clientX - width - 18;
      if (top + height > window.innerHeight - 12) top = event.clientY - height - 18;
      box.style.left = Math.max(12, left) + 'px';
      box.style.top = Math.max(12, top) + 'px';
    };

    const hide = () => box.classList.remove('is-visible');

    document.addEventListener('pointerover', (event) => {
      const target = event.target instanceof Element ? event.target.closest('.arena-thumb, .game-thumb, .new-release__thumb') : null;
      if (!target || !target.getAttribute('src')) return;
      image.src = target.currentSrc || target.src;
      box.classList.add('is-visible');
      move(event);
    });
    document.addEventListener('pointermove', (event) => {
      if (box.classList.contains('is-visible')) move(event);
    });
    document.addEventListener('pointerout', (event) => {
      if (event.target instanceof Element && event.target.closest('.arena-thumb, .game-thumb, .new-release__thumb')) hide();
    });
    window.addEventListener('scroll', hide, { passive: true });
  }

  function resizePrintCharts() {
    if (!window.echarts) return;
    $$('.chart, .cycle__chart, #dossier-trend').forEach((node) => {
      const chart = window.echarts.getInstanceByDom(node);
      if (chart) chart.resize();
    });
  }

  window.addEventListener('beforeprint', resizePrintCharts);
  window.addEventListener('afterprint', resizePrintCharts);

  async function init() {
    bindEnter();
    initBootVideo();
    initThumbZoom();
    initArchiveGenreScroll();
    try {
      const [agg, reviews, top500, online, newReleases, model, typeStack, yearRating, platformShare,
        repMatrix, devTop, repPoints, repTop, tagCloud, archiveEnrich] = await Promise.all([
        loadData('/api/market/agg', 'data/market/market_agg.json', 'agg'),
        loadData('/api/market/reviews', 'data/market/reviews_enriched.json', 'reviews'),
        loadData('/api/market/top500', 'data/market/top500.json', 'top500'),
        loadData('/api/online', 'data/online.json', 'online').catch(() => ({ top: [] })),
        loadData('/api/new-releases', 'data/new_releases.json', 'newReleases').catch(() => ({ items: [] })),
        loadData('/api/ml/model', 'data/ml/model.json', 'model').catch(() => null),
        loadData('/api/market/type-stack', 'data/market/type_stack.json', 'typeStack').catch(() => null),
        loadData('/api/market/year-rating', 'data/market/year_rating.json', 'yearRating').catch(() => null),
        loadData('/api/market/platform-share', 'data/market/platform_share.json', 'platformShare').catch(() => null),
        loadData('/api/market/rep-matrix', 'data/market/rep_matrix.json', 'repMatrix').catch(() => null),
        loadData('/api/market/dev-top', 'data/market/dev_top.json', 'devTop').catch(() => null),
        loadData('/api/market/rep-points', 'data/market/rep_points.json', 'repPoints').catch(() => null),
        loadData('/api/market/rep-top', 'data/market/rep_top.json', 'repTop').catch(() => null),
        loadData('/api/market/tag-cloud', 'data/market/tag_cloud.json', 'tagCloud').catch(() => null),
        loadData('/api/market/archive-enrich', 'data/market/archive_enrich.json', 'archiveEnrich').catch(() => null),
      ]);
      state.agg = agg;
      state.reviews = reviews.items || [];
      state.top500 = top500;
      state.online = online;
      state.newReleases = newReleases;
      state.model = model;
      state.typeStack = typeStack;
      state.yearRating = yearRating;
      state.platformShare = platformShare;
      state.repMatrix = repMatrix;
      state.devTop = devTop;
      state.repPoints = (repPoints && repPoints.items) || [];
      state.repTop = repTop;
      state.tagCloud = tagCloud;
      state.archiveEnrich = archiveEnrich;
      if (!window.__INTRO_3D_ACTIVE__) $('#boot-hint').textContent = '已接通 155,372 款全量快照 · 拖动旋转 · 滚轮缩放 · 点击进入';
      initMeta();
      initLobby();
      initCycle();
      initTypeStack();
      initYearRating();
      initPlatformShare();
      initSeason();
      initPrice();
      initOnline();
      initNewReleases();
      initModelLab();
      initReputation();
      renderSensitivity();
      initArchive();
      initNav();
      window.setTimeout(() => {
        if (!window.__INTRO_3D_ACTIVE__) {
          $('#boot-hint').textContent = '已接通 155,372 款全量快照 · 拖动旋转 · 滚轮缩放 · 点击进入';
        }
      }, 400);
    } catch (error) {
      console.error(error);
      setBootError('数据未接通：请用 VSCode Live Server 打开本页，或在项目根目录运行 node server.js 后访问 http://localhost:8081/');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
