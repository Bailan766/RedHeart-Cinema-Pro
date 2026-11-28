const $ = id => document.getElementById(id);
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { toast('本地存储空间不足'); } }
function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }
function icon(name) { const node = lucide.createElement(lucide.icons[name]); node.setAttribute('aria-hidden', 'true'); return node; }
function image(src) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = src || '/logo.png'; img.addEventListener('error', () => { img.classList.add('image-fallback'); img.src = '/logo.png'; }, { once: true }); return img; }
function duration(seconds) { const n = Math.max(0, Math.floor(Number(seconds) || 0)); const parts = [Math.floor(n / 60) % 60, n % 60].map(x => String(x).padStart(2, '0')); if (n >= 3600) parts.unshift(Math.floor(n / 3600)); return parts.join(':'); }
function formatCount(n) { const num = Math.max(0, Number(n) || 0); return num >= 10000 ? (num / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(num); }
function toast(message) { $('toast').textContent = message; $('toast').classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').classList.remove('show'), 2400); }
const storedFavorites = read('hx_favorites', []);
const storedHistory = read('hx_history', []);
const state = {
  page: 'explore', mode: 'classify', category: 2, sort: 1, query: '', pageNumber: 1, lastId: 0,
  videos: [], favorites: Array.isArray(storedFavorites) ? storedFavorites : [], history: Array.isArray(storedHistory) ? storedHistory : [],
  progress: read('hx_progress', {}), library: 'favorites', playlist: [], current: null, loading: false, requestId: 0, hasMore: true,
  minimized: false, shortSession: false, loadMoreError: false, stoppingPlayer: false,
  recState: RedHeartRec.normalizeState(read(RedHeartRec.STORAGE_KEY, null)),
  recProfile: null, recFocusTag: '', recSeed: 0,
  settings: Object.assign({ autoNext: true, resume: true, prefetch: true, personalize: true, speed: 1 }, read('hx_settings', {}))
};
let art = null;
let hls = null;
let requestController = null;
let relatedController = null;
let restoreFocus = null;
let savedSecond = -1;
let gateFromSettings = false;
let gesturesBound = false;
let activeWatch = { video: null, maxSec: 0 };
const titles = { classify: '值得一看', brush: '为你推荐', short: '短片时刻', free: '限免精选', hot: '正在热播', search: '搜索结果' };
const subtitles = { classify: '精选内容，随心发现', brush: '发现下一份喜欢', short: '短暂片刻，也有精彩', free: '此刻免费，尽情观看', hot: '大家正在看的内容' };
function isPersonalBrush() { return state.mode === 'brush' && state.settings.personalize; }
function refreshRecProfile() {
  state.recProfile = RedHeartRec.buildProfile({
    favorites: state.favorites,
    history: state.history,
    progress: state.progress,
    recState: state.recState
  });
  return state.recProfile;
}
function saveRecState() {
  save(RedHeartRec.STORAGE_KEY, state.recState);
  refreshRecProfile();
}
function flushActiveWatch() {
  if (!activeWatch.video || !activeWatch.video.videoId) return;
  state.recState = RedHeartRec.recordWatch(state.recState, activeWatch.video, activeWatch.maxSec);
  saveRecState();
}
function refreshIcons() { lucide.createIcons({ attrs: { 'aria-hidden': 'true' } }); }
function selectedTab(selector, key, value) {
  document.querySelectorAll(selector).forEach(button => { const selected = button.dataset[key] === value; button.classList.toggle('selected', selected); button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; });
}
function syncSearchClear() {
  const sc = $('searchClear');
  if (sc) sc.hidden = !$('searchInput').value.trim();
  const lsc = $('librarySearchClear');
  if (lsc) lsc.hidden = !$('librarySearch').value.trim();
}
function updateBackToTop() {
  const btn = $('backToTopBtn');
  if (btn) btn.hidden = window.scrollY < 560 || state.page === 'settings';
}
function navigate(page) {
  state.page = page;
  ['explore', 'library', 'settings'].forEach(name => { $(name + 'Page').hidden = name !== page; });
  $('pageTitle').textContent = { explore: '探索', library: '书架', settings: '设置' }[page];
  $('historyShortcut').hidden = page === 'settings';
  document.querySelectorAll('[data-page]').forEach(button => { const selected = button.dataset.page === page; button.classList.toggle('selected', selected); if (selected) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
  if (page === 'library') renderLibrary();
  if (page === 'settings') renderSettings();
  window.scrollTo(0, 0);
  updateBackToTop();
}
function isFavorite(video) { return state.favorites.some(item => item.videoId === video.videoId); }
function updateCounts() {
  $('favoriteCount').textContent = state.favorites.length;
  $('historyCount').textContent = state.history.length;
  $('libraryCount').textContent = state.favorites.length + ' 项收藏';
  $('historyDescription').textContent = state.history.length ? state.history.length + ' 条观看记录' : '暂无观看记录';
  const profile = state.recProfile || refreshRecProfile();
  const profileDesc = $('profileDescription');
  if (profileDesc) {
    if (profile.stats.tagCount || profile.stats.dislikeCount) {
      const parts = [];
      if (profile.stats.tagCount) parts.push('已学习 ' + profile.stats.tagCount + ' 个偏好标签');
      if (profile.stats.dislikeCount) parts.push(profile.stats.dislikeCount + ' 条不感兴趣');
      profileDesc.textContent = parts.join(' · ');
    } else {
      profileDesc.textContent = '尚未形成明显偏好';
    }
  }
}
function toggleFavorite(video) {
  const existing = isFavorite(video);
  state.favorites = existing ? state.favorites.filter(item => item.videoId !== video.videoId) : [video, ...state.favorites];
  save('hx_favorites', state.favorites);
  if (!existing) {
    state.recState = RedHeartRec.recordFavorite(state.recState, video);
    saveRecState();
  } else {
    refreshRecProfile();
  }
  updateCounts();
  document.querySelectorAll('[data-favorite]').forEach(button => { if (button.dataset.favorite === String(video.videoId)) markFavorite(button, !existing); });
  updatePlayerFavorite();
  if (state.page === 'library') renderLibrary();
  if (isPersonalBrush()) renderRecProfileBar();
  toast(existing ? '已移出书架收藏' : '已加入书架收藏');
}
function markFavorite(button, selected) { button.setAttribute('aria-pressed', String(selected)); button.setAttribute('aria-label', selected ? '取消收藏' : '收藏'); button.title = selected ? '取消收藏' : '收藏'; }
function updatePlayerFavorite() { if (state.current) markFavorite($('playerFavorite'), isFavorite(state.current)); }
function renderCards(container, videos, short = false, options = {}) {
  const showRecActions = Boolean(options.showRecActions);
  container.classList.toggle('short-grid', short);
  container.replaceChildren(...videos.map(video => {
    const card = el('article', 'video-card');
    const open = el('button', 'card-open'); open.type = 'button'; open.setAttribute('aria-label', '播放：' + (video.title || '未命名视频'));
    open.addEventListener('click', () => openVideo(video, videos));
    const thumb = el('div', 'card-thumb'); thumb.append(image(short ? video.verticalCoverUrl || video.coverUrl : video.coverUrl), el('span', 'card-duration', duration(video.playTime)));
    const saved = state.progress[video.videoId];
    if (saved > 0 && video.playTime > 0) {
      const track = el('span', 'card-progress-track');
      const progress = el('span', 'card-progress');
      progress.style.width = Math.min(100, saved / video.playTime * 100) + '%';
      thumb.append(track, progress);
    }
    const body = el('div', 'card-body'); const copy = el('div', 'card-copy');
    const subText = (video.nickName || '精选频道') + (Number(video.watchNum) > 0 ? ' · ' + formatCount(video.watchNum) + ' 播放' : '');
    copy.append(el('h3', 'card-title', video.title || '未命名视频'), el('p', 'card-subtitle', subText));
    body.append(copy); open.append(thumb, body);
    const bottom = el('div', 'card-bottom');
    let reasonText = video.tags?.[0] || '精选内容';
    let reasonPersonal = false;
    if (saved > 5) {
      reasonText = '看到 ' + duration(saved);
    } else if (showRecActions && video._recReason) {
      reasonText = video._recReason;
      reasonPersonal = video._recType === 'personal';
    }
    const reasonEl = el('span', reasonPersonal ? 'card-reason is-personal' : 'card-reason', reasonText);
    const actions = el('div', 'card-actions');
    if (showRecActions) {
      const dislike = el('button', 'icon-button card-dislike');
      dislike.type = 'button';
      dislike.setAttribute('aria-label', '不感兴趣');
      dislike.title = '不感兴趣';
      dislike.append(icon('ThumbsDown'));
      dislike.addEventListener('click', () => dislikeVideo(video, card));
      actions.append(dislike);
    }
    const favorite = el('button', 'icon-button card-favorite'); favorite.type = 'button'; favorite.dataset.favorite = video.videoId; markFavorite(favorite, isFavorite(video)); favorite.append(icon('Bookmark')); favorite.addEventListener('click', () => toggleFavorite(video));
    actions.append(favorite);
    bottom.append(reasonEl, actions);
    card.append(open, bottom);
    return card;
  }));
}
function dislikeVideo(video, card) {
  state.recState = RedHeartRec.recordDislike(state.recState, video);
  saveRecState();
  updateCounts();
  state.videos = state.videos.filter(item => item.videoId !== video.videoId);
  if (card && card.isConnected) card.remove();
  if (isPersonalBrush()) {
    renderRecProfileBar();
    feedHeading();
  }
  if (!state.videos.length) {
    loadFeed(true);
  }
  toast('已隐藏，将减少同类推荐');
}
function message(container, symbol, title, detail, action, label) {
  const box = el('div', 'feed-message'); box.append(icon(symbol), el('h3', '', title), el('p', '', detail));
  if (action) { const button = el('button', 'tonal-button', label || '重试'); button.addEventListener('click', action); box.append(button); }
  container.replaceChildren(box);
}
function renderLibrary() {
  updateCounts(); selectedTab('[data-library]', 'library', state.library);
  const source = state.library === 'favorites' ? state.favorites : state.history;
  const keyword = $('librarySearch').value.trim().toLocaleLowerCase();
  const filtered = source.filter(video => [video.title, video.nickName, ...(video.tags || [])].join(' ').toLocaleLowerCase().includes(keyword));
  if (filtered.length) renderCards($('libraryGrid'), filtered);
  else if (keyword) message($('libraryGrid'), 'Search', '没有找到相关内容', '换个关键词再试试');
  else message($('libraryGrid'), state.library === 'favorites' ? 'Bookmark' : 'History', state.library === 'favorites' ? '把喜欢的留在这里' : '还没有观看记录', state.library === 'favorites' ? '收藏的内容会出现在书架中' : '看过的内容会自动记录', () => navigate('explore'), '去探索');
}
async function requestJson(url, signal) {
  const response = await fetch(url, { signal }); const body = await response.json();
  if (!response.ok || body.code >= 400) throw new Error(body.msg || '请求失败'); return body;
}
function renderRecProfileBar() {
  const bar = $('recProfileBar');
  if (!bar) return;
  const profile = state.recProfile || refreshRecProfile();
  if (!isPersonalBrush() || profile.isColdStart || profile.topTags.length < 2) {
    bar.hidden = true;
    bar.replaceChildren();
    return;
  }
  const topList = profile.topTags.slice(0, 6);
  if (state.recFocusTag && !topList.some(item => item.tag === state.recFocusTag)) {
    state.recFocusTag = '';
  }
  const chips = [
    { label: '全部推荐', tag: '' },
    ...topList.map(item => ({ label: '#' + item.tag, tag: item.tag }))
  ];
  bar.replaceChildren(...chips.map(item => {
    const chip = el('button', 'rec-chip' + (state.recFocusTag === item.tag ? ' selected' : ''), item.label);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(state.recFocusTag === item.tag));
    chip.addEventListener('click', () => {
      if (state.recFocusTag === item.tag) return;
      state.recFocusTag = item.tag;
      state.lastId = 0;
      loadFeed(true);
    });
    return chip;
  }));
  bar.hidden = false;
}
function feedHeading() {
  $('feedTitle').textContent = state.mode === 'classify' && state.category !== 2 ? $('categorySelect').selectedOptions[0].textContent : titles[state.mode];
  if (isPersonalBrush()) {
    const profile = state.recProfile || refreshRecProfile();
    if (profile.isColdStart) {
      $('feedSubtitle').textContent = '多看几部或收藏喜欢的内容，推荐会更懂你';
    } else if (state.recFocusTag) {
      $('feedSubtitle').textContent = '聚焦偏好：#' + state.recFocusTag;
    } else if (profile.topTags.length) {
      $('feedSubtitle').textContent = '根据你的偏好：' + profile.topTags.slice(0, 3).map(item => '#' + item.tag).join(' · ');
    } else {
      $('feedSubtitle').textContent = subtitles.brush;
    }
  } else {
    $('feedSubtitle').textContent = state.mode === 'search' ? '“' + state.query + '”' : subtitles[state.mode];
  }
  $('sortControl').hidden = state.mode !== 'classify';
  $('refreshRecBtn').hidden = !isPersonalBrush();
  selectedTab('[data-feed]', 'feed', state.mode === 'search' ? '' : state.mode);
}
async function loadFeed(reset = true) {
  if (!reset && state.loading) return;
  requestController?.abort(); requestController = new AbortController();
  const controller = requestController; const id = ++state.requestId;
  const nextPage = reset ? 1 : state.pageNumber + 1;
  const personalBrush = isPersonalBrush();
  if (personalBrush) {
    refreshRecProfile();
    renderRecProfileBar();
  } else {
    $('recProfileBar').hidden = true;
  }
  state.loading = true; state.loadMoreError = false; feedHeading();
  const refreshBtn = $('refreshRecBtn');
  if (refreshBtn) {
    refreshBtn.disabled = personalBrush;
    refreshBtn.classList.toggle('is-spinning', personalBrush);
  }
  const button = $('loadMoreBtn'); button.hidden = false; button.disabled = true; button.textContent = '加载中…';
  if (reset) {
    $('exploreGrid').classList.toggle('short-grid', state.mode === 'short');
    $('exploreGrid').replaceChildren(...Array.from({ length: 6 }, () => el('div', 'skeleton')));
    $('exploreGrid').setAttribute('aria-busy', 'true');
  }
  const timer = setTimeout(() => controller.abort(), 22000);
  try {
    let json;
    if (personalBrush) {
      const plan = RedHeartRec.buildRecallPlan(state.recProfile, {
        page: nextPage,
        focusTag: state.recFocusTag,
        seedOffset: state.recSeed
      });
      const params = new URLSearchParams({
        tags: plan.tags.join(','),
        authors: plan.authors.join(','),
        classifies: plan.classifies.join(','),
        page: nextPage,
        lastId: reset ? 0 : state.lastId,
        refresh: (reset && state.recSeed > 0) ? '1' : '0'
      });
      json = await requestJson('/api/recommend?' + params, controller.signal);
    } else {
      const params = new URLSearchParams({ mode: state.mode, classifyId: state.category, sortType: state.sort, page: nextPage, pageSize: 24, lastId: reset ? 0 : state.lastId, q: state.query });
      json = await requestJson('/api/videos?' + params, controller.signal);
    }
    if (id !== state.requestId) return;
    const items = Array.isArray(json.data) ? json.data : [];
    let added;
    if (personalBrush) {
      const existingIds = reset ? [] : state.videos.map(video => video.videoId);
      added = RedHeartRec.rankCandidates(items, state.recProfile, {
        favorites: state.favorites,
        history: state.history,
        recState: state.recState,
        existingIds,
        focusTag: state.recFocusTag,
        limit: 24,
        jitterSeed: state.recSeed * 101 + nextPage
      });
      if (added.length) {
        state.recState = RedHeartRec.recordSeen(state.recState, added.map(video => video.videoId));
        saveRecState();
      }
      state.lastId = Number(json.nextLastId) || (items.length ? items[items.length - 1].videoId : state.lastId);
    } else {
      const known = new Set(reset ? [] : state.videos.map(video => video.videoId));
      added = items.filter(video => { if (known.has(video.videoId)) return false; known.add(video.videoId); return true; });
      state.lastId = items.length ? items[items.length - 1].videoId : state.lastId;
    }
    state.videos = reset ? added : [...state.videos, ...added]; state.pageNumber = nextPage;
    state.hasMore = added.length > 0 && state.mode !== 'hot';
    if (!reset && added.length > 0 && state.shortSession && state.mode === 'short') {
      const playlistKnown = new Set(state.playlist.map(video => video.videoId));
      const appendPlaylist = added.filter(video => !playlistKnown.has(video.videoId));
      if (appendPlaylist.length > 0) {
        state.playlist = [...state.playlist, ...appendPlaylist];
        if ($('playerSheet').open || state.minimized) renderQueue();
        $('miniNext').disabled = state.playlist.length < 2;
      }
    }
    if (state.videos.length) renderCards($('exploreGrid'), state.videos, state.mode === 'short', { showRecActions: personalBrush });
    else message($('exploreGrid'), 'Search', '暂时没有相关内容', state.mode === 'search' ? '试试其他关键词' : '稍后再来看看', () => loadFeed(true));
    button.textContent = state.hasMore ? '加载更多' : '已显示全部'; button.disabled = !state.hasMore; button.hidden = !state.videos.length;
  } catch (error) {
    if (id !== state.requestId) return;
    if (reset) { state.videos = []; message($('exploreGrid'), 'WifiOff', '内容暂时未能加载', '检查网络后再试一次', () => loadFeed(true)); button.hidden = true; }
    else { state.loadMoreError = true; button.textContent = '重新加载'; button.disabled = false; toast('加载失败，请重试'); }
  } finally {
    clearTimeout(timer);
    if (id === state.requestId) {
      state.loading = false;
      $('exploreGrid').removeAttribute('aria-busy');
      const refreshBtn = $('refreshRecBtn');
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('is-spinning');
      }
    }
  }
}
function chooseFeed(mode) { state.mode = mode; state.query = ''; state.recFocusTag = ''; state.lastId = 0; $('searchInput').value = ''; syncSearchClear(); if (mode !== 'classify') { state.category = 2; $('categorySelect').value = '2'; } loadFeed(true); }
function search(query) { const value = query.trim(); if (!value) { chooseFeed('classify'); return; } state.recState = RedHeartRec.recordSearch(state.recState, value); saveRecState(); updateCounts(); syncSearchClear(); state.query = value; state.mode = 'search'; state.category = 2; $('categorySelect').value = '2'; navigate('explore'); loadFeed(true); }
async function loadCategories() {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const json = await requestJson('/api/init', controller.signal);
    for (const category of json.categories || []) { if ([1,2].includes(Number(category.classifyId))) continue; const option = el('option', '', category.classifyTitle); option.value = category.classifyId; $('categorySelect').append(option); }
  } catch (_) { /* Default channels remain available when category loading fails. */ }
  finally { clearTimeout(timer); }
}
function isPlayerControlTarget(target) {
  return Boolean(target && target.closest('.art-bottom, .art-settings, .art-contextmenus, .art-info, .art-control, .art-notice, button, select, input'));
}

function syncMiniPlayButton() {
  const btn = $('miniTogglePlay');
  if (!btn) return;
  const paused = !art || !art.video || art.video.paused;
  btn.replaceChildren(icon(paused ? 'Play' : 'Pause'));
  btn.setAttribute('aria-label', paused ? '继续播放' : '暂停');
  btn.title = paused ? '继续播放' : '暂停';
}

function syncMiniPlayerUi() {
  const v = state.current;
  if (!v) return;
  const thumb = $('miniThumb');
  const targetSrc = v.coverUrl || v.verticalCoverUrl || '/logo.png';
  if (thumb && thumb.getAttribute('src') !== targetSrc) {
    thumb.classList.remove('image-fallback');
    thumb.src = targetSrc;
  }
  $('miniTitle').textContent = v.title || '未命名视频';
  const cur = art ? art.currentTime : 0;
  const total = (art && Number.isFinite(art.duration) && art.duration > 0) ? art.duration : Number(v.playTime || 0);
  $('miniSubtitle').textContent = total > 0 ? `${duration(cur)} / ${duration(total)}` : (v.nickName || '精选频道');
  $('miniProgress').style.width = total > 0 ? Math.min(100, (cur / total) * 100) + '%' : '0%';
  $('miniNext').disabled = state.playlist.length < 2;
}

function expandMiniPlayer() {
  if (!state.current) return;
  state.minimized = false;
  $('miniPlayer').hidden = true;
  document.body.classList.remove('has-mini-player');
  showDialog($('playerSheet'));
}

function stopMiniPlayer() {
  if (art) {
    if (activeWatch.video) {
      activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
    }
    if (state.settings.resume && state.current && art.currentTime > 3) {
      state.progress[state.current.videoId] = Math.floor(art.currentTime);
      save('hx_progress', state.progress);
    }
    try { art.pause(); } catch (_) {}
  }
  flushActiveWatch();
  activeWatch = { video: null, maxSec: 0 };
  relatedController?.abort();
  state.minimized = false;
  $('miniPlayer').hidden = true;
  document.body.classList.remove('has-mini-player');
  if (state.page === 'library') renderLibrary();
}

function initPlayerGestures() {
  if (gesturesBound) return;
  gesturesBound = true;
  const stage = $('playerStage');
  const appEl = $('artplayer-app');
  if (!stage || !appEl) return;

  let suppressClickUntil = 0;
  let longPressTimer = null;
  let longPressActive = false;
  let savedRateBeforeBoost = 1;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let moved = false;
  let verticalDragging = false;
  let lastDy = 0;
  let lastTapTime = 0;
  let lastTapSide = '';
  let seekAccum = 0;
  let seekSide = '';
  let seekHideTimer = null;
  let wheelLock = false;

  stage.addEventListener('contextmenu', e => e.preventDefault());

  stage.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil && !isPlayerControlTarget(e.target)) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);

  function getZone(clientX) {
    const rect = stage.getBoundingClientRect();
    const relX = clientX - rect.left;
    if (relX < rect.width * 0.35) return 'left';
    if (relX > rect.width * 0.65) return 'right';
    return 'center';
  }

  function applyDoubleTapSeek(side) {
    if (!art) return;
    const delta = side === 'left' ? -10 : 10;
    const maxDur = (Number.isFinite(art.duration) && art.duration > 0) ? art.duration : Infinity;
    art.seek = Math.max(0, Math.min(maxDur, (art.currentTime || 0) + delta));

    if (seekSide === side && seekHideTimer) {
      seekAccum += delta;
    } else {
      seekSide = side;
      seekAccum = delta;
    }
    clearTimeout(seekHideTimer);

    const leftBadge = $('seekLeftBadge');
    const rightBadge = $('seekRightBadge');
    if (side === 'left') {
      rightBadge.hidden = true;
      $('seekLeftText').textContent = `-${Math.abs(seekAccum)}s`;
      leftBadge.hidden = false;
    } else {
      leftBadge.hidden = true;
      $('seekRightText').textContent = `+${Math.abs(seekAccum)}s`;
      rightBadge.hidden = false;
    }
    seekHideTimer = setTimeout(() => {
      leftBadge.hidden = true;
      rightBadge.hidden = true;
      seekAccum = 0;
      seekSide = '';
      seekHideTimer = null;
    }, 650);
  }

  function startLongPressTimer() {
    clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      if (!art || moved || verticalDragging) return;
      savedRateBeforeBoost = art.playbackRate || Number(state.settings.speed) || 1;
      art.playbackRate = 2;
      longPressActive = true;
      $('speedBadge').hidden = false;
    }, 380);
  }

  function endLongPress() {
    clearTimeout(longPressTimer);
    longPressTimer = null;
    if (longPressActive) {
      if (art) art.playbackRate = savedRateBeforeBoost;
      $('speedBadge').hidden = true;
      longPressActive = false;
      suppressClickUntil = Date.now() + 350;
    }
  }

  stage.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || isPlayerControlTarget(e.target)) return;
    const touch = e.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    startTime = Date.now();
    moved = false;
    verticalDragging = false;
    lastDy = 0;
    startLongPressTimer();
  }, { passive: true });

  stage.addEventListener('touchmove', e => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (!moved && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      moved = true;
      clearTimeout(longPressTimer);
    }
    if (state.shortSession && $('playerSheet').open && !longPressActive && state.playlist.length > 1) {
      if (verticalDragging || (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx) * 1.25)) {
        verticalDragging = true;
        lastDy = dy;
        e.preventDefault();
        const clamped = Math.max(-90, Math.min(90, dy * 0.55));
        appEl.style.transform = `translateY(${clamped}px)`;
        const swipeBadge = $('swipeBadge');
        swipeBadge.textContent = dy < -55 ? '松手切换下一条' : dy > 55 ? '松手切换上一条' : '上下滑动切换短片';
        swipeBadge.hidden = false;
      }
    }
  }, { passive: false });

  function handleTouchFinish(e, cancelled) {
    endLongPress();
    appEl.style.transform = '';
    $('swipeBadge').hidden = true;

    if (verticalDragging) {
      verticalDragging = false;
      suppressClickUntil = Date.now() + 350;
      if (!cancelled) {
        if (lastDy < -55) playAdjacent(1);
        else if (lastDy > 55) playAdjacent(-1);
      }
      return;
    }

    if (cancelled || moved || Date.now() - startTime > 280 || isPlayerControlTarget(e.target)) return;
    const changed = e.changedTouches && e.changedTouches[0];
    if (!changed) return;
    const side = getZone(changed.clientX);
    const now = Date.now();
    if ((side === 'left' || side === 'right') && now - lastTapTime < 280 && lastTapSide === side) {
      e.preventDefault();
      suppressClickUntil = now + 380;
      applyDoubleTapSeek(side);
      lastTapTime = now;
    } else {
      lastTapTime = now;
      lastTapSide = side;
    }
  }

  stage.addEventListener('touchend', e => handleTouchFinish(e, false), { passive: false });
  stage.addEventListener('touchcancel', e => handleTouchFinish(e, true), { passive: true });

  stage.addEventListener('mousedown', e => {
    if (e.button !== 0 || isPlayerControlTarget(e.target)) return;
    startX = e.clientX;
    startY = e.clientY;
    moved = false;
    verticalDragging = false;
    startLongPressTimer();
  });
  stage.addEventListener('mousemove', e => {
    if (!longPressTimer) return;
    if (Math.abs(e.clientX - startX) > 12 || Math.abs(e.clientY - startY) > 12) {
      moved = true;
      clearTimeout(longPressTimer);
    }
  });
  stage.addEventListener('mouseup', endLongPress);
  stage.addEventListener('mouseleave', endLongPress);

  stage.addEventListener('dblclick', e => {
    if (isPlayerControlTarget(e.target)) return;
    const side = getZone(e.clientX);
    if (side === 'left' || side === 'right') {
      e.stopPropagation();
      e.preventDefault();
      applyDoubleTapSeek(side);
    }
  }, true);

  stage.addEventListener('wheel', e => {
    if (!state.shortSession || !$('playerSheet').open || state.playlist.length < 2) return;
    e.preventDefault();
    if (wheelLock || Math.abs(e.deltaY) < 25) return;
    wheelLock = true;
    playAdjacent(e.deltaY > 0 ? 1 : -1);
    setTimeout(() => { wheelLock = false; }, 420);
  }, { passive: false });

  document.addEventListener('keydown', e => {
    if (!state.shortSession || !$('playerSheet').open) return;
    if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      playAdjacent(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      playAdjacent(-1);
    }
  });
}

