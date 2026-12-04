const $ = id => document.getElementById(id);

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { toast('本地存储空间不足', 'error'); }
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(name) {
  const def = lucide.icons[name] || lucide.icons.CircleAlert;
  const node = lucide.createElement(def);
  node.setAttribute('aria-hidden', 'true');
  return node;
}
function image(src) {
  const img = el('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
  img.addEventListener('error', () => {
    img.classList.add('image-fallback', 'is-loaded');
    img.src = '/logo.png';
  }, { once: true });
  img.src = src || '/logo.png';
  if (img.complete && img.naturalWidth > 0) img.classList.add('is-loaded');
  return img;
}
function duration(seconds) {
  const n = Math.max(0, Math.floor(Number(seconds) || 0));
  const parts = [Math.floor(n / 60) % 60, n % 60].map(x => String(x).padStart(2, '0'));
  if (n >= 3600) parts.unshift(Math.floor(n / 3600));
  return parts.join(':');
}
function formatCount(n) {
  const num = Math.max(0, Number(n) || 0);
  return num >= 10000 ? (num / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(num);
}

/* Native Android Bridge Helpers */
function haptic(kind = 'tick') {
  try {
    if (window.RedHeartNative && typeof window.RedHeartNative.haptic === 'function') {
      window.RedHeartNative.haptic(kind);
    }
  } catch (_) {}
}
function syncNativeOrientation(isPortrait) {
  try {
    if (window.RedHeartNative && typeof window.RedHeartNative.setShortOrientation === 'function') {
      window.RedHeartNative.setShortOrientation(Boolean(isPortrait));
    }
  } catch (_) {}
}
async function copyTextReliable(text, successMsg) {
  const value = String(text || '').trim();
  if (!value) return false;
  let copied = false;
  try {
    if (window.RedHeartNative && typeof window.RedHeartNative.copyText === 'function') {
      copied = Boolean(window.RedHeartNative.copyText('RedHeart', value));
    }
  } catch (_) {}
  if (!copied && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch (_) {}
  }
  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      ta.remove();
    } catch (_) {}
  }
  if (copied) {
    haptic('confirm');
    if (successMsg) toast(successMsg, 'success');
  } else {
    haptic('reject');
    toast('复制失败，请长按手动选择复制', 'error');
  }
  return copied;
}
async function readClipboardReliable() {
  try {
    if (window.RedHeartNative && typeof window.RedHeartNative.readClipboard === 'function') {
      const text = window.RedHeartNative.readClipboard();
      if (typeof text === 'string' && text.trim()) return text;
    }
  } catch (_) {}
  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    try {
      const text = await navigator.clipboard.readText();
      if (typeof text === 'string') return text;
    } catch (_) {}
  }
  return '';
}

/* M3 Expressive ContainedLoadingIndicator SVG */
function createLoadingIndicator(labelText) {
  const wrap = el('div', 'expressive-loader');
  const container = el('div', 'loader-container');
  container.innerHTML = '<svg class="loader-blob" viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M20 3.2c2.2 0 3.7 2.4 5.7 3.2 2 .8 4.8-.1 6.3 1.4 1.5 1.5.6 4.3 1.4 6.3.8 2 3.2 3.5 3.2 5.7s-2.4 3.7-3.2 5.7c-.8 2 .1 4.8-1.4 6.3-1.5 1.5-4.3.6-6.3 1.4-2 .8-3.5 3.2-5.7 3.2s-3.7-2.4-5.7-3.2c-2-.8-4.8.1-6.3-1.4-1.5-1.5-.6-4.3-1.4-6.3-.8-2-3.2-3.5-3.2-5.7s2.4-3.7 3.2-5.7c.8-2-.1-4.8 1.4-6.3 1.5-1.5 4.3-.6 6.3-1.4 2-.8 3.5-3.2 5.7-3.2z"/></svg>';
  wrap.append(container);
  if (labelText) wrap.append(el('span', 'loader-label', labelText));
  return wrap;
}

/* RikkaHub Top-Floating Capsule Toaster */
function toast(message, type = 'info') {
  const elToast = $('toast');
  const iconBox = $('toastIcon');
  const textBox = $('toastText');
  if (!elToast || !textBox) return;
  textBox.textContent = message;
  elToast.dataset.type = type;
  if (iconBox) {
    const iconName = type === 'success' ? 'CheckCircle2' : type === 'error' ? 'AlertCircle' : 'Sparkles';
    iconBox.replaceChildren(icon(iconName));
  }
  elToast.classList.remove('show');
  void elToast.offsetWidth;
  elToast.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => elToast.classList.remove('show'), 2500);
}

/* Material Ink Ripple Engine */
function initRippleEngine() {
  const selector = 'button, .card-open, label.setting-row, .queue-item, .picker-option';
  document.addEventListener('pointerdown', e => {
    if (e.button && e.button !== 0) return;
    const target = e.target.closest(selector);
    if (!target || target.disabled || target.closest('.art-bottom')) return;
    if (document.body.dataset.motion === 'standard') return;
    const rect = target.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return;
    target.classList.add('has-ripple');
    const size = Math.max(rect.width, rect.height) * 0.9;
    const ripple = document.createElement('span');
    ripple.className = 'm3-ripple';
    ripple.style.width = size + 'px';
    ripple.style.height = size + 'px';
    ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
    ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';
    target.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
    setTimeout(() => { if (ripple.isConnected) ripple.remove(); }, 600);
  }, { passive: true });
}

/* === Application State === */
const storedFavorites = read('hx_favorites', []);
const storedHistory = read('hx_history', []);
const defaultSettings = {
  autoNext: true,
  resume: true,
  prefetch: true,
  personalize: true,
  speed: 1,
  themePreset: 'minimal',
  colorMode: 'dark',
  amoled: false,
  expressiveMotion: true,
  videoSource: 'local'
};
const state = {
  page: 'explore',
  mode: 'classify',
  category: 2,
  categories: [{ id: 2, label: '全部' }],
  sort: 1,
  query: '',
  pageNumber: 1,
  lastId: 0,
  videos: [],
  favorites: Array.isArray(storedFavorites) ? storedFavorites : [],
  history: Array.isArray(storedHistory) ? storedHistory : [],
  progress: read('hx_progress', {}),
  library: 'favorites',
  playlist: [],
  current: null,
  loading: false,
  requestId: 0,
  hasMore: true,
  minimized: false,
  shortSession: false,
  loadMoreError: false,
  stoppingPlayer: false,
  recState: RedHeartRec.normalizeState(read(RedHeartRec.STORAGE_KEY, null)),
  recProfile: null,
  recFocusTag: '',
  recSeed: 0,
  settings: Object.assign({}, defaultSettings, read('hx_settings', {}))
};

let art = null;
let hls = null;
let sourceDetailController = null;
let playerOpenId = 0;
let sourceRefreshAttempted = false;
let requestController = null;
let relatedController = null;
let sourceSwitchInProgress = false;
let sourceRevision = 0;
let cachedSourceOptions = null;
let restoreFocus = null;
let savedSecond = -1;
let gateFromSettings = false;
let gesturesBound = false;
let activeWatch = { video: null, maxSec: 0 };

const PAGE_ORDER = ['explore', 'library', 'settings'];
const PAGE_META = {
  explore: { title: '探索', subtitle: '发现合胃口的新鲜内容' },
  library: { title: '书架', subtitle: '收藏喜欢的，接着看过的' },
  settings: { title: '设置', subtitle: '自定义外观、动效与播放习惯' }
};
const SORT_OPTIONS = [
  { value: 1, short: '最新', label: '最新发布', desc: '按上架时间从新到旧' },
  { value: 2, short: '最热', label: '最多播放', desc: '按全站热度优先排序' },
  { value: 3, short: '好评', label: '最多好评', desc: '按口碑推荐优先展示' }
];
const SPEED_OPTIONS = [
  { value: 0.75, label: '0.75×', desc: '慢速细看' },
  { value: 1, label: '1×', desc: '标准原速' },
  { value: 1.25, label: '1.25×', desc: '轻快节奏' },
  { value: 1.5, label: '1.5×', desc: '高效快进' },
  { value: 2, label: '2×', desc: '极速浏览' }
];
const titles = { classify: '值得一看', brush: '为你推荐', short: '短片时刻', free: '限免精选', hot: '正在热播', search: '搜索结果' };
const subtitles = { classify: '精选内容，随心发现', brush: '发现下一份喜欢', short: '短暂片刻，也有精彩', free: '此刻免费，尽情观看', hot: '大家正在看的内容' };

