const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const assets = path.join(__dirname, '../app/src/main/assets');
function app(options = {}) {
  const nodes = new Map();
  const document = {
    body: { classList: { add() {}, remove() {} } },
    addEventListener() {},
    querySelectorAll() { return []; },
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, {
        hidden: false, textContent: '', value: '',
        querySelector() { return null; },
        replaceChildren() {}, append() {}, setAttribute() {}, removeAttribute() {},
        classList: { toggle() {}, add() {}, remove() {} }
      });
      return nodes.get(id);
    }
  };
  const context = vm.createContext({
    document, window: {}, localStorage: { getItem() { return null; }, setItem() {} },
    RedHeartRec: { normalizeState() { return {}; } },
    AbortController, URLSearchParams, URL, setTimeout, clearTimeout
  });
  vm.runInContext(fs.readFileSync(path.join(assets, 'app.js'), 'utf8'), context);
  vm.runInContext(`
    ${options.keepRenderSettings ? '' : 'renderSettings = () => {};'}
    toast = () => {};
    ${options.keepFeedHeading ? '' : 'feedHeading = () => {};'}
    createLoadingIndicator = () => ({}); el = () => ({ append() {} });
    renderCards = () => {}; setLoadMoreLoading = () => {}; loadCategories = async () => {};
    state.settings.videoSource = 'currentapk';
  `, context);
  return context;
}

test('public source stays selected in the personalized recommendation tab', () => {
  const c = app();
  vm.runInContext("state.mode = 'brush'; state.settings.personalize = true", c);
  assert.equal(vm.runInContext('isPersonalBrush()', c), false);
});

test('switching from settings invalidates the old feed before returning to explore', async () => {
  const c = app();
  c.fetch = async () => ({ ok: true, json: async () => ({ code: 200, current: 'currentapk' }) });
  vm.runInContext("state.page = 'settings'; state.videos = [{videoId: 1}]; state.lastId = 99; loadFeed = async () => { state.videos = []; state.lastId = 0; }", c);
  await vm.runInContext("switchVideoSource('currentapk')", c);
  assert.equal(vm.runInContext('state.videos.length', c), 0);
  assert.equal(vm.runInContext('state.lastId', c), 0);
});

test('failed source switch preserves the current selection', async () => {
  const c = app();
  c.fetch = async () => ({ ok: false, status: 500, json: async () => ({ code: 500, msg: 'failed' }) });
  vm.runInContext("state.settings.videoSource = 'local'", c);
  await vm.runInContext("switchVideoSource('currentapk')", c);
  assert.equal(vm.runInContext('state.settings.videoSource', c), 'local');
});

test('source feed honors the end of pagination returned by the router', async () => {
  const c = app();
  c.requestJson = async () => ({ data: [{ videoId: 'ext-bbb' }], hasMore: false });
  await vm.runInContext('loadFeed(true)', c);
  assert.equal(vm.runInContext('state.hasMore', c), false);
});

test('launch does not include the probe that changes sources and activates a device', () => {
  assert.equal(fs.readFileSync(path.join(assets, 'index.html'), 'utf8').includes('api_probe.js'), false);
});

test('saved external videos use the same-origin media proxy when reopened', () => {
  const c = app();
  c.savedVideo = { m3u8Url: 'https://cdn.example/master.m3u8?token=a&part=2' };
  assert.equal(vm.runInContext('playbackUrl(savedVideo)', c),
    '/api/source/media?url=' + encodeURIComponent(c.savedVideo.m3u8Url));
  c.savedVideo.m3u8Url = '/api/source/media?url=https%3A%2F%2Fcdn.example%2Fmaster.m3u8';
  assert.equal(vm.runInContext('playbackUrl(savedVideo)', c), c.savedVideo.m3u8Url);
  c.savedVideo.m3u8Url = '/api/m3u8?path=video&videoId=123';
  assert.equal(vm.runInContext('playbackUrl(savedVideo)', c), c.savedVideo.m3u8Url);
});

test('external videos do not request related content from the local source', async () => {
  const c = app();
  let calls = 0;
  c.requestJson = async () => { calls++; return {}; };
  await vm.runInContext("loadRelatedVideos({videoId: 'ext-old', m3u8Url: 'https://cdn.example/master.m3u8'})", c);
  assert.equal(calls, 0);
  assert.equal(vm.runInContext("$('relatedSection').hidden", c), true);
});

