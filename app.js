// app.js - MC-Lite phone PWA (#3920): token screen, step 1 'Turn on alerts' (Web Push subscription on the push-subs issue), step 2 the live runs home screen.
// No backend: the GitHub API is called straight from the browser with the token typed once and kept in localStorage.
const REPO = 'hinermandanny-dev/mclite', API = localStorage.getItem('gh-api') || 'https://api.github.com';   // gh-api: only phonerunscheck sets it (a mocked GitHub)
const $ = (h) => { document.getElementById('app').innerHTML = h; };
const tok = () => localStorage.getItem('gh-token');
const gh = async (method, path, body) => {
  const r = await fetch(API + path.replace('{repo}', REPO), { method, cache: 'no-cache', headers: { Authorization: 'Bearer ' + tok(), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`GitHub ${r.status} on ${method} ${path}`);
  return r.status === 204 ? null : r.json();
};
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function subsIssue() {
  const l = await gh('GET', '/repos/{repo}/issues?labels=push-subs&state=open&per_page=1');
  return (l[0] || await gh('POST', '/repos/{repo}/issues', { title: 'push subscriptions (one comment per device; written by the phone app)', labels: ['push-subs'] })).number;
}
async function turnOn() {
  const msg = (t, c) => { document.getElementById('msg').className = c || ''; document.getElementById('msg').textContent = t; };
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return msg('This browser has no push. Open the app from the Home Screen icon (iOS 16.4 or newer).', 'bad');
    if (await Notification.requestPermission() !== 'granted') return msg('Alerts are blocked. Allow them in Settings > Notifications > Projects.', 'bad');
    const reg = await navigator.serviceWorker.ready;
    const key = (await gh('GET', '/repos/{repo}/actions/variables/MCLITE_VAPID')).value;
    const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe();   // #14763: a subscription made under an older key is refused forever
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
    const n = await subsIssue(), at = await gh('GET', `/repos/{repo}/issues/${n}/comments?per_page=100`), w = Subs.upsert(at, sub.toJSON());
    if (w.method === 'PATCH') await gh('PATCH', `/repos/{repo}/issues/comments/${w.id}`, { body: w.body });
    else await gh('POST', `/repos/{repo}/issues/${n}/comments`, { body: w.body });
    msg('Alerts are on for this phone.', 'ok');
  } catch (e) { msg(UI.plain(e), 'bad'); }
}
async function pushOn() { try { if (!('serviceWorker' in navigator)) return false; const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.pushManager && await r.pushManager.getSubscription()); } catch { return false; } }
const dotsNow = (alerts) => UI.dots({ installed: standalone(), token: !!tok(), alerts });
function settings() {
  $(`<div class="card" id="onb">${dotsNow(false).html}${standalone() ? '' : '<p><b>Install it first.</b> Tap Share, then <b>Add to Home Screen</b>, then open it from there. Alerts only work from the installed app.</p>'}
    <button id="on">Turn on alerts</button><p id="msg"><small>Your phone buzzes when a manager needs you.</small></p></div>
    <h2>Token</h2><div class="card"><p class="sub">The GitHub token stays on this phone. Replace it if screens say GitHub did not accept it.</p><button class="alt" id="out">Change token</button></div>`);
  pushOn().then((on) => { const o = document.getElementById('onb'), d = o && o.querySelector('.dots'); if (d) d.outerHTML = dotsNow(on).html; });
  document.getElementById('on').onclick = turnOn;
  UI.twoTap(document.getElementById('out'), 'Signs this phone out until you paste a new one.', () => { localStorage.removeItem('gh-token'); start(); });
}
// ---- step 2 (#4175): the live runs home screen. Auto-refresh every 15 s while the app is open and showing it (also pull down, or on return to the app).
const E = (s) => Runs.esc(s), data = { running: [], queued: [], comments: [], loaded: 0, err: '' }, seen = {};
const markerCache = () => { try { return JSON.parse(localStorage.getItem('run-markers') || '{}'); } catch { return {}; } };
const saveMarkers = (m) => { try { const k = Object.keys(m).slice(-200), o = {}; k.forEach((x) => { o[x] = m[x]; }); localStorage.setItem('run-markers', JSON.stringify(o)); } catch { /* storage may be off: markers are re-found */ } };
// A worker's issue is named by the marker comment the launcher leaves on it. It is found once per run (a few pages of comments since the run started) and remembered.
async function markersFor(runs, comments) {
  const known = { ...markerCache(), ...Runs.parseMarkers(comments) };
  for (const r of runs.filter((x) => ['worker', 'tester', 'fixer', 'commander', 'chore'].includes(Runs.roleOf(x)) && !known[x.id])) {
    if (Date.now() - (seen[r.id] || 0) < 120e3) continue;                    // looked a moment ago: not again for 2 minutes
    seen[r.id] = Date.now();
    for (let p = 1; p <= 4 && !known[r.id]; p++) {
      const page = await gh('GET', `/repos/{repo}/issues/comments?sort=created&direction=asc&per_page=100&page=${p}&since=${encodeURIComponent(r.run_started_at || r.created_at)}`);
      Object.assign(known, Runs.parseMarkers(page));
      if (page.length < 100) break;
    }
  }
  saveMarkers(known);
  return known;
}
/** #14780: the work runs on the test mirror (repo variable MIRROR_REPO, never written down here: this app's code is public), so its runs are read too */
let mirror;
async function mirrorRuns(status) {
  if (mirror === undefined) mirror = await getVar('/repos/{repo}/actions/variables/MIRROR_REPO').catch(() => undefined);
  if (!mirror) return [];
  return ((await gh('GET', `/repos/${mirror}/actions/runs?status=${status}&per_page=50`).catch(() => null)) || { workflow_runs: [] }).workflow_runs.map((r) => ({ ...r, repo: mirror }));
}
async function load() {
  try {
    const [ma, mq, a, q, c] = await Promise.all([mirrorRuns('in_progress'), mirrorRuns('queued'),
      gh('GET', '/repos/{repo}/actions/runs?status=in_progress&per_page=50'), gh('GET', '/repos/{repo}/actions/runs?status=queued&per_page=50'),
      gh('GET', `/repos/{repo}/issues/comments?sort=created&direction=desc&per_page=100&since=${encodeURIComponent(new Date(Date.now() - 3600e3).toISOString())}`)]);
    const all = (a.workflow_runs || []).concat(ma), bg = (r) => Runs.BACKGROUND.includes(Runs.roleOf(r));
    Object.assign(data, { running: Runs.expandPacks(all.filter((r) => !bg(r)), c), background: all.filter(bg).length, queued: (q.workflow_runs || []).concat(mq).filter((r) => !bg(r)), comments: c, loaded: Date.now(), err: '', blind: mirror === undefined });   // blind: never say "nothing is running" when the app could not look
    data.markers = await markersFor(data.running, c);
  } catch (e) { data.err = UI.plain(e); }
}
// ---- Home (#4979): usage, master, the lander queue, runners and the fill. Fetched at most once a minute; each piece fails on its own.
const ACCT_PATH = (n) => `/repos/{repo}/actions/variables/FILL_WORKERS_${n.toUpperCase()}`, ACCOUNTS = ['pro'];   // #5045: each account's own worker count; FILL_WORKERS stays the master on/off
const home = { at: 0, usage: [], fill: null, acct: [], factor: 1, commitAt: '', reds: null, queue: null, runners: null, rnRaw: null, disk: null, busy: false };
async function loadHome(force) {
  if (home.busy || (!force && Date.now() - home.at < 60e3)) return;
  home.busy = true;
  const t = (p) => p.catch(() => undefined);
  try {
    const [u, f, cm, rd, pr, rn, ap, rl, dl] = await Promise.all([t(getVar('/repos/{repo}/actions/variables/MCLITE_USAGE')), t(getVar(FILL)), t(gh('GET', '/repos/{repo}/commits/master')),
      t(gh('GET', '/repos/{repo}/issues?state=open&labels=severe&per_page=100')), t(gh('GET', '/repos/{repo}/pulls?state=open&per_page=50')), t(gh('GET', '/repos/{repo}/actions/runners?per_page=100')),
      t(getVar(ACCT_PATH('pro'))), t(gh('GET', '/repos/{repo}/contents/tools/brain/roles.json')), t(gh('GET', '/repos/{repo}/contents/agreement.json?ref=monster-engine'))]);
    let quiet = null; try { quiet = JSON.parse(decodeURIComponent(escape(atob(String(rl.content).replace(/\s/g, ''))))).fill.quiet; } catch { /* the quiet factor stays 1 */ }   // #5045: targets are the set count x the quiet-hours factor
    try { if (dl) home.deal = JSON.parse(atob(String(dl.content).replace(/\s/g, ''))); } catch { /* the last known split stays */ }
    home.factor = Home.quietFactor(quiet, Date.now()); home.acct = Home.acctFill({ pro: ap }, home.factor);
    Object.assign(home, { at: Date.now(), usage: u ? Home.parseUsage(u, Date.now()) : [], fill: f == null ? null : f, commitAt: cm && cm.commit ? cm.commit.committer.date : '', reds: rd ? Home.redChecks(rd) : null, queue: pr ? Home.landQueue(pr) : null, runners: Home.runnerCount(rn), rnRaw: rn || null, disk: Home.parseDisk(u) });
  } finally { home.busy = false; }
}
const SESSION_ROLES = ['worker', 'tester', 'fixer', 'commander', 'chore'];
const usageHtml = (now) => (home.usage.length ? home.usage.map((a) => { const pc = Home.pace(a.weekResets, now); return `${a.stale ? '<p class="bad">This reading is more than 15 minutes old.</p>' : ''}${meter('Week', a.week, a.weekResets, pc, pc == null ? '' : a.week > pc + 8 ? 'Ahead of pace: it would run out before the reset.' : a.week < pc - 8 ? 'Below pace: there is room to do more.' : 'On pace. The line marks where it should be now.')}${meter('5 hours', a.win, a.winResets)}`; }).join('') : '<p class="empty">Usage is not available yet.</p>');
const meter = (label, pct, iso, pace, note) => (pct == null ? '' : UI.Use({ label, pct, reset: iso ? `resets ${Home.resetsIn(iso, Date.now()) === 'resetting now' ? 'now' : 'in ' + Home.resetsIn(iso, Date.now())}` : '', tone: Home.tone(pct), pace, note }));
/** the ? on a card: tap shows one plain sentence under the number (delegated click, wired once below) */
const helpQ = (t) => `<button type="button" class="q" data-help="${E(t)}" aria-label="What is this?">?</button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button.q'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const t = b.parentElement, old = t.querySelector('.helptxt');
  if (old) old.remove(); else { const p = document.createElement('p'); p.className = 'helptxt'; p.textContent = b.dataset.help; t.appendChild(p); }
}, true);
function gaugesHtml(live, red) {   // runners and disk left with Dan's PC (27 Oct): only what can still go wrong is shown
  const g = Home.gauges({ hosted: true, disk: home.disk, runners: home.runners, quarantined: Home.quarantined(home.rnRaw), queue: home.queue ? home.queue.length : null, reds: 0, live: data.blind || !data.loaded ? 1 : live, fill: home.fill, factor: home.factor });
  return `<div class="gauges" id="gauges">${g.badges.map((b) => `<span class="gb ${b.tone}" data-b="${b.key}">${E(b.key === 'idle' ? 'Idle: no worker has started' : b.text)}</span>`).join('')}${home.factor !== 1 ? '<span class="gb">Quiet hours until 2 pm: no new workers</span>' : ''}</div>`;
}
function splitHtml(now) {
  const s = Home.split(now, home.deal);
  return s ? `<div id="split"><p class="sub">Shared with the Monster game. ${s.lines.map((l) => E(l)).join(' ')}</p></div>` : '';
}
/** the few things that want him, each one tap from the place that settles it */
function needsHtml() {
  const q = ctl.qs.length, news = Tabs.counts.requests || 0, r = home.reds || [];
  return UI.List([q && UI.Li({ mark: 'warn', title: `${q} question${q > 1 ? 's' : ''} waiting for your answer`, sub: Runs.clip(Controls.firstLine(ctl.qs[0].text), 110), href: '#/questions' }),
    news && UI.Li({ mark: 'on', title: `${news} request${news > 1 ? 's have' : ' has'} news`, sub: 'Tap to read the answer', href: '#/requests' }),
    r.length && UI.Li({ mark: 'bad', title: `${r.length} check${r.length > 1 ? 's are' : ' is'} failing on the main code`, sub: `Workers fix these first: ${r.slice(0, 3).join(', ')}${r.length > 3 ? ' and more' : ''}`, href: `https://github.com/${REPO}/issues?q=is%3Aopen+RED+label%3Asevere` })]);
}
function homeHtml() {
  const cs = Runs.cards(data.running, data.queued, data.comments, data.markers), live = cs.filter((c) => c.state === 'running' && SESSION_ROLES.includes(c.role)).length, now = Date.now();
  const red = home.reds ? home.reds.length : null, q = home.queue ? home.queue.length : null, paused = home.fill != null && home.fill !== '' && Number(home.fill) === 0, fs = Home.fillSummary(home.acct, home.fill, home.factor);
  const landed = Runs.ended(data.comments, now).filter((d) => d.ok && now - d.at < 3600e3).length, head = !data.loaded ? 'Looking at the project' : data.blind && !live ? 'Running sessions cannot be read right now' : live ? `${live} session${live > 1 ? 's' : ''} working` : paused ? 'Paused. Nothing is running' : 'Nothing is running right now';
  return `${UI.Hero(head, [data.blind && !live ? null : { t: UI.status({ live, landed, needs: (Tabs.counts.requests || 0) + ctl.qs.length }), id: 'friendly' }, { t: `Updated ${data.loaded ? new Date(data.loaded).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'never'}` }])}
    ${gaugesHtml(live, red)}<div style="height:16px"></div>${needsHtml()}
    <h2>Claude usage</h2><div class="card" id="usage">${usageHtml(now)}${splitHtml(now)}</div>
    <h2>Getting into the game</h2>${UI.List([UI.Li({ title: 'Last change landed', sub: 'Finished work merged into the main code', right: `<span class="rt">${home.commitAt ? E(Home.ago(home.commitAt, now).replace(' ago', '')) : '?'}</span>` }),
      UI.Li({ title: 'Waiting to land', sub: 'Being tested before it goes in', href: `https://github.com/${REPO}/pulls?q=is%3Aopen+label%3Aland`, right: `<span class="rt">${q == null ? '?' : q}</span>` }),
      UI.Li({ title: 'Workers wanted', sub: 'Tap to change', href: '#/controls', right: `<span class="rt">${E(fs.big.replace(/^Pro /, ''))}</span>` })])}
    <h2>Working now</h2>`;
}
const cardHtml = (c) => `<a class="run ${c.state}" href="#/run/${c.key}"><div class="top"><span class="badge" style="background:${c.colour}">${E(c.name)}</span>${c.account ? `<span class="acct">@${E(c.account)}</span>` : ''}${c.model ? `<span class="acct model">${E(Runs.modelName(c.model))}</span>` : ''}<span class="age" data-since="${E(c.startedAt)}">${Runs.elapsed(c.startedAt, Date.now())}</span></div>
  <div class="what">${c.issue ? `<b>#${c.issue}</b> ${E(c.title)}` : E(c.title || c.runTitle)}</div>${c.last ? `<div class="last">${E(c.last.text)}</div>` : ''}</a>`;
let runFilter = 'all';
const endHtml = (d) => `<div class="end"><span class="${d.ok ? 'ok' : 'bad'}">${d.ok ? '&#10003;' : '&#10007;'}</span> <b>${E(d.role)}</b> <span class="chip ${d.ok ? 'landed' : 'red'}">${E(Runs.outcomeLabel(d))}</span>${d.minutes ? ` <small>${d.minutes} min</small>` : ''} <small>${new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>${endStat(d)}<div>${E(d.text)}</div></div>`;
function runsHtml() {
  const cs = Runs.cards(data.running, data.queued, data.comments, data.markers), live = cs.filter((c) => c.state === 'running'), wait = cs.filter((c) => c.state === 'queued'), all = Runs.ended(data.comments, Date.now()), done = Runs.byOutcome(all, runFilter), oc = Runs.outcomeCounts(all);
  return `<div class="bar">${helpQ(UI.CARD_HELP.runs)}<b>${live.length} running</b>${wait.length ? `, ${wait.length} waiting` : ''}<small id="stamp"> &middot; updated ${data.loaded ? new Date(data.loaded).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : 'never'}</small></div>
    ${data.background ? `<p class="sub">Plus ${data.background} background job${data.background > 1 ? 's' : ''} keeping things ticking.</p>` : ''}${data.err ? `<p class="bad">Could not refresh: ${E(data.err)}</p>` : ''}${live.map(cardHtml).join('') || `<p class="empty">${data.blind ? 'The list could not be read. The runs that finished are below.' : 'Nothing is running right now.'}</p>`}
    ${wait.length ? `<h2>Waiting to start</h2>${wait.map(cardHtml).join('')}` : ''}
    <details class="done"><summary>Finished in the last hour (${done.length})</summary><div class="filters" role="group" aria-label="Filter by outcome">${[{ id: 'all', label: 'All' }, ...Runs.OUTCOMES].map((o) => `<button type="button" class="alt flt${o.id === runFilter ? ' on' : ''}" data-flt="${o.id}">${E(o.label)} ${oc[o.id]}</button>`).join('')}</div>${done.map(endHtml).join('') || '<p class="empty">No runs ended yet.</p>'}</details>`;
}
let openDone = false;
/** one line of numbers for a finished run: model, tokens, USD, turns, the Pro 5h change */
const endStat = (d) => d.model ? `<div class="tokline">${E(Runs.modelName(d.model))} &middot; ${Runs.fmtTok(d.tin + d.tout + d.cw + d.cr)} tokens (${Runs.fmtTok(d.tout)} out) &middot; $${d.cost.toFixed(2)} &middot; ${d.turns} turns${d.to5h != null ? ` &middot; ${E(d.acct)} 5h ${d.from5h}&rarr;${d.to5h}%` : ''}</div>` : '';
function drawRuns() {
  const d = document.querySelector('details.done'); if (d) openDone = d.open;
  $(`${homeHtml()}${runsHtml()}`); setBadge();
  document.querySelectorAll('[data-flt]').forEach((b) => { b.onclick = () => { runFilter = b.dataset.flt; openDone = true; drawRuns(); }; });
  const n = document.querySelector('details.done'); if (n && openDone) n.open = true;
}
async function refresh() { if (route.at !== 'home') return; await load(); if (route.at === 'home') drawRuns(); loadHome().then(() => { if (route.at === 'home' && home.at) drawRuns(); }).catch(() => {}); }
/** pull-down and return-to-app reload whatever screen is showing, not only Home (#14772) */
async function reloadScreen() {
  if (!tok()) return;
  const at = route.at || '';
  if (at === 'projects') return loadQuestions();
  if (at === 'home') { await load(); await loadHome(true).catch(() => {}); if (route.at === 'home') drawRuns(); return; }
  if (at === 'm-talk') return pollBus();
  if (at.startsWith('m-')) return Monster.reload(route.arg);
  if (at === 'bus') return pollBus();
  if (at === 'requests') { rq.at = 0; return pollRequests(); }
  if (at === 'questions') return pollQuestions();
  if (at === 'controls') { try { await loadFill(); } catch (e) { ctl.msg = need(e); } return drawControls(); }
  if (at === 'stats') return showStats();
  if (at === 'inbox') return showInbox();
  if (at === 'bugs') return Bugs.show($, (path, body) => gh('POST', path, body), true);
  if (at === 'mobs') { try { await loadMobs(true); if (route.at === 'mobs') drawMobs(); } catch { /* the old list stays */ } }
}
// ---- tap a card: its issue, its PR/branch, the lines it posted, and the tail of its log when GitHub lets the phone read it
async function detail(id) {
  $(UI.Skeleton(5));
  if (!data.loaded) await load();
  const c = Runs.cards(data.running, data.queued, data.comments, data.markers).find((x) => x.key === String(id) || String(x.id) === String(id));
  if (route.at !== 'run') return;
  if (!c) return $('<a class="back" href="#/mc">&larr; Home</a><div class="card"><p>That run has finished or is not in the list any more. It is under &ldquo;Finished in the last hour&rdquo; if it ended recently.</p></div>');
  let jobs = [], pr = null, log = ''; const at = c.repo || REPO; id = c.id;
  try { jobs = (await gh('GET', `/repos/${at}/actions/runs/${id}/jobs`)).jobs || []; } catch { /* shown without the job */ }
  if (c.issue) { try { pr = (await gh('GET', '/repos/{repo}/pulls?state=open&per_page=100')).find((p) => p.head.ref.startsWith(`work/${c.issue}-`) || new RegExp(`#${c.issue}\\b`).test(p.title)) || null; } catch { /* no PR info */ } }
  const job = jobs.find((j) => j.status === 'in_progress') || jobs[jobs.length - 1];
  if (job) { try { const r = await fetch(`${API}/repos/${at}/actions/jobs/${job.id}/logs`, { headers: { Authorization: 'Bearer ' + tok() } }); if (r.ok) log = (await r.text()).split('\n').filter(Boolean).slice(-20).join('\n'); } catch { /* the log host may refuse the phone: say so below */ } }
  const mine = data.comments.filter((x) => !String(x.body || '').startsWith(Runs.MARK) && Date.parse(x.created_at) >= Date.parse(c.startedAt) && (c.issue ? new RegExp(`#${c.issue}\\b`).test(Runs.bodyText(x.body)) : new RegExp(`^${c.role}:`, 'i').test(Runs.bodyText(x.body)))).slice(0, 20);
  const step = job && (job.steps || []).find((s) => s.status === 'in_progress');
  $(`<a class="back" href="#/mc">&larr; Home</a><div class="card"><div class="top"><span class="badge" style="background:${c.colour}">${E(c.name)}</span>${c.account ? `<span class="acct">@${E(c.account)}</span>` : ''}${c.model ? `<span class="acct model">${E(Runs.modelName(c.model))}</span>` : ''}<span class="age" data-since="${E(c.startedAt)}">${Runs.elapsed(c.startedAt, Date.now())}</span></div>
    <div class="what">${c.issue ? `<b>#${c.issue}</b> ${E(c.title)}` : E(c.title || c.runTitle)}</div>
    <p><small>${c.state === 'queued' ? 'Waiting for a runner.' : `Running on ${E((job && job.runner_name) || 'a runner')}${step ? `, step: ${E(step.name)}` : ''}.`}</small></p>
    ${c.issue ? `<p><a href="https://github.com/${REPO}/issues/${c.issue}">Issue #${c.issue}</a>${pr ? ` &middot; <a href="${E(pr.html_url)}">PR #${pr.number}</a> <small>(${E(pr.head.ref)})</small>` : ' <small>&middot; no PR yet</small>'}</p>` : ''}
    <p><a href="${E(c.url)}">Open the run on GitHub</a></p></div>
    <h2>Message this session</h2>${talkBox(Home.addressForRun(c), c.issue ? 'The session on this issue reads it at its next step, usually within a few minutes.' : 'This run has no issue of its own, so the message goes to ' + Home.addressForRun(c) + '.')}
    <p class="tokline">Tokens and cost appear when this run ends (Claude reports them only then)</p><h2>Last lines it posted</h2><div class="card">${mine.map((x) => `<div class="end"><small>${new Date(x.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small><div>${E(Runs.clip(Runs.bodyText(x.body), 240))}</div></div>`).join('') || '<p class="empty">It has not posted anything yet.</p>'}</div>
    <h2>End of the run log</h2><div class="card">${log ? `<pre>${E(log)}</pre>` : '<p class="empty">GitHub did not let the phone read the log. Use &ldquo;Open the run on GitHub&rdquo; above.</p>'}</div>`);
  wireTalk();
}
// ---- talk to the runners (#4979): a message box on a run, and the Talk tab with the live bus
const talk = { to: 'commander', type: 'reply', text: '', msg: '', bad: false, all: false, feed: [], loaded: 0, busy: false };
const typePicker = () => `<div class="types" role="radiogroup" aria-label="Message type">${Home.TYPES.map((t) => `<button type="button" class="alt ty${talk.type === t.type ? ' on' : ''}" data-ty="${t.type}" role="radio" aria-checked="${talk.type === t.type}">${E(t.label)}</button>`).join('')}</div><small id="tytxt" style="display:block">${E(Home.typeInfo(talk.type).hint)}</small>`;
function talkBox(to, hint) {
  return `<div class="card" data-to="${E(to)}"><textarea id="tt" placeholder="${to === 'monster' ? 'Write to its manager' : `Write to ${E(to)}`}" aria-label="Message to ${E(to)}">${E(talk.text)}</textarea>${typePicker()}<small id="thint">${E(hint)}</small>
    <button id="tsend">Send to ${E(to)}</button><p id="tmsg" class="${talk.bad ? 'bad' : 'ok'}">${E(talk.msg)}</p></div>`;
}
async function sendTalk(to, text) {
  const m = Home.compose(to, text, talk.type);
  if (!m) { talk.msg = 'Write a message first.'; talk.bad = true; return false; }
  try { for (const x of Home.fanOut(m)) await postBus(x); talk.text = ''; talk.msg = `Sent to ${to}.`; talk.bad = false; return true; } catch (e) { talk.msg = need(e); talk.bad = true; return false; }
}
function wireTalk() {
  const box = document.querySelector('[data-to]'), ta = document.getElementById('tt'), btn = document.getElementById('tsend');
  if (!box || !ta || !btn) return;
  ta.oninput = () => { talk.text = ta.value; };
  document.querySelectorAll('button.ty').forEach((b) => { b.onclick = () => { talk.type = b.dataset.ty; document.querySelectorAll('button.ty').forEach((x) => { const on = x.dataset.ty === talk.type; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); const t = document.getElementById('tytxt'); if (t) t.textContent = Home.typeInfo(talk.type).hint; }; });
  btn.onclick = async () => { btn.disabled = true; const ok = await sendTalk(box.dataset.to, ta.value); if (route.at === 'bus' || route.at === 'm-talk') { await busFeed(); drawBus(); } else if (route.at === 'run') { const p = document.getElementById('tmsg'); if (p) { p.textContent = talk.msg; p.className = talk.bad ? 'bad' : 'ok'; } ta.value = talk.text; btn.disabled = false; } if (!ok) btn.disabled = false; };
}
async function busFeed() {
  const bus = await busNumber(), since = encodeURIComponent(new Date(Date.now() - (route.at === 'm-talk' ? 72 : 6) * 3600e3).toISOString()), out = [];
  for (let p = 1; p <= 3; p++) {
    const page = await gh('GET', `/repos/{repo}/issues/${bus}/comments?per_page=100&page=${p}&since=${since}`); out.push(...page);
    if (page.length < 100) break;
  }
  talk.feed = Home.parseBus(out); talk.loaded = Date.now();
}
const talkVisible = (m) => (route.at === 'm-talk' ? m.from === 'monster' || m.to === 'monster' : talk.all || (m.to !== 'log' && m.from !== 'brain'));
function feedHtml() {
  const rows = talk.feed.filter(talkVisible).slice(0, 60);
  return rows.map((m) => `<div class="msg ${m.from === 'dan' ? 'dan' : ''}"><div class="who"><b>${E(m.from)}</b> to ${E(m.to)}${m.type && m.type !== 'reply' ? ` <span class="x">${E(Home.typeInfo(m.type).label.toLowerCase())}</span>` : ''} &middot; ${E(Home.ago(m.at, Date.now()))}${m.n > 1 ? ` <span class="x">&times;${m.n}</span>` : ''}</div><div class="t">${Requests.md(Runs.clip(m.text, 1500))}</div></div>`).join('') || `<p class="empty">${route.at === 'm-talk' ? 'No messages with monster in the last 3 days' : 'Nothing on the bus in the last 6 hours'}.</p>`;
}
/** the Monster game's own Talk: only the mail to and from its manager */
function drawMonster() {
  $(`${talkBox('monster', 'Its manager reads this at its next check, usually within a few minutes.')}<h2>Conversation</h2><div id="feed">${feedHtml()}</div>`);
  wireTalk();
}
function drawBus() {
  if (route.at === 'm-talk') return drawMonster();
  if (route.at !== 'bus') return;
  const cards = Runs.cards(data.running, data.queued, data.comments, data.markers), addr = Home.addresses(cards);
  if (!addr.some((a) => a.to === talk.to)) talk.to = 'commander';
  const cur = addr.find((a) => a.to === talk.to);
  $(`<div class="card" data-to="${E(talk.to)}"><select id="tto" aria-label="Send to">${addr.map((a) => `<option value="${E(a.to)}"${a.to === talk.to ? ' selected' : ''}>${E(a.label)}</option>`).join('')}</select>
    <textarea id="tt" placeholder="Write a message" aria-label="Message">${E(talk.text)}</textarea>${typePicker()}<small id="thint">${E(cur.hint)}.</small><button id="tsend">Send</button><p id="tmsg" class="${talk.bad ? 'bad' : 'ok'}">${E(talk.msg)}</p></div>
    <h2>Last 6 hours</h2><div class="seg" id="tall"><button data-all="0" class="${talk.all ? '' : 'on'}">Conversations</button><button data-all="1" class="${talk.all ? 'on' : ''}">Everything</button></div><div id="feed">${feedHtml()}</div>`);
  document.getElementById('tto').onchange = (e) => { talk.to = e.target.value; document.querySelector('[data-to]').dataset.to = talk.to; drawBus(); };
  document.querySelectorAll('#tall button').forEach((b) => { b.onclick = () => { talk.all = b.dataset.all === '1'; drawBus(); }; });
  wireTalk();
}
async function showBus() {
  talk.msg = ''; if (!talk.loaded) $(UI.Skeleton(5));
  if (!data.loaded) await load();
  try { await busFeed(); } catch (e) { talk.msg = need(e); talk.bad = true; }
  drawBus();
}
async function pollBus() { if ((route.at !== 'bus' && route.at !== 'm-talk') || document.hidden || !tok() || talk.busy) return; talk.busy = true; try { await busFeed(); const f = document.getElementById('feed'); if (f && (route.at === 'bus' || route.at === 'm-talk')) f.innerHTML = feedHtml(); } catch { /* next poll */ } talk.busy = false; }
// ---- step 3 (#4176): one-tap controls and the questions to Dan
const FILL = '/repos/{repo}/actions/variables/FILL_WORKERS', BEFORE = '/repos/{repo}/actions/variables/FILL_WORKERS_BEFORE_PAUSE';
const ctl = { fill: undefined, before: undefined, acct: { pro: null }, acctPending: { pro: null }, pending: null, msg: '', armed: '', qs: [], qMsg: '', qLoaded: 0 };
const getVar = async (path) => { try { return (await gh('GET', path)).value; } catch (e) { if (/ 404 /.test(e.message)) return null; throw e; } };
async function setVar(path, name, value) {                              // value null = remove the variable (the brain then follows roles.json)
  if (value == null) { try { await gh('DELETE', path); } catch (e) { if (!/ 404 /.test(e.message)) throw e; } return; }
  try { await gh('PATCH', path, { name, value: String(value) }); } catch (e) { if (!/ 404 /.test(e.message)) throw e; await gh('POST', '/repos/{repo}/actions/variables', { name, value: String(value) }); }
}
let busNo = 0;
const busNumber = async () => busNo || (busNo = (await gh('GET', '/repos/{repo}/issues?labels=bus&state=open&per_page=1'))[0].number);
const postBus = async (body) => gh('POST', `/repos/{repo}/issues/${await busNumber()}/comments`, { body });
// #14875: the one list of what the phone token needs (the token screen and every 'not allowed' message). Contents is write on monster-engine: the Monster switch and gate sign-off are files.
const TOKEN_NEEDS = 'Repositories: mclite and monster-engine. Read and write: Actions, Variables, Issues and Contents. Read only: Pull requests.';
const need = (e) => (/ (401|403) /.test(e.message) ? `This token is not allowed to do that. The phone token needs these. ${TOKEN_NEEDS}` : UI.plain(e));
const loadFill = async () => { ctl.fill = await getVar(FILL); ctl.before = await getVar(BEFORE); for (const n of ACCOUNTS) ctl.acct[n] = await getVar(ACCT_PATH(n)); };
async function applyAcct(name, n) {                                       // n null = remove the switch (that account follows roles.json again)
  try { if (n != null) n = Controls.clampFill(n); await setVar(ACCT_PATH(name), 'FILL_WORKERS_' + name.toUpperCase(), n); await postBus(Controls.busAcctLine(name, n)); ctl.acct[name] = n == null ? null : String(n); ctl.msg = n == null ? 'The brain chooses the worker count again.' : `Workers set to ${n}. It takes effect within a few minutes.`; } catch (e) { ctl.msg = need(e); }
}
const acctTimers = {};
function stepAcct(name, d) {
  const cur = ctl.acctPending[name] != null ? ctl.acctPending[name] : (ctl.acct[name] == null || ctl.acct[name] === '' ? 0 : Controls.clampFill(ctl.acct[name]));
  ctl.acctPending[name] = Controls.clampFill(cur + d); drawControls(); clearTimeout(acctTimers[name]);
  acctTimers[name] = setTimeout(async () => { const n = ctl.acctPending[name]; ctl.acctPending[name] = null; await applyAcct(name, n); if (route.at === 'controls') drawControls(); }, 900);
}
async function applyFill(n) {
  n = Controls.clampFill(n);
  try { await setVar(FILL, 'FILL_WORKERS', n); await postBus(Controls.busFillLine(n)); ctl.fill = String(n); ctl.msg = `Fill set to ${n}. It takes effect within a few minutes.`; } catch (e) { ctl.msg = need(e); }
}
let fillTimer = null;
function step(d) {                                                      // one tap = one step; the write follows 0.9 s after the last tap
  const cur = ctl.pending != null ? ctl.pending : (Controls.fillLabel(ctl.fill) === 'auto' ? 5 : Controls.clampFill(ctl.fill));
  ctl.pending = Controls.clampFill(cur + d); drawControls(); clearTimeout(fillTimer);
  fillTimer = setTimeout(async () => { const n = ctl.pending; ctl.pending = null; await applyFill(n); if (route.at === 'controls') drawControls(); }, 900);
}
async function pauseResume() {
  try {
    await loadFill(); const p = Controls.pausePlan(ctl.fill, ctl.before);
    if (p.paused) { await setVar(FILL, 'FILL_WORKERS', p.resumeTo === 'auto' ? null : p.resumeTo); await setVar(BEFORE, 'FILL_WORKERS_BEFORE_PAUSE', null); await postBus(Controls.busFillLine(p.resumeTo)); ctl.msg = `Resumed: the fill is back to ${p.resumeTo}.`; }
    else { await setVar(BEFORE, 'FILL_WORKERS_BEFORE_PAUSE', p.saveBefore); await setVar(FILL, 'FILL_WORKERS', p.setTo); await postBus(Controls.busFillLine(0)); ctl.msg = 'Paused: no new workers start. Running ones finish their issue.'; }
    await loadFill();
  } catch (e) { ctl.msg = need(e); }
  drawControls();
}
/** a session costs usage: the first tap arms the button, the second sends. #14780: the workflow this used to start retired with the brain VM; mail is what wakes a role now */
async function startRole(role) {
  if (ctl.armed !== role) { ctl.armed = role; drawControls(); setTimeout(() => { if (ctl.armed === role) { ctl.armed = ''; if (route.at === 'controls') drawControls(); } }, 4000); return; }
  ctl.armed = '';
  try { await postBus(Controls.wakeMessage(role)); ctl.msg = `The ${role} is starting (about a minute). Its report comes in Talk.`; } catch (e) { ctl.msg = need(e); }
  drawControls();
}
async function drawControls() {
  if (route.at !== 'controls') return;
  const shown = ctl.pending != null ? String(ctl.pending) : Controls.fillLabel(ctl.fill), paused = shown === '0';
  const per = (n) => { const v = ctl.acctPending[n] != null ? String(ctl.acctPending[n]) : ctl.acct[n] == null || ctl.acct[n] === '' ? 'auto' : String(ctl.acct[n]); return `<div class="fillrow"><button class="alt step" id="m-${n}" aria-label="one fewer ${n} worker">&minus;</button><div class="big"><span>${E(v)}</span><small>${v === 'auto' ? 'the brain decides' : home.factor !== 1 ? `quiet hours: ${Math.ceil(Number(v) * home.factor)} run now` : 'at the same time'}</small></div><button class="alt step" id="p-${n}" aria-label="one more ${n} worker">+</button></div>`; };
  $(`<h2 style="margin-top:0">Workers${UI.Help('fill')}</h2><div class="card">${ACCOUNTS.map(per).join('')}<button class="${paused ? '' : 'alt'}" id="pause" style="margin-top:16px">${paused ? `Resume the fill${ctl.before ? ` (back to ${E(ctl.before)})` : ''}` : 'Pause the fill'}</button><p id="cmsg" class="${/not allowed|GitHub \d/.test(ctl.msg) ? 'bad' : 'ok'}">${E(ctl.msg)}</p></div>
    <h2>Start a session</h2><div class="card"><p class="sub">Each one uses some of the weekly limit.</p><button class="${ctl.armed === 'commander' ? 'warn' : 'alt'}" id="s-commander">${ctl.armed === 'commander' ? 'Tap again to start the commander' : 'Start the commander'}</button>
    <button class="${ctl.armed === 'fixer' ? 'warn' : 'alt'}" id="s-fixer">${ctl.armed === 'fixer' ? 'Tap again to start the fixer' : 'Start the fixer'}</button></div>
    <details class="done"${ctl.adv ? ' open' : ''} id="adv"><summary>Master switch and defaults</summary><p class="sub">The master count sits above the worker count. At 0 nothing starts.</p><div class="fillrow"><button class="alt step" id="minus" aria-label="lower the master count">&minus;</button><div class="big"><span id="fillN">${E(shown)}</span><small>${shown === 'auto' ? 'the brain decides' : 'master count'}</small></div><button class="alt step" id="plus" aria-label="raise the master count">+</button></div>
    ${ACCOUNTS.map((n) => `<button class="alt" id="c-${n}" style="margin-bottom:12px"${ctl.acct[n] == null ? ' disabled' : ''}>Let the brain choose the worker count</button>`).join('')}</details>`);
  document.getElementById('adv').ontoggle = (e) => { ctl.adv = e.target.open; };
  document.getElementById('minus').onclick = () => step(-1); document.getElementById('plus').onclick = () => step(1);
  { const pb = document.getElementById('pause'); if (paused) pb.onclick = pauseResume; else UI.twoTap(pb, UI.CONSEQUENCE.pause(0), pauseResume); }
  for (const n of ACCOUNTS) { document.getElementById('m-' + n).onclick = () => stepAcct(n, -1); document.getElementById('p-' + n).onclick = () => stepAcct(n, 1); document.getElementById('c-' + n).onclick = async () => { await applyAcct(n, null); drawControls(); }; }
  document.getElementById('s-commander').onclick = () => startRole('commander'); document.getElementById('s-fixer').onclick = () => startRole('fixer');
}
async function showControls() { ctl.msg = ''; $(UI.Skeleton(5)); try { await loadFill(); await loadHome().catch(() => {}); } catch (e) { ctl.msg = need(e); } drawControls(); }
// ---- questions to Dan: button cards; the icon badge is how many are open
function setBadge() {
  const n = Controls.badgeCount(ctl.qs), t = document.getElementById('qn'); if (t) t.textContent = n || '';
  try { if (n && navigator.setAppBadge) navigator.setAppBadge(n); else if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch { /* the Badging API is optional */ }
}
async function loadQuestions() {
  const l = await gh('GET', '/repos/{repo}/issues?labels=dan-questions&state=open&per_page=1');
  ctl.qs = l.length ? Controls.openQuestions(await gh('GET', `/repos/{repo}/issues/${l[0].number}/comments?per_page=100&since=${encodeURIComponent(new Date(Date.now() - 14 * 864e5).toISOString())}`)) : [];
  ctl.qLoaded = Date.now(); setBadge();
}
function drawQuestions() {
  if (route.at !== 'questions') return;
  $(`${ctl.qMsg ? `<p class="${/not allowed|GitHub \d/.test(ctl.qMsg) ? 'bad' : 'ok'}">${E(ctl.qMsg)}</p>` : ''}${ctl.qs.map((q, i) => `<div class="card q"><small>from ${E(q.from)} &middot; ${new Date(q.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</small>
      <div class="qtext">${E(q.text).replace(/\n/g, '<br>')}</div>${q.options.map((o, j) => `<button class="alt opt" data-q="${i}" data-o="${j}">${E(o)}</button>`).join('')}</div>`).join('') || '<p class="empty">No questions waiting for you.</p>'}`);
  document.querySelectorAll('button.opt').forEach((b) => { b.onclick = () => answerQ(Number(b.dataset.q), Number(b.dataset.o)); });
}
const answerOnce = Controls.onceGate();   // #14853: four taps while the post was in flight sent four answers
async function answerQ(i, j) {
  const q = ctl.qs[i], c = q && q.options[j]; if (!c) return;
  const msg = Controls.answerMessage(q, c);
  document.querySelectorAll(`button.opt[data-q="${i}"]`).forEach((b) => { b.disabled = true; });
  try {
    if (!(await answerOnce(msg, () => postBus(msg)))) return;
    try { await gh('PATCH', `/repos/{repo}/issues/comments/${q.mirrorId}`, { body: Controls.answeredBody(q, c) }); } catch { /* answered on the bus is what counts */ }
    ctl.qs = ctl.qs.filter((x) => x.busId !== q.busId); ctl.qMsg = `Sent: ${c}`;
  } catch (e) { ctl.qMsg = need(e); }
  setBadge(); drawQuestions();
}
async function showQuestions() { ctl.qMsg = ''; if (!ctl.qLoaded) $(UI.Skeleton(5)); try { await loadQuestions(); } catch (e) { ctl.qMsg = need(e); } drawQuestions(); }
async function pollQuestions() { if (!tok() || document.hidden) return; try { await loadQuestions(); if (route.at === 'questions' && !document.activeElement.classList.contains('opt')) drawQuestions(); } catch { /* the next poll tries again */ } }
// ---- Requests tab (#7685, Dan 15 Oct): any request in words; the handler's comments appear as they are written; dashboards, results and Undo buttons render from fenced blocks (requests.js has the contract)
const RQ_MS = Number(localStorage.getItem('rq-poll-ms')) || 10000;   // only phonerequestscheck shortens it
const rq = { list: [], last: {}, at: 0, open: 0, issue: null, comments: [], sig: '', msg: '', bad: false, text: '', reply: '', busy: false, seen: (() => { try { return JSON.parse(localStorage.getItem('req-seen') || '{}'); } catch { return {}; } })() };
const rqSeen = (n, upd) => { rq.seen[n] = Math.max(Date.now(), Date.parse(upd) || 0); try { localStorage.setItem('req-seen', JSON.stringify(rq.seen)); } catch { /* optional */ } };
function setReqBadge() { const n = Requests.unseenCount(rq.list.filter((r) => r.n), rq.seen), t0 = (Tabs.counts.requests = n), t = document.getElementById('rn'); if (t) t.textContent = n ? String(n) : ''; }
async function loadRequests() {
  const l = (await gh('GET', '/repos/{repo}/issues?labels=request&state=all&per_page=50&sort=updated&direction=desc')).filter((i) => !i.pull_request);
  const pend = rq.list.filter((r) => !r.n), real = Requests.sortList(l.map(Requests.parseIssue).filter((r) => !r.archived));
  rq.list = pend.concat(real); rq.at = Date.now(); setReqBadge();
  for (const r of real.slice(0, 12)) {                                       // the newest comment of each card, fetched only when the request changed
    if (rq.last[r.n] && rq.last[r.n].upd === r.updated) continue;
    try { rq.last[r.n] = { upd: r.updated, text: Requests.latest(await gh('GET', `/repos/{repo}/issues/${r.n}/comments?per_page=100`)) }; } catch { /* next poll */ }
  }
}
const rqCard = (r) => `<a class="rq" href="#/requests/${r.n}"><div class="top"><span class="chip ${r.status || 'waiting'}">${E(r.pending ? 'Sending' : Requests.STATUS[r.status] || 'Request')}</span>${Requests.unseenCount([r], rq.seen) && r.n ? '<span class="dot" aria-label="new"></span>' : ''}<span class="age">${r.updated ? E(Home.ago(r.updated, Date.now())) : ''}</span></div><div class="what">${E(r.title)}</div>${rq.last[r.n] && rq.last[r.n].text ? `<div class="last">${E(rq.last[r.n].text)}</div>` : ''}</a>`;
function drawRequests() {
  if (route.at !== 'requests' || rq.open) return;
  $(`<div class="card"><textarea id="rqt" placeholder="What do you want done?" aria-label="New request">${E(rq.text)}</textarea><button id="rqsend"${rq.busy ? ' disabled' : ''}>Send request</button><p id="rqmsg" class="${rq.bad ? 'bad' : 'ok'}">${E(rq.msg)}</p></div>
    ${rq.list.map(rqCard).join('') || '<p class="empty">Nothing asked yet. Whatever you send here is worked on, and it only says Done once it is really finished and live.</p>'}${rq.list.some((r) => r.status === 'done') ? '<button class="alt" id="rqclear">Clear the finished ones</button>' : ''}`);
  { const cl = document.getElementById('rqclear'); if (cl) cl.onclick = clearDone; }
  const ta = document.getElementById('rqt'); ta.oninput = () => { rq.text = ta.value; };
  document.getElementById('rqsend').onclick = sendRequest;
}
/** hides finished requests from the phone (label req:archived); nothing is deleted on GitHub */
async function clearDone() {
  const l = rq.list.filter((r) => r.n && r.status === 'done'); const b = document.getElementById('rqclear'); if (b) b.disabled = true;
  try { for (const r of l) { await gh('POST', `/repos/{repo}/issues/${r.n}/labels`, { labels: [Requests.ARCHIVED] }); rq.list = rq.list.filter((x) => x !== r); } rq.msg = ''; } catch (e) { rq.msg = need(e); rq.bad = true; }
  setReqBadge(); drawRequests();
}
async function sendRequest() {
  const c = Requests.composeIssue(rq.text);
  if (!c) { rq.msg = 'Write your request first.'; rq.bad = true; return drawRequests(); }
  const card = { n: 0, pending: true, title: c.title, status: 'waiting', updated: new Date().toISOString() }; rq.list.unshift(card); rq.text = ''; rq.msg = ''; rq.busy = true; drawRequests();
  try {
    const iss = await gh('POST', '/repos/{repo}/issues', c); rqSeen(iss.number, iss.updated_at);
    rq.list = rq.list.filter((r) => r !== card); rq.list.unshift(Requests.parseIssue(iss));
    try { await postBus(Requests.busMail(iss.number)); rq.msg = 'Sent. The handler has been woken.'; rq.bad = false; } catch (e) { rq.msg = 'Saved as #' + iss.number + ' but the handler was not woken: ' + need(e); rq.bad = true; }
  } catch (e) { rq.list = rq.list.filter((r) => r !== card); rq.text = c.body.replace(/\n<!-- request -->$/, ''); rq.msg = need(e); rq.bad = true; }
  rq.busy = false; drawRequests();
}
async function loadThread(n) {
  const [iss, cs] = await Promise.all([gh('GET', `/repos/{repo}/issues/${n}`), gh('GET', `/repos/{repo}/issues/${n}/comments?per_page=100`)]);
  rq.issue = Requests.parseIssue(iss); rq.comments = cs; rqSeen(n, iss.updated_at); setReqBadge();
}
const threadSig = () => rq.comments.map((c) => c.id + ':' + (c.updated_at || '')).join() + '|' + (rq.issue ? rq.issue.status : '');
function commentsHtml() {
  const done = Requests.undone(rq.comments);
  return Requests.thread(rq.comments).map((c) => `<div class="msg ${c.from === 'dan' ? 'dan' : ''}"><div class="who"><b>${E(c.from)}</b> &middot; ${E(Home.ago(c.at, Date.now()))}</div>${c.text ? `<div class="t">${Requests.md(c.text)}</div>` : ''}${c.blocks.map((b) =>
    b.type === 'result' ? `<div class="result">${Requests.md(b.body)}</div>`
    : b.type === 'undo' ? `<div class="undo"><b>${E(b.undo.what)}</b><small>${E(b.undo.undo || '')}</small>${done.has(b.undo.id) ? '<p class="ok">undo requested</p>' : `<button class="alt" data-undo="${E(b.undo.id)}">Undo</button>`}</div>`
    : (Requests.dashboardFrame(b.body) ? `<div class="dashbox">${Requests.dashboardFrame(b.body)}<button class="alt fsb">Full screen</button></div>` : '<p class="bad">A dashboard was too big to show (over 60,000 characters).</p>')).join('')}</div>`).join('');
}
function wireThread() {
  document.querySelectorAll('button[data-undo]').forEach((b) => { b.onclick = () => sendThread(Requests.undoComment(b.dataset.undo), 'undo requested'); });
  document.querySelectorAll('button.fsb').forEach((b) => { b.onclick = () => { const bx = b.closest('.dashbox'), on = bx.classList.toggle('fs'); b.textContent = on ? 'Close' : 'Full screen'; }; });
}
function drawThread(keep) {
  if (route.at !== 'requests' || !rq.open || !rq.issue) return;
  const near = innerHeight + scrollY >= document.body.scrollHeight - 80, box = document.getElementById('rqc');
  if (box && keep) { box.innerHTML = commentsHtml(); document.getElementById('rqchip').textContent = Requests.STATUS[rq.issue.status] || 'Request'; document.getElementById('rqchip').className = 'chip ' + (rq.issue.status || 'waiting'); wireThread(); if (near) scrollTo(0, document.body.scrollHeight); return; }
  $(`<a class="back" href="#/requests">&larr; Requests</a><div class="card"><div class="top"><span id="rqchip" class="chip ${rq.issue.status || 'waiting'}">${E(Requests.STATUS[rq.issue.status] || 'Request')}</span><span class="age">#${rq.issue.n}</span></div><div class="what">${Requests.md(rq.issue.text)}</div></div>
    <div id="rqc">${commentsHtml()}</div><div class="card" style="margin-top:16px"><textarea id="rqr" placeholder="Reply, or ask for a change" aria-label="Reply">${E(rq.reply)}</textarea><button id="rqrsend">Send</button><p id="rqmsg" class="${rq.bad ? 'bad' : 'ok'}">${E(rq.msg)}</p></div>`);
  document.getElementById('rqr').oninput = (e) => { rq.reply = e.target.value; };
  document.getElementById('rqrsend').onclick = () => sendThread(Requests.followUp(rq.reply), 'Sent.');
  wireThread(); scrollTo(0, document.body.scrollHeight);
}
async function sendThread(body, ok) {
  if (!body) { rq.msg = 'Write a reply first.'; rq.bad = true; const p = document.getElementById('rqmsg'); if (p) { p.className = 'bad'; p.textContent = rq.msg; } return; }
  const n = rq.open; rq.busy = true;
  try { await gh('POST', `/repos/{repo}/issues/${n}/comments`, { body }); if (/^from: dan\n\n(?!undo )/.test(body)) rq.reply = '';
    try { await postBus(Requests.busMail(n)); rq.msg = ok; rq.bad = false; } catch (e) { rq.msg = 'Saved, but the handler was not woken: ' + need(e); rq.bad = true; }
    await loadThread(n); } catch (e) { rq.msg = need(e); rq.bad = true; }
  rq.busy = false; rq.sig = threadSig(); drawThread(false);
}
async function showRequests(n) {
  rq.open = n ? Number(n) : 0; rq.msg = ''; rq.bad = false;
  if (!rq.open) { if (!rq.at) $(UI.Skeleton(5)); try { await loadRequests(); } catch (e) { rq.msg = need(e); rq.bad = true; } return drawRequests(); }
  $(UI.Skeleton(5));
  try { await loadThread(rq.open); } catch (e) { rq.issue = null; return $(`<a class="back" href="#/requests">&larr; Requests</a><p class="bad">${E(need(e))}</p>`); }
  rq.sig = threadSig(); drawThread(false);
}
async function pollRequests() {
  if (!tok() || document.hidden || rq.busy) return;
  try {
    if (route.at === 'requests' && rq.open) { await loadThread(rq.open); const s = threadSig(); if (s !== rq.sig) { rq.sig = s; drawThread(true); } }
    else if (route.at === 'requests' || Date.now() - rq.at > RQ_MS * 3) { await loadRequests(); if (route.at === 'requests' && !rq.open && document.activeElement.id !== 'rqt') drawRequests(); }
  } catch { /* the next poll tries again */ }
}
// ---- Stats tab (Dan, 10 Oct): usage and run statistics from the bus's 'run ended' lines (last 24 h) plus the project tiles
const stat = { at: 0, list: [], err: '' };
async function loadStats() {
  const bus = await busNumber(), since = encodeURIComponent(new Date(Date.now() - 24 * 3600e3).toISOString()), out = [];
  for (let p = 1; p <= 6; p++) {
    const page = await gh('GET', `/repos/{repo}/issues/${bus}/comments?per_page=100&page=${p}&since=${since}`); out.push(...page);
    if (page.length < 100) break;
  }
  stat.list = Runs.ended(out, Date.now(), 24 * 3600e3); stat.at = Date.now();
}
const money = (x) => '$' + (x >= 10 ? x.toFixed(0) : x.toFixed(2));
const rowHtml = (name, g) => `<div class="srow"><b>${E(name)}</b><span>${g.runs} runs (${g.ok} ok)</span><span>${money(g.cost)}</span><span>${Runs.fmtTok(g.tokens)} tok</span><span>${g.turns} turns</span><span>${g.perTurn ? '$' + g.perTurn.toFixed(3) + '/turn' : ''}</span></div>`;
function drawStats() {
  if (route.at !== 'stats') return;
  const S = Runs.stats(stat.list, true), now = Date.now(), oc = Runs.outcomeCounts(stat.list), shown = Runs.byOutcome(stat.list, stat.f || 'all');
  const models = Object.entries(S.byModel).sort((x, y) => y[1].cost - x[1].cost), roles = Object.entries(S.byRole).sort((x, y) => y[1].cost - x[1].cost);
  $(`<div class="bar">${helpQ(UI.CARD_HELP.stats)}<b>Last 24 hours</b></div><div class="tiles">
      <div class="tile"><b>${S.runs}</b><span>runs ended, ${S.ok} without an error</span></div><div class="tile"><b>${oc.landed}</b><span>handed in finished work</span></div>
      <div class="tile"><b>${Runs.fmtTok(S.tokens)}</b><span>tokens, ${Runs.fmtTok(S.out)} written</span></div><div class="tile"><b>${money(S.cost)}</b><span>API-equivalent cost</span></div></div>
    <p class="sub">${S.junk.runs ? `${S.junk.runs} small runs are left out. ` : ''}Your plan does not bill this cost.${stat.err ? ` <span class="bad">${E(stat.err)}</span>` : ''}</p>
    <h2>Usage</h2><div class="card">${usageHtml(now)}</div>
    <h2>Finished runs</h2><div class="filters" role="group" aria-label="Filter by outcome">${[{ id: 'all', label: 'All' }, ...Runs.OUTCOMES].map((o) => `<button type="button" class="alt${(stat.f || 'all') === o.id ? ' on' : ''}" data-sf="${o.id}">${E(o.label)} ${oc[o.id]}</button>`).join('')}</div>
    <div class="card">${shown.slice(0, stat.more ? 200 : 12).map(endHtml).join('') || '<p class="empty">None in the last 24 hours.</p>'}${!stat.more && shown.length > 12 ? `<button class="alt" id="smore">Show all ${shown.length}</button>` : ''}</div>
    <h2>By model</h2><div class="card">${models.map(([m, g]) => rowHtml(Runs.modelName(m) || m, g)).join('') || '<p class="empty">No finished runs with numbers yet.</p>'}</div>
    <h2>By kind of run</h2><div class="card">${roles.map(([r, g]) => rowHtml(Runs.NAMES[r] || r, g)).join('') || '<p class="empty">Nothing yet.</p>'}</div>
    <button class="alt" id="defs">What do these numbers mean?</button>`);
  document.getElementById('defs').onclick = () => UI.BottomSheet(UI.statSheetHtml());
  document.querySelectorAll('[data-sf]').forEach((b) => { b.onclick = () => { stat.f = b.dataset.sf; stat.more = false; drawStats(); }; });
  { const m = document.getElementById('smore'); if (m) m.onclick = () => { stat.more = true; drawStats(); }; }
}
async function showStats() {
  if (!stat.at) $(UI.Skeleton(5));
  try { stat.err = ''; await loadStats(); } catch (e) { stat.err = need(e); }
  drawStats(); loadHome(true).then(drawStats).catch(() => {});
}
const TITLES = { stats: 'Runs', bus: 'Talk', requests: 'Requests', bugs: 'Bugs', mobs: 'Mobs', controls: 'Controls', questions: 'Questions', inbox: 'Inbox', settings: 'Alerts and token', run: 'Session', 'm-plan': 'Plan', 'm-work': 'Work', 'm-asks': 'Requests', 'm-bugs': 'Bugs', 'm-talk': 'Talk', 'm-controls': 'Controls' };
const SHARED = ['questions', 'inbox', 'settings'];   // the same for both games: they keep whichever game he came from
let space = 'mc';
/** the frame around every screen: the two games, Talk, Refresh, Settings, the title and the game's own bottom bar */
function tabs() {
  const t = document.getElementById('tabs'), top = document.getElementById('top'), ttl = document.getElementById('ttl'), at = route.at || ''; if (!t) return;
  const menu = at === 'projects'; if (!SHARED.includes(at) && !menu) space = Projects.of(at).id;
  const p = Projects.LIST.find((x) => x.id === space);
  document.documentElement.dataset.space = space; t.hidden = !tok() || menu; top.hidden = !tok();
  ttl.textContent = TITLES[at] || ''; ttl.hidden = !TITLES[at];
  const frame = menu ? 'menu' : space;
  if (top.dataset.for !== frame) {
    top.dataset.for = frame;
    top.innerHTML = `<div class="spaces">${menu ? '<a href="#/" class="on" aria-current="true">Projects</a>' : `<a href="#/">&larr; Projects</a><a href="${p.hash}" class="on" aria-current="true">${E(p.name)}</a>`}</div>${menu ? '' : `<a class="ib" id="talkb" href="${p.talk}" aria-label="Talk">${UI.icon('chat')}</a>`}<button class="ib" id="rf" aria-label="Refresh">${UI.icon('refresh')}</button><button class="ib" id="gear" aria-label="Settings">${UI.icon('gear')}<span class="n" id="qn"></span></button>`;
    document.getElementById('gear').onclick = gearSheet; document.getElementById('rf').onclick = refreshNow;
  }
  setBadge();
  t.innerHTML = Tabs.barHtml(at === 'run' ? 'home' : at, space === 'mon' ? Tabs.MON : Tabs.REG); if (Tabs.byId(at)) Tabs.remember(at);
}
/** the Refresh button: reloads the screen that is showing, and says so when it is done */
async function refreshNow() {
  const b = document.getElementById('rf'); if (b.classList.contains('spin')) return; b.classList.add('spin');
  try { await reloadScreen(); UI.toast('Up to date'); } catch (e) { UI.toast(UI.plain(e)); }
  b.classList.remove('spin');
}
/** open `dan` issues: the Bugs badge */
async function loadBugCount() { try { const l = await gh('GET', '/repos/{repo}/issues?labels=dan&state=open&per_page=100'); Tabs.counts.bugs = l.filter((i) => !i.pull_request).length; const e = document.getElementById('t-bugs'); if (e) e.textContent = Tabs.counts.bugs || ''; } catch { /* no badge */ } }
/** the version on this phone against the published one, so "is it the new app?" has an answer */
async function versionLine(el) {
  const mine = document.documentElement.dataset.build || '', short = (v) => v.replace('mclite-', '');
  try { const live = (/BUILD = '([^']+)'/.exec(await (await fetch('sw.js', { cache: 'no-store' })).text()) || [])[1]; if (!live) throw 0;
    el.innerHTML = live === mine ? `Version ${E(short(mine))}. This is the newest one.` : `Version ${E(short(mine))}. A newer one is out. <button id="upd">Update now</button>`;
    const u = document.getElementById('upd'); if (u) u.onclick = async () => { u.disabled = true; try { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); } catch { /* the reload still helps */ } setTimeout(() => location.reload(), 1200); };
  } catch { el.textContent = `Version ${short(mine)}`; }
}
function gearSheet() {
  const onMenu = route.at === 'projects';   // the main menu belongs to no project: only the shared rows
  const row = (h, b, t) => `<a class="ui-row" href="${h}"><b>${b}</b><small>${t}</small></a>`, mon = space === 'mon';
  const s = UI.BottomSheet((onMenu ? '' : `<h2 style="margin-top:0">${E(Projects.LIST.find((p) => p.id === space).name)}</h2>` + (mon ? row('#/m/controls', 'Controls', 'Its brain on or off, the split, a status report') + '<a class="ui-row" href="#/m/talk"><b>Talk</b><small>Message its manager</small></a>' : row('#/controls', 'Controls', 'Workers, pause, start a session') + '<a class="ui-row" href="#/bus"><b>Talk</b><small>Message the commander or a worker</small></a>'))
    + '<h2>All projects</h2>' + row('#/questions', `Questions${ctl.qs.length ? ` (${ctl.qs.length})` : ''}`, 'Decisions waiting for you') + row('#/inbox', 'Inbox', 'Alerts from the last 7 days') + row('#/settings', 'Alerts and token', 'Notifications and the GitHub token') + '<p class="sub" id="ver" style="margin-top:16px"></p>');
  versionLine(s.el.querySelector('#ver'));
  // close(true): no history.back(), it would undo the link's navigation (#14766); replace() reuses the sheet's history entry
  s.el.querySelectorAll('a').forEach((a) => { a.onclick = (e) => { e.preventDefault(); s.close(true); location.replace(a.getAttribute('href')); }; });
}
/** #4180 Inbox: the last 7 days of pushes (the brain records each on the push-log issue); a row opens the push's own deep link */
async function showInbox() {
  $(UI.Skeleton(5));
  try { const l = await Inbox.load(gh, Date.now()); if (route.at === 'inbox') $(`<div class="card">${Inbox.html(l, (t) => Home.ago(new Date(t).toISOString(), Date.now()))}</div>`); }
  catch (e) { if (route.at === 'inbox') $(`<p class="bad">${E(need(e))}</p>`); }
}
function route() {
  const h = location.hash; scrollTo(0, 0);
  if (h === '#/settings') { route.at = 'settings'; tabs(); return settings(); }
  if (h === '#/bus') { route.at = 'bus'; tabs(); return showBus(); }
  if (h === '#/monster') return location.replace('#/m/talk');   // old alerts still point here
  if (h === '#/m/talk') { route.at = 'm-talk'; talk.loaded = 0; tabs(); return showBus(); }
  const mm = /^#\/m(?:\/(plan|work|asks|bugs|controls))?(?:\/(\d+))?$/.exec(h);
  if (mm) { route.at = 'm-' + (mm[1] || 'home'); route.arg = mm[2] ? Number(mm[2]) : 0; tabs(); return Monster.show(route.arg); }
  if (h === '#/stats') { route.at = 'stats'; tabs(); return showStats(); }
  if (h === '#/controls') { route.at = 'controls'; tabs(); return showControls(); }
  if (h === '#/inbox') { route.at = 'inbox'; tabs(); return showInbox(); }
  if (h === '#/questions') { route.at = 'questions'; tabs(); return showQuestions(); }
  if (h === '#/mobs') { route.at = 'mobs'; tabs(); return showMobs(); }
  if (h === '#/bugs') { route.at = 'bugs'; tabs(); return Bugs.show($, (path, body) => gh('POST', path, body)); }
  const rm = /^#\/requests(?:\/(\d+))?$/.exec(h);
  if (rm) { route.at = 'requests'; tabs(); return showRequests(rm[1]); }
  const m = /^#\/run\/(\d+(?:-\d+)?)$/.exec(h);
  if (m) { route.at = 'run'; tabs(); return detail(m[1]); }
  const reg = Tabs.REG.find((t) => t.hash === h && t.hash !== '#/' && t.render());   // registry screens: a module and one line in tabs.js
  if (reg) { route.at = reg.id; tabs(); return $(UI.Card(reg.render())); }
  if (h === '' || h === '#/' || h === '#') { route.at = 'projects'; tabs(); $(Projects.menuHtml()); pollQuestions(); return; }
  route.at = 'home'; tabs(); drawRuns(); refresh(); pollQuestions(); pollRequests(); loadBugCount();
}
/** #7809 Mobs tab: matrix.json via the contents API (5 min cache) + the sign-off ledger when it exists */
const mb = { list: null, at: 0, f: {} };
async function loadMobs(force) {
  if (!force && mb.list && Date.now() - mb.at < 300e3) return mb.list;
  const j = await gh('GET', '/repos/{repo}/contents/matrix.json?ref=proof');   // the proof run publishes the real results on branch `proof`; the committed copy on master is stale
  const matrix = JSON.parse(decodeURIComponent(escape(atob(String(j.content).replace(/\s/g, '')))));
  let ledger = {}; try { const l = await gh('GET', '/repos/{repo}/contents/tools/mobproof/signoff.json'); ledger = JSON.parse(atob(String(l.content).replace(/\s/g, ''))); } catch { /* #7540 not landed yet: everyone is not started */ }
  mb.list = Mobs.model(matrix, ledger); mb.at = Date.now(); return mb.list;
}
async function showMobs(force) {
  $(UI.Skeleton(6));
  try { await loadMobs(force); } catch (e) { $(UI.ErrorState(e, 'mb-retry')); const b = document.querySelector('[data-act=mb-retry]'); if (b) b.onclick = () => showMobs(true); return; }
  drawMobs();
}
function drawMobs() {
  $(Mobs.view(mb.list, mb.f));
  const app = document.getElementById('app');
  app.querySelectorAll('.mb-f').forEach((b) => { b.onclick = () => { const k = b.dataset.f; mb.f[k] = mb.f[k] === b.dataset.v || (b.dataset.v === '1' && mb.f[k]) ? undefined : (b.dataset.v === '1' ? true : b.dataset.v); drawMobs(); }; });
  const q = app.querySelector('.mb-q'); if (q) q.oninput = () => { mb.f.q = q.value; const keep = q.selectionStart; drawMobs(); const n = document.querySelector('.mb-q'); n.focus(); n.setSelectionRange(keep, keep); };
  const clr = app.querySelector('[data-act=mb-clear]'); if (clr) clr.onclick = () => { mb.f = {}; drawMobs(); };
  app.querySelectorAll('[data-mob]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); const m = mb.list.find((x) => x.name === a.dataset.mob); if (m) UI.BottomSheet(Mobs.sheet(m)); }; });
}
addEventListener('hashchange', () => { if (tok()) route(); });
setInterval(refresh, Number(localStorage.getItem('gh-refresh-ms')) || 15000);
setInterval(pollBus, 10000);
setInterval(() => { if (tok() && !document.hidden && ['m-home', 'm-work', 'm-asks', 'm-bugs'].includes(route.at)) Monster.reload(route.arg); }, 60000);
setInterval(pollRequests, RQ_MS);   // #7685: the open thread every 10 s, the list and the badge every 30 s (also from another screen)
setInterval(pollQuestions, (Number(localStorage.getItem('gh-refresh-ms')) || 15000) * 2);   // the badge follows the open questions even from another screen                                                  // the 15 s auto-refresh (the app only; the build never waits on it)
setInterval(() => { document.querySelectorAll('[data-since]').forEach((e) => { e.textContent = Runs.elapsed(e.dataset.since, Date.now()); }); }, 1000);   // the live timers: no network
document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadScreen(); });
UI.pullToRefresh(reloadScreen);   // a progress bar follows the finger; release past 90 px reloads
function start() {
  if (tok()) return route();
  { const t = document.getElementById('tabs'), h = document.getElementById('top'), l = document.getElementById('ttl'); if (t) t.hidden = true; h.hidden = true; l.hidden = true; }
  $(`${UI.Hero('Paste your GitHub token', [{ t: 'Once. It stays on this phone.' }])}<div class="card" style="margin-top:16px"><input id="t" type="password" autocomplete="off" placeholder="GitHub token" aria-label="GitHub token">
    <p class="sub">${TOKEN_NEEDS}</p><button id="go">Save</button><p id="msg" class="bad"></p></div>`);
  document.getElementById('go').onclick = async () => {
    localStorage.setItem('gh-token', document.getElementById('t').value.trim());
    try { await gh('GET', '/repos/{repo}'); route(); } catch { localStorage.removeItem('gh-token'); document.getElementById('msg').textContent = 'That token cannot read the repo. Check it and try again.'; }
  };
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
UI.watchUpdates({ sw: navigator.serviceWorker, doc: document, reload: () => location.reload() });
start();

// #7810: every "?" opens its one-sentence explanation
document.addEventListener('click', (e) => { const h = e.target.closest && e.target.closest('[data-help]'); if (!h) return; const t = h.dataset.help; UI.BottomSheet(`<h2>${UI.E(t)}</h2><p>${UI.E(UI.explain(t))}</p>`); });
