/* ============================================
   AUTH.JS — Netlify Identity
   ============================================ */

(function () {
  'use strict';

  // Pages that do NOT require authentication
  var PUBLIC_PATHS = ['/', '/index.html', '/login.html', '/agreement.html', '/enroll/', '/enroll/index.html', '/welcome/', '/welcome/index.html', '/pay-it-forward/', '/pay-it-forward/index.html', '/coaching/', '/coaching/index.html', '/route/', '/route/index.html'];

  function isPublicPath(pathname) {
    // Exact match against allowlist
    for (var i = 0; i < PUBLIC_PATHS.length; i++) {
      if (pathname === PUBLIC_PATHS[i]) return true;
    }
    // Prefix match for /enroll/ and /welcome/ subdirectories
    if (pathname.indexOf('/enroll/') === 0) return true;
    if (pathname.indexOf('/welcome/') === 0) return true;
    if (pathname.indexOf('/pay-it-forward/') === 0) return true;
    if (pathname.indexOf('/coaching/') === 0) return true;
    if (pathname.indexOf('/route/') === 0) return true;
    return false;
  }

  // Check if user has accepted the financial education disclaimer
  function hasAcceptedDisclaimer() {
    if (typeof netlifyIdentity === 'undefined') return false;
    var user = netlifyIdentity.currentUser();
    if (!user) return false;
    return !!(user.user_metadata && user.user_metadata.disclaimer_accepted_at);
  }

  // Check if user is authenticated via Netlify Identity
  function isAuthenticated() {
    if (typeof netlifyIdentity !== 'undefined') {
      return !!netlifyIdentity.currentUser();
    }
    return false;
  }

  // Get display name from Netlify Identity user
  function getDisplayName() {
    if (typeof netlifyIdentity !== 'undefined') {
      var user = netlifyIdentity.currentUser();
      if (user) {
        return (user.user_metadata && user.user_metadata.full_name) || user.email;
      }
    }
    return 'Member';
  }

  // Handle invite token in URL (from Netlify Identity email invite links)
  // Tokens appear as ?invite_token=... or #invite_token=...
  function getInviteToken() {
    var search = window.location.search;
    var hash = window.location.hash;

    var match = search.match(/[?&]invite_token=([^&]+)/);
    if (match) return match[1];

    match = hash.match(/invite_token=([^&]+)/);
    if (match) return match[1];

    return null;
  }

  // Where to go after login: the page the member asked for, if it is on this site
  function getNextPath() {
    var match = window.location.search.match(/[?&]next=([^&]+)/);
    if (!match) return null;
    var next;
    try { next = decodeURIComponent(match[1]); } catch (e) { return null; }
    if (next.charAt(0) !== '/' || next.charAt(1) === '/' || next.indexOf('\\') !== -1) return null;
    if (next.indexOf('/login') === 0) return null;
    return next;
  }

  // Refresh the login token so the server-side lock (nf_jwt cookie) stays valid
  function refreshToken(user, force) {
    if (!user || typeof user.jwt !== 'function') return Promise.resolve(null);
    return user.jwt(!!force).catch(function () { return null; });
  }

  // Initialize auth — handles invite tokens, gates protected pages
  function initAuth() {
    var pathname = window.location.pathname;
    // Capture token NOW — the widget strips it from the URL hash during auto-init
    var inviteToken = getInviteToken();

    if (typeof netlifyIdentity === 'undefined') {
      // Widget not loaded — redirect protected pages to be safe
      if (!isPublicPath(pathname)) {
        window.location.href = '/login.html';
      }
      return;
    }

    if (inviteToken) {
      console.log('[Auth] Invite token detected on ' + pathname);
    }

    // Do NOT call netlifyIdentity.init() — the widget script tag auto-inits when loaded.
    // Calling init() again injects a second iframe and double-fires all events,
    // causing the overlay iframe to block the page with display:block !important.

    var gateDone = false;
    function runGate() {
      if (gateDone) return;
      gateDone = true;
      if (isPublicPath(pathname)) return;
      // Small delay to allow session to fully restore from localStorage
      // before making redirect decisions. Prevents race condition loop.
      setTimeout(function () {
        var currentUser = netlifyIdentity.currentUser();
        if (!currentUser) {
          window.location.href = '/login.html?next=' + encodeURIComponent(pathname + window.location.search);
        } else if (!hasAcceptedDisclaimer() && pathname !== '/agreement.html') {
          window.location.href = '/agreement.html';
        } else {
          refreshToken(currentUser, false);
          renderUserInfo();
        }
      }, 300);
    }

    // The widget can finish starting before this script listens for 'init',
    // so the gate never ran. Run it on 'init', or after a short wait if
    // 'init' already happened.
    if (!inviteToken) {
      setTimeout(runGate, 1000);
    }

    netlifyIdentity.on('init', function (user) {
      if (inviteToken) {
        // Widget has processed and stripped the token from the URL.
        // Small delay lets the widget iframe finish rendering before open().
        console.log('[Auth] init fired on ' + pathname + ' — invite token present, opening signup modal');
        setTimeout(function () {
          console.log('[Auth] netlifyIdentity.open("signup") called');
          netlifyIdentity.open('signup');
        }, 150);
        return;
      }

      // No invite token — handle page gating
      runGate();
    });

    netlifyIdentity.on('login', function (user) {
      netlifyIdentity.close();
      if (hasAcceptedDisclaimer()) {
        var next = getNextPath() || '/dashboard.html';
        refreshToken(user, true).then(function () {
          window.location.href = next;
        });
      } else {
        window.location.href = '/agreement.html';
      }
    });

    netlifyIdentity.on('logout', function () {
      window.location.href = '/login.html';
    });

  }

  // Render user name in nav (dashboard, lesson pages)
  function renderUserInfo() {
    var userEl = document.getElementById('user-display');
    if (userEl) {
      userEl.textContent = getDisplayName();
    }
    var nameEl = document.getElementById('dash-user-name');
    if (nameEl) {
      var name = getDisplayName();
      // Only show first name if full_name is available, otherwise show nothing extra
      if (name && name !== 'Member') {
        nameEl.textContent = ', ' + name.split(' ')[0];
      }
    }
  }

  // Login button handler — opens the Netlify Identity widget modal
  function initLoginForm() {
    var btn = document.getElementById('open-login-btn');
    if (!btn) return;

    btn.addEventListener('click', function () {
      if (typeof netlifyIdentity !== 'undefined') {
        netlifyIdentity.open('login');
      }
    });

    if (typeof netlifyIdentity === 'undefined') return;

    var loginCheckDone = false;
    function sendLoggedInMemberOn() {
      if (loginCheckDone) return;
      loginCheckDone = true;
      // Delay matches the protected-page gating pattern — gives the widget
      // time to fully restore session from localStorage before deciding.
      setTimeout(function () {
        var currentUser = netlifyIdentity.currentUser();
        if (!currentUser) return;
        // Guard against a redirect loop if the server keeps refusing the login.
        var lastTry = Number(sessionStorage.getItem('ff_login_redirect') || 0);
        if (Date.now() - lastTry < 15000) return;
        sessionStorage.setItem('ff_login_redirect', String(Date.now()));
        // A fresh token renews the login cookie the server checks.
        refreshToken(currentUser, true).then(function (token) {
          if (token) window.location.href = getNextPath() || '/dashboard.html';
        });
      }, 300);
    }

    netlifyIdentity.on('init', sendLoggedInMemberOn);
    setTimeout(sendLoggedInMemberOn, 1000);
  }

  // Logout handler (called from dashboard nav)
  window.handleLogout = function () {
    if (typeof netlifyIdentity !== 'undefined' && netlifyIdentity.currentUser()) {
      netlifyIdentity.logout();
    } else {
      window.location.href = '/login.html';
    }
  };

  // Init on DOM ready
  document.addEventListener('DOMContentLoaded', function () {
    initAuth();
    initLoginForm();
  });
})();