test('closing the mini-player clears its current video without a reference error', () => {
  const c = app();
  vm.runInContext(`
    document.body = { classList: { remove() {} } };
    updateCounts = () => {};
    state.current = { videoId: 'ext-bbb' };
    state.minimized = true;
    stopMiniPlayer();
  `, c);
  assert.equal(vm.runInContext('state.current', c), null);
  assert.equal(vm.runInContext('state.minimized', c), false);
});

test('a pending source switch prevents a second native preference mutation', async () => {
  const c = app();
  let release;
  let calls = 0;
  c.fetch = () => { calls++; return new Promise(resolve => { release = resolve; }); };
  vm.runInContext('loadFeed = async () => {}', c);
  const pending = vm.runInContext("switchVideoSource('currentapk')", c);
  await vm.runInContext("switchVideoSource('local')", c);
  assert.equal(calls, 1);
  release({ ok: true, json: async () => ({ code: 200, current: 'currentapk' }) });
  await pending;
  assert.equal(vm.runInContext('sourceSwitchInProgress', c), false);
});

test('an old startup source response cannot replace an explicit switch', async () => {
  const c = app();
  let release;
  c.requestJson = () => new Promise(resolve => { release = resolve; });
  c.fetch = async () => ({ ok: true, json: async () => ({ code: 200, current: 'currentapk' }) });
  vm.runInContext("loadFeed = async () => {}; state.settings.videoSource = 'local'", c);
  const startup = vm.runInContext('initializeVideoSource()', c);
  await vm.runInContext("switchVideoSource('currentapk')", c);
  release({ current: 'local' });
  await startup;
  assert.equal(vm.runInContext('state.settings.videoSource', c), 'currentapk');
});

test('opening saved content fetches a fresh detail URL using its stable content id', async () => {
  const c = app();
  const urls = [];
  c.requestJson = async url => {
    urls.push(url);
    return { code: 200, data: { videoId: 'current-42', contentId: '42', m3u8Url: '/api/source/media?url=fresh' } };
  };
  c.saved = { sourceKey: 'currentapk', videoId: 'current-42', contentId: '42', m3u8Url: 'https://expired.example/list.m3u8' };
  const updated = await vm.runInContext('resolveSourceVideo(saved)', c);
  assert.deepEqual(urls, ['/api/source/detail?id=42']);
  assert.equal(updated.m3u8Url, '/api/source/media?url=fresh');
});

test('local and legacy external videos keep their existing playback path', async () => {
  const c = app();
  c.requestJson = async () => { throw new Error('Unexpected detail request'); };
  c.saved = { videoId: 42, m3u8Url: '/api/m3u8?videoId=42' };
  assert.equal(await vm.runInContext('resolveSourceVideo(saved)', c), c.saved);
});

test('detail responses for another video are rejected before playback', async () => {
  const c = app();
  c.requestJson = async () => ({ code: 200, data: { videoId: 'current-99', m3u8Url: '/wrong' } });
  await assert.rejects(vm.runInContext("resolveSourceVideo({sourceKey:'currentapk',videoId:'current-42',contentId:'42'})", c), /对应视频/);
});

test('stopping playback cancels a pending detail request and prevents reopening', async () => {
  const c = app();
  let release, signal;
  c.requestJson = (_, s) => { signal = s; return new Promise(resolve => { release = resolve; }); };
  const pending = vm.runInContext("openVideo({sourceKey:'currentapk',videoId:'current-42',contentId:'42'}, [])", c);
  vm.runInContext('playerOpenId++; sourceDetailController.abort()', c);
  release({ code: 200, data: { videoId: 'current-42', m3u8Url: '/fresh' } });
  await pending;
  assert.equal(signal.aborted, true);
  assert.equal(vm.runInContext('state.current', c), null);
});

test('refreshing an expired address preserves playback position for the same video', async () => {
  const c = app();
  c.requestJson = async () => ({ code: 200, data: { videoId: 'current-42', contentId: '42', m3u8Url: '/fresh' } });
  const switched = [];
  c.player = { currentTime: 23, notice: {}, switchUrl: async url => switched.push(url) };
  vm.runInContext("art=player; hls={}; state.current={sourceKey:'currentapk',videoId:'current-42',contentId:'42'}", c);
  await vm.runInContext('refreshSourcePlayback(hls)', c);
  assert.deepEqual(switched, ['/fresh']);
  assert.equal(c.player.seek, 23);
});