/* === RikkaHub Theme Engine + Native System Bar Sync === */
const systemDarkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function resolveColorMode() {
  if (state.settings.colorMode === 'light') return 'light';
  if (state.settings.colorMode === 'system') {
    return (systemDarkQuery && !systemDarkQuery.matches) ? 'light' : 'dark';
  }
  return 'dark';
}
function applyTheme() {
  const preset = state.settings.themePreset || 'minimal';
  const resolved = resolveColorMode();
  const amoled = Boolean(state.settings.amoled) && resolved === 'dark';
  const motion = state.settings.expressiveMotion === false ? 'standard' : 'expressive';
  document.body.dataset.theme = preset;
  document.body.dataset.resolvedMode = resolved;
  document.body.dataset.amoled = String(amoled);
  document.body.dataset.motion = motion;

  const styles = getComputedStyle(document.body);
  const surface = styles.getPropertyValue('--surface').trim() || '#0F1012';
  const primary = styles.getPropertyValue('--primary').trim() || '#8CB0FF';
  const meta = $('themeColorMeta');
  if (meta) meta.setAttribute('content', surface);

  const quickBtn = $('quickThemeBtn');
  if (quickBtn) {
    quickBtn.replaceChildren(icon(resolved === 'dark' ? 'Sun' : 'Moon'));
    quickBtn.title = resolved === 'dark' ? '切换到浅色模式' : '切换到深色模式';
  }
  const gateThemeBtn = $('gateThemeBtn');
  if (gateThemeBtn) {
    gateThemeBtn.replaceChildren(icon(resolved === 'dark' ? 'Sun' : 'Moon'));
    gateThemeBtn.title = resolved === 'dark' ? '切换到浅色模式' : '切换到深色模式';
  }
  const amoledRow = $('amoledRow');
  if (amoledRow) amoledRow.classList.toggle('is-dimmed', resolved !== 'dark');

  if (art) {
    try { art.theme = primary; } catch (_) {}
  }
  try {
    if (window.RedHeartNative && typeof window.RedHeartNative.syncTheme === 'function') {
      window.RedHeartNative.syncTheme(surface, surface, resolved === 'light');
    }
  } catch (_) {}
}

/* === Floating Nav Spring Slider === */
function updateNavSlider(animate = true) {
  const slider = $('navSlider');
  const active = document.querySelector('#floatingNav .nav-item.selected');
  if (!slider || !active) return;
  if (!animate) slider.style.transition = 'none';
  slider.style.width = active.offsetWidth + 'px';
  slider.style.transform = `translateX(${active.offsetLeft}px)`;
  if (!animate) {
    void slider.offsetWidth;
    slider.style.transition = '';
  }
}

/* === Scroll-Collapsing Top Capsule Bar & Back-To-Top === */
function updateScrollChrome() {
  const y = window.scrollY || 0;
  const topBar = $('topBar');
  if (topBar) topBar.classList.toggle('is-scrolled', y > 36);
  const hero = $('heroHeader');
  if (hero) {
    const ratio = Math.min(1, y / 72);
    hero.style.opacity = String(1 - ratio * 0.72);
    hero.style.transform = `translateY(${-ratio * 8}px)`;
  }
  const btn = $('backToTopBtn');
  if (btn) btn.hidden = y < 520 || state.page === 'settings';
}

/* === Recommender & Navigation === */
function isCurrentSource() { return state.settings.videoSource === 'currentapk'; }
function isPersonalBrush() { return !isCurrentSource() && state.mode === 'brush' && state.settings.personalize; }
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
  document.querySelectorAll(selector).forEach(button => {
    const selected = button.dataset[key] === value;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
}
function syncSearchClear() {
  const sc = $('searchClear');
  if (sc) sc.hidden = !$('searchInput').value.trim();
  const lsc = $('librarySearchClear');
  if (lsc) lsc.hidden = !$('librarySearch').value.trim();
}
function syncCategoryTrigger() {
  const found = state.categories.find(c => Number(c.id) === Number(state.category)) || state.categories[0];
  $('categoryLabel').textContent = found ? found.label : '全部';
  $('categoryTrigger').classList.toggle('is-filtered', Number(state.category) !== 2 && state.mode === 'classify');
}
function syncSortTrigger() {
  const found = SORT_OPTIONS.find(o => o.value === Number(state.sort)) || SORT_OPTIONS[0];
  $('sortLabel').textContent = found.short || found.label;
}

/* Smooth Shared-Axis Page Navigation */
function navigate(page) {
  if (page === state.page && !$(page + 'Page').hidden) return;
  const prevIdx = PAGE_ORDER.indexOf(state.page);
  const nextIdx = PAGE_ORDER.indexOf(page);
  const animClass = nextIdx > prevIdx ? 'page-enter-right' : nextIdx < prevIdx ? 'page-enter-left' : 'page-enter-fade';
  state.page = page;
  haptic('tick');

  PAGE_ORDER.forEach(name => {
    const sec = $(name + 'Page');
    sec.classList.remove('page-enter-right', 'page-enter-left', 'page-enter-fade', 'is-active');
    sec.hidden = name !== page;
  });
  const activeSec = $(page + 'Page');
  void activeSec.offsetWidth;
  activeSec.classList.add('is-active', animClass);

  const meta = PAGE_META[page] || PAGE_META.explore;
  $('pageTitle').textContent = meta.title;
  $('compactTitle').textContent = meta.title;
  $('pageSubtitle').textContent = meta.subtitle;
  $('historyShortcut').hidden = page === 'settings';

  document.querySelectorAll('[data-page]').forEach(button => {
    const selected = button.dataset.page === page;
    button.classList.toggle('selected', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  requestAnimationFrame(() => updateNavSlider(true));

  if (page === 'library') renderLibrary();
  if (page === 'settings') renderSettings();
  window.scrollTo(0, 0);
  updateScrollChrome();
}

/* === Reusable M3 Expressive Modal Bottom Sheet Picker === */
function openPickerSheet({ title, options, currentValue, onSelect, triggerEl }) {
  const sheet = $('pickerSheet');
  const list = $('pickerList');
  $('pickerTitle').textContent = title;
  if (triggerEl) triggerEl.setAttribute('aria-expanded', 'true');
  sheet._triggerEl = triggerEl || null;

  list.replaceChildren(...options.map(opt => {
    const selected = String(opt.value) === String(currentValue);
    const btn = el('button', 'card-group-item picker-option' + (selected ? ' selected' : ''));
    btn.type = 'button';
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(selected));
    const copy = el('span', 'picker-option-copy');
    copy.append(el('strong', '', opt.label));
    if (opt.desc) copy.append(el('small', '', opt.desc));
    const check = el('span', 'picker-check');
    if (selected) check.append(icon('Check'));
    btn.append(copy, check);
    btn.addEventListener('click', () => {
      haptic('tap');
      closeDialogSmooth(sheet);
      onSelect(opt.value, opt);
    });
    return btn;
  }));
  showDialog(sheet);
}

/* Smooth Animated Dialog Open/Close */
function showDialog(dialog) {
  dialog.classList.remove('is-closing');
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
}
function closeDialogSmooth(dialog, immediate = false) {
  if (!dialog || !dialog.open) return;
  if (dialog._triggerEl) {
    dialog._triggerEl.setAttribute('aria-expanded', 'false');
    dialog._triggerEl = null;
  }
  if (immediate || document.body.dataset.motion === 'standard') {
    dialog.classList.remove('is-closing');
    dialog.close();
    return;
  }
  if (dialog.classList.contains('is-closing')) return;
  dialog.classList.add('is-closing');
  let finished = false;
  const onAnimEnd = e => {
    if (e.target === dialog) done();
  };
  const done = () => {
    if (finished) return;
    finished = true;
    dialog.removeEventListener('animationend', onAnimEnd);
    dialog.classList.remove('is-closing');
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('animationend', onAnimEnd);
  setTimeout(done, 260);
}
function dialogClosed() {
  if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
}

/* === Favorites, Cards & Library === */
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
function markFavorite(button, selected) {
  button.setAttribute('aria-pressed', String(selected));
  button.setAttribute('aria-label', selected ? '取消收藏' : '收藏');
  button.title = selected ? '取消收藏' : '收藏';
}
function triggerFavPop(button) {
  button.classList.remove('fav-pop');
  void button.offsetWidth;
  button.classList.add('fav-pop');
}
function toggleFavorite(video, sourceBtn) {
  const existing = isFavorite(video);
  state.favorites = existing ? state.favorites.filter(item => item.videoId !== video.videoId) : [video, ...state.favorites];
  save('hx_favorites', state.favorites);
  haptic(existing ? 'tick' : 'confirm');
  if (!existing) {
    state.recState = RedHeartRec.recordFavorite(state.recState, video);
    saveRecState();
  } else {
    refreshRecProfile();
  }
  updateCounts();
  document.querySelectorAll('[data-favorite]').forEach(button => {
    if (button.dataset.favorite === String(video.videoId)) {
      markFavorite(button, !existing);
      if (!existing) triggerFavPop(button);
    }
  });
  updatePlayerFavorite();
  if (!existing && sourceBtn) triggerFavPop(sourceBtn);
  if (state.page === 'library') renderLibrary();
  if (isPersonalBrush()) renderRecProfileBar();
  toast(existing ? '已移出书架收藏' : '已加入书架收藏', existing ? 'info' : 'success');
}
function updatePlayerFavorite() {
  if (state.current) markFavorite($('playerFavorite'), isFavorite(state.current));
}

function buildVideoCard(video, playlist, short, showRecActions, animIndex) {
  const card = el('article', 'video-card');
  if (animIndex >= 0) {
    card.classList.add('is-entering');
    card.style.setProperty('--enter-delay', Math.min(animIndex, 7) * 28 + 'ms');
  }
  const open = el('button', 'card-open');
  open.type = 'button';
  open.setAttribute('aria-label', '播放：' + (video.title || '未命名视频'));
  open.addEventListener('click', () => {
    haptic('tap');
    openVideo(video, playlist, { triggerEl: open });
  });

  const thumb = el('div', 'card-thumb');
  thumb.append(image(short ? video.verticalCoverUrl || video.coverUrl : video.coverUrl), el('span', 'card-duration', duration(video.playTime)));
  const saved = state.progress[video.videoId];
  if (saved > 0 && video.playTime > 0) {
    const track = el('span', 'card-progress-track');
    const progress = el('span', 'card-progress');
    progress.style.width = Math.min(100, saved / video.playTime * 100) + '%';
    thumb.append(track, progress);
  }
  const body = el('div', 'card-body');
  const copy = el('div', 'card-copy');
  const subText = (video.nickName || '精选频道') + (Number(video.watchNum) > 0 ? ' · ' + formatCount(video.watchNum) + ' 播放' : '');
  copy.append(el('h3', 'card-title', video.title || '未命名视频'), el('p', 'card-subtitle', subText));
  body.append(copy);
  open.append(thumb, body);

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
  const favorite = el('button', 'icon-button card-favorite');
  favorite.type = 'button';
  favorite.dataset.favorite = video.videoId;
  markFavorite(favorite, isFavorite(video));
  favorite.append(icon('Bookmark'));
  favorite.addEventListener('click', () => toggleFavorite(video, favorite));
  actions.append(favorite);
  bottom.append(reasonEl, actions);
  card.append(open, bottom);
  return card;
}

function renderCards(container, videos, short = false, options = {}) {
  const showRecActions = Boolean(options.showRecActions);
  const appendFrom = Number.isInteger(options.appendFrom) ? options.appendFrom : -1;
  container.classList.toggle('short-grid', short);
  if (appendFrom >= 0 && appendFrom < videos.length && container.children.length === appendFrom) {
    const frag = document.createDocumentFragment();
    for (let i = appendFrom; i < videos.length; i++) {
      frag.append(buildVideoCard(videos[i], videos, short, showRecActions, i - appendFrom));
    }
    container.append(frag);
    return;
  }
  container.replaceChildren(...videos.map((video, i) => buildVideoCard(video, videos, short, showRecActions, i)));
}

function dislikeVideo(video, card) {
  haptic('reject');
  state.recState = RedHeartRec.recordDislike(state.recState, video);
  saveRecState();
  updateCounts();
  state.videos = state.videos.filter(item => item.videoId !== video.videoId);
  const finishRemove = () => {
    if (card && card.isConnected) card.remove();
    if (!state.videos.length) loadFeed(true);
  };
  if (card && card.isConnected && document.body.dataset.motion !== 'standard') {
    card.classList.add('is-dismissing');
    card.addEventListener('animationend', finishRemove, { once: true });
    setTimeout(finishRemove, 320);
  } else {
    finishRemove();
  }
  if (isPersonalBrush()) {
    renderRecProfileBar();
    feedHeading();
  }
  toast('已隐藏，将减少同类推荐');
}

function message(container, symbol, title, detail, action, label) {
  const box = el('div', 'feed-message');
  box.append(icon(symbol), el('h3', '', title), el('p', '', detail));
  if (action) {
    const button = el('button', 'tonal-button', label || '重试');
    button.type = 'button';
    button.addEventListener('click', action);
    box.append(button);
  }
  container.replaceChildren(box);
}

function renderLibrary() {
  updateCounts();
  selectedTab('[data-library]', 'library', state.library);
  const source = state.library === 'favorites' ? state.favorites : state.history;
  const keyword = $('librarySearch').value.trim().toLocaleLowerCase();
  const filtered = source.filter(video => [video.title, video.nickName, ...(video.tags || [])].join(' ').toLocaleLowerCase().includes(keyword));
  if (filtered.length) renderCards($('libraryGrid'), filtered);
  else if (keyword) message($('libraryGrid'), 'Search', '没有找到相关内容', '换个关键词再试试');
  else message(
    $('libraryGrid'),
    state.library === 'favorites' ? 'Bookmark' : 'History',
    state.library === 'favorites' ? '把喜欢的留在这里' : '还没有观看记录',
    state.library === 'favorites' ? '收藏的内容会出现在书架中' : '看过的内容会自动记录',
    () => navigate('explore'),
    '去探索'
  );
}

/* === Feed Fetching & Recommendations === */
async function requestJson(url, signal) {
  const response = await fetch(url, { signal });
  const body = await response.json();
  if (response.status === 403 && body.code === 403 && !url.startsWith('/api/license/')) {
    const status = await fetchLicenseStatus();
    if (!status.activated) showActivationGate(status);
  }
  if (!response.ok || body.code >= 400) throw new Error(body.msg || '请求失败');
  return body;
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
      haptic('tick');
      state.recFocusTag = item.tag;
      state.lastId = 0;
      loadFeed(true);
    });
    return chip;
  }));
  bar.hidden = false;
}

