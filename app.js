(function () {
  'use strict';

  var V = window.VOCAB || {};
  var CET4 = V.cet4 || [];
  var CET6 = V.cet6 || [];
  var cet4Set = Object.create(null);
  CET4.forEach(function (w) { cet4Set[w.w.toLowerCase()] = true; });

  var STORE_KEY = 'cetVocab.v1';
  var SPEAKER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.2l4.3 3.6V5.9L7.2 9.5H4z"/><path d="M16.2 8.6a5 5 0 0 1 0 6.8"/></svg>';

  var stage = document.getElementById('stage');
  var statsbar = document.getElementById('statsbar');
  var progressBar = document.getElementById('progressBar');
  var levelTabs = document.getElementById('levelTabs');
  var modeTabs = document.getElementById('modeTabs');
  var footInfo = document.getElementById('footInfo');
  var btnLayout = document.getElementById('btnLayout');

  // ---------------- 版式：手机 / 电脑 ----------------
  var layoutParam = null;
  try { layoutParam = new URLSearchParams(location.search).get('m'); } catch (e) { layoutParam = null; }

  function isMobileNow() {
    if (layoutParam === '1') return true;
    if (layoutParam === '0') return false;
    return window.matchMedia('(max-width: 760px)').matches;
  }

  function applyLayout() {
    var mobile = isMobileNow();
    document.body.classList.toggle('is-mobile', mobile);
    if (btnLayout) btnLayout.textContent = mobile ? '电脑版' : '手机版';
  }

  if (btnLayout) {
    btnLayout.addEventListener('click', function () {
      var target = document.body.classList.contains('is-mobile') ? '0' : '1';
      location.href = location.pathname + '?m=' + target;
    });
  }

  var mq = window.matchMedia('(max-width: 760px)');
  if (mq.addEventListener) mq.addEventListener('change', applyLayout);
  else if (mq.addListener) mq.addListener(applyLayout);

  // ---------------- 存储 ----------------
  function blankDB() {
    return {
      stats: { answered: 0, correct: 0, days: {} },
      wrong: {},
      settings: { roundSize: 30 }
    };
  }

  var memoryStore = null;

  function loadDB() {
    var base = blankDB();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      base.stats = parsed.stats || base.stats;
      base.stats.days = base.stats.days || {};
      base.wrong = parsed.wrong || {};
      base.settings = Object.assign(base.settings, parsed.settings || {});
      return base;
    } catch (e) {
      return base;
    }
  }

  var db = loadDB();

  function saveDB() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(db));
    } catch (e) {
      memoryStore = true;
    }
  }

  function todayKey() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function todayStat() {
    var k = todayKey();
    if (!db.stats.days[k]) db.stats.days[k] = { n: 0, ok: 0 };
    return db.stats.days[k];
  }

  // ---------------- 状态 ----------------
  var state = {
    level: 'cet4',
    mode: 'en2zh',
    view: 'quiz',
    queue: [],
    pos: 0,
    correct: 0,
    wrong: 0,
    answered: false,
    cur: null,
    opts: null,
    missed: [],
    cardFlipped: false,
    onlyNew6: false,
    roundSize: typeof db.settings.roundSize === 'number' ? db.settings.roundSize : 30
  };

  // ---------------- 工具 ----------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function pool() {
    var list = (state.level === 'cet6' ? CET6 : CET4);
    if (state.level === 'cet6' && state.onlyNew6) {
      list = list.filter(function (w) { return !cet4Set[w.w.toLowerCase()]; });
    }
    return list;
  }

  function posTag(t) {
    var m = /^([a-zA-Z]+)\./.exec(t || '');
    return m ? m[1] : '';
  }

  // ---------------- 发音 ----------------
  var voiceCache = null;

  function pickVoice() {
    if (voiceCache) return voiceCache;
    if (!('speechSynthesis' in window)) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    var en = voices.filter(function (v) { return /^en(-|_)?(US|GB|AU)?/i.test(v.lang); });
    voiceCache = en.filter(function (v) { return /US/i.test(v.lang); })[0] ||
      en.filter(function (v) { return /GB/i.test(v.lang); })[0] || en[0] || null;
    return voiceCache;
  }

  function speak(text) {
    if (!text || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.92;
      var v = pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; }
      window.speechSynthesis.speak(u);
    } catch (e) { /* 忽略 */ }
  }

  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = function () { voiceCache = null; };
  }

  // ---------------- 轮次 ----------------
  function newRound(words) {
    var list = words || pool();
    var size = state.roundSize === 0 ? 0 : (Number(state.roundSize) || 30);
    var src = shuffle(list.slice());
    state.queue = words ? src : (size === 0 ? src : src.slice(0, Math.min(size, src.length)));
    state.pos = 0;
    state.correct = 0;
    state.wrong = 0;
    state.missed = [];
    state.view = 'quiz';
    nextQuestion();
  }

  function nextQuestion() {
    if (state.pos >= state.queue.length) {
      renderSummary();
      return;
    }
    state.cur = state.queue[state.pos];
    state.answered = false;
    state.cardFlipped = false;
    state.view = 'quiz';
    if (state.mode === 'en2zh' || state.mode === 'zh2en') {
      state.opts = buildOptions(state.cur, state.mode);
    }
    renderQuestion();
  }

  function buildOptions(word, mode) {
    var all = pool();
    var tag = posTag(word.t);
    var cands = all.filter(function (x) {
      return x.w !== word.w && x.t !== word.t;
    });
    var same = [], other = [];
    cands.forEach(function (x) {
      (posTag(x.t) === tag ? same : other).push(x);
    });
    shuffle(same); shuffle(other);
    var picked = same.concat(other);
    var opts = [];
    var seen = Object.create(null);
    seen[mode === 'en2zh' ? word.t : word.w] = true;
    for (var i = 0; i < picked.length && opts.length < 3; i++) {
      var text = mode === 'en2zh' ? picked[i].t : picked[i].w;
      if (seen[text]) continue;
      seen[text] = true;
      opts.push({ text: text, ok: false });
    }
    opts.push({ text: mode === 'en2zh' ? word.t : word.w, ok: true });
    return shuffle(opts);
  }

  function recordAnswer(ok) {
    db.stats.answered += 1;
    db.stats.correct += ok ? 1 : 0;
    var t = todayStat();
    t.n += 1;
    if (ok) t.ok += 1;
    saveDB();
  }

  function registerWrong(word) {
    var key = state.level + '|' + word.w;
    var item = db.wrong[key] || { w: word.w, p: word.p, t: word.t, s: word.s, level: state.level, miss: 0, last: 0 };
    item.miss += 1;
    item.last = Date.now();
    db.wrong[key] = item;
    var keys = Object.keys(db.wrong);
    if (keys.length > 300) {
      keys.sort(function (a, b) { return db.wrong[a].last - db.wrong[b].last; });
      delete db.wrong[keys[0]];
    }
    saveDB();
  }

  // ---------------- 渲染：公共 ----------------
  function updateChrome() {
    var total = state.queue.length;
    var shown = state.view === 'quiz' ? Math.min(state.pos + 1, total) : total;
    var t = todayStat();
    var pct = total ? Math.round((state.pos / total) * 100) : 0;
    if (state.view === 'quiz' && state.answered) pct = Math.round(((state.pos + 1) / total) * 100);

    var sizeOpts = [[20, '20 词'], [30, '30 词'], [50, '50 词'], [100, '100 词'], [0, '全部']]
      .map(function (p) {
        return '<option value="' + p[0] + '"' + (Number(state.roundSize) === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
      }).join('');

    statsbar.innerHTML =
      '<span class="stat">' + (state.view === 'wrongbook' ? '错题' : '本轮') +
      ' <b>' + (state.view === 'wrongbook' ? Object.keys(db.wrong).length + ' 词' : shown + ' / ' + total) + '</b></span>' +
      '<span class="stat">答对 <b class="ok">' + state.correct + '</b></span>' +
      '<span class="stat">答错 <b class="bad">' + state.wrong + '</b></span>' +
      '<span class="stat">今日 <b>' + t.n + '</b> 词 · 正确率 ' + (t.n ? Math.round((t.ok / t.n) * 100) : 0) + '%</span>' +
      '<span class="spacer"></span>' +
      (state.level === 'cet6'
        ? '<label class="check"><input type="checkbox" id="onlyNew6"' + (state.onlyNew6 ? ' checked' : '') + '>只看六级新增词</label>'
        : '') +
      '<span class="select-wrap">每轮 <select id="roundSize">' + sizeOpts + '</select></span>';

    progressBar.style.width = pct + '%';
  }

  function renderQuestion() {
    updateChrome();
    if (state.mode === 'en2zh' || state.mode === 'zh2en') renderChoice();
    else if (state.mode === 'spell') renderSpell();
    else renderCard();
  }

  function exampleHtml(w) {
    if (!w.s || !w.s.length) return '';
    var s = w.s[0];
    return '<blockquote class="example"><span class="en">' + esc(s[0]) + '</span>' +
      (s[1] ? '<span class="zh">' + esc(s[1]) + '</span>' : '') + '</blockquote>';
  }

  // ---------------- 渲染：选择题 ----------------
  function renderChoice() {
    var w = state.cur;
    var isZh = state.mode === 'zh2en';
    var meta = isZh ? '' :
      '<button class="speak" data-speak="' + esc(w.w) + '" aria-label="发音">' + SPEAKER_SVG + '</button>' +
      (w.p ? '<span class="phon">/' + esc(w.p) + '/</span>' : '');

    stage.innerHTML =
      '<div class="quiz">' +
        '<div class="prompt">' +
          (isZh
            ? '<p class="prompt-zh">' + esc(w.t) + '</p><p class="prompt-hint">选出对应的英文单词</p>'
            : '<p class="prompt-word">' + esc(w.w) + '</p><div class="prompt-meta">' + meta + '</div>') +
        '</div>' +
        '<div class="options" id="options">' +
          state.opts.map(function (o, i) {
            return '<button class="option" data-i="' + i + '"><span class="key">' + (i + 1) +
              '</span><span class="opt-text">' + esc(o.text) + '</span></button>';
          }).join('') +
        '</div>' +
        '<div class="feedback" id="feedback"></div>' +
        '<div class="actions" id="actions"></div>' +
      '</div>';
  }

  function answerChoice(i) {
    if (state.answered || state.view !== 'quiz') return;
    var opt = state.opts[i];
    if (!opt) return;
    state.answered = true;

    var right = -1;
    state.opts.forEach(function (o, idx) { if (o.ok) right = idx; });

    var nodes = stage.querySelectorAll('#options .option');
    Array.prototype.forEach.call(nodes, function (node, idx) {
      node.classList.add('is-disabled');
      if (idx === right) node.classList.add('is-right');
      else if (idx === i) node.classList.add('is-wrong');
      else node.classList.add('is-dim');
    });

    if (opt.ok) {
      state.correct += 1;
    } else {
      state.wrong += 1;
      state.missed.push(state.cur);
      registerWrong(state.cur);
    }
    recordAnswer(opt.ok);
    showExplain(opt.ok);
    updateChrome();
  }

  function showExplain(ok) {
    var w = state.cur;
    var fb = document.getElementById('feedback');
    var acts = document.getElementById('actions');
    if (!fb) return;
    fb.innerHTML =
      '<div class="explain">' +
        '<span class="verdict ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '答对' : '答错') + '</span>' +
        '<div class="explain-body">' +
          '<div class="explain-head">' +
            '<span class="explain-word">' + esc(w.w) + '</span>' +
            (w.p ? '<span class="explain-phon">/' + esc(w.p) + '/</span>' : '') +
            '<button class="speak" data-speak="' + esc(w.w) + '" aria-label="发音">' + SPEAKER_SVG + '</button>' +
          '</div>' +
          '<p class="explain-trans">' + esc(w.t) + '</p>' +
          exampleHtml(w) +
        '</div>' +
      '</div>';
    var last = state.pos + 1 >= state.queue.length;
    acts.innerHTML = '<button class="primary" data-action="next">' + (last ? '看本轮结果' : '下一个') + '</button>';
  }

  // ---------------- 渲染：拼写 ----------------
  function renderSpell() {
    var w = state.cur;
    var mask = w.w.split('').map(function (ch, i) {
      if (!/[a-zA-Z]/.test(ch)) return ch;
      return i === 0 ? ch : '_';
    }).join(' ');
    var letters = w.w.replace(/[^a-zA-Z]/g, '').length;

    stage.innerHTML =
      '<div class="spell">' +
        '<p class="spell-trans">' + esc(w.t) + '</p>' +
        '<div class="spell-hint">' + esc(mask) + '</div>' +
        '<p class="spell-note">共 ' + letters + ' 个字母 · 首字母已给出，听发音或直接拼</p>' +
        '<div class="spell-row">' +
          '<input id="spellInput" class="spell-input" autocomplete="off" autocorrect="off" ' +
            'autocapitalize="off" spellcheck="false" inputmode="latin" enterkeyhint="done" placeholder="输入英文拼写">' +
          '<button class="speak" data-speak="' + esc(w.w) + '" aria-label="发音">' + SPEAKER_SVG + '</button>' +
        '</div>' +
        '<div class="spell-actions" id="spellActions">' +
          '<button class="ghost" data-action="replay">再听一遍</button>' +
          '<button class="primary" data-action="check">检查</button>' +
        '</div>' +
        '<div class="feedback" id="feedback"></div>' +
      '</div>';

    var input = document.getElementById('spellInput');
    if (input) input.focus();
    setTimeout(function () { speak(w.w); }, 160);
  }

  function normalize(s) {
    return String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  }

  function checkSpell() {
    if (state.answered || state.view !== 'quiz') return;
    var input = document.getElementById('spellInput');
    if (!input) return;
    var val = input.value.trim();
    if (!val) { input.focus(); return; }

    var w = state.cur;
    var ok = normalize(val) === normalize(w.w);
    state.answered = true;
    input.classList.add(ok ? 'is-ok' : 'is-bad');
    input.setAttribute('readonly', 'readonly');

    if (ok) {
      state.correct += 1;
    } else {
      state.wrong += 1;
      state.missed.push(w);
      registerWrong(w);
    }
    recordAnswer(ok);

    var last = state.pos + 1 >= state.queue.length;
    document.getElementById('spellActions').innerHTML =
      '<button class="ghost" data-action="replay">再听一遍</button>' +
      '<button class="primary" data-action="next">' + (last ? '看本轮结果' : '下一个') + '</button>';

    document.getElementById('feedback').innerHTML =
      '<div class="explain">' +
        '<span class="verdict ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '拼写正确' : '正确拼写') + '</span>' +
        '<div class="explain-body">' +
          '<div class="explain-head">' +
            '<span class="explain-word">' + esc(w.w) + '</span>' +
            (w.p ? '<span class="explain-phon">/' + esc(w.p) + '/</span>' : '') +
            '<button class="speak" data-speak="' + esc(w.w) + '" aria-label="发音">' + SPEAKER_SVG + '</button>' +
          '</div>' +
          '<p class="explain-trans">' + esc(w.t) + '</p>' +
          exampleHtml(w) +
        '</div>' +
      '</div>';

    updateChrome();
  }

  // ---------------- 渲染：词卡 ----------------
  function renderCard() {
    var w = state.cur;
    var s = (w.s && w.s[0]) || null;
    stage.innerHTML =
      '<div class="card-wrap">' +
        '<div class="card" id="card">' +
          '<div class="card-inner">' +
            '<div class="card-face card-front">' +
              '<p class="card-word">' + esc(w.w) + '</p>' +
              '<div class="prompt-meta">' +
                '<button class="speak" data-speak="' + esc(w.w) + '" aria-label="发音">' + SPEAKER_SVG + '</button>' +
                (w.p ? '<span class="phon">/' + esc(w.p) + '/</span>' : '') +
              '</div>' +
              '<span class="card-tip">点击翻面 · 左滑不认识 · 右滑认识</span>' +
            '</div>' +
            '<div class="card-face card-back">' +
              '<p class="card-back-word">' + esc(w.w) + '</p>' +
              '<p class="card-trans">' + esc(w.t) + '</p>' +
              (s ? '<div class="card-sentence">' + esc(s[0]) + '</div>' : '') +
              (s && s[1] ? '<div class="card-sentence-zh">' + esc(s[1]) + '</div>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="card-actions">' +
          '<button class="ghost bad" data-action="card-wrong">不认识</button>' +
          '<button class="ghost" data-action="card-vague">有点模糊</button>' +
          '<button class="ghost" data-action="card-ok">认识</button>' +
        '</div>' +
      '</div>';
  }

  function markCard(kind) {
    if (state.view !== 'quiz') return;
    var w = state.cur;
    if (kind === 'ok') {
      state.correct += 1;
      recordAnswer(true);
    } else {
      state.wrong += 1;
      state.missed.push(w);
      registerWrong(w);
      recordAnswer(false);
    }
    flipCard(true);
    setTimeout(function () { state.pos += 1; nextQuestion(); }, 260);
  }

  function flipCard(force) {
    var card = document.getElementById('card');
    if (!card) return;
    state.cardFlipped = force === undefined ? !state.cardFlipped : force;
    card.classList.toggle('is-flipped', state.cardFlipped);
  }

  // ---------------- 渲染：小结 ----------------
  function renderSummary() {
    state.view = 'summary';
    state.pos = state.queue.length;
    updateChrome();
    progressBar.style.width = '100%';
    var total = state.queue.length;
    var acc = total ? Math.round((state.correct / total) * 100) : 0;
    var missed = state.missed.slice(0, 12);

    stage.innerHTML =
      '<div class="summary">' +
        '<div class="score-ring" style="background: conic-gradient(var(--accent) 0% ' + acc + '%, #edeae2 ' + acc + '% 100%)">' +
          '<div class="score-inner"><b>' + acc + '%</b><span>正确率</span></div>' +
        '</div>' +
        '<h2>本轮 ' + total + ' 词刷完了</h2>' +
        '<p class="summary-line">答对 ' + state.correct + ' · 答错 ' + state.wrong +
          (state.wrong ? '，错词已进错题本' : '，全对，保持这个手感') + '</p>' +
        (missed.length
          ? '<div class="miss-list">' + missed.map(function (w) {
              return '<div class="miss-item"><span class="m-word">' + esc(w.w) + '</span><span class="m-trans">' + esc(w.t) + '</span></div>';
            }).join('') +
            (state.missed.length > missed.length ? '<div class="miss-item"><span class="m-word">…</span><span class="m-trans">还有 ' + (state.missed.length - missed.length) + ' 个</span></div>' : '') +
            '</div>'
          : '') +
        '<div class="actions" style="justify-content:center">' +
          (state.wrong ? '<button class="ghost" data-action="retry-wrong">只刷这轮错词</button>' : '') +
          '<button class="ghost" data-action="wrongbook">错题本</button>' +
          '<button class="primary" data-action="again">再来一轮</button>' +
        '</div>' +
      '</div>';
  }

  // ---------------- 渲染：错题本 ----------------
  function renderWrongBook() {
    state.view = 'wrongbook';
    updateChrome();
    var items = Object.keys(db.wrong).map(function (k) { return db.wrong[k]; })
      .sort(function (a, b) { return b.miss - a.miss || b.last - a.last; });

    if (!items.length) {
      stage.innerHTML =
        '<div class="empty"><p>错题本是空的。</p>' +
        '<p style="font-size:12px">答错或点「不认识」的单词会自动出现在这里。</p>' +
        '<button class="primary" data-action="back">回去练习</button></div>';
      return;
    }

    stage.innerHTML =
      '<div class="wrongbook">' +
        '<div class="wb-head">' +
          '<h2>错题本 · ' + items.length + ' 词</h2>' +
          '<span class="spacer"></span>' +
          '<button class="ghost" data-action="clear-wrong">清空</button>' +
          '<button class="ghost" data-action="back">返回练习</button>' +
          '<button class="primary" data-action="practice-wrong">练这些词</button>' +
        '</div>' +
        '<div class="wb-list">' +
          items.slice(0, 200).map(function (it) {
            return '<div class="wb-row">' +
              '<span class="wb-word">' + esc(it.w) +
                '<button class="speak" data-speak="' + esc(it.w) + '" aria-label="发音">' + SPEAKER_SVG + '</button>' +
              '</span>' +
              '<span class="wb-trans">' + esc(it.t) + '</span>' +
              '<span class="wb-miss">错 ' + it.miss + ' 次</span>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  // ---------------- 事件 ----------------
  // 手机端：词卡左右滑动标记（右滑=认识，左滑=不认识）
  var touchStartInfo = null;
  stage.addEventListener('touchstart', function (e) {
    if (state.mode !== 'card' || state.view !== 'quiz') { touchStartInfo = null; return; }
    var t = e.touches[0];
    touchStartInfo = { x: t.clientX, y: t.clientY, time: Date.now() };
  }, { passive: true });

  stage.addEventListener('touchend', function (e) {
    if (!touchStartInfo) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - touchStartInfo.x;
    var dy = t.clientY - touchStartInfo.y;
    var dt = Date.now() - touchStartInfo.time;
    touchStartInfo = null;
    if (dt > 700) return;
    if (e.target.closest && e.target.closest('.speak')) return;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      markCard(dx > 0 ? 'ok' : 'bad');
    }
  }, { passive: true });
  stage.addEventListener('click', function (e) {
    var speakBtn = e.target.closest('[data-speak]');
    if (speakBtn && !e.target.closest('.option')) {
      speak(speakBtn.getAttribute('data-speak'));
      if (speakBtn.closest('.card')) e.stopPropagation();
      return;
    }

    var option = e.target.closest('.option');
    if (option && state.view === 'quiz' && !state.answered) {
      answerChoice(Number(option.getAttribute('data-i')));
      return;
    }

    var card = e.target.closest('#card');
    if (card && !e.target.closest('.speak')) { flipCard(); return; }

    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');

    switch (action) {
      case 'next':
        state.pos += 1;
        nextQuestion();
        break;
      case 'check':
        checkSpell();
        break;
      case 'replay':
        speak(state.cur.w);
        break;
      case 'card-ok':
        markCard('ok');
        break;
      case 'card-vague':
      case 'card-wrong':
        markCard('bad');
        break;
      case 'again':
        newRound();
        break;
      case 'retry-wrong':
        newRound(state.missed.slice());
        break;
      case 'wrongbook':
        renderWrongBook();
        break;
      case 'practice-wrong':
        practiceWrongBook();
        break;
      case 'clear-wrong':
        if (confirm('清空错题本？')) { db.wrong = {}; saveDB(); renderWrongBook(); }
        break;
      case 'back':
        if (!state.queue.length) newRound();
        else if (state.pos >= state.queue.length) renderSummary();
        else nextQuestion();
        break;
    }
  });

  stage.addEventListener('keydown', function (e) {
    if (e.target && e.target.id === 'spellInput' && e.key === 'Enter') {
      e.preventDefault();
      if (state.answered) { state.pos += 1; nextQuestion(); }
      else checkSpell();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (state.view !== 'quiz') return;
    if (e.target && e.target.tagName === 'INPUT') return;
    if ((state.mode === 'en2zh' || state.mode === 'zh2en')) {
      if (!state.answered && /^[1-4]$/.test(e.key)) {
        answerChoice(Number(e.key) - 1);
      } else if (state.answered && e.key === 'Enter') {
        e.preventDefault();
        state.pos += 1;
        nextQuestion();
      }
    } else if (state.mode === 'card' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      flipCard();
    }
  });

  statsbar.addEventListener('change', function (e) {
    if (e.target.id === 'roundSize') {
      state.roundSize = Number(e.target.value);
      db.settings.roundSize = state.roundSize;
      saveDB();
      newRound();
    }
    if (e.target.id === 'onlyNew6') {
      state.onlyNew6 = e.target.checked;
      newRound();
    }
  });

  levelTabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var level = btn.getAttribute('data-level');
    if (level === state.level) return;
    state.level = level;
    Array.prototype.forEach.call(levelTabs.querySelectorAll('.tab'), function (b) {
      b.classList.toggle('is-active', b === btn);
    });
    newRound();
  });

  modeTabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.mode');
    if (!btn) return;
    var mode = btn.getAttribute('data-mode');
    if (mode === state.mode) return;
    state.mode = mode;
    Array.prototype.forEach.call(modeTabs.querySelectorAll('.mode'), function (b) {
      b.classList.toggle('is-active', b === btn);
    });
    newRound();
  });

  function practiceWrongBook() {
    var items = Object.keys(db.wrong).map(function (k) { return db.wrong[k]; });
    if (!items.length) return;
    var words = items.map(function (it) {
      return { w: it.w, p: it.p, t: it.t, s: it.s || [] };
    });
    newRound(shuffle(words));
  }

  document.getElementById('btnWrong').addEventListener('click', function () {
    if (state.view === 'wrongbook') {
      if (state.pos >= state.queue.length && state.queue.length) renderSummary();
      else if (state.queue.length) nextQuestion();
      else newRound();
      return;
    }
    renderWrongBook();
  });

  document.getElementById('btnReset').addEventListener('click', function () {
    if (!confirm('清空所有练习记录、错题本和设置？此操作不可撤销。')) return;
    db = blankDB();
    saveDB();
    state.wrong = 0;
    state.correct = 0;
    state.pos = 0;
    newRound();
  });

  // ---------------- 启动 ----------------
  function boot() {
    applyLayout();
    if (!CET4.length && !CET6.length) {
      stage.innerHTML = '<div class="empty"><p>词库没有加载成功。</p><p style="font-size:12px">请确认 data/cet4.js 与 data/cet6.js 和本页面在同一目录下。</p></div>';
      return;
    }
    footInfo.textContent = '词库：四级 ' + CET4.length + ' 词 · 六级 ' + CET6.length +
      ' 词（含四级重叠）· 数据来源 KyleBing/english-vocabulary（BSD-3-Clause，可商用）';
    newRound();
  }

  boot();
})();
