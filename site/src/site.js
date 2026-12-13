/* Everything on the site that is not the book reader:
   menu, email sign-up, buy buttons, access verification, library filters,
   reading passport, and "my purchases". */
(function () {
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };
  var track = function (name, data) { if (window.gtag) window.gtag('event', name, data || {}); };

  /* ---- Cookie notice ---- */
  var notice = $('[data-consent]');
  if (notice) {
    var chosen = null;
    try { chosen = localStorage.getItem('beibei-libros-consent'); } catch (e) {}
    function startAnalytics() {
      if (location.search || location.hash || window.gtag) return;
      var id = notice.getAttribute('data-analytics');
      if (!id) return;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
      window.gtag('js', new Date());
      window.gtag('config', id, { page_location: location.origin + location.pathname, page_referrer: '' });
      var script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
      document.head.appendChild(script);
    }
    if (chosen === 'yes') startAnalytics();
    if (!chosen) notice.hidden = false;
    var decide = function (yes) {
      try { localStorage.setItem('beibei-libros-consent', yes ? 'yes' : 'no'); } catch (e) {}
      if (yes) startAnalytics();
      notice.hidden = true;
    };
    $('[data-consent-yes]', notice).addEventListener('click', function () { decide(true); });
    $('[data-consent-no]', notice).addEventListener('click', function () { decide(false); });
  }

  /* ---- Mobile menu ---- */
  var menu = $('.menu-btn');
  if (menu) menu.addEventListener('click', function () {
    var open = $('.nav').classList.toggle('open');
    menu.setAttribute('aria-expanded', open);
  });

  function post(url, data) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, data: j }; }); })
      .catch(function () { return { ok: false, data: { error: 'No connection. Please try again.' } }; });
  }

  /* ---- Service worker (offline reading cache) ---- */
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  }

  /* ---- Access tokens & membership verification ---- */
  var KEY = 'beibei-libros-access';
  var confirmed = Object.create(null);
  var verification = 0;
  var billingLinks = Object.create(null);
  try { sessionStorage.removeItem('beibei-libros-verified'); } catch (e) {}
  var SESSION_KEY = 'beibei-libros-session';
  var BILLING_KEY = 'beibei-libros-billing';
  function savedValue(key, tabOnly) {
    try { return (tabOnly ? sessionStorage : localStorage).getItem(key) || ''; } catch (e) { return ''; }
  }
  function refreshForgetButton() {
    var box = $('[data-forget-box]');
    if (box) box.hidden = !tokens().length && !savedValue(SESSION_KEY) && !savedValue(BILLING_KEY, true);
  }
  function clearLinks() {
    verification++;
    confirmed = Object.create(null);
    billingLinks = Object.create(null);
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(BILLING_KEY);
    } catch (e) {}
  }
  var forget = $('[data-forget]');
  if (forget) forget.addEventListener('click', function () {
    clearLinks();
    location.replace(location.pathname);
  });
  var ALL_ACCESS = ['biblioteca', 'escuela', 'club', 'club-anual', 'club-sofia'];

  function tokens() {
    try {
      var list = JSON.parse(savedValue(KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (t) { return typeof t === 'string'; }) : [];
    } catch (e) { return []; }
  }
  function saveTokens(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} }
  function saveToken(t) {
    var all = tokens();
    if (t && all.indexOf(t) < 0) {
      all.push(t);
      saveTokens(all);
    }
  }
  function removeToken(t) {
    saveTokens(tokens().filter(function (x) { return x !== t; }));
  }
  // Never decode product grants in the browser. A stored link can survive an
  // outage, but only the server's current subset may unlock a reader or print.
  function productsIn(token) { return confirmed[token] || []; }
  function accessMap() {
    var map = {};
    tokens().forEach(function (t) {
      productsIn(t).forEach(function (p) { map[p] = t; });
    });
    return map;
  }
  function hasAllAccess(map) {
    return ALL_ACCESS.some(function (id) { return Boolean(map[id]); });
  }
  function hasAccess(themeId, packId) {
    var map = accessMap();
    if (hasAllAccess(map)) return true;
    var pid = packId || (themeId ? 'pack-' + themeId : '');
    return Boolean(pid && map[pid]);
  }
  function refreshLockTags() {
    $$('.book[data-free="0"]').forEach(function (b) {
      var tag = $('[data-lock-tag]', b);
      if (!tag) return;
      var unlocked = hasAccess(b.getAttribute('data-theme'), b.getAttribute('data-pack'));
      tag.textContent = unlocked ? 'Unlocked ✓' : 'Club';
      tag.className = unlocked ? 'tag unlocked' : 'tag club';
    });
    var reader = $('.reader[data-free="0"]');
    if (reader) {
      var rTag = $('[data-lock-tag]', reader);
      if (rTag) {
        var open = hasAccess(reader.getAttribute('data-theme'), reader.getAttribute('data-pack'));
        rTag.textContent = open ? 'Unlocked ✓' : 'Preview';
        rTag.className = open ? 'tag unlocked' : 'tag club';
      }
    }
  }

  function verify() {
    var run = ++verification;
    var current = Object.create(null);
    var plans = Object.create(null);
    var unavailable = false;
    return Promise.all(tokens().map(function (t) {
      return post('/api/verify', { t: t }).then(function (r) {
        if (run !== verification) return;
        if (!r.ok) { unavailable = true; return; }
        if (!r.data.valid) { removeToken(t); return; }
        if (r.data.incomplete) unavailable = true;
        current[t] = r.data.products;
        (r.data.billing || []).forEach(function (plan) { plans[plan.id] = {plan:plan, token:t}; });
      });
    })).then(function () {
      if (run !== verification) return;
      confirmed = current;
      refreshForgetButton();
      if (thanks) renderOwned($('[data-owned]', thanks));
      refreshLockTags();
      window.dispatchEvent(new CustomEvent('beibei-access-change'));
      if (mine) {
        var any = renderOwned($('[data-owned]', mine));
        billingLinks = plans;
        var select = $('[data-billing]', mine);
        var previous = select.value;
        select.replaceChildren();
        Object.keys(plans).sort().forEach(function (id) {
          var plan = plans[id].plan;
          var label = plan.product + ' · ' + new Date(plan.created * 1000).toLocaleDateString() + ' · ' +
            id.slice(0, 6) + (plan.active ? ' · active' : ' · access paused');
          select.add(new Option(label, id));
        });
        if (plans[previous]) select.value = previous;
        $('[data-none]', mine).hidden = any || !!select.length || unavailable;
        $('[data-member]', mine).hidden = !select.length;
        var note = $('[data-verify-note]', mine);
        if (!note) {
          note = document.createElement('p');
          note.setAttribute('data-verify-note', '');
          note.setAttribute('role', 'status');
          mine.prepend(note);
        }
        note.textContent = unavailable ? 'We could not confirm every purchase. Reconnect and reload. Your links are saved.' : '';
      }
    });
  }

  window.__beibeiAccess = {
    tokens: tokens,
    saveToken: saveToken,
    productsIn: productsIn,
    accessMap: accessMap,
    hasAccess: hasAccess,
    hasSofia: function () {
      var map = accessMap();
      return Boolean(map['club-sofia'] || map.escuela);
    },
    sofiaToken: function () {
      var map = accessMap();
      return map['club-sofia'] || map.escuela || '';
    },
    verify: verify,
  };

  refreshLockTags();
  if (!$('[data-mine]') && !$('[data-thanks]')) verify();
  window.addEventListener('pageshow', function (e) { if (e.persisted) verify(); });
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === SESSION_KEY || (e.key === KEY && !e.newValue)) {
      try { sessionStorage.removeItem(BILLING_KEY); } catch (err) {}
      if (passport || thanks) { location.replace(location.pathname); return; }
    }
    if (!e.key || e.key === KEY || e.key === SESSION_KEY) verify();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) verify(); });

  /* ---- Email sign-up ---- */
  $$('form[data-signup]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = $('.msg', form);
      var btn = $('button', form);
      btn.disabled = true;
      msg.className = 'msg';
      msg.textContent = 'Un momento…';
      post('/api/subscribe', { email: form.email.value, name: form.name ? form.name.value : '', website: form.website.value }).then(function (r) {
        btn.disabled = false;
        if (r.ok) {
          msg.className = 'msg ok';
          msg.innerHTML = '¡Listo! You are on the list. <a href="/muestra/">Open your free printable book →</a>';
          form.reset();
          track('sign_up', { method: 'email' });
        } else {
          msg.className = 'msg bad';
          msg.textContent = r.data.error || 'Something went wrong. Please try again.';
        }
      });
    });
  });

  /* ---- Buy buttons ---- */
  $$('[data-buy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Opening checkout…';
      track('begin_checkout', { item_id: btn.getAttribute('data-buy') });
      post('/api/checkout', { product: btn.getAttribute('data-buy'), returnPath: location.pathname }).then(function (r) {
        if (r.ok && r.data.url) { window.location.href = r.data.url; return; }
        btn.disabled = false;
        btn.textContent = label;
        alert(r.data.error || 'We could not open the checkout. Please try again.');
      });
    });
  });

  /* ---- Stars on books this child has finished (saved in this browser) ---- */
  var read = [];
  try { read = JSON.parse(localStorage.getItem('beibei-libros-read') || '[]'); } catch (e) {}
  $$('.book').forEach(function (b) {
    var m = b.getAttribute('href').match(/\/libros\/([^/]+)\//);
    if (m && read.indexOf(m[1]) >= 0) b.classList.add('done');
  });
  var prog = $('[data-progress]');
  if (prog && read.length) {
    prog.hidden = false;
    prog.innerHTML = '⭐ You have read ' + read.length + (read.length === 1 ? ' book' : ' books') + '. <a href="/progreso/">Open your reading passport →</a>';
  }

  /* ---- Library filters ---- */
  var lib = $('[data-library]');
  if (lib) {
    var query = new URLSearchParams(location.search);
    var state = {
      access: query.get('gratis') === '1' ? 'free' : 'all',
      theme: query.get('tema') || 'all',
      level: query.get('nivel') || 'all',
      text: '',
    };
    var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); };
    var apply = function () {
      var shown = 0;
      $$('.book', lib).forEach(function (b) {
        var ok = (state.access === 'all' || b.getAttribute('data-free') === '1') &&
          (state.theme === 'all' || b.getAttribute('data-theme') === state.theme) &&
          (state.level === 'all' || b.getAttribute('data-level') === state.level) &&
          (!state.text || b.getAttribute('data-words').indexOf(state.text) >= 0);
        b.hidden = !ok;
        if (ok) shown++;
      });
      $$('[data-filter]').forEach(function (btn) {
        btn.setAttribute('aria-pressed', state[btn.getAttribute('data-filter')] === btn.value);
      });
      $('.empty-note').style.display = shown ? 'none' : 'block';
      $('[data-count]').textContent = shown;
    };
    $$('[data-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () { state[btn.getAttribute('data-filter')] = btn.value; apply(); });
    });
    var search = $('[data-search]');
    if (search) search.addEventListener('input', function () { state.text = plain(search.value); apply(); });
    apply();
  }

  /* ---- Reading Passport & Certificate (/progreso/) ---- */
  var passport = $('[data-passport]');
  if (passport) {
    var pData = JSON.parse($('#passport-data').textContent);
    var bySlug = {};
    pData.books.forEach(function (b) { bySlug[b.slug] = b; });
    var wordCards = read.reduce(function (sum, s) { return sum + (bySlug[s] ? bySlug[s].vocabCount : 0); }, 0);
    var streakObj = {};
    try { streakObj = JSON.parse(localStorage.getItem('beibei-libros-streak') || '{}'); } catch (e) {}
    var streakCount = Number(streakObj.count || (read.length ? 1 : 0));

    var themeCounts = {};
    read.forEach(function (s) {
      var b = bySlug[s];
      if (b) themeCounts[b.theme] = (themeCounts[b.theme] || 0) + 1;
    });
    var themesStarted = Object.keys(themeCounts).length;

    $('[data-stat-books]', passport).textContent = read.length;
    $('[data-stat-words]', passport).textContent = wordCards;
    $('[data-stat-streak]', passport).textContent = streakCount;
    $('[data-stat-themes]', passport).textContent = themesStarted + ' / ' + pData.themes.length;

    var shelf = $('[data-badge-shelf]', passport);
    shelf.innerHTML = pData.themes.map(function (t) {
      var done = themeCounts[t.id] || 0;
      var cls = done >= t.total ? 'badge-card mastered' : done > 0 ? 'badge-card started' : 'badge-card';
      return '<a class="' + cls + '" href="/temas/' + t.id + '/" style="--c:' + t.color + '">' +
        '<span class="b-em">' + t.emoji + '</span><b>' + t.en + '</b><small>' + done + ' / ' + t.total + ' books</small></a>';
    }).join('');

    var recs = pData.books.filter(function (b) { return read.indexOf(b.slug) < 0; })
      .sort(function (a, b) {
        var aOpen = a.free || hasAccess(a.theme);
        var bOpen = b.free || hasAccess(b.theme);
        if (aOpen !== bOpen) return aOpen ? -1 : 1;
        return a.level - b.level;
      }).slice(0, 6);
    $('[data-next-books]', passport).innerHTML = recs.map(function (b) {
      var badge = b.free ? '<span class="tag free">Free</span>' : hasAccess(b.theme) ? '<span class="tag unlocked">Unlocked ✓</span>' : '<span class="tag club">Club</span>';
      return '<a class="book" href="/libros/' + b.slug + '/"><div class="cov">' + b.emoji + '</div><div class="meta"><b>' + b.title + '</b><small>' + b.titleEn + '</small><div class="tags"><span class="lvl">Nivel ' + b.level + '</span>' + badge + '</div></div></a>';
    }).join('');

    var nameInput = $('[data-child-name]', passport);
    var certName = $('[data-cert-name]', passport);
    var certStats = $('[data-cert-stats]', passport);
    var certDate = $('[data-cert-date]', passport);
    var savedName = '';
    try { savedName = localStorage.getItem('beibei-libros-child') || ''; } catch (e) {}
    if (savedName) nameInput.value = savedName;
    var updateCert = function () {
      var nm = nameInput.value.trim() || 'Little Reader';
      certName.textContent = nm;
      certStats.textContent = 'has finished ' + read.length + (read.length === 1 ? ' Spanish read-along.' : ' Spanish read-alongs.');
      certDate.textContent = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    };
    nameInput.addEventListener('input', function () {
      try { localStorage.setItem('beibei-libros-child', nameInput.value.trim()); } catch (e) {}
      updateCert();
    });
    $('[data-cert-print]', passport).addEventListener('click', function () { window.print(); });
    updateCert();

    /* Adult sign-in restores purchases, not a child profile. */
    var urlParams = new URLSearchParams(location.hash.slice(1));
    if (!urlParams.has('session')) urlParams = new URLSearchParams(location.search);
    var ses = urlParams.get('session');
    var tok = urlParams.get('t');
    var proof = urlParams.get('billing');
    if (ses || tok || proof) history.replaceState(null, '', location.pathname);
    var savedSession = ses || savedValue(SESSION_KEY);
    var syncStatus = $('[data-sync-status]', passport);
    if (savedSession) {
      post('/api/sync', { session: savedSession }).then(function (r) {
        if (!syncStatus || !r.ok) return;
        if (ses) {
          clearLinks();
          if (tok) saveToken(tok);
          try {
            localStorage.setItem(SESSION_KEY, ses);
            if (proof) sessionStorage.setItem(BILLING_KEY, proof);
          } catch (e) {}
          verify();
        }
        refreshForgetButton();
        syncStatus.hidden = false;
        $('[data-signed-in]', passport).hidden = false;
        syncStatus.textContent = 'Signed in as ' + r.data.email + '. Reading progress stays in this browser.' +
          (ses && urlParams.get('incomplete') === '1' ? ' We could not verify every purchase. Sign in again later for the missing items.' : '');
      });
    }
  }

  /* ---- Magic-link sign-in form ---- */
  $$('form[data-auth-form]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = $('.msg', form);
      var btn = $('button', form);
      btn.disabled = true;
      msg.className = 'msg';
      msg.textContent = 'Sending link…';
      post('/api/auth', { email: form.email.value }).then(function (r) {
        btn.disabled = false;
        msg.className = 'msg ' + (r.ok ? 'ok' : 'bad');
        msg.textContent = r.ok ? 'Check your inbox for your one-click sign-in link!' : (r.data.error || 'Could not send link.');
      });
    });
  });

  /* ---- School QR Poster Portal (/escuelas/portal/) ---- */
  var portal = $('[data-school-portal]');
  if (portal) {
    var schoolIn = $('[data-portal-school]', portal);
    var campusIn = $('[data-portal-campus]', portal);
    var targetSel = $('[data-portal-target]', portal);
    var qrBox = $('[data-qr-box]', portal);
    var updatePoster = function () {
      $('[data-poster-school]', portal).textContent = schoolIn.value.trim() || 'Your Preschool';
      $('[data-poster-campus]', portal).textContent = campusIn.value.trim() || 'Spanish Reading';
      var opt = targetSel.options[targetSel.selectedIndex];
      $('[data-poster-target-label]', portal).textContent = opt ? opt.textContent : '';
      var fullUrl = location.origin + targetSel.value;
      $('[data-poster-url]', portal).textContent = fullUrl;
      if (window.makeQrSvg) qrBox.innerHTML = window.makeQrSvg(fullUrl, 210);
    };
    schoolIn.addEventListener('input', updatePoster);
    campusIn.addEventListener('input', updatePoster);
    targetSel.addEventListener('change', updatePoster);
    $('[data-portal-print]', portal).addEventListener('click', function () { window.print(); });
    window.addEventListener('load', updatePoster);
    updatePoster();
  }

  /* ---- Owned packs rendering ---- */
  function renderOwned(el) {
    var catalog = JSON.parse($('#catalog').textContent);
    var map = accessMap();
    var all = map.biblioteca || map.escuela || map.club || map['club-anual'] || map['club-sofia'];
    var html = catalog.filter(function (p) { return map[p.id] || all; }).map(function (p) {
      var t = encodeURIComponent(map[p.id] || all);
      var base = '/api/pack?product=' + p.id + '&t=' + t;
      return '<div class="box"><h3>' + p.emoji + ' ' + p.name + '</h3>' +
        '<div class="row"><a class="btn small" href="' + base + '" target="_blank" rel="noopener">🖨 Print the whole pack</a></div>' +
        '<p style="margin:14px 0 6px">Or print one book at a time:</p><ul>' +
        p.books.map(function (b) { return '<li><a href="' + base + '&book=' + b.slug + '" target="_blank" rel="noopener">' + b.title + '</a></li>'; }).join('') +
        '</ul></div>';
    }).join('');
    el.innerHTML = html;
    return Boolean(html);
  }

  /* Thank-you page: confirm the payment, then unlock. */
  var thanks = $('[data-thanks]');
  if (thanks) {
    var params = new URLSearchParams(location.search);
    var id = params.get('session_id');
    var nextPath = params.get('next') || '';
    var safeNext = /^\/(libros|temas)\/[a-z0-9-]+\/?$/.test(nextPath) ? nextPath : '';
    var status = $('[data-status]', thanks);
    if (!id) { status.innerHTML = 'No order found here. <a href="/mis-compras/">Find my purchases</a>'; }
    else fetch('/api/access?session_id=' + encodeURIComponent(id)).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, data: j }; }); }).then(function (r) {
      if (!r.ok) { status.className = 'msg bad'; status.textContent = r.data.error || 'We could not confirm the payment.'; return; }
      saveToken(r.data.token);
      confirmed[r.data.token] = [r.data.product];
      history.replaceState(null, '', location.pathname);
      status.className = 'msg ok';
      status.textContent = '¡Gracias! Your access is unlocked.' + (r.data.emailed
        ? ' We also emailed your link to ' + r.data.email + '.'
        : ' We could not confirm email delivery. Save your materials now, or use My purchases to recover access.');
      var nextCta = $('[data-next-cta]', thanks);
      if (nextCta && safeNext) {
        nextCta.hidden = false;
        nextCta.innerHTML = '<a class="btn" href="' + safeNext + '">📖 Continue reading your book →</a>';
      }
      renderOwned($('[data-owned]', thanks));
      verify().then(function () { renderOwned($('[data-owned]', thanks)); });
    }).catch(function () { status.className = 'msg bad'; status.textContent = 'No connection. Refresh this page to try again.'; });
  }

  /* My purchases page */
  var mine = $('[data-mine]');
  if (mine) {
    var t = new URLSearchParams(location.search).get('t');
    if (t) { saveToken(t); history.replaceState(null, '', location.pathname); }
    verify();
    $('[data-portal]', mine).addEventListener('click', function () {
      var note = $('[data-portal-msg]', mine);
      note.textContent = 'Un momento…';
      var choice = $('[data-billing]', mine).value;
      if (!billingLinks[choice]) return;
      post('/api/portal', { t: billingLinks[choice].token, order: choice, billing: savedValue(BILLING_KEY, true) }).then(function (r) {
        if (r.ok && r.data.url) { window.location.href = r.data.url; return; }
        note.className = 'msg bad';
        note.textContent = r.data.error || 'Please try again.';
      });
    });
    var form = $('form[data-restore]');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = $('.msg', form);
      msg.className = 'msg';
      msg.textContent = 'Un momento…';
      post('/api/restore', { email: form.email.value }).then(function (r) {
        msg.className = 'msg ' + (r.ok ? 'ok' : 'bad');
        msg.textContent = r.ok ? 'If that email has purchases, a link is on its way. Check your inbox in a minute.' : (r.data.error || 'Please try again.');
      });
    });
  }
})();
