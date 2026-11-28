// Kaleidoscoping: static site plus first-party usage analytics (Cloudflare Worker + D1).
// No cookies, IP addresses, drawings or full URLs are stored. See ANALYTICS.md.

const GROUPS = ['p1', 'p2', 'pm', 'pg', 'cm', 'pmm', 'pmg', 'pgg', 'cmm', 'p4', 'p4m', 'p4g', 'p3', 'p3m1', 'p31m', 'p6', 'p6m'];
const PAINTS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'brown', 'gray', 'white', 'black'];
// event -> allowed values (null: the event carries no value)
const EVENTS = {
  page_view: null, first_stroke: null, activity: null, undo: null, redo: null, clear: null, save_cancel: null, how_view: null,
  restore: null, // num = strokes brought back by autosave
  glitch: ['context_lost', 'palm_ignored', 'stale_touch'],
  drawer_open: ['pattern', 'color', 'size'],
  pattern_change: GROUPS,
  color_change: PAINTS,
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

async function recordEvent(request, env) {
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'Origin not allowed.');
  if (env.EVENT_LIMIT) {
    const { success } = await env.EVENT_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) throw new HttpError(429, 'Please retry later.');
  }
  const b = await readJson(request, 2000);
  if (!uuid(b.id) || !uuid(b.session)) throw new HttpError(400, 'Invalid id.');
  if (!Object.prototype.hasOwnProperty.call(EVENTS, b.event)) throw new HttpError(400, 'Unknown event.');
  if (!PAGES.includes(b.page)) throw new HttpError(400, 'Unknown page.');
  const allowed = EVENTS[b.event];
  const value = b.value == null ? null : b.value;
  if (allowed ? !allowed.includes(value) : value !== null) throw new HttpError(400, 'Invalid value.');
  const grp = b.grp == null ? null : b.grp;
  if (grp !== null && !GROUPS.includes(grp)) throw new HttpError(400, 'Invalid pattern.');
  const num = int(b.num, 100000), duration = int(b.duration_ms, 6 * 3600 * 1000);
  if (num === undefined || duration === undefined) throw new HttpError(400, 'Invalid number.');
  let referrer = null;
  try { const host = new URL(b.referrer).hostname.slice(0, 200); if (host && host !== url.hostname) referrer = host; } catch {}
  const ua = request.headers.get('user-agent') || '';
  await env.DB.prepare(
    'INSERT OR IGNORE INTO k_events (id, session_id, event, page, value, grp, num, duration_ms, is_return, country, device, platform, referrer_host, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).bind(b.id, b.session, b.event, b.page, value, grp, num, duration, b.is_return ? 1 : 0,
    request.cf?.country || null, /Mobile|Android|iPhone|iPad/i.test(ua) ? 'mobile' : 'desktop', platformFor(ua), referrer, Date.now()).run();
  return json({ recorded: true });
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
  const [totals, daily, byEvent, features, saved, firstGroups, strokes, audience] = await env.DB.batch([
    q(`SELECT COUNT(DISTINCT session_id) AS visits,
         COUNT(DISTINCT CASE WHEN page='app' THEN session_id END) AS app_visits,
         COUNT(DISTINCT CASE WHEN page='about' THEN session_id END) AS about_visits,
         COUNT(DISTINCT CASE WHEN event='first_stroke' THEN session_id END) AS painters,
         COALESCE(SUM(CASE WHEN event='activity' THEN num END), 0) AS strokes,
         COALESCE(SUM(CASE WHEN event='activity' AND session_id IN (SELECT session_id FROM k_events WHERE event='first_stroke' AND created_at >= ?1) THEN duration_ms END), 0) AS painter_ms,
         SUM(event='save') AS saves,
         COUNT(DISTINCT CASE WHEN event='save' THEN session_id END) AS savers,
         COUNT(DISTINCT CASE WHEN event='page_view' AND is_return=1 THEN session_id END) AS returning_visits
       FROM k_events WHERE created_at >= ?1`, since),
    q(`SELECT date(created_at / 1000 + ?2 * 60, 'unixepoch') AS day, COUNT(DISTINCT session_id) AS visits,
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
    q(`SELECT 'country' AS dim, COALESCE(country, 'unknown') AS key, COUNT(DISTINCT session_id) AS n FROM k_events WHERE event='page_view' AND created_at >= ?1 GROUP BY 2
       UNION ALL SELECT 'device', device, COUNT(DISTINCT session_id) FROM k_events WHERE event='page_view' AND created_at >= ?1 GROUP BY 2
       UNION ALL SELECT 'platform', platform, COUNT(DISTINCT session_id) FROM k_events WHERE event='page_view' AND created_at >= ?1 GROUP BY 2
       UNION ALL SELECT 'referrer', referrer_host, COUNT(DISTINCT session_id) FROM k_events WHERE event='page_view' AND referrer_host IS NOT NULL AND created_at >= ?1 GROUP BY 2`, since),
  ]);
  return json({
    days, tz, generated_at: Date.now(),
    totals: totals.results[0], daily: daily.results, events: byEvent.results, features: features.results,
    saved_patterns: saved.results, start_patterns: firstGroups.results, strokes_per_visit: strokes.results, audience: audience.results,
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
