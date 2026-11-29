/* This week: who to contact now, and why. Built from relationship health, pending news and next steps. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  NW.views = NW.views || {};
  let root = null;

  function primaryAction(row) {
    const c = row.contact, kind = row.reasons[0].kind;
    if (kind === 'news') return ui.btn('Review update', function () { NW.detail.open(c.id); }, { kind: 'primary', small: true });
    if (kind === 'next') return ui.btn('Log it', function () { NW.logging.openLog(c.id); }, { kind: 'primary', small: true, icon: 'clock' });
    if (kind === 'owe') return ui.btn('Log a favor', function () { NW.logging.openLog(c.id, { type: 'favor_given' }); }, { kind: 'primary', small: true });
    if (kind === 'start' || kind === 'decide') return ui.btn('Draft intro', function () { NW.drafts.intro(c.id); }, { kind: 'primary', small: true, icon: 'mail' });
    return ui.btn('Draft check-in', function () { NW.drafts.checkin(c.id); }, { kind: 'primary', small: true, icon: 'mail' });
  }

  function card(row) {
    const c = row.contact;
    return h('article.q-card',
      ui.avatar(c, 40),
      h('div.q-main',
        h('div.q-top', h('button.linkish.q-name', { type: 'button', onclick: function () { NW.detail.open(c.id); } }, c.name), ui.tierChip(c.tier), ui.stageChip(c.stage)),
        h('div.q-role', ui.personLine(c)),
        h('ul.reasons', row.reasons.map(function (r) { return h('li', { class: 'reason reason-' + r.kind }, r.label); }))),
      h('div.q-side', ui.seniority(row.seniority),
        h('div.row', primaryAction(row),
          ui.btn('Snooze', function () { NW.store.patchContact(c.id, { snoozeUntil: U.addDays(U.today(), 7) }); ui.toast(c.name + ' snoozed for a week'); }, { small: true, title: 'Hide for 7 days' }))));
  }

  function render() {
    if (!root) return;
    NW.clear(root);
    const contacts = NW.store.contacts();
    const q = NW.health.queue();
    const pending = NW.store.pendingUpdates().length;
    const waiting = q.filter(function (r) { return r.reasons.some(function (x) { return x.kind === 'nudge'; }); }).length;
    const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    root.appendChild(h('div.page-head',
      h('div', h('p.eyebrow', 'Week of ' + U.fmtDate(U.iso(monday))), h('h1', 'This week')),
      h('div.row', ui.btn('Log an interaction', function () { NW.logging.openLog(); }, { icon: 'clock' }), ui.btn('Add contact', function () { NW.forms.openContact(); }, { kind: 'primary', icon: 'plus' }))));

    if (!contacts.length) {
      root.appendChild(ui.empty('Your network is empty on this device',
        'Restore a backup, bring in your spreadsheet, or add your first contact. If your data already lives in Google Drive, connect it in Settings and it will appear here.',
        [ui.btn('Open Settings', function () { location.hash = '#settings/data'; }), ui.btn('Import spreadsheet', function () { NW.forms.openImport(); }),
         ui.btn('Add contact', function () { NW.forms.openContact(); }, { kind: 'primary', icon: 'plus' })]));
      return;
    }
    const prospects = NW.store.pendingProspects().length;
    if (prospects) root.appendChild(h('button.p-callout', { type: 'button', onclick: function () { NW.go('prospects'); } },
      ui.icon('target', 18), h('span', h('strong', U.plural(prospects, 'new prospect') + ' from the radar'), h('span.muted', ' Add the ones worth knowing, dismiss the rest.')), h('span.p-go', 'Review')));
    root.appendChild(h('p.lede', q.length
      ? U.plural(q.length, 'person', 'people') + ' to act on. ' + (pending ? U.plural(pending, 'update') + ' to review. ' : '') + (waiting ? waiting + ' waiting on a reply.' : '')
      : 'Nothing needs you this week. Every relationship is inside its rhythm.'));

    const acts = NW.store.activities().sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''); }).slice(0, 7);
    const ledger = contacts.map(function (c) { return { c: c, f: NW.health.forContact(c).favor }; }).filter(function (x) { return x.f !== 0; });
    const snoozed = contacts.filter(function (c) { return c.snoozeUntil && c.snoozeUntil > U.today(); });

    root.appendChild(h('div.two-col',
      h('div.q-list', q.slice(0, 25).map(card), q.length > 25 ? h('p.muted', (q.length - 25) + ' more below the fold. Work the top first.') : null),
      h('aside.side',
        NW.opps.active().length ? ui.section('Live opportunities', h('button.linkish.more', { type: 'button', onclick: function () { NW.go('opps'); } }, 'All'), h('ul.plain.opp-mini', NW.opps.active().slice(0, 6).map(function (o) {
          const late = o.nextStep && o.nextStep.date && U.daysSince(o.nextStep.date) > 0;
          return h('li', h('div', h('button.linkish', { type: 'button', onclick: function () { NW.views.opps.open(o.id); } }, o.company),
            h('div.p-role', { class: late ? 'neg' : '' }, o.nextStep && o.nextStep.text ? (late ? 'Overdue: ' : 'Next: ') + o.nextStep.text : 'No next step set')),
            h('span.chip.chip-ostage', { class: 'ostage-' + o.stage }, C.oppStage(o.stage).label));
        }))) : null,
        ui.section('Give and take', null, ledger.length ? h('ul.plain', ledger.map(function (x) {
          return h('li', h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(x.c.id); } }, x.c.name),
            h('span', { class: x.f < 0 ? 'neg' : 'pos' }, x.f < 0 ? 'you owe ' + (-x.f) : 'owes you ' + x.f));
        })) : h('p.muted', 'Log favors in either direction and the balance shows here, so you know when it is your turn.')),
        ui.section('Recently logged', null, acts.length ? h('ul.plain.recent', acts.map(function (a) {
          const c = NW.store.contact(a.contactId);
          return h('li', h('span.act-type', (C.ACTIVITY[a.type] || {}).label || a.type),
            c ? h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(c.id); } }, c.name) : null, h('span.muted', U.fmtDate(a.date)));
        })) : h('p.muted', 'Nothing yet.')),
        snoozed.length ? ui.section('Snoozed', null, h('ul.plain', snoozed.map(function (c) {
          return h('li', h('span', c.name), ui.btn('Wake', function () { NW.store.patchContact(c.id, { snoozeUntil: '' }); }, { small: true }));
        }))) : null,
        h('p.fine', 'Ranked by tier, seniority and urgency: news to act on, next steps due, messages with no reply, and relationships past the rhythm set for their tier.'))));
  }

  NW.views.week = { title: 'This week', mount: function (r) { root = r; render(); }, update: render, unmount: function () { root = null; } };
})(window.NW);