function feedHeading() {
  const isExternal = isCurrentSource();
  const categoryBtn = $('categoryTrigger');
  if (categoryBtn) categoryBtn.hidden = isExternal;
  const exploreTabs = $('exploreTabs');
  if (exploreTabs) exploreTabs.hidden = isExternal;
  const cat = state.categories.find(c => Number(c.id) === Number(state.category));
  if (isExternal && state.mode !== 'search') {
    $('feedTitle').textContent = '新内容源';
    $('feedSubtitle').textContent = '最新内容列表 · 支持上方关键词搜索';
  } else {
    $('feedTitle').textContent = state.mode === 'classify' && state.category !== 2 && cat ? cat.label : titles[state.mode];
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
  }
  $('sortTrigger').hidden = isExternal || state.mode !== 'classify';
  $('refreshRecBtn').hidden = !isPersonalBrush();
  syncCategoryTrigger();
  syncSortTrigger();
  selectedTab('[data-feed]', 'feed', state.mode === 'search' ? '' : state.mode);
}

function setLoadMoreLoading(isLoading) {
  const wrap = $('loadMoreWrap');
  const btn = $('loadMoreBtn');
  if (!wrap || !btn) return;
  const old = wrap.querySelector('.expressive-loader');
  if (old) old.remove();
  if (isLoading) {
    btn.hidden = true;
    wrap.append(createLoadingIndicator('正在加载更多…'));
  } else {
    btn.hidden = !state.videos.length;
  }
}

function chooseFeed(mode) {
  haptic('tick');
  state.mode = mode;
  state.query = '';
  state.recFocusTag = '';
  state.lastId = 0;
  $('searchInput').value = '';
  syncSearchClear();
  if (mode !== 'classify') state.category = 2;
  loadFeed(true);
}
function search(query) {
  const value = query.trim();
  if (!value) { chooseFeed('classify'); return; }
  state.recState = RedHeartRec.recordSearch(state.recState, value);
  saveRecState();
  updateCounts();
  syncSearchClear();
  state.query = value;
  state.mode = 'search';
  state.category = 2;
  state.lastId = 0;
  navigate('explore');
  loadFeed(true);
}
async function loadCategories() {
  if (state.settings.videoSource === 'currentapk') {
    state.categories = [{ id: 2, label: '全部' }];
    syncCategoryTrigger();
    return;
  }
  const source = state.settings.videoSource;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const json = await requestJson('/api/init', controller.signal);
    if (source !== state.settings.videoSource) return;
    const list = [{ id: 2, label: '全部' }];
    for (const category of json.categories || []) {
      if ([1, 2].includes(Number(category.classifyId))) continue;
      list.push({ id: Number(category.classifyId), label: category.classifyTitle });
    }
    state.categories = list;
    syncCategoryTrigger();
  } catch (_) {}
  finally { clearTimeout(timer); }
}

