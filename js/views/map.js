/* Network map. A force-directed web of you and your contacts.
   Tap or click a person: their contact card opens (beside the map on a wide screen, over it on the phone) and the
   map lights them and their links. Cards stack, so tapping someone they know in the card opens theirs, and going
   back returns through them to the map.
   Drag to rearrange (people you move stay where you put them). Double-click, press and hold on the phone, or drag
   a person onto the focus bar, to focus the map on them and their connections.
   Node size = industry seniority. Colour = segment. Filled = you have a relationship. Dashed line = inferred link. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const st = { focus: new Set(), hops: 1, derived: true, cluster: false, segOff: new Set(), q: '', selected: null, selectedLink: null, pos: new Map() };
  let root = null, stage = null, svg = null, gZoom = null, gLinks = null, gNodes = null, zoom = null, sim = null;
  let nodeSel = null, linkSel = null, nodes = [], links = [], dock = null, inspector = null, roster = null, ro = null;
  let tap = null, lastTouchTap = 0;   // phone taps are read from pointer events: a fingertip always moves a little

  function nid(x) { return x && typeof x === 'object' ? x.id : x; }
  function radius(n) { return n.isMe ? 21 : 9 + (n.sen.score / 100) * 15; }
  function byId(id) { return nodes.find(function (n) { return n.id === id; }); }

  // ---- data -> simulation -----------------------------------------------------
  function rebuild() {
    if (!svg || !window.d3) return;
    const g = NW.graph.build({ derived: st.derived });
    const old = new Map(nodes.map(function (n) { return [n.id, n]; }));
    nodes = g.nodes.filter(function (p) { return p.isMe || !st.segOff.has(p.segment || 'other'); }).map(function (p) {
      const o = old.get(p.id) || st.pos.get(p.id) || {};
      const n = { id: p.id, p: p, isMe: !!p.isMe, sen: NW.seniority.assess(p), x: o.x, y: o.y, fx: o.fx, fy: o.fy, pinned: !!o.pinned,
                  rel: p.isMe ? 4 : C.stage(p.stage).rel,
                  flag: !p.isMe && NW.store.updatesFor(p.id).some(function (u) { return u.status === 'pending'; }) };
      if (n.isMe && o.x == null) { n.fx = 0; n.fy = 0; }
      return n;
    });
    const ids = new Set(nodes.map(function (n) { return n.id; }));
    const pairs = new Map();
    g.links.forEach(function (l) {
      if (!ids.has(l.a) || !ids.has(l.b)) return;
      const k = [l.a, l.b].sort().join('~');
      if (!pairs.has(k)) pairs.set(k, []);
      pairs.get(k).push(l);
    });
    links = Array.from(pairs.entries()).map(function (e) {
      const ls = e[1].slice().sort(function (x, y) { return (x.derived ? 1 : 0) - (y.derived ? 1 : 0) || (y.strength || 0) - (x.strength || 0); });
      const top = ls[0];
      return { id: e[0], source: top.a, target: top.b, all: ls, type: top.type, derived: ls.every(function (l) { return l.derived; }),
               strength: Math.max.apply(null, ls.map(function (l) { return l.strength || 1; })) };
    });
    draw();
  }

  function draw() {
    const d3 = window.d3;
    linkSel = gLinks.selectAll('line').data(links, function (d) { return d.id; });
    linkSel.exit().remove();
    linkSel = linkSel.enter().append('line').on('click', function (e, d) { e.stopPropagation(); st.selectedLink = d.id; st.selected = null; emphasis(); renderInspector(); }).merge(linkSel)
      .attr('class', function (d) { return 'lk lk-' + d.type + (d.derived ? ' lk-derived' : ''); })
      .attr('stroke-width', function (d) { return 0.8 + d.strength * 0.55; });

    nodeSel = gNodes.selectAll('g.nd').data(nodes, function (d) { return d.id; });
    nodeSel.exit().remove();
    const enter = nodeSel.enter().append('g').call(dragBehavior())
      .on('click', function (e, d) { e.stopPropagation(); if (Date.now() - lastTouchTap < 700) return; openPerson(d.id); })
      .on('dblclick', function (e, d) { e.stopPropagation(); toggleFocus(d.id); })
      .on('pointerdown.tap', function (e, d) {
        if (e.pointerType === 'mouse') return;
        const t = tap = { id: d.id, x: e.clientX, y: e.clientY, t: Date.now(), moved: false, long: false };
        t.timer = setTimeout(function () {
          if (tap !== t || t.moved) return;
          t.long = true;
          toggleFocus(d.id);
          ui.toast(st.focus.has(d.id) ? 'Focused on ' + d.p.name + '. Press and hold again to remove.' : 'Focus removed');
        }, 550);
      });
    enter.append('circle').attr('class', 'nd-ring');
    enter.append('circle').attr('class', 'nd-dot');
    enter.append('text').attr('class', 'nd-ini').attr('dy', '0.35em');
    enter.append('text').attr('class', 'nd-label');
    enter.append('circle').attr('class', 'nd-flag').attr('r', 4.5);
    enter.append('title');
    nodeSel = enter.merge(nodeSel);
    nodeSel.attr('class', function (d) { return 'nd seg-' + (d.isMe ? 'me' : (d.p.segment || 'other')) + (d.rel > 0 ? ' has-rel' : ' no-rel'); });
    nodeSel.select('.nd-dot').attr('r', radius);
    nodeSel.select('.nd-ring').attr('r', function (d) { return radius(d) + 4; });
    nodeSel.select('.nd-ini').text(function (d) { return U.initials(d.p.name); }).style('font-size', function (d) { return Math.max(9, radius(d) * 0.72) + 'px'; });
    nodeSel.select('.nd-label').text(function (d) { return d.isMe ? 'You' : d.p.name; }).attr('y', function (d) { return radius(d) + 17; });
    nodeSel.select('.nd-flag').attr('cx', function (d) { return radius(d) * 0.72; }).attr('cy', function (d) { return -radius(d) * 0.72; }).style('display', function (d) { return d.flag ? null : 'none'; });
    nodeSel.select('title').text(function (d) { return d.p.name + (d.isMe ? '' : ' · ' + ui.personLine(d.p) + ' · seniority ' + d.sen.score); });

    sim.nodes(nodes);
    sim.force('link').links(links);
    applyCluster();
    sim.alpha(0.7).restart();
    emphasis();
  }

  function applyCluster() {
    const d3 = window.d3;
    if (!st.cluster) {
      sim.force('x', d3.forceX(0).strength(0.075)).force('y', d3.forceY(0).strength(0.1));
      return;
    }
    const keys = Array.from(new Set(nodes.map(function (n) { return C.orgKey(n.p.company) || n.id; })));
    const R = Math.max(160, keys.length * 26);
    const at = new Map(keys.map(function (k, i) { const a = (i / keys.length) * Math.PI * 2; return [k, [Math.cos(a) * R, Math.sin(a) * R * 0.7]]; }));
    function c(n) { return at.get(C.orgKey(n.p.company) || n.id); }
    sim.force('x', d3.forceX(function (n) { return n.isMe ? 0 : c(n)[0]; }).strength(0.28)).force('y', d3.forceY(function (n) { return n.isMe ? 0 : c(n)[1]; }).strength(0.28));
  }

  function tick() {
    if (!linkSel || !nodeSel) return;
    linkSel.attr('x1', function (d) { return d.source.x; }).attr('y1', function (d) { return d.source.y; })
           .attr('x2', function (d) { return d.target.x; }).attr('y2', function (d) { return d.target.y; });
    nodeSel.attr('transform', function (d) { return 'translate(' + d.x + ',' + d.y + ')'; });
  }

  // ---- interaction ------------------------------------------------------------
  function pointOf(evt) {
    const t = evt && evt.changedTouches && evt.changedTouches[0];
    return t ? [t.clientX, t.clientY] : [evt.clientX, evt.clientY];
  }
  function overDock(evt) {
    if (!dock || !evt) return false;
    const r = dock.getBoundingClientRect(), p = pointOf(evt);
    return p[0] >= r.left && p[0] <= r.right && p[1] >= r.top && p[1] <= r.bottom;
  }
  // Dragging moves and pins a person. A tap or click that barely moves is not a drag: nothing gets pinned.
  function dragBehavior() {
    const d3 = window.d3;
    return d3.drag().clickDistance(8)
      .on('start', function (e, d) { d._s = { x: e.x, y: e.y, fx: d.fx, fy: d.fy, pinned: d.pinned }; d._moved = false; })
      .on('drag', function (e, d) {
        if (!d._moved && Math.hypot(e.x - d._s.x, e.y - d._s.y) < 4) return;
        if (!d._moved) { d._moved = true; if (!e.active) sim.alphaTarget(0.25).restart(); }
        d.fx = e.x; d.fy = e.y; dock.classList.toggle('over', overDock(e.sourceEvent));
      })
      .on('end', function (e, d) {
        dock.classList.remove('over');
        if (!d._moved) return;
        if (!e.active) sim.alphaTarget(0);
        if (overDock(e.sourceEvent)) { d.fx = d.isMe ? 0 : (d._s.pinned ? d._s.fx : null); d.fy = d.isMe ? 0 : (d._s.pinned ? d._s.fy : null); addFocus(d.id); }
        else d.pinned = true;
      });
  }
  window.addEventListener('pointermove', function (e) { if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) { tap.moved = true; clearTimeout(tap.timer); } }, { passive: true });
  window.addEventListener('pointerup', function () {
    const t = tap; tap = null;
    if (!t) return;
    clearTimeout(t.timer);
    if (t.moved || t.long || Date.now() - t.t > 700) return;
    lastTouchTap = Date.now();
    openPerson(t.id);
  });
  window.addEventListener('pointercancel', function () { if (tap) { clearTimeout(tap.timer); tap = null; } });

  // A person: open their card (which in turn lights them on the map). You: just show your own links.
  function openPerson(id) {
    if (id === 'me' || !NW.store.contact(id)) { select(id); return; }
    NW.nav.person(id);
  }
  function select(id) { st.selected = id; st.selectedLink = null; emphasis(); renderInspector(); }
  function addFocus(id) { if (id === 'me') return; st.focus.add(id); st.selected = id; st.selectedLink = null; afterFocus(); }
  function toggleFocus(id) { if (id === 'me') return; if (st.focus.has(id)) st.focus.delete(id); else st.focus.add(id); st.selected = id; afterFocus(); }
  function afterFocus() { renderDock(); emphasis(); renderInspector(); }

  function litSet() {
    if (!st.focus.size) return null;
    const lit = new Set(st.focus);
    let frontier = new Set(st.focus);
    for (let i = 0; i < st.hops; i++) {
      const next = new Set();
      links.forEach(function (l) {
        const a = nid(l.source), b = nid(l.target);
        if (frontier.has(a) && !lit.has(b)) next.add(b);
        if (frontier.has(b) && !lit.has(a)) next.add(a);
      });
      next.forEach(function (x) { lit.add(x); });
      frontier = next;
    }
    lit.add('me');
    return lit;
  }
  function emphasis() {
    if (!nodeSel) return;
    const lit = litSet();
    const q = st.q.trim().toLowerCase();
    function hit(d) { return q && [d.p.name, d.p.company, d.p.title].join(' ').toLowerCase().indexOf(q) >= 0; }
    nodeSel.classed('dim', function (d) { return (lit && !lit.has(d.id)) || (q && !hit(d)); })
      .classed('hit', hit).classed('focus', function (d) { return st.focus.has(d.id); })
      .classed('sel', function (d) { return d.id === st.selected; }).classed('pinned', function (d) { return !!d.pinned; });
    linkSel.classed('dim', function (l) { const a = nid(l.source), b = nid(l.target); return (lit && !(lit.has(a) && lit.has(b))) || !!q; })
      .classed('sel', function (l) { return l.id === st.selectedLink || (st.selected && (nid(l.source) === st.selected || nid(l.target) === st.selected)); });
  }
  // Bring a person to the middle of the part of the map you can see (the card covers the right side on a wide screen).
  function centerOn(id) {
    const n = byId(id);
    if (!n || n.x == null || !svg) return;
    let shift = 0;
    const layer = document.querySelector('#drawer.side .d-layer:last-of-type');
    if (layer && stage) { const sr = stage.getBoundingClientRect(), lr = layer.getBoundingClientRect(); shift = Math.max(0, sr.right - lr.left) / 2; }
    svg.transition().duration(450).call(zoom.translateTo, n.x, n.y, [-shift, 0]);
  }
  // The card on top changed: light that person up and bring them into view.
  function followCard(id) {
    if (!svg) return;
    if (id && byId(id)) { st.selected = id; st.selectedLink = null; emphasis(); renderInspector(); setTimeout(function () { centerOn(id); }, 60); }
    else { emphasis(); renderInspector(); }
  }
  NW.on('card', function (id) { if (svg) followCard(id); });
  // Small screens start zoomed out so the whole web is in view.
  function homeView() { return window.d3.zoomIdentity.scale(stage && stage.clientWidth < 620 ? 0.6 : 1); }
  function resetView() {
    nodes.forEach(function (n) { n.pinned = false; n.fx = n.isMe ? 0 : null; n.fy = n.isMe ? 0 : null; });
    svg.transition().duration(400).call(zoom.transform, homeView());
    sim.alpha(0.9).restart();
    emphasis();
  }

  // ---- side panels --------------------------------------------------------------
  function renderDock() {
    if (!dock) return;
    NW.clear(dock);
    dock.appendChild(h('span.dock-label', ui.icon('target', 15), 'Focus'));
    if (!st.focus.size) { dock.appendChild(h('span.dock-hint', window.matchMedia('(pointer: coarse)').matches ? 'Tap a person to open their card. Press and hold to focus the map on them.' : 'Drag people here, or double-click them, to focus the map on them and their connections.')); return; }
    st.focus.forEach(function (id) {
      const p = NW.graph.person(id);
      if (!p) { st.focus.delete(id); return; }
      dock.appendChild(h('span.dock-chip', { class: 'seg-' + (p.segment || 'other') }, p.name,
        h('button', { type: 'button', 'aria-label': 'Remove ' + p.name + ' from focus', onclick: function () { st.focus.delete(id); afterFocus(); } }, '×')));
    });
    const hops = ui.select([[0, 'Only them'], [1, 'Plus direct connections'], [2, 'Plus two steps out']], st.hops, { 'aria-label': 'How far the focus reaches', id: 'm-hops' });
    hops.addEventListener('change', function () { st.hops = Number(hops.value); emphasis(); });
    dock.appendChild(hops);
    dock.appendChild(ui.btn('Clear', function () { st.focus.clear(); afterFocus(); }, { small: true }));
  }

  function tieLine(l, selfId) {
    const other = NW.graph.person(l.a === selfId ? l.b : l.a);
    const def = C.EDGE_TYPES[l.type] || { label: l.type };
    const explicit = !l.derived && l.type !== 'you';
    return h('li', { class: l.derived ? 'derived' : '' },
      selfId ? h('button.linkish', { type: 'button', onclick: function () { if (other.isMe) { select('me'); centerOn('me'); } else openPerson(other.id); } }, other.isMe ? 'You' : other.name) : null,
      h('span.conn-type', def.label + (l.derived ? ' (inferred)' : '')),
      l.context ? h('span.muted', l.context) : null,
      explicit ? h('button.iconbtn', { type: 'button', 'aria-label': 'Edit link', onclick: function () { NW.forms.openEdge(null, NW.store.edges().find(function (e) { return e.id === l.id; })); } }, ui.icon('pen', 13)) : null);
  }

  function renderInspector() {
    if (!inspector) return;
    NW.clear(inspector);
    const n = st.selected ? byId(st.selected) : null;
    const lk = st.selectedLink ? links.find(function (l) { return l.id === st.selectedLink; }) : null;
    if (n) {
      const p = n.p;
      const ties = [];
      links.forEach(function (l) { if (nid(l.source) === n.id || nid(l.target) === n.id) l.all.forEach(function (x) { ties.push(x); }); });
      ties.sort(function (x, y) { return (x.derived ? 1 : 0) - (y.derived ? 1 : 0) || (y.strength || 0) - (x.strength || 0); });
      inspector.appendChild(h('div.insp-head', ui.avatar(p, 44), h('div', h('h3', p.isMe ? (p.name || 'You') + ' (you)' : p.name), h('div.muted', ui.personLine(p)))));
      if (!p.isMe) {
        inspector.appendChild(h('div.row.wrap', ui.segChip(p.segment), ui.stageChip(p.stage), ui.warmth(NW.health.forContact(p))));
        inspector.appendChild(h('div.insp-sen', ui.seniority(n.sen, { band: true })));
        inspector.appendChild(h('div.row.wrap',
          ui.btn('Open card', function () { NW.nav.person(p.id); }, { small: true, kind: 'primary' }),
          ui.btn(st.focus.has(p.id) ? 'Remove focus' : 'Focus', function () { toggleFocus(p.id); }, { small: true, icon: 'target' }),
          ui.btn('Find a path', function () { NW.views.paths.setTarget(p.id); location.hash = '#paths'; }, { small: true, icon: 'paths' }),
          ui.btn('Add link', function () { NW.forms.openEdge(p.id); }, { small: true, icon: 'link' }),
          n.pinned ? ui.btn('Unpin', function () { n.pinned = false; n.fx = null; n.fy = null; sim.alpha(0.4).restart(); emphasis(); renderInspector(); }, { small: true, icon: 'pin' }) : null));
      }
      inspector.appendChild(h('h4', 'Connections ', h('span.count', String(ties.length))));
      inspector.appendChild(ties.length ? h('ul.conn-list', ties.map(function (l) { return tieLine(l, n.id); })) : h('p.muted', 'No links recorded or inferred yet.'));
    } else if (lk) {
      const a = NW.graph.person(nid(lk.source)), b = NW.graph.person(nid(lk.target));
      inspector.appendChild(h('div.insp-head', h('div', h('h3', (a.isMe ? 'You' : a.name) + ' and ' + (b.isMe ? 'you' : b.name)), h('div.muted', U.plural(lk.all.length, 'tie')))));
      inspector.appendChild(h('ul.conn-list', lk.all.map(function (l) { return tieLine(l, null); })));
    } else {
      const rec = links.filter(function (l) { return !l.derived; }).length;
      inspector.appendChild(h('h3', 'Reading the map'));
      inspector.appendChild(h('ul.legend',
        h('li', h('span.lg.lg-size'), 'Bigger circle, more senior in the industry'),
        h('li', h('span.lg.lg-rel'), 'Filled: you have a relationship'),
        h('li', h('span.lg.lg-norel'), 'Dashed outline: no contact yet'),
        h('li', h('span.lg.lg-line'), 'Solid line: a link you recorded'),
        h('li', h('span.lg.lg-dash'), 'Dashed line: inferred from shared employers and schools'),
        h('li', h('span.lg.lg-you'), 'Coloured line: your own relationship'),
        h('li', h('span.lg.lg-flag'), 'Dot: an update is waiting')));
      inspector.appendChild(h('p.fine', 'Click a person to open their card beside the map; click people in the card to keep going, and use the back arrow to retrace. Drag to rearrange; people stay where you drop them. Scroll to zoom.'));
      inspector.appendChild(h('p.fine', U.plural(nodes.length - 1, 'person', 'people') + ' · ' + rec + ' recorded or direct · ' + (links.length - rec) + ' inferred'));
    }
  }

  function showKey() {
    const m = ui.modal({ title: 'Reading the map' });
    m.body.appendChild(h('div.form', h('ul.legend',
      h('li', h('span.lg.lg-size'), 'Bigger circle, more senior in the industry'),
      h('li', h('span.lg.lg-rel'), 'Filled: you have a relationship'),
      h('li', h('span.lg.lg-norel'), 'Dashed outline: no contact yet'),
      h('li', h('span.lg.lg-line'), 'Solid line: a link you recorded'),
      h('li', h('span.lg.lg-dash'), 'Dashed line: inferred from shared employers and schools'),
      h('li', h('span.lg.lg-you'), 'Coloured line: your own relationship'),
      h('li', h('span.lg.lg-flag'), 'Dot: an update is waiting')),
      h('p.fine', 'Tap a person to open their card; tap people in the card to keep going; swipe right to go back. Press and hold to focus the map on someone. Pinch to zoom, drag the background to pan, drag a person to move them.')));
    m.foot.appendChild(ui.btn('Done', function () { m.close(); }, { kind: 'primary' }));
  }

  function renderRoster() {
    if (!roster) return;
    NW.clear(roster);
    const list = NW.store.contacts().map(function (c) { return { c: c, s: NW.seniority.assess(c).score }; }).sort(function (a, b) { return b.s - a.s; });
    roster.appendChild(h('div.roster-head', h('strong', 'People'), h('span.muted', 'drag onto the map to focus')));
    roster.appendChild(h('ul', list.map(function (x) {
      const c = x.c;
      return h('li', { draggable: true, class: st.focus.has(c.id) ? 'on' : '',
        ondragstart: function (e) { e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.effectAllowed = 'copy'; },
        onclick: function () { openPerson(c.id); } },
        ui.avatar(c, 24), h('span.r-name', c.name), h('span.r-sen', String(x.s)));
    })));
  }

  // ---- mount ----------------------------------------------------------------------
  function size() {
    if (!stage || !svg) return;
    const w = Math.max(320, stage.clientWidth), ht = Math.max(320, stage.clientHeight);
    svg.attr('viewBox', [-w / 2, -ht / 2, w, ht].join(' '));
  }

  function mount(r) {
    root = r;
    const d3 = window.d3;
    root.appendChild(h('div.page-head', h('div', h('p.eyebrow', 'Who knows whom'), h('h1', 'Network map')),
      h('div.row', ui.btn('Link two people', function () { NW.forms.openEdge(st.selected && st.selected !== 'me' ? st.selected : ''); }, { icon: 'link' }), ui.btn('Reset layout', resetView))));
    if (!d3) { root.appendChild(ui.empty('The map could not load', 'The drawing library did not arrive. Reload the page to try again.')); return; }

    const search = ui.input(st.q, { type: 'search', placeholder: 'Find on the map', id: 'm-search', 'aria-label': 'Find on the map' });
    search.addEventListener('input', function () { st.q = search.value; emphasis(); });
    const segs = h('div.seg-toggles', Object.keys(C.SEGMENTS).map(function (k) {
      const b = h('button.seg-toggle', { type: 'button', class: 'seg-' + k + (st.segOff.has(k) ? ' off' : ''), 'aria-pressed': st.segOff.has(k) ? 'false' : 'true',
        onclick: function () { if (st.segOff.has(k)) st.segOff.delete(k); else st.segOff.add(k); b.classList.toggle('off'); b.setAttribute('aria-pressed', st.segOff.has(k) ? 'false' : 'true'); rebuild(); renderInspector(); } },
        h('i'), C.SEGMENTS[k].label);
      return b;
    }));
    function check(label, key, after) {
      const id = 'm-' + key;
      const box = h('input', { type: 'checkbox', id: id, checked: st[key] });
      box.addEventListener('change', function () { st[key] = box.checked; after(); });
      return h('label.check', { for: id }, box, label);
    }
    const bar = h('div.toolbar.map-bar', h('div.search', ui.icon('search'), search),
      h('button.btn.btn-sm.map-more', { type: 'button', 'aria-expanded': 'false', onclick: function () { const o = bar.classList.toggle('open'); this.setAttribute('aria-expanded', String(o)); } }, 'Filters'),
      h('button.btn.btn-sm.map-key', { type: 'button', onclick: showKey }, 'Key'),
      h('div.map-filters', segs,
        check('Inferred links', 'derived', function () { rebuild(); renderInspector(); }),
        check('Group by company', 'cluster', function () { applyCluster(); sim.alpha(0.9).restart(); })));
    root.appendChild(bar);
    // Typing a name and pressing Enter opens the first match.
    search.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      const q = st.q.trim().toLowerCase();
      const n = q && nodes.find(function (x) { return !x.isMe && [x.p.name, x.p.company].join(' ').toLowerCase().indexOf(q) >= 0; });
      if (n) { search.blur(); openPerson(n.id); }
    });

    dock = h('div.map-dock');
    stage = h('div.map-stage', {
      ondragover: function (e) { e.preventDefault(); dock.classList.add('over'); },
      ondragleave: function () { dock.classList.remove('over'); },
      ondrop: function (e) { e.preventDefault(); dock.classList.remove('over'); const id = e.dataTransfer.getData('text/plain'); if (NW.store.contact(id)) { addFocus(id); centerOn(id); renderRoster(); } }
    }, dock);
    roster = h('aside.map-roster');
    inspector = h('aside.map-inspect');
    root.appendChild(h('div.map-wrap', roster, stage, inspector));

    svg = d3.select(stage).append('svg').attr('class', 'map-svg').attr('role', 'img').attr('aria-label', 'Network map of your contacts');
    gZoom = svg.append('g');
    gLinks = gZoom.append('g').attr('class', 'links');
    gNodes = gZoom.append('g').attr('class', 'nodes');
    zoom = d3.zoom().scaleExtent([0.3, 3]).clickDistance(8).on('zoom', function (e) { if (gZoom) gZoom.attr('transform', e.transform); });
    svg.call(zoom).on('dblclick.zoom', null);
    // Clicking empty map clears the highlight and, beside the map on a wide screen, closes the card.
    svg.on('click', function () { st.selected = null; st.selectedLink = null; emphasis(); renderInspector(); if (NW.detail.isOpen()) NW.nav.closeCards(); });
    sim = d3.forceSimulation()
      .force('link', d3.forceLink().id(function (d) { return d.id; }).distance(function (l) { return 170 - l.strength * 16; }).strength(function (l) { return 0.12 + l.strength * 0.07; }))
      .force('charge', d3.forceManyBody().strength(-430).distanceMax(600))
      .force('collide', d3.forceCollide().radius(function (d) { return radius(d) + 18; }))
      .on('tick', tick);
    size();
    svg.call(zoom.transform, homeView());
    if (window.ResizeObserver) { ro = new ResizeObserver(size); ro.observe(stage); }
    nodes = [];
    rebuild(); renderDock(); renderRoster(); renderInspector();
    const open = NW.nav.current().person;
    if (open) setTimeout(function () { followCard(open); }, 350);
  }

  function unmount() {
    if (sim) sim.stop();
    if (svg) svg.interrupt();   // a centering glide still running would otherwise touch the removed map
    if (ro) { ro.disconnect(); ro = null; }
    st.pos = new Map(nodes.map(function (n) { return [n.id, { x: n.x, y: n.y, fx: n.fx, fy: n.fy, pinned: !!n.pinned }]; }));
    root = stage = svg = gZoom = gLinks = gNodes = zoom = sim = nodeSel = linkSel = dock = inspector = roster = null;
  }

  NW.views.map = {
    title: 'Network map', mount: mount, unmount: unmount,
    update: function () { if (!svg) return; rebuild(); renderDock(); renderRoster(); renderInspector(); },
    // Called from Warm paths: light up exactly these people.
    focusOn: function (ids) { st.focus = new Set(ids.filter(function (x) { return x !== 'me'; })); st.hops = 0; st.selected = ids[ids.length - 1] || null; st.q = ''; }
  };
})(window.NW);
