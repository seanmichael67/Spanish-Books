/* The book reader: turns pages, plays the recorded audio, lets children
   tap a word to hear it, and respects freemium / member access. */
(function () {
  var reader = document.querySelector('.reader');
  if (!reader) return;
  document.documentElement.classList.add('js');

  var pages = [].slice.call(reader.querySelectorAll('.pg'));
  var dots = reader.querySelector('.dots');
  var prev = reader.querySelector('[data-prev]');
  var next = reader.querySelector('[data-next]');
  var listen = reader.querySelector('[data-listen]');
  var auto = reader.querySelector('[data-auto]');
  var english = reader.querySelector('[data-english]');
  var paywall = reader.querySelector('[data-paywall]');
  var player = new Audio();
  var current = 0;
  var gatedAt = null;
  var slug = reader.getAttribute('data-book');
  var themeId = reader.getAttribute('data-theme') || '';
  var packId = reader.getAttribute('data-pack') || '';
  var isFree = reader.getAttribute('data-free') === '1';
  var previewLimit = Number(reader.getAttribute('data-preview-pages') || 2);

  function canReadAll() {
    if (isFree) return true;
    if (window.__beibeiAccess && window.__beibeiAccess.hasAccess(themeId, packId)) return true;
    return false;
  }

  function track(name, extra) {
    if (window.gtag) window.gtag('event', name, Object.assign({ book: slug }, extra || {}));
  }

  pages.forEach(function (_, idx) {
    var dot = document.createElement('i');
    dot.addEventListener('click', function () { show(idx, idx > current ? 1 : -1); });
    dots.appendChild(dot);
  });

  /* ---- Reading helpers: slower voice and "my turn" (remembered in this browser) ---- */
  var slowBtn = reader.querySelector('[data-slow]');
  var turnBtn = reader.querySelector('[data-turn]');
  var turnNote = reader.querySelector('[data-turn-note]');
  var turnTimer = null;
  var clipTimer = null;
  function remembered(key) { try { return localStorage.getItem('beibei-libros-' + key) === '1'; } catch (e) { return false; } }
  function remember(key, on) { try { localStorage.setItem('beibei-libros-' + key, on ? '1' : '0'); } catch (e) {} }
  function pressed(btn) { return btn.getAttribute('aria-pressed') === 'true'; }
  function turnOn() { return pressed(turnBtn); }
  function speed() { return pressed(slowBtn) ? 0.75 : 1; }
  [[slowBtn, 'slow'], [turnBtn, 'turn']].forEach(function (pair) {
    var btn = pair[0];
    btn.setAttribute('aria-pressed', remembered(pair[1]));
    btn.addEventListener('click', function () {
      var on = !pressed(btn);
      btn.setAttribute('aria-pressed', on);
      remember(pair[1], on);
      player.playbackRate = speed();
      track('helper_' + pair[1], { on: on });
    });
  });

  /* ---- Word-by-word highlighting ----
     Each Spanish word is wrapped in a small box so it can light up while it is
     spoken. The page text itself is untouched in the HTML that Google reads. */
  var hasLetter = /[A-Za-zÀ-ÿ0-9]/;
  function wrapWords(node) {
    [].slice.call(node.childNodes).forEach(function (child) {
      if (child.nodeType === 3) {
        var frag = document.createDocumentFragment();
        child.nodeValue.split(/(\s+)/).forEach(function (piece) {
          if (hasLetter.test(piece)) {
            var span = document.createElement('span');
            span.className = 'w';
            span.textContent = piece;
            frag.appendChild(span);
          } else if (piece && /\S/.test(piece)) {
            var before = frag.lastChild || child.previousSibling;
            if (before && before.nodeType === 1) {
              var glue = document.createElement('span');
              glue.className = 'nb';
              before.parentNode.insertBefore(glue, before);
              glue.appendChild(before);
              glue.appendChild(document.createTextNode(piece));
            } else frag.appendChild(document.createTextNode(piece));
          } else if (piece) frag.appendChild(document.createTextNode(piece));
        });
        node.replaceChild(frag, child);
      } else if (child.nodeType === 1) {
        if (/\s/.test(child.textContent.trim())) wrapWords(child); else child.classList.add('w');
      }
    });
  }
  pages.forEach(function (pg) {
    var es = pg.querySelector('.txt .es');
    if (!es) return;
    wrapWords(es);
    pg.words = [].slice.call(es.querySelectorAll('.w'));
    var raw = pg.getAttribute('data-t');
    var times = raw ? raw.split(',').map(function (x) { return x.split('-').map(Number); }) : null;
    pg.times = times && times.length === pg.words.length ? times : null;
  });

  var ticking = null;
  function clearWords() {
    if (ticking) cancelAnimationFrame(ticking);
    ticking = null;
    reader.querySelectorAll('.w.now, .en.now').forEach(function (el) { el.classList.remove('now'); });
  }
  function lightWord(pg, index) {
    pg.words.forEach(function (w, n) { w.classList.toggle('now', n === index); });
  }
  function follow(pg) {
    if (!pg.times) return;
    var last = pg.times[pg.times.length - 1][1];
    var en = pg.querySelector('.txt .en');
    (function tick() {
      var t = player.currentTime * 1000;
      var index = -1;
      for (var n = 0; n < pg.times.length; n++) if (t >= pg.times[n][0] - 40) index = n;
      if (t > last + 120) index = -1;
      if (turnOn() && !pg.turnDone && t > last + 250 && !player.paused) {
        pg.turnDone = true;
        player.pause();
        var es = pg.querySelector('.txt .es');
        es.classList.add('your-turn');
        turnNote.hidden = false;
        turnTimer = setTimeout(function () {
          es.classList.remove('your-turn');
          turnNote.hidden = true;
          var p = player.play();
          if (p && p.catch) p.catch(function () {});
        }, 1400 + 700 * pg.words.length);
      }
      lightWord(pg, index);
      if (en) en.classList.toggle('now', t > last + 1400);
      ticking = requestAnimationFrame(tick);
    })();
  }

  function stop() {
    player.pause();
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    listen.classList.remove('playing');
    reader.querySelectorAll('.say').forEach(function (el) { el.classList.remove('say'); });
    clearWords();
    clearTimeout(turnTimer);
    clearTimeout(clipTimer);
    turnNote.hidden = true;
    reader.querySelectorAll('.your-turn').forEach(function (el) { el.classList.remove('your-turn'); });
  }

  function say(src, text, done, pg) {
    stop();
    function fallback() {
      if (!window.speechSynthesis || !text) { if (done) done(); return; }
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'es-MX';
      u.rate = 0.8 * speed();
      u.onend = u.onerror = function () { clearWords(); if (done) done(); };
      if (pg && pg.words) u.onboundary = function (e) { lightWord(pg, text.slice(0, e.charIndex).split(/\s+/).filter(function (x) { return hasLetter.test(x); }).length); };
      window.speechSynthesis.speak(u);
    }
    if (!src) return fallback();
    player.src = src;
    player.preservesPitch = true;
    player.playbackRate = speed();
    if (pg) pg.turnDone = false;
    player.onended = function () { clearWords(); if (done) done(); };
    player.onplaying = function () { clearWords(); if (pg) follow(pg); };
    player.onerror = fallback;
    var p = player.play();
    if (p && p.catch) p.catch(function () { if (done) done(); });
  }

  function playPage() {
    if (paywall && !paywall.hidden) return;
    var pg = pages[current];
    var text = pg.getAttribute('data-say');
    if (!text) return;
    say(pg.getAttribute('data-audio'), text, function () { listen.classList.remove('playing'); }, pg);
    listen.classList.add('playing');
  }

  function show(i, dir) {
    if (i < 0 || i >= pages.length) return;
    stop();
    if (reader.classList.contains('gaming')) { reader.classList.remove('gaming'); queue = []; target = null; ask.textContent = ''; gameBtn.hidden = false; }

    if (!canReadAll() && i > previewLimit) {
      gatedAt = i;
      if (paywall) paywall.hidden = false;
      prev.disabled = false;
      next.disabled = true;
      listen.style.visibility = 'hidden';
      track('paywall_shown', { page: i + 1 });
      return;
    }

    gatedAt = null;
    if (paywall) paywall.hidden = true;
    pages[current].classList.remove('on');
    current = i;
    pages[current].style.setProperty('--dx', (dir < 0 ? -18 : 18) + 'px');
    pages[current].classList.add('on');
    [].forEach.call(dots.children, function (d, n) { d.classList.toggle('on', n === current); });
    prev.disabled = current === 0;
    next.disabled = current === pages.length - 1;
    listen.style.visibility = pages[current].getAttribute('data-say') ? 'visible' : 'hidden';
    if (dir && auto.checked) playPage();
    if (dir) track('book_page', { page: current + 1 });
    if (current === pages.length - 1) { track('book_finished'); markRead(); }
  }

  window.addEventListener('beibei-access-change', function () {
    if (canReadAll() && paywall && !paywall.hidden) {
      show(gatedAt || previewLimit + 1, 1);
    } else if (!canReadAll() && current > previewLimit) {
      show(previewLimit + 1, 1);
    }
  });

  prev.addEventListener('click', function () {
    if (paywall && !paywall.hidden) {
      paywall.hidden = true;
      show(current, -1);
      return;
    }
    show(current - 1, -1);
  });
  next.addEventListener('click', function () { show(current + 1, 1); });
  listen.addEventListener('click', function () {
    if (listen.classList.contains('playing')) stop(); else playPage();
  });

  english.addEventListener('change', function () { reader.classList.toggle('no-en', !english.checked); });

  /* ---- Full-screen book mode ("Leer en grande") ---- */
  var fullBtn = reader.querySelector('[data-full]');
  var closeBtn = reader.querySelector('[data-close]');
  function setFull(on) {
    reader.classList.toggle('full', on);
    document.documentElement.classList.toggle('reading', on);
    closeBtn.hidden = !on;
    if (on) {
      if (reader.requestFullscreen) reader.requestFullscreen().catch(function () {});
      track('full_screen');
      if (auto.checked && current > 0) playPage();
    } else if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
  }
  if (fullBtn) {
    fullBtn.addEventListener('click', function () { setFull(true); });
    closeBtn.addEventListener('click', function () { setFull(false); });
    document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && reader.classList.contains('full')) setFull(false); });
  }

  document.addEventListener('keydown', function (e) {
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'ArrowRight') show(current + 1, 1);
    if (e.key === 'ArrowLeft') prev.click();
    if (e.key === 'Escape' && reader.classList.contains('full')) setFull(false);
    if (e.key === ' ' && reader.classList.contains('full')) { e.preventDefault(); if (listen.classList.contains('playing')) stop(); else playPage(); }
  });

  var startX = null;
  var stage = reader.querySelector('.stage');
  stage.addEventListener('touchstart', function (e) { startX = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', function (e) {
    if (startX === null) return;
    var dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) {
      if (dx < 0) show(current + 1, 1); else prev.click();
    }
    startX = null;
  });

  /* Remember finished books & reading streak in this browser. */
  function markRead() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem('beibei-libros-read') || '[]'); } catch (e) {}
    if (list.indexOf(slug) < 0) list.push(slug);
    try { localStorage.setItem('beibei-libros-read', JSON.stringify(list)); } catch (e) {}

    try {
      var now = new Date();
      var today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
      var yestDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      var yest = yestDate.getFullYear() + '-' + String(yestDate.getMonth() + 1).padStart(2, '0') + '-' + String(yestDate.getDate()).padStart(2, '0');
      var st = JSON.parse(localStorage.getItem('beibei-libros-streak') || '{}');
      var count = Number(st.count || 0);
      if (st.lastDate === today) count = Math.max(1, count);
      else if (st.lastDate === yest) count = count + 1;
      else count = 1;
      localStorage.setItem('beibei-libros-streak', JSON.stringify({ count: count, lastDate: today }));
    } catch (e) {}

    var out = reader.querySelector('[data-read-count]');
    if (out) out.textContent = '⭐ ' + list.length + (list.length === 1 ? ' book' : ' books') + ' read so far!';
  }

  /* The word game: "¿Dónde está…?" */
  var gameBtn = reader.querySelector('[data-game]');
  var ask = reader.querySelector('[data-ask]');
  var stars = reader.querySelector('[data-stars]');
  var cards = [].slice.call(reader.querySelectorAll('.vcard'));
  var queue = [];
  var target = null;

  function nextWord() {
    target = queue.shift() || null;
    if (!target) {
      reader.classList.remove('gaming');
      cards.forEach(function (c) { c.classList.remove('found'); });
      ask.textContent = '¡Muy bien! 🎉';
      gameBtn.textContent = '🎮 Jugar otra vez';
      gameBtn.hidden = false;
      track('game_finished');
      return;
    }
    ask.textContent = '¿Dónde está «' + target.getAttribute('data-word') + '»?';
    say(target.getAttribute('data-word-audio'), target.getAttribute('data-word'));
  }

  if (gameBtn) gameBtn.addEventListener('click', function () {
    queue = cards.slice().sort(function () { return Math.random() - 0.5; });
    cards.forEach(function (c) { c.classList.remove('found'); });
    stars.textContent = '';
    reader.classList.add('gaming');
    gameBtn.hidden = true;
    track('game_start');
    nextWord();
  });

  /* ---- Interactive Syllable Builder Mini-Game ("Arma la palabra") ---- */
  var sylGameBtn = reader.querySelector('[data-syl-game]');
  var sylStage = reader.querySelector('[data-syl-stage]');
  if (sylGameBtn && sylStage) {
    var sylQueue = [];
    var sylIdx = 0;
    var sylChoices = [];
    cards.forEach(function (c) {
      var w = c.getAttribute('data-word') || '';
      var imgEl = c.querySelector('img');
      var pre = c.getAttribute('data-prefix');
      if (pre && w.indexOf(pre) === 0 && w.length > pre.length) {
        if (sylChoices.indexOf(pre) < 0) sylChoices.push(pre);
        sylQueue.push({ word: w, prefix: pre, rest: w.slice(pre.length), img: imgEl ? imgEl.src : '', audio: c.getAttribute('data-word-audio') || '' });
      }
    });
    function renderSylRound() {
      if (sylIdx >= sylQueue.length) {
        sylStage.innerHTML = '<p class="syl-done">🎉 ¡Excelente! Built all ' + sylQueue.length + ' words!</p>';
        sylGameBtn.textContent = '🧩 Play again';
        sylGameBtn.hidden = false;
        track('syllable_game_finished');
        return;
      }
      var item = sylQueue[sylIdx];
      var tiles = sylChoices.slice().sort(function () { return Math.random() - 0.5; });
      sylStage.innerHTML = (item.img ? '<img class="syl-pic" src="' + item.img + '" alt="">' : '') +
        '<div class="syl-word"><span class="syl-blank" data-syl-blank>?</span><span>' + item.rest + '</span></div>' +
        '<div class="syl-tiles">' + tiles.map(function (t) { return '<button type="button" class="btn small alt" data-syl-pick="' + t + '">' + t + '</button>'; }).join('') + '</div>';
      sylStage.querySelectorAll('[data-syl-pick]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var pick = btn.getAttribute('data-syl-pick');
          if (pick === item.prefix) {
            sylStage.querySelector('[data-syl-blank]').textContent = item.prefix;
            sylStage.querySelector('[data-syl-blank]').classList.add('ok');
            say(item.audio, item.word);
            sylIdx++;
            setTimeout(renderSylRound, 800);
          } else {
            btn.classList.add('nope');
          }
        });
      });
    }
    sylGameBtn.addEventListener('click', function () {
      if (!sylQueue.length) return;
      sylIdx = 0;
      sylStage.hidden = false;
      sylGameBtn.hidden = true;
      renderSylRound();
      track('syllable_game_start');
    });
  }

  /* ---- Talk with Sofia AI Companion on Badge page ---- */
  var sofiaBox = reader.querySelector('[data-sofia]');
  if (sofiaBox) {
    var sofiaLog = sofiaBox.querySelector('[data-sofia-log]');
    var sofiaForm = sofiaBox.querySelector('[data-sofia-form]');
    var sofiaInput = sofiaForm.querySelector('input[name="message"]');
    var sofiaMic = sofiaBox.querySelector('[data-sofia-mic]');
    var sofiaUpgrade = sofiaBox.querySelector('[data-sofia-upgrade]');
    var sofiaTurn = 0;
    var sofiaHistory = [];

    function appendMsg(who, text) {
      var p = document.createElement('p');
      p.className = 's-msg ' + who;
      p.textContent = text;
      sofiaLog.appendChild(p);
      sofiaLog.scrollTop = sofiaLog.scrollHeight;
    }

    function sendToSofia(msg) {
      var clean = String(msg || '').trim();
      if (!clean) return;
      sofiaTurn += 1;
      appendMsg('kid', clean);
      sofiaHistory.push({ role: 'user', content: clean });
      var tok = window.__beibeiAccess && window.__beibeiAccess.sofiaToken ? window.__beibeiAccess.sofiaToken() : '';
      fetch('/api/sofia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: slug, message: clean, turn: sofiaTurn, history: sofiaHistory, t: tok }),
      }).then(function (r) { return r.json(); }).then(function (data) {
        if (data && data.reply) {
          appendMsg('bot', data.reply);
          sofiaHistory.push({ role: 'assistant', content: data.reply });
          if (window.speechSynthesis && !data.gated) {
            var u = new SpeechSynthesisUtterance(data.reply);
            u.lang = 'es-MX';
            u.rate = 0.88;
            window.speechSynthesis.speak(u);
          }
        }
        if (data && data.gated) {
          sofiaUpgrade.hidden = false;
          sofiaForm.hidden = true;
        }
      }).catch(function () {
        appendMsg('bot', '¡Muy bien! Try saying another word from the book.');
      });
    }

    sofiaForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = sofiaInput.value;
      sofiaInput.value = '';
      sendToSofia(v);
    });
    sofiaBox.querySelectorAll('[data-sofia-say]').forEach(function (chip) {
      chip.addEventListener('click', function () { sendToSofia(chip.getAttribute('data-sofia-say')); });
    });
    var Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (Rec && sofiaMic) {
      sofiaMic.hidden = false;
      sofiaMic.addEventListener('click', function () {
        var rec = new Rec();
        rec.lang = 'es-MX';
        rec.interimResults = false;
        rec.onresult = function (ev) {
          var said = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
          if (said) sendToSofia(said);
        };
        rec.start();
      });
    }
  }

  reader.addEventListener('click', function (e) {
    var w = e.target.closest('.txt .es .w');
    if (!w || w.hasAttribute('data-word') || w.closest('[data-word]')) return;
    var pg = pages[current];
    var n = pg.words ? pg.words.indexOf(w) : -1;
    var src = pg.getAttribute('data-audio');
    if (n < 0) return;
    stop();
    if (!pg.times || !src) {
      if (window.speechSynthesis) { var u = new SpeechSynthesisUtterance(w.textContent); u.lang = 'es-MX'; u.rate = 0.8 * speed(); window.speechSynthesis.speak(u); }
      return;
    }
    var from = Math.max(0, pg.times[n][0] - 60) / 1000;
    var to = (n + 1 < pg.times.length ? Math.min(pg.times[n][1] + 80, pg.times[n + 1][0]) : pg.times[n][1] + 120) / 1000;
    var go = function () {
      player.onplaying = null;
      player.onended = null;
      player.playbackRate = speed();
      player.currentTime = from;
      w.classList.add('now');
      var p = player.play();
      if (p && p.catch) p.catch(function () {});
      clipTimer = setTimeout(function () { player.pause(); w.classList.remove('now'); }, ((to - from) / speed()) * 1000 + 60);
    };
    if (player.src && player.src.indexOf(src) >= 0 && player.readyState >= 1) go();
    else { player.src = src; player.onloadedmetadata = function () { player.onloadedmetadata = null; go(); }; }
    track('word_tap', { word: w.textContent });
  });

  reader.addEventListener('click', function (e) {
    var el = e.target.closest('[data-word]');
    if (!el) return;
    if (reader.classList.contains('gaming') && el.classList.contains('vcard')) {
      if (el === target) {
        el.classList.add('found');
        stars.textContent += '⭐';
        setTimeout(nextWord, 700);
      } else if (!el.classList.contains('found')) {
        el.classList.remove('nope');
        void el.offsetWidth;
        el.classList.add('nope');
        say(target.getAttribute('data-word-audio'), target.getAttribute('data-word'));
      }
      return;
    }
    say(el.getAttribute('data-word-audio'), el.getAttribute('data-word'), function () { el.classList.remove('say'); });
    el.classList.add('say');
    track('word_tap', { word: el.getAttribute('data-word') });
  });

  show(0, 0);
})();
