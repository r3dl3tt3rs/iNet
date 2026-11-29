/* Gmail: logs email with your contacts on their timelines, finds their addresses, and (optionally) has Claude
   summarize new threads for review.

   It reads Gmail straight from this device with the same Google sign-in as Drive, plus Gmail's read-only
   permission. It only ever searches for your contacts. Nothing is sent anywhere except, when summaries are on,
   the text of threads with your contacts to Claude.

   What happens on a check:
     1. Search Gmail for messages to or from each contact's address since the last check (the first check, and
        any contact whose address is new, looks back LOOKBACK_DAYS).
     2. Log one timeline entry per thread, contact, day and direction. Automatic, no Claude. Only real touches
        count: they wrote to you, or you wrote to them. Being copied on someone else's email does not.
     3. Contacts with no address on file are searched by name. An address seen with their exact name is
        offered in Updates for you to accept. Accepting it starts a full look-back for that person.
     4. With summaries on and a Claude key set: each thread with new mail gets a short summary and a
        suggested next step, waiting in Updates.

   Both devices can run it. Entries have fixed ids built from the Gmail thread, so a second run, on either
   device, never doubles anything. The last-check time travels in your data file. */
(function (NW) {
  'use strict';
  const U = NW.util;
  const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
  const EVERY_MS = 3 * 3600 * 1000;      // automatic checks at most this often
  const LOOKBACK_DAYS = 120;              // first check, and new addresses
  const MAX_MESSAGES = 400;               // per check
  const MAX_SUMMARIES = 12;               // per check
  const SUMMARY_DAYS = 30;                // only summarize threads with mail this recent
  const PER_QUERY = 10;                   // contacts per Gmail search
  const SKIP_ADDRESS = /(no-?reply|do-?not-?reply|notifications?@|mailer-daemon|postmaster|calendar-notification|@(.+\.)?(linkedin|google|facebookmail|calendly|zoom|docusign|hubspot|salesforce)\.com$)/i;

  const state = { running: false, progress: '', last: null };   // last: { when, logged, found, summaries, error }
  function emit() { NW.emit('gmail'); }
  function err(code, message) { return { code: code, message: message }; }

  // ---- settings: on/off and the last-check bookkeeping travel in the data file; the permission is per device
  function cfg() { return Object.assign({ on: false, summaries: true, lastRun: 0, after: 0, covered: {} }, (NW.store.state.settings || {}).gmail || {}); }
  async function saveCfg(patch) {
    try { await NW.store.syncNow(); } catch (e) { /* save anyway */ }          // pull first so settings edited elsewhere are not overwritten
    return NW.store.saveSettings({ gmail: Object.assign(cfg(), patch) });
  }
  function granted() { return / ?https:\/\/www\.googleapis\.com\/auth\/gmail\.readonly( |$)/.test(' ' + (NW.device.get().drive.scopes || '') + ' '); }
  function usable() { return NW.device.get().home === 'drive' && NW.homes.drive.hasToken() && granted(); }
  function wanted() { return !!NW.device.get().gmail; }

  // ---- Gmail API ---------------------------------------------------------------------------------
  async function api(path) {
    const d = NW.device.get().drive;
    let res;
    try { res = await fetch(API + path, { headers: { authorization: 'Bearer ' + d.token } }); }
    catch (e) { throw err('offline', 'Could not reach Gmail.'); }
    if (res.status === 401) { NW.homes.drive.signOut(); throw err('needs_auth', 'Google sign-in expired. Reopen the app or reconnect in Settings.'); }
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = (j.error && j.error.message) || ''; } catch (e) {}
      if (/has not been used|is disabled|accessNotConfigured/i.test(msg)) throw err('api_off', 'The Gmail API is not switched on in your Google Cloud project. Enable it there (APIs and services, Library, Gmail API).');
      if (res.status === 403) { NW.device.set({ drive: { scopes: '' } }); throw err('needs_scope', 'Gmail permission is missing on this device. Connect Gmail in Settings.'); }
      throw err('error', 'Gmail said: ' + (msg || res.status));
    }
    return res.json();
  }
  async function pool(items, n, fn) {
    const out = new Array(items.length);
    let i = 0;
    async function worker() { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
    return out;
  }

  // ---- addresses and names ------------------------------------------------------------------------
  function parseAddresses(value) {
    const out = [];
    String(value || '').replace(/\s*("([^"]*)"|[^,<]*?)\s*<([^>]+)>|([^\s,<>]+@[^\s,<>]+)/g, function (m, raw, quoted, inBrackets, bare) {
      const email = String(inBrackets || bare || '').trim().toLowerCase();
      if (email.indexOf('@') > 0) out.push({ email: email, name: String(quoted != null ? quoted : (raw || '')).replace(/^"|"$/g, '').trim() });
      return m;
    });
    return out;
  }
  function tokens(s) { return U.norm(s).split(' ').filter(function (t) { return t.length > 1; }); }
  // "Henderson, Dori" and "Dori Henderson (Brown & Brown)" both match Dori Henderson. A single word never matches.
  function sameName(display, name) {
    let d = String(display || '').replace(/\(.*?\)|\[.*?\]/g, ' ').trim();
    if (/\bvia\b/i.test(d)) return false;
    const parts = d.split(',');
    if (parts.length === 2 && parts[1].trim().split(/\s+/).length <= 2) d = parts[1] + ' ' + parts[0];
    const dt = tokens(d), nt = tokens(name);
    if (nt.length < 2 || dt.length < 2 || dt.length > 5) return false;
    return dt.indexOf(nt[0]) >= 0 && dt.indexOf(nt[nt.length - 1]) >= 0;
  }
  function headerOf(msg, name) {
    const hs = (msg.payload && msg.payload.headers) || [];
    const hit = hs.find(function (x) { return String(x.name).toLowerCase() === name.toLowerCase(); });
    return hit ? hit.value : '';
  }
  function dayOf(ms) { const d = new Date(Number(ms)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function link(threadId) { return 'https://mail.google.com/mail/u/0/#all/' + threadId; }
  function idPart(s) { return String(s).replace(/[^a-zA-Z0-9]+/g, '').slice(0, 40); }

  // ---- reading a thread for a summary -------------------------------------------------------------
  function decode(data) {
    try {
      const bin = atob(String(data).replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    } catch (e) { return ''; }
  }
  function bodyText(part) {
    if (!part) return '';
    if (part.mimeType === 'text/plain' && part.body && part.body.data) return decode(part.body.data);
    const kids = part.parts || [];
    for (let i = 0; i < kids.length; i++) { const t = bodyText(kids[i]); if (t) return t; }
    if (part.mimeType === 'text/html' && part.body && part.body.data) {
      return decode(part.body.data).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
    }
    return '';
  }
  // Keep what this message added; drop quoted history and signatures' long tails.
  function newPart(text) {
    const out = [];
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/^On .{6,200}wrote:\s*$/.test(l.trim()) || /^-{2,}\s*(Original|Forwarded) Message/i.test(l.trim()) || (/^From: .+/.test(l.trim()) && out.length > 2)) break;
      if (/^\s*>/.test(l)) continue;
      out.push(l);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2500);
  }

  // ---- one check -----------------------------------------------------------------------------------
  async function run(opts) {
    opts = opts || {};
    if (state.running) return state.last;
    const g = cfg();
    if (!g.on) return null;
    if (!usable()) { if (opts.manual) throw err('needs_scope', NW.device.get().home !== 'drive' ? 'Gmail works when your data lives in Google Drive.' : 'Connect Gmail on this device first.'); return null; }
    if (!opts.manual && !opts.force && Date.now() - Math.max(g.lastRun || 0, NW.device.get().gmailRun || 0) < EVERY_MS) return null;

    state.running = true; state.progress = 'Looking for email with your contacts…'; emit();
    NW.store.setSource('Gmail');
    NW.device.set({ gmailRun: Date.now() });
    const started = Math.floor(Date.now() / 1000);
    const res = { when: Date.now(), logged: 0, found: 0, summaries: 0, scanned: 0, error: '' };
    try {
      // Who I am, so I can tell sent from received.
      let me = NW.device.get().gmailMe;
      if (!me) { me = ((await api('/profile')).emailAddress || '').toLowerCase(); NW.device.set({ gmailMe: me }); }

      // Who to look for, and from when.
      const lookback = started - LOOKBACK_DAYS * 86400;
      const since = g.after ? g.after - 600 : lookback;
      const contacts = NW.store.contacts();
      const byEmail = new Map();
      contacts.forEach(function (c) { if (c.email) byEmail.set(String(c.email).trim().toLowerCase(), c); });
      const covered = Object.assign({}, g.covered || {});
      const jobs = [];   // { term, after }
      contacts.forEach(function (c) {
        const email = String(c.email || '').trim().toLowerCase();
        if (email) {
          const fresh = covered[c.id] !== email;
          jobs.push({ term: '{from:' + email + ' to:' + email + ' cc:' + email + '}', after: fresh ? lookback : since, key: 'e' });
          covered[c.id] = email;
        } else if (tokens(c.name).length >= 2) {
          // Both words, any order, so "Henderson, Dori" is found as well as "Dori Henderson".
          const n = tokens(c.name).join(' ');
          const fresh = covered[c.id] !== 'name';
          jobs.push({ term: '{from:(' + n + ') to:(' + n + ')}', after: fresh ? lookback : since, key: 'n' });
          covered[c.id] = 'name';
        }
      });

      // Search, a few contacts per query, newest first.
      const groups = {};
      jobs.forEach(function (j) { const k = j.key + j.after; (groups[k] = groups[k] || { after: j.after, terms: [] }).terms.push(j.term); });
      const ids = new Map();
      for (const k of Object.keys(groups)) {
        const gr = groups[k];
        for (let i = 0; i < gr.terms.length && ids.size < MAX_MESSAGES; i += PER_QUERY) {
          const q = '(' + gr.terms.slice(i, i + PER_QUERY).join(' OR ') + ') after:' + gr.after + ' -in:chats -in:spam -in:trash';
          let page = '';
          do {
            const j = await api('/messages?maxResults=100&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + page : ''));
            (j.messages || []).forEach(function (m) { if (ids.size < MAX_MESSAGES) ids.set(m.id, m.threadId); });
            page = j.nextPageToken || '';
          } while (page && ids.size < MAX_MESSAGES);
        }
      }
      state.progress = 'Reading ' + U.plural(ids.size, 'message') + '…'; emit();

      // Headers only: who, when, subject.
      const metas = await pool(Array.from(ids.keys()), 6, function (id) {
        return api('/messages/' + id + '?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject').catch(function (e) { if (e.code === 'needs_auth' || e.code === 'needs_scope' || e.code === 'api_off') throw e; return null; });
      });
      res.scanned = metas.filter(Boolean).length;

      const have = new Set(NW.store.activities().map(function (a) { return a.id; }));
      const haveUpd = new Map(NW.store.updates().map(function (u) { return [u.id, u]; }));
      const nameless = contacts.filter(function (c) { return !c.email && tokens(c.name).length >= 2; });
      const found = new Map();   // contactId -> Map(email -> { n, last, display })
      const touched = new Map(); // threadId -> { contact, last, lastId }
      metas.filter(Boolean).sort(function (a, b) { return Number(a.internalDate) - Number(b.internalDate); }).forEach(function (m) {
        const from = parseAddresses(headerOf(m, 'From'))[0];
        if (!from) return;
        const to = parseAddresses(headerOf(m, 'To')).concat(parseAddresses(headerOf(m, 'Cc')));
        const mine = from.email === me;
        const date = dayOf(m.internalDate);
        const subject = headerOf(m, 'Subject') || '(no subject)';
        // Real touches: they wrote to me, or I wrote to them.
        const people = mine ? to : [from];
        people.forEach(function (p) {
          const c = byEmail.get(p.email);
          if (c) {
            const dir = mine ? 'out' : 'in';
            const id = 'a_gm_' + idPart(m.threadId) + '_' + idPart(c.id) + '_' + date.replace(/-/g, '') + '_' + dir;
            if (!have.has(id)) {
              have.add(id);
              NW.store.addActivity({ id: id, contactId: c.id, type: mine ? 'email_out' : 'email_in', date: date,
                text: subject + (m.snippet ? '. ' + U.noDash(decodeEntities(m.snippet)).slice(0, 220) : ''),
                meta: { source: 'gmail', threadId: m.threadId, sourceUrl: link(m.threadId), sourceTitle: 'Open in Gmail' } });
              res.logged++;
            }
            const t = touched.get(m.threadId);
            if (!t || Number(m.internalDate) >= t.last) touched.set(m.threadId, { contact: c, last: Number(m.internalDate), lastId: m.id, subject: subject });
            return;
          }
          // An address we do not know yet, under the exact name of a contact with no address.
          if (p.email === me || SKIP_ADDRESS.test(p.email) || byEmail.has(p.email)) return;
          nameless.forEach(function (nc) {
            if (!sameName(p.name, nc.name)) return;
            const per = found.get(nc.id) || new Map();
            const f = per.get(p.email) || { n: 0, last: '', display: p.name };
            f.n++; if (date > f.last) f.last = date;
            per.set(p.email, f); found.set(nc.id, per);
          });
        });
      });

      // Offer found addresses for review: the one seen most often per contact.
      found.forEach(function (per, cid) {
        const c = NW.store.contact(cid);
        if (!c || c.email) return;
        const best = Array.from(per.entries()).sort(function (a, b) { return b[1].n - a[1].n || b[1].last.localeCompare(a[1].last); })[0];
        const id = 'u_gm_email_' + idPart(cid) + '_' + idPart(best[0]);
        if (haveUpd.has(id)) return;
        const others = per.size > 1 ? ' Also seen: ' + Array.from(per.keys()).filter(function (e) { return e !== best[0]; }).slice(0, 3).join(', ') + '.' : '';
        NW.store.saveUpdate({ id: id, contactId: cid, origin: 'gmail_email', date: best[1].last,
          headline: 'Email address found in Gmail',
          detail: best[0] + ' appears on ' + U.plural(best[1].n, 'email') + ' under the name "' + best[1].display + '", most recently ' + U.fmtDate(best[1].last) + '.' + others + ' Accepting it also brings in your email history with ' + c.name.split(' ')[0] + '.',
          changes: { email: best[0] } });
        res.found++;
      });

      // Summaries of threads with new mail.
      const sumOn = g.summaries !== false && NW.ai.ready();
      if (sumOn) {
        const recent = Date.now() - SUMMARY_DAYS * 86400000;
        const threads = Array.from(touched.entries()).filter(function (e) { return e[1].last >= recent && !haveUpd.has('u_gm_sum_' + idPart(e[0]) + '_' + idPart(e[1].lastId)); })
          .sort(function (a, b) { return b[1].last - a[1].last; }).slice(0, MAX_SUMMARIES);
        for (let i = 0; i < threads.length; i++) {
          state.progress = 'Summarizing ' + (i + 1) + ' of ' + threads.length + '…'; emit();
          try { if (await summarize(threads[i][0], threads[i][1], me, haveUpd)) res.summaries++; }
          catch (e) { if (['no_key', 'bad_key', 'no_credit', 'browser_blocked'].indexOf(e.code) >= 0) { res.error = NW.ai.copyFor(e); break; } }
        }
      }

      await saveCfg({ lastRun: Date.now(), after: started, covered: covered });
    } catch (e) {
      res.error = (e && e.message) || 'Gmail check failed.';
      if (e && (e.code === 'needs_auth' || e.code === 'needs_scope')) NW.emit('status');
    } finally {
      NW.store.setSource(null);
      state.running = false; state.progress = ''; state.last = res;
      NW.device.set({ gmailLast: res });
      emit();
    }
    return res;
  }
  function decodeEntities(s) { return String(s || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }

  async function summarize(threadId, t, me, haveUpd) {
    const th = await api('/threads/' + threadId + '?format=full');
    const msgs = (th.messages || []).slice(-8);
    let budget = 9000;
    const parts = [];
    for (let i = msgs.length - 1; i >= 0 && budget > 0; i--) {
      const m = msgs[i];
      const from = parseAddresses(headerOf(m, 'From'))[0] || { email: '', name: '' };
      const who = from.email === me ? 'ME' : (from.name || from.email);
      const body = newPart(bodyText(m.payload)).slice(0, budget);
      budget -= body.length;
      parts.unshift('--- ' + dayOf(m.internalDate) + ' from ' + who + '\n' + body);
    }
    const c = t.contact;
    const d = await NW.ai.json([
      'Summarize this email thread between me and ' + c.name + (c.company ? ' (' + c.company + ')' : '') + ' for my relationship notes.',
      NW.ai.today(),
      'Reply with only JSON: {"headline": under 12 words on what this thread is about, "summary": 2 to 3 plain sentences on what was said, asked or agreed, "nextStep": one short action for me if something is owed or pending, else ""}.',
      'Use only what the thread says. No em dashes. Messages marked ME are mine.',
      'SUBJECT: ' + t.subject,
      'EMAIL THREAD (oldest first):\n' + parts.join('\n\n')].join('\n\n'), { maxTokens: 600, task: 'fast', feature: 'gmail' });
    if (!d || typeof d !== 'object' || !d.summary) return false;
    // A newer summary of the same thread replaces an older one still waiting.
    NW.store.pendingUpdates().forEach(function (u) { if (u.origin === 'gmail_summary' && u.threadId === threadId) NW.store.saveUpdate(Object.assign({}, u, { status: 'superseded', decidedAt: U.today() })); });
    const id = 'u_gm_sum_' + idPart(threadId) + '_' + idPart(t.lastId);
    NW.store.saveUpdate({ id: id, contactId: c.id, origin: 'gmail_summary', threadId: threadId, date: dayOf(t.last),
      headline: U.noDash(String(d.headline || t.subject)).slice(0, 120), detail: U.noDash(String(d.summary)).slice(0, 700),
      nextStep: U.noDash(String(d.nextStep || '')).slice(0, 200),
      sourceUrl: link(threadId), sourceTitle: 'Open in Gmail', changes: {} });
    haveUpd.set(id, true);
    return true;
  }

  // ---- switching it on and off ------------------------------------------------------------------
  function connect() {
    NW.device.set({ gmail: true, gmailNeedsConsent: false });
    if (!cfg().on) NW.store.saveSettings({ gmail: Object.assign(cfg(), { on: true }) });
    // Give the change a moment to reach this device's storage, then go to Google for the permission.
    setTimeout(function () { NW.homes.drive.signIn(false); }, 400);
  }
  function turnOff() {
    NW.device.set({ gmail: false });
    NW.store.saveSettings({ gmail: Object.assign(cfg(), { on: false }) });
    emit();
  }
  function setSummaries(on) { NW.store.saveSettings({ gmail: Object.assign(cfg(), { summaries: !!on }) }); }

  // Called when the app opens and when it comes back to the front.
  let triedSilent = false;
  function maybeRun(atBoot) {
    if (!NW.store.ready()) return;
    const g = cfg();
    if (g.on && !wanted() && !NW.device.get().gmailNeedsConsent) NW.device.set({ gmail: true });   // switched on from the other device
    if (!g.on || NW.device.get().home !== 'drive' || !navigator.onLine) return;
    if (NW.homes.drive.hasToken() && !granted() && wanted() && atBoot && !triedSilent) {
      // First time on this device: one quiet trip to Google picks up the permission given on the other device.
      triedSilent = true;
      try { if (sessionStorage.getItem('nw.gmailAsk')) return; sessionStorage.setItem('nw.gmailAsk', '1'); } catch (e) { return; }
      NW.homes.drive.signIn(true);
      return;
    }
    run({}).catch(function () {});
  }

  NW.gmail = {
    SCOPE: SCOPE, state: state, run: run, maybeRun: maybeRun, connect: connect, turnOff: turnOff, setSummaries: setSummaries,
    config: cfg, granted: granted, usable: usable, wanted: wanted,
    lastResult: function () { return state.last || NW.device.get().gmailLast || null; },
    // exposed for tests
    _parseAddresses: parseAddresses, _sameName: sameName, _newPart: newPart
  };
})(window.NW);
