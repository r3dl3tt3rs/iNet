/* Exec Moves Radar, inside I-Net. Once a week (from Monday 6am, on whichever device opens first) Claude searches
   the trade press for executive moves that match your targeting rules and returns a short brief and a draft note
   per person. Each one waits in Prospects for you to add (as a Prospect contact) or dismiss.

   People already in I-Net are not proposed again as new prospects: if one of them moved, the move arrives as a
   normal update on their record instead. Everything ever proposed is remembered, so nobody comes back twice.

   Runs on your Claude key with web search, on the "Weekly radar" model in Settings (Opus by default).
   The rules live in your data file, so both devices use the same ones. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const FIRST_LOOKBACK_DAYS = 21;
  const CLAIM_MINUTES = 20;

  const DEFAULT_RULES = [
    'What counts: an executive appointed, hired or promoted into a role below, or with a materially expanded remit; a new leader installed after an acquisition, merger or PE deal; a newly created top role (Chief AI, Transformation, Data, Customer). The announcement or effective date falls inside the window.',
    'Track 1, carriers and brokers: P&C, L&A, specialty and reinsurance carriers; retail, wholesale and mid-market roll-up brokers; MGAs and program administrators; PE-backed insurance platforms and FMOs. Roles: CEO, President, COO, CIO, CTO, CDO, Chief AI Officer, Chief Transformation Officer, Chief Digital Officer, Head of Distribution Technology. Divisional C-suite roles count.',
    'Track 2, insurtech and insurance software (core, policy, claims, distribution software, data and AI platforms). Business-facing roles only: CEO, President, Chief Strategy Officer, COO, CRO, Chief Commercial, Customer, Growth or Partnerships Officer, Chief Product Officer, Chief Insurance Officer, GM or Head of North America. Not CTO, CIO, CISO, CFO, General Counsel, CHRO or Chief Underwriting Officer.',
    'Track 3, consulting and advisory: insurance practice leaders, senior partner hires, US practice launches at strategy firms, the Big Four, boutique insurance advisories and insurance investment banks.',
    'Track 4, investors: new partners, operating partners or insurance-focused hires at VC and PE firms active in insurance.',
    'Seniority: C-suite and EVP; partners count for tracks 3 and 4. Skip SVP and below, except a newly created top digital, data or AI role.',
    'Geography: US roles, plus US leadership at global firms.',
    'Exclude: my own current employer; underwriting-only, actuarial-only, claims-only or sales-only roles unless C-suite; board-only seats; retirements without a named successor. Interim roles go to watch items only.',
    'Fit: High when their likely first-year agenda maps to one of my proof points and there is a plausible hiring or advisory need. Medium when there is good agenda fit or a strong personal overlap (shared employer, school or city), not both. Low when in scope but weaker.'
  ].join('\n');

  const state = { running: false, progress: '', last: null };
  function emit() { NW.emit('radar'); }
  const SCHEDULE = { every: 'weekly', day: 1, hour: 6 };
  function cfg() {
    const g = Object.assign({ on: false, rules: '', maxSearches: 15, lastWeek: '', lastRun: 0, claim: null, watch: [], notes: '' }, (NW.store.state.settings || {}).radar || {});
    g.schedule = Object.assign({}, SCHEDULE, g.schedule || {});
    return g;
  }
  async function saveCfg(patch, pullFirst) {
    if (pullFirst) { try { await NW.store.syncNow(); } catch (e) {} }
    return NW.store.saveSettings({ radar: Object.assign(cfg(), patch) });
  }
  function deviceId() {
    let id = NW.device.get().deviceId;
    if (!id) { id = U.uid('d'); NW.device.set({ deviceId: id }); }
    return id;
  }
  // The radar week starts Monday 6am local time. Key = that Monday's date.
  function weekKey(at) {
    const d = new Date(at || Date.now());
    const m = new Date(d); m.setHours(0, 0, 0, 0);
    const dow = (m.getDay() + 6) % 7;
    m.setDate(m.getDate() - dow);
    if (dow === 0 && d.getHours() < 6) m.setDate(m.getDate() - 7);
    return U.iso(m);
  }
  // ---- schedule ----------------------------------------------------------------------------------
  function at(d, s) { const x = new Date(d); x.setHours(s.hour, 0, 0, 0); return x; }
  // The first <day> at <hour> strictly after time t.
  function nextWeekly(t, s) {
    const x = at(t, s);
    x.setDate(x.getDate() + ((s.day - x.getDay() + 7) % 7));
    if (x.getTime() <= t) x.setDate(x.getDate() + 7);
    return x.getTime();
  }
  // The first <day> of the month at <hour>, strictly after time t.
  function nextMonthly(t, s) {
    const base = new Date(t);
    for (let i = 0; i < 3; i++) {
      const x = new Date(base.getFullYear(), base.getMonth() + i, 1, s.hour, 0, 0, 0);
      x.setDate(1 + ((s.day - x.getDay() + 7) % 7));
      if (x.getTime() > t) return x.getTime();
    }
    return null;
  }
  // When the next scan is due, or null when it only runs by hand. Never scanned: due now.
  function nextRun(g) {
    g = g || cfg();
    const s = g.schedule;
    if (!g.on || s.every === 'manual') return null;
    if (!g.lastRun) return Date.now() - 1;
    if (s.every === 'monthly') return nextMonthly(g.lastRun, s);
    return nextWeekly(g.lastRun + (s.every === 'biweekly' ? 7 * 86400000 : 0), s);
  }
  function due() { const n = nextRun(); return n != null && Date.now() >= n; }
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function hourLabel(hh) { return hh === 0 ? 'midnight' : hh === 12 ? 'noon' : (hh % 12) + (hh < 12 ? 'am' : 'pm'); }
  function describe(g) {
    g = g || cfg();
    const s = g.schedule, d = DAYS[s.day];
    if (s.every === 'manual') return 'Only when you run it';
    if (s.every === 'monthly') return 'The first ' + d + ' of each month, from ' + hourLabel(s.hour);
    return (s.every === 'biweekly' ? 'Every other ' : 'Every ') + d + ', from ' + hourLabel(s.hour);
  }
  function nextLabel(g) {
    const n = nextRun(g);
    if (n == null) return '';
    if (n <= Date.now()) return 'due now; runs the next time you open I-Net';
    const d = new Date(n);
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + hourLabel(d.getHours());
  }
  async function setSchedule(s) {
    const cur = cfg().schedule;
    const next = { every: ['weekly', 'biweekly', 'monthly', 'manual'].indexOf(s.every) >= 0 ? s.every : cur.every,
      day: Math.max(0, Math.min(6, Number(s.day))), hour: Math.max(0, Math.min(23, Number(s.hour))) };
    await saveCfg({ schedule: next }, true);
    emit();
  }
  function idPart(s) { return U.norm(s).replace(/\s+/g, '-').slice(0, 40); }
  function itemId(name, company) { return 'u_radar_' + idPart(name) + '_' + idPart(company); }
  const SEGS = Object.keys(C.SEGMENTS);

  // ---- one run -------------------------------------------------------------------------------------
  async function run(opts) {
    opts = opts || {};
    if (state.running) return null;
    const g0 = cfg();
    if (!opts.manual && !due()) return null;
    if (!NW.ai.ready()) { if (opts.manual) throw { message: 'Add your Claude API key in Settings first.' }; return null; }
    const week = weekKey();
    // One device at a time: claim this scheduled run, and back off if the other device claimed it in the last few minutes.
    const slot = String(nextRun(g0) || 'manual');
    if (!opts.manual) {
      try { await NW.store.syncNow(); } catch (e) {}
      if (!due()) return null;                         // the other device ran it while we were away
      const cl = cfg().claim;
      if (cl && cl.slot === slot && cl.device !== deviceId() && Date.now() - cl.at < CLAIM_MINUTES * 60000) return null;
    }
    state.running = true; state.progress = 'Searching this week\'s executive moves…'; emit();
    NW.store.setSource('Exec Moves Radar');
    const res = { when: Date.now(), added: 0, moved: 0, watch: 0, error: '', searches: 0 };
    try {
      await saveCfg({ claim: { slot: slot, at: Date.now(), device: deviceId() } }, false);
      NW.store.syncNow().catch(function () {});
      const today = U.today();
      const from = g0.lastRun ? U.addDays(U.iso(new Date(g0.lastRun)), -1) : U.addDays(today, -FIRST_LOOKBACK_DAYS);
      const contacts = NW.store.contacts();
      const seen = NW.store.updates().filter(function (u) { return u.origin === 'radar'; }).map(function (u) { return u.prospect ? u.prospect.name + ' (' + u.prospect.company + ')' : ''; }).filter(Boolean);
      const known = contacts.map(function (c) { return c.name + (c.company ? ' (' + c.company + ')' : ''); });
      const me = NW.store.settings().me;

      const prompt = [
        'You run my weekly Exec Moves Radar: find insurance executive moves that match my targeting rules, then write a short brief and a draft congratulations note for each.',
        NW.ai.today(),
        'Window: announcements or effective dates from ' + from + ' to ' + today + '.',
        'TARGETING RULES\n' + (g0.rules || DEFAULT_RULES) + (me.company ? '\nMy current employer (exclude it): ' + me.company : ''),
        NW.ai.context.me(),
        'Search the people-moves coverage: Insurance Journal, Insurance Business "Insurance moves", Business Insurance, Reinsurance News, The Insurer, Coverager, Digital Insurance, Carrier Management, Consulting.us, PR Newswire, Business Wire, GlobeNewswire. Verify each move in at least one source.',
        'Already in my network (do NOT list as new; if one of them changed roles in the window, include them with "inNetwork": true):\n' + known.slice(0, 400).join('; '),
        seen.length ? 'Already proposed in earlier weeks (skip entirely): ' + seen.slice(0, 400).join('; ') : '',
        'Reply with only JSON, no prose before or after:',
        '{"moves": [{"name": "", "title": "new title", "company": "", "location": "city, state or \'\'", "segment": one of ' + JSON.stringify(SEGS) + ', "track": 1 to 4, "fit": "High" | "Medium" | "Low", "announced": "YYYY-MM-DD", "inNetwork": false,',
        ' "move": "1 to 2 sentences: the move, effective date, previous role", "background": "career arc in 2 to 3 lines, education if found", "walkingInto": "what the company is dealing with now, 1 to 2 sentences",',
        ' "whyMe": "the 1 or 2 of my proof points that best match their first-year agenda, only facts from my profile", "wayIn": "overlaps with me (employers, schools, cities, shared clients) and the best channel; say if none found",',
        ' "linkedin": "profile URL only if you actually found it, else \'\'", "draftSubject": "short subject", "draftNote": "High and Medium: 60 to 90 words; Low: 40 to 60 words. Congratulations first, one proof point described generically (never name a client), a light ask (15-minute call or coffee), signed with my first name. Slightly informal.",',
        ' "sources": [{"title": "", "url": ""}]}],',
        ' "watch": ["one-line watch items: interim roles, open CEO searches"], "notes": "sources checked and near misses, at most 4 lines"}',
        'Rank moves High first. Never invent facts about me or them; if something is unverified, say so. No em dashes anywhere.'
      ].filter(Boolean).join('\n\n');

      const out = await NW.ai.search(prompt, { task: 'deep', feature: 'radar', maxUses: g0.maxSearches || 15, maxTokens: 16000, rounds: 10 });
      res.searches = out.searches || 0;
      state.progress = 'Reading the results…'; emit();
      let data = null;
      try { data = NW.ai.parseJson(out.text); } catch (e) { data = null; }
      if (!data || !Array.isArray(data.moves)) throw { message: 'The radar came back in the wrong shape. Run it again from Prospects.' };

      const byName = new Map(contacts.map(function (c) { return [U.norm(c.name), c]; }));
      const have = new Set(NW.store.updates().map(function (u) { return u.id; }));
      data.moves.forEach(function (m) {
        if (!m || !m.name || !m.company) return;
        const clean = {};
        Object.keys(m).forEach(function (k) { clean[k] = typeof m[k] === 'string' ? U.noDash(m[k]).trim() : m[k]; });
        clean.fit = /high/i.test(clean.fit) ? 'High' : /med/i.test(clean.fit) ? 'Medium' : 'Low';
        clean.segment = SEGS.indexOf(clean.segment) >= 0 ? clean.segment : ((C.orgInfo(clean.company) || {}).segment || 'other');
        clean.sources = (Array.isArray(m.sources) ? m.sources : []).filter(function (s) { return s && /^https?:\/\//.test(s.url || ''); }).slice(0, 4);
        if (!clean.sources.length && out.sources.length) clean.sources = out.sources.filter(function (s) { return (s.title || '').toLowerCase().indexOf(String(clean.name).split(' ').pop().toLowerCase()) >= 0; }).slice(0, 2);
        if (!/^https?:\/\/([a-z]+\.)?linkedin\.com\/in\//i.test(clean.linkedin || '')) clean.linkedin = '';
        const twin = byName.get(U.norm(clean.name));
        if (twin) {
          // Someone you already have: their move comes in as a normal update on their record.
          const id = 'u_radar_mv_' + idPart(clean.name) + '_' + idPart(clean.company);
          if (have.has(id) || (C.orgKey(twin.company) === C.orgKey(clean.company) && U.norm(twin.title) === U.norm(clean.title))) return;
          NW.store.saveUpdate({ id: id, contactId: twin.id, origin: 'radar_move', headline: 'New role: ' + clean.title + ' at ' + clean.company,
            detail: clean.move, date: clean.announced || today, changes: { title: clean.title, company: clean.company },
            sourceUrl: (clean.sources[0] || {}).url || '', sourceTitle: (clean.sources[0] || {}).title || '' });
          res.moved++;
          return;
        }
        const id = itemId(clean.name, clean.company);
        if (have.has(id)) return;
        have.add(id);
        NW.store.saveUpdate({ id: id, contactId: '', origin: 'radar', week: week, headline: clean.name + ', ' + clean.title + ' at ' + clean.company,
          detail: clean.move, date: clean.announced || today, prospect: clean,
          sourceUrl: (clean.sources[0] || {}).url || '', sourceTitle: (clean.sources[0] || {}).title || '' });
        res.added++;
      });
      res.watch = (data.watch || []).length;
      await saveCfg({ lastWeek: week, lastRun: Date.now(), claim: null, watch: (data.watch || []).map(function (w) { return U.noDash(String(w)); }).slice(0, 10), notes: U.noDash(String(data.notes || '')).slice(0, 800) }, true);
    } catch (e) {
      res.error = (e && e.code) ? NW.ai.copyFor(e) : ((e && e.message) || 'The radar run failed.');
      try { await saveCfg({ claim: null }, false); } catch (e2) {}
    } finally {
      NW.store.setSource(null);
      state.running = false; state.progress = ''; state.last = res;
      NW.device.set({ radarLast: res });
      emit();
    }
    return res;
  }

  // ---- deciding --------------------------------------------------------------------------------------
  function pending() { return NW.store.updates().filter(function (u) { return u.origin === 'radar' && u.status === 'pending'; }); }
  // The contact a prospect becomes. Fit sets the tier: High is B (important), the rest C (keep warm).
  function contactFrom(u) {
    const p = u.prospect || {};
    const year = (p.announced || u.date || U.today()).slice(0, 4);
    return {
      name: p.name, title: p.title || '', company: p.company || '', location: p.location || '', segment: p.segment || 'other',
      linkedin: p.linkedin || '', relationship: 'prospect', stage: 'radar', tier: p.fit === 'High' ? 'B' : 'C',
      tags: ['Exec Moves Radar'], background: [p.background, p.walkingInto ? 'Walking into: ' + p.walkingInto : ''].filter(Boolean).join('\n'),
      career: [{ role: p.title || '', org: p.company || '', from: year, to: '' }],
      custom: [{ label: 'Radar fit', value: p.fit + ', week of ' + U.fmtDate(u.week || u.date) }, { label: 'Why me', value: p.whyMe || '' }, { label: 'Way in', value: p.wayIn || '' }].filter(function (r) { return r.value; }),
      sources: (p.sources || []).map(function (s) { return { title: s.title || 'Source', url: s.url }; })
    };
  }
  function finish(u, contactId) {
    const p = u.prospect || {};
    NW.store.addActivity({ contactId: contactId, type: 'news', date: p.announced || u.date || U.today(), text: p.move || u.headline,
      meta: { source: 'radar', sourceUrl: u.sourceUrl || '', sourceTitle: u.sourceTitle || '' } });
    if (p.draftNote) NW.store.addActivity({ contactId: contactId, type: 'draft', text: (p.draftSubject ? 'Subject: ' + p.draftSubject + '\n\n' : '') + p.draftNote, meta: { kind: 'intro', source: 'radar' } });
    NW.store.saveUpdate(Object.assign({}, u, { status: 'accepted', decidedAt: U.today(), contactId: contactId }));
  }
  async function add(list) {
    let n = 0;
    for (const u of list) {
      const c = contactFrom(u);
      if (!c.name) continue;
      c.id = NW.store.newContactId(c.name);
      await NW.store.saveContact(c);
      finish(u, c.id);
      n++;
    }
    return n;
  }
  function dismiss(list) { list.forEach(function (u) { NW.store.saveUpdate(Object.assign({}, u, { status: 'dismissed', decidedAt: U.today() })); }); }
  function restore(list) { list.forEach(function (u) { NW.store.saveUpdate(Object.assign({}, u, { status: 'pending', decidedAt: '' })); }); }
  // Review one: the contact form opens filled in; saving it adds the person and files the brief.
  function review(u) {
    NW.forms.openContact(null, contactFrom(u), { title: 'Add prospect', saveLabel: 'Add prospect', stay: true, onSaved: function (id) { finish(u, id); NW.emit('toast', { msg: (u.prospect || {}).name + ' added as a prospect' }); } });
  }

  // Called when the app opens and when it comes back to the front.
  function maybeRun() {
    if (!NW.store.ready() || !navigator.onLine || !due()) return;
    run({}).then(function (r) {
      if (r && !r.error && (r.added || r.moved)) NW.emit('toast', { msg: 'Exec Moves Radar: ' + U.plural(r.added, 'new prospect') + (r.moved ? ', ' + U.plural(r.moved, 'move') + ' in your network' : '') + '. Open Prospects to review.' });
    }).catch(function () {});
  }
  async function turnOn() { await saveCfg({ on: true }, true); emit(); }
  async function turnOff() { await saveCfg({ on: false }, true); emit(); }
  async function setRules(text, maxSearches) { await saveCfg({ rules: String(text || '').trim(), maxSearches: Number(maxSearches) || 15 }, true); emit(); }

  NW.radar = {
    DEFAULT_RULES: DEFAULT_RULES, state: state, config: cfg, run: run, maybeRun: maybeRun, due: due, weekKey: weekKey,
    nextRun: nextRun, nextLabel: nextLabel, describe: describe, setSchedule: setSchedule, DAYS: DAYS, hourLabel: hourLabel,
    pending: pending, add: add, dismiss: dismiss, restore: restore, review: review, contactFrom: contactFrom,
    turnOn: turnOn, turnOff: turnOff, setRules: setRules,
    lastResult: function () { return state.last || NW.device.get().radarLast || null; }
  };
})(window.NW);
