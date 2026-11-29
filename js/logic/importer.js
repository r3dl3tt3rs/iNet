/* Spreadsheet import. Paste rows copied from Excel or Google Sheets (tab separated) or CSV text.
   Known column headers map to contact fields; anything else is kept as a custom field so nothing is lost.
   LinkedIn's own Connections.csv export is recognized: its notes rows are skipped and its people come in quietly. */
(function (NW) {
  'use strict';
  const C = NW.config, U = NW.util;

  function parse(text) {
    text = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const delim = text.split('\n').slice(0, 12).some(function (l) { return l.indexOf('\t') >= 0; }) ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    const clean = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
    // LinkedIn puts a few notes rows above the real header. Start at the row that names the columns.
    let at = 0;
    for (let i = 0; i < Math.min(clean.length, 12); i++) {
      const cells = clean[i].map(function (c) { return String(c).trim().toLowerCase(); });
      if (cells.indexOf('first name') >= 0 && cells.indexOf('last name') >= 0) { at = i; break; }
    }
    const headers = (clean[at] || []).map(function (h) { return String(h).trim(); });
    const low = headers.map(function (h) { return h.toLowerCase(); });
    return { headers: headers, rows: clean.slice(at + 1), linkedin: low.indexOf('first name') >= 0 && low.indexOf('connected on') >= 0 };
  }

  function mapHeaders(headers) {
    return headers.map(function (h) {
      const n = h.toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
      const field = Object.keys(C.IMPORT_FIELDS).find(function (f) { return C.IMPORT_FIELDS[f].indexOf(n) >= 0; });
      return field || null;
    });
  }

  function pick(map, labels, value) {
    const v = String(value || '').toLowerCase();
    return Object.keys(map).find(function (k) { return k === v || String(labels(k)).toLowerCase() === v; }) || null;
  }
  function guessSegment(v) {
    const s = String(v || '').toLowerCase();
    if (!s) return null;
    if (/carrier|insurer|underwrit|reinsur/.test(s)) return 'carrier';
    if (/mga|wholesal|program/.test(s)) return 'mga';
    if (/broker|agency|distribution/.test(s)) return 'broker';
    if (/insurtech|software|vendor|tech|platform|saas/.test(s)) return 'insurtech';
    if (/consult|advis/.test(s)) return 'consulting';
    if (/\bvc\b|\bpe\b|invest|capital|private equity|venture/.test(s)) return 'investor';
    if (/recruit|search|talent/.test(s)) return 'recruiter';
    return pick(C.SEGMENTS, function (k) { return C.SEGMENTS[k].label; }, s);
  }

  function toContacts(parsed, mapping) {
    const out = [];
    parsed.rows.forEach(function (r) {
      const c = { custom: [], _notes: [] };
      let first = '', last = '';
      parsed.headers.forEach(function (h, i) {
        const v = String(r[i] == null ? '' : r[i]).trim();
        if (!v) return;
        const f = mapping[i];
        if (f === 'first') first = v;
        else if (f === 'last') last = v;
        else if (f === 'segment') c.segment = guessSegment(v) || 'other';
        else if (f === 'tier') { const t = v.toUpperCase().replace(/[^ABC123]/g, '')[0]; c.tier = { 1: 'A', 2: 'B', 3: 'C' }[t] || (C.TIERS[t] ? t : 'B'); }
        else if (f === 'stage') { const st = C.STAGES.find(function (s) { return s.id === v.toLowerCase().replace(/\s+/g, '_') || s.label.toLowerCase() === v.toLowerCase(); }); if (st) c.stage = st.id; else c.custom.push({ label: h, value: v }); }
        else if (f === 'education') c.education = v.split(/\s*[;\n]\s*/).filter(Boolean).map(function (s) { return { school: s, degree: '', year: '' }; });
        else if (f === 'notes') c._notes.push(v);
        else if (f === 'tags') c.tags = v.split(/\s*[,;]\s*/).filter(Boolean);
        else if (f) c[f] = v;
        else c.custom.push({ label: h, value: v });
      });
      if (!c.name) c.name = [first, last].filter(Boolean).join(' ');
      if (!c.name) return;
      const info = C.orgInfo(c.company);
      if (!c.segment) c.segment = info ? info.segment : 'other';
      if (c.linkedin) {
        const li = NW.linkedin && NW.linkedin.fromUrl(c.linkedin);
        if (li) c.linkedin = li.url;
        else if (!/linkedin/i.test(c.linkedin)) { c.custom.push({ label: 'URL', value: c.linkedin }); delete c.linkedin; }   // a "URL" column that is not LinkedIn
      }
      if (parsed.linkedin) {
        // A connection is not yet a relationship to manage: keep them off the weekly queue until promoted.
        if (!c.tier) c.tier = 'C';
        if (!c.stage) c.stage = 'radar';
        c.tags = (c.tags || []).concat(['LinkedIn connection']);
      }
      out.push(c);
    });
    return out;
  }

  function contactsCsv() {
    const cols = ['Name', 'Title', 'Company', 'Segment', 'Tier', 'Stage', 'Seniority', 'Warmth', 'Last contact', 'Location', 'Email', 'LinkedIn', 'Background', 'Education', 'Personal', 'Tags'];
    const lines = [cols.join(',')];
    NW.store.contacts().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (c) {
      const h = NW.health.forContact(c), s = NW.seniority.assess(c);
      lines.push([c.name, c.title, c.company, (C.SEGMENTS[c.segment] || {}).label, c.tier, C.stage(c.stage).label, s.score, h.warmth,
        h.lastTouch ? h.lastTouch.date : '', c.location, c.email, c.linkedin, c.background,
        (c.education || []).map(function (e) { return [e.degree, e.school, e.year].filter(Boolean).join(' '); }).join('; '),
        c.personal, (c.tags || []).join('; ')].map(U.csvCell).join(','));
    });
    return lines.join('\n');
  }

  NW.importer = { parse: parse, mapHeaders: mapHeaders, toContacts: toContacts, contactsCsv: contactsCsv };
})(window.NW);
