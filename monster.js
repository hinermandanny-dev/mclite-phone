// monster.js - #14781 (Dan, 25 Dec: "full separate functionality in all branches and isn't just an offshoot"): the Monster game's own section of the phone app.
// Its own Home, Plan, Work, Requests, Bugs, Talk and Controls, read from the PUBLIC repo hinermandanny-dev/monster-engine (passes/, passes/approved, brain/switch,
// branch brain-state: state.json) plus the shared private branch `monster-engine` of this project's repo (ledger.json = its sessions, agreement.json = the plan split).
// A request or bug travels as mail `to: monster` (its manager's own rule, 25 Dec 09:57Z); "Answered" = the manager replied, never "built": the app cannot know that.
const Monster = (() => {
  const REPO_M = 'hinermandanny-dev/monster-engine', WEB = `https://github.com/${REPO_M}`, KEY = 'mon-asks';
  const STAGES = [['study', 'Design'], ['build', 'Build'], ['critique', 'Critic'], ['rework', 'Repair'], ['handoff', 'Hand over']];
  const STAGE_TEXT = { study: 'being designed', build: 'being built', critique: 'in front of the critic', rework: 'being repaired after the critic', handoff: 'being written up and merged', harden: 'being attacked by the testers' };
  const JOB = { study: 'Design', build: 'Build', critique: 'Critic', rework: 'Repair', handoff: 'Hand over', harden: 'Stress test', tester: 'Tester', fixer: 'Fixer', commander: 'Manager' };
  const GROUPS = [['foundation', 'Engine foundation'], ['light', 'Light'], ['slice', 'First clearing'], ['world', 'World'], ['creatures', 'Creatures'], ['battle', 'Battles and game'], ['game', 'Battles and game'], ['production', 'First region']];
  const E = (s) => UI.E(s), ms = (t) => (typeof t === 'number' ? t : Date.parse(t) || 0);
  const text = (j) => { try { return decodeURIComponent(escape(atob(String(j.content).replace(/\s/g, '')))); } catch { return null; } };
  const json = (j) => { try { return JSON.parse(text(j)); } catch { return null; } };
  /** '01-foundation-core' -> {n: 1, id, group, title: 'Foundation core'} */
  function passOf(id) { const m = /^(\d+)-(.+?)(?:\.md)?$/.exec(id || ''); if (!m) return null; const t = m[2].replace(/-/g, ' '); return { n: +m[1], id: `${m[1]}-${m[2]}`, group: m[2].split('-')[0], title: t[0].toUpperCase() + t.slice(1) }; }
  /** passes in order, each done / now / later, from the file names and the brain's own state */
  function plan(files, state) { const done = new Set((state && state.done) || []), cur = state && state.pass; return (files || []).map(passOf).filter(Boolean).sort((a, b) => a.n - b.n).map((p) => ({ ...p, st: done.has(p.id) ? 'done' : p.id === cur ? 'now' : 'later' })); }
  /** one sentence for the top of its Home */
  function headline(ps, state, sw) {
    const cur = ps.find((p) => p.st === 'now'); if (!ps.length) return 'The project could not be read';
    if (state && state.gate) return `Waiting for your sign-off: ${String(state.gate).toLowerCase().replace(/-/g, ' ')}`;
    if (!cur) return ps.length && ps.every((p) => p.st === 'done') ? 'Every pass is finished' : 'No pass is open right now';
    return `${cur.title} is ${sw === 'off' ? 'on hold' : STAGE_TEXT[state.stage] || 'in progress'}`;
  }
  /** sessions that count against the split: everything but the manager's short looks */
  function used(ledger, now, weekEnd, windowEnd) { const l = (ledger || []).filter((x) => x.stage !== 'commander'), from = ms(weekEnd) ? ms(weekEnd) - 7 * 864e5 : now - 7 * 864e5; return { week: l.filter((x) => x.at >= from).length, window: ms(windowEnd) ? l.filter((x) => Math.abs((x.windowId || 0) - ms(windowEnd)) < 6e5).length : null }; }
  /** his requests and bugs: what this phone sent, plus any on the bus, each with the manager's reply (mail that carries `re: <id>`) */
  function asks(saved, feed, kind) {
    const by = new Map((saved || []).map((a) => [String(a.id), { ...a }]));
    for (const m of feed || []) { const k = m.from === 'dan' && m.to === 'monster' && /^(REQUEST|BUG): ([\s\S]*)/.exec(m.text); if (k && !by.has(String(m.id))) by.set(String(m.id), { id: m.id, kind: k[1] === 'BUG' ? 'bug' : 'request', text: k[2], at: ms(m.at) }); }
    for (const m of feed || []) if (m.from === 'monster' && m.re && by.has(String(m.re))) Object.assign(by.get(String(m.re)), { reply: m.text, replyAt: ms(m.at) });
    return [...by.values()].filter((a) => !kind || a.kind === kind).sort((a, b) => b.at - a.at);
  }
  /** a pass brief: headings, bullets, paragraphs; everything escaped first */
  function brief(md) {
    const out = []; let ul = false; const end = () => { if (ul) { out.push('</ul>'); ul = false; } };
    for (const l of String(md || '').split('\n').slice(1)) {
      if (/^Gate:/.test(l) || !l.trim()) { if (!l.trim()) end(); continue; }
      if (/^#+ /.test(l)) { end(); out.push(`<h3>${E(l.replace(/^#+ /, ''))}</h3>`); } else if (/^[-*] /.test(l)) { if (!ul) { out.push('<ul>'); ul = true; } out.push(`<li>${Requests.md(l.slice(2))}</li>`); } else { end(); out.push(`<p>${Requests.md(l)}</p>`); }
    }
    end(); return out.join('');
  }
  const gateOf = (md) => (/^Gate:\s*(\S+)/m.exec(md || '') || [])[1] || '';

  // ---- network: one round of reads at most once a minute; each piece may fail alone and keeps its last good value
  const S = { at: 0, err: '', busy: null, plan: [], state: null, sw: '', ledger: null, deal: null, runs: null, commits: null, approved: [], md: {}, msg: '', bad: false, draft: { request: '', bug: '' } };
  const file = (path, ref) => `/repos/${REPO_M}/contents/${path}${ref ? `?ref=${ref}` : ''}`;
  async function load(force) {
    if (S.busy) return S.busy; if (!force && S.at && Date.now() - S.at < 60e3) return;
    S.busy = (async () => {
      const get = (p) => gh('GET', p).catch((e) => { S.last = e; return undefined; });
      const [st, ps, ap, sw, rn, lg, ag] = await Promise.all([get(file('state.json', 'brain-state')), get(file('passes')), get(file('passes/approved')), get(file('brain/switch')), get(`/repos/${REPO_M}/actions/runs?per_page=10`), get('/repos/{repo}/contents/ledger.json?ref=monster-engine'), get('/repos/{repo}/contents/agreement.json?ref=monster-engine')]);
      S.err = st === undefined && ps === undefined ? UI.plain(S.last) : '';
      if (st) S.state = json(st) || S.state; if (ps) S.files = ps.filter((f) => f.type !== 'dir').map((f) => f.name); if (ap) S.approved = ap.map((f) => f.name).filter((f) => f !== 'README.md');
      if (sw) S.sw = (text(sw) || '').trim(); if (rn) S.runs = rn.workflow_runs || []; if (lg) S.ledger = json(lg) || S.ledger; if (ag) S.deal = json(ag) || S.deal;
      S.plan = plan(S.files, S.state); if (!S.err) S.at = Date.now();
      const cur = S.state && S.state.pass, cm = (cur && await get(`/repos/${REPO_M}/commits?sha=${encodeURIComponent('pass/' + cur)}&per_page=12`)) || await get(`/repos/${REPO_M}/commits?per_page=12`); if (cm) S.commits = cm;
    })().finally(() => { S.busy = null; });
    return S.busy;
  }
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const save = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, 60))); } catch { /* private mode: the bus still has them */ } };
  async function put(path, content, message) { const old = await gh('GET', file(path)).catch(() => null); return gh('PUT', file(path), { message, content: btoa(content), ...(old && old.sha ? { sha: old.sha } : {}) }); }

  // ---- screens
  const err = () => (S.err ? `<p class="bad">Could not refresh: ${E(S.err)}</p>` : ''), ago = (t) => Home.ago(new Date(ms(t)).toISOString(), Date.now());
  const sessionRow = (x) => { const p = passOf(x.pass); return UI.Li({ title: JOB[x.stage] || x.stage, sub: `${p ? `Pass ${p.n}, ${p.title.toLowerCase()} \u00b7 ` : ''}${ago(x.at)}`, right: `<span class="rt">${x.min ? x.min + ' min' : 'short'}</span>` }); };
  const stepsHtml = (stage) => { const at = STAGES.findIndex((s) => s[0] === stage); return `<div class="steps">${STAGES.map(([, l], i) => `<div class="${i < at ? 'done' : i === at ? 'now' : ''}">${l}</div>`).join('')}</div>`; };
  const passRow = (p) => `<a class="pass ${p.st}" href="#/m/plan/${p.n}"><span class="mk">${p.n}</span><span class="tx"><b>${E(p.title)}</b>${p.st === 'now' ? `<small>${E(STAGE_TEXT[S.state.stage] || 'In progress')}</small>` : p.st === 'done' ? '<small>Finished</small>' : ''}</span></a>`;
  function homeView() {
    const now = Date.now(), done = S.plan.filter((p) => p.st === 'done').length, cur = S.plan.find((p) => p.st === 'now'), u = (home.usage || [])[0], w = used(S.ledger, now, u && u.weekResets, u && u.winResets), live = (S.runs || []).some((r) => r.status === 'in_progress'), sp = Home.split(now, S.deal), last = (S.ledger || []).slice(-1)[0];
    const needs = [S.state && S.state.gate && UI.Li({ mark: 'warn', title: 'Look at it and sign it off', sub: 'Nothing after this pass starts until you do.', href: cur ? `#/m/plan/${cur.n}` : '#/m/plan' }), S.sw === 'off' && UI.Li({ mark: 'warn', title: 'Its brain is switched off', sub: 'No work happens until it is on again.', href: '#/m/controls' }), S.state && S.state.trouble && UI.Li({ mark: 'bad', title: 'It reports trouble', sub: String(S.state.trouble).slice(0, 160), href: '#/m/talk' })];
    return UI.Hero(headline(S.plan, S.state, S.sw), [S.plan.length ? { t: `Pass ${cur ? cur.n : '?'} of ${S.plan.length}, ${done} finished. ${S.sw === 'off' ? 'The brain is off.' : live ? 'The brain is awake.' : 'The brain is between shifts.'}` } : null, { t: `Updated ${S.at ? new Date(S.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'never'}` }]) + err()
      + `${UI.List(needs)}${cur ? `<h2>This pass</h2><a class="card" style="display:block;color:inherit" href="#/m/plan/${cur.n}"><b>${E(cur.title)}</b><p class="sub">Tap to read what it must deliver.</p>${stepsHtml(S.state.stage)}</a>` : ''}`
      + `<h2>Its share of the plan</h2><div class="card">${S.ledger ? `${UI.Use({ label: 'Sessions this week', pct: S.deal && S.deal.monster ? w.week / S.deal.monster.sessions * 100 : 0, reset: S.deal && S.deal.monster ? `${w.week} of about ${S.deal.monster.sessions}` : `${w.week} so far` })}${w.window != null && S.deal && S.deal.monster ? UI.Use({ label: 'This 5-hour window', pct: w.window / S.deal.monster.perWindow * 100, reset: `${w.window} of ${S.deal.monster.perWindow}`, tone: w.window >= S.deal.monster.perWindow ? 'warn' : '' }) : ''}` : '<p class="empty">Its session list is not readable from this phone.</p>'}${sp ? `<p class="sub">Shares the one Claude plan with MC-Lite. Both stop at 80 percent.</p>` : ''}</div>`
      + `<h2>Latest</h2>${UI.List([last && sessionRow(last), S.commits && S.commits[0] && UI.Li({ title: cleanCommit(S.commits[0].commit.message), sub: `Saved ${ago(S.commits[0].commit.committer.date)}`, href: S.commits[0].html_url }), UI.Li({ title: 'Talk to its manager', sub: 'Answers within a few minutes while the brain is awake', href: '#/m/talk' })])}`;
  }
  const cleanCommit = (m) => String(m || '').split('\n')[0].replace(/^monster-engine \d+-[\w-]+( part \d+)?: /, '').slice(0, 140);
  function planView() {
    let g = ''; const out = [];
    for (const p of S.plan) { const n = (GROUPS.find((x) => x[0] === p.group) || [0, 'Other'])[1]; if (n !== g) { if (g) out.push('</div>'); g = n; const mine = S.plan.filter((q) => ((GROUPS.find((x) => x[0] === q.group) || [0, 'Other'])[1]) === n); out.push(`<h2 class="grouph">${E(n)} <small>${mine.filter((q) => q.st === 'done').length} of ${mine.length}</small></h2><div class="list">`); } out.push(passRow(p)); }
    return `${err()}<p class="sub">Passes run in this order. Each is designed, built, criticised by a session that did not build it, and repaired until the critic agrees.</p>${out.join('')}${g ? '</div>' : UI.EmptyState('The plan could not be read.')}`;
  }
  async function passView(n) {
    const p = S.plan.find((x) => x.n === n); if (!p) return `<a class="back" href="#/m/plan">&larr; Plan</a>${UI.EmptyState('There is no such pass.')}`;
    if (!S.md[p.id]) { const j = await gh('GET', file(`passes/${p.id}.md`)).catch(() => null); if (j) S.md[p.id] = text(j); }
    const md = S.md[p.id], gate = gateOf(md), ok = gate && S.approved.includes(gate), due = gate && !ok && S.state && (S.state.gate === gate || (S.state.gate && p.st === 'now'));
    return `<a class="back" href="#/m/plan">&larr; Plan</a><h2 style="margin-top:4px">${p.n}. ${E(p.title)}</h2>${p.st === 'now' ? stepsHtml(S.state.stage) : `<p class="sub">${p.st === 'done' ? 'Finished' : 'Not started yet'}</p>`}`
      + (gate ? `<div class="card" style="margin-top:16px"><b>${ok ? 'You signed this off' : 'This one needs your sign-off'}</b><p class="sub">${ok ? 'The work after it is open.' : due ? 'It is ready for you. Signing opens everything after it.' : 'Nothing to do yet: the button appears when the work is ready to judge.'}</p>${due ? `<button id="gate" data-gate="${E(gate)}">Sign it off</button>` : ''}<p id="mmsg" class="${S.bad ? 'bad' : 'ok'}">${E(S.msg)}</p></div>` : '')
      + `<div class="card mdx" style="margin-top:16px">${md ? brief(md) : '<p class="empty">The brief could not be read.</p>'}</div><p><a class="back" href="${WEB}/blob/main/passes/${E(p.id)}.md" target="_blank" rel="noopener">Open on GitHub</a></p>`;
  }
  function workView() {
    const run = (S.runs || []).find((r) => r.status === 'in_progress'), l = (S.ledger || []).slice().reverse(), day = l.filter((x) => Date.now() - x.at < 864e5);
    return `${err()}${UI.List([UI.Li({ title: run ? 'The brain is awake' : S.sw === 'off' ? 'The brain is off' : 'Between shifts', sub: run ? `This shift started ${ago(run.run_started_at || run.created_at)}` : S.sw === 'off' ? 'Switch it on under Settings, Controls' : 'The next shift starts by itself within half an hour', href: run ? run.html_url : '#/m/controls' })])}
      <h2>Last 24 hours</h2><div class="tiles"><div class="tile"><b>${day.filter((x) => x.stage !== 'commander').length}</b><span>work sessions</span></div><div class="tile"><b>${day.reduce((a, x) => a + (x.min || 0), 0)}</b><span>minutes of work</span></div></div>
      <h2>Sessions</h2>${UI.List(l.slice(0, 20).map(sessionRow)) || '<p class="empty">No sessions recorded yet.</p>'}
      <h2>What was saved</h2>${UI.List((S.commits || []).map((c) => UI.Li({ title: cleanCommit(c.commit.message), sub: ago(c.commit.committer.date), href: c.html_url }))) || '<p class="empty">Nothing saved yet.</p>'}`;
  }
  const askCard = (a) => `<div class="rq"><div class="top"><span class="chip ${a.reply ? 'working' : 'waiting'}">${a.reply ? 'Answered' : 'Sent'}</span><span class="age">${E(ago(a.at))}</span></div><div class="what">${Requests.md(a.text)}</div>${a.reply ? `<div class="last">${Requests.md(a.reply)}</div>` : ''}</div>`;
  function askView(kind) {
    const l = asks(saved(), talk.feed, kind), bug = kind === 'bug';
    return `<div class="card"><textarea id="mt" placeholder="${bug ? 'What went wrong, and where?' : 'What do you want in the Monster game?'}" aria-label="${bug ? 'New bug' : 'New request'}">${E(S.draft[kind])}</textarea><button id="msend">${bug ? 'Send bug' : 'Send request'}</button><p id="mmsg" class="${S.bad ? 'bad' : 'ok'}">${E(S.msg)}</p></div>
      ${l.map(askCard).join('') || `<p class="empty">${bug ? 'No bugs sent yet.' : 'No requests sent yet.'}</p>`}<p class="foot">Answered means its manager replied. It does not mean the work is finished; Plan and Work show that.</p>`;
  }
  function controlsView() {
    const on = S.sw === 'on', sp = Home.split(Date.now(), S.deal);
    return `${err()}<div class="card"><div class="big" style="text-align:left">${S.sw ? (on ? 'On' : 'Off') : '?'}<small>The Monster game's brain</small></div><button id="msw" class="${on ? 'alt' : ''}"${S.sw ? '' : ' disabled'}>${on ? 'Switch it off' : 'Switch it on'}</button><p id="mmsg" class="${S.bad ? 'bad' : 'ok'}">${E(S.msg)}</p>${S.bad ? `<p><a class="back" href="${WEB}/edit/main/brain/switch" target="_blank" rel="noopener">Change it on GitHub instead</a></p>` : ''}</div>
      <h2>Ask for something now</h2><div class="card"><button class="alt" id="mstat">Ask its manager for a status report</button></div>
      ${sp ? `<h2>The split</h2><div class="card">${sp.lines.map((x) => `<p>${E(x)}</p>`).join('')}<p class="sub">The two managers settle this between them. To change it, tell either one in Talk.</p></div>` : ''}`;
  }

  // ---- drawing and buttons
  const at = () => route.at, draw = async (arg) => {
    const here = at(), html = here === 'm-home' ? homeView() : here === 'm-plan' ? (arg ? await passView(arg) : planView()) : here === 'm-work' ? workView() : here === 'm-asks' ? askView('request') : here === 'm-bugs' ? askView('bug') : here === 'm-controls' ? controlsView() : '';
    if (at() === here && html) { $(html); wire(arg); }
  };
  const say = (t, bad) => { S.msg = t; S.bad = !!bad; };
  function wire(arg) {
    const ta = document.getElementById('mt'), send = document.getElementById('msend'), kind = at() === 'm-bugs' ? 'bug' : 'request';
    if (ta) ta.oninput = () => { S.draft[kind] = ta.value; };
    if (send) send.onclick = async () => {
      const t = S.draft[kind].trim(), m = t && Home.compose('monster', `${kind === 'bug' ? 'BUG' : 'REQUEST'}: ${t}`, 'reply'); if (!m) { say('Write it down first.', true); return draw(); }
      send.disabled = true;
      try { const c = await postBus(m); save([{ id: c && c.id, kind, text: t, at: Date.now() }, ...saved()]); S.draft[kind] = ''; say('Sent. The reply will appear here.'); } catch (e) { say(need(e), true); }
      draw();
    };
    const sw = document.getElementById('msw'); if (sw && !sw.disabled) {
      const to = S.sw === 'on' ? 'off' : 'on', go = async () => { sw.disabled = true; try { await put('brain/switch', to + '\n', `Brain ${to} (from the phone)`); S.sw = to; if (to === 'on') await gh('POST', `/repos/${REPO_M}/actions/workflows/brain.yml/dispatches`, { ref: 'main' }).catch(() => {}); say(to === 'on' ? 'On. The next shift is starting.' : 'Off. The running session finishes first.'); } catch { say('This phone\u2019s token cannot change the Monster repo.', true); } draw(); };
      if (to === 'off') UI.twoTap(sw, 'Stops all Monster work.', go); else sw.onclick = go;
    }
    const st = document.getElementById('mstat'); if (st) st.onclick = async () => { st.disabled = true; try { await postBus(Home.compose('monster', 'Status report, please: what landed since the last one, what is being worked on, what is next, and anything you need from me.', 'reply')); talk.loaded = 0; UI.toast('Asked. The answer comes in Talk.'); } catch (e) { UI.toast(need(e)); } st.disabled = false; };
    const g = document.getElementById('gate'); if (g) UI.twoTap(g, 'Opens all the work after it.', async () => { g.disabled = true; try { await put(`passes/approved/${g.dataset.gate}`, 'approved by Dan from the phone\n', `Gate ${g.dataset.gate} approved by Dan`); S.approved.push(g.dataset.gate); say('Signed off.'); } catch { say('This phone\u2019s token cannot write to the Monster repo. Tell its manager in Talk that you approve.', true); } draw(arg); });
  }
  /** #/m/<sub>[/<n>] */
  async function show(arg) {
    say(''); if (S.at) draw(arg); else $(UI.Skeleton(6));
    const feed = ['m-asks', 'm-bugs'].includes(at()) ? busFeed().catch(() => {}) : null;
    await Promise.all([load(), feed, home.at ? null : loadHome().catch(() => {})]); if (!document.querySelector('.ui-sheet')) await draw(arg);
    if (feed) keepReplies();
  }
  const keepReplies = () => { const l = asks(saved(), talk.feed); if (l.length) save(l); };
  async function reload(arg) { await Promise.all([load(true), busFeed().catch(() => {}), loadHome(true).catch(() => {})]); keepReplies(); if (!(document.activeElement && document.activeElement.id === 'mt')) await draw(arg); }
  return { REPO_M, STAGES, passOf, plan, headline, used, asks, brief, gateOf, cleanCommit, load, show, reload, S };
})();
if (typeof module !== 'undefined') module.exports = Monster;
