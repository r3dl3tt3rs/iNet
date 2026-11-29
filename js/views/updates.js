/* Updates: what Claude found on the web, waiting for you to accept or dismiss.
   Scans run live from this device through your Claude API key. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  let root = null;

  const FIELD_LABEL = { title: 'Title', company: 'Company', location: 'Location', segment: 'Segment', orgScale: 'Organization scale', email: 'Email', linkedin: 'LinkedIn' };

  function card(u, compact) {
    const c = NW.store.contact(u.contactId);
    const ch = u.changes || {};
    const diffs = Object.keys(FIELD_LABEL).filter(function (k) { return ch[k] != null && ch[k] !== '' && c && String(ch[k]) !== String(c[k] || ''); });
    const extra = [];
    if (Array.isArray(ch.careerAdd) && ch.careerAdd.length) extra.push('Adds ' + U.plural(ch.careerAdd.length, 'career entry', 'career entries'));
    if (Array.isArray(ch.educationAdd) && ch.educationAdd.length) extra.push('Adds education');
    if (ch.backgroundAppend) extra.push('Adds to background');
    return h('article.u-card',
      !compact && u.firmKey ? h('div.u-who', h('span.act-type', 'Firm'), h('button.linkish', { type: 'button', onclick: function () { NW.views.firms.open(u.firmKey); } }, (NW.firms.get(u.firmKey) || { name: u.firmKey }).name)) : null,
      !compact && c ? h('div.u-who', ui.avatar(c, 30), h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(c.id); } }, c.name), h('span.muted', ui.personLine(c))) : null,
      h('h4', u.headline),
      u.detail ? h('p', u.detail) : null,
      u.nextStep ? h('p.u-next', h('strong', 'Suggested next step: '), u.nextStep) : null,
      diffs.length ? h('ul.diff', diffs.map(function (k) {
        return h('li', h('span.k', FIELD_LABEL[k]), h('span.was', String(c[k] || 'blank')), h('span.arrow', '→'), h('span.now', String(ch[k])));
      })) : null,
      extra.length ? h('p.muted', extra.join(' · ')) : null,
      h('div.u-foot',
        h('span.muted', [u.date ? U.fmtDate(u.date) : '', u.origin === 'pasted' ? 'from pasted text' : /^gmail/.test(u.origin || '') ? 'from Gmail' : 'found ' + U.fmtDate(u.foundAt)].filter(Boolean).join(' · ')),
        /^https?:\/\//.test(u.sourceUrl || '') ? h('a', { href: u.sourceUrl, target: '_blank', rel: 'noopener' }, u.sourceTitle || 'Source') : null,
        h('span.spacer'),
        ui.btn('Dismiss', function () { NW.logging.dismissUpdate(u); }, { small: true }),
        ui.btn(u.firmKey ? 'Add to firm' : u.origin === 'gmail_email' ? 'Save address' : diffs.length || extra.length ? 'Accept and update' : 'Add to timeline', function () { NW.logging.acceptUpdate(u); }, { small: true, kind: 'primary' })));
  }

  function gmailButton() {
    if (!NW.gmail || !NW.gmail.config().on) return null;
    const g = NW.gmail.state;
    if (!NW.gmail.usable()) return ui.btn('Connect Gmail', function () { location.hash = '#settings/gmail'; }, { icon: 'mail' });
    return ui.btn(g.running ? 'Checking Gmail…' : 'Check Gmail', function () {
      NW.gmail.run({ manual: true }).then(function (r) { if (r) ui.toast(r.error ? r.error : gmailSummary(r), r.error ? 'crit' : ''); }).catch(function (e) { ui.toast(e.message || 'Gmail check failed.', 'crit'); });
    }, { icon: 'mail', disabled: g.running });
  }
  function gmailSummary(r) {
    const bits = [U.plural(r.logged, 'email') + ' logged'];
    if (r.found) bits.push(U.plural(r.found, 'address', 'addresses') + ' found');
    if (r.summaries) bits.push(U.plural(r.summaries, 'summary', 'summaries') + ' to review');
    return 'Gmail: ' + bits.join(', ') + '.';
  }

  async function startScan(label, ids) {
    if (!NW.ai.ready()) { ui.toast('Add your Claude API key in Settings to scan the web.', 'crit'); location.hash = '#settings/claude'; return; }
    const per = NW.device.get().maxSearches || 3;
    const ok = await ui.confirm({ title: 'Scan ' + label + '?',
      text: 'Claude will search the web for ' + U.plural(ids.length, 'contact') + ', one at a time, using up to ' + per + ' searches each (at most ' + (ids.length * per) + ' searches). This is billed to your Claude API key. You can stop at any point.', ok: 'Start scan' });
    if (ok) NW.scan.many(ids);
  }

  function render() {
    if (!root) return;
    NW.clear(root);
    const pending = NW.store.pendingUpdates().sort(function (a, b) { return (b.foundAt || '').localeCompare(a.foundAt || ''); });
    const done = NW.store.updates().filter(function (u) { return u.status !== 'pending'; }).sort(function (a, b) { return (b.decidedAt || '').localeCompare(a.decidedAt || ''); }).slice(0, 12);
    const contacts = NW.store.contacts();
    const priority = contacts.filter(function (c) { return (c.tier || 'B') !== 'C'; });
    const stale = contacts.slice().sort(function (a, b) { return (a.lastChecked || '').localeCompare(b.lastChecked || ''); });
    const run = NW.scan.state;

    root.appendChild(h('div.page-head',
      h('div', h('p.eyebrow', 'Web scans and Gmail'), h('h1', 'Updates')),
      h('div.row.wrap',
        gmailButton(),
        ui.btn('Add intel from text', function () { NW.logging.openIntel(); }),
        ui.btn('Scan tiers A and B', function () { startScan('your priority contacts', priority.map(function (c) { return c.id; })); }, { icon: 'updates', disabled: run.active || !priority.length }),
        ui.btn('Scan everyone', function () { startScan('everyone', stale.map(function (c) { return c.id; })); }, { kind: 'primary', icon: 'updates', disabled: run.active || !contacts.length }))));

    const pros = NW.store.pendingProspects().length;
    if (pros || (NW.radar && NW.radar.config().on)) root.appendChild(h('button.p-callout', { type: 'button', onclick: function () { NW.go('prospects'); } },
      ui.icon('target', 18), h('span', h('strong', pros ? U.plural(pros, 'prospect') + ' from the radar waiting' : 'Radar prospects'), h('span.muted', pros ? ' Review them in Prospects.' : ' All caught up.')), h('span.p-go', 'Open')));

    if (run.active) {
      root.appendChild(h('div.scan-bar', h('div', h('strong', 'Scanning ' + (run.current || '…')), h('span.muted', ' ' + run.done + ' of ' + run.total + ' done · ' + U.plural(run.found, 'update') + ' so far')),
        h('div.scan-track', h('span', { style: { width: Math.round(100 * run.done / Math.max(1, run.total)) + '%' } })),
        ui.btn('Stop', function () { NW.scan.stop(); }, { small: true })));
    }

    root.appendChild(h('div.two-col',
      h('div',
        ui.section('Waiting for your decision', h('span.count', String(pending.length)),
          pending.length ? pending.map(function (u) { return card(u, false); })
            : h('p.muted', 'Nothing to review. Accepted updates are written into the contact and logged on their timeline.')),
        done.length ? ui.section('Recently decided', null, h('ul.plain.decided', done.map(function (u) {
          const c = NW.store.contact(u.contactId);
          return h('li', h('span.chip', { class: u.status === 'accepted' ? 'chip-good' : 'chip-quiet' }, u.status === 'accepted' ? 'Accepted' : 'Dismissed'),
            h('span', (c ? c.name + ': ' : u.firmKey ? (NW.firms.get(u.firmKey) || { name: u.firmKey }).name + ': ' : '') + u.headline));
        }))) : null),
      h('aside.side',
        ui.section('Least recently checked', null,
          stale.length ? h('ul.plain', stale.slice(0, 8).map(function (c) {
            return h('li', h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(c.id); } }, c.name),
              h('span.muted', c.lastChecked ? U.ago(c.lastChecked) : 'never'),
              ui.btn('Scan', function (e) { const b = e.currentTarget; b.disabled = true; NW.scan.contact(c.id).catch(function () {}).then(function () { b.disabled = false; }); }, { small: true, disabled: run.active }));
          })) : h('p.muted', 'No contacts yet.')),
        ui.section('How scans work', null,
          h('p.fine', NW.ai.ready()
            ? 'Claude searches the web through your API key and proposes changes with sources. Nothing changes on a contact until you accept it.'
            : 'Scans need your Claude API key. Add it in Settings.'),
          h('p.fine', 'Check a single person from their profile, or run a batch here.')))));
  }

  NW.on('scan', function () { render(); });
  NW.on('gmail', function () { render(); });
  NW.views.updates = { title: 'Updates', mount: function (r) { root = r; render(); }, update: render, unmount: function () { root = null; }, card: card, gmailSummary: gmailSummary };
})(window.NW);
