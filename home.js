// home.js - the phone's Home screen and the talk-to-runners box (#4979). Pure functions shared by the app (browser) and phonehomecheck (node).
// No network, no DOM. Inputs are GitHub API objects; the app does the fetching.
(function (root) {
  const ms = (t) => Date.parse(t) || 0;
  const CELLS = 20, STALE_MS = 15 * 60e3;
  /** '3 min ago', '2 h ago', '4 d ago' */
  function ago(iso, now) {
    const s = Math.max(0, Math.floor((now - ms(iso)) / 1000));
    if (!ms(iso)) return 'never';
    if (s < 90) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
  }
  /** 'resets in 2h 53m' / '5d 11h' / '' when GitHub gave no time */
  function resetsIn(iso, now) {
    if (!iso || !ms(iso)) return '';
    const m = Math.floor((ms(iso) - now) / 60000);
    if (m <= 0) return 'resetting now';
    if (m < 60) return `${m}m`;
    if (m < 1440) return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
    return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  }
  /** how many of CELLS squares are filled for a percentage (0 stays empty, anything above 0 shows at least one) */
  const cells = (pct) => { const p = Math.min(100, Math.max(0, Number(pct) || 0)); return p === 0 ? 0 : Math.max(1, Math.round((p / 100) * CELLS)); };
  /** colour word for a meter: ok below 70, warn below 90, bad from 90 */
  const tone = (pct) => (Number(pct) >= 90 ? 'bad' : Number(pct) >= 70 ? 'warn' : 'ok');
  /** the MCLITE_USAGE repo variable (a JSON string) -> [{key, email, ok, stale, week, weekResets, win, winResets}] with pro first */
  function parseUsage(value, now) {
    let u = null; try { u = typeof value === 'string' ? JSON.parse(value) : value; } catch { u = null; }
    if (!u || !u.accounts) return [];
    const order = ['pro', 'default'];
    return Object.keys(u.accounts).sort((a, b) => (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b))).map((k) => {
      const a = u.accounts[k] || {}, read = ms(a.readAt) || ms(u.at);
      return { key: k, email: a.email || '', ok: a.ok !== false && !!a.week, stale: !read || now - read > STALE_MS,
        week: a.week ? Number(a.week.pct) || 0 : null, weekResets: a.week ? a.week.resets_at : null, win: a.window ? Number(a.window.pct) || 0 : null, winResets: a.window ? a.window.resets_at : null };
    }).filter((a) => a.key !== 'default' || a.ok);
  }
  /** #4177: disk free on the host's system drive (GB) from the MCLITE_USAGE variable's diskFreeGB; null when missing */
  function parseDisk(value) {
    let u = null; try { u = typeof value === 'string' ? JSON.parse(value) : value; } catch { u = null; }
    const g = u && u.diskFreeGB; return typeof g === 'number' && isFinite(g) && g >= 0 ? g : null;
  }
  /** runners that lost their gpu label while another runner still has it = quarantined (tools/infra/runnerguard.mjs removes gpu + express) */
  function quarantined(res) {
    const rs = res && Array.isArray(res.runners) ? res.runners : [], has = (r) => (r.labels || []).some((l) => (l.name || l) === 'gpu');
    return rs.some(has) ? rs.filter((r) => !has(r)).map((r) => r.name) : [];
  }
  /** the gauges strip: {tiles:[{key,big,small,tone}], badges:[{key,text,tone}]}. in = {disk, runners, quarantined, queue, reds, live, fill, factor, diskMinGB} */
  function gauges(g) {
    const tiles = [], badges = [], dm = g.diskMinGB || 8;
    tiles.push({ key: 'runners', big: g.runners ? `${g.runners.online}/${g.runners.total}` : '?', small: 'runners online', tone: g.runners && g.runners.online === 0 ? 'bad' : '' });
    tiles.push({ key: 'disk', big: g.disk == null ? '?' : `${g.disk.toFixed(g.disk < 100 ? 1 : 0)} GB`, small: 'disk free (C:)', tone: g.disk == null ? '' : g.disk < dm ? 'bad' : g.disk < dm * 2 ? 'warn' : 'ok' });
    tiles.push({ key: 'queue', big: g.queue == null ? '?' : String(g.queue), small: 'waiting to land', tone: g.queue > 10 ? 'warn' : '' });
    const quiet = g.factor != null && g.factor !== 1;
    tiles.push({ key: 'regime', big: quiet ? 'quiet' : 'full', small: 'fill regime', tone: '' });
    if (g.reds) badges.push({ key: 'red', text: `master red (${g.reds})`, tone: 'bad' });
    if (g.quarantined && g.quarantined.length) badges.push({ key: 'quarantine', text: `quarantined: ${g.quarantined.join(', ')}`, tone: 'bad' });
    const paused = g.fill != null && g.fill !== '' && Number(g.fill) === 0;
    if (!paused && g.live === 0 && (g.hosted ? !quiet : g.runners && g.runners.online > 0)) badges.push({ key: 'idle', text: 'fill idle', tone: 'warn' });
    return { tiles, badges };
  }
  /** open `severe` issues whose title starts 'RED <check>:' -> ['mountcheck', ...] */
  const redChecks = (issues) => (issues || []).filter((i) => !i.pull_request).map((i) => (/^RED ([\w-]+):/.exec(i.title || '') || [])[1]).filter(Boolean);
  /** PRs waiting in the lander: open and labelled `land` */
  const landQueue = (prs) => (prs || []).filter((p) => (p.labels || []).some((l) => (l.name || l) === 'land'));
  /** runner list from /actions/runners -> {online, total}; null when the token may not read it */
  const runnerCount = (res) => (res && Array.isArray(res.runners) ? { online: res.runners.filter((r) => r.status === 'online').length, total: res.runners.length } : null);
  /** one plain sentence for the top of Home */
  function headline({ live, red, queue, fill }) {
    const parts = [];
    parts.push(live === 0 ? 'Nothing is running' : live === 1 ? '1 session running' : `${live} sessions running`);
    if (red != null) parts.push(red === 0 ? 'master is green' : `master is red (${red})`);
    if (queue) parts.push(`${queue} waiting to land`);
    if (fill != null && fill !== '' && Number(fill) === 0) parts.push('the fill is paused');
    return parts.join(', ') + '.';
  }
  /** #5045/#5110: the quiet-hours factor from roles.json fill.quiet ({tz, from, to, factor}) at `now`; 1 outside the window or when unknown (route.mjs quietState) */
  function quietFactor(q, now) {
    try {
      if (!q || !q.tz || !q.factor) return 1;
      const p = new Intl.DateTimeFormat('en-GB', { timeZone: q.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)), g = (t) => Number(p.find((x) => x.type === t).value);
      const m = g('hour') * 60 + g('minute'), hm = (s) => { const [h, mi] = String(s).split(':').map(Number); return h * 60 + (mi || 0); };
      return m >= hm(q.from) && m < hm(q.to) ? Number(q.factor) : 1;
    } catch { return 1; }
  }
  /** the per-account fill (repo variables FILL_WORKERS_PRO): [{name, set, target}]; set = null when the variable is missing or not a number (route.mjs acctSwitch), target = set x factor rounded up */
  function acctFill(vars, factor) {
    return ['pro'].map((name) => {
      const s = String((vars || {})[name] ?? '').trim(), set = /^\d+$/.test(s) ? Math.min(10, Number(s)) : null;
      return { name, set, target: set === null ? null : Math.ceil(set * (factor || 1)) };
    });
  }
  /** the Home fill tile: per-account targets when any switch is set, else the old single number */
  function fillSummary(acct, master, factor) {
    const on = (acct || []).filter((a) => a.set !== null);
    if (!on.length) return { big: master == null || master === '' ? 'auto' : String(master), small: 'fill (workers wanted)' };
    const cap = (n) => n[0].toUpperCase() + n.slice(1);
    return { big: on.map((a) => `${cap(a.name)} ${a.target}`).join(' \u00b7 '), small: `fill per account (set ${on.map((a) => a.set).join(' / ')}${factor && factor !== 1 ? `, x${factor} quiet hours` : ''})` };
  }
  /** #14766: the plan split Dan accepted on 25 Dec 2026 09:03Z (commander's AGREED mail to monster); null once it has ended */
  const SPLIT = { sessions: 40, perWindow: 4, workers: 2, until: '2027-01-01T07:00:00Z' };
  function split(now, deal) {   // deal = agreement.json on branch monster-engine, signed by both managers; SPLIT is what it said on 25 Dec
    const live = deal && deal.monster && deal.until && (deal.signed || []).length === 2 ? { ...SPLIT, sessions: deal.monster.sessions, perWindow: deal.monster.perWindow, until: deal.until } : SPLIT;
    if (now >= ms(live.until)) return null;
    const day = new Date(live.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'America/New_York' });
    return { title: 'Plan split with Monster game', lines: [`Monster game: about ${live.sessions} sessions until ${day}, at most ${live.perWindow} in each 5-hour window.`, `MC-Lite: keeps ${live.workers} workers, and takes usage back first for your play-test bugs or a red master.`, 'The 80% week and 5-hour caps bind both.'] };
  }
  /** where the week should be now to end near 96 percent at its reset */
  const pace = (resets, now) => { const left = ms(resets) - now; return !ms(resets) || left <= 0 || left > 7 * 864e5 ? null : Math.round((1 - left / (7 * 864e5)) * 96); };
  // ---- the bus: every comment that carries a `to:` and a `from:` header
  const field = (b, k) => ((String(b).match(new RegExp(`^${k}:\\s*(.+)$`, 'm')) || [])[1] || '').trim();
  const bodyOf = (b) => String(b || '').replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => !/^(to|from|re|about|reply|id|at|options|type):\s/.test(l.trim())).join('\n').trim();
  /** bus messages, newest first; the brain's repeated identical log lines are folded into one with a count */
  function parseBus(comments) {
    const out = [];
    for (const c of comments || []) {
      const b = String(c.body || ''), to = field(b, 'to'), from = field(b, 'from');
      if (!to || !from || b.startsWith('<!-- brain-run ') || b.startsWith('<!-- dan-q ')) continue;
      out.push({ id: c.id, at: c.created_at, to, from, re: field(b, 're'), type: field(b, 'type').toLowerCase(), text: bodyOf(b), n: 1 });
    }
    out.sort((x, y) => ms(y.at) - ms(x.at));
    const folded = [];
    for (const m of out) {
      const p = folded[folded.length - 1];
      if (p && p.from === m.from && p.to === m.to && p.text === m.text) p.n++; else folded.push({ ...m });
    }
    return folded;
  }
  /** who Dan can talk to: the standing addresses, then the issues of the sessions running now */
  function addresses(cards) {
    const list = [{ to: 'commander', label: 'Commander', hint: 'Wakes a commander within about a minute' }, { to: 'chief', label: 'Chief Commander', hint: 'Over every project: sends to each commander' }, { to: 'fixer', label: 'Fixer', hint: 'Wakes a fixer within about a minute' }, { to: 'all', label: 'Everyone', hint: 'News for every session' }];
    const seen = new Set();
    for (const c of cards || []) if (c.issue && c.state === 'running' && !seen.has(c.issue)) { seen.add(c.issue); list.push({ to: `#${c.issue}`, label: `#${c.issue} ${c.title || c.name}`.trim(), hint: 'The session working on that issue reads it at its next step' }); }
    return list;
  }
  const MAXLEN = 2000;
  /** message types (tools/infra/bus.mjs): how hard a message interrupts the session it is sent to */
  const TYPES = [
    { type: 'reply', label: 'Needs a reply', hint: 'Stops every step it takes until it answers.' },
    { type: 'urgent', label: 'Drop everything', hint: 'Stops every step and says to drop what it is doing and answer first.' },
    { type: 'announce', label: 'Announcement', hint: 'Shown to it once on its next step. No answer needed.' },
    { type: 'info', label: 'FYI', hint: 'Goes on the bus and never interrupts.' }];
  const typeInfo = (t) => TYPES.find((x) => x.type === t) || TYPES[0];
  /** the bus message the sessions expect. Returns null when there is nothing to send. */
  function compose(to, text, type) {
    const t = String(text || '').replace(/\r/g, '').trim().slice(0, MAXLEN), a = String(to || '').trim().toLowerCase().replace(/\s+/g, '');
    const ty = type == null ? 'reply' : String(type);
    if (!t || !/^(#\d+|[a-z][a-z-]*)$/.test(a) || !TYPES.some((x) => x.type === ty)) return null;
    return `to: ${a}\nfrom: dan\ntype: ${ty}\n\n${t}`;
  }
  /** 'chief' is not a session of its own on the bus: its order is one message to each project's commander */
  const managers = () => (typeof Projects !== 'undefined' ? Projects : require('./projects.js')).LIST.map((p) => p.manager);   // #14839: every project's commander
  const fanOut = (m) => (/^to: chief\n/.test(m) ? managers().map((to) => `${m.replace(/^to: chief\n/, `to: ${to}\n`)}\n\n(Dan's order to the Chief Commander: it covers every project and outranks a commander's own priorities. The usage caps still apply.)`) : [m]);
  /** the address a message from a run's detail screen goes to: its issue, else its role */
  const addressForRun = (card) => (card && card.issue ? `#${card.issue}` : card && ['commander', 'fixer'].includes(card.role) ? card.role : 'all');
  root.Home = { SPLIT, split, pace, CELLS, STALE_MS, MAXLEN, TYPES, typeInfo, ago, resetsIn, cells, tone, parseUsage, parseDisk, quarantined, gauges, redChecks, landQueue, runnerCount, quietFactor, acctFill, fillSummary, headline, parseBus, addresses, compose, fanOut, addressForRun, field, bodyOf };
  if (typeof module !== 'undefined') module.exports = root.Home;
})(typeof self !== 'undefined' ? self : globalThis);
