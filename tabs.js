// tabs.js - #7807 the tab registry. Adding a section = a module that sets its render() + one line here (C, D, E do not touch app.js).
// render() returns the screen HTML, or null when app.js still draws that route itself (legacy screens). Max 5 bottom-bar slots.
const Tabs = (() => {
  const soon = (what) => () => UI.EmptyState(`${what} is arriving soon.`);
  const REG = [
    { id: 'home', label: 'Home', icon: 'home', hash: '#/mc', badge: () => 0, render: () => null },
    { id: 'stats', label: 'Runs', icon: 'pulse', hash: '#/stats', badge: () => 0, render: () => null },
    { id: 'requests', label: 'Requests', icon: 'note', hash: '#/requests', badge: () => Tabs.counts.requests || 0, render: () => null },
    { id: 'bugs', label: 'Bugs', icon: 'bug', hash: '#/bugs', badge: () => Tabs.counts.bugs || 0, render: () => null },
    { id: 'mobs', label: 'Mobs', icon: 'cube', hash: '#/mobs', badge: () => 0, render: soon('The mob audit') },
  ];
  /** #14781 the Monster game's own bar: every branch has its own screen (monster.js draws them) */
  const MON = [
    { id: 'm-home', label: 'Home', icon: 'home', hash: '#/m', badge: () => 0, render: () => null },
    { id: 'm-plan', label: 'Plan', icon: 'map', hash: '#/m/plan', badge: () => 0, render: () => null },
    { id: 'm-work', label: 'Work', icon: 'pulse', hash: '#/m/work', badge: () => 0, render: () => null },
    { id: 'm-asks', label: 'Requests', icon: 'note', hash: '#/m/asks', badge: () => Tabs.counts.monster || 0, render: () => null },
    { id: 'm-bugs', label: 'Bugs', icon: 'bug', hash: '#/m/bugs', badge: () => 0, render: () => null },
  ];
  const counts = { bugs: 0, requests: 0, monster: 0 };
  const byId = (id) => REG.concat(MON).find((t) => t.id === id);
  const KEY = 'last-tab';
  const remember = (id) => { try { localStorage.setItem(KEY, id); } catch { /* private mode */ } };
  const last = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  /** the bottom bar; `on` is the active tab id; `reg` = which game's bar */
  function barHtml(on, reg = REG) {
    return reg.slice(0, 5).map((t) => { const n = t.badge(); return `<a href="${t.hash}" data-t="${t.id}"${t.id === on ? ' class="on" aria-current="page"' : ''}>${UI.icon(t.icon)}${UI.E(t.label)}<span id="${t.id === 'requests' ? 'rn' : 't-' + t.id}">${n || ''}</span></a>`; }).join('');
  }
  return { REG, MON, counts, byId, remember, last, barHtml };
})();
if (typeof module !== 'undefined') module.exports = Tabs;