function initPlayer() {
  if (art) return;
  art = new Artplayer({
    container: '#artplayer-app', url: '', type: 'm3u8', volume: .85, autoplay: true, muted: false,
    pip: true, setting: true, playbackRate: true, aspectRatio: true, fullscreen: true, fullscreenWeb: true,
    playsInline: true, autoPlayback: false, theme: '#B3BDFF', lang: 'zh-cn',
    moreVideoAttr: { crossOrigin: 'anonymous', playsInline: true, preload: 'auto' },
    customType: { m3u8(video, url, player) {
      if (!url) return;
      if (hls) { hls.destroy(); hls = null; }
      if (Hls.isSupported()) {
        const instance = new Hls({ enableWorker: true, maxBufferLength: 20, maxMaxBufferLength: 60, backBufferLength: 30 }); hls = instance;
        let retries = 0;
        instance.on(Hls.Events.ERROR, (_, data) => {
          if (!data.fatal) return;
          if (++retries <= 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) { player.notice.show = '正在重试播放'; instance.startLoad(); }
          else if (retries <= 2 && data.type === Hls.ErrorTypes.MEDIA_ERROR) instance.recoverMediaError();
          else { player.notice.show = '加载失败，请重新选择视频'; instance.destroy(); }
        });
        instance.loadSource(url); instance.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url;
      else player.notice.show = '当前设备不支持此播放格式';
    } }
  });
  art.on('video:loadedmetadata', () => {
    if (!state.current) return;
    const position = state.progress[state.current.videoId];
    if (state.settings.resume && !state.shortSession && position > 5 && position < art.duration - 10) art.seek = position;
    art.playbackRate = Number(state.settings.speed) || 1;
    syncMiniPlayerUi();
  });
  art.on('video:play', syncMiniPlayButton);
  art.on('video:pause', syncMiniPlayButton);
  art.on('video:timeupdate', () => {
    if (state.minimized) syncMiniPlayerUi();
    const seconds = Math.floor(art.currentTime);
    if (activeWatch.video && state.current && activeWatch.video.videoId === state.current.videoId) {
      activeWatch.maxSec = Math.max(activeWatch.maxSec, seconds);
    }
    if (!state.current || !state.settings.resume || seconds < 3 || seconds === savedSecond || seconds % 5 !== 0) return;
    state.progress[state.current.videoId] = seconds; savedSecond = seconds; save('hx_progress', state.progress);
  });
  art.on('video:ended', () => {
    if (activeWatch.video) {
      const endedSec = Math.floor((Number.isFinite(art.duration) && art.duration > 0) ? art.duration : (art.currentTime || 0));
      activeWatch.maxSec = Math.max(activeWatch.maxSec, endedSec);
      flushActiveWatch();
    }
    if (state.settings.autoNext && ($('playerSheet').open || state.minimized)) {
      playAdjacent(1, { keepMinimized: !$('playerSheet').open });
    }
  });
  initPlayerGestures();
}
function showDialog(dialog) { if (!dialog.open) dialog.showModal(); document.body.classList.add('modal-open'); }
function dialogClosed() { if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open'); }
async function loadRelatedVideos(video) {
  const section = $('relatedSection');
  const list = $('relatedList');
  const count = $('relatedCount');
  if (!section || !list || !count || !video || !video.videoId) return;
  relatedController?.abort();
  relatedController = new AbortController();
  const signal = relatedController.signal;
  section.hidden = false;
  count.textContent = '…';
  list.replaceChildren(el('p', 'related-loading', '正在查找相似内容…'));
  const timer = setTimeout(() => relatedController.abort(), 12000);
  try {
    const tags = Array.isArray(video.tags) ? video.tags.slice(0, 2).join(',') : '';
    const fallbackQ = tags ? '' : String(video.title || '').trim().slice(0, 10);
    const params = new URLSearchParams({
      videoId: video.videoId,
      tags,
      author: video.nickName || '',
      q: fallbackQ
    });
    const json = await requestJson('/api/related?' + params, signal);
    if (signal.aborted || !state.current || state.current.videoId !== video.videoId) return;
    const items = Array.isArray(json.data) ? json.data : [];
    const profile = state.recProfile || refreshRecProfile();
    const ranked = RedHeartRec.rankRelated(items, video, profile, state.recState, 8);
    if (!ranked.length) {
      section.hidden = true;
      list.replaceChildren();
      return;
    }
    count.textContent = ranked.length;
    list.replaceChildren(...ranked.map(item => {
      const button = el('button', 'queue-item');
      button.type = 'button';
      const copy = el('span');
      copy.append(el('strong', '', item.title || '未命名视频'), el('small', '', duration(item.playTime) + ' · ' + (item._relReason || '相关内容')));
      button.append(image(item.coverUrl), copy);
      button.addEventListener('click', () => openVideo(item, [item, ...ranked.filter(r => r.videoId !== item.videoId)]));
      return button;
    }));
  } catch (_) {
    if (!signal.aborted) {
      section.hidden = true;
      list.replaceChildren();
    }
  } finally {
    clearTimeout(timer);
  }
}
function openVideo(video, playlist, options = {}) {
  if (!video.m3u8Url) { toast('该内容暂无播放地址'); return; }
  if (activeWatch.video && activeWatch.video.videoId !== video.videoId) {
    if (art) activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
    flushActiveWatch();
  }
  const keepMinimized = Boolean(options.keepMinimized);
  if (!keepMinimized && !$('playerSheet').open) restoreFocus = document.activeElement;
  state.playlist = [...playlist]; state.current = video; savedSecond = -1;
  activeWatch = { video, maxSec: 0 };
  state.shortSession = state.mode === 'short' || Number(video.height) > Number(video.width);
  $('playerSheet').classList.toggle('short-player', state.shortSession);
  $('playerSheetStatus').textContent = state.shortSession ? '短片 · 上下滑切换' : '正在播放';
  $('nowTitle').textContent = video.title || '未命名视频'; $('nowSubtitle').textContent = (video.nickName || '精选频道') + ' · ' + duration(video.playTime);
  $('nowTags').replaceChildren(...(video.tags || []).slice(0, 8).map(tag => { const button = el('button', 'tag-button', '#' + tag); button.addEventListener('click', () => { state.stoppingPlayer = true; $('playerSheet').close(); $('searchInput').value = tag; search(tag); }); return button; }));
  if (!keepMinimized) {
    state.minimized = false;
    $('miniPlayer').hidden = true;
    document.body.classList.remove('has-mini-player');
    showDialog($('playerSheet'));
  }
  initPlayer();
  syncMiniPlayerUi();
  syncMiniPlayButton();
  art.poster = (state.shortSession ? (video.verticalCoverUrl || video.coverUrl) : video.coverUrl) || '';
  art.switchUrl(video.m3u8Url).catch(() => { art.notice.show = '加载失败，请重新选择视频'; });
  state.history = [video, ...state.history.filter(item => item.videoId !== video.videoId)].slice(0, 100); save('hx_history', state.history);
  state.recState = RedHeartRec.recordWatch(state.recState, video, 0); saveRecState();
  updateCounts(); updatePlayerFavorite(); renderQueue(); loadRelatedVideos(video);
  const index = state.playlist.findIndex(item => item.videoId === video.videoId);
  if (state.shortSession && state.mode === 'short' && state.hasMore && !state.loading && index >= state.playlist.length - 3) {
    loadFeed(false);
  }
  if (state.settings.prefetch) state.playlist.slice(index + 1, index + 3).forEach(item => { if (item.videoUrl) fetch('/api/prefetch?' + new URLSearchParams({ videoId: item.videoId, path: item.videoUrl })).catch(() => {}); });
}
function renderQueue() {
  $('queueCount').textContent = state.playlist.length;
  $('queueList').replaceChildren(...state.playlist.map(video => { const button = el('button', 'queue-item'); button.setAttribute('aria-current', String(video.videoId === state.current?.videoId)); const copy = el('span'); copy.append(el('strong', '', video.title), el('small', '', duration(video.playTime))); button.append(image(video.coverUrl), copy); button.addEventListener('click', () => openVideo(video, state.playlist)); return button; }));
  $('prevVideo').disabled = state.playlist.length < 2; $('nextVideo').disabled = state.playlist.length < 2;
}
function playAdjacent(step, options = {}) { if (state.playlist.length < 2) return; const index = state.playlist.findIndex(item => item.videoId === state.current?.videoId); openVideo(state.playlist[(index + step + state.playlist.length) % state.playlist.length], state.playlist, options); }
function closePlayer() {
  const stopCompletely = state.stoppingPlayer || !state.current;
  state.stoppingPlayer = false;
  if (art && activeWatch.video) {
    activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
  }
  flushActiveWatch();
  if (stopCompletely) {
    if (art) {
      if (state.settings.resume && state.current && art.currentTime > 3) { state.progress[state.current.videoId] = Math.floor(art.currentTime); save('hx_progress', state.progress); }
      try { art.pause(); } catch (_) {}
    }
    activeWatch = { video: null, maxSec: 0 };
    relatedController?.abort();
    state.minimized = false;
    $('miniPlayer').hidden = true;
    document.body.classList.remove('has-mini-player');
  } else {
    const wasPlaying = Boolean(art && art.video && !art.video.paused);
    if (state.settings.resume && art && art.currentTime > 3) { state.progress[state.current.videoId] = Math.floor(art.currentTime); save('hx_progress', state.progress); }
    state.minimized = true;
    syncMiniPlayerUi();
    syncMiniPlayButton();
    $('miniPlayer').hidden = false;
    document.body.classList.add('has-mini-player');
    if (wasPlaying) {
      queueMicrotask(() => {
        if (state.minimized && art && art.video && art.video.paused) {
          art.play().catch(() => {});
        }
      });
    }
  }
  if (state.page === 'library') renderLibrary();
  updateCounts();
  if (isPersonalBrush()) renderRecProfileBar();
  dialogClosed();
  if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
}
function renderSettings() { $('settingAutoNext').checked = state.settings.autoNext; $('settingResume').checked = state.settings.resume; $('settingPrefetch').checked = state.settings.prefetch; $('settingPersonalize').checked = state.settings.personalize; $('settingSpeed').value = String(state.settings.speed); updateCounts(); }
function clearHistory() { state.history = []; state.progress = {}; save('hx_history', []); save('hx_progress', {}); state.recState = RedHeartRec.clearWatchSignals(state.recState); saveRecState(); updateCounts(); if (state.page === 'library') renderLibrary(); $('confirmDialog').close(); toast('观看历史已清空'); }
function confirmResetProfile() {
  state.recState = RedHeartRec.resetProfile(state.favorites, state.history);
  state.recFocusTag = '';
  state.recSeed = 0;
  saveRecState();
  renderSettings();
  $('resetProfileDialog').close();
  if (state.mode === 'brush') loadFeed(true);
  toast('推荐画像已重置');
}
function acceptDisclaimer() { try { sessionStorage.setItem('disclaimer_accepted', '1'); } catch (_) {} $('disclaimerModal').close(); }
function initInfiniteScroll() {
  const trigger = $('loadMoreBtn')?.parentElement;
  if (!trigger || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    const entry = entries[0];
    if (entry && entry.isIntersecting && state.page === 'explore' && state.hasMore && !state.loading && !state.loadMoreError && state.videos.length > 0) {
      loadFeed(false);
    }
  }, { rootMargin: '280px 0px' });
  observer.observe(trigger);
}
function init() {
  refreshIcons(); updateCounts();
  document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.page)));
  document.querySelectorAll('[data-feed]').forEach(button => button.addEventListener('click', () => chooseFeed(button.dataset.feed)));
  document.querySelectorAll('[data-library]').forEach(button => button.addEventListener('click', () => { state.library = button.dataset.library; renderLibrary(); }));
  document.querySelectorAll('[role="tablist"]').forEach(list => list.addEventListener('keydown', event => { const tabs = [...list.querySelectorAll('[role="tab"]')]; const index = tabs.indexOf(document.activeElement); if (index < 0 || !['ArrowRight','ArrowLeft','Home','End'].includes(event.key)) return; event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; tabs[next].click(); tabs[next].focus(); }));
  $('historyShortcut').addEventListener('click', () => { state.library = 'history'; navigate('library'); });
  $('searchForm').addEventListener('submit', event => { event.preventDefault(); $('searchInput').blur(); search($('searchInput').value); });
  $('searchInput').addEventListener('input', syncSearchClear);
  $('searchClear').addEventListener('click', () => { $('searchInput').value = ''; syncSearchClear(); if (state.mode === 'search') chooseFeed('classify'); else $('searchInput').focus(); });
  $('categorySelect').addEventListener('change', () => {
    state.category = Number($('categorySelect').value);
    const opt = $('categorySelect').selectedOptions[0];
    state.recState = RedHeartRec.recordCategory(state.recState, state.category, opt ? opt.textContent : '');
    saveRecState();
    chooseFeed('classify');
  });
  $('sortSelect').addEventListener('change', () => { state.sort = Number($('sortSelect').value); loadFeed(true); });
  $('refreshRecBtn').addEventListener('click', () => { state.recSeed += 1; state.lastId = 0; loadFeed(true); });
  $('loadMoreBtn').addEventListener('click', () => { state.loadMoreError = false; loadFeed(false); });
  $('librarySearch').addEventListener('input', () => { syncSearchClear(); renderLibrary(); });
  $('librarySearchClear').addEventListener('click', () => { $('librarySearch').value = ''; syncSearchClear(); renderLibrary(); $('librarySearch').focus(); });
  $('backToTopBtn').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('scroll', updateBackToTop, { passive: true });
  $('closePlayer').addEventListener('click', () => $('playerSheet').close());
  $('playerSheet').addEventListener('close', closePlayer);
  $('miniExpand').addEventListener('click', expandMiniPlayer);
  $('miniTogglePlay').addEventListener('click', () => {
    if (!art || !art.video) return;
    if (art.video.paused) art.play().catch(() => {});
    else art.pause();
  });
  $('miniNext').addEventListener('click', () => playAdjacent(1, { keepMinimized: true }));
  $('miniClose').addEventListener('click', stopMiniPlayer);
  $('nextVideo').addEventListener('click', () => playAdjacent(1)); $('prevVideo').addEventListener('click', () => playAdjacent(-1));
  $('playerFavorite').addEventListener('click', () => { if (state.current) toggleFavorite(state.current); });
  for (const [id, key] of [['settingAutoNext','autoNext'],['settingResume','resume'],['settingPrefetch','prefetch'],['settingPersonalize','personalize']]) $(id).addEventListener('change', () => { state.settings[key] = $(id).checked; save('hx_settings', state.settings); if (key === 'personalize' && state.mode === 'brush') loadFeed(true); });
  $('settingSpeed').addEventListener('change', () => { state.settings.speed = Number($('settingSpeed').value); save('hx_settings', state.settings); });
  $('clearHistory').addEventListener('click', () => { if (!state.history.length && !Object.keys(state.progress).length) toast('暂无观看记录'); else showDialog($('confirmDialog')); });
  $('cancelClear').addEventListener('click', () => $('confirmDialog').close()); $('confirmClear').addEventListener('click', clearHistory);
  $('resetProfile').addEventListener('click', () => showDialog($('resetProfileDialog')));
  $('cancelResetProfile').addEventListener('click', () => $('resetProfileDialog').close());
  $('confirmResetProfile').addEventListener('click', confirmResetProfile);
  $('openDisclaimer').addEventListener('click', () => { gateFromSettings = true; showDialog($('disclaimerModal')); });
  $('acceptDisclaimer').addEventListener('click', acceptDisclaimer);
  $('rejectDisclaimer').addEventListener('click', () => { if (gateFromSettings) $('disclaimerModal').close(); else { stopMiniPlayer(); $('disclaimerModal').close(); $('appShell').hidden = true; document.body.append(el('p', 'feed-message', '已退出，请关闭应用。')); } });
  $('disclaimerModal').addEventListener('cancel', event => { if (!gateFromSettings) event.preventDefault(); });
  document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', dialogClosed));
  window.handleAppBack = () => { const dialog = document.querySelector('dialog[open]'); if (dialog) { if (dialog.id === 'disclaimerModal' && !gateFromSettings) return false; dialog.close(); return true; } if (state.page !== 'explore') { navigate('explore'); return true; } return false; };
  let accepted = false; try { accepted = sessionStorage.getItem('disclaimer_accepted') === '1'; } catch (_) {}
  if (!accepted) showDialog($('disclaimerModal'));
  syncSearchClear();
  updateBackToTop();
  initInfiniteScroll();
  loadCategories(); loadFeed(true);
}
document.addEventListener('DOMContentLoaded', init);
