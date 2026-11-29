/* Landscape: how firms relate to each other and to their market.
   A lens picks the market at the centre (P&C carriers, life carriers, reinsurers, brokers and MGAs,
   insurance tech, advisors). The ecosystem sits in rings around it: distribution, capital, technology,
   advisors. Consultancies therefore never crowd a carrier map unless you switch their ring on.
   Two views: Network (who works with whom, every line carrying its evidence) and Market share (boxes sized
   by the market's official ranking, or by revenue where no official market exists).
   Click a firm to see its relationships, size and your position; double-click or "Open firm page" to drill in.
   Lens and view live in the address (#landscape/<lens>/<view>), so Back works. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const LENS_NOTES = {
    all: 'Every firm you track. Carriers in the middle, everyone who serves them around it.',
    pc: 'Property and casualty carriers in the middle; the brokers, MGAs, reinsurers, owners and vendors around them.',
    life: 'Life and annuity carriers in the middle; their distribution, capital and technology around them.',
    re: 'Reinsurers in the middle; the carriers they reinsure and the brokers who place it around them.',
    dist: 'Brokers and MGAs in the middle; the carriers they place with, their owners and their technology around them.',
    tech: 'Insurance software and data firms in the middle; their carrier and broker clients and their backers around them.',
    advisory: 'Consultancies and search firms in the middle; the clients they serve around them. Their own ring stays off in market lenses.'
  };
  const st = { lens: 'pc', view: 'net', layersBy: {}, ghosts: true, groups: new Set(C.LINK_GROUPS.map(function (g) { return g[0]; }).filter(function (g) { return g !== 'competitors'; })),
               minEv: 0, size: 'scale', color: 'rel', q: '', selected: null, focus: false, pos: new Map() };
  let root = null, stage = null, inspector = null, svg = null, gZoom = null, gRings = null, gLinks = null, gNodes = null, zoom = null, sim = null, ro = null;
  let sharePaint = null, pulseEl = null;
  let graph = null, nodes = [], links = [], nodeSel = null, linkSel = null, offs = [], tap = null, lastTouchTap = 0, bar = null;

  function lens() { return C.lens(st.lens); }
  function layers() { if (!st.layersBy[st.lens]) st.layersBy[st.lens] = new Set(lens().on || []); return st.layersBy[st.lens]; }
  function phone() { return window.matchMedia('(max-width: 820px)').matches; }
  function go(l, v) { NW.nav.go('landscape/' + (l || st.lens) + '/' + (v || st.view)); }
  function byId(id) { return nodes.find(function (n) { return n.id === id; }); }
  function money(v) { return v == null ? '' : v >= 1e12 ? '$' + (v / 1e12).toFixed(1) + 'T' : v >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? '$' + Math.round(v / 1e6) + 'M' : '$' + Math.round(v).toLocaleString('en-US'); }
  function evBadge(status) { const e = C.LINK_EVIDENCE[status] || C.FACT_STATUS[status] || C.LINK_EVIDENCE.reported; return h('span.fs', { class: 'fs-' + status, title: e.hint }, e.label); }
  function ext(href, label) { return /^https?:\/\//.test(href || '') ? h('a', { href: href, target: '_blank', rel: 'noopener' }, label) : null; }
  function why(e) { return e && e.code === 'search_off' ? 'Web search is switched off in Settings.' : e && e.code === 'unconfirmed' ? 'Confirm which firm this is on its page first.' : NW.ai.copyFor(e); }

  // ---- sizes ------------------------------------------------------------------------------
  function radius(n) {
    const clamp = function (r) { return Math.max(6, Math.min(34, r)); };
    switch (st.size) {
      case 'share': return n.share && n.share.share ? clamp(8 + Math.sqrt(n.share.share) * 6) : 7;
      case 'revenue': return n.revenue ? clamp(7 + 4.2 * Math.log10(n.revenue / 1e7)) : 7;
      case 'employees': return n.employees ? clamp(7 + 4.2 * Math.log10(n.employees / 10)) : 7;
      case 'you': return clamp(8 + 5 * Math.sqrt(n.people || 0));
      default: return n.share && n.share.share ? clamp(10 + Math.sqrt(n.share.share) * 5) : clamp(6 + (n.scale || 1.5) * 4.2);
    }
  }

  // ---- network --------------------------------------------------------------------------------
  function rebuild() {
    if (!svg) return;
    graph = NW.landscape.build({ lens: st.lens, layers: layers(), ghosts: st.ghosts, groups: st.groups, minEvidence: st.minEv });
    let ns = graph.nodes, ls = graph.links;
    if (st.focus && st.selected && ns.some(function (n) { return n.id === st.selected; })) {
      const keep = new Set([st.selected]);
      ls.forEach(function (l) { if (l.a === st.selected) keep.add(l.b); if (l.b === st.selected) keep.add(l.a); });
      ns = ns.filter(function (n) { return keep.has(n.id); });
      ls = ls.filter(function (l) { return keep.has(l.a) && keep.has(l.b); });
    }
    const old = new Map(nodes.map(function (n) { return [n.id, n]; }));
    nodes = ns.map(function (n) { const o = old.get(n.id) || st.pos.get(st.lens + '|' + n.id) || {}; return Object.assign(n, { x: o.x, y: o.y, fx: o.fx, fy: o.fy, pinned: !!o.pinned }); });
    links = ls.map(function (l) { return Object.assign({}, l, { source: l.a, target: l.b }); });
    layout();
    draw();
  }

  // Core firms cluster in the middle; each other layer gets a slice of the ring around them.
  function layout() {
    const d3 = window.d3;
    const coreNodes = nodes.filter(function (n) { return n.layer === 'core'; }).sort(function (a, b) { return radius(b) - radius(a) || a.name.localeCompare(b.name); });
    const coreN = coreNodes.length;
    const R0 = 40 + Math.sqrt(coreN) * 34, R = R0 + 200;
    // Core: a sunflower spiral, biggest firms in the middle.
    coreNodes.forEach(function (n, i) { const a = i * 2.39996, rr = coreN < 2 ? 0 : (R0 - 10) * Math.sqrt((i + 0.5) / coreN); n.cx0 = Math.cos(a) * rr; n.cy0 = Math.sin(a) * rr; });
    const order = lens().layers.filter(function (k) { return nodes.some(function (n) { return n.layer === k; }); });
    const counts = order.map(function (k) { return nodes.filter(function (n) { return n.layer === k; }).length; });
    const total = counts.reduce(function (a, b) { return a + Math.max(b, 3); }, 0) || 1;
    let at = -Math.PI / 2;
    const sectors = {};
    order.forEach(function (k, i) { const span = Math.max(counts[i], 3) / total * Math.PI * 2; sectors[k] = { a0: at, a1: at + span, mid: at + span / 2 }; at += span; });
    const seen = {};
    // Within a ring slice, firms with more lines into the core sit nearer the middle of the slice.
    nodes.sort(function (a, b) { return (a.layer === b.layer ? (b.degree || 0) - (a.degree || 0) || a.name.localeCompare(b.name) : 0); });
    nodes.forEach(function (n) {
      if (n.layer === 'core') { n.tx = n.cx0; n.ty = n.cy0; return; }
      const sct = sectors[n.layer]; if (!sct) { n.tx = 0; n.ty = 0; return; }
      const i = (seen[n.layer] = (seen[n.layer] || 0) + 1) - 1, cnt = counts[order.indexOf(n.layer)];
      const per = Math.max(1, Math.floor((sct.a1 - sct.a0) * R / 58));          // firms that fit side by side on the ring
      const row = Math.floor(i / per), col = i % per, inRow = Math.min(per, cnt - row * per);
      const a = sct.a0 + (col + 0.5) / inRow * (sct.a1 - sct.a0), rr = R + row * 64;
      n.tx = Math.cos(a) * rr; n.ty = Math.sin(a) * rr;
    });
    nodes.forEach(function (n) { if (n.x == null) { n.x = n.tx + (Math.random() - 0.5) * 8; n.y = n.ty + (Math.random() - 0.5) * 8; } });
    graph.rings = { R0: R0, R: R, sectors: sectors, order: order };
    sim.force('x', d3.forceX(function (n) { return n.tx; }).strength(0.45))
       .force('y', d3.forceY(function (n) { return n.ty; }).strength(0.45))
       .force('collide', d3.forceCollide().radius(function (n) { return radius(n) + 6; }).strength(0.9));
  }

  function drawRings() {
    const g = graph.rings;
    gRings.selectAll('*').remove();
    gRings.append('circle').attr('class', 'lr-core').attr('r', g.R0 + 22);
    gRings.append('text').attr('class', 'lr-label lr-core-label').attr('y', -(g.R0 + 32)).text(lensCoreLabel());
    if (!g.order.length) return;
    gRings.append('circle').attr('class', 'lr-ring').attr('r', g.R);
    g.order.forEach(function (k) {
      const s = g.sectors[k], rr = g.R - 72;
      gRings.append('line').attr('class', 'lr-div').attr('x1', Math.cos(s.a0) * (g.R0 + 60)).attr('y1', Math.sin(s.a0) * (g.R0 + 60)).attr('x2', Math.cos(s.a0) * (g.R + 120)).attr('y2', Math.sin(s.a0) * (g.R + 120));
      gRings.append('text').attr('class', 'lr-label').attr('x', Math.cos(s.mid) * rr).attr('y', Math.sin(s.mid) * rr).text(layerLabel(k));
    });
  }
  function layerLabel(k) { return k === 'carriers' && lens().core.indexOf('carrier') >= 0 ? 'Other carriers' : C.LAYERS[k].label; }
  function lensCoreLabel() {
    const l = lens();
    return { all: 'Carriers', pc: 'P&C carriers', life: 'Life carriers', re: 'Reinsurers', dist: 'Brokers and MGAs', tech: 'Insurance tech', advisory: 'Advisors' }[l.id];
  }

  function draw() {
    const d3 = window.d3;
    drawRings();
    linkSel = gLinks.selectAll('path').data(links, function (d) { return d.id; });
    linkSel.exit().remove();
    linkSel = linkSel.enter().append('path').merge(linkSel)
      .attr('class', function (d) { return 'fl fl-' + d.group + ' ev-' + d.status; })
      .attr('marker-end', function (d) { return C.FIRM_LINKS[d.type].undirected ? null : 'url(#ls-arrow)'; });
    linkSel.selectAll('title').remove();
    linkSel.append('title').text(function (d) { return d.aName + ' ' + C.FIRM_LINKS[d.type].label.toLowerCase() + ' ' + d.bName + (d.detail ? ': ' + d.detail : '') + ' (' + C.LINK_EVIDENCE[d.status].label + ')'; });

    nodeSel = gNodes.selectAll('g.fn').data(nodes, function (d) { return d.id; });
    nodeSel.exit().remove();
    const enter = nodeSel.enter().append('g').call(dragBehavior())
      .on('click', function (e, d) { e.stopPropagation(); if (Date.now() - lastTouchTap < 700) return; select(d.id); })
      .on('dblclick', function (e, d) { e.stopPropagation(); if (d.tracked) NW.views.firms.open(d.key); })
      .on('pointerdown.tap', function (e, d) { if (e.pointerType !== 'mouse') tap = { id: d.id, x: e.clientX, y: e.clientY, t: Date.now(), moved: false }; });
    enter.append('circle').attr('class', 'fn-move');
    enter.append('circle').attr('class', 'fn-you');
    enter.append('circle').attr('class', 'fn-dot');
    enter.append('circle').attr('class', 'fn-sel');
    enter.append('circle').attr('class', 'fn-opp').attr('r', 4.5);
    enter.append('text').attr('class', 'fn-label');
    enter.append('title');
    nodeSel = enter.merge(nodeSel);
    nodeSel.attr('class', function (d) { return 'fn seg-' + d.segment + (d.ghost ? ' ghost' : '') + (d.real ? ' known' : d.people ? ' some' : '') + (d.layer === 'core' ? ' core' : ''); });
    nodeSel.select('.fn-dot').attr('r', radius);
    nodeSel.select('.fn-you').attr('r', function (d) { return radius(d) + 3 + Math.min(d.real, 4); }).style('stroke-width', function (d) { return d.real ? 1.5 + Math.min(d.real, 4) : d.people ? 1.2 : 0; });
    nodeSel.select('.fn-sel').attr('r', function (d) { return radius(d) + 9; });
    nodeSel.select('.fn-opp').attr('cx', function (d) { return radius(d) * 0.75; }).attr('cy', function (d) { return -radius(d) * 0.75; }).style('display', function (d) { return d.opps ? null : 'none'; });
    nodeSel.select('.fn-label').text(function (d) { return d.name; }).attr('y', function (d) { return radius(d) + 14; });
    nodeSel.select('title').text(function (d) {
      return d.name + ' · ' + (C.SEGMENTS[d.segment] || {}).label + (d.ghost ? ' · not tracked' : '') + (d.share && d.share.share ? ' · ' + d.share.share + '% share' : '') +
        (d.people ? ' · ' + U.plural(d.people, 'contact') : '') + (d.opps ? ' · ' + U.plural(d.opps, 'open opportunity', 'open opportunities') : '');
    });
    nodes.forEach(function (n) { n.sym = n.tracked ? NW.marketdata.tickerOf(n.f) : (n.share && NW.marketdata.symbol(n.share.ticker)) || ''; });
    NW.marketdata.watch('landscape-net', nodes.map(function (n) { return n.sym; }).filter(Boolean));
    paintMoves();
    sim.nodes(nodes);
    sim.force('link').links(links);
    sim.alpha(0.8).restart();
    emphasis();
  }
  // A halo for today's stock move on listed firms: green up, red down, stronger for bigger moves.
  function paintMoves() {
    if (!nodeSel) return;
    nodeSel.select('.fn-move')
      .attr('r', function (d) { return radius(d) + 3 + Math.min(d.real || 0, 4) + 5; })
      .style('display', function (d) { const m = d.sym && NW.marketdata.get(d.sym); return m && m.quote ? null : 'none'; })
      .style('stroke', function (d) { const m = d.sym && NW.marketdata.get(d.sym), q = m && m.quote; return q ? (q.dp >= 0 ? 'var(--good)' : 'var(--crit)') : null; })
      .style('stroke-opacity', function (d) { const m = d.sym && NW.marketdata.get(d.sym), q = m && m.quote; return q ? 0.25 + Math.min(1, Math.abs(q.dp || 0) / 3) * 0.65 : 0; });
    nodeSel.select('title').text(function (d) {
      const m = d.sym && NW.marketdata.get(d.sym), q = m && m.quote;
      return d.name + ' · ' + (C.SEGMENTS[d.segment] || {}).label + (d.ghost ? ' · not tracked' : '') + (q ? ' · ' + d.sym + ' $' + q.c.toFixed(2) + ' ' + pct(q.dp) : '') + (d.share && d.share.share ? ' · ' + d.share.share + '% share' : '') +
        (d.people ? ' · ' + U.plural(d.people, 'contact') : '') + (d.opps ? ' · ' + U.plural(d.opps, 'open opportunity', 'open opportunities') : '');
    });
  }
  function curve(d) {
    const sx = d.source.x, sy = d.source.y, tx = d.target.x, ty = d.target.y;
    const dx = tx - sx, dy = ty - sy, dist = Math.hypot(dx, dy) || 1;
    const rT = radius(d.target) + 4, ex = tx - dx / dist * rT, ey = ty - dy / dist * rT;
    const mx = (sx + ex) / 2 - dy * 0.12, my = (sy + ey) / 2 + dx * 0.12;
    return 'M' + sx + ',' + sy + 'Q' + mx + ',' + my + ' ' + ex + ',' + ey;
  }
  function tick() {
    if (!linkSel || !nodeSel) return;
    linkSel.attr('d', curve);
    nodeSel.attr('transform', function (d) { return 'translate(' + d.x + ',' + d.y + ')'; });
  }
  function dragBehavior() {
    return window.d3.drag().clickDistance(8)
      .on('start', function (e, d) { d._s = { x: e.x, y: e.y }; d._moved = false; })
      .on('drag', function (e, d) {
        if (!d._moved && Math.hypot(e.x - d._s.x, e.y - d._s.y) < 4) return;
        if (!d._moved) { d._moved = true; if (!e.active) sim.alphaTarget(0.25).restart(); }
        d.fx = e.x; d.fy = e.y;
      })
      .on('end', function (e, d) { if (!d._moved) return; if (!e.active) sim.alphaTarget(0); d.pinned = true; });
  }
  window.addEventListener('pointermove', function (e) { if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) tap.moved = true; }, { passive: true });
  window.addEventListener('pointerup', function () {
    const t = tap; tap = null;
    if (!t || t.moved || Date.now() - t.t > 700 || !svg) return;
    lastTouchTap = Date.now();
    select(t.id);
  });

  function emphasis() {
    if (!nodeSel) return;
    const q = st.q.trim().toLowerCase(), sel = st.selected && byId(st.selected) ? st.selected : null;
    const lit = sel ? new Set([sel]) : null;
    if (sel) links.forEach(function (l) { if (l.a === sel) lit.add(l.b); if (l.b === sel) lit.add(l.a); });
    function hit(d) { return q && d.name.toLowerCase().indexOf(q) >= 0; }
    nodeSel.classed('dim', function (d) { return (lit && !lit.has(d.id)) || (q && !hit(d)); }).classed('hit', hit).classed('sel', function (d) { return d.id === sel; })
      .classed('lbl', function (d) { return d.layer === 'core' || d.tracked || radius(d) >= 14 || (lit && lit.has(d.id)) || hit(d); });
    linkSel.classed('dim', function (l) { return (sel && l.a !== sel && l.b !== sel) || !!q; }).classed('sel', function (l) { return sel && (l.a === sel || l.b === sel); });
  }
  // Zoom so every firm's place in the rings is in view.
  function fit(animate) {
    if (!svg || !nodes.length || !stage) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    nodes.forEach(function (n) { const r = radius(n) + 46; x0 = Math.min(x0, n.tx - r); y0 = Math.min(y0, n.ty - r); x1 = Math.max(x1, n.tx + r); y1 = Math.max(y1, n.ty + r); });
    const w = Math.max(320, stage.clientWidth), ht = Math.max(320, stage.clientHeight);
    const k = Math.max(0.25, Math.min(1.2, Math.min(w / (x1 - x0), ht / (y1 - y0))));
    const t = window.d3.zoomIdentity.scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    if (animate) svg.transition().duration(450).call(zoom.transform, t); else svg.call(zoom.transform, t);
  }
  function centerOn(id) {
    const n = byId(id);
    if (!n || n.x == null || !svg) return;
    svg.transition().duration(450).call(zoom.translateTo, n.x, n.y);
  }

  // ---- market share ---------------------------------------------------------------------------
  function drawShare() {
    const d3 = window.d3;
    NW.clear(stage);
    const l = lens(), data = NW.landscape.shareRows(st.lens), busy = NW.firmlinks.running('market:' + st.lens);
    const head = h('div.tm-head');
    stage.appendChild(head);
    if (data.kind === 'market') {
      const mk = data.market;
      const top = (mk.rows || []).reduce(function (a, r) { return a + (r.share || 0); }, 0);
      head.appendChild(h('div', h('div', h('strong', mk.label), h('span.muted', ' · ' + mk.metric + (mk.year ? ', ' + mk.year : '') + (mk.scope ? ', ' + mk.scope : ''))),
        h('div.tm-src', evBadge(mk.status), mk.source ? h('span', 'Source: ', ext(mk.url, mk.source) || mk.source) : null,
          h('span.muted', (top ? 'Top ' + mk.rows.length + ' hold ' + Math.round(top * 10) / 10 + '%' + (mk.total ? ' of ' + money(mk.total) : '') + ' · ' : '') + 'looked up ' + U.ago(mk.asOf)))));
      head.appendChild(ui.btn(busy ? 'Updating…' : 'Update', function () { loadMarket(); }, { small: true, disabled: busy, title: 'About 4 web searches' }));
    } else if (l.market) {
      head.appendChild(h('div.tm-empty',
        h('strong', 'Load the ' + l.market.label + ' ranking'),
        h('p', 'Claude finds the latest top 25 by ' + l.market.metric.toLowerCase() + ', from the most official source: ' + l.market.guide.replace(/^Use /, '').replace(/\.$/, '') + '. Every box then shows its share, and firms you track light up. About 4 web searches.'),
        ui.btn(busy ? 'Looking it up…' : 'Load market share', function () { loadMarket(); }, { kind: 'primary', disabled: busy }),
        data.rows.length ? h('p.muted', 'Until then, the boxes show the revenue of the firms you track.') : null));
    } else {
      head.appendChild(h('div', h('strong', 'Sized by revenue'), h('span.muted', ' · ' + lensCoreLabel()),
        h('div.tm-src', h('span.muted', 'No official market-share source exists for this lens, so the boxes are the revenue figures from each firm\'s profile, with their own evidence level.'))));
    }
    const rows = data.rows.filter(function (r) { return data.kind === 'market' ? (r.share || r.value) : r.value; });
    pulseEl = h('div.tm-pulse');
    stage.appendChild(pulseEl);
    paintPulse(rows);
    NW.marketdata.watch('landscape', rows.map(function (r) { return r.sym; }).filter(Boolean));
    if (!rows.length) {
      if (data.kind !== 'market' && !l.market) {
        const need = (data.missing || []).filter(function (r) { return r.f; });
        stage.appendChild(h('div.empty-inline.tm-explain',
          h('p', h('strong', 'These boxes need revenue figures, which come from firm profiles. '), 'Mapping finds relationships (the lines in the Network view); it does not size firms. ' +
            (st.lens === 'all' ? 'For an official market-share chart, pick P&C, Life & Annuities, Reinsurance or Brokers & MGAs and load its ranking.' : '')),
          need.length ? ui.btn(NW.firmlinks.state.active ? 'Working…' : 'Build ' + U.plural(need.length, 'profile'), function () {
            ui.confirm({ title: 'Build ' + U.plural(need.length, 'profile') + '?', text: 'Claude researches each firm one at a time, about 8 web searches each (roughly $0.15 to $0.30 a firm). Firms whose identity is not certain are listed for you to confirm, not guessed. You can stop at any point.', ok: 'Build profiles' })
              .then(function (ok) { if (ok) NW.firmlinks.profiles(need.map(function (r) { return r.key; })); });
          }, { kind: 'primary', icon: 'brief', disabled: NW.firmlinks.state.active }) : null));
      }
      if (data.missing && data.missing.length) stage.appendChild(h('p.fine.tm-missing', 'No revenue figure yet: ' + data.missing.map(function (r) { return r.name; }).join(', ') + '.'));
      return;
    }
    const box = h('div.tm-box');
    stage.appendChild(box);
    const moves = st.color === 'day' || st.color === 'year';
    const legendEl = h('div.tm-legend',
      moves ? [h('span', h('i.sw.sw-up'), st.color === 'day' ? 'Up today' : 'Up over a year'), h('span', h('i.sw.sw-down'), 'Down'), h('span', h('i.sw.sw-hatch'), 'No US price'), h('span.muted', 'Deeper colour, bigger move (' + (st.color === 'day' ? '3%' : '30%') + ' or more is full)')]
        : st.color === 'coverage' ? [h('span', h('i.sw.sw-cov'), 'Deeper pink: more people and real relationships')]
        : [h('span', h('i.sw.sw-tracked'), 'A firm you track'), h('span', h('i.sw.sw-ghost'), 'Not tracked: tap to add')],
      h('span', h('i.sw.sw-known'), 'You know people there'), h('span', h('i.sw.sw-opp'), 'Open opportunity'),
      NW.marketdata.ready() ? h('span.muted', 'Badges: N headlines this week · E earnings soon · ! update waiting') : null,
      data.kind === 'revenue' ? h('span.muted', 'Each revenue figure keeps its own evidence level; tap a box.') : null);
    stage.appendChild(legendEl);   // before measuring, so the boxes fill exactly the space left
    let boxRo = null;
    function paint() {
      if (!root || !box.isConnected) { if (boxRo) boxRo.disconnect(); return; }
      NW.clear(box);
      const W = Math.max(280, box.clientWidth), H = Math.max(240, box.clientHeight);
      const items = rows.map(function (r) { return Object.assign({}, r, { v: data.kind === 'market' ? (r.share || 0) : r.value }); });
      const rootH = d3.hierarchy({ children: items }).sum(function (d) { return d.v || 0; }).sort(function (a, b) { return b.value - a.value; });
      d3.treemap().size([W, H]).paddingInner(3).round(true)(rootH);
      const s2 = d3.select(box).append('svg').attr('class', 'tm-svg tm-color-' + st.color).attr('viewBox', [0, 0, W, H].join(' ')).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Market share boxes');
      const pat = s2.append('defs').append('pattern').attr('id', 'tm-hatch').attr('width', 7).attr('height', 7).attr('patternUnits', 'userSpaceOnUse').attr('patternTransform', 'rotate(45)');
      pat.append('rect').attr('width', 7).attr('height', 7).attr('class', 'hatch-bg');
      pat.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 7).attr('class', 'hatch-line');
      const leaf = s2.selectAll('g.tm').data(rootH.leaves()).enter().append('g')
        .attr('transform', function (d) { return 'translate(' + d.x0 + ',' + d.y0 + ')'; })
        .attr('class', function (d) {
          const r = d.data, f = r.f;
          if (r.others) return 'tm tm-others';
          const cov = f ? NW.firms.coverage(f) : null;
          return 'tm ' + (f ? 'tm-tracked seg-' + f.segment : 'tm-ghost') + (cov && cov.real ? ' known' : '') + (f && f.opps.some(NW.opps.isOpen) ? ' opp' : '') + ((f ? f.key : r.key) === st.selected ? ' sel' : '');
        })
        .on('click', function (e, d) { if (d.data.others) return; selectShare(d.data); });
      leaf.append('rect').attr('width', function (d) { return Math.max(0, d.x1 - d.x0); }).attr('height', function (d) { return Math.max(0, d.y1 - d.y0); }).attr('rx', 6)
        .style('fill', function (d) {
          const r = d.data, m = r.sym ? NW.marketdata.get(r.sym) : null;
          if (st.color === 'day' || st.color === 'year') {
            if (!r.sym) return 'url(#tm-hatch)';
            const v = st.color === 'day' ? (m && m.quote ? m.quote.dp : null) : (m && m.metrics ? m.metrics.ret52 : null);
            return moveFill(v, st.color === 'day' ? 3 : 30) || null;
          }
          if (st.color === 'coverage') { if (!r.f) return null; const c = NW.firms.coverage(r.f); return 'color-mix(in srgb, var(--accent) ' + Math.min(70, 8 + c.real * 16 + Math.min(c.total, 6) * 3) + '%, var(--surface))'; }
          return null;
        })
        .attr('class', function (d) { const m = d.data.sym ? NW.marketdata.get(d.data.sym) : null, q = m && m.quote; return q && q.was != null && q.was !== q.c && Date.now() - q.at < 4000 ? (q.c > q.was ? 'flash-up' : 'flash-down') : null; });
      leaf.append('rect').attr('class', 'tm-opp').attr('width', 10).attr('height', 10).attr('rx', 3).attr('x', function (d) { return d.x1 - d.x0 - 14; }).attr('y', 4);
      leaf.append('title').text(function (d) { const r = d.data; return r.name + (r.share ? ' · ' + r.share + '%' : '') + (r.value ? ' · ' + money(r.value) : '') + (r.f ? '' : r.others ? '' : ' · not tracked'); });
      leaf.each(function (d) {
        const w = d.x1 - d.x0, hh = d.y1 - d.y0, r = d.data, g = d3.select(this);
        if (w < 46 || hh < 26) return;
        const fit = function (t) { const n = Math.floor((w - 14) / 7.2); return t.length > n ? t.slice(0, Math.max(1, n - 1)) + '…' : t; };
        g.append('text').attr('class', 'tm-name').attr('x', 8).attr('y', 18).text(fit(r.f ? r.f.name : shortName(r.name)));
        if (hh >= 42) g.append('text').attr('class', 'tm-val').attr('x', 8).attr('y', 35).text(fit([r.share ? r.share + '%' : '', r.value ? money(r.value) : ''].filter(Boolean).join(' · ')));
        // Live line: ticker, price, move. Private and mutual firms say so instead of showing nothing.
        const m = r.sym ? NW.marketdata.get(r.sym) : null, q = m && m.quote;
        if (hh >= 60 && NW.marketdata.ready()) {
          const t = g.append('text').attr('class', 'tm-live').attr('x', 8).attr('y', 53);
          if (!r.sym) t.attr('class', 'tm-live muted').text(NW.marketdata.abroad(r.ticker) ? fit('Listed abroad · ' + r.ticker) : 'Private or mutual');
          else if (!q) t.text(r.sym + (m.miss ? ' · no price' : ' · …'));
          else {
            t.append('tspan').attr('class', 'tm-sym').text(r.sym + ' ');
            if (w > 150) t.append('tspan').text('$' + q.c.toFixed(2) + ' ');
            t.append('tspan').attr('class', q.dp > 0 ? 'up' : q.dp < 0 ? 'down' : '').text(pct(q.dp));
          }
        }
        // Badges along the top right: headlines this week, earnings soon, an update waiting in I-Net.
        const badges = [];
        const hl = headlinesFor(r), week = hl.filter(function (x) { return Date.now() - x.t < 7 * 864e5 && x.kind === 'news'; }).length;
        if (week) badges.push(['news', 'N' + week, U.plural(week, 'headline') + ' in the last 7 days']);
        if (hl.some(function (x) { return x.kind === 'sec' && Date.now() - x.t < 45 * 864e5; })) badges.push(['sec', '8-K', 'Leadership change filed with the SEC (Item 5.02)']);
        if (m && m.earnings) { const dd = -U.daysSince(m.earnings); if (dd >= 0 && dd <= 14) badges.push(['earn', dd === 0 ? 'E today' : 'E ' + dd + 'd', 'Earnings ' + U.fmtDate(m.earnings)]); }
        if (r.f && NW.store.updatesForFirm(r.f.key).some(function (u) { return u.status === 'pending'; })) badges.push(['upd', '!', 'An update is waiting for review']);
        let bx = w - (r.f && r.f.opps.some(NW.opps.isOpen) ? 20 : 6);
        badges.reverse().forEach(function (b) {
          const bw = 8 + b[1].length * 6.4;
          if (bx - bw < 60) return;
          bx -= bw;
          const bg = g.append('g').attr('class', 'tm-badge tm-badge-' + b[0]).attr('transform', 'translate(' + bx + ',5)');
          bg.append('rect').attr('width', bw).attr('height', 15).attr('rx', 7.5);
          bg.append('text').attr('x', bw / 2).attr('y', 11).text(b[1]);
          bg.append('title').text(b[2]);
          bx -= 4;
        });
        // Your people here: initials and level; click opens their card.
        let y = hh >= 60 && NW.marketdata.ready() ? 62 : 44;
        const ppl = r.f ? topPeople(r.f, w >= 230 ? 3 : w >= 150 ? 2 : 1) : [];
        if (ppl.length && hh >= y + 24 && w >= 90) {
          let px = 8;
          ppl.forEach(function (p) {
            const lvl = levelOf(p), rel = C.stage(p.stage).rel;
            const cw = 20 + (lvl ? lvl.length * 6.2 + 6 : 0);
            if (px + cw > w - 6) return;
            const pg = g.append('g').attr('class', 'tm-person rel-' + (rel >= 2 ? 'real' : rel >= 1 ? 'some' : 'none')).attr('transform', 'translate(' + px + ',' + y + ')')
              .on('click', function (e) { e.stopPropagation(); NW.nav.person(p.id); });
            pg.append('rect').attr('class', 'tp-bg').attr('width', cw).attr('height', 18).attr('rx', 9);
            pg.append('circle').attr('cx', 9).attr('cy', 9).attr('r', 8);
            pg.append('text').attr('class', 'tp-ini').attr('x', 9).attr('y', 12).text(U.initials(p.name));
            if (lvl) pg.append('text').attr('class', 'tp-lvl').attr('x', 21).attr('y', 12.5).text(lvl);
            pg.append('title').text(p.name + ' · ' + (p.title || 'role unknown') + ' · ' + C.stage(p.stage).label + '. Click to open.');
            px += cw + 5;
          });
          y += 26;
        }
        // Latest headlines: date, then the title; click opens the story.
        if (w >= 170 && hh >= y + 28) {
          const fitN = Math.min(3, Math.floor((hh - y - 6) / 17));
          const chars = Math.floor((w - 16) / 6.1);
          headlinesFor(r).slice(0, fitN).forEach(function (x, i) {
            const line = shortDate(x.t) + '  ' + x.title;
            const node = x.url ? g.append('a').attr('href', x.url).attr('target', '_blank').attr('rel', 'noopener').on('click', function (e) { e.stopPropagation(); }) : g;
            const t = node.append('text').attr('class', 'tm-hl tm-hl-' + x.kind).attr('x', 8).attr('y', y + 12 + i * 17);
            t.append('tspan').attr('class', 'tm-hl-date').text(shortDate(x.t) + '  ');
            t.append('tspan').text(line.length > chars ? x.title.slice(0, Math.max(8, chars - shortDate(x.t).length - 3)) + '…' : x.title);
            t.append('title').text(x.title + (x.source ? ' · ' + x.source : '') + ' · ' + new Date(x.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + (x.url ? '. Click to open the story.' : ''));
          });
        }
      });
    }
    paint();
    sharePaint = function () { paintPulse(rows); paint(); };
    if (window.ResizeObserver) { boxRo = new ResizeObserver(U.debounce(paint, 80)); boxRo.observe(box); }
  }
  // ---- live market layer ----------------------------------------------------------------------
  function pct(v, dp) { return (v > 0 ? '▲' : v < 0 ? '▼' : '') + Math.abs(v || 0).toFixed(dp == null ? 2 : dp) + '%'; }
  function moveFill(v, span) {
    if (v == null || isNaN(v)) return null;
    const k = Math.min(1, Math.abs(v) / span), tone = v >= 0 ? 'var(--good)' : 'var(--crit)';
    return 'color-mix(in srgb, ' + tone + ' ' + Math.round(14 + k * 52) + '%, var(--surface))';
  }
  function paintPulse(rows) {
    if (!pulseEl) return;
    NW.clear(pulseEl);
    if (!NW.marketdata.ready()) {
      pulseEl.appendChild(h('span.muted', 'Live prices are off. ', h('a', { href: '#settings/market' }, 'Connect market data'), ' to colour boxes by today\'s move.'));
      return;
    }
    const b = NW.marketdata.bench(), bq = b && b.quote;
    const listed = rows.filter(function (r) { return r.sym; }).map(function (r) { return NW.marketdata.get(r.sym); }).filter(function (m) { return m && m.quote; });
    const up = listed.filter(function (m) { return m.quote.dp > 0; }).length, down = listed.filter(function (m) { return m.quote.dp < 0; }).length;
    const storms = NW.marketdata.storms();
    pulseEl.appendChild(h('span.pulse-item', { title: 'SPDR S&P Insurance ETF, the sector benchmark' }, h('strong', 'Insurance sector (KIE) '), bq ? h('span', { class: bq.dp > 0 ? 'up' : bq.dp < 0 ? 'down' : '' }, '$' + bq.c.toFixed(2) + ' ' + pct(bq.dp)) : h('span.muted', 'loading')));
    if (listed.length) pulseEl.appendChild(h('span.pulse-item', h('span.up', '▲ ' + up), ' ', h('span.down', '▼ ' + down), h('span.muted', ' of ' + listed.length + ' listed here')));
    const priv = rows.length - rows.filter(function (r) { return r.sym; }).length;
    if (priv) pulseEl.appendChild(h('span.pulse-item.muted', { title: 'No US price: private, mutual, or listed only abroad (not on the free plan)' }, priv + ' without a US price'));
    if (storms && storms.ok) pulseEl.appendChild(h('span.pulse-item', { class: storms.list.length ? 'storm' : 'muted', title: 'Active tropical cyclones, National Hurricane Center' },
      storms.list.length ? '🌀 ' + storms.list.map(function (s) { return s.name + (s.kind ? ' (' + s.kind + ')' : ''); }).join(', ') : 'No active hurricanes'));
    pulseEl.appendChild(h('span.pulse-item.muted', bq ? NW.marketdata.stamp(bq) : ''));
  }
  // Price, range, value, earnings and headlines for one ticker, for the side panel.
  function quoteCard(sym) {
    if (!sym) return null;
    if (!NW.marketdata.ready()) return h('p.fine', 'Listed as ' + sym + '. ', h('a', { href: '#settings/market' }, 'Connect market data'), ' for its live price.');
    const m = NW.marketdata.get(sym), q = m.quote, mt = m.metrics;
    if (!q) return h('div.qc', h('div.qc-top', h('strong', sym), h('span.muted', m.miss ? ' no price found for this symbol' : ' price loading…')));
    const range = function (lo, hi, v) { if (!lo || !hi || hi <= lo) return null; const x = Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100)); return h('div.qc-range', h('span', lo.toFixed(2)), h('i', h('b', { style: { left: x + '%' } })), h('span', hi.toFixed(2))); };
    const days = m.earnings ? U.daysSince(m.earnings) : null;
    return h('div.qc',
      h('div.qc-top', h('strong', sym), h('span.qc-price', '$' + q.c.toFixed(2)), h('span', { class: q.dp > 0 ? 'up' : q.dp < 0 ? 'down' : '' }, (q.d > 0 ? '+' : '') + (q.d || 0).toFixed(2) + ' ' + pct(q.dp))),
      h('div.fine', NW.marketdata.stamp(q)),
      h('div.qc-k', 'Today'), range(q.l, q.h, q.c),
      mt ? [h('div.qc-k', '52 weeks'), range(mt.lo52, mt.hi52, q.c)] : null,
      h('dl.kv',
        mt && mt.mcap ? [h('dt', 'Market cap'), h('dd', money(mt.mcap))] : null,
        mt && mt.ytd != null ? [h('dt', 'Year to date'), h('dd', { class: mt.ytd > 0 ? 'up' : 'down' }, pct(mt.ytd, 1))] : null,
        mt && mt.ret52 != null ? [h('dt', 'One year'), h('dd', { class: mt.ret52 > 0 ? 'up' : 'down' }, pct(mt.ret52, 1))] : null,
        m.earnings ? [h('dt', 'Earnings'), h('dd', U.fmtDate(m.earnings) + (days != null && days <= 0 ? ' · in ' + (-days) + ' day' + (days === -1 ? '' : 's') : ''))] : null),
      m.news.length ? h('div', h('div.qc-k', 'Headlines, last 7 days'), h('ul.qc-news', m.news.slice(0, 3).map(function (n) {
        return h('li', ext(n.url, n.title) || n.title, h('div.fine', [n.source, n.at ? U.ago(U.iso(new Date(n.at))) : ''].filter(Boolean).join(' · ')));
      }))) : null,
      h('p.fine', 'Live data: Finnhub. Not investment advice.'));
  }

  // Latest headlines about a box's firm, merged from every source I-Net has: the relay's news search (any firm),
  // Finnhub company news (listed firms) and the firm's own developments and updates in I-Net. Newest first.
  function headlinesFor(r) {
    const out = [], seen = new Set();
    function add(title, url, source, t, kind) {
      if (!title || !t || Date.now() - t > 30 * 864e5) return;
      const k = U.norm(title).slice(0, 48);
      if (seen.has(k)) return;
      seen.add(k); out.push({ title: U.noDash(title), url: /^https?:\/\//.test(url || '') ? url : '', source: source || '', t: t, kind: kind });
    }
    if (NW.relay.ready()) NW.relay.news(r.f ? r.f.name : r.name, r.f).forEach(function (n) { add(n.title, n.url, n.source, Date.parse(n.date), 'news'); });
    if (r.sym) (NW.marketdata.get(r.sym) || { news: [] }).news.forEach(function (n) { add(n.title, n.url, n.source, n.at, 'news'); });
    if (r.f) {
      ((r.f.rec && r.f.rec.developments) || []).forEach(function (d) { add(d.text, d.sourceUrl, d.sourceTitle || 'Your developments', Date.parse(d.date), 'dev'); });
      NW.store.updatesForFirm(r.f.key).forEach(function (u) { if (u.status !== 'dismissed') add(u.headline, u.sourceUrl, u.sourceTitle || 'I-Net', Date.parse(u.date || u.foundAt), u.origin === 'sec' ? 'sec' : 'upd'); });
    }
    return out.sort(function (a, b) { return b.t - a.t; });
  }
  // Your best two or three people at a firm: strongest relationship first, then most senior.
  const LEVEL = /\b(ceo|cfo|coo|cio|cto|cito|cdo|caio|cro|cmo|chro|cuo|cco|cso|president|chair|evp|svp|avp|vp|md|partner|principal|director|founder)\b/i;
  function levelOf(p) {
    const m = LEVEL.exec(p.title || '');
    if (m) return /^(president|chair|partner|principal|director|founder)$/i.test(m[1]) ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : m[1].toUpperCase();
    const a = NW.seniority.assess(p);
    return { 'Chief executive': 'CEO', 'C-suite': 'C-suite', 'Managing director': 'MD', 'Head of function': 'Head', 'Firm leadership': 'Leader', 'Senior director': 'Dir', 'Senior manager': 'Sr Mgr' }[a.roleLabel] || '';
  }
  function topPeople(f, n) {
    return (f.people || []).slice().sort(function (a, b) { return C.stage(b.stage).rel - C.stage(a.stage).rel || NW.seniority.assess(b).score - NW.seniority.assess(a).score; }).slice(0, n);
  }
  function shortDate(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

  function shortName(n) { return String(n).replace(/\s+(insurance\s+)?(group|cos\.?|companies|holdings)$/i, '').replace(/\s+(ltd\.?|inc\.?)$/i, '').replace(/\s+(insurance\s+)?(group|cos\.?|companies)$/i, ''); }
  function selectShare(r) {
    st.selected = r.f ? r.f.key : 'mk:' + r.name;
    renderInspector(r);
    if (stage) stage.querySelectorAll('.tm').forEach(function (el) { el.classList.remove('sel'); });
    drawShareSel();
  }
  function drawShareSel() { if (st.view === 'share') { drawShare(); openSheet(); } }
  function loadMarket() {
    NW.firmlinks.market(st.lens).then(function (m) {
      if (m && !m.rows.length) ui.toast('No published ranking found for this market.', 'crit');
    }).catch(function (e) { ui.toast(why(e), 'crit'); });
  }

  // ---- selection and inspector ----------------------------------------------------------------
  function select(id) {
    st.selected = id;
    emphasis();
    renderInspector();
    openSheet();
  }
  function openSheet() { if (inspector) inspector.classList.toggle('open', !!st.selected); }
  function clearSel() { st.selected = null; if (st.focus) { st.focus = false; rebuild(); } emphasis(); renderInspector(); openSheet(); }

  function relRow(l, key) {
    const out = l.a === key, t = C.FIRM_LINKS[l.type];
    const otherKey = out ? l.b : l.a, otherName = out ? l.bName : l.aName;
    return h('li.rel', h('div.rel-main',
      h('span.rel-verb', out ? t.label : t.inverse),
      h('button.linkish', { type: 'button', onclick: function () { if (byId(otherKey)) { select(otherKey); centerOn(otherKey); } else if (NW.firms.get(otherKey)) NW.views.firms.open(otherKey); } }, otherName),
      l.since ? h('span.muted', ' · ' + l.since) : null,
      l.detail ? h('div.fine', l.detail) : null,
      l.people ? h('div.fine', l.people.map(function (id) { const c = NW.store.contact(id); return c ? c.name : ''; }).filter(Boolean).join(', ')) : null),
      h('div.rel-ev', evBadge(l.status), ext(l.url, 'Source') || (l.source ? h('span.muted', l.source) : null),
        l.origin === 'you' ? h('button.iconbtn', { type: 'button', 'aria-label': 'Remove', onclick: function () { NW.firmlinks.removeLink(l.owner, l.linkId); } }, ui.icon('x', 12)) : null));
  }
  function relList(key) {
    const ls = NW.landscape.linksOf(key);
    if (!ls.length) return h('p.muted', 'No relationships yet. Map them, or add one you know.');
    return C.LINK_GROUPS.map(function (g) {
      const mine = ls.filter(function (l) { return l.group === g[0]; });
      return mine.length ? h('div.rel-group', h('h4', g[1], ' ', h('span.count', String(mine.length))), h('ul.rel-list', mine.map(function (l) { return relRow(l, key); }))) : null;
    });
  }
  function linesChips(f) {
    const ls = NW.landscape.lines(f);
    return h('div.row.wrap.chips', Object.keys(C.LINES).map(function (k) {
      const on = ls.indexOf(k) >= 0;
      return h('button.chip.chip-line', { type: 'button', class: on ? 'on' : '', title: 'Lines of business: tap to change', 'aria-pressed': String(on),
        onclick: function () { const next = on ? ls.filter(function (x) { return x !== k; }) : ls.concat([k]); NW.firmlinks.setLines(f.key, next); } }, C.LINES[k]);
    }));
  }
  function mapButton(f) {
    const busy = NW.firmlinks.running(f.key), at = f.rec && f.rec.linksAt;
    return ui.btn(busy ? 'Mapping…' : at ? 'Map again' : 'Map relationships', function () {
      NW.firmlinks.map(f.key).catch(function (e) { ui.toast(f.name + ': ' + why(e), 'crit'); });
    }, { small: true, icon: 'link', disabled: busy, title: (at ? 'Last mapped ' + U.fmtDate(at) + '. ' : '') + 'About 6 web searches on your Claude key' });
  }

  function renderInspector(shareRow) {
    if (!inspector) return;
    NW.clear(inspector);
    inspector.appendChild(h('button.iconbtn.sheet-x', { type: 'button', 'aria-label': 'Close', onclick: clearSel }, ui.icon('x')));
    const key = st.selected;
    const f = key && key.indexOf('mk:') !== 0 ? NW.firms.get(key) : null;
    const n = key ? byId(key) : null;
    // A selection left over from another lens or view that is not on screen now: show the overview instead.
    if (key && !(st.view === 'share' && key.indexOf('mk:') === 0) && !byId(key) && !(st.view === 'share' && NW.firms.get(key))) { st.selected = null; openSheet(); overview(); return; }
    if (!key) { overview(); return; }
    if (!shareRow && st.view === 'share') shareRow = (NW.landscape.shareRows(st.lens).rows || []).find(function (r) { return 'mk:' + r.name === key || r.key === key; });
    if (!f) {
      // A firm you do not track: from the market ranking or the far side of a relationship.
      const name = n ? n.name : key.replace(/^mk:/, ''), seg = n ? n.segment : 'carrier';
      inspector.appendChild(h('div.insp-head', h('div', h('h3', name), h('div.muted', 'Not tracked in I-Net'))));
      if (shareRow && shareRow.share) inspector.appendChild(h('dl.kv', h('dt', 'Market share'), h('dd', shareRow.share + '%' + (shareRow.rank ? ', #' + shareRow.rank : '')), shareRow.value ? [h('dt', 'Size'), h('dd', money(shareRow.value))] : null));
      if (shareRow && shareRow.sym) inspector.appendChild(quoteCard(shareRow.sym));
      inspector.appendChild(h('div.row.wrap', ui.btn('Track this firm', function () {
        NW.firmlinks.track(name, seg).then(function (k) { ui.toast('Now tracking ' + name); st.selected = k; NW.views.firms.open(k); });
      }, { small: true, kind: 'primary', icon: 'plus' })));
      if (n) inspector.appendChild(h('div', h('h4.insp-h', 'Relationships'), relList(n.key)));
      inspector.appendChild(h('p.fine', 'Tracking it gives it a firm page, where you can confirm its identity, build its profile and map its own relationships.'));
      return;
    }
    const cov = NW.firms.coverage(f), open = f.opps.filter(NW.opps.isOpen), mk = NW.landscape.market(st.lens);
    const node = n || NW.landscape.build({ lens: st.lens, layers: new Set(Object.keys(C.LAYERS)), ghosts: false, groups: null, minEvidence: 0 }).nodes.find(function (x) { return x.key === f.key; }) || {};
    const pf = (f.rec && f.rec.profile && f.rec.profile.facts) || {};
    inspector.appendChild(h('div.insp-head', h('div', h('h3', f.name),
      h('div.row.wrap', ui.segChip(f.segment), NW.firmid.confirmed(f) ? h('span.chip.chip-idok', '✓ Confirmed') : h('span.chip.chip-quiet', 'Identity not confirmed')))));
    if (f.segment === 'carrier') inspector.appendChild(linesChips(f));
    inspector.appendChild(h('dl.kv',
      node.share ? [h('dt', 'Market share'), h('dd', (node.share.share ? node.share.share + '%' : money(node.share.value)) + (node.share.rank ? ', #' + node.share.rank : '') + (mk ? ' ' : ''), mk ? evBadge(mk.status) : null)] : null,
      pf.revenue && pf.revenue.value ? [h('dt', 'Revenue'), h('dd', pf.revenue.value + ' ', evBadge(pf.revenue.status))] : null,
      pf.employees && pf.employees.value ? [h('dt', 'Employees'), h('dd', pf.employees.value + ' ', evBadge(pf.employees.status))] : null,
      pf.ownership && pf.ownership.value ? [h('dt', 'Ownership'), h('dd', pf.ownership.value)] : null,
      h('dt', 'You'), h('dd', f.people.length ? U.plural(f.people.length, 'contact') + ', ' + cov.real + ' real' : 'No one yet', open.length ? ' · ' + U.plural(open.length, 'open opportunity', 'open opportunities') : '')));
    const fsym = NW.marketdata.tickerOf(f) || (shareRow && shareRow.sym) || '';
    if (fsym) inspector.appendChild(quoteCard(fsym));
    inspector.appendChild(h('div.row.wrap',
      ui.btn('Open firm page', function () { NW.views.firms.open(f.key); }, { small: true, kind: 'primary' }),
      st.view === 'net' ? ui.btn(st.focus ? 'Show all' : 'Focus', function () { st.focus = !st.focus; rebuild(); renderInspector(); }, { small: true, icon: 'target' }) : null,
      mapButton(f),
      ui.btn('Add', function () { addRelationship(f); }, { small: true, icon: 'plus', title: 'Add a relationship you know' })));
    inspector.appendChild(h('div', h('h4.insp-h', 'Relationships'), relList(f.key)));
  }

  function overview() {
    const l = lens(), g = graph || NW.landscape.build({ lens: st.lens, layers: layers(), ghosts: st.ghosts, groups: st.groups, minEvidence: st.minEv });
    const tracked = g.nodes.filter(function (n) { return n.tracked; });
    // Firms waiting for you to pick which company they are cannot be mapped; list them instead of retrying.
    const waiting = tracked.filter(function (n) { return NW.firmid.status(n.f) === 'candidates'; });
    const unmapped = tracked.filter(function (n) { return !(n.f.rec && n.f.rec.linksAt) && NW.firmid.status(n.f) !== 'candidates'; });
    const byEv = {};
    g.links.forEach(function (x) { byEv[x.status] = (byEv[x.status] || 0) + 1; });
    const run = NW.firmlinks.state;
    inspector.appendChild(h('h3', l.label));
    inspector.appendChild(h('p.fine', LENS_NOTES[l.id]));
    if (run.active) {
      inspector.appendChild(h('div.ls-run', h('div', (run.kind === 'profile' ? 'Building the profile of ' : 'Mapping ') + (run.current || '…') + ' (' + run.done + ' of ' + run.total + ')'),
        h('div.bar', h('i', { style: { width: Math.round(run.done / Math.max(1, run.total) * 100) + '%' } })), ui.btn('Stop', function () { NW.firmlinks.stop(); }, { small: true })));
    }
    if (!run.active && run.last) inspector.appendChild(report(run.last));
    if (!run.active && waiting.length) {
      inspector.appendChild(h('div.ls-run.ls-wait', h('div', h('strong', U.plural(waiting.length, 'firm') + ' need you first.'), ' I-Net could not tell for certain which company each one is, so it will not map them. Open each and pick the right one:'),
        h('ul.plain', waiting.map(function (n) { return h('li', h('button.linkish', { type: 'button', onclick: function () { NW.views.firms.open(n.key); } }, n.name)); }))));
    }
    if (!run.active && unmapped.length) {
      inspector.appendChild(h('div.ls-run', h('div', U.plural(unmapped.length, 'firm') + ' in this view not mapped yet.'),
        ui.btn('Map ' + (unmapped.length > 1 ? 'all ' + unmapped.length : 'it'), function () {
          ui.confirm({ title: 'Map ' + U.plural(unmapped.length, 'firm') + '?', text: 'Claude researches each firm\'s relationships one at a time, about 6 web searches each (roughly $0.10 to $0.20 a firm on your key). Firms not yet confirmed are identified first; any still in doubt are skipped. You can stop at any point.', ok: 'Start mapping' })
            .then(function (ok) { if (ok) NW.firmlinks.many(unmapped.map(function (n) { return n.key; })); });
        }, { small: true, kind: 'primary', icon: 'link' })));
    }
    inspector.appendChild(h('p.fine', U.plural(tracked.length, 'firm') + ' you track, ' + U.plural(g.nodes.length - tracked.length, 'market firm') + ', ' + U.plural(g.links.length, 'relationship') + '.'));
    inspector.appendChild(h('div.ev-stats', Object.keys(C.LINK_EVIDENCE).filter(function (k) { return byEv[k]; }).map(function (k) { return h('span', evBadge(k), ' ' + byEv[k]); })));
    inspector.appendChild(legend());
  }
  function report(r) {
    const line = function (list, label, cls) {
      return list.length ? h('div', { class: cls || '' }, h('strong', label + ' (' + list.length + '): '),
        list.map(function (x, i) { return [i ? ', ' : '', h('button.linkish', { type: 'button', onclick: function () { NW.views.firms.open(x.key); } }, x.name), x.why ? ' (' + x.why + ')' : '', x.n != null ? ' (' + x.n + ')' : '']; })) : null;
    };
    return h('div.ls-run.ls-report', h('div.row', h('strong', 'Last ' + (r.kind === 'profile' ? 'profile' : 'mapping') + ' run, ' + U.fmtDate(r.at)), h('span.spacer'),
      h('button.iconbtn', { type: 'button', 'aria-label': 'Dismiss', onclick: function () { NW.firmlinks.state.last = null; renderInspector(); } }, ui.icon('x', 12))),
      line(r.done, r.kind === 'profile' ? 'Built' : 'Mapped'), line(r.confirm, 'Need you to confirm which company', 'warn'), line(r.failed, 'Failed', 'crit'), line(r.notRun, 'Not run'));
  }
  function legend() {
    return h('div.ls-legend',
      h('h4.insp-h', 'Reading it'),
      h('ul.legend',
        h('li', h('span.lg.lg-size'), 'Bigger circle, bigger firm (switch the measure under Size)'),
        h('li', h('span.lg.lg-known'), 'Ring: you know people there; thicker, more real relationships'),
        h('li', h('span.lg.lg-flag'), 'Pink dot: an open opportunity'),
        h('li', h('span.lg.lg-ghost'), 'Hollow, dashed: a firm you do not track yet'),
        NW.marketdata.ready() ? h('li', h('span.lg.lg-move'), 'Green or red halo: today\'s stock move (listed firms)') : null,
        h('li', h('span.lg.lg-dash'), 'Dashed line: estimated, not stated by a source')),
      h('div.ls-key', C.LINK_GROUPS.map(function (g) { return h('span', h('i.kl', { class: 'kl-' + g[0] }), g[1]); })),
      h('p.fine', 'Every relationship shows its evidence: Verified means an official source (a filing, a registry, or an announcement by one of the firms); Reported means credible press; Estimated means inferred. Lines from your data come from your contacts\' careers.'));
  }

  function addRelationship(f) {
    const m = ui.modal({ title: 'Add a relationship: ' + f.name });
    const types = Object.keys(C.FIRM_LINKS).filter(function (k) { return k !== 'talent'; });
    const dir = ui.select([['out', f.name + ' → the other firm'], ['in', 'The other firm → ' + f.name]], 'out');
    const type = ui.select(types.map(function (k) { return [k, C.FIRM_LINKS[k].label]; }), 'serves');
    const listId = 'ls-firms-' + Date.now();
    const other = ui.input('', { placeholder: 'Firm name', list: listId });
    const dl = h('datalist', { id: listId }, NW.firms.list().map(function (x) { return h('option', { value: x.name }); }));
    const detail = ui.input('', { placeholder: 'What, in a few words' }), since = ui.input('', { placeholder: 'YYYY' }), link = ui.input('', { type: 'url', placeholder: 'Source link (optional)' });
    m.body.appendChild(h('div.form', ui.field('Relationship', type), ui.field('Direction', dir, 'Reads as a sentence: from, relationship, to.'), ui.field('Other firm', other), dl,
      h('div.grid2', ui.field('Detail', detail), ui.field('Since', since)), ui.field('Source', link)));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn('Add', function () {
      const o = other.value.trim();
      if (!o) return;
      const out = dir.value === 'out';
      NW.firmlinks.addLink(f.key, { from: out ? f.name : o, to: out ? o : f.name, type: type.value, detail: detail.value.trim(), since: since.value.trim(), url: link.value.trim(), source: 'You', fromSeg: out ? f.segment : '', toSeg: out ? '' : f.segment });
      m.close();
    }, { kind: 'primary' }));
  }

  // ---- toolbar ------------------------------------------------------------------------------
  function toolbar() {
    const l = lens();
    const lensSel = ui.select(C.LENSES.map(function (x) { return [x.id, x.label]; }), st.lens, { 'aria-label': 'Lens', class: 'ls-lens-select' });
    lensSel.addEventListener('change', function () { go(lensSel.value); });
    const tabs = h('div.ls-lenses', { role: 'tablist', 'aria-label': 'Lens' }, C.LENSES.map(function (x) {
      return h('button.ls-lens', { type: 'button', role: 'tab', class: x.id === st.lens ? 'on' : '', 'aria-selected': String(x.id === st.lens), onclick: function () { if (x.id !== st.lens) go(x.id); } }, x.label);
    }));
    const views = h('div.seg-switch', [['net', 'Network'], ['share', 'Market share']].map(function (v) {
      return h('button', { type: 'button', class: v[0] === st.view ? 'on' : '', 'aria-pressed': String(v[0] === st.view), onclick: function () { if (v[0] !== st.view) go(null, v[0]); } }, v[1]);
    }));
    const search = ui.input(st.q, { type: 'search', placeholder: 'Find a firm', 'aria-label': 'Find a firm' });
    search.addEventListener('input', function () { st.q = search.value; emphasis(); });
    search.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      const q = st.q.trim().toLowerCase(), n = q && nodes.find(function (x) { return x.name.toLowerCase().indexOf(q) >= 0; });
      if (n) { search.blur(); select(n.id); centerOn(n.id); }
    });
    const layerChips = h('div.ls-chips', h('span.ls-k', 'Rings'), l.layers.map(function (k) {
      const on = layers().has(k);
      return h('button.seg-toggle', { type: 'button', class: on ? '' : 'off', 'aria-pressed': String(on), onclick: function () { if (on) layers().delete(k); else layers().add(k); refresh(); } }, h('i.lyr', { class: 'lyr-' + k }), layerLabel(k));
    }), (function () {
      const on = st.ghosts;
      return h('button.seg-toggle', { type: 'button', class: on ? '' : 'off', 'aria-pressed': String(on), title: 'Firms that appear only as the other side of a relationship', onclick: function () { st.ghosts = !st.ghosts; refresh(); } }, h('i.lyr.lyr-ghost'), 'Firms you don\'t track');
    })());
    const groupChips = h('div.ls-chips', h('span.ls-k', 'Lines'), C.LINK_GROUPS.map(function (g) {
      const on = st.groups.has(g[0]);
      return h('button.seg-toggle', { type: 'button', class: on ? '' : 'off', 'aria-pressed': String(on), onclick: function () { if (on) st.groups.delete(g[0]); else st.groups.add(g[0]); refresh(); } }, h('i.kl', { class: 'kl-' + g[0] }), g[1]);
    }));
    const evSel = ui.select([[0, 'Any evidence'], [2, 'Reported or better'], [3, 'Verified and yours only']], st.minEv, { 'aria-label': 'Evidence' });
    evSel.addEventListener('change', function () { st.minEv = Number(evSel.value); refresh(); });
    const colorSel = ui.select([['rel', 'Colour: your relationship'], ['day', 'Colour: today\'s move'], ['year', 'Colour: one-year move'], ['coverage', 'Colour: your coverage']], st.color, { 'aria-label': 'Colour by' });
    colorSel.addEventListener('change', function () { st.color = colorSel.value; if (st.view === 'share') drawShare(); });
    const sizeSel = ui.select([['scale', 'Size: scale'], ['share', 'Size: market share'], ['revenue', 'Size: revenue'], ['employees', 'Size: employees'], ['you', 'Size: your contacts']], st.size, { 'aria-label': 'Size by' });
    sizeSel.addEventListener('change', function () { st.size = sizeSel.value; if (svg) draw(); });
    bar = h('div.ls-bar',
      h('div.ls-row', tabs, lensSel, views),
      h('div.ls-row.toolbar', h('div.search', ui.icon('search'), search),
        h('button.btn.btn-sm.ls-more', { type: 'button', onclick: function () { bar.classList.toggle('open'); } }, 'Filters'),
        h('button.btn.btn-sm.ls-keybtn', { type: 'button', onclick: function () { const m = ui.modal({ title: 'Reading the landscape' }); m.body.appendChild(legend()); m.foot.appendChild(ui.btn('Done', function () { m.close(); }, { kind: 'primary' })); } }, 'Key'),
        h('div.ls-selects', st.view === 'net' ? sizeSel : colorSel, evSel)),
      st.view === 'net' ? h('div.ls-filters', layerChips, groupChips) : null);
    return bar;
  }

  function refresh() {
    if (!root) return;
    const old = bar;
    const nb = toolbar();
    if (old && old.parentNode) { if (old.classList.contains('open')) nb.classList.add('open'); old.parentNode.replaceChild(nb, old); }
    if (st.view === 'net') rebuild(); else drawShare();
    renderInspector();
  }

  // ---- mount --------------------------------------------------------------------------------
  function size() {
    if (!stage || !svg) return;
    const w = Math.max(320, stage.clientWidth), ht = Math.max(320, stage.clientHeight);
    svg.attr('viewBox', [-w / 2, -ht / 2, w, ht].join(' '));
  }
  function mount(r) {
    root = r;
    const d3 = window.d3;
    const c = NW.nav.current();
    if (c.sub[0] && C.LENSES.some(function (x) { return x.id === c.sub[0]; })) st.lens = c.sub[0];
    if (c.sub[1] === 'share' || c.sub[1] === 'net') st.view = c.sub[1];
    root.appendChild(h('div.page-head', h('div', h('p.eyebrow', 'Who works with whom'), h('h1', 'Landscape')),
      h('div.row', ui.btn('Firms list', function () { NW.nav.go('firms'); }, { icon: 'firms' }))));
    if (!d3) { root.appendChild(ui.empty('The landscape could not load', 'The drawing library did not arrive. Reload the page to try again.')); return; }
    root.appendChild(toolbar());
    stage = h('div.map-stage.ls-stage', { class: st.view === 'share' ? 'ls-share' : '' });
    inspector = h('aside.map-inspect.ls-inspect');
    root.appendChild(h('div.map-wrap.ls-wrap', stage, inspector));
    offs = ['landscape', 'store', 'firmid', 'firmprofile'].map(function (evt) { return NW.on(evt, U.debounce(function () { if (root) refresh(); }, 150)); });
    offs.push(NW.on('relay', U.debounce(function () { if (root && st.view === 'share' && sharePaint) sharePaint(); }, 300)));
    if (NW.relay.ready()) NW.relay.leadership().catch(function () {});
    offs.push(NW.on('market', function () { if (!root) return; if (st.view === 'share' && sharePaint) sharePaint(); if (st.view === 'net') paintMoves(); const sel = inspector && inspector.querySelector('.qc'); if (sel) renderInspector(); }));
    if (st.view === 'share') {
      if (window.ResizeObserver) { ro = new ResizeObserver(U.debounce(function () { if (root && st.view === 'share') drawShare(); }, 120)); ro.observe(stage); }
      setTimeout(function () { if (root) { drawShare(); renderInspector(); openSheet(); } }, 0);
      return;
    }
    svg = d3.select(stage).append('svg').attr('class', 'map-svg ls-svg').attr('role', 'img').attr('aria-label', 'Relationships between firms');
    svg.append('defs').append('marker').attr('id', 'ls-arrow').attr('viewBox', '0 0 10 10').attr('refX', 9).attr('refY', 5).attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto-start-reverse')
      .append('path').attr('d', 'M0 0L10 5L0 10z').attr('fill', 'context-stroke');
    gZoom = svg.append('g');
    gRings = gZoom.append('g').attr('class', 'rings');
    gLinks = gZoom.append('g').attr('class', 'links');
    gNodes = gZoom.append('g').attr('class', 'nodes');
    zoom = d3.zoom().scaleExtent([0.25, 3]).clickDistance(8).on('zoom', function (e) { if (gZoom) gZoom.attr('transform', e.transform); });
    svg.call(zoom).on('dblclick.zoom', null);
    svg.on('click', function () { clearSel(); });
    sim = d3.forceSimulation()
      .force('link', d3.forceLink().id(function (d) { return d.id; }).distance(120).strength(0))
      .force('charge', d3.forceManyBody().strength(-30).distanceMax(120))
      .on('tick', tick);
    size();

    if (window.ResizeObserver) { ro = new ResizeObserver(size); ro.observe(stage); }
    nodes = [];
    rebuild(); fit(false); renderInspector(); openSheet();
    stage.appendChild(h('div.ls-zoom', h('button.btn.btn-sm', { type: 'button', title: 'Fit everything in view', onclick: function () { fit(true); } }, 'Fit'),
      h('button.btn.btn-sm', { type: 'button', title: 'Put every firm back in its ring', onclick: function () { nodes.forEach(function (n) { n.fx = null; n.fy = null; n.pinned = false; }); sim.alpha(0.6).restart(); fit(true); } }, 'Tidy')));
    if (st.selected && byId(st.selected)) setTimeout(function () { centerOn(st.selected); }, 400);
  }
  function unmount() {
    if (sim) sim.stop();
    if (svg) svg.interrupt();
    if (ro) { ro.disconnect(); ro = null; }
    offs.forEach(function (off) { off(); }); offs = [];
    NW.marketdata.unwatch('landscape'); NW.marketdata.unwatch('landscape-net'); sharePaint = null; pulseEl = null;
    nodes.forEach(function (n) { st.pos.set(st.lens + '|' + n.id, { x: n.x, y: n.y, fx: n.fx, fy: n.fy, pinned: n.pinned }); });
    root = stage = inspector = svg = gZoom = gRings = gLinks = gNodes = zoom = sim = nodeSel = linkSel = bar = null;
    nodes = []; links = []; graph = null;
  }

  // The lens a firm most naturally belongs to.
  function lensFor(f) {
    const ls = NW.landscape.lines(f);
    if (f.segment === 'carrier') return ls.indexOf('re') >= 0 && ls.length === 1 ? 're' : ls.indexOf('life') >= 0 && ls.indexOf('pc') < 0 ? 'life' : 'pc';
    return { broker: 'dist', mga: 'dist', insurtech: 'tech', consulting: 'advisory', recruiter: 'advisory', investor: 'advisory' }[f.segment] || 'all';
  }

  NW.views.landscape = {
    title: 'Landscape', mount: mount, unmount: unmount, update: function () { if (root) refresh(); },
    // From a firm page: open the landscape on that firm.
    show: function (key) { const f = NW.firms.get(key); st.selected = key; st.focus = false; NW.nav.go('landscape/' + (f ? lensFor(f) : st.lens) + '/net'); },
    lensFor: lensFor, state: st
  };
})(window.NW);
