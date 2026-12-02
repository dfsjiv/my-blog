(function () {
  const THEME_KEY = 'knowledge-site-theme';
  const VIEW_MODE_KEY = 'knowledge-site-view-mode';
  const LANGUAGE_KEY = 'knowledge-site-language';
  const PAGE_SIZE = 10;
  const URL_KEYS = [
    'knowledge', 'slug', 'q', 'type', 'category', 'tag', 'sort',
    'featured', 'pinned', 'page', 'archive', 'channel', 'postId', 'status', 'pageId', 'default',
  ];
  const navigationLinks = Object.freeze({
    socialLinks: Object.freeze({
      bilibili: 'https://space.bilibili.com/3546789605018414',
      github: 'https://github.com/dfsjiv',
      zhihu: 'https://www.zhihu.com/people/study-32-31',
      nowcoder: 'https://www.nowcoder.com/users/412412995',
      x: 'https://x.com/EleniyaNia39418',
      youtube: 'https://www.youtube.com/@EleniyaNiasse',
    }),
    aboutLinks: Object.freeze({
      games: 'games',
      anime: 'anime',
      manga: 'manga',
      novels: 'novels',
    }),
  });
  const staticTextSources = new WeakMap();
  const staticAttributeSources = new WeakMap();
  const shell = document.getElementById('elegantShell');
  const header = shell ? shell.querySelector('.knowledge-header') : null;
  const homeView = document.getElementById('knowledgeHomeView');
  const routeView = document.getElementById('knowledgeRouteView');
  const navLinks = document.getElementById('knowledgeNavLinks');
  const menuToggle = document.getElementById('knowledgeMenuToggle');
  const themeButton = document.getElementById('knowledgeThemeButton');
  const authorTools = document.getElementById('knowledgeAuthorTools');
  const guestAuth = document.getElementById('knowledgeGuestAuth');
  const settingsMenu = document.getElementById('knowledgeSettingsMenu');
  const logoutButton = document.getElementById('knowledgeLogoutButton');
  const accountMenu = shell ? shell.querySelector('.knowledge-account-menu') : null;
  const accountSummary = accountMenu ? accountMenu.querySelector('summary') : null;
  const navMenus = Array.from(document.querySelectorAll('[data-knowledge-nav-menu]'));
  const languageOptions = Array.from(document.querySelectorAll('[data-knowledge-language]'));
  let heroSlides = Array.from(document.querySelectorAll('[data-knowledge-hero-slide]'));
  let heroCarouselRefresh = null;
  const repository = window.KnowledgeRepository;
  const markdown = window.KnowledgeMarkdown;
  const commentsModule = window.KnowledgeComments;
  const data = window.KnowledgeMockData;
  const i18n = window.KnowledgeI18n;
  if (!shell || !homeView || !routeView || !repository || !markdown || !data || !i18n) return;

  const savedTheme = readStorage(THEME_KEY);
  const savedLanguage = readStorage(LANGUAGE_KEY);
  const state = {
    route: 'home',
    routePayload: {},
    viewMode: readStorage(VIEW_MODE_KEY) === 'grid' ? 'grid' : 'list',
    theme: ['system', 'light', 'dark'].includes(savedTheme) ? savedTheme : 'dark',
    language: savedLanguage === 'zh' ? 'zh' : 'en',
    routeController: null,
    homeController: null,
    sectionObserver: null,
    gameCleanup: null,
    contestCleanup: null,
    readingCleanup: null,
    routeTransitionActive: false,
    pendingNavigation: null,
    facets: null,
    homeLatestSort: 'latest',
    homeLatestType: '',
    homeLatestController: null,
    homeLatestPage: 1,
    homeLatestHasNext: false,
    homeLatestLoading: false,
    homeLatestError: false,
    homeLatestSlugs: new Set(),
  };
  shell.dataset.language = state.language;

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      // Storage is an enhancement; the page remains usable without it.
    }
  }

  function setupHeroCarousel() {
    const intro = shell.querySelector('.knowledge-intro');
    if (!intro) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let activeIndex = 0;
    let timer = 0;
    let slideSequence = 0;
    let backgroundsRequested = false;
    let queueReady = false;
    let backgroundRevision = 0;

    function isHomeVisible() {
      return !document.hidden && shell.dataset.route === 'home' && document.body.classList.contains('auth-elegant');
    }

    function ensureSlideImage(slide) {
      const url = slide?.dataset.backgroundUrl;
      if (!url) return Promise.resolve(false);
      if (slide.dataset.backgroundReady === 'true') return Promise.resolve(true);
      if (slide._backgroundPromise) return slide._backgroundPromise;
      slide._backgroundPromise = new Promise(function (resolve) {
        const image = new Image();
        let settled = false;
        function finish(loaded) {
          if (settled) return;
          settled = true;
          window.clearTimeout(deadline);
          image.onload = image.onerror = null;
          if (loaded) {
            slide.style.backgroundImage = 'url("' + url.replace(/["\\]/g, '\\$&') + '")';
            slide.dataset.backgroundReady = 'true';
          } else slide.dataset.backgroundFailed = 'true';
          resolve(loaded);
        }
        const deadline = window.setTimeout(function () { finish(false); }, 8000);
        image.onload = function () { finish(true); };
        image.onerror = function () { finish(false); };
        image.src = url;
      });
      return slide._backgroundPromise;
    }

    async function showSlide(index) {
      if (!queueReady || !heroSlides.length || !isHomeVisible()) return;
      const sequence = ++slideSequence;
      let nextIndex = ((index % heroSlides.length) + heroSlides.length) % heroSlides.length;
      let attempts = 0;
      while (attempts < heroSlides.length) {
        const candidate = heroSlides[nextIndex];
        const loaded = candidate.dataset.backgroundFailed !== 'true' && await ensureSlideImage(candidate);
        if (sequence !== slideSequence || !isHomeVisible()) return;
        if (loaded) break;
        nextIndex = (nextIndex + 1) % heroSlides.length;
        attempts += 1;
      }
      if (attempts >= heroSlides.length) {
        intro.hidden = true;
        stop();
        return;
      }
      activeIndex = nextIndex;
      heroSlides.forEach(function (slide, slideIndex) {
        slide.classList.toggle('is-active', slideIndex === activeIndex);
      });
      intro.hidden = false;
      const following = heroSlides[(activeIndex + 1) % heroSlides.length];
      if (!reducedMotion.matches) void ensureSlideImage(following);
      if (!timer && !reducedMotion.matches && heroSlides.length > 1) {
        timer = window.setInterval(function () {
          void showSlide((activeIndex + 1) % heroSlides.length);
        }, 7000);
      }
    }

    function stop() {
      if (!timer) return;
      window.clearInterval(timer);
      timer = 0;
    }

    function start() {
      stop();
      if (!isHomeVisible()) { slideSequence++; return; }
      if (!backgroundsRequested && heroCarouselRefresh) {
        backgroundsRequested = true;
        void heroCarouselRefresh();
      }
      if (!queueReady || !heroSlides.length) return;
      void showSlide(activeIndex);
    }

    document.addEventListener('visibilitychange', start);
    if (typeof reducedMotion.addEventListener === 'function') {
      reducedMotion.addEventListener('change', start);
    }
    const visibilityObserver = new MutationObserver(start);
    visibilityObserver.observe(shell, { attributes: true, attributeFilter: ['data-route'] });
    visibilityObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

    heroCarouselRefresh = async function () {
      const container = shell.querySelector('.knowledge-hero-slides');
      if (!container) return false;
      const revision = ++backgroundRevision;
      stop(); slideSequence++;
      try {
        const backgrounds = await repository.getBackgrounds();
        const displaySettings = await window.KnowledgeBackgroundDisplay.get(['builtin-1', 'builtin-2', 'builtin-3', 'builtin-4', ...backgrounds.map(b => String(b.id))]);
        if(revision !== backgroundRevision)return false;
        container.querySelectorAll('[data-custom-background]').forEach(slide=>slide.remove());
        const builtins = Array.from(container.querySelectorAll('[data-knowledge-hero-slide]'));
        builtins.forEach(function (slide, index) {
          const setting=displaySettings.find(s=>s.key==='builtin-'+(index+1));
          slide.hidden=Boolean(setting && setting.state!=='active');
          slide.classList.remove('is-active');
          window.KnowledgeBackgroundDisplay.apply(slide, setting?.display);
        });
        backgrounds.forEach(function (background) {
          if (!background.url) return;
          const slide = element('span', 'knowledge-hero-slide');
          slide.dataset.knowledgeHeroSlide = '';
          slide.dataset.customBackground = String(background.id);
          slide.dataset.backgroundUrl = background.url;
          slide.dataset.focalPosition = background.focalPosition;
          const legacyDisplay = { x: ({ left: 0, center: 50, right: 100 })[background.focalPosition] ?? 50, y: 50, zoom: 1.08 };
          window.KnowledgeBackgroundDisplay.apply(slide, displaySettings.find(s => s.key === String(background.id))?.display || legacyDisplay);
          container.appendChild(slide);
        });
        heroSlides = Array.from(container.querySelectorAll('[data-knowledge-hero-slide]')).filter(slide=>!slide.hidden);
        intro.hidden = true;
        queueReady = true;
        backgroundsRequested = true;
        if (activeIndex >= heroSlides.length) activeIndex = 0;
        start();
        return true;
      } catch (error) {
        if(revision !== backgroundRevision)return false;
        backgroundsRequested = false;
        console.error('Homepage backgrounds unavailable:', error.message);
        // Never re-add removed defaults when settings cannot be read.
        return false;
      }
    };
    start();
  }

  function t(value) {
    return i18n.translate(value, state.language);
  }

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = t(text);
    return node;
  }

  function contentElement(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function button(text, className) {
    const node = element('button', className, text);
    node.type = 'button';
    return node;
  }

  function contentButton(text, className) {
    const node = contentElement('button', className, text);
    node.type = 'button';
    return node;
  }

  function typeLabel(type) {
    const labels = {
      article: '技术文章',
      solution: '算法题解',
      note: '学习笔记',
      project: '项目记录',
      essay: '思考随笔',
    };
    return t(labels[type] || '内容');
  }

  function tagName(tag) {
    return typeof tag === 'string' ? tag : (tag && tag.name) || '';
  }

  function appendTags(container, tags) {
    (tags || []).forEach(function (tag) {
      const name = tagName(tag);
      if (name) container.appendChild(contentElement('span', 'knowledge-tag', name));
    });
  }

  function formatDate(value, includeTime) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(state.language === 'zh' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: includeTime ? '2-digit' : undefined,
      minute: includeTime ? '2-digit' : undefined,
    }).format(date);
  }

  function setNavOpen(open) {
    navLinks.classList.toggle('is-open', Boolean(open));
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuToggle.setAttribute('aria-label', t(open ? '关闭导航菜单' : '打开导航菜单'));
    menuToggle.textContent = open ? '×' : '☰';
    if (!open) closeNavMenus();
  }

  function closeNavMenus(exceptName) {
    navMenus.forEach(function (menu) {
      if (exceptName && menu.dataset.knowledgeNavMenu === exceptName) return;
      menu.classList.remove('is-open');
      const trigger = menu.querySelector('.knowledge-nav-menu-trigger');
      const submenu = menu.querySelector('.knowledge-nav-submenu');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
      if (submenu) submenu.hidden = true;
    });
  }

  function setNavMenuOpen(menu, open) {
    if (!menu) return;
    const name = menu.dataset.knowledgeNavMenu;
    const trigger = menu.querySelector('.knowledge-nav-menu-trigger');
    const submenu = menu.querySelector('.knowledge-nav-submenu');
    if (!trigger || !submenu) return;
    if (open) closeNavMenus(name);
    menu.classList.toggle('is-open', Boolean(open));
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    submenu.hidden = !open;
  }

  function configureNavigationLinks() {
    shell.querySelectorAll('[data-social-link]').forEach(function (link) {
      const url = safeExternalUrl(navigationLinks.socialLinks[link.dataset.socialLink]);
      if (url) {
        link.href = url;
        link.removeAttribute('aria-disabled');
        link.removeAttribute('tabindex');
        return;
      }
      link.removeAttribute('href');
      link.setAttribute('aria-disabled', 'true');
      link.setAttribute('tabindex', '-1');
      link.title = t('链接待补充');
    });
    navLinks.querySelectorAll('[data-about-link]').forEach(function (item) {
      const channel = navigationLinks.aboutLinks[item.dataset.aboutLink];
      item.disabled = !channel;
      if (channel) {
        item.dataset.knowledgeRoute = 'all';
        item.dataset.channel = channel;
      } else {
        delete item.dataset.knowledgeRoute;
        delete item.dataset.channel;
      }
    });
  }

  function setupNavigationMenus() {
    navMenus.forEach(function (menu) {
      const trigger = menu.querySelector('.knowledge-nav-menu-trigger');
      if (!trigger) return;
      trigger.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        setNavMenuOpen(menu, true);
        menu.querySelector('.knowledge-nav-submenu button:not(:disabled)')?.focus();
      });
      trigger.addEventListener('click', function () {
        const isCompact = window.matchMedia('(max-width: 1040px)').matches;
        setNavMenuOpen(menu, isCompact ? !menu.classList.contains('is-open') : true);
      });
      menu.addEventListener('mouseenter', function () {
        if (!window.matchMedia('(max-width: 1040px)').matches) setNavMenuOpen(menu, true);
      });
      menu.addEventListener('mouseleave', function () {
        if (!window.matchMedia('(max-width: 1040px)').matches
          && !menu.contains(document.activeElement)) {
          setNavMenuOpen(menu, false);
        }
      });
      menu.addEventListener('focusin', function () {
        if (!window.matchMedia('(max-width: 1040px)').matches) {
          setNavMenuOpen(menu, true);
        }
      });
      menu.addEventListener('focusout', function (event) {
        if (!window.matchMedia('(max-width: 1040px)').matches
          && !menu.contains(event.relatedTarget)) {
          setNavMenuOpen(menu, false);
        }
      });
    });

    document.addEventListener('click', function (event) {
      if (!event.target.closest('[data-knowledge-nav-menu]')) closeNavMenus();
      if (navLinks.classList.contains('is-open') && !header.contains(event.target)) setNavOpen(false);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      const openMenu = navMenus.find(function (menu) { return menu.classList.contains('is-open'); });
      if (!openMenu) {
        if (navLinks.classList.contains('is-open')) {
          setNavOpen(false);
          menuToggle.focus();
        }
        return;
      }
      openMenu.querySelector('.knowledge-nav-menu-trigger')?.focus();
      setNavMenuOpen(openMenu, false);
    });
  }

  function closeNavigation() {
    setNavOpen(false);
    closeNavMenus();
    shell.querySelectorAll('.knowledge-author-tools[open], .knowledge-account-menu[open]')
      .forEach(function (details) { details.removeAttribute('open'); });
  }

  function currentUser() {
    return window.authManager && window.authManager.getCurrentUser
      ? window.authManager.getCurrentUser()
      : null;
  }

  function isAuthor() {
    const role = currentUser()?.role;
    return role === 'admin' || role === 'user';
  }

  function canEditPost(post) {
    const user = currentUser();
    return user?.role === 'admin' || user?.role === 'user' && post.source !== 'legacy-blog' && Number(post.authorUserId) > 0 && Number(post.authorUserId) === Number(user.id);
  }

  function isAdmin() {
    return currentUser()?.role === 'admin';
  }

  function currentToken() {
    return window.authManager && window.authManager.state
      ? window.authManager.state.token
      : null;
  }

  function refreshIdentity(user) {
    const activeUser = user || currentUser();
    const isGuest = !activeUser || activeUser.role === 'guest';
    const username = activeUser && activeUser.username ? activeUser.username : t('当前用户');
    const accountName = document.getElementById('knowledgeAccountName');
    const accountInitial = document.getElementById('knowledgeAccountInitial');
    const accountRole = document.getElementById('knowledgeAccountRole');
    const initial = username.slice(0, 1).toUpperCase() || 'U';
    if (accountName) accountName.textContent = username;
    if (!isGuest && window.KnowledgeUserProfile) {
      window.KnowledgeUserProfile.get(activeUser.id).then(function (profile) {
        if (accountName && Number(currentUser()?.id) === Number(activeUser.id)) accountName.textContent = profile.nickname || username;
      });
    }
    if (accountInitial) renderUserAvatar(accountInitial, activeUser, initial);
    if (accountRole) {
      accountRole.textContent = t(activeUser && activeUser.role === 'admin'
        ? '管理员账户'
        : '用户账户');
    }
    if (accountSummary) {
      const label = isGuest ? t('登录账户') : t('打开账户菜单');
      accountSummary.setAttribute('aria-label', label);
      accountSummary.title = label;
    }
    if (guestAuth) guestAuth.hidden = !isGuest;
    if (accountMenu) {
      accountMenu.hidden = isGuest;
      if (isGuest) accountMenu.removeAttribute('open');
    }
    authorTools.hidden = !(activeUser && (activeUser.role === 'admin' || activeUser.role === 'user'));
    const moverAction = authorTools.querySelector('[data-knowledge-route="mover"]');
    if (moverAction) moverAction.hidden = !isAdmin();
    if (settingsMenu) settingsMenu.hidden = !isAdmin();
    window.dispatchEvent(new CustomEvent('knowledge-auth-changed', {
      detail: { user: activeUser },
    }));
  }

  function applyTheme() {
    if (state.theme === 'system') shell.removeAttribute('data-theme');
    else shell.dataset.theme = state.theme;
    const labels = {
      system: '主题：跟随系统',
      light: '主题：浅色',
      dark: '主题：深色',
    };
    themeButton.textContent = state.theme === 'dark' ? '☾' : (state.theme === 'light' ? '☀' : '◐');
    themeButton.setAttribute('aria-label', t(labels[state.theme] + '，点击切换'));
    themeButton.title = themeButton.getAttribute('aria-label');
  }

  function cycleTheme() {
    state.theme = state.theme === 'system' ? 'light' : (state.theme === 'light' ? 'dark' : 'system');
    writeStorage(THEME_KEY, state.theme);
    applyTheme();
  }

  function translateStaticTree() {
    const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      const value = node.nodeValue;
      const trimmed = value.trim();
      if (!trimmed) return;
      const source = staticTextSources.get(node) || trimmed;
      if (!staticTextSources.has(node)) staticTextSources.set(node, source);
      node.nodeValue = value.replace(trimmed, t(source));
    });
    [shell].concat(Array.from(shell.querySelectorAll('[placeholder], [aria-label], [title]')))
      .forEach(function (node) {
        const sources = staticAttributeSources.get(node) || {};
        ['placeholder', 'aria-label', 'title'].forEach(function (attribute) {
          if (!node.hasAttribute(attribute)) return;
          if (!Object.prototype.hasOwnProperty.call(sources, attribute)) {
            sources[attribute] = node.getAttribute(attribute);
          }
          node.setAttribute(attribute, t(sources[attribute]));
        });
        staticAttributeSources.set(node, sources);
      });
  }

  function updateLanguageOptions() {
    languageOptions.forEach(function (option) {
      const isActive = option.dataset.knowledgeLanguage === state.language;
      option.classList.toggle('is-active', isActive);
      option.setAttribute('aria-checked', String(isActive));
    });
  }

  function updateHeaderReadability() {
    if (!header) return;
    header.classList.toggle('is-scrolled', shell.scrollTop > 48);
  }

  async function setLanguage(language) {
    if (language !== 'en' && language !== 'zh') return;
    state.language = language;
    writeStorage(LANGUAGE_KEY, state.language);
    shell.dataset.language = state.language;
    translateStaticTree();
    updateLanguageOptions();
    applyTheme();
    refreshIdentity();
    await renderCurrentRoute({ replace: true, preserveScroll: true });
  }

  function safeExternalUrl(value) {
    const safe = markdown.safeUrl(value, false);
    if (!safe) return null;
    const parsed = new URL(safe, window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? safe : null;
  }

  function coverNode(post) {
    const cover = element('div', 'knowledge-cover-placeholder');
    const safe = safeExternalUrl(post.coverUrl);
    if (!safe) {
      cover.textContent = t('暂无封面');
      return cover;
    }
    const image = document.createElement('img');
    image.src = safe;
    image.alt = post.title;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', function () {
      cover.replaceChildren(document.createTextNode(t('封面加载失败')));
    }, { once: true });
    cover.appendChild(image);
    return cover;
  }

  function detailCoverNode(post) {
    const safe = safeExternalUrl(post.coverUrl);
    if (!safe) return null;
    const figure = element('figure', 'knowledge-detail-cover');
    const image = document.createElement('img');
    image.src = safe;
    image.alt = post.title;
    image.decoding = 'async';
    image.addEventListener('error', function () {
      figure.remove();
    }, { once: true });
    figure.appendChild(image);
    return figure;
  }

  function appendIf(container, label, value) {
    if (value === null || value === undefined || value === '') return;
    container.appendChild(contentElement('span', '', label + value));
  }

  function makeContentCard(post) {
    try {
      if (typeof window.KnowledgePostCard?.render === 'function') {
        return window.KnowledgePostCard.render(post, {
          t, typeLabel, formatDate, coverNode, appendTags,
          identity: window.KnowledgeUserProfile?.identity,
        });
      }
      console.error('Post card module unavailable; using basic card');
    } catch (error) {
      console.error('Post card rendering failed; using basic card:', error);
    }
    // Cosmetic modules must not prevent visitors from reading article data.
    const card = element('article', 'knowledge-content-card');
    card.dataset.postSlug = post.slug; card.tabIndex = 0; card.setAttribute('role', 'button');
    card.setAttribute('aria-label', t('打开文章：') + post.title);
    const body = element('div', 'knowledge-content-body');
    body.append(element('span', 'knowledge-type-badge', typeLabel(post.type)),
      contentElement('h3', '', post.title), contentElement('p', '', post.summary || ''));
    const tags = element('div', 'knowledge-card-tags'); appendTags(tags, post.tags); body.append(tags);
    const meta = element('div', 'knowledge-card-meta');
    appendIf(meta, '', post.author);
    appendIf(meta, t('发布：'), formatDate(post.publishedAt));
    body.append(meta); card.append(coverNode(post), body); return card;
  }

  function makeFeaturedCard(post) {
    // Featured is a collection flag, not a separate presentation style.
    // Reuse the same renderer, animations and safe fallback as the latest feed.
    return makeContentCard(post);
  }

  function makeSolutionCard(post) {
    const solution = post.solution || {};
    const card = makeContentCard(Object.assign({}, post, {
      tags: post.tags?.length ? post.tags : solution.algorithms || [],
    }));
    card.classList.add('knowledge-solution-card');
    card.setAttribute('aria-label', t('打开题解：') + post.title);
    const row = card.querySelector('.knowledge-post-summary-row') || card.querySelector('.knowledge-content-body');
    const info = [solution.platform, solution.problemId, solution.difficulty, solution.language].filter(Boolean);
    if (info.length) row.appendChild(contentElement('span', 'knowledge-post-solution-info', info.join(' · ')));
    const problemUrl = safeExternalUrl(solution.problemUrl);
    if (problemUrl) {
      const link = element('a', 'knowledge-post-source', '查看原题');
      link.href = problemUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.appendChild(link);
    }
    return card;
  }

  function makeEmptyState(title, description, authorAction) {
    const empty = element('div', 'knowledge-empty-state');
    empty.append(element('strong', '', title), element('span', '', description));
    if (authorAction && isAuthor()) {
      const action = button('发布第一篇文章', 'knowledge-route-button');
      action.dataset.knowledgeRoute = 'writer';
      empty.appendChild(action);
    }
    return empty;
  }

  function makeLoadingState(label) {
    const loading = element('div', 'knowledge-loading-state');
    loading.setAttribute('role', 'status');
    loading.append(
      element('span', 'knowledge-loading-line'),
      element('span', 'knowledge-loading-line'),
      element('small', '', label || '正在加载…')
    );
    return loading;
  }

  function makeErrorState(retry, reason) {
    const error = element('div', 'knowledge-error-state');
    error.appendChild(element('strong', '', '内容暂时无法加载。'));
    const retryButton = button('重新加载', 'knowledge-route-button');
    retryButton.addEventListener('click', retry);
    error.appendChild(retryButton);
    if (reason) {
      const details = element('details');
      details.appendChild(element('summary', '', '错误详情'));
      const code = reason.code || reason.name || 'REQUEST_FAILED';
      details.appendChild(contentElement('p', '', code + (reason.status ? ' · HTTP ' + reason.status : '')));
      error.appendChild(details);
    }
    return error;
  }

  function renderCollection(container, posts, factory, emptyTitle) {
    container.replaceChildren();
    if (!posts.length) {
      container.appendChild(makeEmptyState(
        emptyTitle || '这里暂时还没有发布内容。',
        '发布后的内容会显示在这里。',
        true
      ));
      return;
    }
    posts.forEach(function (post) { container.appendChild(factory(post)); });
  }

  function renderExternalPlatforms() {
    const platforms = document.getElementById('knowledgePlatformList');
    platforms.replaceChildren();
    data.platforms.forEach(function (platform) {
      if (!platform.href) return;
      const link = element('a', '', platform.label);
      link.href = platform.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      platforms.appendChild(link);
    });
  }

  function updateHomeTypeCounts(facets) {
    shell.querySelectorAll('[data-home-type-count]').forEach(function (counter) {
      const type = counter.dataset.homeTypeCount;
      const count = type ? ((facets.types || []).find(item => item.type === type)?.count ?? 0) : facets.stats?.posts;
      counter.hidden = count == null || !Number.isFinite(Number(count));
      counter.textContent = counter.hidden ? '' : '(' + Number(count) + ')';
      counter.title = counter.hidden ? '' : (state.language === 'zh' ? '已发布文章：' : 'Published posts: ') + Number(count);
      counter.setAttribute('aria-label', counter.title);
    });
  }

  function renderFacets(facets) {
    state.facets = facets;
    updateHomeTypeCounts(facets);
    const categories = document.getElementById('knowledgeCategoryList');
    const domains = document.getElementById('knowledgeDomainList');
    const topics = document.getElementById('knowledgeTopicList');
    const tags = document.getElementById('knowledgeTagCloud');
    const archives = document.getElementById('knowledgeArchivePreview');
    const stats = document.getElementById('knowledgeStats');
    [categories, domains, topics, tags, archives, stats].filter(Boolean).forEach(function (node) {
      node.replaceChildren();
    });

    if (categories) {
      facets.categories.forEach(function (category) {
        const item = button('');
        item.dataset.knowledgeRoute = 'all';
        item.dataset.category = category.slug;
        item.append(contentElement('span', '', category.name), contentElement('span', '', String(category.count)));
        categories.appendChild(item);
      });
    }
    facets.tags.slice(0, 12).forEach(function (tag, index) {
      if (domains) {
        const domain = contentButton(tag.name);
        domain.dataset.knowledgeRoute = 'all';
        domain.dataset.tag = tag.slug;
        domains.appendChild(domain);
      }
      if (tags) {
        const cloudTag = contentButton(tag.name);
        cloudTag.dataset.knowledgeRoute = 'all';
        cloudTag.dataset.tag = tag.slug;
        tags.appendChild(cloudTag);
      }
      if (topics && index < 5) {
        const topic = button('');
        topic.dataset.knowledgeRoute = 'all';
        topic.dataset.tag = tag.slug;
        topic.append(contentElement('span', '', tag.name), element('span', '', '›'));
        topics.appendChild(topic);
      }
    });
    if (archives) {
      facets.archives.slice(0, 8).forEach(function (archive) {
        const item = button('');
        item.dataset.knowledgeRoute = 'all';
        item.dataset.archive = archive.year + '-' + String(archive.month).padStart(2, '0');
        item.append(
          element('span', '', archive.year + ' · ' + String(archive.month).padStart(2, '0')),
          element('span', '', String(archive.count))
        );
        archives.appendChild(item);
      });
    }
    const statItems = [
      ['文章数量', facets.stats.posts],
      ['题解数量', facets.stats.solutions],
      ['分类数量', facets.categories.length],
      ['标签数量', facets.tags.length],
      ['总字数', facets.stats.words],
      ['最后更新', formatDate(facets.stats.lastUpdatedAt)],
    ];
    if (stats) {
      statItems.forEach(function (entry) {
        const item = element('div');
        item.append(element('dt', '', entry[0]), element('dd', '', entry[1] === '' ? '0' : String(entry[1] ?? 0)));
        stats.appendChild(item);
      });
    }
    const authorCount = shell.querySelector('.knowledge-author-meta strong');
    if (authorCount) authorCount.textContent = String(facets.stats.posts || 0);
  }

  function renderFacetError() {
    ['knowledgeCategoryList', 'knowledgeDomainList', 'knowledgeTopicList',
      'knowledgeTagCloud', 'knowledgeArchivePreview', 'knowledgeStats']
      .forEach(function (id) {
        const node = document.getElementById(id);
        if (node) node.replaceChildren(element('span', 'knowledge-data-unavailable', '--'));
      });
  }

  function renderRecentUpdates(posts) {
    const updates = document.getElementById('knowledgeUpdateList');
    updates.replaceChildren();
    if (!posts.length) {
      updates.appendChild(element('li', '', '这里暂时还没有发布内容。'));
      return;
    }
    posts.forEach(function (post) {
      const item = element('li');
      item.dataset.postSlug = post.slug;
      item.tabIndex = 0;
      item.append(
        element('time', '', formatDate(post.updatedAt, true)),
        contentElement('strong', '', post.title),
        element('small', '', typeLabel(post.type))
      );
      updates.appendChild(item);
    });
  }

  function updateHomeLoadMoreButton() {
    const control = document.getElementById('knowledgeLoadMore');
    if (!control) return;
    control.hidden = !state.homeLatestHasNext;
    control.disabled = state.homeLatestLoading;
    control.textContent = t(
      state.homeLatestLoading
        ? '正在加载更多…'
        : state.homeLatestError ? '加载失败，点击重试' : '加载更多'
    );
  }

  function homeLatestFilters(page) {
    const filters = {
      page: page,
      pageSize: 5,
      sort: state.homeLatestSort,
    };
    if (state.homeLatestType) filters.type = state.homeLatestType;
    return filters;
  }

  function updateHomeLatestFilterControls() {
    shell.querySelectorAll('[data-home-latest-sort]').forEach(function (control) {
      const isActive = control.dataset.homeLatestSort === state.homeLatestSort;
      control.classList.toggle('is-active', isActive);
      control.setAttribute('aria-pressed', String(isActive));
    });
    shell.querySelectorAll('[data-home-latest-type]').forEach(function (control) {
      const isActive = control.dataset.homeLatestType === state.homeLatestType;
      control.classList.toggle('is-active', isActive);
      control.setAttribute('aria-pressed', String(isActive));
    });
  }

  function appendLatestPosts(container, posts) {
    posts.forEach(function (post) {
      if (state.homeLatestSlugs.has(post.slug)) return;
      state.homeLatestSlugs.add(post.slug);
      container.appendChild(makeContentCard(post));
    });
  }

  async function loadMoreLatest() {
    const controller = state.homeLatestController || state.homeController;
    if (state.homeLatestLoading || !state.homeLatestHasNext || !controller) return;
    const latest = document.getElementById('knowledgeLatestList');
    state.homeLatestLoading = true;
    state.homeLatestError = false;
    updateHomeLoadMoreButton();
    try {
      const result = await repository.getPosts(
        homeLatestFilters(state.homeLatestPage + 1),
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      appendLatestPosts(latest, result.items);
      state.homeLatestPage = result.pagination.page;
      state.homeLatestHasNext = Boolean(result.pagination.hasNext);
      applyViewMode();
    } catch (error) {
      if (controller.signal.aborted) return;
      state.homeLatestError = true;
    } finally {
      if (!controller.signal.aborted) {
        state.homeLatestLoading = false;
        updateHomeLoadMoreButton();
      }
    }
  }

  async function reloadHomeLatest() {
    if (state.homeLatestController) state.homeLatestController.abort();
    const controller = new AbortController();
    state.homeLatestController = controller;
    const latest = document.getElementById('knowledgeLatestList');
    state.homeLatestPage = 1;
    state.homeLatestHasNext = false;
    state.homeLatestLoading = true;
    state.homeLatestError = false;
    state.homeLatestSlugs = new Set();
    updateHomeLatestFilterControls();
    updateHomeLoadMoreButton();
    latest.replaceChildren(makeLoadingState('正在加载…'));
    try {
      const result = await repository.getPosts(
        homeLatestFilters(1),
        { signal: controller.signal }
      );
      if (controller.signal.aborted || state.homeLatestController !== controller) return;
      latest.replaceChildren();
      appendLatestPosts(latest, result.items);
      if (!result.items.length) {
        latest.appendChild(makeEmptyState(
          '这里暂时还没有发布内容。',
          '请尝试其他文章分类。',
          true
        ));
      }
      state.homeLatestPage = result.pagination.page;
      state.homeLatestHasNext = Boolean(result.pagination.hasNext);
      applyViewMode();
    } catch (error) {
      if (controller.signal.aborted) return;
      state.homeLatestError = true;
      latest.replaceChildren(makeErrorState(reloadHomeLatest));
    } finally {
      if (state.homeLatestController === controller) {
        state.homeLatestLoading = false;
        updateHomeLoadMoreButton();
      }
    }
  }

  async function loadHome(options) {
    if (state.homeController) state.homeController.abort();
    if (state.homeLatestController) state.homeLatestController.abort();
    const controller = new AbortController();
    state.homeController = controller;
    state.homeLatestController = null;
    const featured = document.getElementById('knowledgeFeaturedList');
    const latest = document.getElementById('knowledgeLatestList');
    if (!featured || !latest) return;
    featured.closest('.knowledge-feed-section').hidden = true;
    latest.replaceChildren(makeLoadingState('正在加载…'));
    state.homeLatestPage = 1;
    state.homeLatestHasNext = false;
    state.homeLatestLoading = false;
    state.homeLatestError = false;
    state.homeLatestSlugs = new Set();
    updateHomeLoadMoreButton();

    const settings = { signal: controller.signal, refresh: Boolean(options && options.refresh) };
    // Latest content is the critical path; featured content hydrates independently.
    const latestJob = repository.getPosts(homeLatestFilters(1), settings);
    repository.getPosts({ page: 1, pageSize: 3, featured: true, sort: 'latest' }, settings).then(function (result) {
      if (controller.signal.aborted) return;
      const featuredPosts = result.items;
      featured.closest('.knowledge-feed-section').hidden = !featuredPosts.length;
      if (featuredPosts.length) renderCollection(featured, featuredPosts, makeFeaturedCard);
      else featured.replaceChildren();
    }).catch(function () {
      if (controller.signal.aborted) return;
      featured.closest('.knowledge-feed-section').hidden = false;
      featured.replaceChildren(makeErrorState(function () { loadHome({ refresh: true }); }));
    });
    try {
      const result = await latestJob;
      if (controller.signal.aborted) return;
      latest.replaceChildren();
      appendLatestPosts(latest, result.items);
      if (!result.items.length) {
        latest.appendChild(makeEmptyState(
          '这里暂时还没有发布内容。',
          '发布后的内容会显示在这里。',
          true
        ));
      }
      state.homeLatestPage = result.pagination.page;
      state.homeLatestHasNext = Boolean(result.pagination.hasNext);
      updateHomeLoadMoreButton();
      updateHomeLatestFilterControls();
      applyViewMode();
      // Counts hydrate after the article list; they never hold up first render.
      if (typeof repository.getFacets === 'function') {
        repository.getFacets(settings).then(function (facets) {
          if (!controller.signal.aborted) updateHomeTypeCounts(facets);
        }).catch(function () {
          // Keep counts absent when unavailable, rather than showing invented totals.
        });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      state.homeLatestHasNext = false;
      updateHomeLoadMoreButton();
      console.error('Latest article request failed:', error);
      latest.replaceChildren(makeErrorState(function () { loadHome({ refresh: true }); }, error));
    }
  }

  function renderHomeFailure(error) {
    if (error && error.name === 'AbortError') return;
    console.error('Knowledge home rendering failed:', error);
    const featured = document.getElementById('knowledgeFeaturedList');
    const latest = document.getElementById('knowledgeLatestList');
    if (featured) featured.closest('.knowledge-feed-section').hidden = true;
    [latest].filter(Boolean).forEach(function (container) {
      container.replaceChildren(makeErrorState(function () {
        repository.clearCache();
        loadHome({ refresh: true }).catch(renderHomeFailure);
      }, error));
    });
  }

  function recoverEmptyHome() {
    if (state.route !== 'home' || document.hidden) return;
    const latest = document.getElementById('knowledgeLatestList');
    if (!latest || latest.childElementCount > 0) return;
    repository.clearCache();
    loadHome({ refresh: true }).catch(renderHomeFailure);
  }

  function scheduleEmptyHomeRecovery() {
    window.setTimeout(recoverEmptyHome, 1200);
    window.setTimeout(recoverEmptyHome, 5000);
  }

  function applyViewMode() {
    shell.querySelectorAll('.knowledge-post-list, .knowledge-search-results').forEach(function (list) {
      list.classList.toggle('is-grid', state.viewMode === 'grid');
    });
    shell.querySelectorAll('[data-view-mode]').forEach(function (control) {
      control.classList.toggle('is-active', control.dataset.viewMode === state.viewMode);
    });
  }

  function setViewMode(mode) {
    state.viewMode = mode === 'grid' ? 'grid' : 'list';
    writeStorage(VIEW_MODE_KEY, state.viewMode);
    applyViewMode();
  }

  function routeHeader(kicker, title, description) {
    const header = element('header', 'knowledge-route-header');
    header.append(
      element('span', 'knowledge-route-kicker', kicker),
      element('h1', '', title),
      element('p', '', description)
    );
    return header;
  }

  function showRouteShell(kicker, title, description) {
    homeView.hidden = true;
    routeView.hidden = false;
    routeView.replaceChildren();
    const node = element('div', 'knowledge-route-shell');
    node.appendChild(routeHeader(kicker, title, description));
    routeView.appendChild(node);
    return node;
  }

  function updateActiveNav(route, payload) {
    shell.querySelectorAll('[data-knowledge-route]').forEach(function (item) {
      const target = item.dataset.knowledgeRoute;
      let active = target === route;
      if (route === 'all') {
        if (item.dataset.channel) {
          active = item.dataset.channel === payload.channel;
        } else if (target === 'articles') {
          active = payload.type === 'article';
        } else if (target === 'solutions') {
          active = payload.type === 'solution';
        } else if (target === 'notes') {
          active = payload.type === 'note';
        } else if (target === 'projects') {
          active = payload.type === 'project';
        } else if (target === 'all') {
          active = !payload.type && !payload.channel;
        }
      }
      item.classList.toggle('is-active', active);
    });
    navMenus.forEach(function (menu) {
      const trigger = menu.querySelector('.knowledge-nav-menu-trigger');
      if (trigger) {
        trigger.classList.toggle(
          'is-active',
          Boolean(menu.querySelector('[data-knowledge-route].is-active'))
        );
      }
    });
  }

  function parsePage(value) {
    const page = Number.parseInt(value || '1', 10);
    return Number.isInteger(page) && page > 0 ? page : 1;
  }

  function parseOptionalId(value) {
    const id = Number.parseInt(value || '', 10);
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  function routeFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const routeName = params.get('knowledge') || 'home';
    if (routeName === 'post') {
      return { route: 'detail', payload: { slug: params.get('slug') || '' } };
    }
    const route = ['home', 'games', 'contests', 'algorithms', 'all', 'categories', 'tags', 'archives', 'about', 'profile',
      'writer', 'drafts', 'manage', 'mover', 'invitations', 'backgrounds', 'reading', 'announcements'].includes(routeName) ? routeName : 'home';
    return {
      route,
      payload: {
        q: params.get('q') || '',
        type: params.get('type') || '',
        category: params.get('category') || '',
        tag: params.get('tag') || '',
        sort: params.get('sort') || 'latest',
        featured: params.get('featured') || '',
        pinned: params.get('pinned') || '',
        page: parsePage(params.get('page')),
        archive: params.get('archive') || '',
        channel: params.get('channel') || '',
        postId: parseOptionalId(params.get('postId')),
        status: params.get('status') || '',
        slug: params.get('slug') || '',
        default: params.get('default') === '1' ? '1' : '',
      },
    };
  }

  function writeRouteUrl(route, payload, replace) {
    const url = new URL(window.location.href);
    if (route !== 'detail' || url.searchParams.get('slug') !== payload.slug) url.hash = '';
    URL_KEYS.forEach(function (key) { url.searchParams.delete(key); });
    if (route === 'detail') {
      url.searchParams.set('knowledge', 'post');
      url.searchParams.set('slug', payload.slug);
    } else if (route === 'home' && payload.default) {
      url.searchParams.set('default', '1');
    } else if (route !== 'home') {
      url.searchParams.set('knowledge', route);
      if (route === 'page' && payload.slug) url.searchParams.set('slug', payload.slug);
      if (route === 'writer' && payload.postId) {
        url.searchParams.set('postId', String(payload.postId));
      } else if (route !== 'writer') {
        ['q', 'type', 'category', 'tag', 'sort', 'featured', 'pinned', 'archive', 'channel', 'status']
          .forEach(function (key) {
            if (payload[key]) url.searchParams.set(key, payload[key]);
          });
        if (payload.page && payload.page > 1) url.searchParams.set('page', String(payload.page));
      }
    }
    const method = replace ? 'replaceState' : 'pushState';
    window.history[method]({ knowledgeRoute: route }, '', url.pathname + url.search + url.hash);
  }

  function abortRouteWork() {
    window.KnowledgeQuickSearch?.close();
    if (state.routeController) state.routeController.abort();
    if (state.readingCleanup) { state.readingCleanup(); state.readingCleanup = null; }
    if (state.route !== 'home' && state.homeController) state.homeController.abort();
    if (state.sectionObserver) {
      state.sectionObserver.disconnect();
      state.sectionObserver = null;
    }
    if (state.gameCleanup) {
      state.gameCleanup();
      state.gameCleanup = null;
    }
    if (state.contestCleanup) {
      state.contestCleanup();
      state.contestCleanup = null;
    }
    state.routeController = new AbortController();
    return state.routeController;
  }

  function routeNeedsTransition(route, details, settings) {
    if (settings.refresh || settings.skipTransition) return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    if (route !== state.route) return true;
    return route === 'detail' && details.slug !== state.routePayload.slug;
  }

  function restoreArticleHash() {
    if (state.route !== 'detail' || !window.location.hash) return false;
    let id;
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return false; }
    const target = Array.from(routeView.querySelectorAll('.knowledge-detail-body [id]')).find(node => node.id === id);
    if (!target) return false;
    shell.scrollTop = Math.max(0, target.getBoundingClientRect().top - shell.getBoundingClientRect().top + shell.scrollTop - 100);
    return true;
  }

  function resetRouteScroll() {
    if (!restoreArticleHash()) shell.scrollTop = 0;
    shell.scrollLeft = 0;
    routeView.scrollTop = 0;
  }

  function waitForRouteLayout() {
    return new Promise(function (resolve) {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(resolve);
      });
    });
  }

  async function runEntryRouteTransition(updateRoute) {
    shell.classList.add('knowledge-route-transitioning');
    try {
      const update = async function () { const result = await updateRoute(); await waitForRouteLayout(); return result; };
      if (window.siteEntryLoader?.transition) return await window.siteEntryLoader.transition(update);
      return await update();
    } finally { shell.classList.remove('knowledge-route-transitioning'); }
  }

  async function performNavigation(route, details, settings) {
    const shouldTransition = routeNeedsTransition(route, details, settings);
    closeNavigation();

    const updateRoute = async function () {
      state.route = route;
      state.routePayload = details;
      if (!settings.fromHistory) writeRouteUrl(route, details, Boolean(settings.replace));
      updateActiveNav(route, details);
      if (!settings.preserveScroll) resetRouteScroll();
      const result = await renderCurrentRoute(settings);
      if (!settings.preserveScroll) resetRouteScroll();
      return result;
    };

    if (!shouldTransition) {
      return updateRoute();
    }

    return runEntryRouteTransition(updateRoute);
  }

  async function navigate(route, payload, options) {
    const settings = options || {};
    const details = Object.assign({}, payload || {});
    if (state.routeTransitionActive) {
      state.pendingNavigation = { route, details, settings };
      return;
    }

    state.routeTransitionActive = true;
    try {
      return await performNavigation(route, details, settings);
    } finally {
      state.routeTransitionActive = false;
      const pending = state.pendingNavigation;
      state.pendingNavigation = null;
      if (pending) navigate(pending.route, pending.details, pending.settings);
    }
  }

  async function renderCurrentRoute(options) {
    const controller = abortRouteWork();
    const route = state.route;
    const details = state.routePayload;
    shell.dataset.route = route;
    window.KnowledgePageMetadata?.update(route);
    if (route !== 'writer') {
      shell.classList.remove('knowledge-writing-mode');
      window.KnowledgeWriter?.destroy?.();
    }
    if (route === 'home') {
      homeView.hidden = false;
      routeView.hidden = true;
      await loadHome(options);
      return;
    }
    const feature = ({ writer: 'writer', mover: 'mover', games: 'games', algorithms: 'algorithms', reading: 'reading', announcements: 'announcements' })[route];
    // A bookmarked studio URL can initialize before the existing login restore finishes.
    if (route === 'writer' && (!window.authManager || window.authManager.state.isRestoring)) {
      showRouteShell('LOADING', '正在验证登录状态…', '');
      await new Promise(resolve => {
        const finish = () => { clearTimeout(timer); window.removeEventListener('knowledge-auth-changed', finish); controller.signal.removeEventListener('abort', finish); resolve(); };
        const timer = setTimeout(finish, 18000);
        window.addEventListener('knowledge-auth-changed', finish, { once: true });
        controller.signal.addEventListener('abort', finish, { once: true });
      });
      if (controller.signal.aborted) return;
    }
    if (route === 'writer' && !isAuthor() || route === 'mover' && !isAdmin()) {
      return navigate('home', {}, { replace: true });
    }
    if (feature && window.KnowledgeFeatures) {
      showRouteShell('LOADING', '正在加载…', '');
      try {
        await window.KnowledgeFeatures.ensure(feature);
      } catch (error) {
        if (controller.signal.aborted) return;
        const failed = showRouteShell('ERROR', '内容暂时无法加载。', '');
        failed.appendChild(makeErrorState(function () { navigate(route, details, { refresh: true }); }, error));
        return;
      }
      if (controller.signal.aborted) return;
    }
    if (route === 'games') return renderGameGallery();
    if (route === 'contests') return renderContestPage(controller);
    if (route === 'algorithms') return renderAlgorithmPage(controller);
    if (route === 'all') return renderPostIndex(details, controller);
    if (route === 'categories') return renderFacetIndex('categories', controller);
    if (route === 'tags') return renderFacetIndex('tags', controller);
    if (route === 'archives') return renderFacetIndex('archives', controller);
    if (route === 'about') return renderAbout(controller);
    if (route === 'profile') return renderProfile();
    if (route === 'announcements') {
      const host = showRouteShell('UPDATES & GUIDES', '公告', state.language === 'zh' ? '网站更新与使用说明' : 'Website updates and usage guides');
      return window.KnowledgeAnnouncements.mount(host, { signal: controller.signal, language: state.language });
    }

    if (route === 'reading') {
      const root = showRouteShell('READING', state.language === 'zh' ? '我的阅读' : 'My reading', state.language === 'zh' ? '稍后读、阅读历史与上次进度。' : 'Saved articles, reading history and your place.');
      state.readingCleanup = window.KnowledgeReading.mountLibrary(root, { user: currentUser(), language: state.language, navigate, signal: controller.signal });
      return;
    }
    if (route === 'detail') return renderDetail(details.slug, controller);
    if (route === 'mover') return renderArticleMover();
    if (route === 'writer') return renderWriter(details);
    if (route === 'drafts' || route === 'manage') return renderAdminPosts(route, details, controller);
    if (route === 'invitations') return renderInvitations(controller);
    if (route === 'backgrounds') return renderBackgroundManager(controller);
    return navigate('home', {}, { replace: true });
  }

  function renderGameGallery() {
    homeView.hidden = true;
    routeView.hidden = false;
    routeView.replaceChildren();

    const games = [
      { number: '01', title: '2048', tone: 'cyan', type: '2048' },
      { number: '02', title: "Wizard's Chess · 巫师国际象棋", tone: 'gold', type: 'wizard-chess' },
    ];
    const gallery = element('section', 'knowledge-game-gallery');
    gallery.setAttribute('aria-label', t('小游戏'));
    const rail = element('div', 'knowledge-game-rail');
    rail.tabIndex = 0;
    rail.setAttribute('aria-label', t('游戏陈列室'));
    const pagination = element('nav', 'knowledge-game-pagination');
    pagination.setAttribute('aria-label', t('游戏陈列室'));

    games.forEach(function (game, index) {
      const slide = element('article', 'knowledge-game-slide');
      slide.dataset.gameIndex = String(index);
      slide.dataset.tone = game.tone;

      const heading = element('header', 'knowledge-game-heading');
      heading.append(
        element('span', 'knowledge-route-kicker', '游戏陈列室'),
        element('h1', '', game.title),
        element('p', '', game.type === '2048' ? '合并相同数字，尝试得到 2048。支持方向键、WASD 和触摸滑动。' : '哥特式教堂中的 3D 国际象棋。点击开始后加载，推荐全屏游玩。')
      );

      const windowFrame = element('div', 'knowledge-game-window');
      const titleBar = element('div', 'knowledge-game-titlebar');
      const windowIdentity = element('div', 'knowledge-game-window-identity');
      const appIcon = element('span', 'knowledge-game-app-icon', game.number);
      windowIdentity.append(appIcon, element('strong', '', game.title));
      const windowState = element('span', 'knowledge-game-state', '可游玩');
      titleBar.append(windowIdentity, windowState);

      const stage = element('div', 'knowledge-game-stage');
      if (game.type === '2048') {
        stage.classList.add('is-2048');
        const gameRoot = element('div', 'knowledge-2048-mount');
        stage.appendChild(gameRoot);
        if (window.KnowledgeGame2048?.mount) {
          state.gameCleanup = window.KnowledgeGame2048.mount(gameRoot, { translate: t });
        }
      }
      if (game.type === 'wizard-chess') {
        stage.classList.add('is-wizard-chess');
        const controls = element('div', 'knowledge-game-embed-controls');
        const start = button(state.language === 'zh' ? '开始游戏' : 'Start game', 'knowledge-route-button is-primary');
        const fullscreen = button(state.language === 'zh' ? '全屏游戏' : 'Fullscreen', 'knowledge-route-button'); fullscreen.disabled = true;
        const close = button(state.language === 'zh' ? '关闭游戏' : 'Close game', 'knowledge-route-button'); close.disabled = true;
        const message = element('p', 'knowledge-note', state.language === 'zh' ? '启动后才下载游戏资源。需要联网及浏览器 WebGL 支持。' : 'Loads on demand. Internet access and browser WebGL support required.');
        message.setAttribute('role', 'status');
        const mount = element('div', 'knowledge-wizard-chess-mount');
        let frame = null;
        function stop() { frame?.remove(); frame = null; start.disabled = false; fullscreen.disabled = close.disabled = true; }
        start.addEventListener('click', function () {
          if (frame) return;
          frame = document.createElement('iframe');
          frame.title = "Wizard's Chess";
          // Isolate the supplied game and its CDN scripts from account storage.
          frame.setAttribute('sandbox', 'allow-scripts');
          frame.setAttribute('allow', 'fullscreen; autoplay');
          frame.allowFullscreen = true;
          frame.src = 'assets/games/wizard-chess/index.html';
          mount.appendChild(frame);
          start.disabled = true; close.disabled = fullscreen.disabled = false;
          message.textContent = state.language === 'zh' ? '正在加载游戏。若长时间空白，请检查外部资源连接。' : 'Loading. If the screen stays blank, check external resource access.';
          frame.addEventListener('load', function () { message.textContent = state.language === 'zh' ? '游戏已打开。全屏可获得更完整的棋盘与操作面板。' : 'Game opened. Use fullscreen for the complete board and controls.'; }, { once: true });
        });
        fullscreen.addEventListener('click', async function () {
          try { if (!frame?.requestFullscreen) throw new Error('Fullscreen unavailable'); await frame.requestFullscreen(); }
          catch { message.textContent = state.language === 'zh' ? '此浏览器暂不支持全屏，请在当前窗口游玩。' : 'Fullscreen unavailable. Play in the current window.'; }
        });
        close.addEventListener('click', function () { stop(); message.textContent = state.language === 'zh' ? '游戏已关闭，重新开始将重置棋局。' : 'Game closed. Starting again resets the match.'; });
        controls.append(start, fullscreen, close); stage.append(controls, message, mount);
        const previousCleanup = state.gameCleanup;
        state.gameCleanup = function () { previousCleanup?.(); stop(); };
      }

      const statusBar = element('div', 'knowledge-game-statusbar');
      statusBar.append(
        element('span', '', game.number + ' / ' + String(games.length).padStart(2, '0')),
        element('span', '', games.length > 1 ? '使用滚轮切换' : '方向键 / WASD / 触摸滑动')
      );
      windowFrame.append(titleBar, stage, statusBar);
      slide.append(heading, windowFrame);
      rail.appendChild(slide);

      const pageButton = button(game.number, index === 0 ? 'is-active' : '');
      pageButton.setAttribute('aria-label', t('第 ' + (index + 1) + ' 个游戏'));
      pageButton.addEventListener('click', function () {
        slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      pagination.appendChild(pageButton);
    });

    const wheelHint = element('div', 'knowledge-game-wheel-hint');
    wheelHint.setAttribute('aria-hidden', 'true');
    wheelHint.append(element('span', '', '↓'), element('small', '', '使用滚轮切换'));
    gallery.appendChild(rail);
    if (games.length > 1) gallery.append(pagination, wheelHint);
    routeView.appendChild(gallery);

    const slides = Array.from(rail.querySelectorAll('.knowledge-game-slide'));
    const pageButtons = Array.from(pagination.querySelectorAll('button'));
    if ('IntersectionObserver' in window) {
      state.sectionObserver = new IntersectionObserver(function (entries) {
        const visible = entries
          .filter(function (entry) { return entry.isIntersecting; })
          .sort(function (left, right) { return right.intersectionRatio - left.intersectionRatio; })[0];
        if (!visible) return;
        const activeIndex = Number(visible.target.dataset.gameIndex);
        pageButtons.forEach(function (item, index) {
          const active = index === activeIndex;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-current', active ? 'page' : 'false');
        });
        wheelHint.hidden = activeIndex === slides.length - 1;
      }, { root: rail, threshold: [0.55, 0.8] });
      slides.forEach(function (slide) { state.sectionObserver.observe(slide); });
    }
  }

  function appendCenterTabs(node, active) {
    const tabs = element('nav', 'knowledge-center-tabs');
    tabs.setAttribute('aria-label', t('竞赛中心'));
    [['contests', '查询竞赛'], ['algorithms', '算法中心']].forEach(function (item) {
      const link = element('a', '', t(item[1]));
      link.href = '?knowledge=' + item[0];
      if (item[0] === active) link.setAttribute('aria-current', 'page');
      link.addEventListener('click', function (event) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); navigate(item[0], {});
      });
      tabs.appendChild(link);
    });
    node.appendChild(tabs);
  }

  function renderAlgorithmPage(controller) {
    const node = showRouteShell('PRACTICE INSIGHTS', '算法中心', '账号绑定、做题统计与训练能力分析。');
    appendCenterTabs(node, 'algorithms');
    const content = element('div'); node.appendChild(content);
    state.contestCleanup = window.KnowledgeAlgorithmCenter.mount(content, {
      signal: controller.signal, user: currentUser(), token: currentToken(), language: state.language,
      onLogin: function () { window.authUi?.showElegantLogin(''); }
    });
  }

  function renderContestPage(controller) {
    const node = showRouteShell(
      'CONTEST CALENDAR',
      '查询竞赛',
      '聚合原有竞赛，并单独标记官方 XCPC 线上与线下赛事。'
    );
    node.classList.add('knowledge-contest-shell');
    appendCenterTabs(node, 'contests');

    const stateNode = {
      contests: [],
      scope: 'all',
      platform: 'all',
      status: 'active',
      keyword: '',
      loading: true,
      error: false,
      warnings: [],
      sources: [],
    };
    const toolbar = element('div', 'knowledge-contest-toolbar');
    const scopeSelect = element('select', 'knowledge-contest-select');
    scopeSelect.setAttribute('aria-label', t('赛事范围'));
    scopeSelect.append(
      new Option(t('全部竞赛'), 'all'),
      new Option(t('官方 XCPC'), 'xcpc')
    );
    const statusSelect = element('select', 'knowledge-contest-select');
    statusSelect.setAttribute('aria-label', t('比赛状态'));
    statusSelect.append(
      new Option(t('进行中与即将开始'), 'active'),
      new Option(t('仅即将开始'), 'upcoming'),
      new Option(t('全部状态'), 'all')
    );
    const search = element('input', 'knowledge-contest-search');
    search.type = 'search';
    search.placeholder = t('搜索比赛或平台');
    search.setAttribute('aria-label', search.placeholder);
    const refresh = button('刷新', 'knowledge-contest-refresh');
    const platformSelect = element('select', 'knowledge-contest-select');
    platformSelect.setAttribute('aria-label', t('比赛平台'));
    platformSelect.append(new Option(t('全部平台'), 'all'));
    toolbar.append(scopeSelect, platformSelect, statusSelect, search, refresh);

    const summary = element('div', 'knowledge-contest-summary');
    const notice = element('p', 'knowledge-contest-notice');
    const list = element('div', 'knowledge-contest-list');
    list.setAttribute('aria-live', 'polite');
    const sources = element('details', 'knowledge-contest-sources');
    node.append(toolbar, summary, notice, sources, list);

    function contestStatus(contest) {
      if (contest.dateTba || !contest.startTime) return 'upcoming';
      const now = Date.now();
      const start = Date.parse(contest.startTime);
      const end = contest.endTime ? Date.parse(contest.endTime) : NaN;
      if (now < start) return 'upcoming';
      if (!Number.isFinite(end) || now < end) return 'running';
      return 'finished';
    }

    function isXcpc(contest) {
      return ['ICPC', 'CCPC', 'XCPC'].includes(String(contest.series || '').toUpperCase());
    }

    function formatContestTime(value) {
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return t('日期待定');
      return new Intl.DateTimeFormat(state.language === 'zh' ? 'zh-CN' : 'en-GB', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(date);
    }

    function formatContestDuration(seconds) {
      const minutes = Math.round(Number(seconds) / 60);
      if (!Number.isFinite(minutes) || minutes < 1) return t('时长待定');
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return hours ? hours + 'h' + (rest ? ' ' + rest + 'm' : '') : rest + 'm';
    }

    function statusLabel(status) {
      return t({ upcoming: '即将开始', running: '进行中', finished: '已结束' }[status]);
    }

    function filteredContests() {
      const keyword = stateNode.keyword.toLocaleLowerCase();
      return stateNode.contests.filter(function (contest) {
        const status = contestStatus(contest);
        if (stateNode.scope === 'xcpc' && !isXcpc(contest)) return false;
        if (stateNode.platform !== 'all' && contest.platform !== stateNode.platform) return false;
        if (stateNode.status === 'active' && status === 'finished') return false;
        if (stateNode.status === 'upcoming' && status !== 'upcoming') return false;
        const searchable = [contest.title, contest.platform, contest.series, contest.location].filter(Boolean).join(' ');
        if (keyword && !searchable.toLocaleLowerCase().includes(keyword)) return false;
        return true;
      });
    }

    function makeContestCard(contest) {
      const status = contestStatus(contest);
      const card = element('article', 'knowledge-contest-card');
      card.dataset.status = status;
      const date = element('div', 'knowledge-contest-date');
      const formattedTime = formatContestTime(contest.startTime);
      const timeParts = formattedTime.split(' ');
      date.append(
        element('strong', '', contest.dateTba ? t('待定') : timeParts[0]),
        element('span', '', contest.dateTba ? t('官方赛程') : timeParts.slice(1).join(' '))
      );
      const body = element('div', 'knowledge-contest-card-body');
      const meta = element('div', 'knowledge-contest-meta');
      meta.append(
        element('span', 'knowledge-contest-platform', contest.platform),
        element('span', 'knowledge-contest-status', statusLabel(status)),
        isXcpc(contest) ? element('span', 'knowledge-contest-xcpc', 'XCPC') : document.createDocumentFragment(),
        contest.eventMode && contest.eventMode !== 'unknown'
          ? element('span', 'knowledge-contest-mode', t({ online: '线上', onsite: '线下', hybrid: '线上与线下' }[contest.eventMode]))
          : document.createDocumentFragment()
      );
      body.append(meta, element('h2', '', contest.title));
      const detailParts = [formattedTime];
      if (!contest.dateTba) detailParts.push(formatContestDuration(contest.durationSeconds));
      if (contest.location) detailParts.push(t('地点') + ': ' + contest.location);
      const details = element('p', '', detailParts.join(' · '));
      body.appendChild(details);
      const link = element('a', 'knowledge-contest-link', '查看官网');
      const safeUrl = safeExternalUrl(contest.url);
      if (safeUrl) {
        link.href = safeUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else {
        link.hidden = true;
      }
      card.append(date, body, link);
      return card;
    }

    function render() {
      list.replaceChildren();
      summary.replaceChildren();
      if (stateNode.loading) {
        list.appendChild(element('div', 'knowledge-contest-state', '正在获取竞赛信息……'));
        return;
      }
      if (stateNode.error) {
        list.appendChild(element('div', 'knowledge-contest-state is-error', '竞赛信息加载失败，请稍后重试。'));
        return;
      }
      const visible = filteredContests();
      const activeCount = stateNode.contests.filter(function (contest) {
        return contestStatus(contest) !== 'finished';
      }).length;
      summary.append(
        element('div', '', String(visible.length) + '\n' + t('当前结果')),
        element('div', '', String(activeCount) + '\n' + t('活跃竞赛')),
        element('div', '', String(stateNode.contests.filter(isXcpc).length) + '\n' + t('官方 XCPC'))
      );
      notice.textContent = stateNode.warnings.length
        ? t('部分数据源暂时不可用，已展示其余来源。')
        : '';
      sources.replaceChildren(element('summary', '', t('数据源状态')));
      const sourceList = element('div');
      stateNode.sources.forEach(function (source) {
        sourceList.appendChild(contentElement('span', '', source.name + ': '
          + (source.status === 'ok' ? source.count : t('暂不可用'))));
      });
      sources.appendChild(sourceList);
      sources.hidden = !stateNode.sources.length;
      if (!visible.length) {
        const empty = element('div', 'knowledge-contest-state');
        empty.append(
          element('strong', '', stateNode.scope === 'xcpc'
            ? '暂未抓取到符合条件的 XCPC 正式赛事。'
            : '没有符合条件的比赛。'),
          element('span', '', '可以切换状态或稍后刷新重试。')
        );
        list.appendChild(empty);
        return;
      }
      visible.forEach(function (contest) { list.appendChild(makeContestCard(contest)); });
    }

    async function load() {
      stateNode.loading = true;
      stateNode.error = false;
      render();
      try {
        const response = await fetch('/api/contests', {
          cache: 'no-cache',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const payload = await response.json();
        if (!response.ok || payload?.success !== true || !Array.isArray(payload.contests)) {
          throw new Error('invalid contest response');
        }
        stateNode.contests = payload.contests.filter(function (contest) {
          return contest && contest.id && contest.platform && contest.title && (contest.startTime || contest.dateTba);
        });
        stateNode.warnings = Array.isArray(payload.warnings) ? payload.warnings : [];
        stateNode.sources = Array.isArray(payload.sources) ? payload.sources : [];
        platformSelect.replaceChildren(new Option(t('全部平台'), 'all'));
        const platforms = new Set(stateNode.contests.map(function (c) { return c.platform; }));
        platforms.forEach(function (p) { platformSelect.appendChild(new Option(p, p)); });
        if (!platforms.has(stateNode.platform)) stateNode.platform = 'all';
        platformSelect.value = stateNode.platform;
      } catch (error) {
        if (error.name === 'AbortError') return;
        stateNode.error = true;
      } finally {
        stateNode.loading = false;
        render();
      }
    }

    scopeSelect.addEventListener('change', function () { stateNode.scope = scopeSelect.value; render(); });
    platformSelect.addEventListener('change', function () { stateNode.platform = platformSelect.value; render(); });
    statusSelect.addEventListener('change', function () { stateNode.status = statusSelect.value; render(); });
    search.addEventListener('input', debounce(function () { stateNode.keyword = search.value.trim(); render(); }, 120));
    refresh.addEventListener('click', load);
    state.contestCleanup = function () { stateNode.contests = []; };
    load();
  }

  function selectControl(label, values, selected) {
    const select = element('select');
    select.setAttribute('aria-label', t(label));
    select.appendChild(new Option(t(label), ''));
    values.forEach(function (entry) {
      const option = typeof entry === 'object' ? entry : { label: entry, value: entry };
      select.appendChild(new Option(t(option.label), option.value));
    });
    select.value = selected || '';
    return select;
  }

  function listTitle(filters) {
    const channelTitles = {
      games: '游戏',
      anime: '动漫',
      manga: '漫画',
      novels: '小说',
    };
    if (filters.channel && channelTitles[filters.channel]) return t(channelTitles[filters.channel]);
    if (filters.archive) return filters.archive + ' ' + t('文章归档');
    if (filters.type) return typeLabel(filters.type);
    if (filters.q) return t('搜索结果');
    return t('全部文章');
  }

  function channelDescription(channel) {
    const descriptions = {
      games: '游戏记录与相关内容。',
      anime: '动漫记录与相关内容。',
      manga: '漫画记录与相关内容。',
      novels: '小说记录与相关内容。',
    };
    return t(descriptions[channel]
      || '浏览已发布的文章、题解、笔记、项目记录和随笔。');
  }

  function channelEmptyTitle(channel) {
    const labels = {
      games: '这里暂时还没有发布游戏内容。',
      anime: '这里暂时还没有发布动漫内容。',
      manga: '这里暂时还没有发布漫画内容。',
      novels: '这里暂时还没有发布小说内容。',
    };
    return labels[channel] || '这里暂时还没有发布内容。';
  }

  async function renderPostIndex(initialFilters, controller) {
    if (initialFilters?.channel === 'anime' || initialFilters?.channel === 'games') {
      const kind = initialFilters.channel === 'games' ? 'game' : 'anime';
      const node = showRouteShell(
        kind === 'game' ? 'GAMES' : 'ANIME',
        state.language === 'zh' ? (kind === 'game' ? '游戏' : '动漫') : (kind === 'game' ? 'Games' : 'Anime'),
        state.language === 'zh'
          ? (kind === 'game' ? '我喜欢的游戏，以及可以了解或体验它们的平台。' : '我喜欢的动漫，以及可以观看或了解它们的平台。')
          : (kind === 'game' ? 'Games I enjoy and where to find them.' : 'Anime I enjoy and where to watch or learn more.')
      );
      return window.KnowledgeFavorites.render(node, {
        kind,
        language: state.language,
        isAdmin: isAdmin(),
        token: currentToken(),
        repository,
        signal: controller.signal,
      });
    }
    const filters = Object.assign({
      q: '',
      type: '',
      category: '',
      tag: '',
      sort: 'latest',
      featured: '',
      pinned: '',
      page: 1,
      archive: '',
      channel: '',
    }, initialFilters || {});
    const shellNode = showRouteShell(
      'CONTENT',
      listTitle(filters),
      channelDescription(filters.channel)
    );
    const controls = element('div', 'knowledge-search-controls');
    const keyword = element('input');
    keyword.type = 'search';
    keyword.placeholder = t('关键词');
    keyword.value = filters.q;
    controls.appendChild(keyword);
    const results = element('div', 'knowledge-search-results');
    const summary = element('div', 'knowledge-result-summary');
    const pagination = element('nav', 'knowledge-pagination');
    shellNode.append(controls, summary, results, pagination);
    results.appendChild(makeLoadingState('正在加载文章…'));

    let facets = state.facets;
    try {
      facets = facets || await repository.getFacets({ signal: controller.signal });
      state.facets = facets;
    } catch (error) {
      facets = { categories: [], tags: [] };
    }
    if (controller.signal.aborted) return;
    const type = selectControl('内容类型', data.contentTypes.map(function (item) {
      return { label: item.label, value: item.id };
    }), filters.type);
    const category = selectControl('分类', facets.categories.map(function (item) {
      return { label: item.name, value: item.slug };
    }), filters.category);
    const tag = selectControl('标签', facets.tags.map(function (item) {
      return { label: item.name, value: item.slug };
    }), filters.tag);
    const sort = selectControl('排序', [
      { label: '最新发布', value: 'latest' },
      { label: '最近更新', value: 'updated' },
      { label: '最早发布', value: 'oldest' },
    ], filters.sort);
    const featuredLabel = element('label', 'knowledge-check-filter');
    const featured = document.createElement('input');
    featured.type = 'checkbox';
    featured.checked = filters.featured === 'true';
    featuredLabel.append(featured, document.createTextNode(t('仅看精选')));
    const pinnedLabel = element('label', 'knowledge-check-filter');
    const pinned = document.createElement('input');
    pinned.type = 'checkbox';
    pinned.checked = filters.pinned === 'true';
    pinnedLabel.append(pinned, document.createTextNode(t('仅看置顶')));
    const viewToggle = element('div', 'knowledge-view-toggle');
    const listView = button('列表');
    listView.dataset.viewMode = 'list';
    const gridView = button('网格');
    gridView.dataset.viewMode = 'grid';
    viewToggle.append(listView, gridView);
    controls.append(type, category, tag, sort, featuredLabel, pinnedLabel, viewToggle);
    applyViewMode();

    function nextFilters(page) {
      return {
        q: keyword.value.trim(),
        type: type.value,
        category: category.value,
        tag: tag.value,
        sort: sort.value || 'latest',
        featured: featured.checked ? 'true' : '',
        pinned: pinned.checked ? 'true' : '',
        page: page || 1,
        archive: filters.archive,
        channel: filters.channel,
      };
    }

    const updateKeyword = debounce(function () {
      navigate('all', nextFilters(1), { replace: true });
    }, 380);
    keyword.addEventListener('input', updateKeyword);
    [type, category, tag, sort, featured, pinned].forEach(function (control) {
      control.addEventListener('change', function () {
        navigate('all', nextFilters(1));
      });
    });

    try {
      let response;
      if (filters.archive) {
        const parts = filters.archive.split('-').map(Number);
        const allArchivePosts = await repository.getArchivePosts(parts[0], parts[1], {
          signal: controller.signal,
        });
        const start = (filters.page - 1) * PAGE_SIZE;
        response = {
          items: allArchivePosts.slice(start, start + PAGE_SIZE),
          pagination: {
            page: filters.page,
            pageSize: PAGE_SIZE,
            total: allArchivePosts.length,
            totalPages: Math.ceil(allArchivePosts.length / PAGE_SIZE),
            hasPrevious: filters.page > 1,
            hasNext: start + PAGE_SIZE < allArchivePosts.length,
          },
        };
      } else {
        response = await repository.getPosts({
          page: filters.page,
          pageSize: PAGE_SIZE,
          q: filters.q,
          type: filters.type,
          category: filters.category,
          tag: filters.tag,
          sort: filters.sort,
          featured: filters.featured,
          pinned: filters.pinned,
          channel: filters.channel,
        }, { signal: controller.signal });
      }
      if (controller.signal.aborted) return;
      results.replaceChildren();
      response.items.forEach(function (post) {
        results.appendChild(post.type === 'solution' ? makeSolutionCard(post) : makeContentCard(post));
      });
      applyViewMode();
      if (!response.items.length) {
        results.appendChild(makeEmptyState(
          filters.q ? '没有找到匹配内容。' : channelEmptyTitle(filters.channel),
          filters.q ? '请修改关键词或筛选条件。' : '发布后的内容会显示在这里。',
          !filters.q
        ));
      }
      summary.textContent = t('当前结果') + ' ' + response.items.length
        + ' / ' + t('总文章') + ' ' + response.pagination.total;
      renderPagination(pagination, response.pagination, function (page) {
        navigate('all', Object.assign({}, nextFilters(page), { page }));
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('Knowledge posts request failed:', error.message);
      results.replaceChildren(makeErrorState(function () {
        navigate('all', filters, { replace: true });
      }));
      summary.textContent = '--';
    }
  }

  function renderPagination(container, pagination, onPage) {
    container.replaceChildren();
    if (!pagination.totalPages || pagination.totalPages <= 1) return;
    const previous = button('上一页');
    previous.disabled = !pagination.hasPrevious;
    previous.addEventListener('click', function () { onPage(pagination.page - 1); });
    container.appendChild(previous);
    const start = Math.max(1, pagination.page - 2);
    const end = Math.min(pagination.totalPages, pagination.page + 2);
    for (let page = start; page <= end; page += 1) {
      const item = button(String(page));
      item.classList.toggle('is-active', page === pagination.page);
      item.setAttribute('aria-current', page === pagination.page ? 'page' : 'false');
      item.addEventListener('click', function () { onPage(page); });
      container.appendChild(item);
    }
    const next = button('下一页');
    next.disabled = !pagination.hasNext;
    next.addEventListener('click', function () { onPage(pagination.page + 1); });
    container.appendChild(next);
    container.appendChild(element(
      'span',
      'knowledge-page-status',
      t('第') + ' ' + pagination.page + ' / ' + pagination.totalPages + ' ' + t('页')
    ));
  }

  async function renderFacetIndex(kind, controller) {
    const titles = {
      categories: ['CATEGORIES', '内容分类', '按分类浏览已发布文章。'],
      tags: ['TAGS', '标签索引', '按标签浏览已发布文章。'],
      archives: ['ARCHIVES', '文章归档', '按年份和月份浏览已发布文章。'],
    };
    const title = titles[kind];
    const shellNode = showRouteShell(title[0], title[1], title[2]);
    const grid = element('div', 'knowledge-index-grid');
    grid.appendChild(makeLoadingState('正在加载…'));
    shellNode.appendChild(grid);
    try {
      const facets = await repository.getFacets({ signal: controller.signal });
      if (controller.signal.aborted) return;
      state.facets = facets;
      grid.replaceChildren();
      const items = facets[kind] || [];
      items.forEach(function (entry) {
        const item = button('', 'knowledge-index-item');
        item.dataset.knowledgeRoute = 'all';
        if (kind === 'categories') {
          item.dataset.category = entry.slug;
          item.append(contentElement('strong', '', entry.name), element('span', '', entry.count + ' ' + t('篇')));
        } else if (kind === 'tags') {
          item.dataset.tag = entry.slug;
          item.append(contentElement('strong', '', '# ' + entry.name), element('span', '', entry.count + ' ' + t('篇')));
        } else {
          item.dataset.archive = entry.year + '-' + String(entry.month).padStart(2, '0');
          item.append(
            element('strong', '', entry.year + ' / ' + String(entry.month).padStart(2, '0')),
            element('span', '', entry.count + ' ' + t('篇'))
          );
        }
        grid.appendChild(item);
      });
      if (!items.length) grid.appendChild(makeEmptyState('这里暂时还没有发布内容。', '发布后的内容会显示在这里。'));
    } catch (error) {
      if (!controller.signal.aborted) {
        grid.replaceChildren(makeErrorState(function () {
          navigate(kind, {}, { replace: true });
        }));
      }
    }
  }

  async function renderAbout(controller) {
    const shellNode = showRouteShell(
      'MEET ZHEN',
      t('认识一下阿臻'),
      t('关于我的经历、兴趣和这个知识站。')
    );
    shellNode.classList.add('knowledge-about-shell');

    const profile = element('section', 'knowledge-about-profile');
    const portrait = document.createElement('img');
    portrait.className = 'knowledge-about-portrait';
    portrait.src = 'assets/knowledge/avatar.webp';
    portrait.alt = '阿臻 / Ethan Lee';
    portrait.width = 512;
    portrait.height = 512;

    const introduction = element('div', 'knowledge-about-introduction');
    introduction.append(
      element('span', 'knowledge-about-eyebrow', t('你好，我是')),
      element('h2', '', '阿臻'),
      element('p', 'knowledge-about-english-name', 'Ethan Lee'),
      element('p', 'knowledge-about-lead', t('大二在读，预计 2029 年毕业。')),
      element(
        'p',
        '',
        t('熟悉 C++，正在学习算法、参加 ACM 竞赛，也在深入学习更进阶的数据结构。生活中叫我阿臻就好。')
      )
    );

    const stats = element('dl', 'knowledge-about-stats');
    const statValues = {};
    [
      ['posts', '文章'],
      ['categories', '内容分类'],
      ['tags', '知识领域'],
    ].forEach(function (entry) {
      const item = element('div');
      const value = element('dd', '', '--');
      statValues[entry[0]] = value;
      item.append(value, element('dt', '', t(entry[1])));
      stats.appendChild(item);
    });

    const socialLinks = element('div', 'knowledge-about-links');
    [
      ['github', 'GitHub'],
      ['bilibili', 'B站'],
      ['zhihu', '知乎'],
      ['nowcoder', '牛客'],
      ['x', 'X'],
      ['youtube', 'YouTube'],
    ].forEach(function (entry) {
      const href = safeExternalUrl(navigationLinks.socialLinks[entry[0]]);
      if (!href) return;
      const link = element('a', '', t(entry[1]) + ' ↗');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      socialLinks.appendChild(link);
    });
    introduction.append(stats, socialLinks);
    const desktop = button('我的系统', 'knowledge-route-button');
    desktop.dataset.knowledgeAction = 'desktop';
    desktop.setAttribute('aria-label', t('进入我的系统'));
    socialLinks.appendChild(desktop);
    profile.append(portrait, introduction);

    const details = element('div', 'knowledge-about-details');
    const aboutCard = element('article', 'knowledge-about-card');
    aboutCard.append(
      element('span', '', '01'),
      element('h3', '', t('还在学习的路上')),
      element('p', '', t('没有 OI 基础，比赛成绩暂时也还不理想，但我依然很喜欢算法。还有很多要学的东西，就继续一步一步往前走。'))
    );
    const siteCard = element('article', 'knowledge-about-card');
    siteCard.append(
      element('span', '', '02'),
      element('h3', '', t('为什么有这个博客')),
      element('p', '', t('想在互联网上留下自己来过的痕迹，也想认识更多喜欢计算机的朋友。这里会整理我学过的东西，希望你来时，也能学到一些关于计算机的知识。'))
    );
    const interestsCard = element('article', 'knowledge-about-card');
    interestsCard.append(element('span', '', '03'), element('h3', '', t('代码之外')),
      element('p', '', t('喜欢看番剧，也喜欢玩游戏，不过不太玩激烈对抗的游戏。')));
    const mottoCard = element('article', 'knowledge-about-card');
    mottoCard.append(element('span', '', '04'), element('h3', '', t('给自己的一句话')),
      element('blockquote', 'knowledge-about-motto', t('不要放弃，加油！')));
    details.append(aboutCard, siteCard, interestsCard, mottoCard);
    const contacts = element('section', 'knowledge-about-contacts');
    contacts.setAttribute('aria-label', t('联系与共同开发'));
    contacts.appendChild(element('h2', '', t('联系与共同开发')));
    const contactList = element('div', 'knowledge-about-contact-list');
    [
      { name: '阿臻', role: '博客作者', qq: '3248099011', github: 'https://github.com/dfsjiv' },
      { name: 'woll-778', role: '共同开发者', email: 'old.fish@foxmail.com', github: 'https://github.com/woll-778' },
    ].forEach(function (person) {
      const card = element('article', 'knowledge-about-contact');
      const header = element('header');
      header.append(element('h3', '', person.name), element('span', '', t(person.role)));
      const account = element('div', 'knowledge-about-qq');
      const contactValue = person.email || person.qq;
      const copyLabel = person.email ? '复制邮箱' : '复制 QQ';
      const number = person.email ? element('a', 'knowledge-about-email', contactValue) : element('code', '', contactValue);
      if (person.email) number.href = 'mailto:' + person.email;
      const copy = button(t(copyLabel), 'knowledge-about-copy');
      copy.setAttribute('aria-label', t(copyLabel) + ' · ' + person.name);
      copy.addEventListener('click', async function () {
        try {
          await navigator.clipboard.writeText(contactValue);
          copy.textContent = t('已复制');
        } catch {
          const selection = window.getSelection();
          if (selection) {
            const range = document.createRange();
            range.selectNodeContents(number);
            selection.removeAllRanges(); selection.addRange(range);
          }
          copy.textContent = t('请手动复制');
        }
        window.setTimeout(function () { if (copy.isConnected) copy.textContent = t(copyLabel); }, 1800);
      });
      account.append(element('span', '', person.email ? t('邮箱') : 'QQ'), number, copy);
      const link = element('a', '', 'GitHub · ' + new URL(person.github).pathname.slice(1) + ' ↗');
      link.href = person.github;
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      card.append(header, account, link);
      contactList.appendChild(card);
    });
    contacts.appendChild(contactList);
    shellNode.append(profile, details, contacts);

    try {
      const facets = state.facets || await repository.getFacets({ signal: controller.signal });
      if (controller.signal.aborted) return;
      state.facets = facets;
      statValues.posts.textContent = String(facets.stats.posts || 0);
      statValues.categories.textContent = String(facets.categories.length || 0);
      statValues.tags.textContent = String(facets.tags.length || 0);
    } catch (error) {
      if (!controller.signal.aborted) console.error('About page statistics failed:', error);
    }
  }

  function renderUserAvatar(target, user, initial, overrideUrl) {
    target.replaceChildren(document.createTextNode(initial));
    if (!user || user.role === 'guest' || !Number.isSafeInteger(Number(user.id)) || Number(user.id) <= 0) return;
    const image = document.createElement('img');
    image.className = 'knowledge-user-avatar-image';
    image.alt = '';
    image.decoding = 'async';
    image.addEventListener('error', function () {
      if (image.parentNode === target) target.replaceChildren(document.createTextNode(initial));
    }, { once: true });
    image.src = overrideUrl || '/api/profile/avatar/' + Number(user.id);
    target.replaceChildren(image);
  }

  function renderProfile() {
    const user = currentUser();
    if (!user || user.role === 'guest') {
      const node = showRouteShell(
        'ACCOUNT',
        t('请先登录'),
        t('登录后可以进入个人中心。')
      );
      const login = button(t('登录'), 'knowledge-route-button is-primary');
      login.addEventListener('click', function () {
        if (window.authUi && typeof window.authUi.showElegantLogin === 'function') {
          window.authUi.showElegantLogin('');
        }
      });
      node.appendChild(login);
      return;
    }

    const node = showRouteShell(
      'ACCOUNT',
      t('个人中心'),
      t('查看当前账户并进入常用功能。')
    );
    const card = element('section', 'knowledge-profile-card');
    const identity = element('div', 'knowledge-profile-identity');
    identity.append(
      element('span', 'knowledge-profile-avatar', user.username.slice(0, 1).toUpperCase() || 'U'),
      element('div', 'knowledge-profile-copy')
    );
    identity.lastElementChild.append(
      contentElement('strong', '', user.username),
      element('span', '', user.role === 'admin' ? '管理员账户' : '用户账户')
    );
    const avatar = identity.firstElementChild;
    const initial = user.username.slice(0, 1).toUpperCase() || 'U';
    renderUserAvatar(avatar, user, initial);
    const avatarTools = element('div', 'knowledge-profile-actions');
    const upload = button(state.language === 'zh' ? '上传 / 更换头像' : 'Upload / change avatar', 'knowledge-route-button');
    const reset = button(state.language === 'zh' ? '恢复默认头像' : 'Reset avatar', 'knowledge-route-button');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/jpeg,image/png,image/webp,image/gif';
    fileInput.hidden = true;
    const avatarStatus = element('p', 'knowledge-note', state.language === 'zh'
      ? '支持 JPG、PNG、WebP、GIF，最大 2 MB。头像公开展示。' : 'JPG, PNG, WebP or GIF, up to 2 MB. Avatars are public.');
    avatarStatus.setAttribute('role', 'status');
    upload.addEventListener('click', function () { fileInput.click(); });
    async function changeAvatar(file, remove) {
      if (!remove && (!file || file.size > 2 * 1024 * 1024 || !file.size)) {
        avatarStatus.textContent = state.language === 'zh' ? '请选择 2 MB 以内的图片。' : 'Select an image up to 2 MB.';
        return;
      }
      const token = currentToken();
      upload.disabled = reset.disabled = true;
      avatarStatus.textContent = state.language === 'zh' ? '正在保存头像…' : 'Saving avatar…';
      const controller = new AbortController();
      const timer = window.setTimeout(function () { controller.abort(); }, 30000);
      try {
        const response = await fetch('/api/profile/avatar', {
          method: remove ? 'DELETE' : 'POST', headers: { Authorization: 'Bearer ' + token },
          body: remove ? undefined : file, signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error?.message || '头像保存失败');
        // Do not update another account if the session changed during upload.
        if (Number(currentUser()?.id) !== Number(user.id)) return;
        const accountInitial = document.getElementById('knowledgeAccountInitial');
        if (remove) {
          avatar.replaceChildren(document.createTextNode(initial));
          accountInitial?.replaceChildren(document.createTextNode(initial));
        } else {
          renderUserAvatar(avatar, user, initial, result.data.url);
          if (accountInitial) renderUserAvatar(accountInitial, user, initial, result.data.url);
        }
        avatarStatus.textContent = state.language === 'zh' ? '头像已更新。' : 'Avatar updated.';
      } catch (error) {
        avatarStatus.textContent = error.name === 'AbortError'
          ? (state.language === 'zh' ? '请求超时，请重试。' : 'Request timed out. Please retry.') : error.message;
      } finally {
        window.clearTimeout(timer);
        upload.disabled = reset.disabled = false;
      }
    }
    fileInput.addEventListener('change', async function () {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      if (file.size > 2 * 1024 * 1024 || !/^(image\/(jpeg|png|webp|gif))$/.test(file.type)) {
        avatarStatus.textContent = state.language === 'zh' ? '请选择 2 MB 以内的 JPG、PNG、WebP 或 GIF。' : 'Select JPG, PNG, WebP or GIF up to 2 MB.';
        return;
      }
      upload.disabled = reset.disabled = true;
      try {
        const cropped = await window.KnowledgeUserProfile.crop(file, state.language);
        if (cropped && Number(currentUser()?.id) === Number(user.id)) await changeAvatar(cropped, false);
      } catch (error) { avatarStatus.textContent = error.message; }
      finally { upload.disabled = reset.disabled = false; }
    });
    reset.addEventListener('click', function () { void changeAvatar(null, true); });
    avatarTools.append(upload, reset, fileInput);

    const nicknameForm = element('form', 'knowledge-profile-nickname');
    const nicknameLabel = element('label');
    nicknameLabel.append(document.createTextNode(state.language === 'zh' ? '昵称' : 'Nickname'));
    const nicknameInput = document.createElement('input');
    nicknameInput.type = 'text'; nicknameInput.maxLength = 80;
    nicknameInput.placeholder = state.language === 'zh' ? '中文、表情和符号均可，最多 40 字符' : 'Up to 40 characters, including emoji';
    nicknameLabel.append(nicknameInput);
    const nicknameSave = button(state.language === 'zh' ? '保存昵称' : 'Save nickname', 'knowledge-route-button'); nicknameSave.type = 'submit';
    const nicknameStatus = element('p', 'knowledge-note', state.language === 'zh' ? '账号：' + user.username + '（登录账号不变；昵称留空恢复账号名）' : 'Account: ' + user.username + ' (login unchanged; blank nickname uses account name)'); nicknameStatus.setAttribute('role', 'status');
    nicknameForm.append(nicknameLabel, nicknameSave, nicknameStatus);
    nicknameInput.disabled = nicknameSave.disabled = true;
    window.KnowledgeUserProfile.get(user.id).then(function (profile) {
      nicknameInput.value = profile.nickname || '';
      identity.lastElementChild.firstElementChild.textContent = profile.nickname || user.username;
      nicknameInput.disabled = nicknameSave.disabled = false;
    });
    nicknameForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const nickname = nicknameInput.value.trim();
      if (Array.from(nickname).length > 40) { nicknameStatus.textContent = state.language === 'zh' ? '昵称最多 40 个字符。' : 'Maximum 40 characters.'; return; }
      nicknameSave.disabled = true;
      const controller = new AbortController(), timer = window.setTimeout(function () { controller.abort(); }, 10000);
      try {
        const response = await fetch('/api/profile', { method: 'PATCH', headers: { Authorization: 'Bearer ' + currentToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname }), signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error?.message || '昵称保存失败');
        if (Number(currentUser()?.id) !== Number(user.id)) return;
        window.KnowledgeUserProfile.clear(user.id);
        identity.lastElementChild.firstElementChild.textContent = result.data.nickname || user.username;
        const name = document.getElementById('knowledgeAccountName'); if (name) name.textContent = result.data.nickname || user.username;
        nicknameStatus.textContent = state.language === 'zh' ? '昵称已保存，登录账号仍为：' + user.username : 'Nickname saved. Login account: ' + user.username;
      } catch (error) { nicknameStatus.textContent = error.name === 'AbortError' ? '请求超时，请重试' : error.message; }
      finally { window.clearTimeout(timer); nicknameSave.disabled = false; }
    });

    const actions = element('div', 'knowledge-profile-actions');
    const home = button(t('返回首页'), 'knowledge-route-button');
    home.dataset.knowledgeRoute = 'home';
    const desktop = button(t('返回 Web OS'), 'knowledge-route-button');
    desktop.dataset.knowledgeAction = 'desktop';
    const signOut = button(t('退出登录'), 'knowledge-route-button is-danger');
    signOut.addEventListener('click', function () {
      closeNavigation();
      if (window.authUi && window.authUi.logoutToLogin) window.authUi.logoutToLogin('');
    });
    actions.append(home, desktop, signOut);
    const reading = button(state.language === 'zh' ? '我的阅读' : 'My reading', 'knowledge-route-button');
    reading.dataset.knowledgeRoute = 'reading';
    actions.prepend(reading);
    card.append(identity, avatarTools, avatarStatus, nicknameForm, actions);
    node.appendChild(card);
  }

  async function renderInvitations(controller) {
    if (!isAdmin()) return navigate('home', {}, { replace: true });
    const node = showRouteShell(
      'ADMIN',
      t('邀请码'),
      t('创建一次性邀请码并设置有效时间。邀请码明文只在创建成功时显示一次。')
    );
    const workspace = element('div', 'knowledge-invitation-workspace');
    const form = element('form', 'knowledge-invitation-form');
    const codeLabel = element('label');
    codeLabel.append(element('span', '', t('邀请码')));
    const codeInput = element('input');
    codeInput.name = 'code';
    codeInput.type = 'text';
    codeInput.inputMode = 'text';
    codeInput.autocomplete = 'off';
    codeInput.maxLength = 64;
    codeInput.pattern = '[A-Za-z0-9]+';
    codeInput.placeholder = t('仅限英文字母和数字');
    codeLabel.appendChild(codeInput);

    const expiryLabel = element('label');
    expiryLabel.append(element('span', '', t('有效时间')));
    const expiryInput = element('input');
    expiryInput.name = 'expiresAt';
    expiryInput.type = 'datetime-local';
    const defaultExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    expiryInput.value = localDateTimeValue(defaultExpiry);
    expiryLabel.appendChild(expiryInput);

    const createButton = button(t('创建邀请码'), 'knowledge-route-button is-primary');
    createButton.type = 'submit';
    const message = element('p', 'knowledge-invitation-message');
    message.setAttribute('role', 'status');
    const reveal = element('div', 'knowledge-invitation-reveal');
    reveal.hidden = true;
    form.append(codeLabel, expiryLabel, createButton, message, reveal);

    const heading = element('div', 'knowledge-section-heading');
    heading.append(element('h2', '', t('邀请码记录')));
    const list = element('div', 'knowledge-invitation-list');
    list.appendChild(makeLoadingState(t('正在加载邀请码…')));
    workspace.append(form, heading, list);
    node.appendChild(workspace);

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (createButton.disabled) return;
      const code = codeInput.value.trim();
      const expiry = new Date(expiryInput.value);
      if (!/^[A-Za-z0-9]{1,64}$/.test(code)) {
        message.textContent = t('邀请码只能包含英文字母和数字');
        message.classList.add('is-error');
        return;
      }
      if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
        message.textContent = t('请选择晚于当前时间的有效期');
        message.classList.add('is-error');
        return;
      }
      createButton.disabled = true;
      message.classList.remove('is-error');
      message.textContent = t('正在创建…');
      try {
        const invitation = await repository.createInvitation({
          code,
          expiresAt: expiry.toISOString(),
        }, { token: currentToken(), signal: controller.signal });
        if (controller.signal.aborted) return;
        message.textContent = t('邀请码已创建，请立即保存。');
        reveal.replaceChildren();
        const value = element('code', '', invitation.code);
        const copyButton = button(t('复制'), 'knowledge-route-button');
        copyButton.addEventListener('click', function () {
          navigator.clipboard?.writeText(invitation.code);
          copyButton.textContent = t('已复制');
        });
        reveal.append(value, copyButton);
        reveal.hidden = false;
        codeInput.value = '';
        await loadInvitationList();
      } catch (error) {
        if (controller.signal.aborted) return;
        message.textContent = error.message || t('邀请码创建失败');
        message.classList.add('is-error');
      } finally {
        createButton.disabled = false;
      }
    });

    async function loadInvitationList() {
      list.replaceChildren(makeLoadingState(t('正在加载邀请码…')));
      try {
        const items = await repository.getInvitations({
          token: currentToken(),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        list.replaceChildren();
        if (!items.length) {
          list.appendChild(makeEmptyState(t('暂无邀请码'), t('创建的邀请码会显示在这里。')));
          return;
        }
        items.forEach(function (invitation) {
          const row = element('article', 'knowledge-invitation-row');
          const info = element('div');
          const title = element('div', 'knowledge-invitation-title');
          title.append(
            element('code', '', invitation.codePreview),
            element('span', 'knowledge-admin-status is-' + invitation.status, invitationStatus(invitation.status))
          );
          info.append(
            title,
            element('p', '', t('创建：') + formatDate(invitation.createdAt, true)
              + ' · ' + t('过期：') + formatDate(invitation.expiresAt, true))
          );
          row.appendChild(info);
          if (invitation.status === 'active') {
            const revoke = button(t('作废'), 'knowledge-route-button is-danger');
            revoke.addEventListener('click', async function () {
              revoke.disabled = true;
              try {
                await repository.revokeInvitation(invitation.id, { token: currentToken() });
                await loadInvitationList();
              } catch (error) {
                message.textContent = error.message || t('邀请码作废失败');
                message.classList.add('is-error');
                revoke.disabled = false;
              }
            });
            row.appendChild(revoke);
          }
          list.appendChild(row);
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        list.replaceChildren(makeErrorState(loadInvitationList));
      }
    }

    await loadInvitationList();
  }

  async function renderBackgroundManager(controller) {
    if (!isAdmin()) return navigate('home', {}, { replace: true });
    const node = showRouteShell(
      'ADMIN',
      '背景管理',
      '管理首页背景轮播。原有背景也可暂停、删除和恢复；全部移出后显示纯色背景。'
    );
    const workspace = element('div', 'knowledge-background-workspace');
    const form = element('form', 'knowledge-background-upload');
    const preview = element('div', 'knowledge-background-upload-preview');
    const previewImage = document.createElement('img');
    previewImage.alt = '待上传背景预览';
    previewImage.hidden = true;
    const previewEmpty = element('span', '', '选择图片后在这里预览');
    preview.append(previewImage, previewEmpty);
    const uploadAdjust = window.KnowledgeBackgroundDisplay.editor('', { x: 50, y: 50, zoom: 1.08 });
    uploadAdjust.root.hidden = true;
    previewImage.hidden = true;
    preview.appendChild(uploadAdjust.root);

    const fields = element('div', 'knowledge-background-upload-fields');
    const fileLabel = element('label');
    fileLabel.appendChild(element('span', '', '背景图片'));
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/jpeg,image/png,image/webp';
    fileInput.required = true;
    fileLabel.appendChild(fileInput);
    const titleLabel = element('label');
    titleLabel.appendChild(element('span', '', '名称'));
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.maxLength = 80;
    titleInput.placeholder = '例如：夜空';
    titleLabel.appendChild(titleInput);
    const focalLabel = element('label');
    focalLabel.appendChild(element('span', '', '画面焦点'));
    const focalSelect = backgroundFocalSelect('center');
    focalLabel.appendChild(focalSelect);
    focalSelect.addEventListener('change', function () { uploadAdjust.setFocal(focalSelect.value); });
    const upload = button('上传并加入队列', 'knowledge-route-button is-primary');
    upload.type = 'submit';
    upload.disabled = true;
    const cancelSelection = button('取消选择', 'knowledge-route-button');
    cancelSelection.disabled = true;
    const uploadHint = element('p', 'knowledge-note', '背景支持 5 MB 原图上传，不压缩、不缩小尺寸；放大展示建议使用 2560 × 1440 或更高分辨率。');
    const message = element('p', 'knowledge-background-message');
    message.setAttribute('role', 'status');
    fields.append(fileLabel, titleLabel, focalLabel, uploadHint, upload, cancelSelection, message);
    form.append(preview, fields);

    const heading = element('div', 'knowledge-section-heading');
    heading.append(
      element('h2', '', '自定义背景队列'),
      element('span', '', '最多启用 12 张 · JPEG / PNG / WebP · 单张不超过 5 MB')
    );
    const list = element('div', 'knowledge-background-list');
    list.appendChild(makeLoadingState('正在加载背景…'));
    const builtinHeading = element('h2', '', '原有背景 · 可暂停、删除与调整');
    const builtinList = element('div', 'knowledge-background-list');
    const queueMessage=element('p','knowledge-background-message');queueMessage.setAttribute('role','status');
    workspace.append(form, builtinHeading, queueMessage, builtinList, heading, list);
    node.appendChild(workspace);

    let previewUrl = '';
    function clearSelection(){
      fileInput.value='';titleInput.value='';focalSelect.value='center';previewImage.onload=null;previewImage.removeAttribute('src');
      uploadAdjust.setSource('');uploadAdjust.reset();uploadAdjust.root.hidden=true;previewImage.hidden=true;previewEmpty.hidden=false;
      if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';upload.disabled=true;cancelSelection.disabled=true;
    }
    cancelSelection.addEventListener('click',()=>{clearSelection();message.classList.remove('is-error');message.textContent=t('已取消图片选择。');});
    controller.signal.addEventListener('abort',()=>{previewImage.onload=null;if(previewUrl)URL.revokeObjectURL(previewUrl);},{once:true});
    fileInput.addEventListener('change', function () {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = '';
      previewImage.onload=null;previewImage.removeAttribute('src');uploadAdjust.setSource('');
      message.classList.remove('is-error');
      message.textContent = '';
      const file = fileInput.files?.[0];
      upload.disabled=true;cancelSelection.disabled=true;
      if (!file) {
        uploadAdjust.root.hidden = true;
        previewImage.hidden = true;
        previewEmpty.hidden = false;
        return;
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
        message.textContent = t('请选择不超过 5 MB 的 JPEG、PNG 或 WebP 图片。');
        message.classList.add('is-error');
        fileInput.value = '';
        uploadAdjust.root.hidden = true;
        previewImage.hidden = true;
        previewEmpty.hidden = false;
        return;
      }
      previewUrl = URL.createObjectURL(file);
      upload.disabled=false;cancelSelection.disabled=false;
      previewImage.src = previewUrl;
      uploadAdjust.setSource(previewUrl);
      uploadAdjust.root.hidden = false;
      previewImage.hidden = true;
      previewEmpty.hidden = true;
      previewImage.onload = function () {
        const dimensions = previewImage.naturalWidth + ' × ' + previewImage.naturalHeight;
        message.textContent = previewImage.naturalWidth < 2560 || previewImage.naturalHeight < 1440
          ? dimensions + t('；放大展示建议使用至少 2560 × 1440 的图片。')
          : dimensions;
      };
      if (!titleInput.value.trim()) titleInput.value = file.name.replace(/\.[^.]+$/, '').slice(0, 80);
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      const file = fileInput.files?.[0];
      if (!file || upload.disabled) return;
      upload.disabled = true;
      cancelSelection.disabled = true;
      message.classList.remove('is-error');
      message.textContent = '正在上传背景…';
      try {
        const uploaded = await repository.uploadBackground(file, {
          title: titleInput.value.trim(),
          focalPosition: focalSelect.value,
        }, { token: currentToken(), signal: controller.signal });
        let displayError = '';
        try { await window.KnowledgeBackgroundDisplay.save(uploaded.id, uploadAdjust.value(), currentToken(), controller.signal); }
        catch (error) { displayError = error.message; }
        if (controller.signal.aborted) return;
        clearSelection();
        message.textContent = displayError ? '背景已上传，但调整设置未保存。请在队列中重试：' + displayError : '背景已加入展示队列。';
        message.classList.toggle('is-error', Boolean(displayError));
        await loadBackgroundList();
        await heroCarouselRefresh?.();
      } catch (error) {
        if (controller.signal.aborted) return;
        message.textContent = error.message || '背景上传失败。';
        message.classList.add('is-error');
      } finally {
        upload.disabled = !fileInput.files?.length;
        cancelSelection.disabled = !fileInput.files?.length;
      }
    });

    async function loadBackgroundList() {
      list.replaceChildren(makeLoadingState('正在加载背景…'));
      try {
        const items = await repository.getAdminBackgrounds({
          token: currentToken(),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const displays=await window.KnowledgeBackgroundDisplay.get(['builtin-1','builtin-2','builtin-3','builtin-4',...items.map(item=>String(item.id))],controller.signal);
        if(controller.signal.aborted)return;
        builtinList.replaceChildren();
        const removed=element('details','knowledge-background-removed'),removedRows=element('div','knowledge-background-list');let removedCount=0;
        for(let i=1;i<=4;i++){
          const key='builtin-'+i,setting=displays.find(d=>d.key===key),state=setting?.state || 'active';
          const row=element('article','knowledge-background-row');row.dataset.backgroundKey=key;row.dataset.backgroundState=state;
          const name=element('strong','','原有背景 '+i),actions=element('div','knowledge-background-row-actions');
          const status=element('p','knowledge-background-row-message');status.setAttribute('role','status');
          const label=element('p','knowledge-note',state==='active'?'已启用':state==='paused'?'已暂停':'已移出轮播');
          const information=element('div','knowledge-background-row-settings');information.append(name,label);
          async function run(operation,notice){
            actions.querySelectorAll('button').forEach(n=>n.disabled=true);status.textContent=t('正在保存…');
            try{await operation();if(controller.signal.aborted)return;const refreshed=await heroCarouselRefresh?.();await loadBackgroundList();queueMessage.textContent=t(notice)+(refreshed===false?' '+t('设置已保存，首页刷新失败，请稍后刷新页面。'):'');queueMessage.classList.remove('is-error');}
            catch(error){if(controller.signal.aborted)return;status.textContent=error.message;actions.querySelectorAll('button').forEach(n=>n.disabled=false);}
          }
          if(state==='removed'){
            row.classList.add('is-removed');removedCount++;
            const restore=button('恢复到轮播','knowledge-route-button');actions.append(restore);
            restore.onclick=()=>run(()=>window.KnowledgeBackgroundDisplay.setState(key,'active',currentToken(),controller.signal),'背景已恢复到轮播。');
            row.append(information,actions,status);removedRows.append(row);continue;
          }
          const edit=window.KnowledgeBackgroundDisplay.editor('assets/knowledge/hero-0'+i+'.webp',setting?.display);
          const save=button('保存调整','knowledge-route-button is-primary'),toggle=button(state==='active'?'暂停轮播':'启用轮播','knowledge-route-button'),remove=button('删除','knowledge-route-button is-danger'),cancel=button('取消','knowledge-route-button');cancel.hidden=true;
          actions.append(save,toggle,remove,cancel);
          save.onclick=()=>run(()=>window.KnowledgeBackgroundDisplay.save(key,edit.value(),currentToken(),controller.signal),'背景调整已保存。');
          toggle.onclick=()=>run(()=>window.KnowledgeBackgroundDisplay.setState(key,state==='active'?'paused':'active',currentToken(),controller.signal),state==='active'?'背景已暂停轮播。':'背景已恢复到轮播。');
          let armed=false;cancel.onclick=()=>{armed=false;cancel.hidden=true;remove.textContent=t('删除');};
          remove.onclick=()=>{if(!armed){armed=true;cancel.hidden=false;remove.textContent=t('确认删除');return;}return run(()=>window.KnowledgeBackgroundDisplay.setState(key,'removed',currentToken(),controller.signal),'背景已移出轮播，可在已移出列表中恢复。');};
          row.append(edit.root,information,actions,status);builtinList.append(row);
        }
        if(removedCount){removed.append(element('summary','',t('已移出的原有背景')+' ('+removedCount+')'),removedRows);builtinList.append(removed);}
        list.replaceChildren();
        if (!items.length) {
          list.appendChild(makeEmptyState('还没有自定义背景。', '上传后会自动加入已启用的背景队列。'));
          return;
        }
        items.forEach(function (background, index) {
          background.display = displays.find(d => d.key === String(background.id))?.display;
          list.appendChild(makeBackgroundRow(background, items, index, loadBackgroundList));
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        builtinList.replaceChildren(makeErrorState(loadBackgroundList));
        list.replaceChildren(makeErrorState(loadBackgroundList));
      }
    }

    function makeBackgroundRow(background, items, index, reload) {
      const row = element('article', 'knowledge-background-row');
      const displayEditor = window.KnowledgeBackgroundDisplay.editor(background.url, background.display || { x: ({ left: 0, center: 50, right: 100 })[background.focalPosition] ?? 50, y: 50, zoom: 1.08 });
      const settings = element('div', 'knowledge-background-row-settings');
      const title = document.createElement('input');
      title.type = 'text';
      title.maxLength = 80;
      title.value = background.title;
      title.setAttribute('aria-label', '背景名称');
      const focal = backgroundFocalSelect(background.focalPosition);
      focal.setAttribute('aria-label', '画面焦点');
      focal.addEventListener('change', function () { displayEditor.setFocal(focal.value); });
      const enabledLabel = element('label', 'knowledge-background-enabled');
      const enabled = document.createElement('input');
      enabled.type = 'checkbox';
      enabled.checked = background.isEnabled;
      enabledLabel.append(enabled, element('span', '', background.isEnabled ? '已启用' : '已暂停'));
      settings.append(title, focal, enabledLabel);

      const actions = element('div', 'knowledge-background-row-actions');
      const save = button('保存', 'knowledge-route-button is-primary');
      const up = button('↑', 'knowledge-route-button');
      up.setAttribute('aria-label', '向前移动');
      up.disabled = index === 0;
      const down = button('↓', 'knowledge-route-button');
      down.setAttribute('aria-label', '向后移动');
      down.disabled = index === items.length - 1;
      const remove = button('删除', 'knowledge-route-button is-danger');
      actions.append(save, up, down, remove);
      const rowMessage = element('p', 'knowledge-background-row-message');
      row.append(displayEditor.root, settings, actions, rowMessage);

      async function run(operation) {
        actions.querySelectorAll('button').forEach(function (control) { control.disabled = true; });
        rowMessage.textContent = '正在保存…';
        try {
          await operation();
          await reload();
          await heroCarouselRefresh?.();
        } catch (error) {
          rowMessage.textContent = error.message || '操作失败。';
          actions.querySelectorAll('button').forEach(function (control) { control.disabled = false; });
        }
      }

      save.addEventListener('click', function () {
        run(async function () {
          await repository.updateBackground(background.id, {
            title: title.value.trim(),
            focalPosition: focal.value,
            isEnabled: enabled.checked,
            sortOrder: background.sortOrder,
          }, { token: currentToken() });
          await window.KnowledgeBackgroundDisplay.save(background.id, displayEditor.value(), currentToken(), controller.signal);
        });
      });
      up.addEventListener('click', function () {
        const other = items[index - 1];
        run(function () {
          return Promise.all([
            repository.updateBackground(background.id, { sortOrder: other.sortOrder }, { token: currentToken() }),
            repository.updateBackground(other.id, { sortOrder: background.sortOrder }, { token: currentToken() }),
          ]);
        });
      });
      down.addEventListener('click', function () {
        const other = items[index + 1];
        run(function () {
          return Promise.all([
            repository.updateBackground(background.id, { sortOrder: other.sortOrder }, { token: currentToken() }),
            repository.updateBackground(other.id, { sortOrder: background.sortOrder }, { token: currentToken() }),
          ]);
        });
      });
      let armed = false;
      remove.addEventListener('click', function () {
        if (!armed) {
          armed = true;
          remove.textContent = '确认删除';
          return;
        }
        run(function () {
          return repository.deleteBackground(background.id, { token: currentToken() });
        });
      });
      return row;
    }

    await loadBackgroundList();
  }

  function backgroundFocalSelect(value) {
    const select = document.createElement('select');
    [
      ['left', '左侧'],
      ['center', '居中'],
      ['right', '右侧'],
    ].forEach(function (entry) {
      const option = document.createElement('option');
      option.value = entry[0];
      option.textContent = entry[1];
      select.appendChild(option);
    });
    select.value = value || 'center';
    return select;
  }

  function localDateTimeValue(date) {
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
  }

  function invitationStatus(status) {
    return t({ active: '有效', used: '已使用', expired: '已过期', revoked: '已作废' }[status] || status);
  }

  async function renderAdminPosts(route, initialFilters, controller) {
    if (!isAuthor()) return navigate('home', {}, { replace: true });
    const isDrafts = route === 'drafts';
    const filters = Object.assign({
      q: '',
      status: isDrafts ? 'draft' : '',
      sort: 'updated',
      page: 1,
    }, initialFilters || {});
    if (isDrafts) filters.status = 'draft';

    const node = showRouteShell(
      'AUTHOR',
      isDrafts ? '草稿箱' : '文章管理',
      isDrafts
        ? '继续编辑、发布或删除尚未公开的文章。'
        : '集中管理草稿、已发布、已归档和已删除文章。'
    );
    const header = node.querySelector('.knowledge-route-header');
    const headerActions = element('div', 'knowledge-route-actions');
    const createButton = button('新建文章', 'knowledge-route-button is-primary');
    createButton.addEventListener('click', function () {
      navigate('writer', { returnRoute: route });
    });
    headerActions.appendChild(createButton);
    header.appendChild(headerActions);

    const controls = element('div', 'knowledge-admin-controls');
    const keyword = element('input');
    keyword.type = 'search';
    keyword.placeholder = t('搜索标题或正文');
    keyword.value = filters.q || '';
    controls.appendChild(keyword);
    let statusControl = null;
    if (!isDrafts) {
      statusControl = selectControl('全部状态', [
        { label: '草稿', value: 'draft' },
        { label: '已发布', value: 'published' },
        { label: '已归档', value: 'archived' },
        { label: '已删除', value: 'deleted' },
      ], filters.status);
      controls.appendChild(statusControl);
    }
    const resultSummary = element('div', 'knowledge-result-summary');
    const results = element('div', 'knowledge-admin-list');
    const pagination = element('nav', 'knowledge-pagination');
    results.appendChild(makeLoadingState('正在加载文章…'));
    node.append(controls, resultSummary, results, pagination);

    function nextFilters(page) {
      return {
        q: keyword.value.trim(),
        status: isDrafts ? 'draft' : (statusControl?.value || ''),
        sort: 'updated',
        page: page || 1,
      };
    }

    keyword.addEventListener('input', debounce(function () {
      navigate(route, nextFilters(1), { replace: true });
    }, 380));
    statusControl?.addEventListener('change', function () {
      navigate(route, nextFilters(1));
    });

    try {
      const response = await repository.getAdminPosts({
        page: filters.page,
        pageSize: PAGE_SIZE,
        q: filters.q,
        status: filters.status,
        sort: 'updated',
      }, {
        token: currentToken(),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      results.replaceChildren();
      response.items.forEach(function (post) {
        results.appendChild(makeAdminPostRow(post, route));
      });
      if (!response.items.length) {
        results.appendChild(makeEmptyState(
          isDrafts ? '草稿箱是空的。' : '没有符合条件的文章。',
          isDrafts ? '新建或导入的草稿会显示在这里。' : '请调整搜索词或状态筛选。'
        ));
      }
      resultSummary.textContent = t('当前结果') + ' ' + response.items.length
        + ' / ' + t('总文章') + ' ' + response.pagination.total;
      renderPagination(pagination, response.pagination, function (page) {
        navigate(route, nextFilters(page));
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('Knowledge admin posts request failed:', error.message);
      results.replaceChildren(makeErrorState(function () {
        navigate(route, filters, { replace: true });
      }));
      resultSummary.textContent = '--';
    }
  }

  function makeAdminPostRow(post, returnRoute) {
    const row = element('article', 'knowledge-admin-row');
    const content = element('div', 'knowledge-admin-row-content');
    const titleLine = element('div', 'knowledge-admin-row-title');
    titleLine.append(
      contentElement('h2', '', post.title),
      element('span', 'knowledge-admin-status is-' + post.status, statusLabel(post.status))
    );
    const meta = element('div', 'knowledge-admin-row-meta');
    appendIf(meta, '', typeLabel(post.type));
    appendIf(meta, t('分类：'), post.category);
    appendIf(meta, t('更新：'), formatDate(post.updatedAt, true));
    appendIf(meta, '', post.wordCount + ' ' + t('字'));
    content.append(titleLine, contentElement('p', '', post.summary || t('暂无摘要')), meta);

    const actions = element('div', 'knowledge-admin-row-actions');
    const edit = button(
      post.source === 'legacy-blog' ? '转换并编辑' : '编辑',
      'knowledge-route-button'
    );
    edit.addEventListener('click', function () {
      openPostEditor(post, returnRoute, edit);
    });
    actions.appendChild(edit);
    if (post.status === 'published') {
      const view = button('查看', 'knowledge-route-button');
      view.addEventListener('click', function () {
        navigate('detail', { slug: post.slug });
      });
      const copy = button('复制分享链接', 'knowledge-route-button');
      copy.addEventListener('click', function () {
        copyShareLink(post, copy);
      });
      actions.append(view, copy);
    }
    appendAdminStateActions(actions, post, returnRoute);
    row.append(content, actions);
    return row;
  }

  async function openPostEditor(post, returnRoute, control) {
    if (post.source !== 'legacy-blog') {
      navigate('writer', { postId: post.id, returnRoute });
      return;
    }
    control.disabled = true;
    control.textContent = '正在转换...';
    try {
      const editable = await repository.createEditableLegacyPost(post.legacyId || post.sourceId, {
        token: currentToken(),
      });
      navigate('writer', { postId: editable.id, returnRoute });
    } catch (error) {
      console.error('Legacy post conversion failed:', error.message);
      control.disabled = false;
      control.textContent = '转换失败，重试';
    }
  }

  function statusLabel(status) {
    return t({
      draft: '草稿',
      published: '已发布',
      archived: '已归档',
      deleted: '已删除',
    }[status] || status);
  }

  function appendAdminStateActions(container, post, returnRoute) {
    if (post.status === 'draft' || post.status === 'archived') {
      container.appendChild(adminActionButton('发布', post, 'publish', returnRoute));
    }
    if (post.status === 'published') {
      container.append(
        adminActionButton('撤回', post, 'unpublish', returnRoute),
        adminActionButton('归档', post, 'archive', returnRoute)
      );
    }
    if (post.status === 'deleted') {
      container.appendChild(adminActionButton('恢复', post, 'restore', returnRoute));
      return;
    }
    const remove = button('删除', 'knowledge-route-button is-danger');
    let armed = false;
    let resetTimer = 0;
    remove.addEventListener('click', async function () {
      if (!armed) {
        armed = true;
        remove.textContent = t('确认删除');
        window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(function () {
          armed = false;
          remove.textContent = t('删除');
        }, 5000);
        return;
      }
      window.clearTimeout(resetTimer);
      await runAdminAction(remove, function () {
        return repository.deletePost(post.id, { token: currentToken() });
      }, returnRoute);
    });
    container.appendChild(remove);
  }

  function adminActionButton(label, post, action, returnRoute) {
    const actionButton = button(label, 'knowledge-route-button');
    actionButton.addEventListener('click', function () {
      runAdminAction(actionButton, function () {
        return repository.changePostState(post.id, action, { token: currentToken() });
      }, returnRoute);
    });
    return actionButton;
  }

  async function runAdminAction(control, operation, returnRoute) {
    const original = control.textContent;
    control.disabled = true;
    control.textContent = t('处理中…');
    try {
      await operation();
      navigate(returnRoute, state.routePayload, { replace: true });
    } catch (error) {
      control.disabled = false;
      control.textContent = original;
      const row = control.closest('.knowledge-admin-row');
      let notice = row?.querySelector('.knowledge-admin-row-error');
      if (!notice && row) {
        notice = element('p', 'knowledge-admin-row-error');
        row.appendChild(notice);
      }
      if (notice) notice.textContent = error.message || t('操作失败，请稍后重试。');
    }
  }

  async function renderWriter(details) {
    if (!isAuthor()) return navigate('home', {}, { replace: true });
    const writer = window.KnowledgeWriter;
    homeView.hidden = true;
    routeView.hidden = false;
    routeView.replaceChildren();
    shell.classList.add('knowledge-writing-mode');
    if (!writer || typeof writer.render !== 'function') {
      shell.classList.remove('knowledge-writing-mode');
      const node = showRouteShell('AUTHOR', '写文章', '编辑器模块暂时无法加载。');
      node.appendChild(makeErrorState(function () {
        navigate('writer', details, { replace: true });
      }));
      return;
    }
    await writer.render(routeView, {
      postId: details.postId || null,
      onBack: function () {
        navigate(details.returnRoute || 'home', {});
      },
    });
  }

  function renderArticleMover() {
    if (!isAdmin()) return navigate('home', {}, { replace: true });
    const mover = window.KnowledgeArticleMover;
    const node = showRouteShell(
      'AUTHOR TOOL',
      '文章搬家',
      '复制公开的牛客题解与知乎文章，检查后导入为知识站草稿。'
    );
    if (!mover || typeof mover.render !== 'function') {
      node.appendChild(makeEmptyState('文章搬家暂时不可用', '页面模块未能正确加载。'));
      return;
    }
    mover.render(node);
  }

  async function renderDetail(slug, controller) {
    homeView.hidden = true;
    routeView.hidden = false;
    const loadingLayout = element('div', 'knowledge-detail-layout');
    const loadingArticle = element('article', 'knowledge-article');
    const loadingHeader = element('header', 'knowledge-detail-header');
    const loadingBody = element('div', 'knowledge-detail-body');
    const loadingAside = element('aside', 'knowledge-detail-aside');
    loadingHeader.appendChild(makeLoadingState('正在加载文章信息…'));
    loadingBody.appendChild(makeLoadingState('正在加载正文…'));
    loadingAside.appendChild(makeLoadingState('正在生成目录…'));
    loadingArticle.append(loadingHeader, loadingBody);
    loadingLayout.append(loadingArticle, loadingAside);
    routeView.replaceChildren(loadingLayout);
    let post;
    try {
      post = await repository.getPostBySlug(slug, { signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 404) {
        const notFound = showRouteShell('404', '文章不存在或尚未发布。', '请检查链接或返回首页。');
        notFound.appendChild(makeBackToTopPanel());
      } else {
        const failed = showRouteShell('ERROR', '内容暂时无法加载。', '文章请求失败，请稍后重试。');
        failed.appendChild(makeErrorState(function () {
          repository.getPostBySlug(slug, { refresh: true }).catch(function () {});
          navigate('detail', { slug }, { replace: true });
        }));
      }
      return;
    }
    if (controller.signal.aborted) return;

    routeView.replaceChildren();
    const layout = element('div', 'knowledge-detail-layout');
    window.KnowledgePageMetadata?.update('detail', post);
    const main = element('article', 'knowledge-article');
    const header = element('header', 'knowledge-detail-header');
    const badges = element('div', 'knowledge-card-tags');
    badges.appendChild(element('span', 'knowledge-type-badge', typeLabel(post.type)));
    if (post.isPinned) badges.appendChild(element('span', 'knowledge-state-badge', '置顶'));
    if (post.isFeatured) badges.appendChild(element('span', 'knowledge-state-badge', '精选'));
    const tags = element('div', 'knowledge-card-tags');
    appendTags(tags, post.tags);
    const meta = element('div', 'knowledge-detail-meta');
    if (window.KnowledgeUserProfile) meta.appendChild(window.KnowledgeUserProfile.identity(post.authorUserId, post.author || 'Lee Ethan'));
    else appendIf(meta, t('作者：'), post.author || 'Lee Ethan');
    appendIf(meta, t('发布：'), formatDate(post.publishedAt));
    appendIf(meta, t('更新：'), formatDate(post.updatedAt));
    appendIf(meta, t('分类：'), post.category);
    appendIf(meta, '', post.readingTimeMinutes + ' ' + t('分钟'));
    appendIf(meta, '', post.wordCount + ' ' + t('字'));
    header.append(badges, contentElement('h1', '', post.title), contentElement('p', '', post.summary), tags, meta);
    const sourceUrl = safeExternalUrl(post.sourceUrl);
    if (sourceUrl) {
      const sourceLink = element('a', 'knowledge-source-link', '查看来源');
      sourceLink.href = sourceUrl;
      sourceLink.target = '_blank';
      sourceLink.rel = 'noopener noreferrer';
      header.appendChild(sourceLink);
    }
    header.appendChild(makeShareLink(post));
    if (canEditPost(post)) {
      const authorActions = element('div', 'knowledge-detail-author-actions');
      const edit = button(
        post.source === 'legacy-blog' ? '转换并编辑' : '编辑文章',
        'knowledge-route-button'
      );
      edit.addEventListener('click', function () {
        openPostEditor(post, 'detail', edit);
      });
      authorActions.appendChild(edit);
      header.appendChild(authorActions);
    }
    main.appendChild(header);
    const detailCover = detailCoverNode(post);
    if (detailCover) main.appendChild(detailCover);
    if (post.type === 'solution') main.appendChild(makeSolutionInfo(post));
    const body = element('div', 'knowledge-detail-body');
    let renderedHeadings = [];
    let detailAside = null;
    const originalContent = post.articleLayout?.mode === 'free' ? post.htmlFallbackText || '这篇文章以 HTML 视觉内容展示。' : post.originalContent || post.content || post.contentMarkdown;
    if (originalContent.trim()) {
      let rendered;
      if (post.articleLayout?.mode === 'free') {
        body.classList.add('is-html-fallback');
        body.textContent = post.htmlFallbackText || '这篇文章主要以 HTML 视觉内容展示，可使用上方自定义页面阅读。';
        rendered = { headings: [] };
      } else {
        rendered = post.contentFormat === 'html' && markdown.renderHtml
          ? markdown.renderHtml(originalContent, body)
          : markdown.render(post.contentMarkdown || originalContent, body);
      }
      renderedHeadings = rendered.headings;
      main.appendChild(body);
      const aside = element('aside', 'knowledge-detail-aside');
      aside.append(makeToc(rendered.headings), makeBackToTopPanel());
      detailAside = aside;
      layout.append(main, aside);
    } else {
      body.appendChild(makeEmptyState('正文暂时为空。', '作者尚未补充正文。'));
      main.appendChild(body);
      layout.append(main, makeBackToTopPanel());
    }
    const navigation = element('nav', 'knowledge-detail-navigation');
    navigation.appendChild(makeLoadingState('正在加载相邻文章…'));
    main.appendChild(navigation);
    const related = element('section', 'knowledge-related-section');
    related.append(element('h2', '', '相关文章'), makeLoadingState('正在加载相关文章…'));
    main.appendChild(related);
    const comments = element('section', 'knowledge-comments');
    main.appendChild(comments);
    routeView.appendChild(layout);
    if (['custom', 'free'].includes(post.articleLayout?.mode)) {
      await window.KnowledgeFeatures.ensure('articleLayout').then(async function () {
        if (controller.signal.aborted) return;
        const custom = element('section', 'article-layout-live');
        const tools = element('div', 'article-layout-live-tools');
        const standalone = post.articleLayout.mode === 'free';
        const stage = element('div');
        const restore = button('默认排版阅读', 'knowledge-route-button');
        const stop = button('关闭 JS 效果', 'knowledge-route-button');
        const edit = canEditPost(post) ? button('编辑本篇页面', 'knowledge-route-button') : null;
        if (edit) { edit.onclick = () => openPostEditor(post, 'detail', edit); tools.append(edit); }
        tools.append(restore, stop);
        if (standalone) {
          const back = button('返回博客', 'knowledge-route-button');
          back.onclick = () => navigate('home');
          tools.prepend(back);
          const menu = element('details', 'article-layout-floating-tools');
          const toggle = element('summary', '', '···');
          toggle.setAttribute('aria-label', state.language === 'zh' ? '文章工具' : 'Article tools');
          toggle.title = toggle.getAttribute('aria-label');
          menu.append(toggle, tools); custom.append(menu, stage);
          menu.addEventListener('keydown', event => { if (event.key === 'Escape') { menu.open = false; toggle.focus(); } });
        } else custom.append(tools, stage);
        // The iframe must be connected to load; keep its full-size viewport
        // invisible under the entry panels until its scripts and first paint finish.
        custom.style.cssText = 'position:absolute;visibility:hidden;width:100%';
        main.prepend(custom);
        let cleanup;
        try { cleanup = await window.KnowledgeArticleLayout.mount(stage, { design: post.articleLayout, post, signal: controller.signal, standalone, waitUntilReady: true }); }
        catch (error) { custom.remove(); throw error; }
        if (controller.signal.aborted) { cleanup(); custom.remove(); return; }
        const native = [header, detailCover, body, ...main.querySelectorAll('.knowledge-solution-info'), ...layout.querySelectorAll(':scope > aside, :scope > .knowledge-back-top')].filter(Boolean);
        native.forEach(n => n.hidden = true);
        layout.classList.add('is-custom-article'); custom.removeAttribute('style');
        const leaveStandalone = () => { shell.classList.remove('has-standalone-article'); layout.classList.remove('is-standalone-article'); };
        if (standalone) { shell.classList.add('has-standalone-article'); layout.classList.add('is-standalone-article'); controller.signal.addEventListener('abort', leaveStandalone, {once:true}); }
        restore.onclick = () => {
          restore.disabled = true;
          const update = () => { cleanup(); leaveStandalone(); controller.signal.removeEventListener('abort', leaveStandalone); custom.remove(); native.forEach(n => n.hidden = false); layout.classList.remove('is-custom-article'); shell.scrollTop = 0; };
          if (standalone && window.siteEntryLoader?.transition) return runEntryRouteTransition(update);
          update();
        };
        stop.onclick = async () => { stop.disabled = true; cleanup(); try { cleanup = await window.KnowledgeArticleLayout.mount(stage, {design: post.articleLayout, post, signal: controller.signal, scripts: false, standalone}); if (controller.signal.aborted) return; stop.textContent = 'JS 效果已关闭'; } catch { if (!controller.signal.aborted) restore.click(); } };
      }).catch(function () { /* Invalid or unavailable designs retain native article reading. */ });
    }
    window.requestAnimationFrame(function () { if (!controller.signal.aborted) restoreArticleHash(); });
    // Personal reading tools are optional and must never delay article content.
    window.KnowledgeFeatures?.ensure('reading').then(function () {
      if (controller.signal.aborted) return;
      state.readingCleanup = window.KnowledgeReading.mountDetail({ post, body, header, shell, navigate,
        user: currentUser(), language: state.language, signal: controller.signal });
    }).catch(function () { /* Reading tools can be retried from the Reading page. */ });
    if (detailAside) setupSectionObserver(renderedHeadings, detailAside);
    whenNearViewport(navigation, function () { return loadDetailExtras(post, navigation, related, controller); }, controller);
    comments.append(element('h2', 'knowledge-comments-title', '评论'), element('p', 'knowledge-note', '接近文末时加载评论。'));
    whenNearViewport(comments, function () {
      if (commentsModule && typeof commentsModule.render === 'function') {
        return commentsModule.render(comments, {
        post,
        repository,
        signal: controller.signal,
        translate: t,
        getUser: currentUser,
        getToken: currentToken,
        getLanguage: function () { return state.language; },
        });
      } else {
        comments.replaceChildren(makeEmptyState('评论暂时无法加载。', '评论模块未能正确加载。'));
      }
    }, controller);
  }

  function makeSolutionInfo(post) {
    const solution = post.solution || {};
    const section = element('section', 'knowledge-solution-info');
    section.appendChild(element('h2', '', '题目信息'));
    const details = element('dl');
    [
      ['OJ 平台', solution.platform],
      ['题号', solution.problemId],
      ['题目名称', solution.problemTitle],
      ['难度', solution.difficulty],
      ['使用语言', solution.language],
      ['时间复杂度', solution.timeComplexity],
      ['空间复杂度', solution.spaceComplexity],
      ['是否 AC', solution.accepted === true ? t('已通过') : (solution.accepted === false ? t('未通过') : '')],
    ].forEach(function (entry) {
      if (entry[1] === '' || entry[1] === null || entry[1] === undefined) return;
      const item = element('div');
      item.append(element('dt', '', entry[0]), contentElement('dd', '', entry[1]));
      details.appendChild(item);
    });
    section.appendChild(details);
    const algorithms = element('div', 'knowledge-card-tags');
    appendTags(algorithms, solution.algorithms);
    if (algorithms.childElementCount) section.appendChild(algorithms);
    const problemUrl = safeExternalUrl(solution.problemUrl);
    if (problemUrl) {
      const link = element('a', 'knowledge-problem-link', '查看原题');
      link.href = problemUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      section.appendChild(link);
    }
    return section;
  }

  function shareUrl(post) {
    const url = new URL(window.location.origin + window.location.pathname);
    url.searchParams.set('knowledge', 'post');
    url.searchParams.set('slug', post.slug);
    return url.toString();
  }

  function makeShareLink(post) {
    const share = element('div', 'knowledge-share-link');
    const label = element('span', '', '分享链接');
    const input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.value = shareUrl(post);
    input.setAttribute('aria-label', t('分享链接'));
    const copy = button('复制链接', 'knowledge-route-button');
    const status = element('span', 'knowledge-share-status');
    status.setAttribute('aria-live', 'polite');
    copy.addEventListener('click', function () {
      copyShareLink(post, copy, status, input);
    });
    share.append(label, input, copy, status);
    return share;
  }

  async function copyShareLink(post, control, status, input) {
    const value = shareUrl(post);
    try {
      await navigator.clipboard.writeText(value);
      if (status) status.textContent = t('已复制');
      control.textContent = t('已复制');
    } catch (error) {
      if (input) {
        input.focus();
        input.select();
      }
      if (status) status.textContent = t('请手动复制链接');
      control.textContent = t('请手动复制');
    }
    window.setTimeout(function () {
      control.textContent = t(input ? '复制链接' : '复制分享链接');
      if (status) status.textContent = '';
    }, 1800);
  }

  function makeToc(headings) {
    const toc = element('details', 'knowledge-toc');
    toc.open = window.innerWidth > 780;
    toc.appendChild(element('summary', '', '文章目录'));
    const nav = element('nav');
    headings.forEach(function (heading) {
      const item = contentButton(heading.text);
      item.dataset.knowledgeHeading = heading.id;
      item.dataset.level = String(heading.level);
      nav.appendChild(item);
    });
    if (!headings.length) nav.appendChild(element('span', 'knowledge-toc-empty', '本文暂无目录'));
    toc.appendChild(nav);
    return toc;
  }

  function setupSectionObserver(headings, aside) {
    if (!headings.length || !('IntersectionObserver' in window)) return;
    const links = new Map(Array.from(aside.querySelectorAll('[data-knowledge-heading]')).map(function (item) {
      return [item.dataset.knowledgeHeading, item];
    }));
    state.sectionObserver = new IntersectionObserver(function (entries) {
      const visible = entries
        .filter(function (entry) { return entry.isIntersecting; })
        .sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });
      if (!visible.length) return;
      links.forEach(function (item) { item.classList.remove('is-active'); });
      links.get(visible[0].target.id)?.classList.add('is-active');
    }, {
      root: shell,
      rootMargin: '-18% 0px -68% 0px',
      threshold: [0, 1],
    });
    headings.forEach(function (heading) { state.sectionObserver.observe(heading.element); });
  }

  function makeBackToTopPanel() {
    const panel = element('div', 'knowledge-panel');
    const top = button('返回顶部', 'knowledge-route-button');
    top.dataset.knowledgeAction = 'top';
    const back = button('返回首页', 'knowledge-route-button');
    back.dataset.knowledgeRoute = 'home';
    panel.append(top, back);
    return panel;
  }

  function whenNearViewport(target, task, controller) {
    let started = false, observer = null;
    function cleanup() { observer?.disconnect(); controller.signal.removeEventListener('abort', cleanup); }
    function start() {
      if (started || controller.signal.aborted) return;
      started = true; cleanup();
      Promise.resolve().then(function () { if (!controller.signal.aborted) return task(); }).catch(function () {
        if (!controller.signal.aborted) target.replaceChildren(element('p', 'knowledge-note', '附加内容暂时无法加载。'));
      });
    }
    if (controller.signal.aborted) return cleanup;
    if (!('IntersectionObserver' in window)) { start(); return cleanup; }
    observer = new IntersectionObserver(function (entries) {
      if (entries.some(entry => entry.isIntersecting)) start();
    }, { root: shell, rootMargin: '600px 0px', threshold: 0 });
    controller.signal.addEventListener('abort', cleanup, { once: true });
    observer.observe(target);
    return cleanup;
  }

  async function loadDetailExtras(post, navigation, related, controller) {
    const [contextResult, relatedResult] = await Promise.allSettled([
      repository.getPostContext(post, { signal: controller.signal }),
      repository.getRelatedPosts(post, { signal: controller.signal }),
    ]);
    if (controller.signal.aborted) return;
    navigation.replaceChildren();
    if (contextResult.status === 'fulfilled') {
      const context = contextResult.value;
      if (context.previous) {
        const previous = contentButton(t('上一篇') + '\n' + context.previous.title);
        previous.dataset.postSlug = context.previous.slug;
        navigation.appendChild(previous);
      }
      if (context.next) {
        const next = contentButton(t('下一篇') + '\n' + context.next.title);
        next.dataset.postSlug = context.next.slug;
        navigation.appendChild(next);
      }
    }
    if (!navigation.childElementCount) navigation.hidden = true;
    related.querySelectorAll(':scope > :not(h2)').forEach(function (node) { node.remove(); });
    if (relatedResult.status === 'fulfilled' && relatedResult.value.length) {
      const grid = element('div', 'knowledge-related-grid');
      relatedResult.value.forEach(function (item) {
        const card = button('', 'knowledge-related-card');
        card.dataset.postSlug = item.slug;
        card.append(
          element('span', 'knowledge-type-badge', typeLabel(item.type)),
          contentElement('h3', '', item.title)
        );
        grid.appendChild(card);
      });
      related.appendChild(grid);
    } else {
      related.hidden = true;
    }
  }

  function debounce(callback, delay) {
    let timer = 0;
    return function () {
      window.clearTimeout(timer);
      const args = arguments;
      timer = window.setTimeout(function () { callback.apply(null, args); }, delay);
    };
  }

  function routePayloadFromTarget(target) {
    const routeType = {
      articles: 'article',
      solutions: 'solution',
      notes: 'note',
      projects: 'project',
    }[target.dataset.knowledgeRoute] || '';
    return {
      q: target.dataset.keyword || '',
      type: target.dataset.contentType || routeType,
      category: target.dataset.category || '',
      tag: target.dataset.tag || '',
      sort: 'latest',
      featured: '',
      pinned: '',
      page: 1,
      archive: target.dataset.archive || '',
      channel: target.dataset.channel || '',
    };
  }

  function handleSearchSubmit(form) {
    const input = form.elements.keyword;
    navigate('all', {
      q: input ? input.value.trim() : '',
      page: 1,
      sort: 'latest',
    });
  }

  shell.addEventListener('click', function (event) {
    if (event.target.closest('a[href]')) return;
    const postTarget = event.target.closest('[data-post-slug]');
    const routeTarget = event.target.closest('[data-knowledge-route]');
    const actionTarget = event.target.closest('[data-knowledge-action]');
    const headingTarget = event.target.closest('[data-knowledge-heading]');
    const viewModeTarget = event.target.closest('[data-view-mode]');
    const latestSortTarget = event.target.closest('[data-home-latest-sort]');
    const latestTypeTarget = event.target.closest('[data-home-latest-type]');
    if (latestSortTarget && !latestSortTarget.disabled) {
      state.homeLatestSort = latestSortTarget.dataset.homeLatestSort || 'latest';
      reloadHomeLatest();
      return;
    }
    if (latestTypeTarget && !latestTypeTarget.disabled) {
      state.homeLatestType = latestTypeTarget.dataset.homeLatestType || '';
      reloadHomeLatest();
      return;
    }
    if (postTarget && !postTarget.disabled) {
      navigate('detail', { slug: postTarget.dataset.postSlug });
      return;
    }
    if (routeTarget && !routeTarget.disabled) {
      const targetRoute = routeTarget.dataset.knowledgeRoute;
      navigate(
        ['articles', 'solutions', 'notes', 'projects', 'search'].includes(targetRoute) ? 'all' : targetRoute,
        routePayloadFromTarget(routeTarget)
      );
      return;
    }
    if (headingTarget) {
      document.getElementById(headingTarget.dataset.knowledgeHeading)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const url = new URL(window.location.href);
      url.hash = headingTarget.dataset.knowledgeHeading;
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      return;
    }
    if (viewModeTarget) {
      setViewMode(viewModeTarget.dataset.viewMode);
      return;
    }
    if (actionTarget?.dataset.knowledgeAction === 'top') {
      shell.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (actionTarget?.dataset.knowledgeAction === 'desktop') {
      const user = currentUser();
      if (user && window.authUi) {
        if (window.siteEntryLoader) {
          window.siteEntryLoader.play({ force: true, label: 'MY OS' });
        }
        window.authUi.showDesktop(user);
      }
    }
  });

  shell.addEventListener('keydown', function (event) {
    const target = event.target.closest('[data-post-slug][role="button"]');
    if (target && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      navigate('detail', { slug: target.dataset.postSlug });
    }
  });

  document.getElementById('knowledgeSideSearch').addEventListener('submit', function (event) {
    event.preventDefault();
    handleSearchSubmit(event.currentTarget);
  });
  document.getElementById('knowledgeLoadMore').addEventListener('click', loadMoreLatest);
  menuToggle.addEventListener('click', function () {
    setNavOpen(!navLinks.classList.contains('is-open'));
  });
  themeButton.addEventListener('click', cycleTheme);
  languageOptions.forEach(function (option) {
    option.addEventListener('click', function () {
      const menu = option.closest('[data-knowledge-nav-menu]');
      if (menu) setNavMenuOpen(menu, false);
      setLanguage(option.dataset.knowledgeLanguage);
    });
  });
  if (accountSummary) {
    accountSummary.addEventListener('click', function (event) {
      const user = currentUser();
      if (!user || user.role !== 'guest') return;
      event.preventDefault();
      accountMenu.removeAttribute('open');
      if (window.authUi && typeof window.authUi.showElegantLogin === 'function') {
        window.authUi.showElegantLogin('');
      }
    });
  }

  async function waitForInitialViewImages() {
    await new Promise(function (resolve) {
      window.requestAnimationFrame(resolve);
    });
    const activeView = state.route === 'home' ? homeView : routeView;
    const images = Array.from(activeView.querySelectorAll('img')).filter(function (image) {
      const bounds = image.getBoundingClientRect();
      return bounds.bottom >= 0 && bounds.top <= window.innerHeight * 1.25;
    });
    await Promise.allSettled(images.map(function (image) {
      if (image.complete) {
        return typeof image.decode === 'function' ? image.decode().catch(function () {}) : Promise.resolve();
      }
      return new Promise(function (resolve) {
        image.addEventListener('load', resolve, { once: true });
        image.addEventListener('error', resolve, { once: true });
      });
    }));
  }
  let quickSearchLoading = false;
  async function openQuickSearch() {
    if (quickSearchLoading || !document.body.classList.contains('auth-elegant') || shell.classList.contains('knowledge-writing-mode')) return;
    if (shell.querySelector('dialog[open]:not(.knowledge-quick-search)')) return;
    const requestedRoute = state.route;
    quickSearchLoading = true;
    closeNavigation();
    try {
      await window.KnowledgeFeatures.ensure('quickSearch');
      if (!document.body.classList.contains('auth-elegant') || state.route !== requestedRoute || shell.classList.contains('knowledge-writing-mode')) return;
      window.KnowledgeQuickSearch.open({ shell, repository, navigate, user: currentUser(), language: state.language, isAuthor: isAuthor(),
        returnFocus: window.innerWidth <= 1040 ? menuToggle : document.getElementById('knowledgeQuickSearchButton') });
    } catch {
      navigate('all');
    } finally { quickSearchLoading = false; }
  }
  shell.querySelectorAll('[data-quick-search-trigger]').forEach(control => control.addEventListener('click', openQuickSearch));
  window.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.isComposing || shell.classList.contains('knowledge-writing-mode')) return;
    const typing = event.target.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]');
    if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') || (!typing && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === '/')) {
      if (!document.body.classList.contains('auth-elegant')) return;
      event.preventDefault(); void openQuickSearch();
    }
  });

  if (guestAuth) {
    guestAuth.addEventListener('click', function (event) {
      const target = event.target.closest('[data-auth-mode]');
      if (!target || !window.authUi || typeof window.authUi.showElegantLogin !== 'function') return;
      window.authUi.showElegantLogin('', target.dataset.authMode);
    });
  }
  logoutButton.addEventListener('click', function () {
    closeNavigation();
    if (window.authUi && window.authUi.logoutToLogin) window.authUi.logoutToLogin('');
  });
  window.addEventListener('resize', function () {
    closeNavMenus();
    if (window.innerWidth > 1040) setNavOpen(false);
  });
  shell.addEventListener('scroll', function () {
    updateHeaderReadability();
  }, { passive: true });
  window.addEventListener('popstate', function () {
    const parsed = routeFromUrl();
    navigate(parsed.route, parsed.payload, { fromHistory: true });
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) scheduleEmptyHomeRecovery();
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) scheduleEmptyHomeRecovery();
  });

  configureNavigationLinks();
  setupNavigationMenus();
  translateStaticTree();
  updateLanguageOptions();
  applyTheme();
  setupHeroCarousel();
  refreshIdentity();
  updateHeaderReadability();
  const initialRoute = routeFromUrl();
  state.route = initialRoute.route;
  state.routePayload = initialRoute.payload;
  updateActiveNav(state.route, state.routePayload);
  const initialRender = renderCurrentRoute({ replace: true })
    .catch(renderHomeFailure)
    .finally(scheduleEmptyHomeRecovery);
  if (window.siteEntryLoader && typeof window.siteEntryLoader.holdUntil === 'function') {
    window.siteEntryLoader.holdUntil(initialRender.then(waitForInitialViewImages));
  }

  window.elegantShell = {
    setTheme: function (theme) {
      if (!['light', 'dark', 'system'].includes(theme)) return;
      state.theme = theme;
      writeStorage(THEME_KEY, theme);
      applyTheme();
    },
    closeNavigation,
    refreshIdentity,
    navigate,
    refresh: function () {
      repository.clearCache();
      return renderCurrentRoute({ replace: true, refresh: true });
    },
  };
}());
