function readStoredJson(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (error) {
        localStorage.removeItem(key);
        return fallback;
      }
    }

    function writeStoredJson(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (error) {
        showToast('本地存储空间不足');
      }
    }

    function makeElement(tag, className, text) {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (text !== undefined) element.textContent = text;
      return element;
    }

    function makeImage(src, alt = '') {
      const image = document.createElement('img');
      image.loading = 'lazy';
      image.alt = alt;
      image.src = src || '/logo.png';
      image.addEventListener('error', () => {
        if (!image.classList.contains('image-fallback')) {
          image.classList.add('image-fallback');
          image.src = '/logo.png';
        }
      }, { once: true });
      return image;
    }

    function makeHeartIcon() {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z');
      svg.append(path);
      return svg;
    }

    async function fetchJson(url, timeoutMs = 15000) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok || body.code >= 400) {
          throw new Error(body.msg || '请求失败');
        }
        return body;
      } finally {
        clearTimeout(timer);
      }
    }

    const state = {
      mode: 'classify',
      localType: '',
      classifyId: 2,
      sortType: 1,
      page: 1,
      lastId: 0,
      searchQuery: '',
      videos: [],
      currentVideo: null,
      currentIndex: -1,
      autoNext: true,
      wideMode: false,
      miniDismissed: false,
      favorites: readStoredJson('hx_favorites', []),
      history: readStoredJson('hx_history', []),
      progressMap: readStoredJson('hx_progress', {}),
    };

    let art = null;
    let hlsInstance = null;

    // =========================================================================
    // Disclaimer Modal
    // =========================================================================
    function acceptDisclaimer() {
      document.getElementById('disclaimerModal').classList.add('hide');
      sessionStorage.setItem('disclaimer_accepted', '1');
    }

    function rejectDisclaimer() {
      if (art) {
        try { art.pause(); } catch (e) {}
      }
      const message = makeElement('div', 'exit-message', '已退出应用，请关闭窗口。');
      document.body.replaceChildren(message);
    }

    function showDisclaimerModal() {
      document.getElementById('disclaimerModal').classList.remove('hide');
    }

    // =========================================================================
    // Helpers
    // =========================================================================
    function formatDuration(sec) {
      if (!sec || isNaN(sec)) return '00:00';
      sec = Math.floor(sec);
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = sec % 60;
      if (h > 0) {
        return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      }
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    function showToast(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove('show'), 2000);
    }

    function updateLibraryBadges() {
      document.getElementById('favCountBadge').textContent = state.favorites.length;
      document.getElementById('histCountBadge').textContent = state.history.length;
      const mobFav = document.getElementById('favCountMobile');
      if (mobFav) mobFav.textContent = state.favorites.length;
    }

    // =========================================================================
    // Custom Docked Mini-Player Observer
    // =========================================================================
    function initMiniPlayerObserver() {
      const anchor = document.getElementById('playerStageAnchor');
      const box = document.getElementById('playerFloatingBox');
      if (!anchor || !box || !('IntersectionObserver' in window)) return;

      const observer = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (!entry.isIntersecting) {
          if (!state.miniDismissed && state.currentVideo) {
            box.classList.add('is-mini');
          }
        } else {
          state.miniDismissed = false;
          box.classList.remove('is-mini');
        }
      }, { threshold: 0.15 });

      observer.observe(anchor);
    }

    function scrollToMainPlayer() {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function closeMiniPlayer() {
      state.miniDismissed = true;
      document.getElementById('playerFloatingBox').classList.remove('is-mini');
      if (art) {
        try { art.pause(); } catch (e) {}
      }
    }

    // =========================================================================
    // Short Video Vertical Swipe / Wheel Navigation
    // =========================================================================
    function initShortVideoGestures() {
      const anchor = document.getElementById('playerStageAnchor');
      if (!anchor) return;

      let wheelLock = false;
      anchor.addEventListener('wheel', (e) => {
        if (state.mode !== 'short') return;
        e.preventDefault();
        if (wheelLock) return;
        if (Math.abs(e.deltaY) < 25) return;
        wheelLock = true;
        if (e.deltaY > 0) {
          playNextVideo();
        } else {
          playPrevVideo();
        }
        setTimeout(() => { wheelLock = false; }, 420);
      }, { passive: false });

      let touchStartY = 0;
      anchor.addEventListener('touchstart', (e) => {
        if (state.mode !== 'short' || !e.touches[0]) return;
        touchStartY = e.touches[0].clientY;
      }, { passive: true });

      anchor.addEventListener('touchend', (e) => {
        if (state.mode !== 'short' || !e.changedTouches[0]) return;
        const dy = touchStartY - e.changedTouches[0].clientY;
        if (Math.abs(dy) > 50) {
          if (dy > 0) playNextVideo();
          else playPrevVideo();
        }
      }, { passive: true });
    }

    // =========================================================================
    // Player Initialization (Optimized HLS startup speed)
    // =========================================================================
    function initPlayer() {
      art = new Artplayer({
        container: '#artplayer-app',
        url: '',
        type: 'm3u8',
        volume: 0.85,
        isLive: false,
        muted: false,
        autoplay: true,
        pip: true,
        autoSize: false,
        autoMini: false,
        screenshot: true,
        setting: true,
        loop: false,
        flip: true,
        playbackRate: true,
        aspectRatio: true,
        fullscreen: true,
        fullscreenWeb: true,
        miniProgressBar: true,
        mutex: true,
        backdrop: true,
        playsInline: true,
        autoPlayback: false,
        theme: '#e50914',
        lang: 'zh-cn',
        moreVideoAttr: {
          crossOrigin: 'anonymous',
          playsInline: true,
          preload: 'auto',
        },
        customType: {
          m3u8: function (video, url, artInstance) {
            if (Hls.isSupported()) {
              if (hlsInstance) {
                hlsInstance.destroy();
              }
              const hls = new Hls({
                enableWorker: true,
                lowLatencyMode: false,
                startFragPrefetch: true,
                startLevel: -1,
                maxBufferLength: 20,
                maxMaxBufferLength: 60,
                backBufferLength: 30,
                manifestLoadingTimeOut: 8000,
                fragLoadingTimeOut: 10000,
              });
              hls.loadSource(url);
              hls.attachMedia(video);
              hls.on(Hls.Events.ERROR, (_, data) => {
                if (!data.fatal) return;
                if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                  artInstance.notice.show = '网络波动，正在重试';
                  hls.startLoad();
                } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                  artInstance.notice.show = '播放异常，正在恢复';
                  hls.recoverMediaError();
                } else {
                  artInstance.notice.show = '视频加载失败，请切换视频重试';
                  hls.destroy();
                }
              });
              hlsInstance = hls;
              artInstance.hls = hls;
              artInstance.on('destroy', () => hls.destroy());
            } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
              video.src = url;
            } else {
              artInstance.notice.show = '当前环境不支持 HLS 播放';
            }
          },
        },
      });

      art.on('video:timeupdate', () => {
        if (state.currentVideo && art.currentTime > 3) {
          state.progressMap[state.currentVideo.videoId] = Math.floor(art.currentTime);
          writeStoredJson('hx_progress', state.progressMap);
        }
      });

      art.on('video:ended', () => {
        if (state.autoNext || state.mode === 'short') {
          playNextVideo();
        }
      });

      initMiniPlayerObserver();
      initShortVideoGestures();
    }

    // =========================================================================
    // Playback & Prefetching
    // =========================================================================
    function prefetchUpcoming(index) {
      [index + 1, index + 2].forEach(idx => {
        if (idx >= 0 && idx < state.videos.length) {
          const nv = state.videos[idx];
          if (nv && nv.videoUrl) {
            fetch(`/api/prefetch?videoId=${nv.videoId}&path=${encodeURIComponent(nv.videoUrl)}`).catch(() => {});
          }
        }
      });
    }

    function playVideoByIndex(index, scrollToPlayer = false) {
      if (index < 0 || index >= state.videos.length) return;
      const v = state.videos[index];
      state.currentIndex = index;
      state.currentVideo = v;

      document.getElementById('nowTitle').textContent = v.title;
      document.getElementById('miniTitle').textContent = v.title;
      document.getElementById('shortAuthor').textContent = `@${v.nickName || '官方频道'}`;
      document.getElementById('shortTitle').textContent = v.title;

      const author = document.getElementById('nowAuthor');
      const authorChildren = [];
      if (v.avatarUrl) {
        const avatar = makeImage(v.avatarUrl, '');
        authorChildren.push(avatar);
      }
      authorChildren.push(makeElement('span', '', v.nickName || '官方频道'));
      author.replaceChildren(...authorChildren);
      document.getElementById('nowStats').textContent = `· ${formatDuration(v.playTime)} · ${v.width}×${v.height}`;

      const tagsContainer = document.getElementById('nowTags');
      tagsContainer.replaceChildren(...(v.tags || []).map(tag => {
        const item = makeElement('button', 'tag-pill', '#' + tag);
        item.type = 'button';
        item.addEventListener('click', () => searchTag(tag));
        return item;
      }));

      updateFavButtonState();
      highlightActiveCards();
      prefetchUpcoming(index);

      if (art && v.m3u8Url) {
        art.poster = (state.mode === 'short' ? (v.verticalCoverUrl || v.coverUrl) : v.coverUrl) || '';
        art.switchUrl(v.m3u8Url);
        const savedTime = state.progressMap[v.videoId];
        if (state.mode !== 'short' && savedTime && savedTime > 5 && savedTime < (v.playTime - 10)) {
          setTimeout(() => {
            if (art && state.currentVideo && state.currentVideo.videoId === v.videoId) {
              art.seek = savedTime;
              showToast(`已恢复上次观看进度 ${formatDuration(savedTime)}`);
            }
          }, 700);
        }
      }

      state.history = [v, ...state.history.filter(x => x.videoId !== v.videoId)].slice(0, 100);
      writeStoredJson('hx_history', state.history);
      updateLibraryBadges();

      if (scrollToPlayer) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    function playNextVideo() {
      if (state.videos.length === 0) return;
      const nextIdx = (state.currentIndex + 1) % state.videos.length;
      playVideoByIndex(nextIdx, false);
    }

    function playPrevVideo() {
      if (state.videos.length === 0) return;
      const prevIdx = (state.currentIndex - 1 + state.videos.length) % state.videos.length;
      playVideoByIndex(prevIdx, false);
    }

    function toggleAutoNext() {
      state.autoNext = !state.autoNext;
      const btn = document.getElementById('autoNextBtn');
      btn.classList.toggle('active', state.autoNext);
      showToast(state.autoNext ? '已开启自动连播' : '已关闭自动连播');
    }

    function toggleWideMode() {
      state.wideMode = !state.wideMode;
      document.getElementById('theaterSection').classList.toggle('wide-mode', state.wideMode);
      document.getElementById('wideBtn').classList.toggle('active', state.wideMode);
    }

    function updateShortModeLayout() {
      const isShort = state.mode === 'short';
      document.getElementById('theaterSection').classList.toggle('short-mode', isShort);
      document.getElementById('videoGrid').classList.toggle('short-grid', isShort);
      const topShortBtn = document.getElementById('shortModeTopBtn');
      if (topShortBtn) topShortBtn.classList.toggle('active', isShort);
    }

    // =========================================================================
    // Favorites
    // =========================================================================
    function isFavorited(videoId) {
      return state.favorites.some(x => x.videoId === videoId);
    }

    function toggleFavoriteCurrent() {
      if (!state.currentVideo) return;
      toggleFavoriteVideo(state.currentVideo);
    }

    function toggleFavoriteVideo(v, event) {
      if (event) event.stopPropagation();
      const exists = isFavorited(v.videoId);
      if (exists) {
        state.favorites = state.favorites.filter(x => x.videoId !== v.videoId);
        showToast('已移出收藏夹');
      } else {
        state.favorites = [v, ...state.favorites];
        showToast('已加入收藏夹');
      }
      writeStoredJson('hx_favorites', state.favorites);
      updateLibraryBadges();
      updateFavButtonState();
      renderVideoGrid();
    }

    function updateFavButtonState() {
      const btn = document.getElementById('favCurrentBtn');
      const shortBtn = document.getElementById('shortFavBtn');
      const txt = document.getElementById('favCurrentText');
      if (!state.currentVideo) return;
      const fav = isFavorited(state.currentVideo.videoId);
      btn.classList.toggle('fav-active', fav);
      if (shortBtn) shortBtn.classList.toggle('fav-active', fav);
      txt.textContent = fav ? '已收藏' : '收藏';
    }

    // =========================================================================
    // Render Queue & Video Grid
    // =========================================================================
    function renderQueue() {
      document.getElementById('queueCount').textContent = state.videos.length;
      const container = document.getElementById('queueList');
      const items = state.videos.map((v, i) => {
        const item = makeElement('button', 'queue-item' + (i === state.currentIndex ? ' active' : ''));
        item.type = 'button';
        item.id = `q-item-${i}`;
        item.addEventListener('click', () => playVideoByIndex(i, false));

        const thumbWrap = makeElement('span', 'queue-thumb-wrap');
        thumbWrap.append(makeImage(v.coverUrl, ''));
        thumbWrap.append(makeElement('span', 'queue-duration', formatDuration(v.playTime)));

        const meta = makeElement('span', 'queue-meta');
        meta.append(makeElement('span', 'queue-item-title', v.title));
        meta.append(makeElement('span', 'queue-item-author', v.nickName || '官方频道'));
        item.append(thumbWrap, meta);
        return item;
      });
      container.replaceChildren(...items);
    }

    function renderVideoGrid() {
      const grid = document.getElementById('videoGrid');
      if (state.videos.length === 0) {
        grid.replaceChildren(makeElement('div', 'feed-message', '暂无视频内容'));
        return;
      }
      const isShort = state.mode === 'short';
      const cards = state.videos.map((v, i) => {
        const fav = isFavorited(v.videoId);
        const thumb = isShort ? (v.verticalCoverUrl || v.coverUrl) : v.coverUrl;
        const card = makeElement('article', 'video-card' + (i === state.currentIndex ? ' playing' : ''));
        card.id = `v-card-${i}`;
        card.tabIndex = 0;
        card.addEventListener('click', () => playVideoByIndex(i, true));
        card.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            playVideoByIndex(i, true);
          }
        });

        const thumbWrap = makeElement('div', 'card-thumb');
        thumbWrap.append(makeImage(thumb, v.title));
        const favButton = makeElement('button', 'card-fav-btn' + (fav ? ' active' : ''));
        favButton.type = 'button';
        favButton.title = '收藏';
        favButton.setAttribute('aria-label', fav ? '取消收藏' : '收藏');
        favButton.append(makeHeartIcon());
        favButton.addEventListener('click', event => toggleFavoriteVideo(v, event));
        thumbWrap.append(favButton, makeElement('span', 'card-duration', formatDuration(v.playTime)));

        const body = makeElement('div', 'card-body');
        const title = makeElement('div', 'card-title', v.title);
        title.title = v.title;
        const footer = makeElement('div', 'card-footer');
        footer.append(makeElement('span', 'card-author', v.nickName || '官方频道'));
        footer.append(makeElement('span', '', v.tags && v.tags[0] ? '#' + v.tags[0] : ''));
        body.append(title, footer);
        card.append(thumbWrap, body);
        return card;
      });
      grid.replaceChildren(...cards);
    }
    function highlightActiveCards() {
      document.querySelectorAll('.queue-item').forEach((el, idx) => {
        el.classList.toggle('active', idx === state.currentIndex);
      });
      document.querySelectorAll('.video-card').forEach((el, idx) => {
        el.classList.toggle('playing', idx === state.currentIndex);
      });
      const activeQueueEl = document.getElementById(`q-item-${state.currentIndex}`);
      if (activeQueueEl) {
        activeQueueEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    // =========================================================================
    // Data Fetching
    // =========================================================================
    function renderCategories(categories) {
      const cats = (categories || []).filter(c => c.classifyId !== 1 && c.classifyId !== 2);
      const navContainer = document.getElementById('categoryNavList');
      navContainer.replaceChildren(...cats.map(category => {
        const item = makeElement('button', 'nav-item', category.classifyTitle);
        item.type = 'button';
        item.addEventListener('click', () => switchFeed('classify', category.classifyId, category.classifyTitle, item));
        return item;
      }));
      const mobile = document.getElementById('mobileCategoryChips');
      if (mobile) {
        mobile.replaceChildren(...cats.map(category => {
          const item = makeElement('button', 'mobile-nav-chip', category.classifyTitle);
          item.type = 'button';
          item.addEventListener('click', () => switchFeed('classify', category.classifyId, category.classifyTitle, item));
          return item;
        }));
      }
    }

    function showFeedError(message) {
      const grid = document.getElementById('videoGrid');
      const box = makeElement('div', 'feed-message');
      box.append(makeElement('span', '', message || '内容加载失败'));
      const retry = makeElement('button', 'retry-button', '重试');
      retry.type = 'button';
      retry.addEventListener('click', () => fetchFeed(true));
      box.append(retry);
      grid.replaceChildren(box);
    }

    function toggleQueue() {
      const panel = document.querySelector('.queue-panel');
      const button = document.getElementById('queueToggle');
      const collapsed = panel.classList.toggle('collapsed');
      button.textContent = collapsed ? '展开' : '收起';
      button.setAttribute('aria-expanded', String(!collapsed));
    }

    async function initApp() {
      if (sessionStorage.getItem('disclaimer_accepted') === '1') {
        document.getElementById('disclaimerModal').classList.add('hide');
      }
      updateLibraryBadges();
      initPlayer();
      document.getElementById('queueToggle').addEventListener('click', toggleQueue);
      if (window.matchMedia('(max-width: 820px)').matches) {
        document.querySelector('.queue-panel').classList.add('collapsed');
        document.getElementById('queueToggle').textContent = '展开';
        document.getElementById('queueToggle').setAttribute('aria-expanded', 'false');
      }

      try {
        const data = await fetchJson('/api/init');
        renderCategories(data.categories);
      } catch (error) {
        showToast('分类加载失败，仍可使用默认频道');
      }

      await fetchFeed(true);
    }

    async function fetchFeed(reset = true) {
      if (reset) {
        state.page = 1;
        state.lastId = 0;
      }

      updateShortModeLayout();
      const btn = document.getElementById('loadMoreBtn');
      btn.textContent = '加载中...';
      btn.disabled = true;
      if (reset && state.videos.length === 0) {
        document.getElementById('videoGrid').replaceChildren(makeElement('div', 'feed-message', '正在加载内容...'));
      }

      try {
        const params = new URLSearchParams({
          mode: state.mode,
          classifyId: state.classifyId,
          sortType: state.sortType,
          page: state.page,
          pageSize: 24,
          lastId: state.lastId,
          q: state.searchQuery,
        });
        const json = await fetchJson(`/api/videos?${params.toString()}`, 20000);
        const items = Array.isArray(json.data) ? json.data : [];

        if (reset) {
          state.videos = items;
        } else {
          const known = new Set(state.videos.map(video => video.videoId));
          state.videos = [...state.videos, ...items.filter(video => !known.has(video.videoId))];
        }
        renderQueue();
        renderVideoGrid();
        if (reset && items.length > 0) {
          playVideoByIndex(0, false);
        }
        if (items.length > 0) {
          state.lastId = items[items.length - 1].videoId || 0;
        }
        btn.textContent = items.length > 0 ? '加载更多' : '已加载全部';
        btn.disabled = items.length === 0;
      } catch (error) {
        if (!reset) state.page = Math.max(1, state.page - 1);
        if (reset) showFeedError(error.message);
        btn.textContent = '点击重试';
        btn.disabled = false;
        showToast(error.name === 'AbortError' ? '请求超时' : '内容加载失败');
      }
    }
    function switchFeed(mode, classifyId, title, navEl) {
      state.mode = mode;
      state.localType = '';
      state.classifyId = classifyId;
      document.getElementById('feedTitle').textContent = title;
      document.getElementById('sortTabs').style.display = mode === 'classify' ? 'flex' : 'none';
      document.getElementById('localFilterWrap').style.display = 'none';
      document.getElementById('loadMoreWrap').style.display = 'flex';

      if (navEl) {
        document.querySelectorAll('.nav-item, .mobile-nav-chip').forEach(el => el.classList.remove('active'));
        navEl.classList.add('active');
      } else if (mode === 'short') {
        document.querySelectorAll('.nav-item, .mobile-nav-chip').forEach(el => el.classList.remove('active'));
        const navShort = document.getElementById('navShortItem');
        if (navShort) navShort.classList.add('active');
      }
      fetchFeed(true);
    }

    function switchLocalFeed(type, title, navEl) {
      state.mode = 'local';
      state.localType = type;
      updateShortModeLayout();
      document.getElementById('feedTitle').textContent = title;
      document.getElementById('sortTabs').style.display = 'none';
      document.getElementById('localFilterWrap').style.display = 'flex';
      document.getElementById('localFilterInput').value = '';
      document.getElementById('loadMoreWrap').style.display = 'none';

      if (navEl) {
        document.querySelectorAll('.nav-item, .mobile-nav-chip').forEach(el => el.classList.remove('active'));
        navEl.classList.add('active');
      }

      state.videos = type === 'favorites' ? [...state.favorites] : [...state.history];
      renderQueue();
      renderVideoGrid();
      if (state.videos.length > 0) {
        playVideoByIndex(0, false);
      }
    }

    function filterLocalVideos(keyword) {
      const source = state.localType === 'favorites' ? state.favorites : state.history;
      const q = (keyword || '').trim().toLowerCase();
      if (!q) {
        state.videos = [...source];
      } else {
        state.videos = source.filter(v =>
          (v.title || '').toLowerCase().includes(q) ||
          (v.nickName || '').toLowerCase().includes(q) ||
          (v.tags || []).some(t => t.toLowerCase().includes(q))
        );
      }
      renderQueue();
      renderVideoGrid();
    }

    function changeSort(sortType, btnEl) {
      state.sortType = sortType;
      document.querySelectorAll('.sort-tab').forEach(b => b.classList.remove('active'));
      btnEl.classList.add('active');
      fetchFeed(true);
    }

    function doSearch() {
      const q = document.getElementById('searchInput').value.trim();
      if (!q) return;
      state.mode = 'search';
      state.localType = '';
      state.searchQuery = q;
      document.getElementById('feedTitle').textContent = `搜索结果: "${q}"`;
      document.getElementById('sortTabs').style.display = 'none';
      document.getElementById('localFilterWrap').style.display = 'none';
      document.getElementById('loadMoreWrap').style.display = 'flex';
      document.querySelectorAll('.nav-item, .mobile-nav-chip').forEach(el => el.classList.remove('active'));
      fetchFeed(true);
    }

    function searchTag(tag) {
      document.getElementById('searchInput').value = tag;
      doSearch();
    }

    function loadMoreVideos() {
      state.page += 1;
      fetchFeed(false);
    }

    window.addEventListener('keydown', (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (state.mode === 'short') {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          playNextVideo();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          playPrevVideo();
        }
      } else if (e.key === 'n' || e.key === 'N') {
        playNextVideo();
      }
    });

    window.addEventListener('DOMContentLoaded', initApp);