async function loadFeed(reset = true) {
  if (!reset && state.loading) return;
  requestController?.abort();
  requestController = new AbortController();
  const controller = requestController;
  const id = ++state.requestId;
  const nextPage = reset ? 1 : state.pageNumber + 1;
  const personalBrush = isPersonalBrush();
  if (personalBrush) {
    refreshRecProfile();
    renderRecProfileBar();
  } else {
    $('recProfileBar').hidden = true;
  }
  state.loading = true;
  state.loadMoreError = false;
  feedHeading();
  const refreshBtn = $('refreshRecBtn');
  if (refreshBtn) {
    refreshBtn.disabled = personalBrush;
    refreshBtn.classList.toggle('is-spinning', personalBrush);
  }
  const button = $('loadMoreBtn');
  const labelEl = button.querySelector('.load-more-label') || button;
  if (reset) {
    $('loadMoreWrap').querySelector('.expressive-loader')?.remove();
    button.hidden = true;
    $('exploreGrid').classList.toggle('short-grid', state.mode === 'short');
    const loaderRow = el('div', 'loader-row');
    loaderRow.append(createLoadingIndicator());
    $('exploreGrid').replaceChildren(loaderRow, ...Array.from({ length: 6 }, () => el('div', 'skeleton')));
    $('exploreGrid').setAttribute('aria-busy', 'true');
  } else {
    setLoadMoreLoading(true);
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
      const params = new URLSearchParams({
        mode: state.mode, classifyId: state.category, sortType: state.sort,
        page: nextPage, pageSize: 24, lastId: reset ? 0 : state.lastId, q: state.query,
        source: state.settings.videoSource
      });
      const feedPath = state.settings.videoSource === 'currentapk' ? '/api/source/videos' : '/api/videos';
      json = await requestJson(feedPath + '?' + params, controller.signal);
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
      if (json.lastId !== undefined && json.lastId !== null && String(json.lastId) !== '') {
        state.lastId = json.lastId;
      } else if (items.length) {
        state.lastId = items[items.length - 1].videoId;
      } else if (reset) {
        state.lastId = 0;
      }
    }
    const prevLen = reset ? 0 : state.videos.length;
    state.videos = reset ? added : [...state.videos, ...added];
    state.pageNumber = nextPage;
    state.hasMore = json.hasMore !== false && added.length > 0 && state.mode !== 'hot';
    if (!reset && added.length > 0 && state.shortSession && state.mode === 'short') {
      const playlistKnown = new Set(state.playlist.map(video => video.videoId));
      const appendPlaylist = added.filter(video => !playlistKnown.has(video.videoId));
      if (appendPlaylist.length > 0) {
        state.playlist = [...state.playlist, ...appendPlaylist];
        if ($('playerSheet').open || state.minimized) renderQueue();
        $('miniNext').disabled = state.playlist.length < 2;
      }
    }
    if (state.videos.length) {
      renderCards($('exploreGrid'), state.videos, state.mode === 'short', {
        showRecActions: personalBrush,
        appendFrom: reset ? -1 : prevLen
      });
    } else {
      message($('exploreGrid'), 'Search', '暂时没有相关内容', state.mode === 'search' ? '试试其他关键词' : '稍后再来看看', () => loadFeed(true));
    }
    setLoadMoreLoading(false);
    labelEl.textContent = state.hasMore ? '加载更多' : '已显示全部';
    button.disabled = !state.hasMore;
    button.hidden = !state.videos.length;
  } catch (error) {
    if (id !== state.requestId) return;
    setLoadMoreLoading(false);
    if (reset) {
      state.videos = [];
      message($('exploreGrid'), 'WifiOff', '内容暂时未能加载', '检查网络后再试一次', () => loadFeed(true));
      button.hidden = true;
    } else {
      state.loadMoreError = true;
      labelEl.textContent = '重新加载';
      button.disabled = false;
      button.hidden = false;
      toast('加载失败，请重试', 'error');
    }
  } finally {
    clearTimeout(timer);
    if (id === state.requestId) {
      state.loading = false;
      $('exploreGrid').removeAttribute('aria-busy');
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('is-spinning');
      }
    }
  }
}

/* === Mini Player & Sheet Drag-Down Physics === */
function isPlayerControlTarget(target) {
  return Boolean(target && target.closest('.art-bottom, .art-settings, .art-contextmenus, .art-info, .art-control, .art-progress, .art-layer-setting, .art-notice, .art-loading, button, input, select'));
}

function syncMiniPlayButton() {
  const btn = $('miniTogglePlay');
  const mini = $('miniPlayer');
  if (!btn) return;
  const paused = !art || !art.video || art.video.paused;
  btn.replaceChildren(icon(paused ? 'Play' : 'Pause'));
  btn.classList.toggle('is-playing', !paused);
  btn.setAttribute('aria-label', paused ? '播放' : '暂停');
  btn.title = paused ? '播放' : '暂停';
  if (mini) mini.classList.toggle('is-paused', paused);
}

function syncMiniPlayerUi() {
  if (!state.current) return;
  const thumb = $('miniThumb');
  if (thumb) {
    const cover = (state.shortSession ? (state.current.verticalCoverUrl || state.current.coverUrl) : state.current.coverUrl) || '/logo.png';
    if (thumb.getAttribute('src') !== cover) thumb.src = cover;
  }
  $('miniTitle').textContent = state.current.title || '未命名视频';
  const cur = art && Number.isFinite(art.currentTime) ? art.currentTime : 0;
  const total = (art && Number.isFinite(art.duration) && art.duration > 0) ? art.duration : (Number(state.current.playTime) || 0);
  $('miniSubtitle').textContent = (state.current.nickName || '精选频道') + (total > 0 ? ' · ' + duration(cur) + ' / ' + duration(total) : '');
  const progress = $('miniProgress');
  if (progress) progress.style.width = total > 0 ? Math.min(100, (cur / total) * 100) + '%' : '0%';
  $('miniNext').disabled = state.playlist.length < 2;
}

function expandMiniPlayer() {
  if (!state.current) return;
  haptic('tap');
  state.minimized = false;
  $('miniPlayer').hidden = true;
  document.body.classList.remove('has-mini-player');
  showDialog($('playerSheet'));
  syncMiniPlayButton();
}

function stopMiniPlayer() {
  playerOpenId++;
  sourceDetailController?.abort();
  haptic('tick');
  if (art && activeWatch.video) {
    activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
  }
  flushActiveWatch();
  if (art) {
    if (state.settings.resume && state.current && art.currentTime > 3) {
      state.progress[state.current.videoId] = Math.floor(art.currentTime);
      save('hx_progress', state.progress);
    }
    try { art.pause(); } catch (_) {}
  }
  activeWatch = { video: null, maxSec: 0 };
  relatedController?.abort();
  state.minimized = false;
  state.current = null;
  $('miniPlayer').hidden = true;
  document.body.classList.remove('has-mini-player');
  updateCounts();
  if (state.page === 'library') renderLibrary();
  if (isPersonalBrush()) renderRecProfileBar();
}

function bindSheetDragDismiss(sheet, handleZone, onDismiss) {
  if (!sheet || !handleZone) return;
  let dragging = false, startY = 0, dy = 0;
  handleZone.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    dragging = true; startY = e.clientY; dy = 0;
    sheet.style.transition = 'none';
    handleZone.setPointerCapture?.(e.pointerId);
  });
  handleZone.addEventListener('pointermove', e => {
    if (!dragging) return;
    dy = Math.max(0, e.clientY - startY);
    sheet.style.transform = `translateY(${dy}px)`;
    sheet.style.opacity = String(Math.max(0.5, 1 - dy / 420));
  });
  const finish = () => {
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = '';
    sheet.style.transform = '';
    sheet.style.opacity = '';
    if (dy > 96) { haptic('tick'); onDismiss(); }
  };
  handleZone.addEventListener('pointerup', finish);
  handleZone.addEventListener('pointercancel', finish);
}

function bindToasterSwipe() {
  const t = $('toast');
  if (!t) return;
  let sy = 0;
  t.addEventListener('touchstart', e => { sy = e.touches[0].clientY; }, { passive: true });
  t.addEventListener('touchmove', e => { if (e.touches[0].clientY - sy < -22) t.classList.remove('show'); }, { passive: true });
}

