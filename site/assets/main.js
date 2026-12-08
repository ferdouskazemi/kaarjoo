/* Kaarjoo landing page: language switch (the default language, English, is written in the HTML;
   Persian is in fa.js), mobile menu, "How it works" tabs, and scroll reveals. No dependencies. */
(function () {
  'use strict';

  var STORE_KEY = 'kaarjoo-site-lang';
  var root = document.documentElement;
  var DEFAULT_LANG = root.getAttribute('data-default-lang') === 'fa' ? 'fa' : 'en';
  var TEXT = window.KAARJOO_TEXT || {};
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- the visitor's computer ----------
     On a Mac, the main download buttons offer the Mac test version (2026-12-08): before, a Mac
     visitor's main button downloaded the Windows setup. Each such button carries its Mac link
     (data-mac-href) and its Mac label: the key (data-mac-i18n) and the English text (data-mac-text),
     swapped in before the texts are read below, so both languages follow. */
  var onMac = /Mac/i.test(navigator.platform || '') || /Macintosh/i.test(navigator.userAgent || '');
  if (onMac) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-mac-href]'), function (a) {
      a.setAttribute('href', a.getAttribute('data-mac-href'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-mac-i18n]'), function (el) {
      el.setAttribute('data-i18n', el.getAttribute('data-mac-i18n'));
      el.innerHTML = el.getAttribute('data-mac-text');
    });
  }

  /* ---------- i18n ---------- */
  var textNodes = Array.prototype.slice.call(document.querySelectorAll('[data-i18n]'));
  var attrNodes = Array.prototype.slice.call(document.querySelectorAll('[data-i18n-attr]'));
  var BASE = {}; // the default language, read from the HTML itself
  var BASE_ATTR = [];

  textNodes.forEach(function (el) {
    var key = el.getAttribute('data-i18n');
    if (!(key in BASE)) BASE[key] = el.innerHTML;
  });
  attrNodes.forEach(function (el) {
    el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
      var parts = pair.split(':');
      var attr = parts[0].trim();
      var key = (parts[1] || '').trim();
      if (!attr || !key) return;
      BASE_ATTR.push({ el: el, attr: attr, key: key, base: el.getAttribute(attr) || '' });
    });
  });

  function lookup(lang, key, fallback) {
    if (lang === DEFAULT_LANG) return fallback;
    var dict = TEXT[lang] || {};
    if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    if (window.console) console.warn('[kaarjoo] missing ' + lang + ' text for', key);
    return fallback;
  }

  function applyLanguage(lang, persist) {
    lang = lang === 'fa' || lang === 'en' ? lang : DEFAULT_LANG;
    textNodes.forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      var value = lookup(lang, key, BASE[key]);
      if (el.innerHTML !== value) el.innerHTML = value;
    });
    BASE_ATTR.forEach(function (item) {
      item.el.setAttribute(item.attr, lookup(lang, item.key, item.base));
    });
    root.lang = lang;
    root.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-lang]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-lang') === lang));
    });
    if (persist) {
      try { localStorage.setItem(STORE_KEY, lang); } catch (e) { /* private mode */ }
      try {
        var url = new URL(location.href);
        if (lang !== DEFAULT_LANG) url.searchParams.set('lang', lang);
        else url.searchParams.delete('lang');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch (e) { /* old browser */ }
    }
    root.classList.remove('i18n-pending');
  }

  function initialLanguage() {
    try {
      var q = new URLSearchParams(location.search).get('lang');
      if (q === 'fa' || q === 'en') return q;
      var saved = localStorage.getItem(STORE_KEY);
      return saved === 'fa' || saved === 'en' ? saved : DEFAULT_LANG;
    } catch (e) {
      return DEFAULT_LANG;
    }
  }

  applyLanguage(initialLanguage(), false);

  document.querySelectorAll('[data-lang]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyLanguage(btn.getAttribute('data-lang'), true);
    });
  });

  /* ---------- Header: shadow on scroll + mobile menu ---------- */
  var header = document.querySelector('.header');
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.getElementById('site-nav');

  function onScroll() {
    header.classList.toggle('scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  function setMenu(open) {
    header.classList.toggle('nav-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  menuBtn.addEventListener('click', function () {
    setMenu(!header.classList.contains('nav-open'));
  });
  nav.addEventListener('click', function (e) {
    if (e.target.closest('a')) setMenu(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && header.classList.contains('nav-open')) {
      setMenu(false);
      menuBtn.focus();
    }
  });

  /* ---------- How it works: accessible tabs with gentle autoplay ---------- */
  var how = document.querySelector('.how');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.how-steps [role="tab"]'));
  var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
  var STEP_MS = 7000;
  var current = 0;
  var timer = null;
  var autoplay = !reduceMotion;
  var howVisible = false;

  how.style.setProperty('--step-ms', STEP_MS + 'ms');

  function select(index, focus) {
    current = (index + tabs.length) % tabs.length;
    tabs.forEach(function (tab, i) {
      var on = i === current;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panels[i].hidden = !on;
      panels[i].classList.toggle('play', on);
    });
    if (focus) tabs[current].focus();
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    var running = autoplay && howVisible;
    how.classList.toggle('autoplay', running);
    if (running) {
      // Restart the progress bar animation on the active tab.
      var bar = tabs[current].querySelector('.step-timer');
      bar.style.animation = 'none';
      void bar.offsetWidth;
      bar.style.animation = '';
      timer = setTimeout(function () { select(current + 1, false); }, STEP_MS);
    }
  }

  function stopAutoplay() {
    autoplay = false;
    schedule();
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () {
      stopAutoplay();
      select(i, false);
    });
    tab.addEventListener('keydown', function (e) {
      var rtl = root.dir === 'rtl';
      var next = { ArrowDown: 1, ArrowUp: -1, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
      if (next) {
        e.preventDefault();
        stopAutoplay();
        select(current + next, true);
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        stopAutoplay();
        select(e.key === 'Home' ? 0 : tabs.length - 1, true);
      }
    });
  });
  // Pause while the visitor is reading or interacting with the steps.
  how.addEventListener('pointerenter', function () { if (autoplay) { clearTimeout(timer); how.classList.remove('autoplay'); } });
  how.addEventListener('pointerleave', function () { if (autoplay) schedule(); });
  how.addEventListener('focusin', stopAutoplay);

  select(0, false);

  /* ---------- Reveal on scroll + autoplay only while visible ---------- */
  if ('IntersectionObserver' in window) {
    var revealer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          revealer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach(function (el) { revealer.observe(el); });

    new IntersectionObserver(function (entries) {
      howVisible = entries[0].isIntersecting;
      schedule();
    }, { threshold: 0.35 }).observe(how);
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('in'); });
  }

  /* ---------- Subtle pointer glow on feature cards ---------- */
  if (!reduceMotion) {
    document.querySelectorAll('.card').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width) * 100 + '%');
      });
    });
  }
})();
