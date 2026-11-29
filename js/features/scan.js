/* Check for updates: Claude searches the web for one contact and proposes changes.
   Nothing is applied here. Findings land as pending updates for you to accept or dismiss. */
(function (NW) {
  'use strict';
  const U = NW.util, ui = NW.ui;
  const run = { active: false, stop: false, done: 0, total: 0, found: 0, current: '' };

  function prompt(c) {
    const have = NW.store.activitiesFor(c.id).filter(function (a) { return a.type === 'news'; }).slice(0, 8).map(function (a) { return '- ' + a.date + ': ' + a.text; })
      .concat(NW.store.updatesFor(c.id).slice(0, 8).map(function (u) { return '- ' + u.headline; }));
    return [
      'Search the web for recent news about the person below and report only what is new to me.',
      NW.ai.today() + ' I last checked on ' + (c.lastChecked || 'no date; look at the past six months') + '.',
      'Look for: a new role or employer, promotions, interviews, talks, published pieces, and company announcements they are personally tied to. Confirm each item is about this person (same name and company), not a namesake.',
      'Reply with only a JSON array, empty if nothing new. Each item: {"headline": under 12 words, "detail": 1 to 2 sentences in your own words saying what happened and why it could matter for my relationship with them, "date": "YYYY-MM-DD" or "", "sourceUrl": the page you found it on, "sourceTitle": the publication name, "changes": an object holding "title", "company" or "location" ONLY where the news changes what I have on file, else {}}.',
      'Never invent facts. Leave out anything you cannot tie to a source. No em dashes.',
      have.length ? 'ALREADY ON FILE (do not repeat):\n' + have.join('\n') : '',
      NW.ai.context.contact(c, { history: 3 })
    ].filter(Boolean).join('\n\n');
  }

  async function contact(id, quiet) {
    const c = NW.store.contact(id);
    if (!c) return 0;
    if (!NW.ai.ready()) { ui.toast('Add your Claude API key in Settings to scan the web.', 'crit'); return 0; }
    if (!NW.device.get().searchOn) { ui.toast('Web search is switched off in Settings.', 'crit'); return 0; }
    if (!quiet) ui.toast('Searching the web for ' + c.name + '…');
    let items = [];
    try {
      const r = await NW.ai.searchJson(prompt(c), { feature: 'scan' });
      const parsed = r.data;
      items = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      if (!quiet || e.code !== 'invalid_json') ui.toast(c.name + ': ' + NW.ai.copyFor(e), 'crit');
      if (e.code !== 'invalid_json') throw e;
    }
    const seen = new Set(NW.store.updatesFor(id).map(function (u) { return u.sourceUrl + '|' + U.norm(u.headline); }));
    let n = 0;
    items.slice(0, 6).forEach(function (it) {
      if (!it || !it.headline) return;
      const row = { contactId: id, headline: U.noDash(String(it.headline)), detail: U.noDash(String(it.detail || '')),
        date: /^\d{4}-\d{2}-\d{2}$/.test(it.date || '') ? it.date : '',
        sourceUrl: /^https?:\/\//.test(it.sourceUrl || '') ? it.sourceUrl : '', sourceTitle: String(it.sourceTitle || ''),
        changes: (it.changes && typeof it.changes === 'object') ? it.changes : {}, origin: 'scan' };
      if (seen.has(row.sourceUrl + '|' + U.norm(row.headline))) return;
      NW.store.setSource('Web scan'); NW.store.saveUpdate(row); NW.store.setSource(null);
      n++;
    });
    NW.store.patchContact(id, { lastChecked: U.today() });
    if (!quiet) ui.toast(n ? U.plural(n, 'update') + ' found for ' + c.name : 'Nothing new for ' + c.name);
    return n;
  }

  // Scan a list one person at a time, so a failure or a Stop loses nothing.
  async function many(ids) {
    if (run.active) return;
    Object.assign(run, { active: true, stop: false, done: 0, total: ids.length, found: 0, current: '' });
    NW.emit('scan');
    for (let i = 0; i < ids.length && !run.stop; i++) {
      const c = NW.store.contact(ids[i]);
      run.current = c ? c.name : '';
      NW.emit('scan');
      try { run.found += await contact(ids[i], true); }
      catch (e) { if (['no_key', 'bad_key', 'no_credit', 'browser_blocked', 'offline'].indexOf(e.code) >= 0) break; }
      run.done = i + 1;
    }
    run.active = false; run.current = '';
    NW.emit('scan');
    ui.toast('Scan finished: ' + U.plural(run.found, 'update') + ' across ' + U.plural(run.done, 'contact'));
  }

  // Firm scan: leadership changes and news. Findings land as pending updates on the firm.
  async function firm(key) {
    const f = NW.firms.get(key);
    if (!f) return 0;
    if (!NW.ai.ready()) { ui.toast('Add your Claude API key in Settings to scan the web.', 'crit'); return 0; }
    if (!NW.device.get().searchOn) { ui.toast('Web search is switched off in Settings.', 'crit'); return 0; }
    // Pin down which company this is first, so the scan cannot report on a namesake.
    if (!NW.firmid.confirmed(f)) {
      ui.toast('Checking which ' + f.name + ' you mean…');
      try { await NW.firmid.identify(key); } catch (e) { ui.toast(f.name + ': ' + NW.ai.copyFor(e), 'crit'); return 0; }
      if (!NW.firmid.confirmed(NW.firms.get(key))) { ui.toast('Confirm which ' + f.name + ' you mean on the firm page, then scan.'); return 0; }
    }
    ui.toast('Searching the web for ' + f.name + '…');
    const rec = f.rec || {};
    const have = (rec.developments || []).slice(0, 10).map(function (d) { return '- ' + d.date + ': ' + d.text; })
      .concat(NW.store.updatesForFirm(key).slice(0, 10).map(function (u) { return '- ' + u.headline; }));
    const known = f.people.map(function (p) { return p.name + ' (' + (p.title || 'role unknown') + ')'; });
    const empty = NW.firms.gaps(f).map(function (g) { return g.label; });
    const prompt = [
      'Search the web for recent news about the company below and report only what is new to me.',
      NW.ai.today() + ' I last checked on ' + (rec.lastChecked || 'no date; look at the past six months') + '.',
      'Look for: leadership appointments and departures, acquisitions, funding or ownership changes, major client or product announcements, technology and AI initiatives, and layoffs or restructuring.' +
        (empty.length ? ' I also want to know who currently holds these seats: ' + empty.join('; ') + '.' : ''),
      'Reply with only a JSON array, empty if nothing new. Each item: {"headline": under 12 words, "detail": 1 to 2 sentences in your own words, naming the people involved with their titles, "date": "YYYY-MM-DD" or "", "sourceUrl": the page you found it on, "sourceTitle": the publication name}.',
      'Never invent facts. Leave out anything you cannot tie to a source. No em dashes.',
      NW.firmid.block(NW.firms.get(key)) + (rec.ownership ? '\nOwnership I noted: ' + rec.ownership : ''),
      'Before you include an item, check it is about this exact company (same name, website and business). Leave out anything about a different company with a similar name; never report your doubts as an item.',
      known.length ? 'PEOPLE I ALREADY TRACK THERE: ' + known.join('; ') : '',
      have.length ? 'ALREADY ON FILE (do not repeat):\n' + have.join('\n') : ''
    ].filter(Boolean).join('\n\n');
    let items = [];
    try { const r = await NW.ai.searchJson(prompt, { feature: 'firmscan', maxTokens: 6000 }); const parsed = r.data; items = Array.isArray(parsed) ? parsed : []; }
    catch (e) { ui.toast(f.name + ': ' + NW.ai.copyFor(e), 'crit'); if (e.code !== 'invalid_json') throw e; }
    const seen = new Set(NW.store.updatesForFirm(key).map(function (u) { return u.sourceUrl + '|' + U.norm(u.headline); }));
    let n = 0;
    items.slice(0, 8).forEach(function (it) {
      if (!it || !it.headline) return;
      const row = { firmKey: key, headline: U.noDash(String(it.headline)), detail: U.noDash(String(it.detail || '')),
        date: /^\d{4}-\d{2}-\d{2}$/.test(it.date || '') ? it.date : '', sourceUrl: /^https?:\/\//.test(it.sourceUrl || '') ? it.sourceUrl : '', sourceTitle: String(it.sourceTitle || ''), changes: {}, origin: 'scan' };
      if (seen.has(row.sourceUrl + '|' + U.norm(row.headline))) return;
      NW.store.setSource('Web scan'); NW.store.saveUpdate(row); NW.store.setSource(null);
      n++;
    });
    const saved = U.clone(NW.firms.ensure(key));
    saved.lastChecked = U.today();
    NW.store.saveFirm(saved);
    ui.toast(n ? U.plural(n, 'update') + ' found for ' + f.name : 'Nothing new for ' + f.name);
    return n;
  }

  NW.scan = { contact: contact, firm: firm, many: many, state: run, stop: function () { run.stop = true; } };
})(window.NW);
