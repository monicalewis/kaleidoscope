/* Kaleidoscoping usage analytics.
   Sends small, anonymous events to /api/events on the same site. No cookies, no drawings,
   no IP addresses. Per-tab session ID only (resets after 30 idle minutes), plus a "has
   visited before" flag. Skipped on localhost and in browsers that opted out on stats.html. */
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

  function outbox() { try { return JSON.parse(sessionStorage.getItem('kaleido.outbox') || '[]'); } catch (e) { return []; } }
  function keep(items) { try { sessionStorage.setItem('kaleido.outbox', JSON.stringify(items.slice(-60))); } catch (e) {} }
  function deliver(body) {
    if (!window.fetch) return;
    fetch('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
      .then(function (r) { if (r.ok || r.status === 400) keep(outbox().filter(function (b) { return b.id !== body.id; })); })
      .catch(function () {});
  }
  var context = function () { return {}; };
  function track(event, props) {
    props = props || {};
    var ctx = context() || {};
    var body = { id: rid(), session: session, event: event, page: page, is_return: isReturn, referrer: document.referrer };
    body.value = props.value == null ? null : props.value;
    body.grp = props.grp !== undefined ? props.grp : (ctx.grp || null);
    if (props.num != null) body.num = props.num;
    if (props.duration_ms != null) body.duration_ms = props.duration_ms;
    try { sessionStorage.setItem('kaleido.active', String(Date.now())); } catch (e) {}
    if (off) return;
    // Kept until the server answers, so a click that leaves the page isn't lost.
    keep(outbox().concat([body]));
    deliver(body);
  }

  // Strokes and play time are summed and sent when the page is hidden, not one event per stroke.
  var strokes = 0, firstStroke = false, visibleSince = document.visibilityState === 'visible' ? Date.now() : 0, visibleMs = 0;
  function stroke() {
    strokes++;
    if (!firstStroke) { firstStroke = true; track('first_stroke'); }
  }
  function flush() {
    if (visibleSince) { visibleMs += Date.now() - visibleSince; visibleSince = 0; }
    if (strokes > 0 || visibleMs >= 5000) track('activity', { num: strokes, duration_ms: Math.min(visibleMs, 6 * 3600 * 1000) });
    strokes = 0; visibleMs = 0;
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush();
    else visibleSince = Date.now();
  });
  window.addEventListener('pagehide', function () { if (visibleSince || strokes) flush(); });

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
  }, true);

  window.KA = { track: track, stroke: stroke, zoom: zoom, setContext: function (fn) { context = fn; }, page: page, enabled: !off };
  if (!off) outbox().forEach(deliver);
  track('page_view');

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
