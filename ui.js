// ui.js - #7807 components. Every data component takes a state ('loading' | 'empty' | 'error' | ready) so none can only show the happy path.
const UI = (() => {
  const E = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** #14780 one icon set (24 px, stroke): no emoji and no font glyphs, so they look the same on every phone */
  const ICONS = {
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>', pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', note: '<path d="M5 4h14v11l-5 5H5zM14 20v-5h5M8 8.5h8M8 12h5"/>',
    bug: '<path d="M8 9a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zM12 11v8M4 8l4 2M20 8l-4 2M3 14h5M16 14h5M5 20l3.5-3M19 20l-3.5-3M9 5L7.5 3M15 5l1.5-2"/>', cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
    map: '<path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14"/>', chat: '<path d="M4 5h16v11H10l-4 4v-4H4z"/>', gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', refresh: '<path d="M20 11a8 8 0 1 0-2 6.3M20 4v7h-7"/>',
    go: '<path d="M9 5l7 7-7 7"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>', ask: '<path d="M9 9a3 3 0 1 1 4 2.8c-.8.4-1 .9-1 2.2M12 17.5v.5"/><circle cx="12" cy="12" r="9"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3"/>', paw: '<path d="M12 12c3 0 5 2.5 5 4.8 0 1.7-1.3 2.7-2.9 2.7-1 0-1.4-.5-2.1-.5s-1.1.5-2.1.5C8.3 19.5 7 18.5 7 16.8 7 14.5 9 12 12 12z"/><circle cx="6" cy="10.5" r="1.6"/><circle cx="18" cy="10.5" r="1.6"/><circle cx="9.5" cy="6.5" r="1.6"/><circle cx="14.5" cy="6.5" r="1.6"/>', check: '<path d="M5 12.500l4.5 4.500L19 7.5"/>', flag: '<path d="M6 21V4h11l-2 4 2 4H6"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.go}</svg>`;
  /** the top of a Home screen: the state in one plain sentence. No artwork (Dan, 25 Dec: "more serious, less cartoony and videogamey") */
  const Hero = (head, subs) => `<p class="head">${E(head)}</p>${subs.filter(Boolean).map((x) => `<p class="sub"${x.id ? ` id="${x.id}"` : ''}>${E(x.t || x)}</p>`).join('')}`;
  /** one usage meter: a plain bar; the thin line marks where it should be by now */
  const Use = ({ label, pct, reset, tone, pace, note }) => `<div class="use${tone ? ` t-${tone}` : ''}"><div class="l"><b>${E(label)}</b><span>${E(reset || '')}</span><strong>${Math.round(pct)}%</strong></div>${ProgressBar(pct, pace)}${note ? `<small>${E(note)}</small>` : ''}</div>`;
  /** a list row: title, small line, arrow or a number on the right. `mark` = a coloured edge for the few rows that need him */
  const Li = ({ mark, title, sub, href, attrs, right }) => `<${href ? `a href="${E(href)}"${/^https/.test(href) ? ' target="_blank" rel="noopener"' : ''}` : 'div'} class="li${mark ? ` mark ${mark}` : ''}" ${attrs || ''}><span class="tx"><b>${E(title)}</b>${sub ? `<small>${E(sub)}</small>` : ''}</span>${right != null ? right : href ? `<span class="go">${icon('go')}</span>` : ''}</${href ? 'a' : 'div'}>`;
  const List = (rows) => { const r = rows.filter(Boolean); return r.length ? `<div class="list">${r.join('')}</div>` : ''; };
  /** the one meaning of each state colour; a chip class that is not here does not exist */
  const STATES = { working: 'blue', waiting: 'grey', review: 'purple', blocked: 'amber', landed: 'green', red: 'red' };
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const Card = (inner, attrs = '') => `<div class="ui-card" ${attrs}>${inner}</div>`;
  const Chip = (state, text) => `<span class="ui-chip ${STATES[state] ? state : ''}">${E(text)}</span>`;
  const StatBadge = (n, label) => `<span class="ui-stat"><b data-count="${E(n)}">${E(n)}</b><span>${E(label)}</span></span>`;
  const ProgressBar = (pct, target) => { const p = Math.max(0, Math.min(100, +pct || 0)); return `<div class="ui-bar" role="img" aria-label="${Math.round(p)} percent"><i style="width:${p}%"></i>${target != null ? `<u style="left:${Math.max(0, Math.min(100, +target))}%"></u>` : ''}</div>`; };
  const Ring = (pct) => { const p = Math.max(0, Math.min(100, +pct || 0)), c = 2 * Math.PI * 22; return `<svg class="ui-ring" viewBox="0 0 56 56" role="img" aria-label="${Math.round(p)} percent used"><circle cx="28" cy="28" r="22" fill="none" stroke="var(--surface2)" stroke-width="6"/><circle cx="28" cy="28" r="22" fill="none" stroke="var(--accent)" stroke-width="6" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 28 28)"/><text x="28" y="33" text-anchor="middle">${Math.round(p)}</text></svg>`; };
  const Row = (title, sub, href) => `<a class="ui-row" href="${E(href || '#')}"><b>${E(title)}</b>${sub ? `<small>${E(sub)}</small>` : ''}</a>`;
  const Skeleton = (n = 3) => Array.from({ length: n }, () => '<div class="ui-skel"></div>').join('');
  const EmptyState = (reason, action) => `<div class="ui-empty"><p>${E(reason)}</p>${action ? `<button class="alt" data-act="${E(action.id)}">${E(action.label)}</button>` : ''}</div>`;
  /** plain English, never the raw "GitHub 403 on GET ..." */
  const plain = (e) => { const m = /GitHub (\d+)/.exec(String(e && e.message || e)); const c = m ? +m[1] : 0; return c === 401 || c === 403 ? 'GitHub did not accept the token, or its limit is used up. Check it under Settings, Alerts and token.' : c === 404 ? 'That item was not found on GitHub.' : c >= 500 ? 'GitHub is having trouble right now.' : 'Could not reach GitHub. Check the connection.'; };
  /** #7810 plain words. Every jargon term the app shows has one sentence here and a "?" (Help) next to it. */
  const GLOSSARY = {
    lander: 'The robot that tests finished work and merges it into the game. Work waits in its queue until it has passed.',
    bus: 'The message board the workers and you use to talk to each other.',
    fill: 'How many workers the system keeps running at once. Pause it and no new ones start.',
    salts: 'Different random seeds used to compare the game against real Minecraft. More seeds means a stronger proof.',
    worker: 'One Claude session working on one issue.',
    pace: 'Where the weekly usage should be right now to end near 96 percent when it resets.',
  };
  const Help = (term) => `<button type="button" class="ui-help" data-help="${E(term)}" aria-label="What is ${E(term)}?">?</button>`;
  const explain = (term) => GLOSSARY[String(term).toLowerCase()] || '';
  /** #8091 one table for every statistic's plain-English definition: what is counted, over what window. Keys = what Runs.stats returns, plus the outcome ids. */
  const STAT_DEFS = {
    runs: ['Runs ended', 'How many worker, tester, fixer and other sessions finished in the last 24 hours, whatever the result. Small runs (under 7 turns and $0.10, or with no numbers) are left out.'],
    ok: ['Runs that ended ok', 'How many of those runs finished without an error in the last 24 hours.'],
    landed: ['Landed', 'Runs in the last 24 hours whose work was finished and sent to the lander to merge.'],
    partial: ['Partly done', 'Runs in the last 24 hours that finished part of the issue and handed the rest on.'],
    gaveup: ['Gave up', 'Runs in the last 24 hours that stopped with an error or said they were stuck.'],
    tokens: ['Tokens', 'Everything the model read and wrote in runs that ended in the last 24 hours, including text it re-read from its cache.'],
    out: ['Tokens written', 'Only the tokens the model wrote (not read) in runs that ended in the last 24 hours.'],
    cost: ['USD', 'What the tokens of runs that ended in the last 24 hours would cost on the API. It is not your plan meter; the usage meters are the real limit.'],
    turns: ['Turns', 'Steps the model took (one tool call each) in runs that ended in the last 24 hours.'],
    perTurn: ['Per turn', 'USD divided by turns over the last 24 hours: the average price of one step.'],
    byModel: ['By model', 'The same numbers for the last 24 hours, split by which Claude model did the work.'],
    byRole: ['By kind of run', 'The same numbers for the last 24 hours, split into worker, tester, fixer and the other kinds of run.'],
    junk: ['Small runs left out', 'Runs in the last 24 hours with under 7 turns and under $0.10, or with no numbers. They are counted here but not in the totals.'],
  };
  /** #8091 the ? on every card, by card id (Home tiles, Runs, Stats). One sentence each. */
  const CARD_HELP = {
    needs: 'Questions or requests where the brain is waiting for your answer.',
    workers: 'Claude sessions running right now, each on one issue.',
    pace: 'Where the weekly usage should be right now to end near 96 percent when it resets.',
    lander: 'The robot that tests finished work and merges it into the game. This is how much is waiting.',
    landed: 'How long ago finished work was last merged into the main code.',
    red: 'Open bugs where a check fails on the main code.',
    queue: 'Finished work queued to be merged into the main code.',
    fill: 'How much of the work allowance is being used.',
    runners: 'Computers that can pick up work, online out of all of them.',
    runs: 'Sessions running now and the ones that finished in the last hour. Tap a finished one for its result.',
    stats: 'Totals for runs that ended in the last 24 hours. Tap What do these mean? for each number.',
  };
  /** #8091 onboarding: 3 steps (install, token, alerts). state = {installed, token, alerts}; current = first step not done (3 = all done). */
  const ONBOARD = ['Install', 'Token', 'Alerts'];
  function dots(state) {
    const done = [!!state.installed, !!state.token, !!state.alerts], cur = done.indexOf(false), at = cur < 0 ? 3 : cur;
    const html = `<div class="dots" role="img" aria-label="Step ${Math.min(at + 1, 3)} of 3">${ONBOARD.map((n, i) => `<span class="dot${done[i] ? ' done' : i === at ? ' on' : ''}" title="${E(n)}"></span>`).join('')}<small>${at > 2 ? 'All set' : `Step ${at + 1} of 3: ${E(ONBOARD[at])}`}</small></div>`;
    return { done, current: at, filled: at > 2 ? 3 : at, html };
  }
  const statSheetHtml = () => `<h2>What the numbers mean</h2>${Object.keys(STAT_DEFS).map((k) => `<p><b>${E(STAT_DEFS[k][0])}</b><br><small>${E(STAT_DEFS[k][1])}</small></p>`).join('')}`;
  /** the run outcome in words, from a parsed run (Runs.ended): landed / partial / already fixed / found nothing / gave up */
  function outcomeWord(r) {
    const t = String((r && r.text) || '').toLowerCase();
    if (!r || r.ok === false || /gave up|stuck|failed|error/.test(t)) return 'gave up';
    if (/already (fixed|done)/.test(t)) return 'already fixed';
    if (/partial|--part/.test(t)) return 'partial';
    if (/found nothing|no issue|nothing to do|no work/.test(t)) return 'found nothing';
    return 'landed';
  }
  /** what a destructive or costly button does, said before the second tap */
  const CONSEQUENCE = {
    pause: (n) => `Stops new workers from starting. ${n ? `The ${n} running keep going until their current step ends.` : 'Running ones finish their current step.'}`,
    commander: () => 'Starts one commander run. It uses usage from your weekly limit.',
    fixer: () => 'Starts one fixer run. It uses usage from your weekly limit.',
  };
  /** two-tap confirm for a button: first tap shows the consequence, second tap within 5 s runs fn */
  function twoTap(btn, text, fn) {
    let armed = null; const label = btn.textContent;
    btn.addEventListener('click', () => {
      if (armed) { clearTimeout(armed); armed = null; btn.textContent = label; btn.classList.remove('warn'); return fn(); }
      btn.textContent = text + ' Tap again to confirm.'; btn.classList.add('warn');
      armed = setTimeout(() => { armed = null; btn.textContent = label; btn.classList.remove('warn'); }, 5000);
    });
  }
  const ErrorState = (e, retryId = 'retry') => `<div class="ui-error"><p>${E(plain(e))}</p><button class="alt" data-act="${E(retryId)}">Retry</button></div>`;
  /** pick the right body for a data component */
  const Async = (st, ready, opts = {}) => st.loading ? Skeleton(opts.rows) : st.err ? ErrorState(st.err, opts.retry) : st.empty ? EmptyState(opts.emptyText || 'Nothing here yet.', opts.action) : ready();
  function BottomSheet(html) {
    const bg = document.createElement('div'), sh = document.createElement('div'); bg.className = 'ui-sheet-bg'; sh.className = 'ui-sheet'; sh.setAttribute('role', 'dialog');
    sh.innerHTML = `<div class="grab"></div>${html}`; document.body.append(bg, sh);
    let y0 = null, done = false;
    const close = (fromPop) => { if (done) return; done = true; bg.remove(); sh.remove(); removeEventListener('keydown', key); removeEventListener('popstate', pop); if (fromPop !== true && history.state && history.state.sheet) history.back(); };
    const key = (e) => { if (e.key === 'Escape') close(); }, pop = () => close(true);
    bg.onclick = () => close(); addEventListener('keydown', key); addEventListener('popstate', pop);
    history.pushState({ sheet: 1 }, '');
    sh.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
    sh.addEventListener('touchend', (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 70) close(); y0 = null; });
    return { el: sh, close };
  }
  function toast(text) { const t = document.createElement('div'); t.className = 'ui-toast'; t.setAttribute('role', 'status'); t.textContent = text; document.body.append(t); setTimeout(() => t.remove(), 2500); }
  /** numbers count up once on first paint (not with reduced motion) */
  const counted = new Set();
  function countUp(root = document) {
    root.querySelectorAll('[data-count]').forEach((el, i) => {
      const to = +el.dataset.count, key = el.closest('[id]') ? el.closest('[id]').id + i : '' + i; if (!isFinite(to) || reduced() || counted.has(key)) return; counted.add(key);
      const t0 = performance.now(); (function step(t) { const k = Math.min(1, (t - t0) / 600); el.textContent = Math.round(to * k); if (k < 1) requestAnimationFrame(step); })(t0);
    });
  }
  /** pull-to-refresh: a progress bar follows the finger, release past 90 px runs fn */
  function pullToRefresh(fn) {
    const bar = document.createElement('div'); bar.className = 'ui-ptr'; document.body.append(bar); let from = null;
    addEventListener('touchstart', (e) => { from = scrollY <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    addEventListener('touchmove', (e) => { if (from != null) bar.style.width = Math.max(0, Math.min(100, (e.touches[0].clientY - from) / 0.9)) + '%'; }, { passive: true });
    addEventListener('touchend', (e) => { const go = from != null && e.changedTouches[0].clientY - from > 90; from = null; bar.style.width = go ? '100%' : '0'; if (go) Promise.resolve(fn()).finally(() => { bar.style.width = '0'; }); });
  }
  /** a new build's service worker took over: reload onto it, but never under a half-typed message. An app resumed from the Home Screen never reloads itself, so look for a new build on return and every minute. */
  function watchUpdates({ sw, doc, reload, every = setInterval }) {
    if (!sw) return;
    let had = !!sw.controller, due = false, done = false;
    const typing = () => [...doc.querySelectorAll('textarea, input')].some((e) => String(e.value || '').trim());
    const go = () => { if (due && !done && !typing()) { done = true; reload(); } };
    const check = () => Promise.resolve(sw.getRegistration()).then((r) => r && r.update()).catch(() => {});
    sw.addEventListener('controllerchange', () => { if (had) due = true; had = true; go(); });
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden) check(); go(); });
    every(() => { check(); go(); }, 60000);
  }
  /** "6 workers running, 4 landed this hour. Nothing needs you." from real numbers */
  function status({ live, landed, needs }) {
    const a = `${live} worker${live === 1 ? '' : 's'} running`, b = landed ? `, ${landed} landed this hour` : '';
    return `${a}${b}. ${needs ? `${needs} thing${needs === 1 ? '' : 's'} need${needs === 1 ? 's' : ''} you.` : 'Nothing needs you.'}`;
  }
  return { ICONS, icon, Hero, Use, Li, List, STAT_DEFS, CARD_HELP, ONBOARD, dots, statSheetHtml, GLOSSARY, Help, explain, outcomeWord, CONSEQUENCE, twoTap, E, STATES, reduced, Card, Chip, StatBadge, ProgressBar, Ring, Row, Skeleton, EmptyState, ErrorState, Async, plain, BottomSheet, toast, countUp, pullToRefresh, watchUpdates, status };
})();
if (typeof module !== 'undefined') module.exports = UI;
