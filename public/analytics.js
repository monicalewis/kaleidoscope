/* Kaleidoscoping usage analytics.
   Sends small, anonymous events to /api/events on the same site. No cookies, no drawings,
   no IP addresses, no names or accounts.
   - Browser ID: a random ID kept in this browser's localStorage, so the stats can count users
     and returning users. It isn't linked to a person, and the server stores only a hash of it.
   - Session ID: random per tab, resets after 30 idle minutes (one "visit").
   Events are bundled and sent every few seconds, and when the page is hidden or closed.
   Skipped on localhost and in browsers that opted out on stats.html. */
(function () {
  var page = /about/.test(location.pathname) ? 'about' : 'app';
  var off = ['localhost', '127.0.0.1', ''].indexOf(location.hostname) >= 0 || location.protocol === 'file:';
  try { if (localStorage.getItem('kaleido.noTrack') === '1') off = true; } catch (e) {}
  function rid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }
  // Anonymous browser ID (stays until the browser's site data is cleared).
  var visitor = null;
  try {
    visitor = localStorage.getItem('kaleido.browser');
    if (!/^[a-f0-9-]{36}$/.test(visitor || '')) { visitor = rid(); localStorage.setItem('kaleido.browser', visitor); }
  } catch (e) {}
  // A visit is "returning" if this browser had been here before the visit began.
  var session, isReturn = false;
  try {
    session = sessionStorage.getItem('kaleido.session');
    if (!session || Date.now() - Number(sessionStorage.getItem('kaleido.active')) > 1800000) {
      session = rid(); sessionStorage.setItem('kaleido.session', session);
      var seen = false; try { seen = !!localStorage.getItem('kaleido.seen'); localStorage.setItem('kaleido.seen', '1'); } catch (e) {}
      sessionStorage.setItem('kaleido.ret', seen ? '1' : '0');
    }
    isReturn = sessionStorage.getItem('kaleido.ret') === '1';
    sessionStorage.setItem('kaleido.active', String(Date.now()));
  } catch (e) { session = rid(); }

  // Outbox: events wait here (and survive a page change) until the server confirms them.
  var KEY = 'kaleido.outbox.' + page, store = true;
  try { sessionStorage.setItem('kaleido.probe', '1'); } catch (e) { store = false; }
  var memory = [];
  function outbox() { if (!store) return memory; try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function keep(items) { items = items.slice(-200); if (!store) { memory = items; return; } try { sessionStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} }
  var sending = false, timer = 0;
  function later(ms) { if (!timer) timer = setTimeout(function () { timer = 0; flush(false); }, ms); }
  function flush(leaving) {
    if (off || !window.fetch) return;
    var items = outbox();
    if (!items.length || (sending && !leaving)) return;
    clearTimeout(timer); timer = 0;
    var batch = items.slice(0, 40), now = Date.now();
    var body = { session: session, visitor: visitor, page: page, is_return: isReturn, referrer: document.referrer,
      events: batch.map(function (e) { var c = {}; for (var k in e) if (k !== 't') c[k] = e[k]; c.age_ms = Math.max(0, Math.min(86400000, now - e.t)); return c; }) };
    var ids = batch.map(function (e) { return e.id; });
    sending = true;
    fetch('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
      .then(function (r) {
        sending = false;
        if (r.ok || r.status === 400 || r.status === 413) {
          keep(outbox().filter(function (e) { return ids.indexOf(e.id) < 0; }));
          if (outbox().length) later(1000);
        } else later(15000); // busy (429) or offline: try again in a bit
      })
      .catch(function () { sending = false; later(15000); });
  }

  var context = function () { return {}; };
  function track(event, props) {
    props = props || {};
    var ctx = context() || {};
    var e = { id: rid(), event: event, t: Date.now() };
    e.value = props.value == null ? null : props.value;
    e.grp = props.grp !== undefined ? props.grp : (ctx.grp || null);
    if (props.num != null) e.num = props.num;
    if (props.duration_ms != null) e.duration_ms = props.duration_ms;
    try { sessionStorage.setItem('kaleido.active', String(Date.now())); } catch (err) {}
    if (off) return;
    var o = outbox(); o.push(e); keep(o);
    if (o.length >= 20) flush(false); else later(4000);
  }

  // Strokes and on-screen time are summed: sent every minute while the app is open,
  // and when it's hidden or closed, rather than one event per stroke.
  var strokes = 0, firstStroke = false, visibleSince = document.visibilityState === 'visible' ? Date.now() : 0, visibleMs = 0;
  function stroke() {
    strokes++;
    if (!firstStroke) { firstStroke = true; track('first_stroke'); }
  }
  function sumUp() {
    var now = Date.now();
    if (visibleSince) { visibleMs += now - visibleSince; visibleSince = document.visibilityState === 'visible' ? now : 0; }
    if (strokes > 0 || visibleMs >= 5000) {
      track('activity', { num: strokes, duration_ms: Math.min(visibleMs, 6 * 3600 * 1000) });
      strokes = 0; visibleMs = 0;
    }
  }
  setInterval(function () { if (document.visibilityState === 'visible') sumUp(); }, 60000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { sumUp(); visibleSince = 0; flush(true); }
    else visibleSince = Date.now();
  });
  window.addEventListener('pagehide', function () { sumUp(); visibleSince = 0; flush(true); });

  // Pinch and scroll-wheel zoom fire constantly; count one per gesture burst.
  var lastZoom = {};
  function zoom(method) {
    var now = Date.now();
    if (now - (lastZoom[method] || 0) > 1500) track('zoom', { value: method });
    lastZoom[method] = now;
  }

  // Any element with data-ka="event:value" is tracked when clicked.
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-ka]') : null;
    if (!el) return;
    var parts = el.getAttribute('data-ka').split(':');
    track(parts[0], { value: parts[1] || null });
    flush(true); // these usually leave the page
  }, true);

  window.KA = { track: track, stroke: stroke, zoom: zoom, setContext: function (fn) { context = fn; }, page: page, enabled: !off };
  track('page_view');
  flush(false);

  // About page: did the How it works section come into view?
  if (page === 'about' && window.IntersectionObserver) {
    var how = document.getElementById('how');
    if (how) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (x) { return x.isIntersecting; })) { io.disconnect(); track('how_view'); }
      }, { threshold: 0.25 });
      io.observe(how);
    }
  }
})();
