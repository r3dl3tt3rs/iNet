/* Logging what happened: interactions, notes, favors. Also two paste-and-extract helpers:
   paste an email or meeting notes to log them, and paste an article to turn it into update suggestions. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;

  const LOG_TYPES = ['email_out', 'email_in', 'meeting', 'call', 'message', 'note', 'favor_given', 'favor_received'];

  function contactSelect(value) {
    const opts = NW.store.contacts().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return [c.id, c.name + (c.company ? ' (' + c.company + ')' : '')]; });
    return ui.select([['', 'Choose a contact']].concat(opts), value || '');
  }

  function openLog(contactId, preset) {
    preset = preset || {};
    const m = ui.modal({ title: 'Log an interaction' });
    const who = contactSelect(contactId);
    const oppOpts = NW.opps.active().map(function (o) { return [o.id, o.company + (o.title ? ': ' + o.title : '')]; });
    const opp = ui.select([['', 'None']].concat(oppOpts), preset.oppId || '');
    const type = ui.select(LOG_TYPES.map(function (t) { return [t, C.ACTIVITY[t].label]; }), preset.type || 'email_out');
    const date = ui.input(preset.date || U.today(), { type: 'date' });
    const text = ui.area(preset.text || '', { rows: 5, placeholder: 'What was said, what you learned, what was agreed' });
    const nextText = ui.input('', { placeholder: 'e.g. Send the rationalization one-pager' });
    const nextDate = ui.input('', { type: 'date' });
    const paste = ui.area('', { rows: 5, placeholder: 'Paste the email thread or your raw meeting notes here' });
    const status = h('div.draft-status', { role: 'status' });
    const extractBtn = ui.btn('Fill in from pasted text', async function () {
      const c = NW.store.contact(who.value);
      if (!paste.value.trim()) { status.textContent = 'Paste some text first.'; return; }
      status.textContent = 'Claude is reading…';
      extractBtn.disabled = true;
      try {
        const d = await NW.ai.json([
          'Read the pasted text (an email thread or meeting notes) and summarize it as one logged interaction for my contact notes.',
          NW.ai.today(),
          'My name: ' + (NW.store.settings().me.name || 'unknown') + '. The contact: ' + (c ? c.name + ', ' + (c.company || '') : 'unknown') + '.',
          'Reply with only JSON: {"type": one of "email_out" (I wrote last), "email_in" (they wrote last), "meeting", "call", "message", "note"; "date": "YYYY-MM-DD" of the latest exchange or "" if unclear; "summary": 2 to 4 plain sentences on what was said and agreed; "nextStep": a short next action for me or ""; "nextDate": "YYYY-MM-DD" or ""}.',
          'Use only what the text says. No em dashes.',
          'PASTED TEXT:\n' + paste.value.slice(0, 20000)].join('\n\n'), { task: 'fast', feature: 'logging' });
        if (d && typeof d === 'object') {
          if (C.ACTIVITY[d.type]) type.value = d.type;
          if (/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) date.value = d.date;
          if (d.summary) text.value = U.noDash(String(d.summary));
          if (d.nextStep) nextText.value = U.noDash(String(d.nextStep));
          if (/^\d{4}-\d{2}-\d{2}$/.test(d.nextDate || '')) nextDate.value = d.nextDate;
          status.textContent = 'Filled in. Check it, then save.';
        }
      } catch (e) { status.textContent = NW.ai.copyFor(e); }
      finally { extractBtn.disabled = false; }
    }, { small: true });

    m.body.appendChild(h('div.form',
      h('div.grid2', ui.field('Contact', who), oppOpts.length ? ui.field('Opportunity (optional)', opp) : null),
      h('div.grid2', ui.field('What happened', type), ui.field('When', date)),
      ui.field('Summary', text),
      h('div.grid2', ui.field('Next step (optional)', nextText), ui.field('By when', nextDate)),
      NW.ai.ready() ? h('details.paste', h('summary', 'Or paste an email or notes and let Claude fill this in'), paste, h('div.row', extractBtn)) : null,
      status));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn('Save', function () {
      if (!who.value && !opp.value) { status.textContent = 'Choose a contact or an opportunity.'; return; }
      if (!text.value.trim()) { status.textContent = 'Add a short summary.'; return; }
      NW.store.addActivity({ contactId: who.value, oppId: opp.value || '', type: type.value, date: date.value || U.today(), text: text.value.trim() });
      if (nextText.value.trim()) {
        const step = { text: nextText.value.trim(), date: nextDate.value || '' };
        if (opp.value) NW.store.patchOpp(opp.value, { nextStep: step }); else NW.store.patchContact(who.value, { nextStep: step });
      }
      ui.toast('Logged');
      m.close();
    }, { kind: 'primary' }));
  }

  // Paste an article, announcement or profile text; Claude proposes updates for you to accept.
  function openIntel(contactId) {
    const m = ui.modal({ title: 'Add intel from pasted text', wide: true });
    const who = contactSelect(contactId);
    const src = ui.input('', { placeholder: 'Link to the source (optional)', type: 'url' });
    const paste = ui.area('', { rows: 10, placeholder: 'Paste an article, press release, LinkedIn post or profile text' });
    const status = h('div.draft-status', { role: 'status' });
    m.body.appendChild(h('div.form',
      h('p.muted', 'Claude reads the text and proposes changes to the contact. Nothing changes until you accept them on the Updates screen.'),
      ui.field('About', who), ui.field('Source link', src), ui.field('Text', paste), status));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    const go = ui.btn('Find updates', async function () {
      const c = NW.store.contact(who.value);
      if (!c) { status.textContent = 'Choose a contact.'; return; }
      if (!paste.value.trim()) { status.textContent = 'Paste some text first.'; return; }
      if (!NW.ai.ready()) { status.textContent = 'Add your Claude API key in Settings first.'; return; }
      status.textContent = 'Claude is reading…';
      go.disabled = true;
      try {
        const d = await NW.ai.json([
          'From the pasted text, extract facts about the contact below that are new or different from what I have on file. Ignore anything about other people.',
          NW.ai.today(),
          'Reply with only a JSON array (empty if nothing new). Each item: {"headline": under 12 words, "detail": 1 to 2 sentences, "date": "YYYY-MM-DD" or "", "changes": an object with any of "title", "company", "location" whose value should replace what is on file, else {} }.',
          'Use only what the text says. No em dashes.',
          NW.ai.context.contact(c),
          'PASTED TEXT:\n' + paste.value.slice(0, 30000)].join('\n\n'), { task: 'fast', feature: 'intel' });
        const items = Array.isArray(d) ? d : [];
        if (!items.length) { status.textContent = 'Nothing new found in that text.'; return; }
        items.slice(0, 8).forEach(function (it) {
          NW.store.saveUpdate({ contactId: c.id, headline: U.noDash(String(it.headline || 'Update')), detail: U.noDash(String(it.detail || '')),
            date: /^\d{4}-\d{2}-\d{2}$/.test(it.date || '') ? it.date : '', sourceUrl: src.value.trim(), sourceTitle: src.value.trim() ? 'Pasted source' : '',
            changes: (it.changes && typeof it.changes === 'object') ? it.changes : {}, origin: 'pasted' });
        });
        ui.toast(U.plural(Math.min(items.length, 8), 'update') + ' waiting for review');
        m.close();
        location.hash = '#updates';
      } catch (e) { status.textContent = NW.ai.copyFor(e); }
      finally { go.disabled = false; }
    }, { kind: 'primary' });
    m.foot.appendChild(go);
  }

  // Accept a suggested update: apply field changes, record the news, keep the source.
  function acceptUpdate(u) {
    if (u.firmKey) {
      // A firm finding: file it under the firm's developments.
      const rec = U.clone(NW.firms.ensure(u.firmKey));
      rec.developments = [{ date: u.date || u.foundAt || U.today(), text: u.headline + (u.detail ? '. ' + u.detail : ''), sourceUrl: u.sourceUrl || '', sourceTitle: u.sourceTitle || '' }].concat(rec.developments || []);
      NW.store.saveFirm(rec);
      NW.store.saveUpdate(Object.assign({}, u, { status: 'accepted', decidedAt: U.today() }));
      ui.toast('Added to ' + rec.name);
      return;
    }
    const c = NW.store.contact(u.contactId);
    if (!c) return;
    if (u.origin === 'gmail_email') {
      // An address found in Gmail: save it, then bring in the email history with this person.
      NW.store.patchContact(c.id, { email: (u.changes || {}).email });
      NW.store.saveUpdate(Object.assign({}, u, { status: 'accepted', decidedAt: U.today() }));
      ui.toast('Email saved for ' + c.name);
      if (NW.gmail) setTimeout(function () { NW.gmail.run({ force: true }).catch(function () {}); }, 1500);
      return;
    }
    if (u.origin === 'gmail_summary') {
      // A thread summary: onto the timeline, and the suggested next step if none is set.
      NW.store.addActivity({ contactId: c.id, type: 'note', date: u.date || U.today(), text: 'Email thread: ' + u.headline + '. ' + (u.detail || ''),
        meta: { source: 'gmail', sourceUrl: u.sourceUrl || '', sourceTitle: u.sourceTitle || 'Open in Gmail' } });
      if (u.nextStep && !(c.nextStep && c.nextStep.text)) NW.store.patchContact(c.id, { nextStep: { text: u.nextStep, date: '' } });
      NW.store.saveUpdate(Object.assign({}, u, { status: 'accepted', decidedAt: U.today() }));
      ui.toast('Added to ' + c.name);
      return;
    }
    const patch = {};
    const ch = u.changes || {};
    ['title', 'company', 'location', 'segment', 'orgScale', 'email', 'linkedin'].forEach(function (k) { if (ch[k] != null && ch[k] !== '') patch[k] = ch[k]; });
    if (ch.company && c.company && C.orgKey(ch.company) !== C.orgKey(c.company)) {
      const career = (c.career || []).slice();
      const cur = career.find(function (r) { return !r.to && C.orgKey(r.org) === C.orgKey(c.company); });
      const yr = (u.date || U.today()).slice(0, 4);
      if (cur) cur.to = yr; else career.unshift({ org: c.company, role: c.title || '', from: '', to: yr });
      career.unshift({ org: ch.company, role: ch.title || '', from: yr, to: '' });
      patch.career = career;
    }
    if (Array.isArray(ch.careerAdd)) patch.career = (patch.career || c.career || []).concat(ch.careerAdd);
    if (Array.isArray(ch.educationAdd)) patch.education = (c.education || []).concat(ch.educationAdd);
    if (ch.backgroundAppend) patch.background = [c.background, ch.backgroundAppend].filter(Boolean).join(' ');
    if (u.sourceUrl) {
      const sources = (c.sources || []).slice();
      if (!sources.some(function (s) { return s.url === u.sourceUrl; })) sources.push({ title: u.sourceTitle || u.headline, url: u.sourceUrl });
      patch.sources = sources;
    }
    patch.lastChecked = U.today();
    NW.store.patchContact(c.id, patch);
    NW.store.addActivity({ contactId: c.id, type: 'news', date: u.date || u.foundAt || U.today(), text: u.headline + (u.detail ? '. ' + u.detail : ''), meta: { sourceUrl: u.sourceUrl || '', sourceTitle: u.sourceTitle || '' } });
    NW.store.saveUpdate(Object.assign({}, u, { status: 'accepted', decidedAt: U.today() }));
    ui.toast('Added to ' + c.name);
  }
  function dismissUpdate(u) { NW.store.saveUpdate(Object.assign({}, u, { status: 'dismissed', decidedAt: U.today() })); }

  NW.logging = { openLog: openLog, openIntel: openIntel, acceptUpdate: acceptUpdate, dismissUpdate: dismissUpdate };
})(window.NW);
