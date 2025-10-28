(() => {
  const STORAGE_KEY = 'xl.currentUser';
  const AUTO_REFRESH_MS = 60000;

  const state = {
    posts: [],
    nextCursor: null,
    loading: false,
    searchTerm: '',
  };

  const authorInput = document.getElementById('authorInput');
  const userStatus = document.getElementById('userStatus');
  const postForm = document.getElementById('postForm');
  const postContent = document.getElementById('postContent');
  const topicInput = document.getElementById('topicInput');
  const charCounter = document.getElementById('charCounter');
  const composerError = document.getElementById('composerError');
  const timelineList = document.getElementById('timelineList');
  const loadMoreButton = document.getElementById('loadMoreButton');
  const searchInput = document.getElementById('searchInput');
  const searchButton = document.getElementById('searchButton');
  const resetSearchButton = document.getElementById('resetSearchButton');
  const refreshButton = document.getElementById('refreshButton');
  const template = document.getElementById('timelineItemTemplate');

  const totalPostsEl = document.getElementById('totalPosts');
  const totalLikesEl = document.getElementById('totalLikes');
  const postsLast7DaysEl = document.getElementById('postsLast7Days');

  const pendingLikes = new Set();

  function getCurrentUser() {
    return authorInput.value.trim();
  }

  function setCurrentUser(name) {
    const trimmed = name.trim();
    if (trimmed.length >= 2) {
      localStorage.setItem(STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
    authorInput.value = trimmed;
    updateUserStatus();
  }

  function updateUserStatus() {
    const user = getCurrentUser();
    if (user.length >= 2) {
      userStatus.textContent = `使用中: ${user}`;
      userStatus.classList.remove('warning');
    } else {
      userStatus.textContent = '表示名を入力してください (2文字以上)';
      userStatus.classList.add('warning');
    }
  }

  function updateCharCounter() {
    const length = postContent.value.length;
    const max = parseInt(postContent.getAttribute('maxlength'), 10);
    charCounter.textContent = `${length} / ${max}`;
    charCounter.classList.remove('char-limit-ok', 'char-limit-warning', 'char-limit-danger');
    if (length >= max) {
      charCounter.classList.add('char-limit-danger');
    } else if (length >= max * 0.9) {
      charCounter.classList.add('char-limit-warning');
    } else {
      charCounter.classList.add('char-limit-ok');
    }
  }

  function extractTopics(text) {
    const matches = text.match(/#[^\s#]+/g) || [];
    const unique = Array.from(new Set(matches.map((tag) => tag.trim())));
    return unique;
  }

  function parseDate(value) {
    if (!value) {
      return new Date();
    }
    return new Date(`${value}Z`);
  }

  function formatRelativeTime(timestamp) {
    const date = timestamp instanceof Date ? timestamp : parseDate(timestamp);
    const diff = Date.now() - date.getTime();
    const rtf = new Intl.RelativeTimeFormat('ja', { numeric: 'auto' });
    const seconds = Math.round(diff / 1000);
    if (seconds < 60) {
      return rtf.format(-seconds, 'second');
    }
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) {
      return rtf.format(-minutes, 'minute');
    }
    const hours = Math.round(minutes / 60);
    if (hours < 24) {
      return rtf.format(-hours, 'hour');
    }
    const days = Math.round(hours / 24);
    if (days < 7) {
      return rtf.format(-days, 'day');
    }
    const weeks = Math.round(days / 7);
    if (weeks < 4) {
      return rtf.format(-weeks, 'week');
    }
    const months = Math.round(days / 30);
    if (months < 12) {
      return rtf.format(-months, 'month');
    }
    const years = Math.round(days / 365);
    return rtf.format(-years, 'year');
  }

  function buildPostElement(post) {
    const node = template.content.firstElementChild.cloneNode(true);
    node.dataset.id = post.id;

    const authorEl = node.querySelector('.author');
    const timestampEl = node.querySelector('.timestamp');
    const contentEl = node.querySelector('.content');
    const likeButton = node.querySelector('.like-button');
    const likesEl = node.querySelector('.likes');
    const topicsContainer = node.querySelector('.topics');

    authorEl.textContent = post.author;
    const date = parseDate(post.createdAt);
    timestampEl.textContent = formatRelativeTime(date);
    timestampEl.setAttribute('datetime', date.toISOString());
    timestampEl.setAttribute('title', date.toLocaleString());

    contentEl.textContent = post.content;

    const topics = extractTopics(post.content);
    topicsContainer.innerHTML = '';
    topics.forEach((topic) => {
      const span = document.createElement('span');
      span.className = 'topic-chip';
      span.textContent = topic;
      topicsContainer.appendChild(span);
    });

    likesEl.textContent = `${post.likeCount} いいね`;
    likeButton.textContent = post.likedByUser ? 'いいね済み' : 'いいね';
    likeButton.classList.toggle('liked', Boolean(post.likedByUser));

    likeButton.addEventListener('click', () => handleLikeToggle(post.id));

    return node;
  }

  function renderPosts() {
    timelineList.innerHTML = '';

    if (!state.posts.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'まだポストがありません。最初のポストを作成してみましょう。';
      timelineList.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    state.posts.forEach((post) => {
      fragment.appendChild(buildPostElement(post));
    });
    timelineList.appendChild(fragment);
  }

  function updateLoadMoreButton() {
    if (state.loading) {
      loadMoreButton.disabled = true;
      loadMoreButton.textContent = '読み込み中...';
      return;
    }

    if (!state.nextCursor) {
      loadMoreButton.disabled = true;
      loadMoreButton.textContent = 'これ以上はありません';
    } else {
      loadMoreButton.disabled = false;
      loadMoreButton.textContent = 'さらに読み込む';
    }
  }

  async function fetchPosts({ reset = false } = {}) {
    if (state.loading) {
      return;
    }

    state.loading = true;
    updateLoadMoreButton();

    try {
      const params = new URLSearchParams();
      params.set('limit', '20');
      const currentUser = getCurrentUser();
      if (currentUser.length >= 2) {
        params.set('user', currentUser);
      }
      const searchTerm = searchInput.value.trim();
      if (reset) {
        state.searchTerm = searchTerm;
      }
      if (state.searchTerm) {
        params.set('search', state.searchTerm);
      }
      if (!reset && state.nextCursor) {
        params.set('cursor', String(state.nextCursor));
      }

      const response = await fetch(`/api/posts?${params.toString()}`);
      if (!response.ok) {
        throw new Error('投稿の取得に失敗しました');
      }
      const data = await response.json();

      if (reset) {
        state.posts = data.posts || [];
      } else {
        const existingIds = new Set(state.posts.map((post) => post.id));
        const merged = state.posts.concat(
          (data.posts || []).filter((post) => !existingIds.has(post.id))
        );
        state.posts = merged;
      }

      state.nextCursor = data.nextCursor;
      renderPosts();
      updateLoadMoreButton();
    } catch (error) {
      console.error(error);
      showToast(error.message || 'タイムラインの更新に失敗しました');
    } finally {
      state.loading = false;
      updateLoadMoreButton();
    }
  }

  async function handleLikeToggle(postId) {
    if (pendingLikes.has(postId)) {
      return;
    }

    const post = state.posts.find((item) => item.id === postId);
    if (!post) {
      return;
    }

    const currentUser = getCurrentUser();
    if (currentUser.length < 2) {
      showToast('いいねするには表示名を設定してください');
      authorInput.focus();
      return;
    }

    pendingLikes.add(postId);
    try {
      const endpoint = `/api/posts/${postId}/like`;
      const method = post.likedByUser ? 'DELETE' : 'POST';
      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: currentUser }),
      });

      if (!response.ok) {
        throw new Error('いいねの更新に失敗しました');
      }

      const result = await response.json();
      post.likeCount = result.likeCount;
      post.likedByUser = result.liked;
      renderPosts();
      updateStats();
    } catch (error) {
      console.error(error);
      showToast(error.message || 'いいねの更新に失敗しました');
    } finally {
      pendingLikes.delete(postId);
    }
  }

  async function createPost(event) {
    event.preventDefault();
    composerError.textContent = '';

    const author = getCurrentUser();
    if (author.length < 2) {
      composerError.textContent = 'ポストする前に表示名を設定してください (2文字以上)';
      authorInput.focus();
      return;
    }

    const topicRaw = topicInput.value.trim();
    let content = postContent.value.trim();

    if (!content) {
      composerError.textContent = 'ポスト内容を入力してください';
      return;
    }

    if (topicRaw) {
      const normalizedTopic = topicRaw.startsWith('#') ? topicRaw : `#${topicRaw}`;
      if (!content.includes(normalizedTopic)) {
        content = `${content}\n${normalizedTopic}`.trim();
      }
    }

    if (content.length > 280) {
      composerError.textContent = '文字数が280を超えています。ハッシュタグを短くするか本文を調整してください。';
      return;
    }

    try {
      const response = await fetch('/api/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author, content }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'ポストの送信に失敗しました');
      }

      const newPost = await response.json();
      state.posts = [newPost, ...state.posts];
      postContent.value = '';
      topicInput.value = '';
      updateCharCounter();
      renderPosts();
      updateLoadMoreButton();
      updateStats();
    } catch (error) {
      console.error(error);
      composerError.textContent =
        error.message || 'ポストの送信に失敗しました。時間を置いて再度お試しください。';
    }
  }

  async function updateStats() {
    try {
      const response = await fetch('/api/stats/summary');
      if (!response.ok) {
        throw new Error();
      }
      const stats = await response.json();
      totalPostsEl.textContent = stats.totalPosts ?? 0;
      totalLikesEl.textContent = stats.totalLikes ?? 0;
      postsLast7DaysEl.textContent = stats.postsLast7Days ?? 0;
    } catch (error) {
      console.error(error);
    }
  }

  function showToast(message) {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('x_like', { body: message });
      return;
    }
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.classList.add('visible');
    });
    setTimeout(() => {
      toast.classList.remove('visible');
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  function handleSearch(event) {
    event.preventDefault();
    state.nextCursor = null;
    fetchPosts({ reset: true });
  }

  function resetSearch() {
    searchInput.value = '';
    state.searchTerm = '';
    state.nextCursor = null;
    fetchPosts({ reset: true });
  }

  function handleLoadMore() {
    fetchPosts({ reset: false });
  }

  function hydrateFromStorage() {
    const storedUser = localStorage.getItem(STORAGE_KEY);
    if (storedUser) {
      authorInput.value = storedUser;
    }
    updateUserStatus();
  }

  function setupEventListeners() {
    authorInput.addEventListener('blur', () => setCurrentUser(authorInput.value));
    authorInput.addEventListener('input', updateUserStatus);

    postForm.addEventListener('submit', createPost);
    postContent.addEventListener('input', updateCharCounter);
    topicInput.addEventListener('input', (event) => {
      event.target.value = event.target.value.replace(/\s+/g, '');
    });

    searchButton.addEventListener('click', handleSearch);
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        handleSearch(event);
      }
    });
    resetSearchButton.addEventListener('click', resetSearch);
    refreshButton.addEventListener('click', () => fetchPosts({ reset: true }));
    loadMoreButton.addEventListener('click', handleLoadMore);
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) {
      return;
    }
    if (Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch (error) {
        console.error(error);
      }
    }
  }

  function startAutoRefresh() {
    setInterval(() => {
      fetchPosts({ reset: true });
      updateStats();
    }, AUTO_REFRESH_MS);
  }

  function init() {
    hydrateFromStorage();
    setupEventListeners();
    updateCharCounter();
    fetchPosts({ reset: true });
    updateStats();
    requestNotificationPermission();
    startAutoRefresh();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