/* === Player Gestures (Double-Tap ±10s, Long-Press 2x, Short Swipe) === */
function initPlayerGestures() {
  if (gesturesBound) return;
  gesturesBound = true;
  const stage = $('playerStage');
  const appEl = $('artplayer-app');
  if (!stage || !appEl) return;

  let startX = 0, startY = 0, startTime = 0, moved = false, verticalDragging = false, lastDy = 0;
  let longPressTimer = null, longPressActive = false, savedRateBeforeBoost = 1;
  let lastTapTime = 0, lastTapSide = '', seekAccum = 0, seekSide = '', seekHideTimer = null;
  let suppressClickUntil = 0, wheelLock = false;

  stage.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  function getZone(clientX) {
    const rect = stage.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(rect.width, 1);
    return ratio < 0.36 ? 'left' : ratio > 0.64 ? 'right' : 'center';
  }

  function applyDoubleTapSeek(side) {
    if (!art || !art.video) return;
    haptic('tap');
    const delta = side === 'left' ? -10 : 10;
    const total = Number.isFinite(art.duration) && art.duration > 0 ? art.duration : Infinity;
    art.seek = Math.max(0, Math.min(total, (art.currentTime || 0) + delta));
    seekAccum = seekSide === side ? seekAccum + delta : delta;
    seekSide = side;
    const leftBadge = $('seekLeftBadge'), rightBadge = $('seekRightBadge');
    leftBadge.hidden = side !== 'left';
    rightBadge.hidden = side !== 'right';
    if (side === 'left') $('seekLeftText').textContent = seekAccum + 's';
    else $('seekRightText').textContent = '+' + seekAccum + 's';
    clearTimeout(seekHideTimer);
    seekHideTimer = setTimeout(() => {
      leftBadge.hidden = true; rightBadge.hidden = true;
      seekAccum = 0; seekSide = ''; seekHideTimer = null;
    }, 650);
  }

  function startLongPressTimer() {
    clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      if (!art || moved || verticalDragging) return;
      haptic('long');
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
    const t = e.touches[0];
    startX = t.clientX; startY = t.clientY; startTime = Date.now();
    moved = false; verticalDragging = false; lastDy = 0;
    startLongPressTimer();
  }, { passive: true });

  stage.addEventListener('touchmove', e => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0], dx = t.clientX - startX, dy = t.clientY - startY;
    if (!moved && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) { moved = true; clearTimeout(longPressTimer); }
    if (state.shortSession && $('playerSheet').open && !longPressActive && state.playlist.length > 1) {
      if (verticalDragging || (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx) * 1.25)) {
        verticalDragging = true; lastDy = dy; e.preventDefault();
        appEl.style.transform = `translateY(${Math.max(-90, Math.min(90, dy * 0.55))}px)`;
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
      verticalDragging = false; suppressClickUntil = Date.now() + 350;
      if (!cancelled) {
        if (lastDy < -55) { haptic('tap'); playAdjacent(1); }
        else if (lastDy > 55) { haptic('tap'); playAdjacent(-1); }
      }
      return;
    }
    if (cancelled || moved || Date.now() - startTime > 280 || isPlayerControlTarget(e.target)) return;
    const changed = e.changedTouches && e.changedTouches[0];
    if (!changed) return;
    const side = getZone(changed.clientX), now = Date.now();
    if ((side === 'left' || side === 'right') && now - lastTapTime < 280 && lastTapSide === side) {
      e.preventDefault(); suppressClickUntil = now + 380;
      applyDoubleTapSeek(side); lastTapTime = now;
    } else { lastTapTime = now; lastTapSide = side; }
  }

  stage.addEventListener('touchend', e => handleTouchFinish(e, false), { passive: false });
  stage.addEventListener('touchcancel', e => handleTouchFinish(e, true), { passive: true });
  stage.addEventListener('mousedown', e => {
    if (e.button !== 0 || isPlayerControlTarget(e.target)) return;
    startX = e.clientX; startY = e.clientY; moved = false; verticalDragging = false;
    startLongPressTimer();
  });
  stage.addEventListener('mousemove', e => {
    if (!longPressTimer) return;
    if (Math.abs(e.clientX - startX) > 12 || Math.abs(e.clientY - startY) > 12) { moved = true; clearTimeout(longPressTimer); }
  });
  stage.addEventListener('mouseup', endLongPress);
  stage.addEventListener('mouseleave', endLongPress);
  stage.addEventListener('dblclick', e => {
    if (isPlayerControlTarget(e.target)) return;
    const side = getZone(e.clientX);
    if (side === 'left' || side === 'right') { e.stopPropagation(); e.preventDefault(); applyDoubleTapSeek(side); }
  }, true);
  stage.addEventListener('wheel', e => {
    if (!state.shortSession || !$('playerSheet').open || state.playlist.length < 2) return;
    e.preventDefault();
    if (wheelLock || Math.abs(e.deltaY) < 25) return;
    wheelLock = true; playAdjacent(e.deltaY > 0 ? 1 : -1);
    setTimeout(() => { wheelLock = false; }, 420);
  }, { passive: false });
  document.addEventListener('keydown', e => {
    if (!state.shortSession || !$('playerSheet').open) return;
    if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); playAdjacent(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); playAdjacent(-1); }
  });
}

