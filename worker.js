// Kaleidoscoping: static site plus first-party usage analytics (Cloudflare Worker + D1).
// No cookies, IP addresses, drawings or full URLs are stored. See ANALYTICS.md.

const GROUPS = ['p1', 'p2', 'pm', 'pg', 'cm', 'pmm', 'pmg', 'pgg', 'cmm', 'p4', 'p4m', 'p4g', 'p3', 'p3m1', 'p31m', 'p6', 'p6m'];
const PAINTS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'brown', 'gray', 'white', 'black'];
// event -> allowed values (null: the event carries no value)
const EVENTS = {
  page_view: null, first_stroke: null, activity: null, undo: null, redo: null, clear: null, save_cancel: null, how_view: null,
  restore: null, // num = strokes brought back by autosave
  replay: ['watched', 'stopped'], // num = strokes, duration_ms = time watched
  replay_save: ['share', 'download'],
  demo_end: ['canvas', 'tool', 'key'], // landing animation stopped; duration_ms = how long it played
  glitch: ['context_lost', 'palm_ignored', 'stale_touch'],
  drawer_open: ['pattern', 'color', 'size'],
  pattern_change: GROUPS,
  color_change: PAINTS.concat(['custom']),
  color_add: null, // picked a new color with the + in the Color drawer
  size_change: ['thin', 'medium', 'thick'],
  tile_toggle: ['on', 'off'],
  zoom: ['in', 'out', 'pinch', 'wheel'],
  save: ['share', 'download'],
  about_link: ['logo', 'help', 'drawer'],
  cta_click: ['header', 'bottom'],
  contact_click: ['email', 'linkedin'],
};
const PAGES = ['app', 'about'];
const RETAIN_DAYS = 180;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' },
});
const uuid = (v) => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const int = (v, max) => v == null ? null : (Number.isInteger(v) && v >= 0 && v <= max ? v : undefined);

function platformFor(ua = '') {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPod/i.test(ua)) return 'iphone';
  if (/iPad|Macintosh.*Mobile/i.test(ua)) return 'ipad';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/CrOS/i.test(ua)) return 'chromeos';
  if (/Linux/i.test(ua)) return 'linux';
  return ua ? 'other' : 'unknown';
}

async function readJson(request, maxBytes) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) throw new HttpError(415, 'Use application/json.');
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Request too large.');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Invalid JSON.'); }
}

// One event from the browser: returns the row values, or null if anything is off.
function checkEvent(e) {
  if (!e || !uuid(e.id) || !Object.prototype.hasOwnProperty.call(EVENTS, e.event)) return null;
  const allowed = EVENTS[e.event];
  const value = e.value == null ? null : e.value;
  if (allowed ? !allowed.includes(value) : value !== null) return null;
  const grp = e.grp == null ? null : e.grp;
  if (grp !== null && !GROUPS.includes(grp)) return null;
  const num = int(e.num, 100000), duration = int(e.duration_ms, 6 * 3600 * 1000), age = int(e.age_ms, 86400000);
  if (num === undefined || duration === undefined) return null;
  return { id: e.id, event: e.event, value, grp, num, duration, age: age || 0 };
}

async function recordEvent(request, env) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'Origin not allowed.');
  if (env.EVENT_LIMIT) {
    const { success } = await env.EVENT_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) throw new HttpError(429, 'Please retry later.');
  }
  const b = await readJson(request, 16000);
  // The browser bundles events (up to 40) into one request; a lone event is accepted too.
  const list = Array.isArray(b.events) ? b.events : [b];
  if (!list.length || list.length > 40) throw new HttpError(400, 'Send 1 to 40 events.');
  if (!uuid(b.session)) throw new HttpError(400, 'Invalid session.');
  if (!PAGES.includes(b.page)) throw new HttpError(400, 'Unknown page.');
  // The browser's random ID is hashed, so the stored value can't be matched back to a browser.
  const visitor = uuid(b.visitor) ? (await sha('kaleido:' + b.visitor)).slice(0, 32) : null;
  let referrer = null;
  try { const host = new URL(b.referrer).hostname.slice(0, 200); if (host && host !== url.hostname) referrer = host; } catch {}
  const ua = request.headers.get('user-agent') || '';
  const device = /Mobile|Android|iPhone|iPad/i.test(ua) ? 'mobile' : 'desktop', platform = platformFor(ua);
  const country = request.cf?.country || null, now = Date.now();
  const rows = list.map(checkEvent).filter(Boolean);
  if (rows.length) {
    const stmt = env.DB.prepare(
      'INSERT OR IGNORE INTO k_events (id, session_id, visitor_id, event, page, value, grp, num, duration_ms, is_return, country, device, platform, referrer_host, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    await env.DB.batch(rows.map((r) => stmt.bind(r.id, b.session, visitor, r.event, b.page, r.value, r.grp, r.num, r.duration,
      b.is_return ? 1 : 0, country, device, platform, referrer, now - r.age)));
  }
  return json({ recorded: rows.length, rejected: list.length - rows.length });
}

