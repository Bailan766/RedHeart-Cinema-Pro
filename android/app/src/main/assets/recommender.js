(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.RedHeartRec = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'hx_rec_profile';
  const GENERIC_AUTHORS = new Set(['', '官方推荐', '精选频道', '未知作者']);
  const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
  const DISLIKE_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
  const EXPLORATION_SLOTS = new Set([3, 7, 11, 15, 19, 23]);

  function createEmptyState() {
    return {
      version: 1,
      searches: [],
      categories: {},
      watches: [],
      dislikes: {
        videoIds: [],
        tags: {},
        authors: {},
      },
      seenIds: [],
      resetBaselineIds: [],
    };
  }

  function cleanString(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function cleanTags(tags, maxCount) {
    if (!Array.isArray(tags)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of tags) {
      const t = cleanString(raw);
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
        if (out.length >= maxCount) break;
      }
    }
    return out;
  }

  function dedupeNumbers(values, maxCount) {
    if (!Array.isArray(values)) return [];
    const seen = new Set();
    const out = [];
    for (const v of values) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0 && !seen.has(n)) {
        seen.add(n);
        out.push(n);
        if (out.length >= maxCount) break;
      }
    }
    return out;
  }

  function normalizeState(raw) {
    const base = createEmptyState();
    if (!raw || typeof raw !== 'object') return base;

    if (Array.isArray(raw.searches)) {
      const seenQ = new Set();
      for (const item of raw.searches) {
        const q = cleanString(item && item.q);
        const ts = Number(item && item.ts) || Date.now();
        if (q.length >= 2 && q.length <= 24 && !seenQ.has(q)) {
          seenQ.add(q);
          base.searches.push({ q, ts });
          if (base.searches.length >= 40) break;
        }
      }
    }

    if (raw.categories && typeof raw.categories === 'object') {
      const entries = Object.entries(raw.categories)
        .filter(([k, v]) => Number(k) > 2 && v && typeof v === 'object')
        .sort((a, b) => (Number(b[1].lastTs) || 0) - (Number(a[1].lastTs) || 0))
        .slice(0, 30);
      for (const [k, v] of entries) {
        base.categories[k] = {
          count: Math.max(1, Number(v.count) || 1),
          lastTs: Number(v.lastTs) || Date.now(),
          title: cleanString(v.title),
        };
      }
    }

    if (Array.isArray(raw.watches)) {
      const seenWatch = new Set();
      for (const w of raw.watches) {
        const vid = Number(w && w.videoId);
        if (!Number.isFinite(vid) || vid <= 0 || seenWatch.has(vid)) continue;
        seenWatch.add(vid);
        base.watches.push({
          videoId: vid,
          tags: cleanTags(w.tags, 8),
          nickName: cleanString(w.nickName),
          playTime: Math.max(0, Number(w.playTime) || 0),
          watchedSec: Math.max(0, Math.floor(Number(w.watchedSec) || 0)),
          short: Boolean(w.short),
          ts: Number(w.ts) || Date.now(),
        });
        if (base.watches.length >= 120) break;
      }
    }

    if (raw.dislikes && typeof raw.dislikes === 'object') {
      base.dislikes.videoIds = dedupeNumbers(raw.dislikes.videoIds, 300);
      if (raw.dislikes.tags && typeof raw.dislikes.tags === 'object') {
        for (const [tag, info] of Object.entries(raw.dislikes.tags)) {
          const clean = cleanString(tag);
          if (clean && info && typeof info === 'object') {
            base.dislikes.tags[clean] = {
              count: Math.max(1, Number(info.count) || 1),
              lastTs: Number(info.lastTs) || Date.now(),
            };
          }
        }
      }
      if (raw.dislikes.authors && typeof raw.dislikes.authors === 'object') {
        for (const [author, info] of Object.entries(raw.dislikes.authors)) {
          const clean = cleanString(author);
          if (clean && !GENERIC_AUTHORS.has(clean) && info && typeof info === 'object') {
            base.dislikes.authors[clean] = {
              count: Math.max(1, Number(info.count) || 1),
              lastTs: Number(info.lastTs) || Date.now(),
            };
          }
        }
      }
    }

    base.seenIds = dedupeNumbers(raw.seenIds, 400);
    base.resetBaselineIds = dedupeNumbers(raw.resetBaselineIds, 300);
    return base;
  }

  function timeDecay(ts, now, halfLifeMs) {
    const age = Math.max(0, (now || Date.now()) - (Number(ts) || 0));
    return Math.pow(0.5, age / halfLifeMs);
  }

  function durationBucket(playTime) {
    const sec = Number(playTime) || 0;
    if (sec > 0 && sec < 180) return 'short';
    if (sec >= 180 && sec <= 1200) return 'medium';
    if (sec > 1200) return 'long';
    return 'unknown';
  }

  function recordSearch(recState, query, now) {
    const state = normalizeState(recState);
    const q = cleanString(query);
    if (q.length < 2 || q.length > 24) return state;
    const ts = Number(now) || Date.now();
    state.searches = [{ q, ts }, ...state.searches.filter(item => item.q !== q)].slice(0, 40);
    return state;
  }

  function recordCategory(recState, classifyId, title, now) {
    const state = normalizeState(recState);
    const cid = Number(classifyId);
    if (!Number.isFinite(cid) || cid <= 2) return state;
    const key = String(cid);
    const existing = state.categories[key] || { count: 0, lastTs: 0, title: '' };
    state.categories[key] = {
      count: existing.count + 1,
      lastTs: Number(now) || Date.now(),
      title: cleanString(title) || existing.title,
    };
    return normalizeState(state);
  }

  function recordWatch(recState, video, watchedSec, now) {
    const state = normalizeState(recState);
    const vid = Number(video && video.videoId);
    if (!Number.isFinite(vid) || vid <= 0) return state;
    const ts = Number(now) || Date.now();
    const sec = Math.max(0, Math.floor(Number(watchedSec) || 0));
    const existing = state.watches.find(w => w.videoId === vid);
    const entry = {
      videoId: vid,
      tags: cleanTags(video.tags, 8),
      nickName: cleanString(video.nickName),
      playTime: Math.max(0, Number(video.playTime) || 0),
      watchedSec: Math.max(existing ? existing.watchedSec : 0, sec),
      short: Number(video.height) > Number(video.width),
      ts,
    };
    state.watches = [entry, ...state.watches.filter(w => w.videoId !== vid)].slice(0, 120);
    state.resetBaselineIds = state.resetBaselineIds.filter(id => id !== vid);
    return state;
  }

  function recordFavorite(recState, video) {
    const state = normalizeState(recState);
    const vid = Number(video && video.videoId);
    if (!Number.isFinite(vid) || vid <= 0) return state;
    state.resetBaselineIds = state.resetBaselineIds.filter(id => id !== vid);
    state.dislikes.videoIds = state.dislikes.videoIds.filter(id => id !== vid);
    return state;
  }

  function recordDislike(recState, video, now) {
    const state = normalizeState(recState);
    const vid = Number(video && video.videoId);
    if (!Number.isFinite(vid) || vid <= 0) return state;
    const ts = Number(now) || Date.now();

    state.dislikes.videoIds = [vid, ...state.dislikes.videoIds.filter(id => id !== vid)].slice(0, 300);
    for (const tag of cleanTags(video.tags, 6)) {
      const prev = state.dislikes.tags[tag];
      state.dislikes.tags[tag] = {
        count: (prev ? prev.count : 0) + 1,
        lastTs: ts,
      };
    }
    const author = cleanString(video.nickName);
    if (author && !GENERIC_AUTHORS.has(author)) {
      const prev = state.dislikes.authors[author];
      state.dislikes.authors[author] = {
        count: (prev ? prev.count : 0) + 1,
        lastTs: ts,
      };
    }
    return state;
  }

  function recordSeen(recState, videoIds) {
    const state = normalizeState(recState);
    if (!Array.isArray(videoIds) || !videoIds.length) return state;
    const incoming = dedupeNumbers(videoIds, 100);
    const existingSet = new Set(incoming);
    const merged = [...incoming, ...state.seenIds.filter(id => !existingSet.has(id))];
    state.seenIds = merged.slice(0, 400);
    return state;
  }

  function resetProfile(favorites, history) {
    const fresh = createEmptyState();
    const ids = [];
    if (Array.isArray(favorites)) {
      for (const item of favorites) {
        if (item && item.videoId) ids.push(item.videoId);
      }
    }
    if (Array.isArray(history)) {
      for (const item of history) {
        if (item && item.videoId) ids.push(item.videoId);
      }
    }
    fresh.resetBaselineIds = dedupeNumbers(ids, 300);
    return fresh;
  }

  function clearWatchSignals(recState) {
    const state = normalizeState(recState);
    state.watches = [];
    state.seenIds = [];
    return state;
  }

  function addWeight(map, key, delta) {
    if (!key || !Number.isFinite(delta) || delta === 0) return;
    map[key] = (map[key] || 0) + delta;
  }

  function computeWatchEngagement(watchedSec, playTime, isFav) {
    const sec = Math.max(0, Number(watchedSec) || 0);
    const total = Math.max(0, Number(playTime) || 0);
    const ratio = total > 0 ? Math.min(1, sec / total) : (sec >= 60 ? 0.6 : 0.25);
    if (ratio >= 0.55 || sec >= 180) return { weight: 3.5, isBounce: false };
    if (ratio >= 0.2 || sec >= 45) return { weight: 1.8, isBounce: false };
    if (sec > 0 && sec <= 12 && total >= 60 && !isFav) return { weight: -0.8, isBounce: true };
    return { weight: 0.4, isBounce: false };
  }

  function buildProfile(input) {
    const params = input || {};
    const favorites = Array.isArray(params.favorites) ? params.favorites : [];
    const history = Array.isArray(params.history) ? params.history : [];
    const progress = params.progress && typeof params.progress === 'object' ? params.progress : {};
    const recState = normalizeState(params.recState);
    const now = Number(params.now) || Date.now();

    const baselineSet = new Set(recState.resetBaselineIds);
    const favoriteSet = new Set(favorites.map(v => Number(v && v.videoId)).filter(Boolean));
    const tagWeights = {};
    const authorWeights = {};
    const categoryWeights = {};
    const searchWeights = {};
    const durationScores = { short: 0, medium: 0, long: 0 };
    let portraitScore = 0;
    let landscapeScore = 0;

    // 1. Favorites (strong positive signal)
    favorites.forEach((video, idx) => {
      const vid = Number(video && video.videoId);
      if (!vid || baselineSet.has(vid)) return;
      const w = 5.0 * Math.pow(0.96, idx);
      cleanTags(video.tags, 8).forEach((tag, tagIdx) => {
        addWeight(tagWeights, tag, w / (1 + 0.08 * tagIdx));
      });
      const author = cleanString(video.nickName);
      if (author && !GENERIC_AUTHORS.has(author)) {
        addWeight(authorWeights, author, 4.5 * Math.pow(0.96, idx));
      }
      const bucket = durationBucket(video.playTime);
      if (bucket !== 'unknown') durationScores[bucket] += w;
      if (Number(video.height) > Number(video.width)) portraitScore += w;
      else landscapeScore += w;
    });

    // 2. Detailed watch records (completion-aware + time decay)
    const watchedMap = new Set();
    for (const watch of recState.watches) {
      watchedMap.add(watch.videoId);
      const decay = timeDecay(watch.ts, now, HALF_LIFE_MS);
      const { weight: engWeight, isBounce } = computeWatchEngagement(
        watch.watchedSec,
        watch.playTime,
        favoriteSet.has(watch.videoId)
      );
      const effective = engWeight * decay;
      cleanTags(watch.tags, 8).forEach((tag, tagIdx) => {
        addWeight(tagWeights, tag, effective / (1 + 0.08 * tagIdx));
      });
      if (watch.nickName && !GENERIC_AUTHORS.has(watch.nickName)) {
        addWeight(authorWeights, watch.nickName, (isBounce ? -0.4 : effective * 0.65));
      }
      if (!isBounce && effective > 0) {
        const bucket = durationBucket(watch.playTime);
        if (bucket !== 'unknown') durationScores[bucket] += effective;
        if (watch.short) portraitScore += effective;
        else landscapeScore += effective;
      }
    }

    // 3. Remaining history items not yet in recState.watches
    history.forEach((video, idx) => {
      const vid = Number(video && video.videoId);
      if (!vid || watchedMap.has(vid) || baselineSet.has(vid)) return;
      const idxDecay = Math.pow(0.95, idx);
      const savedSec = Number(progress[vid]) || 0;
      const playTime = Number(video.playTime) || 0;
      const eng = savedSec > 0
        ? computeWatchEngagement(savedSec, playTime, favoriteSet.has(vid))
        : { weight: 1.5, isBounce: false };
      const effective = eng.weight * idxDecay;
      cleanTags(video.tags, 8).forEach((tag, tagIdx) => {
        addWeight(tagWeights, tag, effective / (1 + 0.08 * tagIdx));
      });
      const author = cleanString(video.nickName);
      if (author && !GENERIC_AUTHORS.has(author)) {
        addWeight(authorWeights, author, (eng.isBounce ? -0.3 : effective * 0.6));
      }
      if (!eng.isBounce && effective > 0) {
        const bucket = durationBucket(playTime);
        if (bucket !== 'unknown') durationScores[bucket] += effective;
        if (Number(video.height) > Number(video.width)) portraitScore += effective;
        else landscapeScore += effective;
      }
    });

    // 4. Search keywords
    for (const s of recState.searches) {
      const decay = timeDecay(s.ts, now, HALF_LIFE_MS);
      addWeight(searchWeights, s.q, 3.0 * decay);
      addWeight(tagWeights, s.q, 2.4 * decay);
    }

    // 5. Category browsing
    for (const [cid, info] of Object.entries(recState.categories)) {
      const decay = timeDecay(info.lastTs, now, HALF_LIFE_MS);
      const weight = Math.min(5.0, Math.log1p(info.count) * 1.5) * decay;
      if (weight > 0.2) {
        categoryWeights[cid] = {
          id: Number(cid),
          title: info.title || '',
          weight,
        };
      }
    }

    // 6. Explicit negative feedback (dislikes)
    const hardBlockedAuthors = new Set();
    for (const [tag, info] of Object.entries(recState.dislikes.tags)) {
      const decay = timeDecay(info.lastTs, now, DISLIKE_HALF_LIFE_MS);
      addWeight(tagWeights, tag, -3.5 * info.count * decay);
    }
    for (const [author, info] of Object.entries(recState.dislikes.authors)) {
      const decay = timeDecay(info.lastTs, now, DISLIKE_HALF_LIFE_MS);
      addWeight(authorWeights, author, -4.0 * info.count * decay);
      if (info.count >= 2) {
        hardBlockedAuthors.add(author);
      }
    }

    const topTags = Object.entries(tagWeights)
      .filter(([, w]) => w > 0.3)
      .sort((a, b) => b[1] - a[1])
      .map(([tag, weight]) => ({ tag, weight }));

    const topAuthors = Object.entries(authorWeights)
      .filter(([, w]) => w > 0.3)
      .sort((a, b) => b[1] - a[1])
      .map(([author, weight]) => ({ author, weight }));

    const topCategories = Object.values(categoryWeights)
      .sort((a, b) => b.weight - a.weight);

    const topSearches = Object.entries(searchWeights)
      .filter(([, w]) => w > 0.3)
      .sort((a, b) => b[1] - a[1])
      .map(([q, weight]) => ({ q, weight }));

    let preferredBucket = 'unknown';
    let bestBucketScore = 0;
    for (const [bucket, score] of Object.entries(durationScores)) {
      if (score > bestBucketScore) {
        bestBucketScore = score;
        preferredBucket = bucket;
      }
    }

    const orientationTotal = portraitScore + landscapeScore;
    const prefersPortrait = orientationTotal > 5 ? (portraitScore / orientationTotal > 0.65) : null;

    const profileStrength =
      topTags.slice(0, 5).reduce((sum, item) => sum + item.weight, 0) +
      topAuthors.slice(0, 2).reduce((sum, item) => sum + item.weight, 0) +
      topSearches.slice(0, 2).reduce((sum, item) => sum + item.weight, 0) +
      topCategories.slice(0, 2).reduce((sum, item) => sum + item.weight, 0);

    return {
      tagWeights,
      authorWeights,
      categoryWeights,
      searchWeights,
      topTags,
      topAuthors,
      topCategories,
      topSearches,
      preferredBucket,
      prefersPortrait,
      dislikedIds: new Set(recState.dislikes.videoIds),
      hardBlockedAuthors,
      profileStrength,
      isColdStart: profileStrength < 1.5,
      stats: {
        tagCount: topTags.length,
        dislikeCount: recState.dislikes.videoIds.length,
      },
    };
  }

  function buildRecallPlan(profile, options) {
    const opts = options || {};
    const focusTag = cleanString(opts.focusTag);
    if (focusTag) {
      return { tags: [focusTag], authors: [], classifies: [] };
    }
    if (!profile || profile.isColdStart) {
      return { tags: [], authors: [], classifies: [] };
    }

    const page = Math.max(1, Number(opts.page) || 1);
    const seedOffset = Math.max(0, Number(opts.seedOffset) || 0);
    const tagsPool = profile.topTags.slice(0, 10).map(item => item.tag);
    const pickedTags = [];

    if (tagsPool.length <= 3) {
      pickedTags.push(...tagsPool);
    } else {
      // Keep top tag anchored on page 1, rotate additional tags across refreshes/pages
      const shift = (page - 1 + seedOffset) % tagsPool.length;
      if (shift === 0) {
        pickedTags.push(tagsPool[0], tagsPool[1], tagsPool[2]);
      } else {
        pickedTags.push(tagsPool[0]);
        for (let i = 0; i < tagsPool.length && pickedTags.length < 3; i++) {
          const candidate = tagsPool[(shift + i) % tagsPool.length];
          if (!pickedTags.includes(candidate)) {
            pickedTags.push(candidate);
          }
        }
      }
    }

    const authors = [];
    if (profile.topAuthors.length && profile.topAuthors[0].weight >= 3.0) {
      const idx = (page - 1 + seedOffset) % Math.min(2, profile.topAuthors.length);
      authors.push(profile.topAuthors[idx].author);
    }

    const classifies = [];
    if (profile.topCategories.length) {
      classifies.push(profile.topCategories[0].id);
    }

    return { tags: pickedTags, authors, classifies };
  }

  function seededJitter(videoId, seed) {
    let x = ((Number(videoId) || 1) * 2654435761 + (Number(seed) || 0) * 1013904223) >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x85ebca6b) >>> 0;
    x ^= x >>> 13;
    return (x % 1000) / 1000 * 0.45;
  }

  function rankCandidates(candidates, profile, context) {
    if (!Array.isArray(candidates) || !candidates.length) return [];
    const ctx = context || {};
    const prof = profile || buildProfile({});
    const recState = normalizeState(ctx.recState);
    const focusTag = cleanString(ctx.focusTag);
    const limit = Math.max(1, Number(ctx.limit) || 24);
    const jitterSeed = Number(ctx.jitterSeed) || 0;

    const existingSet = new Set(Array.isArray(ctx.existingIds) ? ctx.existingIds.map(Number) : []);
    const historySet = new Set(Array.isArray(ctx.history) ? ctx.history.map(v => Number(v && v.videoId)) : []);
    const favoriteSet = new Set(Array.isArray(ctx.favorites) ? ctx.favorites.map(v => Number(v && v.videoId)) : []);
    const seenSet = new Set(recState.seenIds);

    const scored = [];
    for (const raw of candidates) {
      if (!raw || !raw.videoId) continue;
      const vid = Number(raw.videoId);
      if (existingSet.has(vid) || prof.dislikedIds.has(vid)) continue;

      const author = cleanString(raw.nickName);
      if (author && prof.hardBlockedAuthors.has(author)) continue;

      const tags = cleanTags(raw.tags, 12);
      const titleLower = cleanString(raw.title).toLowerCase();

      // Tag affinity
      let tagSum = 0;
      let bestTag = '';
      let bestTagWeight = -Infinity;
      for (const tag of tags) {
        const w = prof.tagWeights[tag] || 0;
        tagSum += w;
        if (w > bestTagWeight) {
          bestTagWeight = w;
          bestTag = tag;
        }
      }
      let tagScore = tagSum / Math.sqrt(Math.max(1, tags.length));

      // Search keyword title/tag bonus
      let matchedSearch = '';
      let bestSearchWeight = 0;
      for (const s of prof.topSearches.slice(0, 8)) {
        const qLower = s.q.toLowerCase();
        if (tags.some(t => t.toLowerCase() === qLower) || titleLower.includes(qLower)) {
          if (s.weight > bestSearchWeight) {
            bestSearchWeight = s.weight;
            matchedSearch = s.q;
          }
        }
      }
      if (matchedSearch) {
        tagScore += Math.min(3.0, bestSearchWeight * 0.75);
      }

      // Focus tag boost
      let focusMatched = false;
      if (focusTag) {
        const fLower = focusTag.toLowerCase();
        focusMatched = tags.some(t => t.toLowerCase() === fLower) || titleLower.includes(fLower);
        if (focusMatched) tagScore += 5.5;
      }

      // Author affinity
      const rawAuthorW = (author && !GENERIC_AUTHORS.has(author)) ? (prof.authorWeights[author] || 0) : 0;
      const authorScore = Math.max(-6.0, Math.min(6.0, rawAuthorW));

      // Category affinity from recallSources
      const sources = Array.isArray(raw.recallSources) ? raw.recallSources : [];
      let classifyScore = 0;
      let matchedCatTitle = '';
      for (const src of sources) {
        if (typeof src === 'string' && src.startsWith('classify:')) {
          const cid = src.slice(9);
          const catInfo = prof.categoryWeights[cid];
          if (catInfo) {
            const cScore = Math.min(2.5, catInfo.weight * 0.6);
            if (cScore > classifyScore) {
              classifyScore = cScore;
              matchedCatTitle = catInfo.title;
            }
          }
        }
      }

      // Format affinity
      let formatScore = 0;
      if (prof.preferredBucket !== 'unknown' && durationBucket(raw.playTime) === prof.preferredBucket) {
        formatScore += 0.6;
      }
      if (prof.prefersPortrait !== null) {
        const isPortrait = Number(raw.height) > Number(raw.width);
        if (isPortrait === prof.prefersPortrait) formatScore += 0.4;
      }

      // Popularity / quality prior
      const likes = Math.max(0, Number(raw.likes) || 0);
      const watchNum = Math.max(0, Number(raw.watchNum) || 0);
      const favCount = Math.max(0, Number(raw.favorites) || 0);
      const qualityScore = Math.min(2.0,
        0.28 * Math.log1p(likes) +
        0.12 * Math.log1p(watchNum) +
        0.22 * Math.log1p(favCount)
      );

      // Seen penalties
      let seenPenalty = 0;
      if (historySet.has(vid)) seenPenalty -= 12.0;
      else if (favoriteSet.has(vid)) seenPenalty -= 10.0;
      else if (seenSet.has(vid)) seenPenalty -= 3.8;

      const jitter = seededJitter(vid, jitterSeed);
      const baseScore = tagScore + authorScore + classifyScore + formatScore + qualityScore + seenPenalty + jitter;
      const personalAffinity = tagScore + authorScore + classifyScore;

      const hasTargetedSource = sources.some(s =>
        typeof s === 'string' && (s.startsWith('tag:') || s.startsWith('author:') || s.startsWith('classify:'))
      );
      const isExploration = !focusMatched && (!hasTargetedSource || personalAffinity < 1.0);

      let reason = '精选推荐';
      let recType = 'explore';
      if (focusMatched) {
        reason = '标签 · #' + focusTag;
        recType = 'personal';
      } else if (authorScore >= 3.0) {
        reason = '喜欢作者 · ' + author;
        recType = 'personal';
      } else if (bestTagWeight >= 1.6 && bestTag) {
        reason = '因为你喜欢 #' + bestTag;
        recType = 'personal';
      } else if (matchedSearch) {
        reason = '根据搜索 · ' + matchedSearch;
        recType = 'personal';
      } else if (classifyScore >= 1.0) {
        reason = matchedCatTitle ? ('常看分类 · ' + matchedCatTitle) : '常看分类推荐';
        recType = 'personal';
      } else if (isExploration) {
        reason = prof.isColdStart ? (tags[0] ? '#' + tags[0] : '为你探索') : '为你探索';
      } else if (tags[0]) {
        reason = '#' + tags[0];
      }

      scored.push({
        raw,
        vid,
        author,
        primaryTag: tags[0] || '',
        baseScore,
        isExploration,
        reason,
        recType,
      });
    }

    // Greedy diversity re-ranking with exploration slot interleaving
    const selected = [];
    const remaining = [...scored];
    const authorCounts = Object.create(null);
    const primaryTagCounts = Object.create(null);
    const recentAuthors = [];

    function pickBest(filterFn, allowAuthorCapOverride) {
      let bestIdx = -1;
      let bestAdjusted = -Infinity;
      const prevPrimaryTag = selected.length ? selected[selected.length - 1].primaryTag : '';

      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        if (filterFn && !filterFn(cand)) continue;
        if (!allowAuthorCapOverride && cand.author && !GENERIC_AUTHORS.has(cand.author)) {
          if ((authorCounts[cand.author] || 0) >= 2) continue;
        }
        let penalty = 0;
        if (cand.author && !GENERIC_AUTHORS.has(cand.author) && recentAuthors.includes(cand.author)) {
          penalty -= 4.0;
        }
        if (cand.primaryTag) {
          if (cand.primaryTag === prevPrimaryTag) penalty -= 2.4;
          if ((primaryTagCounts[cand.primaryTag] || 0) >= 5) penalty -= 3.5;
        }
        const adjusted = cand.baseScore + penalty;
        if (adjusted > bestAdjusted) {
          bestAdjusted = adjusted;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    while (selected.length < limit && remaining.length > 0) {
      const slot = selected.length;
      const wantExploration = !prof.isColdStart && !focusTag && EXPLORATION_SLOTS.has(slot);
      let chosenIdx = -1;

      if (wantExploration) {
        chosenIdx = pickBest(c => c.isExploration, false);
      }
      if (chosenIdx < 0) {
        chosenIdx = pickBest(null, false);
      }
      if (chosenIdx < 0) {
        chosenIdx = pickBest(null, true);
      }
      if (chosenIdx < 0) break;

      const chosen = remaining.splice(chosenIdx, 1)[0];
      selected.push(chosen);

      if (chosen.author && !GENERIC_AUTHORS.has(chosen.author)) {
        authorCounts[chosen.author] = (authorCounts[chosen.author] || 0) + 1;
        recentAuthors.push(chosen.author);
        if (recentAuthors.length > 3) recentAuthors.shift();
      }
      if (chosen.primaryTag) {
        primaryTagCounts[chosen.primaryTag] = (primaryTagCounts[chosen.primaryTag] || 0) + 1;
      }
    }

    return selected.map(item => Object.assign({}, item.raw, {
      _recReason: item.reason,
      _recType: item.recType,
    }));
  }

  function rankRelated(candidates, currentVideo, profile, recState, limit) {
    if (!Array.isArray(candidates) || !candidates.length || !currentVideo) return [];
    const maxItems = Math.max(1, Number(limit) || 10);
    const currentId = Number(currentVideo.videoId);
    const currentTags = new Set(cleanTags(currentVideo.tags, 12));
    const currentAuthor = cleanString(currentVideo.nickName);
    const currentBucket = durationBucket(currentVideo.playTime);
    const prof = profile || buildProfile({ recState });
    const state = normalizeState(recState);
    const dislikedIds = new Set(state.dislikes.videoIds);

    const ranked = [];
    for (const raw of candidates) {
      if (!raw || !raw.videoId) continue;
      const vid = Number(raw.videoId);
      if (vid === currentId || dislikedIds.has(vid)) continue;
      const author = cleanString(raw.nickName);
      if (author && prof.hardBlockedAuthors.has(author)) continue;

      const tags = cleanTags(raw.tags, 12);
      const sharedTags = tags.filter(t => currentTags.has(t));
      const sameAuthor = Boolean(author && !GENERIC_AUTHORS.has(author) && author === currentAuthor);

      let score = sharedTags.length * 4.0;
      if (sameAuthor) score += 4.5;
      if (currentBucket !== 'unknown' && durationBucket(raw.playTime) === currentBucket) score += 1.0;

      // Personal profile tie-breaker
      let profileBonus = 0;
      for (const t of tags) {
        profileBonus += (prof.tagWeights[t] || 0);
      }
      if (author && !GENERIC_AUTHORS.has(author)) {
        profileBonus += (prof.authorWeights[author] || 0);
      }
      score += Math.max(-3.0, Math.min(4.0, profileBonus * 0.35));

      const quality = Math.min(1.5, 0.2 * Math.log1p(Number(raw.likes) || 0) + 0.1 * Math.log1p(Number(raw.watchNum) || 0));
      score += quality;

      let reason = '相关内容';
      if (sameAuthor) reason = '同作者 · ' + author;
      else if (sharedTags.length) reason = '相似标签 · #' + sharedTags[0];
      else if (tags[0]) reason = '#' + tags[0];

      ranked.push({
        video: Object.assign({}, raw, { _relReason: reason }),
        score,
      });
    }

    ranked.sort((a, b) => b.score - a.score);
    return ranked.slice(0, maxItems).map(item => item.video);
  }

  return {
    STORAGE_KEY,
    createEmptyState,
    normalizeState,
    recordSearch,
    recordCategory,
    recordWatch,
    recordFavorite,
    recordDislike,
    recordSeen,
    resetProfile,
    clearWatchSignals,
    buildProfile,
    buildRecallPlan,
    rankCandidates,
    rankRelated,
  };
});
