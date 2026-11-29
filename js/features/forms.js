/* Forms: add or edit a contact (with a LinkedIn start), import from a spreadsheet, add a link between two people, export. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;

  function segOptions() { return Object.keys(C.SEGMENTS).map(function (k) { return [k, C.SEGMENTS[k].label]; }); }
  function stageOptions() { return C.STAGES.map(function (s) { return [s.id, s.label]; }); }
  function tierOptions() { return Object.keys(C.TIERS).map(function (k) { return [k, k + ' · ' + C.TIERS[k].name]; }); }
  function scaleOptions() {
    return [['', 'Work it out for me']].concat([5, 4, 3, 2, 1].map(function (n) { return [n, n + ' · ' + C.ORG_SCALES[n]]; }));
  }

  // opts (optional): { title, saveLabel, onSaved(id) } for flows that add a contact on their behalf, like the radar.
  function openContact(id, preset, opts) {
    opts = opts || {};
    const c = id ? U.clone(NW.store.contact(id)) : Object.assign({ stage: 'target', tier: 'B', segment: 'other' }, U.clone(preset || {}));
    if (!c) return;
    const m = ui.modal({ title: opts.title || (id ? 'Edit ' + c.name : 'Add a contact'), wide: true });
    const f = {
      name: ui.input(c.name, { placeholder: 'Full name', required: true }),
      title: ui.input(c.title), company: ui.input(c.company),
      segment: ui.select(segOptions(), c.segment), orgScale: ui.select(scaleOptions(), c.orgScale || ''),
      location: ui.input(c.location), email: ui.input(c.email, { type: 'email' }), linkedin: ui.input(c.linkedin, { type: 'url', placeholder: 'https://www.linkedin.com/in/...' }),
      tier: ui.select(tierOptions(), c.tier), stage: ui.select(stageOptions(), c.stage),
      relationship: ui.select([['known', 'Known: would recognize me'], ['prospect', 'Prospect: not in touch yet']], c.relationship || (id ? C.rel(c) : 'known')),
      cadence: ui.input(c.cadenceDays || '', { type: 'number', min: '1', placeholder: 'Tier default' }),
      tags: ui.input((c.tags || []).join(', '), { placeholder: 'Comma separated' }),
      background: ui.area(c.background, { rows: 3, placeholder: 'Career arc in a few lines' }),
      personal: ui.area(c.personal, { rows: 3, placeholder: 'Family, interests, how you met, things worth remembering' }),
      nextText: ui.input(c.nextStep ? c.nextStep.text : ''), nextDate: ui.input(c.nextStep ? c.nextStep.date : '', { type: 'date' }),
      ovScore: ui.input(c.seniorityOverride ? c.seniorityOverride.score : '', { type: 'number', min: '1', max: '100', placeholder: 'Leave blank to use the model' }),
      ovNote: ui.input(c.seniorityOverride ? c.seniorityOverride.note : '', { placeholder: 'Why' })
    };
    const career = ui.rows([{ key: 'role', label: 'Role', grow: 3 }, { key: 'org', label: 'Organization', grow: 3 }, { key: 'from', label: 'From (year)' }, { key: 'to', label: 'To (blank = now)' }], c.career, 'Add role');
    const edu = ui.rows([{ key: 'school', label: 'School', grow: 3 }, { key: 'degree', label: 'Degree', grow: 2 }, { key: 'year', label: 'Year' }], c.education, 'Add school');
    const custom = ui.rows([{ key: 'label', label: 'Label', grow: 1 }, { key: 'value', label: 'Detail', grow: 3 }], c.custom, 'Add a field');
    const sources = ui.rows([{ key: 'title', label: 'Title', grow: 2 }, { key: 'url', label: 'Link', grow: 3 }], c.sources, 'Add source');
    const status = h('div.draft-status', { role: 'status' });

    // Suggest segment and scale as soon as a known company is typed.
    f.company.addEventListener('change', function () {
      const info = C.orgInfo(f.company.value);
      if (info && (!id || f.segment.value === 'other')) f.segment.value = info.segment;
    });

    // ---- Start from LinkedIn --------------------------------------------------------------------
    // A link alone cannot be read (LinkedIn blocks it), so the link is saved and the copied profile text fills the form.
    // Filling never overwrites something you typed: only empty fields and fields this box filled earlier.
    const auto = { career: false, edu: false };
    Object.keys(f).forEach(function (k) { f[k].addEventListener('input', function () { delete f[k].dataset.auto; }); });
    career.el.addEventListener('input', function () { auto.career = false; });
    edu.el.addEventListener('input', function () { auto.edu = false; });

    function applyProfile(p) {
      const filled = [], kept = [];
      function put(input, value, label) {
        value = String(value || '').trim();
        if (!value) return;
        const cur = input.value.trim();
        if (cur === value) return;
        if (cur && input.dataset.auto !== '1') { kept.push(label); return; }
        input.value = value; input.dataset.auto = '1'; filled.push(label);
      }
      put(f.name, p.name, 'name'); put(f.title, p.title, 'title'); put(f.company, p.company, 'company');
      put(f.location, p.location, 'location'); put(f.linkedin, p.linkedin, 'link'); put(f.email, p.email, 'email');
      put(f.background, p.background, 'summary');
      const roles = (p.career || []).filter(function (r) { return r && (r.role || r.org); });
      const schools = (p.education || []).filter(function (e) { return e && e.school; });
      if (roles.length) {
        if (!career.value().length || auto.career) { career.set(roles); auto.career = true; filled.push(U.plural(roles.length, 'role')); }
        else kept.push('career');
      }
      if (schools.length) {
        if (!edu.value().length || auto.edu) { edu.set(schools); auto.edu = true; filled.push(U.plural(schools.length, 'school')); }
        else kept.push('education');
      }
      const have = custom.value().map(function (r) { return r.label.toLowerCase(); });
      (p.custom || []).forEach(function (r) { if (r && r.label && r.value && have.indexOf(r.label.toLowerCase()) < 0) custom.add(r); });
      // Known company: suggest the segment, as typing it would.
      const info = C.orgInfo(f.company.value);
      if (info && f.segment.value === 'other') f.segment.value = info.segment;
      return { filled: filled, kept: kept };
    }

    const li = {
      link: ui.input('', { type: 'url', inputmode: 'url', placeholder: 'https://www.linkedin.com/in/...' }),
      text: ui.area('', { rows: 3, placeholder: 'Paste the copied profile here. The form fills in as soon as you paste.' }),
      open: h('a.btn.btn-sm', { target: '_blank', rel: 'noopener noreferrer', hidden: true }, ui.icon('link', 14), h('span', 'Open profile')),
      status: h('div.draft-status', { role: 'status' })
    };
    function say(text, tone) { li.status.textContent = text; li.status.className = 'draft-status' + (tone ? ' is-' + tone : ''); }
    function report(r, source) {
      if (!r.filled.length && !r.kept.length) return say('Nothing new to fill in.', '');
      say((r.filled.length ? 'Filled in ' + r.filled.join(', ') + (source ? ' ' + source : '') + '.' : 'Nothing filled in.') +
        (r.kept.length ? ' Left as you had it: ' + r.kept.join(', ') + '.' : '') + ' Check it, then save.', r.filled.length ? 'good' : '');
    }
    function readLink() {
      const v = li.link.value.trim();
      if (!v) { li.open.hidden = true; say('', ''); return; }
      const got = NW.linkedin.fromUrl(v);
      if (!got) { li.open.hidden = true; say('That is not a profile link. It should look like linkedin.com/in/name.', 'crit'); return; }
      li.link.value = got.url; li.open.href = got.url; li.open.hidden = false;
      const r = applyProfile({ linkedin: got.url, name: got.name });
      say('Link saved' + (r.filled.indexOf('name') >= 0 ? ', and the name is a guess from the link' : '') + '. Now open the profile, select all and copy (Cmd+A, then Cmd+C), and paste below.', 'good');
    }
    function readText() {
      const v = li.text.value;
      if (!v.trim()) return say('Paste the copied profile first.', 'crit');
      if (NW.linkedin.looksLikeLink(v)) { li.link.value = v.trim(); li.text.value = ''; return readLink(); }
      const p = NW.linkedin.parse(v, li.link.value || f.linkedin.value);
      if (!p.ok) return say('That text does not look like a LinkedIn profile. Copy the whole profile page (Cmd+A, then Cmd+C) and paste again.' + (NW.ai.ready() ? ' Or let Claude read it.' : ''), 'crit');
      report(applyProfile(p), '');
    }
    async function readWithClaude(btn) {
      const v = li.text.value.trim();
      if (!v) return say('Paste the copied profile first.', 'crit');
      say('Claude is reading…', '');
      btn.disabled = true;
      try {
        const d = await NW.ai.json([
          'The text below was copied from one LinkedIn profile page, with page clutter mixed in. Extract that one person. Ignore other people, suggestions and adverts.',
          'Reply with only JSON: {"name": "", "title": current job title, "company": current employer, "location": "", "background": their About text shortened to at most 4 sentences, "career": [{"role": "", "org": "", "from": "YYYY", "to": "YYYY or empty if current"}] newest first, "education": [{"school": "", "degree": "", "year": "graduation year or empty"}]}.',
          'Use only what the text says. Leave a field empty if it is not there. No em dashes.',
          'PASTED TEXT:\n' + v.slice(0, 30000)].join('\n\n'), { task: 'fast', feature: 'linkedin' });
        if (!d || typeof d !== 'object' || Array.isArray(d)) return say('Claude could not find a profile in that text.', 'crit');
        const got = NW.linkedin.fromUrl(li.link.value || f.linkedin.value);
        const str = function (x) { return U.noDash(String(x == null ? '' : x)).trim(); };
        report(applyProfile({
          name: str(d.name), title: str(d.title), company: str(d.company), location: str(d.location), background: str(d.background), linkedin: got ? got.url : '',
          career: (Array.isArray(d.career) ? d.career : []).slice(0, 25).map(function (r) { return { role: str(r && r.role), org: str(r && r.org), from: str(r && r.from).slice(0, 4), to: str(r && r.to).slice(0, 4) }; }),
          education: (Array.isArray(d.education) ? d.education : []).slice(0, 10).map(function (e) { return { school: str(e && e.school), degree: str(e && e.degree), year: str(e && e.year).slice(0, 4) }; })
        }), 'with Claude');
      } catch (e) { say(NW.ai.copyFor(e), 'crit'); }
      finally { btn.disabled = false; }
    }
    li.link.addEventListener('change', readLink);
    li.link.addEventListener('paste', function () { setTimeout(readLink, 0); });
    li.text.addEventListener('paste', function () { setTimeout(readText, 0); });
    const claudeBtn = NW.ai.ready() ? ui.btn('Have Claude read it instead', function () { readWithClaude(claudeBtn); }, { small: true }) : null;
    const liBody = h('div.li-body',
      h('div.li-step', h('span.li-n', '1'), h('div.li-main', ui.field('Profile link', li.link), li.open)),
      h('div.li-step', h('span.li-n', '2'), h('div.li-main', ui.field('Profile text', li.text),
        h('div.row', ui.btn('Fill in the form', readText, { small: true, kind: 'primary' }), claudeBtn))),
      li.status,
      h('p.hint', 'LinkedIn does not let any outside tool read a profile from its link, so copying the page is the one manual step. The text is read on this device and goes nowhere' + (claudeBtn ? ' unless you choose Claude' : '') + '. Text from More, Save to PDF works too.'));
    const liBox = id || opts.title
      ? h('details.li-box', h('summary', 'Fill gaps from LinkedIn'), liBody)
      : h('div.li-box', h('h4', 'Start from LinkedIn'), liBody);
    if (id && c.linkedin) { li.link.value = c.linkedin; const got = NW.linkedin.fromUrl(c.linkedin); if (got) { li.open.href = got.url; li.open.hidden = false; } }

    m.body.appendChild(liBox);
    m.body.appendChild(h('form.form', { onsubmit: function (e) { e.preventDefault(); save(); } },
      h('div.grid2', ui.field('Name', f.name), ui.field('Title', f.title)),
      h('div.grid2', ui.field('Company', f.company), ui.field('Location', f.location)),
      h('div.grid2', ui.field('Segment', f.segment), ui.field('Organization scale', f.orgScale, 'Feeds the seniority score.')),
      h('div.grid2', ui.field('Email', f.email), ui.field('LinkedIn', f.linkedin)),
      h('div.grid2', ui.field('Relationship', f.relationship, 'Known: you have worked together or been in touch. A reply or meeting turns a prospect into known.'), ui.field('Stage', f.stage)),
      h('div.grid2', ui.field('Tier', f.tier), ui.field('Check-in every (days)', f.cadence)),
      h('h4.form-h', 'Professional background'), ui.field('Summary', f.background), career.el,
      h('h4.form-h', 'Education'), edu.el,
      h('h4.form-h', 'Personal notes'), f.personal,
      h('h4.form-h', 'Other information'), h('p.hint', 'Anything else worth keeping: assistant name, conferences, board seats, shared clients.'), custom.el,
      h('h4.form-h', 'Next step'), h('div.grid2', ui.field('What', f.nextText), ui.field('By when', f.nextDate)),
      h('h4.form-h', 'Tags and sources'), ui.field('Tags', f.tags), sources.el,
      h('h4.form-h', 'Seniority override'), h('div.grid2', ui.field('Score (1 to 100)', f.ovScore), ui.field('Reason', f.ovNote)),
      status));

    function save() {
      const name = f.name.value.trim();
      if (!name) { status.textContent = 'A name is required.'; f.name.focus(); return; }
      const row = Object.assign({}, c, {
        name: name, title: f.title.value.trim(), company: f.company.value.trim(), segment: f.segment.value,
        orgScale: f.orgScale.value ? Number(f.orgScale.value) : '', location: f.location.value.trim(), email: f.email.value.trim(), linkedin: f.linkedin.value.trim(),
        tier: f.tier.value, stage: f.stage.value, relationship: f.relationship.value, cadenceDays: f.cadence.value ? Number(f.cadence.value) : '',
        tags: f.tags.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean),
        background: f.background.value.trim(), personal: f.personal.value.trim(),
        career: career.value(), education: edu.value(), custom: custom.value(), sources: sources.value(),
        nextStep: f.nextText.value.trim() ? { text: f.nextText.value.trim(), date: f.nextDate.value || '' } : null,
        seniorityOverride: f.ovScore.value ? { score: Number(f.ovScore.value), note: f.ovNote.value.trim() } : null
      });
      NW.store.saveContact(row).then(function (newId) {
        if (opts.onSaved) opts.onSaved(newId);
        if (!id && NW.detail && !opts.stay) NW.detail.open(newId);
      });
      ui.toast(id ? 'Saved' : name + ' added');
      m.close();
    }

    if (id) {
      m.foot.appendChild(ui.btn('Delete contact', async function () {
        const ok = await ui.confirm({ title: 'Delete ' + c.name + '?', text: 'This removes the contact along with their notes, links and updates. It cannot be undone.', ok: 'Delete', danger: true });
        if (!ok) return;
        if (NW.detail) NW.detail.close();
        NW.store.deleteContact(id);
        m.close();
      }, { kind: 'danger-quiet' }));
      m.foot.appendChild(h('span.spacer'));
    }
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn(opts.saveLabel || (id ? 'Save changes' : 'Add contact'), save, { kind: 'primary' }));
  }

  // Load an I-Net backup or data file. Empty device: load it. Otherwise ask: replace, or merge keeping the newer of each record.
  async function restoreBackup(doc) {
    if (!NW.store.valid(doc)) return { ok: false, text: 'That file is not an I-Net backup.' };
    const empty = NW.store.isEmpty();
    const replace = !empty && await ui.confirm({ title: 'Replace or merge?', text: 'The backup holds ' + U.plural(doc.contacts.length, 'contact') + '. Replace discards what is here now and uses the backup. Cancel merges the two, keeping the newer version of each record.', ok: 'Replace everything', danger: true });
    NW.store.importAll(doc, replace || empty ? 'replace' : 'merge');
    return { ok: true, text: 'Backup loaded: ' + U.plural(NW.store.counts().contacts, 'contact') + ' now on this device.' };
  }
  function asBackup(text) {
    const t = String(text || '').trim();
    if (t.charAt(0) !== '{') return null;
    try { const d = JSON.parse(t); return NW.store.valid(d) ? d : null; } catch (e) { return null; }
  }

  function openImport() {
    const m = ui.modal({ title: 'Import from a spreadsheet', wide: true });
    const paste = ui.area('', { rows: 8, placeholder: 'Copy your rows in Excel or Google Sheets, header row included, and paste them here. CSV text works too.' });
    const file = h('input', { type: 'file', accept: '.csv,.tsv,.txt,.json,text/csv,text/plain,application/json' });
    const only = ui.input('', { placeholder: 'e.g. insurance, underwriting, Chubb, Marsh' });
    const preview = h('div.import-preview');
    let found = [];
    function byName() { const map = new Map(); NW.store.contacts().forEach(function (c) { map.set(U.norm(c.name), c); }); return map; }
    function refresh() {
      NW.clear(preview);
      found = [];
      importBtn.disabled = true;
      if (!paste.value.trim()) return;
      const backup = asBackup(paste.value);
      if (backup) {
        // A backup or the starter file, not a spreadsheet: hand it to the restore routine.
        preview.appendChild(h('div.import-map', h('strong', 'This is an I-Net backup file, not a spreadsheet.'),
          h('p.hint', 'It holds ' + U.plural(backup.contacts.length, 'contact') + ' plus their notes, links, opportunities and firms. Restore it to load all of that.'),
          h('div.row', ui.btn('Restore this backup', async function () {
            const r = await restoreBackup(backup);
            ui.toast(r.text, r.ok ? '' : 'crit');
            if (r.ok) m.close();
          }, { kind: 'primary', small: true }))));
        return;
      }
      const parsed = NW.importer.parse(paste.value);
      const mapping = NW.importer.mapHeaders(parsed.headers);
      const all = NW.importer.toContacts(parsed, mapping);
      const terms = only.value.toLowerCase().split(',').map(function (t) { return t.trim(); }).filter(Boolean);
      found = !terms.length ? all : all.filter(function (c) {
        const hay = [c.name, c.title, c.company].join(' ').toLowerCase();
        return terms.some(function (t) { return hay.indexOf(t) >= 0; });
      });
      const existing = byName();
      const dupes = found.filter(function (c) { return existing.has(U.norm(c.name)); });
      const links = dupes.filter(function (c) { return c.linkedin && !existing.get(U.norm(c.name)).linkedin; }).length;
      const fresh = found.length - dupes.length;
      preview.appendChild(h('div.import-map',
        h('strong', U.plural(found.length, 'contact') + (terms.length ? ' match, out of ' + all.length : ' found')),
        dupes.length ? h('span.muted', ' · ' + dupes.length + ' already in your list will be skipped' + (links ? ' (' + links + ' will get their LinkedIn link added)' : '')) : null,
        parsed.linkedin ? h('p.hint', 'This is a LinkedIn connections export. People come in as tier C, on the radar, tagged "LinkedIn connection", so they stay off your weekly queue until you promote them.') : null,
        fresh > 300 ? h('p.hint', fresh + ' is a lot for a working list. The map and warm paths read best with the people who matter, so consider narrowing it with the box above.') : null,
        h('ul', parsed.headers.map(function (hd, i) {
          return h('li', h('code', hd || '(blank)'), ' → ', mapping[i] ? h('span', mapping[i] === 'notes' ? 'a note on the timeline' : mapping[i]) : h('span.muted', 'kept as an extra field'));
        }))));
      importBtn.disabled = !(fresh || links);
    }
    paste.addEventListener('input', U.debounce(refresh, 250));
    only.addEventListener('input', U.debounce(refresh, 250));
    file.addEventListener('change', function () {
      const fl = file.files && file.files[0];
      if (!fl) return;
      const r = new FileReader();
      r.onload = function () { paste.value = String(r.result || ''); refresh(); };
      r.readAsText(fl);
    });
    m.body.appendChild(h('div.form',
      h('p.muted', 'Columns named Name, Title, Company, Email, LinkedIn, Location, Segment, Tier, Stage, Background, Education, Personal, Notes and Tags are recognized. Every other column is kept as an extra field on the contact.'),
      h('p.muted', 'To bring in your LinkedIn connections, ask LinkedIn for a copy of your data (Settings, Data privacy, Get a copy of your data, Connections) and choose the Connections.csv file it sends you.'),
      ui.field('Paste rows', paste), ui.field('Or choose a CSV file', file),
      ui.field('Only bring in rows that mention (optional)', only, 'Comma separated. Checked against name, title and company.'), preview));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    const importBtn = ui.btn('Import', function () {
      const existing = byName();
      let n = 0, linked = 0;
      found.forEach(function (c) {
        const twin = existing.get(U.norm(c.name));
        if (twin) {
          // Already in the list: the one safe thing to add is a missing LinkedIn link.
          if (c.linkedin && !twin.linkedin) { twin.linkedin = c.linkedin; NW.store.patchContact(twin.id, { linkedin: c.linkedin }); linked++; }
          return;
        }
        existing.set(U.norm(c.name), c);
        const notes = c._notes || [];
        delete c._notes;
        c.id = NW.store.newContactId(c.name);
        NW.store.saveContact(c);
        notes.forEach(function (t) { NW.store.addActivity({ contactId: c.id, type: 'note', text: t }); });
        n++;
      });
      ui.toast(U.plural(n, 'contact') + ' imported' + (linked ? ', ' + U.plural(linked, 'link') + ' added' : ''));
      m.close();
    }, { kind: 'primary', disabled: true });
    m.foot.appendChild(importBtn);
  }

  function openEdge(fromId, edge) {
    const e = edge ? U.clone(edge) : { a: fromId || '', b: '', type: 'worked_together', strength: 4 };
    const m = ui.modal({ title: edge ? 'Edit link' : 'Link two people' });
    const people = NW.store.contacts().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return [c.id, c.name]; });
    const a = ui.select([['', 'Choose']].concat(people), e.a);
    const b = ui.select([['', 'Choose']].concat(people), e.b);
    const types = Object.keys(C.EDGE_TYPES).filter(function (k) { return !C.EDGE_TYPES[k].internal; }).map(function (k) { return [k, C.EDGE_TYPES[k].label]; });
    const type = ui.select(types, e.type);
    const strength = ui.select([[5, '5 · Very close'], [4, '4 · Strong'], [3, '3 · Solid'], [2, '2 · Light'], [1, '1 · Faint']], e.strength);
    const context = ui.input(e.context, { placeholder: 'e.g. Both on the Chubb technology leadership team, 2019 to 2022' });
    const status = h('div.draft-status', { role: 'status' });
    type.addEventListener('change', function () { strength.value = String(C.EDGE_TYPES[type.value].strength); });
    m.body.appendChild(h('div.form',
      h('div.grid2', ui.field('Person', a), ui.field('Is linked to', b)),
      h('div.grid2', ui.field('How', type, 'For "Reports to", the first person reports to the second.'), ui.field('Strength', strength)),
      ui.field('Context', context), status));
    if (edge) {
      m.foot.appendChild(ui.btn('Remove link', function () { NW.store.deleteEdge(edge.id); m.close(); }, { kind: 'danger-quiet' }));
      m.foot.appendChild(h('span.spacer'));
    }
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn('Save link', function () {
      if (!a.value || !b.value || a.value === b.value) { status.textContent = 'Choose two different people.'; return; }
      NW.store.saveEdge(Object.assign({}, e, { a: a.value, b: b.value, type: type.value, strength: Number(strength.value), context: context.value.trim(), source: e.source || 'manual' }));
      ui.toast('Link saved');
      m.close();
    }, { kind: 'primary' }));
  }

  // Hand a generated file to the browser. Falls back to a copy box where downloads are blocked.
  function download(filename, text, mime) {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain' }));
      const a = h('a', { href: url, download: filename, style: { display: 'none' } });
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
      ui.toast('Saved ' + filename);
    } catch (e) {
      const m = ui.modal({ title: filename, wide: true });
      m.body.appendChild(h('div.form', h('p.muted', 'Copy this text and save it yourself.'), ui.area(text, { rows: 14, readonly: true })));
      m.foot.appendChild(ui.btn('Copy', function () { ui.copy(text); }, { kind: 'primary' }));
    }
  }
  function exportCsv() { download('network-contacts-' + U.today() + '.csv', NW.importer.contactsCsv(), 'text/csv'); }
  function exportBackup() { download('inet-backup-' + U.today() + '.json', JSON.stringify(NW.store.snapshot(), null, 1), 'application/json'); }

  NW.forms = { openContact: openContact, openImport: openImport, openEdge: openEdge, exportCsv: exportCsv, exportBackup: exportBackup, download: download, restoreBackup: restoreBackup };
})(window.NW);
