/* ExoRoute v2 sketch — shared shell, theme, dialogs, toasts and helpers. */
(function () {
  'use strict';

  var THEME_KEY = 'exoroute-theme';
  var ACCENT_KEY = 'exoroute-accent';
  var LOCALE_KEY = 'exoroute-locale';
  var root = document.documentElement;
  var ERData = window.ERData;

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function el(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html).trim();
    return tpl.content.firstElementChild;
  }
  function debounce(fn, ms) {
    var timer;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, ms == null ? 180 : ms);
    };
  }
  function fold(value) {
    return String(value == null ? '' : value).toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  }
  function param(name, fallback) {
    try {
      var v = new URLSearchParams(location.search).get(name);
      return v == null ? (fallback == null ? null : fallback) : v;
    } catch (e) { return fallback; }
  }

  /* ── Formatting (Vietnamese number style, matching overview.html) ─────── */
  var vi0 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
  var vi1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
  var vi2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  var enUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var enUsd4 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });
  var pad2 = function (n) { return String(n).padStart(2, '0'); };

  var fmt = {
    num: function (n) { return vi0.format(Number(n) || 0); },
    dec: function (n, digits) { return (digits === 2 ? vi2 : vi1).format(Number(n) || 0); },
    pct: function (n, digits) {
      var v = Number(n) || 0;
      return (digits === 0 ? vi0 : (digits == null ? vi1 : vi2)).format(v) + '%';
    },
    tokens: function (n) {
      n = Number(n) || 0;
      if (Math.abs(n) >= 1e9) return vi1.format(n / 1e9) + 'B';
      if (Math.abs(n) >= 1e6) return vi1.format(n / 1e6) + 'M';
      if (Math.abs(n) >= 1e3) return vi1.format(n / 1e3) + 'K';
      return vi0.format(n);
    },
    usd: function (n, small) { return (small ? enUsd4 : enUsd).format(Number(n) || 0); },
    microUsd: function (micro) { return (micro == null ? 'Không giới hạn' : enUsd.format((Number(micro) || 0) / 1e6)); },
    ms: function (n) { return vi0.format(Math.round(Number(n) || 0)) + ' ms'; },
    bytes: function (n) {
      n = Number(n) || 0;
      if (n >= 1048576) return vi1.format(n / 1048576) + ' MB';
      if (n >= 1024) return vi1.format(n / 1024) + ' KB';
      return vi0.format(n) + ' B';
    },
    date: function (ts) {
      if (!ts) return '—';
      var d = new Date(ts);
      return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
    },
    time: function (ts) {
      if (!ts) return '—';
      var d = new Date(ts);
      return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    },
    datetime: function (ts) {
      if (!ts) return '—';
      return fmt.date(ts) + ' ' + pad2(new Date(ts).getHours()) + ':' + pad2(new Date(ts).getMinutes());
    },
    rel: function (ts) {
      if (!ts) return 'Chưa dùng';
      var diff = Date.now() - ts;
      var future = diff < 0;
      var abs = Math.abs(diff);
      var text;
      if (abs < 45000) return future ? 'trong vài giây' : 'vừa xong';
      if (abs < 3600000) text = Math.round(abs / 60000) + ' phút';
      else if (abs < 86400000) text = Math.round(abs / 3600000) + ' giờ';
      else if (abs < 2592000000) text = Math.round(abs / 86400000) + ' ngày';
      else text = Math.round(abs / 2592000000) + ' tháng';
      return future ? 'trong ' + text : text + ' trước';
    },
    duration: function (ms) {
      var total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
      var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
      if (h > 0) return h + ' giờ ' + (m ? m + ' phút' : '');
      if (m > 0) return m + ' phút';
      return s + ' giây';
    },
    clock: function (ms) {
      var total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
      var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
      return (h ? pad2(h) + ':' : '') + pad2(m) + ':' + pad2(s);
    },
    mask: function (secret) {
      var s = String(secret || '');
      if (s.length <= 12) return s;
      return s.slice(0, 10) + '…' + s.slice(-4);
    }
  };

  /* ── Theme ────────────────────────────────────────────────────────────── */
  function currentTheme() { return root.dataset.theme === 'dark' ? 'dark' : 'light'; }
  function resolvedTheme(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    return prefersDark ? 'dark' : 'light';
  }
  function syncThemeLabels() {
    var dark = currentTheme() === 'dark';
    var label = dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
    $$('[data-theme-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.setAttribute('aria-pressed', String(dark));
    });
  }
  function setTheme(theme, opts) {
    opts = opts || {};
    var next = theme === 'dark' ? 'dark' : 'light';
    root.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    if (opts.persist !== false && ERData && ERData.state && ERData.state.settings && ERData.state.settings.appearance) {
      if (ERData.state.settings.appearance.theme !== next) {
        ERData.state.settings.appearance.theme = next;
        ERData.save();
      }
    }
    syncThemeLabels();
    try { window.dispatchEvent(new CustomEvent('er:theme', { detail: next })); } catch (e) {}
  }
  function setThemePreference(pref) {
    if (pref !== 'light' && pref !== 'dark' && pref !== 'system') pref = 'system';
    var resolved = resolvedTheme(pref);
    root.dataset.theme = resolved;
    try { localStorage.setItem(THEME_KEY, resolved); } catch (e) {}
    if (ERData && ERData.state && ERData.state.settings && ERData.state.settings.appearance) {
      ERData.state.settings.appearance.theme = pref;
      ERData.save();
    }
    syncThemeLabels();
    try { window.dispatchEvent(new CustomEvent('er:theme', { detail: resolved })); } catch (e) {}
  }
  function toggleTheme() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    setTheme(next, { persist: true });
  }
  function setAccent(accent) {
    if (accent) root.dataset.accent = accent; else root.removeAttribute('data-accent');
    try { localStorage.setItem(ACCENT_KEY, accent || ''); } catch (e) {}
  }
  function bindThemeToggles(scope) {
    $$('[data-theme-toggle]', scope || document).forEach(function (btn) {
      if (btn.dataset.themeBound) return;
      btn.dataset.themeBound = '1';
      btn.addEventListener('click', toggleTheme);
    });
    syncThemeLabels();
  }

  if (window.matchMedia) {
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
        if (!localStorage.getItem(THEME_KEY) || (ERData && ERData.state && ERData.state.settings && ERData.state.settings.appearance && ERData.state.settings.appearance.theme === 'system')) {
          root.dataset.theme = resolvedTheme('system');
          syncThemeLabels();
        }
      });
    } catch (e) {}
  }
  if (ERData && ERData.state && ERData.state.settings && ERData.state.settings.appearance) {
    try { setAccent(ERData.state.settings.appearance.accent || ''); } catch (e) {}
  }

  /* ── Clipboard ────────────────────────────────────────────────────────── */
  function copyText(text) {
    text = String(text == null ? '' : text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }
  function copy(text, opts) {
    opts = opts || {};
    return copyText(text).then(function (ok) {
      if (!opts.silent) toast(ok ? (opts.message || 'Đã sao chép vào bộ nhớ tạm.') : 'Không thể sao chép trong trình duyệt này.', ok ? 'ok' : 'warn');
      return ok;
    });
  }

  /* ── Toast ────────────────────────────────────────────────────────────── */
  function toast(message, type, title) {
    var stack = document.getElementById('toasts');
    if (!stack) {
      stack = el('<div class="toast-stack" id="toasts" aria-live="polite"></div>');
      document.body.appendChild(stack);
    }
    var node = document.createElement('div');
    node.className = 'toast' + (type && type !== 'info' ? ' toast--' + type : '');
    node.setAttribute('role', type === 'fail' ? 'alert' : 'status');
    var body = document.createElement('div');
    body.className = 'grow';
    if (title) {
      var strong = document.createElement('strong');
      strong.textContent = title;
      body.appendChild(strong);
    }
    var span = document.createElement('span');
    span.textContent = message;
    body.appendChild(span);
    var close = document.createElement('button');
    close.type = 'button'; close.className = 'modal-close'; close.style.cssText = 'width:22px;height:22px;font-size:14px';
    close.setAttribute('aria-label', 'Đóng thông báo'); close.textContent = '×';
    close.addEventListener('click', function () { dismiss(); });
    node.appendChild(body); node.appendChild(close);
    function dismiss() {
      if (!node.parentNode) return;
      node.style.opacity = '0'; node.style.transform = 'translateY(6px)';
      node.style.transition = 'opacity .16s ease, transform .16s ease';
      setTimeout(function () { node.remove(); }, 180);
    }
    stack.appendChild(node);
    setTimeout(dismiss, 4200);
    return node;
  }

  /* ── Dialogs ──────────────────────────────────────────────────────────── */
  function openModal(target) {
    var dlg = typeof target === 'string' ? document.getElementById(target) : target;
    if (!dlg) return null;
    if (dlg.open) return dlg;
    if (typeof dlg.showModal === 'function') {
      try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    } else dlg.setAttribute('open', '');
    return dlg;
  }
  function closeModal(target) {
    var dlg = typeof target === 'string' ? document.getElementById(target) : target;
    if (!dlg) return;
    if (typeof dlg.close === 'function' && dlg.open) {
      try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); }
    } else dlg.removeAttribute('open');
  }
  document.addEventListener('click', function (e) {
    var closer = e.target.closest('[data-close-modal]');
    if (closer) {
      var owner = closer.closest('dialog');
      if (owner) closeModal(owner);
      return;
    }
    var dialog = e.target.closest('dialog.modal');
    if (dialog && e.target === dialog) {
      var r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeModal(dialog);
    }
  });

  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var dlg = document.getElementById('er-confirm');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'er-confirm';
        dlg.className = 'modal';
        dlg.innerHTML =
          '<div class="modal-head"><div><h2 data-confirm-title></h2><p data-confirm-desc></p></div>' +
          '<button class="modal-close" type="button" data-confirm-value="no" aria-label="Đóng">×</button></div>' +
          '<div class="modal-body"><div class="modal-note" data-confirm-note hidden></div></div>' +
          '<div class="modal-actions"><button class="btn" type="button" data-confirm-value="no">Huỷ</button>' +
          '<button class="btn btn--solid" type="button" data-confirm-value="yes"></button></div>';
        document.body.appendChild(dlg);
      }
      $('[data-confirm-title]', dlg).textContent = opts.title || 'Xác nhận';
      $('[data-confirm-desc]', dlg).textContent = opts.description || '';
      $('[data-confirm-desc]', dlg).hidden = !opts.description;
      var note = $('[data-confirm-note]', dlg);
      note.hidden = !opts.note;
      note.textContent = opts.note || '';
      note.className = 'modal-note' + (opts.danger ? ' modal-note--fail' : '');
      var yes = $('[data-confirm-value="yes"]', dlg);
      var no = $('[data-confirm-value="no"]', dlg);
      yes.textContent = opts.confirmLabel || 'Xác nhận';
      yes.className = 'btn ' + (opts.danger ? 'btn--danger' : 'btn--solid');
      no.textContent = opts.cancelLabel || 'Huỷ';
      var settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        dlg.removeEventListener('close', onClose);
        dlg.removeEventListener('click', onClick);
        if (dlg.open) closeModal(dlg);
        resolve(value);
      }
      function onClose() { finish(false); }
      function onClick(ev) {
        var btn = ev.target.closest('[data-confirm-value]');
        if (btn) finish(btn.getAttribute('data-confirm-value') === 'yes');
      }
      dlg.addEventListener('close', onClose);
      dlg.addEventListener('click', onClick);
      openModal(dlg);
      yes.focus();
    });
  }

  /* ── Copy button delegation ───────────────────────────────────────────── */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (btn) {
      var text = btn.getAttribute('data-copy');
      copyText(text).then(function (ok) {
        if (!btn.dataset.copyLabel) btn.dataset.copyLabel = btn.textContent;
        btn.textContent = ok ? (btn.getAttribute('data-copied-label') || 'Đã sao chép') : 'Không sao chép được';
        btn.classList.toggle('is-copied', ok);
        clearTimeout(btn._copyTimer);
        btn._copyTimer = setTimeout(function () {
          btn.textContent = btn.dataset.copyLabel;
          btn.classList.remove('is-copied');
        }, 1600);
        if (!ok) toast('Trình duyệt không cho phép truy cập clipboard.', 'warn');
      });
      return;
    }
    var codeBtn = e.target.closest('.copy-code');
    if (codeBtn) {
      var block = codeBtn.closest('.code-block');
      var pre = block ? block.querySelector('pre') : null;
      if (!pre) return;
      copyText(pre.textContent).then(function (ok) {
        var label = codeBtn.getAttribute('data-label') || codeBtn.textContent;
        codeBtn.setAttribute('data-label', label);
        codeBtn.textContent = ok ? 'Đã sao chép' : 'Lỗi';
        clearTimeout(codeBtn._copyTimer);
        codeBtn._copyTimer = setTimeout(function () { codeBtn.textContent = label; }, 1500);
      });
    }
  });

  /* ── Shared change-password dialog (mock) ─────────────────────────────── */
  function openPasswordDialog() {
    var dlg = document.getElementById('er-password');
    if (!dlg) {
      dlg = el(
        '<dialog class="modal" id="er-password" aria-labelledby="er-pw-title">' +
          '<form method="dialog" data-pw-form novalidate>' +
            '<div class="modal-head"><div><h2 id="er-pw-title">Đổi mật khẩu quản trị</h2>' +
            '<p>Mật khẩu mới cần tối thiểu 8 ký tự.</p></div>' +
            '<button class="modal-close" type="button" data-close-modal aria-label="Đóng">×</button></div>' +
            '<div class="modal-body">' +
              '<label class="field"><span>Mật khẩu hiện tại</span><input type="password" name="current" autocomplete="current-password" required /></label>' +
              '<div class="field-row">' +
                '<label class="field"><span>Mật khẩu mới</span><input type="password" name="next" autocomplete="new-password" minlength="8" required /></label>' +
                '<label class="field"><span>Xác nhận mật khẩu mới</span><input type="password" name="confirm" autocomplete="new-password" minlength="8" required /></label>' +
              '</div>' +
              '<p class="form-error" data-pw-error role="alert" hidden></p>' +
              '<p class="form-note">Bản mô phỏng giao diện: mật khẩu không được gửi đi đâu cả.</p>' +
            '</div>' +
            '<div class="modal-actions"><button class="btn" type="button" data-close-modal>Huỷ</button>' +
            '<button class="btn btn--solid" type="submit">Lưu mật khẩu</button></div>' +
          '</form>' +
        '</dialog>'
      );
      document.body.appendChild(dlg);
      var form = $('[data-pw-form]', dlg);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var current = form.elements.current.value;
        var next = form.elements.next.value;
        var confirm = form.elements.confirm.value;
        var err = $('[data-pw-error]', dlg);
        function fail(msg) { err.textContent = msg; err.hidden = false; }
        if (!current) return fail('Nhập mật khẩu hiện tại.');
        if (next.length < 8) return fail('Mật khẩu mới phải có ít nhất 8 ký tự.');
        if (next !== confirm) return fail('Xác nhận mật khẩu mới không khớp.');
        if (next === current) return fail('Mật khẩu mới phải khác mật khẩu hiện tại.');
        err.hidden = true;
        form.reset();
        closeModal(dlg);
        toast('Mật khẩu quản trị đã được cập nhật (mô phỏng).', 'ok', 'Đã đổi mật khẩu');
      });
    }
    var err = $('[data-pw-error]', dlg);
    if (err) err.hidden = true;
    openModal(dlg);
  }

  /* ── Dashboard shell ──────────────────────────────────────────────────── */
  var NAV_MAIN = [
    { id: 'overview', label: 'Tổng quan', href: 'overview.html' },
    { id: 'providers', label: 'Nhà cung cấp', href: 'providers.html' },
    { id: 'combos', label: 'Combo', href: 'combos.html' },
    { id: 'proxies', label: 'Proxy', href: 'proxies.html' },
    { id: 'quota', label: 'Hạn mức', href: 'quota.html' },
    { id: 'requests', label: 'Yêu cầu', href: 'requests.html' },
    { id: 'chat', label: 'Chat', href: 'chat.html' }
  ];
  var NAV_COMMON = [
    { id: 'api-keys', label: 'API keys', href: 'api-keys.html' },
    { id: 'settings', label: 'Cài đặt', href: 'settings.html' },
    { id: 'docs', label: 'Tài liệu', href: 'docs.html' },
    { id: 'help', label: 'Trung tâm trợ giúp', href: 'help.html' }
  ];
  var PAGE_ALIASES = { 'provider-detail': 'providers', 'api-key-detail': 'api-keys' };

  function pageNavId(page) {
    return PAGE_ALIASES[page] || page;
  }

  var ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
  var ICON_MOON = '<svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var ICON_SUN = '<svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';

  function logout() {
    confirmDialog({
      title: 'Đăng xuất khỏi ExoRoute?',
      description: 'Bạn sẽ cần nhập lại mật khẩu quản trị để tiếp tục.',
      confirmLabel: 'Đăng xuất'
    }).then(function (ok) { if (ok) location.href = 'login.html'; });
  }

  function navListMarkup(items, active) {
    return items.map(function (item) {
      var current = item.id === active ? ' aria-current="page"' : '';
      return '<li><a href="' + item.href + '"' + current + '>' + esc(item.label) + '</a></li>';
    }).join('');
  }

  function renderSidebar(page) {
    var active = pageNavId(page);
    var sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    sidebar.innerHTML =
      '<div class="brand">ExoRoute <small>0.1.4</small></div>' +
      '<nav class="side-group" aria-label="Menu chính"><p class="side-label">Menu</p>' +
        '<ul class="nav">' + navListMarkup(NAV_MAIN, active) + '</ul></nav>' +
      '<nav class="side-group" aria-label="Chung"><p class="side-label">Chung</p>' +
        '<ul class="nav">' + navListMarkup(NAV_COMMON, active) + '</ul></nav>' +
      '<div class="side-tail">' +
        '<p class="side-note">Gateway cục bộ<br/>127.0.0.1:8686 · v0.1.4</p>' +
        '<button class="side-foot" type="button" data-logout>Đăng xuất</button>' +
      '</div>';
    sidebar.querySelector('[data-logout]').addEventListener('click', logout);
  }

  function copyEndpoint() {
    var url = 'http://127.0.0.1:8686/v1';
    if (ERData && ERData.state && ERData.state.settings && ERData.state.settings.general) {
      url = 'http://' + ERData.state.settings.general.gatewayHost + ':' + ERData.state.settings.general.gatewayPort + '/v1';
    }
    return url;
  }

  function renderTopbar(page) {
    var topbar = document.getElementById('topbar');
    if (!topbar) return;
    var placeholder = page === 'requests' ? 'Tìm yêu cầu, model, API key…' : 'Tìm trang, nhà cung cấp, API key…';
    topbar.innerHTML =
      '<button class="icon-btn menu-toggle" type="button" data-menu-toggle aria-label="Mở điều hướng">' + ICON_MENU + '</button>' +
      '<div class="search" role="search">' + ICON_SEARCH +
        '<input type="search" id="globalSearch" placeholder="' + esc(placeholder) + '" aria-label="Tìm kiếm toàn cục" autocomplete="off" />' +
        '<div class="menu search-results" id="searchResults" hidden></div>' +
      '</div>' +
      '<div class="top-actions">' +
        '<select class="lang" aria-label="Ngôn ngữ"><option value="vi">VI</option><option value="en">EN</option></select>' +
        '<button class="icon-btn" type="button" data-theme-toggle>' + ICON_MOON + ICON_SUN + '</button>' +
        '<div class="menu-wrap">' +
          '<button class="profile profile-btn" type="button" data-profile-toggle aria-haspopup="menu" aria-expanded="false">' +
            '<span class="avatar" aria-hidden="true">A</span>' +
            '<span class="profile-meta"><span>Quản trị ExoRoute</span><small>admin@localhost</small></span>' +
          '</button>' +
          '<div class="menu" id="profileMenu" role="menu" hidden>' +
            '<button type="button" role="menuitem" data-action="change-password">Đổi mật khẩu</button>' +
            '<button type="button" role="menuitem" data-action="settings">Cài đặt hệ thống</button>' +
            '<button type="button" role="menuitem" data-action="copy-endpoint">Sao chép endpoint</button>' +
            '<hr />' +
            '<button type="button" role="menuitem" data-action="logout">Đăng xuất</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    bindThemeToggles(topbar);
    // Language (mock preference, shared with the login screen)
    var lang = $('.lang', topbar);
    try { lang.value = localStorage.getItem(LOCALE_KEY) || 'vi'; } catch (e) {}
    lang.addEventListener('change', function () {
      try { localStorage.setItem(LOCALE_KEY, lang.value); } catch (e) {}
      if (lang.value === 'vi') toast('Đã chuyển sang Tiếng Việt.', 'ok');
      else toast('Bản mô phỏng giữ nội dung tiếng Việt; tùy chọn EN đã được ghi nhớ.', 'info', 'Ngôn ngữ: English');
    });

    // Mobile sidebar
    var sidebar = document.getElementById('sidebar');
    var overlay = document.getElementById('sideOverlay');
    if (overlay) overlay.addEventListener('click', closeSidebar);
    function closeSidebar() {
      if (sidebar) sidebar.classList.remove('open');
      if (overlay) overlay.classList.remove('open');
    }
    var menuBtn = $('[data-menu-toggle]', topbar);
    if (menuBtn) menuBtn.addEventListener('click', function () {
      if (sidebar) sidebar.classList.toggle('open');
      if (overlay) overlay.classList.toggle('open');
    });
    $$('#sidebar a').forEach(function (a) { a.addEventListener('click', closeSidebar); });

    // Profile menu
    var profileBtn = $('[data-profile-toggle]', topbar);
    var profileMenu = $('#profileMenu');
    function closeProfile() {
      profileMenu.hidden = true;
      profileBtn.setAttribute('aria-expanded', 'false');
    }
    profileBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var open = profileMenu.hidden;
      profileMenu.hidden = !open;
      profileBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', function (ev) {
      if (!profileMenu.hidden && !ev.target.closest('.menu-wrap')) closeProfile();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { closeProfile(); hideSearch(); }
    });
    profileMenu.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-action]');
      if (!btn) return;
      closeProfile();
      var action = btn.getAttribute('data-action');
      if (action === 'change-password') openPasswordDialog();
      else if (action === 'settings') location.href = 'settings.html';
      else if (action === 'copy-endpoint') copy(copyEndpoint(), { message: 'Đã sao chép endpoint gateway.' });
      else if (action === 'logout') logout();
    });

    // Global search
    var input = $('#globalSearch', topbar);
    var results = $('#searchResults', topbar);
    var activeIndex = -1;
    var flat = [];
    function searchItems(query) {
      var q = fold(query).trim();
      var groups = [];
      if (!q) return groups;
      var pages = NAV_MAIN.concat(NAV_COMMON).filter(function (p) { return fold(p.label).includes(q); })
        .map(function (p) { return { label: p.label, hint: 'Trang', href: p.href, group: 'Trang' }; });
      var providers = (ERData.state.providers || []).filter(function (p) {
        return fold(p.name).includes(q) || fold(p.id).includes(q);
      }).slice(0, 6).map(function (p) {
        return { label: p.name, hint: 'Nhà cung cấp · ' + p.id, href: 'provider-detail.html?id=' + encodeURIComponent(p.id), group: 'Nhà cung cấp' };
      });
      var combos = (ERData.state.combos || []).filter(function (c) {
        return fold(c.name).includes(q) || fold(c.description).includes(q);
      }).slice(0, 5).map(function (c) {
        return { label: c.name, hint: 'Combo · ' + c.strategy, href: 'combos.html?open=' + encodeURIComponent(c.id), group: 'Combo' };
      });
      var keys = (ERData.state.apiKeys || []).filter(function (k) {
        return fold(k.name).includes(q) || fold(k.prefix).includes(q) || fold(k.description).includes(q);
      }).slice(0, 5).map(function (k) {
        return { label: k.name, hint: 'API key · ' + k.prefix, href: 'api-key-detail.html?id=' + encodeURIComponent(k.id), group: 'API keys' };
      });
      var req = { label: 'Tìm "' + query.trim() + '" trong nhật ký yêu cầu', hint: 'Mở trang Yêu cầu', href: 'requests.html?q=' + encodeURIComponent(query.trim()), group: 'Yêu cầu' };
      [['Trang', pages], ['Nhà cung cấp', providers], ['Combo', combos], ['API keys', keys], ['Yêu cầu', [req]]].forEach(function (pair) {
        if (pair[1].length) groups.push({ title: pair[0], items: pair[1] });
      });
      return groups;
    }
    function hideSearch() { results.hidden = true; activeIndex = -1; }
    function renderResults() {
      flat = [];
      var groups = searchItems(input.value);
      if (!groups.length) {
        results.innerHTML = input.value.trim()
          ? '<div class="search-empty">Không tìm thấy kết quả phù hợp.</div>'
          : '';
        results.hidden = !input.value.trim();
        return;
      }
      var html = '';
      groups.forEach(function (group) {
        html += '<div class="search-group-label">' + esc(group.title) + '</div>';
        group.items.forEach(function (item) {
          var idx = flat.length;
          flat.push(item);
          html += '<button type="button" class="search-item" data-search-index="' + idx + '">' +
            '<span class="search-item-label">' + esc(item.label) + '</span>' +
            '<span class="search-item-hint">' + esc(item.hint) + '</span></button>';
        });
      });
      results.innerHTML = html;
      results.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }
    function go(item) {
      if (!item) return;
      hideSearch();
      input.blur();
      location.href = item.href;
    }
    function updateActive() {
      $$('.search-item', results).forEach(function (node) {
        node.classList.toggle('is-active', Number(node.getAttribute('data-search-index')) === activeIndex);
      });
      var active = $('.search-item.is-active', results);
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('input', renderResults);
    input.addEventListener('focus', function () { if (input.value.trim()) renderResults(); });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') {
        if (results.hidden) renderResults();
        if (flat.length) { ev.preventDefault(); activeIndex = (activeIndex + 1) % flat.length; updateActive(); }
      } else if (ev.key === 'ArrowUp') {
        if (flat.length) { ev.preventDefault(); activeIndex = (activeIndex - 1 + flat.length) % flat.length; updateActive(); }
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        go(flat[activeIndex] || flat[0]);
      } else if (ev.key === 'Escape') {
        hideSearch(); input.blur();
      }
    });
    results.addEventListener('mousedown', function (ev) {
      var item = ev.target.closest('[data-search-index]');
      if (item) { ev.preventDefault(); go(flat[Number(item.getAttribute('data-search-index'))]); }
    });
    document.addEventListener('click', function (ev) {
      if (!ev.target.closest('.search')) hideSearch();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((ev.target.tagName || ''))) {
        var dialogOpen = document.querySelector('dialog[open]');
        if (!dialogOpen) { ev.preventDefault(); input.focus(); }
      }
    });
  }

  function mountShell() {
    var body = document.body;
    var page = body.getAttribute('data-page') || '';
    if (!document.getElementById('sidebar')) return;
    renderSidebar(page);
    renderTopbar(page);
    bindThemeToggles(document);
  }

  /* ── Docs shell ───────────────────────────────────────────────────────── */
  var DOCS_NAV = [
    { id: 'docs', label: 'Tổng quan', href: 'docs.html', keywords: 'overview giới thiệu kiến trúc gateway' },
    { id: 'quickstart', label: 'Bắt đầu nhanh', href: 'docs-quickstart.html', keywords: 'quickstart cài đặt install npm first request' },
    { id: 'integrations', label: 'Tích hợp', href: 'docs-integrations.html', keywords: 'integrations sdk cursor continue cline roo curl openai anthropic' },
    { id: 'reference', label: 'Tham chiếu API', href: 'docs-reference.html', keywords: 'reference api endpoints models env biến môi trường lỗi' }
  ];

  function mountDocs(pageId) {
    var sidebar = document.getElementById('docsSidebar');
    var topbar = document.getElementById('docsTopbar');
    if (!sidebar) return;
    var current = DOCS_NAV.find(function (n) { return n.id === pageId; }) || DOCS_NAV[0];
    sidebar.innerHTML =
      '<a class="docs-brand" href="docs.html"><span class="docs-brand-mark">EX</span>' +
        '<span class="row gap-6"><strong>ExoRoute</strong><span class="docs-version">Tài liệu</span></span></a>' +
      '<a class="btn btn--sm docs-back" href="overview.html">← Về bảng điều khiển</a>' +
      '<label class="docs-search">' + ICON_SEARCH +
        '<input type="search" id="docsSearch" placeholder="Tìm trong tài liệu…" aria-label="Tìm trong tài liệu" autocomplete="off" /></label>' +
      '<nav class="docs-nav" id="docsNav" aria-label="Tài liệu">' +
        DOCS_NAV.map(function (n) {
          return '<a href="' + n.href + '"' + (n.id === current.id ? ' aria-current="page"' : '') + '>' + esc(n.label) + '</a>';
        }).join('') +
      '</nav>' +
      '<div class="docs-nav-results" id="docsNavResults" hidden></div>' +
      '<span class="docs-nav-empty" id="docsNavEmpty" hidden>Không có mục nào khớp từ khóa.</span>' +
      '<div class="docs-sidebar-foot">' +
        '<span class="docs-gateway"><i></i> Gateway cục bộ · 127.0.0.1:8686</span>' +
        '<a class="btn btn--sm docs-back" href="login.html">Đăng nhập quản trị</a>' +
      '</div>';

    if (topbar) {
      topbar.innerHTML =
        '<button class="icon-btn docs-menu" type="button" data-docs-menu aria-label="Mở điều hướng tài liệu">' + ICON_MENU + '</button>' +
        '<nav class="docs-breadcrumb" aria-label="Đường dẫn"><a href="docs.html">Tài liệu</a><span>/</span><strong>' + esc(current.label) + '</strong></nav>' +
        '<div class="docs-topbar-actions">' +
          '<a class="btn btn--sm" href="overview.html"><span class="btn-label">Bảng điều khiển</span></a>' +
          '<button class="icon-btn" type="button" data-theme-toggle>' + ICON_MOON + ICON_SUN + '</button>' +
        '</div>';
    }

    // Mobile drawer
    var scrim = document.getElementById('docsScrim');
    function closeDrawer() {
      sidebar.classList.remove('open');
      if (scrim) scrim.classList.remove('open');
    }
    var menuBtn = $('[data-docs-menu]');
    if (menuBtn) menuBtn.addEventListener('click', function () {
      sidebar.classList.add('open');
      if (scrim) scrim.classList.add('open');
    });
    if (scrim) scrim.addEventListener('click', closeDrawer);
    $$('#docsSidebar a').forEach(function (a) { a.addEventListener('click', closeDrawer); });

    // Search: filters nav + headings of the current page.
    var input = $('#docsSearch');
    var nav = $('#docsNav');
    var resultsBox = $('#docsNavResults');
    var emptyEl = $('#docsNavEmpty');
    var article = $('.docs-article');
    var headings = article ? $$('h2[id], h3[id]', article) : [];
    function runSearch() {
      var q = fold(input.value).trim();
      var navLinks = $$('a', nav);
      var matches = 0;
      navLinks.forEach(function (a) {
        var item = DOCS_NAV.find(function (n) { return n.href === a.getAttribute('href'); });
        var hay = fold((item ? (item.label + ' ' + item.keywords) : '') + ' ' + a.textContent);
        var show = !q || hay.includes(q);
        a.hidden = !show;
        if (show) matches++;
      });
      if (!q) {
        resultsBox.hidden = true; resultsBox.innerHTML = '';
        emptyEl.hidden = true;
        return;
      }
      var headingMatches = headings.filter(function (h) { return fold(h.textContent).includes(q); });
      if (headingMatches.length) {
        resultsBox.innerHTML = '<div class="docs-nav-group">Trên trang này</div>' + headingMatches.map(function (h) {
          return '<a href="#' + esc(h.id) + '">' + esc(h.textContent) + '</a>';
        }).join('');
        resultsBox.hidden = false;
      } else {
        resultsBox.hidden = true; resultsBox.innerHTML = '';
      }
      emptyEl.hidden = (matches + (headingMatches.length ? 1 : 0)) > 0;
    }
    if (input) input.addEventListener('input', runSearch);

    // Outline + scroll spy
    var outline = document.getElementById('docsOutline');
    if (outline && headings.length) {
      var h2s = headings.filter(function (h) { return h.tagName === 'H2'; });
      var list = h2s.length ? h2s : headings;
      outline.innerHTML = '<h2>Trên trang này</h2>' + list.map(function (h) {
        return '<a href="#' + esc(h.id) + '" data-outline="' + esc(h.id) + '">' + esc(h.textContent) + '</a>';
      }).join('');
      var links = $$('a', outline);
      function spy() {
        var currentId = list[0].id;
        for (var i = 0; i < list.length; i++) {
          if (list[i].getBoundingClientRect().top <= 140) currentId = list[i].id;
        }
        links.forEach(function (a) {
          a.classList.toggle('active', a.getAttribute('data-outline') === currentId);
        });
      }
      window.addEventListener('scroll', debounce(spy, 60), { passive: true });
      spy();
    } else if (outline) {
      outline.hidden = true;
    }
    bindThemeToggles(document);
  }

  /* ── Misc helpers ─────────────────────────────────────────────────────── */
  function download(filename, content, mime) {
    try {
      var blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch (e) { return false; }
  }
  function emptyRow(colspan, title, description) {
    return '<tr><td colspan="' + colspan + '"><div class="empty-state"><strong>' + esc(title) + '</strong>' +
      (description ? '<p>' + esc(description) + '</p>' : '') + '</div></td></tr>';
  }
  function badge(text, tone) {
    return '<span class="badge' + (tone ? ' badge--' + tone : '') + '">' + esc(text) + '</span>';
  }
  function providerStatus(status) {
    if (status === 'active') return { label: 'Đang hoạt động', tone: 'ok', statusClass: 'status--ok' };
    if (status === 'degraded') return { label: 'Suy giảm', tone: 'warn', statusClass: 'status--warn' };
    if (status === 'invalid') return { label: 'Key không hợp lệ', tone: 'fail', statusClass: 'status--fail' };
    return { label: 'Tắt', tone: '', statusClass: '' };
  }
  function strategyLabel(id) {
    if (id === 'weighted') return 'Trọng số';
    if (id === 'round_robin') return 'Luân phiên';
    if (id === 'failover') return 'Chuyển dự phòng';
    return 'Ưu tiên';
  }
  function statusCodeClass(code) {
    if (!code) return 'code--muted';
    if (code >= 500) return 'code--fail';
    if (code >= 400) return 'code--warn';
    return 'code--ok';
  }

  var ER = {
    $: $, $$: $$, esc: esc, el: el, fold: fold, debounce: debounce, param: param,
    fmt: fmt, toast: toast, copyText: copyText, copy: copy,
    openModal: openModal, closeModal: closeModal, confirm: confirmDialog,
    theme: {
      current: currentTheme, set: setTheme, setPreference: setThemePreference,
      toggle: toggleTheme, setAccent: setAccent, syncLabels: syncThemeLabels
    },
    bindThemeToggles: bindThemeToggles,
    openPasswordDialog: openPasswordDialog,
    download: download, emptyRow: emptyRow, badge: badge,
    providerStatus: providerStatus, strategyLabel: strategyLabel, statusCodeClass: statusCodeClass,
    mountShell: mountShell, mountDocs: mountDocs,
    gatewayUrl: copyEndpoint
  };
  window.ER = ER;

  // Auto-mount the dashboard shell if the page provides the placeholders.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { if (document.getElementById('sidebar')) mountShell(); });
  } else if (document.getElementById('sidebar')) {
    mountShell();
  }
})();