/* === Player Lifecycle & Related Content === */
function initPlayer() {
  if (art) return;
  const primary = getComputedStyle(document.body).getPropertyValue('--primary').trim() || '#8CB0FF';
  art = new Artplayer({
    container: '#artplayer-app', url: '', type: 'm3u8', volume: 0.85, autoplay: true, muted: false,
    pip: true, setting: true, playbackRate: true, aspectRatio: true, fullscreen: true, fullscreenWeb: true,
    playsInline: true, autoPlayback: false, theme: primary, lang: 'zh-cn',
    moreVideoAttr: { crossOrigin: 'anonymous', playsInline: true, preload: 'auto' },
    customType: {
      m3u8(video, url, player) {
        if (!url) return;
        if (hls) { hls.destroy(); hls = null; }
        if (Hls.isSupported()) {
          const instance = new Hls({ enableWorker: true, maxBufferLength: 20, maxMaxBufferLength: 60, backBufferLength: 30 });
          hls = instance;
          let retries = 0;
          instance.on(Hls.Events.ERROR, (_, data) => {
            if (!data.fatal || hls !== instance) return;
            if (++retries <= 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) { player.notice.show = '正在重试播放'; instance.startLoad(); }
            else if (retries <= 2 && data.type === Hls.ErrorTypes.MEDIA_ERROR) instance.recoverMediaError();
            else if (data.type === Hls.ErrorTypes.NETWORK_ERROR && canResolveSourceVideo(state.current) && !sourceRefreshAttempted) {
              sourceRefreshAttempted = true;
              refreshSourcePlayback(instance);
            } else { player.notice.show = '加载失败，请重新选择视频'; instance.destroy(); }
          });
          instance.loadSource(url);
          instance.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url;
        else player.notice.show = '当前设备不支持此播放格式';
      }
    }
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
    state.progress[state.current.videoId] = seconds;
    savedSecond = seconds;
    save('hx_progress', state.progress);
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

async function loadRelatedVideos(video) {
  const section = $('relatedSection');
  const list = $('relatedList');
  const count = $('relatedCount');
  if (!section || !list || !count || !video || !video.videoId) return;
  relatedController?.abort();
  if (video.sourceKey === 'currentapk' || playbackUrl(video).startsWith('/api/source/media?')) {
    section.hidden = true;
    list.replaceChildren();
    return;
  }
  relatedController = new AbortController();
  const signal = relatedController.signal;
  section.hidden = false;
  count.textContent = '…';
  const loadWrap = el('div', 'related-loading');
  loadWrap.append(createLoadingIndicator('正在查找相似内容…'));
  list.replaceChildren(loadWrap);
  const timer = setTimeout(() => relatedController.abort(), 12000);
  try {
    const tags = Array.isArray(video.tags) ? video.tags.slice(0, 2).join(',') : '';
    const fallbackQ = tags ? '' : String(video.title || '').trim().slice(0, 10);
    const params = new URLSearchParams({ videoId: video.videoId, tags, author: video.nickName || '', q: fallbackQ });
    const json = await requestJson('/api/related?' + params, signal);
    if (signal.aborted || !state.current || state.current.videoId !== video.videoId) return;
    const items = Array.isArray(json.data) ? json.data : [];
    const profile = state.recProfile || refreshRecProfile();
    const ranked = RedHeartRec.rankRelated(items, video, profile, state.recState, 8);
    if (!ranked.length) { section.hidden = true; list.replaceChildren(); return; }
    count.textContent = ranked.length;
    list.replaceChildren(...ranked.map(item => {
      const button = el('button', 'queue-item');
      button.type = 'button';
      const copy = el('span');
      copy.append(el('strong', '', item.title || '未命名视频'), el('small', '', duration(item.playTime) + ' · ' + (item._relReason || '相关内容')));
      button.append(image(item.coverUrl), copy);
      button.addEventListener('click', () => {
        haptic('tap');
        openVideo(item, [item, ...ranked.filter(r => r.videoId !== item.videoId)]);
      });
      return button;
    }));
  } catch (_) {
    if (!signal.aborted) { section.hidden = true; list.replaceChildren(); }
  } finally { clearTimeout(timer); }
}

function playbackUrl(video) {
  const url = String(video.m3u8Url || '');
  if (/^https:\/\//i.test(url) && new URL(url).hostname !== 'app.local') {
    return '/api/source/media?url=' + encodeURIComponent(url);
  }
  return url;
}

function canResolveSourceVideo(video) {
  return video?.sourceKey === 'currentapk' && /^\d{1,18}$/.test(String(video.contentId || ''));
}

async function resolveSourceVideo(video, signal) {
  if (!canResolveSourceVideo(video)) return video;
  const json = await requestJson('/api/source/detail?' + new URLSearchParams({ id: video.contentId }), signal);
  if (json.code !== 200 || !json.data?.m3u8Url || json.data.videoId !== video.videoId) {
    throw new Error('未取得对应视频的播放地址');
  }
  return { ...video, ...json.data };
}

async function refreshSourcePlayback(failedInstance) {
  const previous = state.current;
  const opening = playerOpenId;
  const seconds = art?.currentTime || 0;
  sourceDetailController?.abort();
  const controller = new AbortController();
  sourceDetailController = controller;
  const timer = setTimeout(() => controller.abort(), 22000);
  if (art) art.notice.show = '正在更新播放地址';
  try {
    const updated = await resolveSourceVideo(previous, controller.signal);
    if (opening !== playerOpenId || state.current !== previous || hls !== failedInstance) return;
    state.current = updated;
    activeWatch.video = updated;
    await art.switchUrl(playbackUrl(updated));
    if (opening === playerOpenId && state.current === updated && seconds > 0) art.seek = seconds;
  } catch (_) {
    if (opening === playerOpenId && art) art.notice.show = '更新失败，请重新打开视频';
  } finally { clearTimeout(timer); }
}

async function openVideo(video, playlist, options = {}) {
  const opening = ++playerOpenId;
  sourceDetailController?.abort();
  if (canResolveSourceVideo(video)) {
    const triggerEl = options.triggerEl;
    const controller = new AbortController();
    sourceDetailController = controller;
    const timer = setTimeout(() => controller.abort(), 22000);
    triggerEl?.classList?.add('is-loading');
    triggerEl?.setAttribute?.('aria-busy', 'true');
    toast('正在获取播放地址…', 'info');
    try {
      video = await resolveSourceVideo(video, controller.signal);
      if (opening !== playerOpenId) return;
      $('toast')?.classList?.remove('show');
    } catch (error) {
      if (opening === playerOpenId) toast(error.name === 'AbortError' ? '获取播放地址超时，请重试' : error.message, 'error');
      return;
    } finally {
      clearTimeout(timer);
      triggerEl?.classList?.remove('is-loading');
      triggerEl?.removeAttribute?.('aria-busy');
    }
  }
  if (!video.m3u8Url) { toast('该内容暂无播放地址', 'error'); return; }
  sourceRefreshAttempted = false;
  if (activeWatch.video && activeWatch.video.videoId !== video.videoId) {
    if (art) activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
    flushActiveWatch();
  }
  const keepMinimized = Boolean(options.keepMinimized);
  if (!keepMinimized && !$('playerSheet').open) restoreFocus = document.activeElement;
  state.playlist = [...playlist];
  state.current = video;
  savedSecond = -1;
  activeWatch = { video, maxSec: 0 };
  state.shortSession = state.mode === 'short' || Number(video.height) > Number(video.width);
  syncNativeOrientation(state.shortSession);
  $('playerSheet').classList.toggle('short-player', state.shortSession);
  $('playerSheetStatus').textContent = state.shortSession ? '短片 · 上下滑切换' : '正在播放';
  $('nowTitle').textContent = video.title || '未命名视频';
  $('nowSubtitle').textContent = (video.nickName || '精选频道') + ' · ' + duration(video.playTime);
  $('nowTags').replaceChildren(...(video.tags || []).slice(0, 8).map(tag => {
    const button = el('button', 'tag-button', '#' + tag);
    button.type = 'button';
    button.addEventListener('click', () => {
      haptic('tick');
      state.stoppingPlayer = true;
      closeDialogSmooth($('playerSheet'), true);
      $('searchInput').value = tag;
      search(tag);
    });
    return button;
  }));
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
  art.switchUrl(playbackUrl(video)).catch(() => { art.notice.show = '加载失败，请重新选择视频'; });
  state.history = [video, ...state.history.filter(item => item.videoId !== video.videoId)].slice(0, 100);
  save('hx_history', state.history);
  state.recState = RedHeartRec.recordWatch(state.recState, video, 0);
  saveRecState();
  updateCounts();
  updatePlayerFavorite();
  renderQueue();
  loadRelatedVideos(video);
  const index = state.playlist.findIndex(item => item.videoId === video.videoId);
  if (state.shortSession && state.mode === 'short' && state.hasMore && !state.loading && index >= state.playlist.length - 3) {
    loadFeed(false);
  }
  if (state.settings.prefetch) {
    state.playlist.slice(index + 1, index + 3).forEach(item => {
      if (item.videoUrl) fetch('/api/prefetch?' + new URLSearchParams({ videoId: item.videoId, path: item.videoUrl })).catch(() => {});
    });
  }
}

function renderQueue() {
  $('queueCount').textContent = state.playlist.length;
  $('queueList').replaceChildren(...state.playlist.map(video => {
    const button = el('button', 'queue-item');
    button.type = 'button';
    button.setAttribute('aria-current', String(video.videoId === state.current?.videoId));
    const copy = el('span');
    copy.append(el('strong', '', video.title), el('small', '', duration(video.playTime)));
    button.append(image(video.coverUrl), copy);
    button.addEventListener('click', () => { haptic('tap'); openVideo(video, state.playlist); });
    return button;
  }));
  $('prevVideo').disabled = state.playlist.length < 2;
  $('nextVideo').disabled = state.playlist.length < 2;
}
function playAdjacent(step, options = {}) {
  if (state.playlist.length < 2) return;
  const index = state.playlist.findIndex(item => item.videoId === state.current?.videoId);
  openVideo(state.playlist[(index + step + state.playlist.length) % state.playlist.length], state.playlist, options);
}

function closePlayer() {
  playerOpenId++;
  sourceDetailController?.abort();
  const stopCompletely = state.stoppingPlayer || !state.current;
  state.stoppingPlayer = false;
  if (art && activeWatch.video) {
    activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
  }
  flushActiveWatch();
  if (stopCompletely) {
    if (art) {
      if (state.settings.resume && state.current && art.currentTime > 3) {
        state.progress[state.current.videoId] = Math.floor(art.currentTime);
        save('hx_progress', state.progress);
      }
      try { art.pause(); } catch (_) {}
    }
    activeWatch = { video: null, maxSec: 0 };
    relatedController?.abort();
    state.minimized = false;
    $('miniPlayer').hidden = true;
    document.body.classList.remove('has-mini-player');
  } else {
    const wasPlaying = Boolean(art && art.video && !art.video.paused);
    if (state.settings.resume && art && art.currentTime > 3) {
      state.progress[state.current.videoId] = Math.floor(art.currentTime);
      save('hx_progress', state.progress);
    }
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

/* === Permanent Offline License Gate === */
function isLicensed() {
  return Boolean(state.license && state.license.activated && state.license.signatureValid !== false);
}

function readLicenseStatusSync() {
  try {
    if (window.RedHeartNative && typeof window.RedHeartNative.getLicenseStatusSync === 'function') {
      const parsed = JSON.parse(window.RedHeartNative.getLicenseStatusSync());
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (_) {}
  return null;
}

async function fetchLicenseStatus() {
  try {
    const res = await fetch('/api/license/status', { cache: 'no-store' });
    const data = await res.json();
    if (data && typeof data === 'object') return data;
  } catch (_) {}
  return { activated: false, signatureValid: true, deviceCode: '', adminContact: '2332405059' };
}

function syncLicenseUi() {
  const info = state.license || {};
  const deviceCode = info.deviceCode || '-';
  const contact = info.adminContact || '2332405059';
  const gateCode = $('gateDeviceCode');
  if (gateCode) gateCode.textContent = deviceCode;
  const gateContact = $('gateAdminContact');
  if (gateContact) gateContact.textContent = contact;
  const tamperBanner = $('gateTamperBanner');
  if (tamperBanner) tamperBanner.hidden = info.signatureValid !== false;

  const settingsDevice = $('settingsDeviceCode');
  if (settingsDevice) settingsDevice.textContent = deviceCode;
  const detail = $('licenseDetailText');
  const badge = $('licenseModeBadge');
  if (detail && info.activated) {
    const parts = [];
    if (info.issueDate) parts.push('签发日期 ' + info.issueDate);
    parts.push(info.unlimitedActivation === false ? '本机永久有效' : '重装粘旧卡可恢复');
    detail.textContent = parts.join(' · ');
  }
  if (badge) badge.textContent = info.cardLabel || '永久有效';
}

function setGateError(message) {
  const box = $('licenseError');
  const text = $('licenseErrorText');
  const input = $('licenseInput');
  if (!box || !text) return;
  if (!message) {
    box.hidden = true;
    text.textContent = '';
    if (input) input.classList.remove('is-error');
    return;
  }
  text.textContent = message;
  box.hidden = false;
  if (input) {
    input.classList.remove('is-error');
    void input.offsetWidth;
    input.classList.add('is-error');
  }
}

function showActivationGate(status) {
  state.license = status || { activated: false, signatureValid: true, deviceCode: '', adminContact: '2332405059' };
  syncLicenseUi();
  $('appShell').hidden = true;
  $('activationGate').hidden = false;
  setGateError('');
  window.scrollTo(0, 0);
}

function enterAuthorizedApp(status) {
  if (status) state.license = status;
  syncLicenseUi();
  $('activationGate').hidden = true;
  $('appShell').hidden = false;
  requestAnimationFrame(() => updateNavSlider(false));
  if (!state.appBooted) {
    state.appBooted = true;
    if (!(() => { try { return sessionStorage.getItem('disclaimer_accepted') === '1'; } catch (_) { return false; } })()) {
      gateFromSettings = false;
      showDialog($('disclaimerModal'));
    }
    initInfiniteScroll();
    syncSearchClear();
    updateScrollChrome();
    initializeVideoSource();
  }
}

async function submitActivation(rawText) {
  if (state.activating) return;
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    haptic('reject');
    setGateError('请先粘贴或输入永久激活码');
    $('licenseInput')?.focus();
    return;
  }
  state.activating = true;
  setGateError('');
  const submitBtn = $('submitActivateBtn');
  const pasteBtn = $('pasteActivateBtn');
  const submitLabel = submitBtn?.querySelector('span');
  const oldLabel = submitLabel ? submitLabel.textContent : '立即激活';
  if (submitBtn) submitBtn.disabled = true;
  if (pasteBtn) pasteBtn.disabled = true;
  if (submitLabel) submitLabel.textContent = '正在验证...';
  try {
    const res = await fetch('/api/license/activate?key=' + encodeURIComponent(trimmed), { cache: 'no-store' });
    const data = await res.json();
    if (data && data.ok && data.activated) {
      haptic('confirm');
      $('licenseInput').value = '';
      toast(data.msg || '永久授权激活成功', 'success');
      enterAuthorizedApp(data);
    } else {
      haptic('reject');
      if (data && data.deviceCode) {
        state.license = Object.assign({}, state.license, data);
        syncLicenseUi();
      }
      setGateError((data && data.msg) || '激活失败，请核对激活码后重试');
    }
  } catch (_) {
    haptic('reject');
    setGateError('验证服务暂不可用，请重试');
  } finally {
    state.activating = false;
    if (submitBtn) submitBtn.disabled = false;
    if (pasteBtn) pasteBtn.disabled = false;
    if (submitLabel) submitLabel.textContent = oldLabel;
  }
}

/* === Settings, Theme Controls & App Init === */
function renderSettings() {
  if (!state.settings.videoSource) state.settings.videoSource = 'local';
  $('settingAutoNext').checked = Boolean(state.settings.autoNext);
  $('settingResume').checked = Boolean(state.settings.resume);
  $('settingPrefetch').checked = Boolean(state.settings.prefetch);
  $('settingPersonalize').checked = Boolean(state.settings.personalize);
  $('settingAmoled').checked = Boolean(state.settings.amoled);
  $('settingExpressiveMotion').checked = state.settings.expressiveMotion !== false;
  $('speedLabel').textContent = (Number(state.settings.speed) || 1) + '×';

  document.querySelectorAll('[data-theme-preset]').forEach(btn => {
    const selected = btn.dataset.themePreset === (state.settings.themePreset || 'minimal');
    btn.classList.toggle('selected', selected);
    btn.setAttribute('aria-checked', String(selected));
  });
  document.querySelectorAll('[data-color-mode]').forEach(btn => {
    const selected = btn.dataset.colorMode === (state.settings.colorMode || 'dark');
    btn.classList.toggle('selected', selected);
    btn.setAttribute('aria-checked', String(selected));
  });
  document.querySelectorAll('[data-source-preset]').forEach(btn => {
    const selected = btn.dataset.sourcePreset === (state.settings.videoSource || 'local');
    btn.classList.toggle('selected', selected);
    btn.setAttribute('aria-checked', String(selected));
  });
  syncLicenseUi();
  if (cachedSourceOptions) applySourceNote(cachedSourceOptions);
  else refreshSourceNote();
  updateCounts();
}

function applySourceNote(options) {
  const el = $('videoSourceNote');
  if (!el) return;
  const list = Array.isArray(options) ? options : [];
  const opt = list.find(item => item.key === (state.settings.videoSource || 'local')) || {};
  el.textContent = opt.note || '';
}

async function switchVideoSource(key) {
  if (sourceSwitchInProgress) return;
  sourceSwitchInProgress = true;
  sourceRevision++;
  try {
    const res = await fetch('/api/source/switch?key=' + encodeURIComponent(key), { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || data.code !== 200 || !['local', 'currentapk'].includes(data.current)) {
      throw new Error(data.msg || '视频源状态无效');
    }
    state.settings.videoSource = data.current;
    if (Array.isArray(data.options)) cachedSourceOptions = data.options;
    save('hx_settings', state.settings);
    requestController?.abort();
    playerOpenId++;
    sourceDetailController?.abort();
    relatedController?.abort();
    if (data.current === 'currentapk' && state.mode !== 'search') state.mode = 'classify';
    state.category = 2;
    state.lastId = 0;
    renderSettings();
    toast('视频源已切换为「' + (data.currentLabel || key) + '」', 'success');
    loadCategories();
    await loadFeed(true);
  } catch (err) {
    toast('切换失败：' + err, 'error');
  } finally {
    sourceSwitchInProgress = false;
  }
}

async function initializeVideoSource() {
  const revision = sourceRevision;
  try {
    const data = await requestJson('/api/source');
    if (revision !== sourceRevision) return;
    if (['local', 'currentapk'].includes(data.current)) {
      state.settings.videoSource = data.current;
      if (Array.isArray(data.options)) cachedSourceOptions = data.options;
      if (data.current === 'currentapk' && state.mode !== 'search') state.mode = 'classify';
      save('hx_settings', state.settings);
      renderSettings();
    }
  } catch (_) {}
  if (revision !== sourceRevision) return;
  loadCategories();
  await loadFeed(true);
}

async function refreshSourceNote() {
  const el = $('videoSourceNote');
  if (!el) return;
  try {
    const res = await fetch('/api/source', { cache: 'no-store' });
    const data = await res.json();
    const list = Array.isArray(data.options) ? data.options : [];
    cachedSourceOptions = list;
    applySourceNote(list);
  } catch (_) {
    el.textContent = '视频源状态读取失败';
  }
}

function clearHistory() {
  haptic('confirm');
  state.history = [];
  state.progress = {};
  save('hx_history', []);
  save('hx_progress', {});
  state.recState = RedHeartRec.clearWatchSignals(state.recState);
  saveRecState();
  updateCounts();
  if (state.page === 'library') renderLibrary();
  closeDialogSmooth($('confirmDialog'));
  toast('观看历史已清空', 'success');
}

function confirmResetProfile() {
  haptic('confirm');
  state.recState = RedHeartRec.resetProfile(state.favorites, state.history);
  state.recFocusTag = '';
  state.recSeed = 0;
  saveRecState();
  renderSettings();
  closeDialogSmooth($('resetProfileDialog'));
  if (state.mode === 'brush') loadFeed(true);
  toast('推荐画像已重置', 'success');
}

function acceptDisclaimer() {
  haptic('confirm');
  try { sessionStorage.setItem('disclaimer_accepted', '1'); } catch (_) {}
  closeDialogSmooth($('disclaimerModal'));
}

function initInfiniteScroll() {
  const trigger = $('loadMoreWrap');
  if (!trigger || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    const entry = entries[0];
    if (entry && entry.isIntersecting && state.page === 'explore' && state.hasMore && !state.loading && !state.loadMoreError && state.videos.length > 0) {
      loadFeed(false);
    }
  }, { rootMargin: '280px 0px' });
  observer.observe(trigger);
}

function persistProgressAndPause(pausePlayback) {
  if (art && activeWatch.video) {
    activeWatch.maxSec = Math.max(activeWatch.maxSec, Math.floor(art.currentTime || 0));
  }
  flushActiveWatch();
  if (art && state.current && state.settings.resume && art.currentTime > 3) {
    state.progress[state.current.videoId] = Math.floor(art.currentTime);
    save('hx_progress', state.progress);
  }
  if (pausePlayback && art && art.video && !art.video.paused) {
    try { art.pause(); } catch (_) {}
  }
}

function init() {
  refreshIcons();
  applyTheme();
  updateCounts();
  syncCategoryTrigger();
  syncSortTrigger();
  initRippleEngine();
  bindToasterSwipe();
  bindSheetDragDismiss($('playerSheet'), $('playerDragZone'), () => closeDialogSmooth($('playerSheet')));
  bindSheetDragDismiss($('pickerSheet'), $('pickerDragZone'), () => closeDialogSmooth($('pickerSheet')));
  requestAnimationFrame(() => updateNavSlider(false));
  window.addEventListener('resize', () => updateNavSlider(false), { passive: true });
  systemDarkQuery?.addEventListener?.('change', () => {
    if (state.settings.colorMode === 'system') applyTheme();
  });

  document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.page)));
  document.querySelectorAll('[data-feed]').forEach(button => button.addEventListener('click', () => chooseFeed(button.dataset.feed)));
  document.querySelectorAll('[data-library]').forEach(button => button.addEventListener('click', () => {
    haptic('tick');
    state.library = button.dataset.library;
    renderLibrary();
  }));
  document.querySelectorAll('[role="tablist"]').forEach(list => list.addEventListener('keydown', event => {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(document.activeElement);
    if (index < 0 || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].click();
    tabs[next].focus();
  }));

  $('quickThemeBtn').addEventListener('click', () => {
    haptic('tap');
    const nextMode = resolveColorMode() === 'dark' ? 'light' : 'dark';
    state.settings.colorMode = nextMode;
    save('hx_settings', state.settings);
    applyTheme();
    if (state.page === 'settings') renderSettings();
    toast(nextMode === 'dark' ? '已切换至深色模式' : '已切换至浅色模式');
  });
  $('historyShortcut').addEventListener('click', () => { state.library = 'history'; navigate('library'); });
  $('searchForm').addEventListener('submit', event => { event.preventDefault(); $('searchInput').blur(); search($('searchInput').value); });
  $('searchInput').addEventListener('input', syncSearchClear);
  $('searchClear').addEventListener('click', () => {
    haptic('tick');
    $('searchInput').value = '';
    syncSearchClear();
    if (state.mode === 'search') chooseFeed('classify');
    else $('searchInput').focus();
  });

  $('categoryTrigger').addEventListener('click', () => {
    haptic('tick');
    openPickerSheet({
      title: '浏览分类',
      triggerEl: $('categoryTrigger'),
      currentValue: state.category,
      options: state.categories.map(c => ({ value: c.id, label: c.label })),
      onSelect: (val, opt) => {
        state.category = Number(val);
        state.recState = RedHeartRec.recordCategory(state.recState, state.category, opt.label);
        saveRecState();
        chooseFeed('classify');
      }
    });
  });

  $('sortTrigger').addEventListener('click', () => {
    haptic('tick');
    openPickerSheet({
      title: '内容排序',
      triggerEl: $('sortTrigger'),
      currentValue: state.sort,
      options: SORT_OPTIONS,
      onSelect: val => { state.sort = Number(val); loadFeed(true); }
    });
  });

  $('speedTrigger').addEventListener('click', () => {
    haptic('tick');
    openPickerSheet({
      title: '默认播放速度',
      triggerEl: $('speedTrigger'),
      currentValue: state.settings.speed,
      options: SPEED_OPTIONS,
      onSelect: val => {
        state.settings.speed = Number(val);
        save('hx_settings', state.settings);
        renderSettings();
        toast('默认播放速度已设为 ' + val + '×', 'success');
      }
    });
  });

  $('refreshRecBtn').addEventListener('click', () => { haptic('tap'); state.recSeed += 1; state.lastId = 0; loadFeed(true); });
  $('loadMoreBtn').addEventListener('click', () => { haptic('tick'); state.loadMoreError = false; loadFeed(false); });
  $('librarySearch').addEventListener('input', () => { syncSearchClear(); renderLibrary(); });
  $('librarySearchClear').addEventListener('click', () => { haptic('tick'); $('librarySearch').value = ''; syncSearchClear(); renderLibrary(); $('librarySearch').focus(); });
  $('backToTopBtn').addEventListener('click', () => { haptic('tap'); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  window.addEventListener('scroll', updateScrollChrome, { passive: true });

  $('closePlayer').addEventListener('click', () => { haptic('tick'); closeDialogSmooth($('playerSheet')); });
  $('playerSheet').addEventListener('close', closePlayer);
  $('closePicker').addEventListener('click', () => { haptic('tick'); closeDialogSmooth($('pickerSheet')); });
  $('pickerSheet').addEventListener('close', () => {
    if ($('pickerSheet')._triggerEl) { $('pickerSheet')._triggerEl.setAttribute('aria-expanded', 'false'); $('pickerSheet')._triggerEl = null; }
    dialogClosed();
  });
  $('miniExpand').addEventListener('click', expandMiniPlayer);
  $('miniTogglePlay').addEventListener('click', () => {
    haptic('tap');
    if (!art || !art.video) return;
    if (art.video.paused) art.play().catch(() => {});
    else art.pause();
  });
  $('miniNext').addEventListener('click', () => { haptic('tap'); playAdjacent(1, { keepMinimized: true }); });
  $('miniClose').addEventListener('click', stopMiniPlayer);
  $('nextVideo').addEventListener('click', () => { haptic('tap'); playAdjacent(1); });
  $('prevVideo').addEventListener('click', () => { haptic('tap'); playAdjacent(-1); });
  $('playerFavorite').addEventListener('click', () => { if (state.current) toggleFavorite(state.current, $('playerFavorite')); });

  document.querySelectorAll('[data-theme-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      haptic('tap');
      state.settings.themePreset = btn.dataset.themePreset;
      save('hx_settings', state.settings);
      applyTheme();
      renderSettings();
    });
  });
  document.querySelectorAll('[data-color-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      haptic('tap');
      state.settings.colorMode = btn.dataset.colorMode;
      save('hx_settings', state.settings);
      applyTheme();
      renderSettings();
    });
  });
  document.querySelectorAll('[data-source-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      haptic('tap');
      switchVideoSource(btn.dataset.sourcePreset);
    });
  });
  $('settingAmoled').addEventListener('change', () => {
    haptic('tick');
    state.settings.amoled = $('settingAmoled').checked;
    save('hx_settings', state.settings);
    applyTheme();
  });
  $('settingExpressiveMotion').addEventListener('change', () => {
    haptic('tick');
    state.settings.expressiveMotion = $('settingExpressiveMotion').checked;
    save('hx_settings', state.settings);
    applyTheme();
  });

  [['settingAutoNext', 'autoNext'], ['settingResume', 'resume'], ['settingPrefetch', 'prefetch'], ['settingPersonalize', 'personalize']].forEach(([id, key]) => {
    $(id).addEventListener('change', () => {
      haptic('tick');
      state.settings[key] = $(id).checked;
      save('hx_settings', state.settings);
      if (key === 'personalize' && state.mode === 'brush') { state.recFocusTag = ''; state.lastId = 0; loadFeed(true); }
      toast('设置已保存', 'success');
    });
  });

  $('resetProfile').addEventListener('click', () => { haptic('tick'); showDialog($('resetProfileDialog')); });
  $('cancelResetProfile').addEventListener('click', () => closeDialogSmooth($('resetProfileDialog')));
  $('confirmResetProfile').addEventListener('click', confirmResetProfile);
  $('resetProfileDialog').addEventListener('close', dialogClosed);

  $('clearHistory').addEventListener('click', () => { haptic('tick'); showDialog($('confirmDialog')); });
  $('cancelClear').addEventListener('click', () => closeDialogSmooth($('confirmDialog')));
  $('confirmClear').addEventListener('click', clearHistory);
  $('confirmDialog').addEventListener('close', dialogClosed);

  $('openDisclaimer').addEventListener('click', () => { haptic('tick'); gateFromSettings = true; showDialog($('disclaimerModal')); });
  $('acceptDisclaimer').addEventListener('click', acceptDisclaimer);
  $('rejectDisclaimer').addEventListener('click', () => {
    if (gateFromSettings) { closeDialogSmooth($('disclaimerModal')); return; }
    $('disclaimerModal').close();
    $('appShell').hidden = true;
    document.body.innerHTML = '<div style="min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center"><div><h2>已退出使用</h2><p style="color:var(--on-surface-variant);margin-top:10px">如需继续，请重新打开应用并确认使用声明。</p></div></div>';
  });
  $('disclaimerModal').addEventListener('cancel', event => { if (!gateFromSettings) event.preventDefault(); });
  $('disclaimerModal').addEventListener('close', () => { gateFromSettings = false; dialogClosed(); });

  [$('playerSheet'), $('pickerSheet'), $('confirmDialog'), $('resetProfileDialog')].forEach(dialog => {
    dialog.addEventListener('click', event => { if (event.target === dialog) closeDialogSmooth(dialog); });
  });

  $('gateThemeBtn')?.addEventListener('click', () => {
    haptic('tap');
    const nextMode = resolveColorMode() === 'dark' ? 'light' : 'dark';
    state.settings.colorMode = nextMode;
    save('hx_settings', state.settings);
    applyTheme();
    toast(nextMode === 'dark' ? '已切换至深色模式' : '已切换至浅色模式');
  });
  $('copyDeviceCodeBtn')?.addEventListener('click', () => {
    const code = state.license?.deviceCode || $('gateDeviceCode')?.textContent || '';
    copyTextReliable(code, '本机设备码已复制');
  });
  $('copyContactBtn')?.addEventListener('click', () => {
    const contact = state.license?.adminContact || '2332405059';
    copyTextReliable(contact, '管理员联系号已复制：' + contact);
  });
  $('settingsCopyDevice')?.addEventListener('click', () => {
    const code = state.license?.deviceCode || '';
    copyTextReliable(code, '本机设备码已复制');
  });
  $('licenseInput')?.addEventListener('input', () => setGateError(''));
  $('activationForm')?.addEventListener('submit', event => {
    event.preventDefault();
    $('licenseInput')?.blur();
    submitActivation($('licenseInput')?.value || '');
  });
  $('pasteActivateBtn')?.addEventListener('click', async () => {
    haptic('tap');
    const clip = await readClipboardReliable();
    if (!clip || !clip.trim()) {
      haptic('reject');
      setGateError('剪贴板为空，请先复制管理员发送的永久激活码');
      return;
    }
    if ($('licenseInput')) $('licenseInput').value = clip.trim();
    submitActivation(clip);
  });

  window.handleAppBack = () => {
    if (!isLicensed()) return false;
    if ($('disclaimerModal').open) { if (gateFromSettings) closeDialogSmooth($('disclaimerModal')); return true; }
    if ($('pickerSheet').open) { closeDialogSmooth($('pickerSheet')); return true; }
    if ($('confirmDialog').open) { closeDialogSmooth($('confirmDialog')); return true; }
    if ($('resetProfileDialog').open) { closeDialogSmooth($('resetProfileDialog')); return true; }
    if ($('playerSheet').open) { closeDialogSmooth($('playerSheet')); return true; }
    if (state.page !== 'explore') { navigate('explore'); return true; }
    persistProgressAndPause(false);
    return false;
  };
  window.onAppBackground = () => { persistProgressAndPause(true); };
  window.addEventListener('pagehide', () => persistProgressAndPause(false));

  const syncStatus = readLicenseStatusSync();
  if (syncStatus) {
    if (syncStatus.activated && syncStatus.signatureValid !== false) {
      enterAuthorizedApp(syncStatus);
    } else {
      showActivationGate(syncStatus);
    }
  } else {
    fetchLicenseStatus().then(status => {
      if (status.activated && status.signatureValid !== false) {
        enterAuthorizedApp(status);
      } else {
        showActivationGate(status);
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', init);
