(function () {
  const API_BASE_URL = '';
  const TOKEN_KEY = 'blog_session_token';
  const ACCOUNT_ROLES = new Set(['admin', 'user']);

  class AuthError extends Error {
    constructor(code, message, status) {
      super(message);
      this.name = 'AuthError';
      this.code = code;
      this.status = status || 0;
    }
  }

  function formatAuthError(error, mode) {
    if (error?.code === 'timeout') return 'The request timed out. Please check your connection and try again.';
    if (error?.code === 'invalid_credentials') return 'Invalid username or password.';
    if (error?.code === 'network') return 'Network request failed. Check your connection and try again.';
    const status = Number(error?.status) || 0;
    if (error?.code === 'invalid_response') {
      return 'Unexpected server response' + (status ? ' (HTTP ' + status + ')' : '') + '. Please refresh and try again.';
    }
    if (status >= 500 || error?.code === 'server_error') {
      return 'The account service is temporarily unavailable' + (status ? ' (HTTP ' + status + ')' : '') + '. Please try again later.';
    }
    if (status === 429) return 'Too many attempts. Registration is temporarily locked; please try again later.';
    const messages = {
      '该用户名已存在': 'This username is already in use. Choose another username.',
      '用户名需为 2 至 32 位中文、字母、数字或下划线': 'Username must be 2–32 Chinese characters, letters, numbers or underscores.',
      '密码长度需为 8 至 128 位': 'Password must be 8–128 characters long.',
      '邀请码无效或已失效': 'Invitation code is invalid or expired. Please verify it again.',
      '邀请码已被使用或已经失效': 'Invitation code has been used or expired. Please use another code.',
      '请先输入并验证邀请码': 'Please enter and verify your invitation code first.',
      '邀请码不能为空': 'Invitation code is required.',
      '用户名不能为空': 'Username is required.',
      '密码不能为空': 'Password is required.',
      '请求数据格式错误': 'Invalid registration data. Please refresh and try again.',
    };
    if (Object.prototype.hasOwnProperty.call(messages, error?.message)) return messages[error.message];
    if (mode === 'register' && status === 409) return 'This username is already in use. Choose another username.';
    // Only show validation messages from our structured API errors; never expose
    // arbitrary JavaScript exceptions or internal 5xx details. UI uses textContent.
    if (error?.code === 'api_error' && status >= 400 && status < 500 && typeof error.message === 'string') {
      return error.message.slice(0, 240) + ' (HTTP ' + status + ')';
    }
    return mode === 'invitation' ? 'Invitation verification failed. Please try again.' : 'Unable to complete sign-in or registration. Please refresh and try again.';
  }

  function getSessionStorage() {
    try {
      return window.sessionStorage || null;
    } catch (error) {
      return null;
    }
  }

  function createAuthManager(options) {
    const settings = options || {};
    const fetchImpl = settings.fetch || (window.fetch ? window.fetch.bind(window) : null);
    const storage = Object.prototype.hasOwnProperty.call(settings, 'storage')
      ? settings.storage
      : getSessionStorage();
    const state = {
      user: null,
      token: null,
      expiresAt: null,
      isAuthenticated: false,
      isGuest: false,
      isRestoring: false,
    };

    function readStorage(key) {
      if (!storage) return null;
      try {
        return storage.getItem(key);
      } catch (error) {
        return null;
      }
    }

    function writeStorage(key, value) {
      if (!storage) return;
      try {
        storage.setItem(key, value);
      } catch (error) {
        // Authentication still works for the current page if sessionStorage is unavailable.
      }
    }

    function removeStorage(key) {
      if (!storage) return;
      try {
        storage.removeItem(key);
      } catch (error) {
        // Local logout must continue even when browser storage is unavailable.
      }
    }

    function clearStoredSession() {
      removeStorage(TOKEN_KEY);
    }

    function clearState() {
      state.user = null;
      state.token = null;
      state.expiresAt = null;
      state.isAuthenticated = false;
      state.isGuest = false;
      state.isRestoring = false;
      clearStoredSession();
    }

    function normalizeAccountUser(user) {
      if (!user || typeof user !== 'object') return null;
      if (typeof user.username !== 'string' || !user.username.trim()) return null;
      if (!ACCOUNT_ROLES.has(user.role)) return null;

      return {
        id: user.id,
        username: user.username,
        role: user.role,
      };
    }

    function saveAccountSession(token, user, expiresAt) {
      state.token = token;
      state.user = user;
      state.expiresAt = typeof expiresAt === 'string' ? expiresAt : null;
      state.isAuthenticated = true;
      state.isGuest = false;

      writeStorage(TOKEN_KEY, token);
    }

    async function apiRequest(path, requestOptions) {
      if (!fetchImpl) {
        throw new AuthError('network', '无法连接服务器，请稍后重试');
      }

      const options = requestOptions || {};
      const headers = Object.assign({}, options.headers || {});
      const fetchOptions = {
        method: options.method || 'GET',
        headers,
      };

      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        fetchOptions.body = JSON.stringify(options.body);
      }
      if (options.token) {
        headers.Authorization = 'Bearer ' + options.token;
      }

      const controller = new AbortController();
      const timeout = window.setTimeout(function () { controller.abort(); }, 15000);
      fetchOptions.signal = controller.signal;
      let response;
      try {
        response = await fetchImpl(API_BASE_URL + path, fetchOptions);
      } catch (error) {
        window.clearTimeout(timeout);
        if (controller.signal.aborted) throw new AuthError('timeout', '请求超时，请检查网络后重试');
        throw new AuthError('network', '无法连接服务器，请稍后重试');
      }

      let data;
      try {
        data = await response.json();
      } catch (error) {
        if (controller.signal.aborted) throw new AuthError('timeout', '请求超时，请检查网络后重试');
        throw new AuthError('invalid_response', '服务器返回了无法识别的数据', response.status);
      } finally {
        window.clearTimeout(timeout);
      }

      if (!response.ok || !data || data.success === false) {
        const apiMessage = data && typeof data.message === 'string'
          ? data.message
          : (data && data.error && typeof data.error.message === 'string'
            ? data.error.message
            : '请求失败');
        throw new AuthError('api_error', apiMessage, response.status);
      }

      return data;
    }

    async function login(username, password) {
      const normalizedUsername = typeof username === 'string' ? username.trim() : '';
      if (!normalizedUsername) {
        throw new AuthError('username_required', '用户名不能为空');
      }
      if (!password) {
        throw new AuthError('password_required', '密码不能为空');
      }

      let data;
      try {
        data = await apiRequest('/api/login', {
          method: 'POST',
          body: { username: normalizedUsername, password },
        });
      } catch (error) {
        if (error.code === 'network') throw error;
        if (error.code === 'timeout') throw error;
        if (error.code === 'invalid_response') throw error;
        if (error.status >= 500) {
          throw new AuthError('server_error', '无法连接服务器，请稍后重试', error.status);
        }
        throw new AuthError('invalid_credentials', '用户名或密码错误', error.status);
      }

      const user = normalizeAccountUser(data.user);
      if (!user || typeof data.sessionToken !== 'string' || !data.sessionToken) {
        throw new AuthError('invalid_response', '服务器返回了无法识别的数据');
      }

      saveAccountSession(data.sessionToken, user, data.expiresAt);
      return user;
    }

    async function verifyInvitation(invitationCode) {
      const code = typeof invitationCode === 'string' ? invitationCode.trim() : '';
      if (!code) throw new AuthError('invitation_required', '邀请码不能为空');
      return apiRequest('/api/register/invitation', {
        method: 'POST',
        body: { invitationCode: code },
      });
    }

    async function register(username, password, invitationCode) {
      const normalizedUsername = typeof username === 'string' ? username.trim() : '';
      const code = typeof invitationCode === 'string' ? invitationCode.trim() : '';
      if (!code) throw new AuthError('invitation_required', '请先输入并验证邀请码');
      if (!normalizedUsername) throw new AuthError('username_required', '用户名不能为空');
      if (!password) throw new AuthError('password_required', '密码不能为空');

      const data = await apiRequest('/api/register', {
        method: 'POST',
        body: { username: normalizedUsername, password, invitationCode: code },
      });
      const user = normalizeAccountUser(data.user);
      if (!user || typeof data.sessionToken !== 'string' || !data.sessionToken) {
        throw new AuthError('invalid_response', '服务器返回了无法识别的数据');
      }
      saveAccountSession(data.sessionToken, user, data.expiresAt);
      return user;
    }

    function enterAsGuest() {
      clearStoredSession();
      state.user = { id: null, username: 'Guest', role: 'guest' };
      state.token = null;
      state.expiresAt = null;
      state.isAuthenticated = true;
      state.isGuest = true;
      return state.user;
    }

    function usesSharedSession() {
      return window.location?.origin === 'https://lilinzheng.top';
    }

    function hasStoredToken() {
      const token = readStorage(TOKEN_KEY);
      if (token) return true;
      if (!usesSharedSession()) return false;
      // A hint avoids delaying first paint for guests. Identity always comes from the API.
      return /(?:^|;\s*)__Host-zhen_signed_in=1(?:;|$)/.test(document.cookie);
    }

    async function restoreSession() {
      const token = readStorage(TOKEN_KEY);
      if (!token && !usesSharedSession()) {
        clearState();
        return { success: false, reason: 'no_session' };
      }

      state.isRestoring = true;
      try {
        const data = await apiRequest('/api/me', usesSharedSession()
          ? { method: 'POST', token, headers: { 'X-Zhen-Restore': '1' } }
          : { token });
        const user = normalizeAccountUser(data.user);
        if (!user) {
          throw new AuthError('invalid_response', '服务器返回了无法识别的数据');
        }
        saveAccountSession(data.sessionToken || token, user, data.expiresAt);
        return { success: true, user };
      } catch (error) {
        clearState();
        return {
          success: false,
          reason: error.status === 401 || error.status === 403 ? 'expired' : 'unavailable',
        };
      } finally {
        state.isRestoring = false;
      }
    }

    async function logout() {
      const token = state.token || readStorage(TOKEN_KEY);
      const shouldNotifyServer = Boolean(token && state.user && state.user.role !== 'guest');

      try {
        if (shouldNotifyServer) {
          await apiRequest('/api/logout', { method: 'POST', token });
        }
      } catch (error) {
        if (usesSharedSession()) throw error;
      }
      clearState();
    }

    function getCurrentUser() {
      return state.user;
    }

    function getRole() {
      return state.user ? state.user.role : null;
    }

    return {
      state,
      apiRequest,
      login,
      verifyInvitation,
      register,
      enterAsGuest,
      restoreSession,
      logout,
      hasStoredToken,
      getCurrentUser,
      getRole,
      getCurrentRole: getRole,
      isAdmin: function () { return getRole() === 'admin'; },
      isUser: function () { return getRole() === 'user'; },
      isGuest: function () { return getRole() === 'guest'; },
    };
  }

  function initAuthUi() {
    const elements = {
      loginScreen: document.getElementById('loginScreen'),
      loginForm: document.getElementById('loginForm'),
      username: document.getElementById('loginUsername'),
      password: document.getElementById('loginPassword'),
      loginButton: document.getElementById('loginButton'),
      invitationRow: document.getElementById('registerInvitationRow'),
      invitation: document.getElementById('registerInvitation'),
      verifyButton: document.getElementById('registerVerifyButton'),
      modeSwitch: document.getElementById('loginModeSwitch'),
      guestButton: document.getElementById('guestButton'),
      loginMessage: document.getElementById('loginMessage'),
      elegantShell: document.getElementById('elegantShell'),
      desktopShell: document.getElementById('desktopShell'),
      blogFrame: document.getElementById('blogFrame'),
      startUserName: document.getElementById('startUserName'),
      startUserRole: document.getElementById('startUserRole'),
      logoutButton: document.getElementById('logoutButton'),
    };
    if (!elements.loginForm || !elements.elegantShell || !elements.desktopShell) return;

    const auth = createAuthManager();
    let loginPending = false;
    let authMode = 'login';
    let invitationVerified = false;
    let verificationPending = false;
    window.authState = auth.state;
    window.authManager = auth;

    function setMessage(message, isStatus) {
      elements.loginMessage.textContent = message || '';
      elements.loginMessage.classList.toggle('is-status', Boolean(isStatus));
    }

    function setLoginPending(pending, message) {
      loginPending = pending;
      const credentialsLocked = authMode === 'register' && !invitationVerified;
      elements.username.disabled = pending || credentialsLocked;
      elements.password.disabled = pending || credentialsLocked;
      elements.invitation.disabled = pending || authMode !== 'register';
      elements.verifyButton.disabled = pending
        || verificationPending
        || authMode !== 'register'
        || !elements.invitation.value.trim();
      elements.loginButton.disabled = pending;
      elements.guestButton.disabled = pending;
      elements.modeSwitch.disabled = pending;
      const buttonText = authMode === 'register' ? 'CREATE' : 'SIGN IN';
      elements.loginButton.textContent = pending ? '' : buttonText;
      elements.loginButton.classList.toggle('is-loading', pending);
      const actionLabel = authMode === 'register' ? 'Create account' : 'Sign in';
      elements.loginButton.setAttribute('aria-label', pending ? 'Please wait' : actionLabel);
      setMessage(message || '', pending);
    }

    function setAuthMode(mode) {
      authMode = mode === 'register' ? 'register' : 'login';
      invitationVerified = false;
      verificationPending = false;
      elements.invitationRow.hidden = authMode !== 'register';
      elements.loginScreen.querySelector('.login-panel h1').textContent = authMode === 'register'
        ? 'CREATE ACCOUNT'
        : 'SIGN IN';
      elements.modeSwitch.textContent = authMode === 'register'
        ? 'ALREADY HAVE AN ACCOUNT? SIGN IN'
        : 'NO ACCOUNT? CREATE ONE';
      elements.username.autocomplete = authMode === 'register' ? 'new-username' : 'username';
      elements.password.autocomplete = authMode === 'register' ? 'new-password' : 'current-password';
      elements.username.value = '';
      elements.password.value = '';
      elements.invitation.value = '';
      setLoginPending(false, '');
      (authMode === 'register' ? elements.invitation : elements.username).focus();
    }

    function resetDesktopUi() {
      if (!window.homeDesktop) return;
      window.homeDesktop.closeBlogWindow();
      window.homeDesktop.closeStartMenu();
      window.homeDesktop.selectDesktopIcon(false);
      if (window.chatApp) window.chatApp.closeWindow();
      if (window.aiChat) window.aiChat.closeWindow();
      if (window.contestCenter) window.contestCenter.closeWindow();
    }

    function notifyBlogAuthChanged() {
      const target = elements.blogFrame && elements.blogFrame.contentWindow;
      if (target && target.postMessage) {
        target.postMessage({ type: 'blog-auth-changed' }, '*');
      }
    }

    function updateUserIdentityUI(user) {
      const roleLabel = user.role === 'admin'
        ? 'Administrator'
        : (user.role === 'user' ? '普通用户' : '游客模式');
      elements.startUserName.textContent = user.username;
      elements.startUserRole.textContent = roleLabel;
    }

    function showLoginScreen(message) {
      document.body.classList.remove('auth-pending', 'auth-elegant', 'auth-desktop');
      document.body.classList.add('auth-login');
      elements.desktopShell.setAttribute('aria-hidden', 'true');
      elements.loginScreen.removeAttribute('aria-hidden');
      elements.elegantShell.setAttribute('aria-hidden', 'true');
      elements.password.value = '';
      setAuthMode('login');
      setLoginPending(false, '');
      setMessage(message || '', false);
      elements.username.focus();
      notifyBlogAuthChanged();
      if (window.aiChat) window.aiChat.refreshAccess();
    }

    function showElegantLogin(message, mode) {
      showLoginScreen(message || '');
      if (mode === 'register') setAuthMode('register');
    }

    function showAuthenticatedDestination(user) {
      showElegantVersion(user);
    }

    async function showDesktop(user) {
      try {
        if (window.KnowledgeFeatures) await window.KnowledgeFeatures.ensure('desktop');
      } catch {
        window.alert('系统模块暂时无法加载，请检查网络后重试。');
        return;
      }
      updateUserIdentityUI(user);
      document.body.classList.remove('auth-pending', 'auth-login', 'auth-elegant');
      document.body.classList.add('auth-desktop');
      elements.desktopShell.setAttribute('aria-hidden', 'false');
      elements.loginScreen.setAttribute('aria-hidden', 'true');
      elements.elegantShell.setAttribute('aria-hidden', 'true');
      elements.password.value = '';
      setLoginPending(false, '');
      notifyBlogAuthChanged();
      if (window.aiChat) window.aiChat.refreshAccess();
    }

    function showElegantVersion(user) {
      updateUserIdentityUI(user);
      document.body.classList.remove('auth-pending', 'auth-login', 'auth-desktop');
      document.body.classList.add('auth-elegant');
      elements.desktopShell.setAttribute('aria-hidden', 'true');
      elements.loginScreen.setAttribute('aria-hidden', 'true');
      elements.elegantShell.setAttribute('aria-hidden', 'false');
      elements.password.value = '';
      setLoginPending(false, '');
      if (window.elegantShell
        && typeof window.elegantShell.refreshIdentity === 'function') {
        window.elegantShell.refreshIdentity(user);
      }
      notifyBlogAuthChanged();
      if (window.aiChat) window.aiChat.refreshAccess();
    }

    async function logoutToLogin(message) {
      elements.logoutButton.disabled = true;
      try {
        await auth.logout();
      } catch {
        window.alert('退出登录未完成，请检查网络后重试。');
        return;
      } finally {
        elements.logoutButton.disabled = false;
      }
      resetDesktopUi();
      showLoginScreen(message || '');
    }

    elements.loginForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (loginPending) return;

      const username = elements.username.value.trim();
      const password = elements.password.value;
      if (authMode === 'register' && !invitationVerified) {
        setMessage('Verify your invitation code first.', false);
        elements.invitation.focus();
        return;
      }
      if (!username) {
        setMessage('Username is required.', false);
        elements.username.focus();
        return;
      }
      if (!password) {
        setMessage('Password is required.', false);
        elements.password.focus();
        return;
      }

      setLoginPending(true, '');
      try {
        const user = authMode === 'register'
          ? await auth.register(username, password, elements.invitation.value)
          : await auth.login(username, password);
        showAuthenticatedDestination(user);
      } catch (error) {
        if (authMode === 'register' && error?.code === 'api_error' && /^邀请码/.test(error.message || '')) {
          invitationVerified = false;
          elements.verifyButton.textContent = 'VERIFY';
        }
        setLoginPending(false, '');
        setMessage(formatAuthError(error, authMode), false);
      }
    });

    elements.modeSwitch.addEventListener('click', function () {
      if (loginPending) return;
      setAuthMode(authMode === 'login' ? 'register' : 'login');
    });

    elements.invitation.addEventListener('input', function () {
      invitationVerified = false;
      setLoginPending(false, '');
    });

    elements.verifyButton.addEventListener('click', async function () {
      if (loginPending || verificationPending || authMode !== 'register') return;
      const code = elements.invitation.value.trim();
      if (!code) {
        setMessage('Invitation code is required.', false);
        return;
      }
      verificationPending = true;
      elements.verifyButton.disabled = true;
      elements.verifyButton.textContent = 'WAIT';
      setMessage('Verifying invitation code...', true);
      try {
        await auth.verifyInvitation(code);
        invitationVerified = true;
        setMessage('Code verified. Choose a username and password.', true);
        elements.username.disabled = false;
        elements.password.disabled = false;
        elements.username.focus();
      } catch (error) {
        invitationVerified = false;
        setMessage(formatAuthError(error, 'invitation'), false);
      } finally {
        verificationPending = false;
        elements.verifyButton.textContent = invitationVerified ? 'VERIFIED' : 'VERIFY';
        elements.verifyButton.disabled = invitationVerified || !elements.invitation.value.trim();
      }
    });

    elements.guestButton.addEventListener('click', function () {
      if (loginPending) return;
      showAuthenticatedDestination(auth.enterAsGuest());
    });

    elements.logoutButton.addEventListener('click', async function () {
      await logoutToLogin('');
    });

    (async function restoreOnStartup() {
      const hadToken = auth.hasStoredToken();
      if (!hadToken) {
        showElegantVersion(auth.enterAsGuest());
        return;
      }

      setLoginPending(true, '正在验证登录状态...');
      const result = await auth.restoreSession();
      if (result.success) {
        showElegantVersion(result.user);
      } else {
        showElegantVersion(auth.enterAsGuest());
      }
    }());

    window.authUi = {
      showLoginScreen,
      showDesktop,
      showElegantVersion,
      showElegantLogin,
      updateUserIdentityUI,
      logoutToLogin,
    };
  }

  window.BlogAuth = {
    API_BASE_URL,
    TOKEN_KEY,
    AuthError,
    formatAuthError,
    createAuthManager,
    initAuthUi,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAuthUi, { once: true });
  } else {
    initAuthUi();
  }
}());
