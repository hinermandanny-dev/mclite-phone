// projects.js - every project on the team's infrastructure (#14839). The main menu, the top bar and the Chief Commander
// all read this list: a new project is one entry here plus its own screens.
const Projects = (() => {
  const LIST = [
    { id: 'mc', name: 'MC-Lite', about: 'Browser block game', hash: '#/mc', talk: '#/bus', manager: 'commander' },
    { id: 'mon', name: 'Monster game', about: '3D creature game', hash: '#/m', talk: '#/m/talk', manager: 'monster', routes: 'm-' },
  ];
  /** the project a route id belongs to; the first one owns every id no other project claims */
  const of = (at, list = LIST) => list.find((p) => p.routes && String(at).startsWith(p.routes)) || list[0];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** the main menu: one row per project */
  const menuHtml = (list = LIST) => `<div class="card">${list.map((p) => `<a class="ui-row" href="${p.hash}" data-project="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(p.about)}</small></a>`).join('')}</div>`;
  return { LIST, of, menuHtml };
})();
if (typeof module !== 'undefined') module.exports = Projects;