test('search pagination preserves json.lastId cursor and falls back to last videoId when missing', async () => {
  const c = app();
  const urls = [];
  c.requestJson = async url => {
    urls.push(url);
    if (urls.length === 1) {
      return { data: [{ videoId: 'current-10' }], lastId: 'cursor_abc', hasMore: true };
    }
    return { data: [{ videoId: 'current-11' }], hasMore: false };
  };
  vm.runInContext("state.mode = 'search'; state.query = '测试'", c);
  await vm.runInContext('loadFeed(true)', c);
  assert.equal(vm.runInContext('state.lastId', c), 'cursor_abc');
  await vm.runInContext('loadFeed(false)', c);
  assert.equal(new URL('https://app.local' + urls[1]).searchParams.get('lastId'), 'cursor_abc');
  assert.equal(vm.runInContext('state.lastId', c), 'current-11');
});

test('openVideo shows loading state on triggerEl and cleans up after resolving detail', async () => {
  const c = app();
  const classes = new Set();
  const attrs = {};
  const toasts = [];
  const toastRemoved = [];
  c.toast = (msg, type) => toasts.push({ msg, type });
  c.document.getElementById('toast').classList.remove = name => toastRemoved.push(name);
  let release;
  c.requestJson = () => new Promise(resolve => { release = resolve; });
  vm.runInContext(`
    showDialog = () => {};
    initPlayer = () => { art = { poster: '', switchUrl: async () => {}, notice: {} }; };
    syncMiniPlayerUi = () => {};
    syncMiniPlayButton = () => {};
    saveRecState = () => {};
    RedHeartRec.recordWatch = s => s;
    updateCounts = () => {};
    updatePlayerFavorite = () => {};
    renderQueue = () => {};
    loadRelatedVideos = () => {};
    el = () => ({ addEventListener() {}, append() {} });
  `, c);
  c.triggerEl = {
    classList: { add(name) { classes.add(name); }, remove(name) { classes.delete(name); } },
    setAttribute(k, v) { attrs[k] = v; },
    removeAttribute(k) { delete attrs[k]; }
  };
  const pending = vm.runInContext("openVideo({sourceKey:'currentapk',videoId:'current-42',contentId:'42'}, [], { triggerEl })", c);
  assert.equal(classes.has('is-loading'), true);
  assert.equal(attrs['aria-busy'], 'true');
  assert.match(toasts[0].msg, /正在获取播放地址/);
  release({ code: 200, data: { videoId: 'current-42', contentId: '42', m3u8Url: '/api/source/media?url=fresh' } });
  await pending;
  assert.equal(classes.has('is-loading'), false);
  assert.equal('aria-busy' in attrs, false);
  assert.equal(toastRemoved.includes('show'), true);
});

test('feedHeading hides unsupported controls in currentapk mode and restores them for local', () => {
  const c = app({ keepFeedHeading: true });
  vm.runInContext("state.settings.videoSource = 'currentapk'; state.mode = 'classify'; feedHeading();", c);
  assert.equal(vm.runInContext("$('categoryTrigger').hidden", c), true);
  assert.equal(vm.runInContext("$('exploreTabs').hidden", c), true);
  assert.equal(vm.runInContext("$('sortTrigger').hidden", c), true);
  assert.equal(vm.runInContext("$('feedTitle').textContent", c), '新内容源');
  vm.runInContext("state.settings.videoSource = 'local'; state.mode = 'classify'; feedHeading();", c);
  assert.equal(vm.runInContext("$('categoryTrigger').hidden", c), false);
  assert.equal(vm.runInContext("$('exploreTabs').hidden", c), false);
  assert.equal(vm.runInContext("$('sortTrigger').hidden", c), false);
});

test('renderSettings reuses cached source options without redundant /api/source requests', async () => {
  const c = app({ keepRenderSettings: true });
  let calls = 0;
  c.fetch = async () => {
    calls++;
    return {
      ok: true,
      json: async () => ({
        options: [
          { key: 'local', note: '原有源说明' },
          { key: 'currentapk', note: '新源说明' }
        ]
      })
    };
  };
  vm.runInContext('updateCounts = () => {};', c);
  vm.runInContext('renderSettings();', c);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls, 1);
  assert.equal(vm.runInContext("$('videoSourceNote').textContent", c), '新源说明');
  vm.runInContext('renderSettings();', c);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls, 1);
});
