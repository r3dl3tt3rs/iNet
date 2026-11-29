/* One-click writing: intro email, check-in note, forwardable intro request, pre-meeting brief.
   Each kind is one entry in KINDS (prompt builder + fallback template), so adding a new
   kind of draft means adding one entry. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;

  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
  function jsonSpec() { return 'Reply with only a JSON object: {"subject": string, "body": string, "why": string}. "why" is one sentence on the angle you chose. Use \\n for line breaks in "body".'; }
  function common(steer) {
    return [NW.ai.today(), NW.ai.context.voice(),
      'Use only the facts given below. Do not invent facts about either person, and do not name my clients.',
      steer ? 'Extra instruction from me: ' + steer : ''].filter(Boolean).join('\n\n');
  }

  const KINDS = {
    intro: {
      title: function (c) { return 'Intro email to ' + c.name; },
      email: true,
      prompt: function (ctx, steer) {
        const v = NW.store.settings().voice;
        return ['Draft a first-contact email from me to the contact below. Write as me, in the first person.',
          'Body length: ' + v.introWords + ' words. Add a short subject line.',
          'Shape: open with something specific and current about them (a role change, a public statement, or shared ground). Use the one proof point of mine that best fits what they are likely working on. Close with a light ask, such as a 15-minute call or coffee.',
          common(steer), NW.ai.context.me(), NW.ai.context.contact(ctx.contact), jsonSpec()].join('\n\n');
      },
      fallback: function (ctx) {
        const c = ctx.contact, me = NW.store.settings().me;
        return { subject: 'Hello from ' + (me.name || 'a fellow insurance person'),
          body: 'Hi ' + firstName(c.name) + ',\n\nI ' + (me.title ? 'am ' + me.title + (me.company ? ' at ' + me.company : '') : 'work in insurance') +
            ' and have been following your work' + (c.company ? ' at ' + c.company : '') + '. [One specific thing about them.]\n\n[One proof point that fits their agenda.]\n\nWould you be open to a 15-minute call in the next few weeks?\n\n' + (NW.store.settings().voice.signoff || me.name || ''),
          why: 'Template. Fill in the bracketed parts.' };
      }
    },
    checkin: {
      title: function (c) { return 'Check-in note to ' + c.name; },
      email: true,
      prompt: function (ctx, steer) {
        const v = NW.store.settings().voice;
        return ['Draft a short check-in note from me to the contact below. We are already in touch, so this is a follow-up, not an introduction. Write as me.',
          'Body length: ' + v.checkinWords + ' words. Add a short subject line.',
          'Shape: pick up from our most recent exchange in the history. Give them a real reason for the note: recent news about them, something useful I can offer, or a next step we discussed. If my last message got no reply, make this a graceful nudge that adds something new. Keep any ask light.',
          common(steer), NW.ai.context.me(), NW.ai.context.contact(ctx.contact, { history: 10 }), jsonSpec()].join('\n\n');
      },
      fallback: function (ctx) {
        const c = ctx.contact;
        return { subject: 'Checking in', body: 'Hi ' + firstName(c.name) + ',\n\n[Reference your last exchange.] [Share something useful or note their recent news.]\n\nWould be good to catch up when you have a moment.\n\n' + (NW.store.settings().voice.signoff || NW.store.settings().me.name || ''),
          why: 'Template. Fill in the bracketed parts.' };
      }
    },
    ask: {
      title: function (c, ctx) { return 'Intro request to ' + ctx.via.name; },
      email: true,
      to: function (ctx) { return ctx.via; },
      prompt: function (ctx, steer) {
        return ['Draft a note from me asking ' + ctx.via.name + ' to introduce me to ' + ctx.contact.name + '. Write as me.',
          'Two parts in "body", separated by a blank line and the line "Forwardable note:". Part one: 40 to 60 words to ' + firstName(ctx.via.name) + ', making it easy to say yes or no. Part two: a 50 to 70 word blurb written so ' + firstName(ctx.via.name) + ' can forward it unchanged: who I am, why ' + firstName(ctx.contact.name) + ' specifically, and a light ask.',
          'How they are connected: ' + ctx.route,
          common(steer), NW.ai.context.me(),
          'THE PERSON I AM ASKING\n' + NW.ai.context.contact(ctx.via).replace(/^CONTACT\n/, ''),
          'THE PERSON I WANT TO MEET\n' + NW.ai.context.contact(ctx.contact).replace(/^CONTACT\n/, ''), jsonSpec()].join('\n\n');
      },
      fallback: function (ctx) {
        return { subject: 'Quick favor: intro to ' + ctx.contact.name + '?',
          body: 'Hi ' + firstName(ctx.via.name) + ',\n\nWould you be comfortable introducing me to ' + ctx.contact.name + (ctx.contact.company ? ' at ' + ctx.contact.company : '') + '? No problem at all if not.\n\nForwardable note:\n\n[Who you are, why them, and a light ask.]',
          why: 'Template. Fill in the bracketed part.' };
      }
    },
    brief: {
      title: function (c) { return 'Brief: ' + c.name; },
      email: false,
      prompt: function (ctx, steer) {
        return ['Write a one-page brief I can read in two minutes before talking to the contact below.',
          'Plain text. Use exactly these section headings, each on its own line starting with "## ": Who they are / Where we stand / What is new / Give and take / Two things to raise. Short bullets starting with "- ". Under 230 words in total.',
          '"Two things to raise" must be specific to them and tie to my proof points or shared ground. If a section has nothing to report, say so in a few words.',
          common(steer), NW.ai.context.me(), NW.ai.context.contact(ctx.contact, { history: 12 })].join('\n\n');
      },
      fallback: function (ctx) {
        const c = ctx.contact, hh = NW.health.forContact(c), sen = NW.seniority.assess(c);
        const acts = NW.store.activitiesFor(c.id);
        const news = acts.filter(function (a) { return a.type === 'news'; }).slice(0, 3);
        const hist = acts.filter(function (a) { return a.type !== 'news' && a.type !== 'draft'; }).slice(0, 4);
        const ground = NW.graph.sharedGround(c.id);
        return { body: ['## Who they are', '- ' + [c.title, c.company].filter(Boolean).join(', '), '- Industry seniority ' + sen.score + ' of 100 (' + sen.band + ')',
          c.background ? '- ' + c.background : '', '## Where we stand', '- ' + C.stage(c.stage).label + (hh.lastTouch ? ', last contact ' + U.ago(hh.lastTouch.date) : ', no contact logged'),
          hist.map(function (a) { return '- ' + U.fmtDate(a.date) + ': ' + String(a.text || '').slice(0, 160); }).join('\n'),
          '## What is new', news.length ? news.map(function (a) { return '- ' + U.fmtDate(a.date) + ': ' + a.text; }).join('\n') : '- Nothing logged',
          '## Give and take', '- ' + (hh.favor === 0 ? 'Even' : hh.favor > 0 ? 'You have done more for them' : 'You owe them one'),
          '## Two things to raise', ground.length ? '- ' + ground[0] : '- [Add a talking point]', '- [Add a talking point]'].filter(Boolean).join('\n') };
      }
    }
  };

  function open(kind, ctx) {
    const K = KINDS[kind];
    const c = ctx.contact;
    const to = K.to ? K.to(ctx) : c;
    const m = ui.modal({ title: K.title(c, ctx), wide: true });
    const status = h('div.draft-status', { role: 'status' });
    const steer = ui.input('', { placeholder: 'Optional: an angle or instruction, e.g. "mention the Chicago years"' });
    const subject = ui.input('');
    const body = ui.area('', { rows: K.email ? 12 : 16 });
    const briefView = h('div.brief-view');
    const why = h('div.hint');
    let ctl = null, current = null;

    function show(d, note) {
      current = d;
      if (K.email) { subject.value = U.noDash(d.subject || ''); body.value = U.noDash(d.body || ''); why.textContent = d.why || ''; }
      else { body.value = U.noDash(d.body || ''); NW.clear(briefView).appendChild(ui.prose(body.value)); }
      status.textContent = note || '';
    }
    async function generate() {
      if (ctl) ctl.abort();
      if (!NW.ai.ready()) { show(K.fallback(ctx), 'Add your Claude API key in Settings for written drafts. This is a starting template.'); return; }
      ctl = new AbortController();
      const mine = ctl;
      status.textContent = 'Claude is writing…';
      genBtn.disabled = true;
      try {
        if (K.email) {
          const d = await NW.ai.json(K.prompt(ctx, steer.value.trim()), { signal: mine.signal, feature: kind === 'brief' ? 'brief' : 'draft' });
          if (!d || typeof d !== 'object' || !d.body) throw { code: 'invalid_json' };
          show({ subject: String(d.subject || ''), body: String(d.body), why: String(d.why || '') });
        } else {
          const r = await NW.ai.text(K.prompt(ctx, steer.value.trim()), {
            signal: mine.signal, feature: 'brief',
            onText: function (u) { body.value = U.noDash(u.text); NW.clear(briefView).appendChild(ui.prose(body.value)); }
          });
          show({ body: r.text }, r.truncated ? 'Cut short. Ask for less at a time.' : '');
        }
      } catch (e) {
        if (e && e.code === 'cancelled') return;
        if (!current) show(K.fallback(ctx), (NW.ai.copyFor(e) || '') + ' Here is a starting template instead.');
        else status.textContent = NW.ai.copyFor(e);
      } finally {
        if (ctl === mine) { ctl = null; genBtn.disabled = false; }
      }
    }
    function fullText() { return K.email ? 'Subject: ' + subject.value + '\n\n' + body.value : body.value; }

    const genBtn = ui.btn('Rewrite', generate, { icon: 'updates' });
    const firm = NW.firms.get(C.orgKey(to.company));
    const caution = firm && firm.rec && firm.rec.caution;
    m.body.appendChild(h('div.draft',
      h('div.draft-meta', ui.avatar(to, 36), h('div', h('strong', to.name), h('div.muted', ui.personLine(to)))),
      caution ? h('div.caution', h('span.k', 'Before you send'), h('span', caution)) : null,
      K.email ? ui.field('Subject', subject) : null,
      K.email ? ui.field('Message', body) : briefView,
      why, status,
      h('div.steer', ui.field('Steer the next version', steer), genBtn)));

    if (K.email) {
      const addr = to.email || '';
      const mailLink = h('a.btn', { href: 'mailto:' + encodeURIComponent(addr), target: '_blank', rel: 'noopener' }, ui.icon('mail'), h('span', 'Open in mail'));
      mailLink.addEventListener('click', function () {
        mailLink.href = 'mailto:' + addr + '?subject=' + encodeURIComponent(subject.value) + '&body=' + encodeURIComponent(body.value);
      });
      m.foot.appendChild(h('div.foot-note', addr ? 'To: ' + addr : 'No email on file for ' + firstName(to.name) + '. Copy the text into your mail app.'));
      if (addr) m.foot.appendChild(mailLink);
      m.foot.appendChild(ui.btn('Save draft', function () {
        NW.store.addActivity({ contactId: to.id, type: 'draft', text: fullText(), meta: { kind: kind, about: c.id } });
        ui.toast('Draft saved to ' + firstName(to.name) + "'s timeline");
      }));
      m.foot.appendChild(ui.btn('I sent it', function () {
        NW.store.addActivity({ contactId: to.id, type: 'email_out', text: (kind === 'ask' ? 'Asked for an intro to ' + c.name + '. ' : '') + 'Subject: ' + subject.value + '\n\n' + body.value, meta: { kind: kind, about: c.id } });
        ui.toast('Logged as sent');
        m.close();
      }, { title: 'Logs this as an email you sent. Nothing is sent from here.' }));
    } else {
      m.foot.appendChild(ui.btn('Save to timeline', function () {
        NW.store.addActivity({ contactId: c.id, type: 'note', text: 'Brief\n' + body.value });
        ui.toast('Brief saved');
      }));
    }
    m.foot.appendChild(ui.btn('Copy', function () { ui.copy(fullText()); }, { kind: 'primary' }));
    generate();
    return m;
  }

  NW.drafts = {
    intro: function (id) { const c = NW.store.contact(id); if (c) open('intro', { contact: c }); },
    checkin: function (id) { const c = NW.store.contact(id); if (c) open('checkin', { contact: c }); },
    brief: function (id) { const c = NW.store.contact(id); if (c) open('brief', { contact: c }); },
    ask: function (viaId, targetId, route) {
      const via = NW.store.contact(viaId), c = NW.store.contact(targetId);
      if (via && c) open('ask', { contact: c, via: via, route: route || '' });
    },
    // The right opener for where the relationship stands.
    best: function (id) {
      const c = NW.store.contact(id);
      if (!c) return;
      if (C.stage(c.stage).rel === 0) NW.drafts.intro(id); else NW.drafts.checkin(id);
    },
    KINDS: KINDS
  };
})(window.NW);