async function sha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

async function stats(request, env) {
  if (request.method !== 'GET') throw new HttpError(405, 'Use GET.');
  if (!env.STATS_KEY) throw new HttpError(503, 'Add a STATS_KEY secret to the Worker to turn on the stats page.');
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!given || (await sha(given)) !== (await sha(env.STATS_KEY))) throw new HttpError(401, 'Wrong key.');
  const url = new URL(request.url);
  const days = Math.min(365, Math.max(1, parseInt(url.searchParams.get('days') || '30', 10) || 30));
  const tz = Math.min(840, Math.max(-720, parseInt(url.searchParams.get('tz') || '0', 10) || 0)); // minutes east of UTC
  const since = Date.now() - days * 86400000;
  const q = (sql, ...args) => env.DB.prepare(sql).bind(...args);
  const ACTIONS = "('drawer_open','pattern_change','color_change','size_change','tile_toggle','zoom','undo','redo','clear','save','save_cancel','about_link')";
  const [totals, users, daily, byEvent, features, saved, firstGroups, strokes, lengths, median, audience] = await env.DB.batch([
    q(`SELECT COUNT(DISTINCT session_id) AS visits,
         COUNT(DISTINCT CASE WHEN page='app' THEN session_id END) AS app_visits,
         COUNT(DISTINCT CASE WHEN page='about' THEN session_id END) AS about_visits,
         COUNT(DISTINCT CASE WHEN event='first_stroke' THEN session_id END) AS painters,
         COALESCE(SUM(CASE WHEN event='activity' THEN num END), 0) AS strokes,
         COALESCE(SUM(CASE WHEN event='activity' AND session_id IN (SELECT session_id FROM k_events WHERE event='first_stroke' AND created_at >= ?1) THEN duration_ms END), 0) AS painter_ms,
         COALESCE(SUM(CASE WHEN event='activity' AND page='app' THEN duration_ms END), 0) AS app_ms,
         SUM(event IN ${ACTIONS}) AS actions,
         SUM(event='save') AS saves,
         COUNT(DISTINCT CASE WHEN event='save' THEN session_id END) AS savers,
         COUNT(DISTINCT CASE WHEN event='drawer_open' THEN session_id END) AS drawer_visits,
         COUNT(DISTINCT CASE WHEN event='pattern_change' THEN session_id END) AS pattern_visits,
         COUNT(DISTINCT CASE WHEN event='page_view' AND is_return=1 THEN session_id END) AS returning_visits,
         AVG(CASE WHEN event='demo_end' THEN duration_ms END) AS demo_ms
       FROM k_events WHERE created_at >= ?1`, since),
    // Users = distinct anonymous browsers. New = first ever seen inside the range.
    q(`SELECT COUNT(*) AS users,
         SUM(first_seen >= ?1) AS new_users,
         SUM(visits >= 2) AS multi_visit_users,
         SUM(days >= 2) AS multi_day_users,
         COALESCE(SUM(visits), 0) AS visits_with_id
       FROM (SELECT visitor_id,
               (SELECT MIN(created_at) FROM k_events e2 WHERE e2.visitor_id = e.visitor_id) AS first_seen,
               COUNT(DISTINCT session_id) AS visits,
               COUNT(DISTINCT date(created_at / 1000 + ?2 * 60, 'unixepoch')) AS days
             FROM k_events e WHERE created_at >= ?1 AND visitor_id IS NOT NULL GROUP BY visitor_id)`, since, tz),
    q(`SELECT date(created_at / 1000 + ?2 * 60, 'unixepoch') AS day, COUNT(DISTINCT session_id) AS visits,
         COUNT(DISTINCT visitor_id) AS users,
         COUNT(DISTINCT CASE WHEN event='first_stroke' THEN session_id END) AS painters, SUM(event='save') AS saves
       FROM k_events WHERE created_at >= ?1 GROUP BY day ORDER BY day`, since, tz),
    q(`SELECT event, COUNT(*) AS n, COUNT(DISTINCT session_id) AS visits FROM k_events
       WHERE created_at >= ?1 GROUP BY event`, since),
    q(`SELECT event, value, COUNT(*) AS n, COUNT(DISTINCT session_id) AS visits FROM k_events
       WHERE created_at >= ?1 AND event NOT IN ('page_view', 'activity') GROUP BY event, value ORDER BY event, n DESC`, since),
    q(`SELECT grp AS key, COUNT(*) AS n FROM k_events WHERE event='save' AND created_at >= ?1 GROUP BY grp ORDER BY n DESC`, since),
    q(`SELECT grp AS key, COUNT(*) AS n FROM k_events WHERE event='first_stroke' AND created_at >= ?1 GROUP BY grp ORDER BY n DESC`, since),
    q(`SELECT CASE WHEN t <= 5 THEN '1-5' WHEN t <= 20 THEN '6-20' WHEN t <= 50 THEN '21-50' WHEN t <= 150 THEN '51-150' ELSE '151+' END AS bucket, COUNT(*) AS n
       FROM (SELECT session_id, SUM(num) AS t FROM k_events WHERE event='activity' AND created_at >= ?1 GROUP BY session_id HAVING t > 0)
       GROUP BY bucket`, since),
    // Visit length = time the app was open and on screen, per app visit (visits under ~5 seconds count as 0).
    q(`SELECT CASE WHEN d < 30000 THEN 'a' WHEN d < 120000 THEN 'b' WHEN d < 300000 THEN 'c' WHEN d < 900000 THEN 'd' WHEN d < 1800000 THEN 'e' ELSE 'f' END AS bucket, COUNT(*) AS n
       FROM (SELECT session_id, COALESCE(SUM(CASE WHEN event='activity' THEN duration_ms END), 0) AS d FROM k_events WHERE page='app' AND created_at >= ?1 GROUP BY session_id)
       GROUP BY bucket`, since),
    q(`WITH v AS (SELECT session_id, COALESCE(SUM(CASE WHEN event='activity' THEN duration_ms END), 0) AS d FROM k_events WHERE page='app' AND created_at >= ?1 GROUP BY session_id)
       SELECT d AS median_ms FROM v ORDER BY d LIMIT 1 OFFSET (SELECT COUNT(*) / 2 FROM v)`, since),
    q(`SELECT 'country' AS dim, COALESCE(country, 'unknown') AS key, COUNT(DISTINCT session_id) AS n FROM k_events WHERE event='page_view' AND created_at >= ?1 GROUP BY 2
       UNION ALL SELECT 'device', device, COUNT(DISTINCT session_id) FROM k_events WHERE event='page_view' AND created_at >= ?1 GROUP BY 2
       UNION ALL SELECT 'platform', platform, COUNT(DISTINCT session_id) FROM k_events WHERE event='page_view' AND created_at >= ?1 GROUP BY 2
       UNION ALL SELECT 'referrer', referrer_host, COUNT(DISTINCT session_id) FROM k_events WHERE event='page_view' AND referrer_host IS NOT NULL AND created_at >= ?1 GROUP BY 2`, since),
  ]);
  return json({
    days, tz, generated_at: Date.now(),
    totals: totals.results[0], users: users.results[0] || {}, daily: daily.results, events: byEvent.results, features: features.results,
    saved_patterns: saved.results, start_patterns: firstGroups.results, strokes_per_visit: strokes.results,
    visit_lengths: lengths.results, median_visit_ms: median.results[0] ? median.results[0].median_ms : 0, audience: audience.results,
  });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (path === '/api/events') return await recordEvent(request, env);
      if (path === '/api/stats') return await stats(request, env);
      throw new HttpError(404, 'Not found.');
    } catch (error) {
      return json({ error: error instanceof HttpError ? error.message : 'Analytics unavailable.' }, error.status || 503);
    }
  },
  async scheduled(controller, env) {
    await env.DB.prepare('DELETE FROM k_events WHERE created_at < ?').bind(Date.now() - RETAIN_DAYS * 86400000).run();
  },
};
