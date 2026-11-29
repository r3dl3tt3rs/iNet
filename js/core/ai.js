/* The connection to Claude. Calls the Claude API directly from this device with your own API key
   (set in Settings). Three calls: text() for prose, json() for structured answers, search() for
   answers that need a live web search. Each prompt carries its own instructions and data. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const ENDPOINT = 'https://api.anthropic.com/v1/messages';
  const MODELS = 'https://api.anthropic.com/v1/models';
  const VERSION = '2026-10-21';
  const SEARCH_TOOL = 'web_search_20250305';

  function key() {
    const d = NW.device.get();
    return d.apiKey || (NW.store.ready() && NW.store.settings().shared.apiKey) || '';
  }
  function headers() {
    return { 'authorization': 'Bearer ' + key(), 'anthropic-version': VERSION, 'content-type': 'application/json',
             'anthropic-dangerous-direct-browser-access': 'true' };
  }

  const COPY = {
    cancelled: '',
    no_key: 'Add your Claude API key in Settings to use this.',
    bad_key: 'Claude rejected the API key. Check it in Settings.',
    browser_blocked: 'This Claude organization does not allow calls from a browser. Use a key from a personal Console organization.',
    no_credit: 'Your Claude API credit has run out. Add credit in the Claude Console.',
    rate_limited: 'Claude is rate limiting this key. Wait a minute and try again.',
    overloaded: 'Claude is busy right now. Try again shortly.',
    offline: 'Could not reach Claude. Check your connection.',
    invalid_json: "Claude's answer could not be read, even after a repair pass. The raw answer is saved in Settings, Claude.",
    too_large: 'That is too much text to send at once. Trim it and try again.'
  };
  function copyFor(e) {
    const code = e && e.code;
    if (Object.prototype.hasOwnProperty.call(COPY, code)) return COPY[code];
    return 'Claude returned an error' + (e && e.message ? ': ' + e.message : '.');
  }
  function fail(code, message) { return { code: code, message: message || '' }; }

  async function request(url, init) {
    if (!key()) throw fail('no_key');
    let res;
    try { res = await fetch(url, init); }
    catch (e) { throw (e && e.name === 'AbortError') ? fail('cancelled') : fail('offline'); }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (res.ok) return data;
    const msg = (data && data.error && data.error.message) || ('HTTP ' + res.status);
    if (res.status === 401) throw fail(/CORS requests are not allowed/i.test(msg) ? 'browser_blocked' : 'bad_key', msg);
    if (res.status === 413) throw fail('too_large', msg);
    if (res.status === 429) throw fail('rate_limited', msg);
    if (res.status === 529 || res.status >= 500) throw fail('overloaded', msg);
    if (/credit balance/i.test(msg)) throw fail('no_credit', msg);
    throw fail('api_error', msg);
  }
  async function send(body, opts) {
    opts = opts || {};
    const msg = await request(ENDPOINT, { method: 'POST', headers: headers(), body: JSON.stringify(body), signal: opts.signal });
    const u = (msg && msg.usage) || {};
    NW.device.countUsage({ tokensIn: u.input_tokens || 0, tokensOut: u.output_tokens || 0,
                           searches: (u.server_tool_use && u.server_tool_use.web_search_requests) || 0 });
    if (NW.spend) NW.spend.record(body.model, opts.feature || (opts.task === 'deep' ? 'radar' : 'other'), u);
    return msg || {};
  }
  function textOf(msg) {
    return (msg.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  }
  // Find the JSON in an answer that may carry prose, fences or stray brackets around it.
  function parseJson(text) {
    text = String(text || '');
    const tries = [text];
    const fences = /```(?:json)?\s*([\s\S]*?)```/g;
    let m;
    while ((m = fences.exec(text))) tries.push(m[1]);
    for (let i = 0; i < tries.length; i++) { try { return JSON.parse(tries[i].trim()); } catch (e) {} }
    // Every opening bracket, against the last few closing brackets: prose like "see [1]" or a
    // trailing "{note}" no longer derails the slice.
    const opens = [], closes = [];
    for (let i = 0; i < text.length && opens.length < 60; i++) if (text[i] === '{' || text[i] === '[') opens.push(i);
    for (let i = text.length - 1; i >= 0 && closes.length < 12; i--) if (text[i] === '}' || text[i] === ']') closes.push(i);
    for (let a = 0; a < opens.length; a++) {
      for (let b = 0; b < closes.length; b++) {
        if (closes[b] <= opens[a] || (text[opens[a]] === '{') !== (text[closes[b]] === '}')) continue;
        try { return JSON.parse(text.slice(opens[a], closes[b] + 1)); } catch (e) {}
      }
    }
    throw fail('invalid_json', text.slice(0, 200));
  }

  // The model for a kind of job: the per-task choice in Settings, else the task default, else the main model.
  function modelFor(task) {
    const d = NW.device.get(), t = C.MODEL_TASKS[task || 'standard'] || C.MODEL_TASKS.standard;
    return ((d.models || {})[task] || t.def || d.model);
  }
  async function text(prompt, opts) {
    opts = opts || {};
    const msg = await send({ model: modelFor(opts.task), max_tokens: opts.maxTokens || 1500, messages: [{ role: 'user', content: prompt }] }, opts);
    const t = textOf(msg);
    if (opts.onText && t) opts.onText({ text: t, delta: t });
    return { text: t, truncated: msg.stop_reason === 'max_tokens' };
  }
  async function json(prompt, opts) {
    const r = await text(prompt + '\n\nYour reply is parsed by a program. Output the JSON and nothing else.', opts);
    return parseJson(r.text);
  }
  // A turn that may search the web. Returns the final prose, the pages cited, and how many searches ran.
  async function search(prompt, opts) {
    opts = opts || {};
    const messages = [{ role: 'user', content: prompt }];
    const tools = [{ type: SEARCH_TOOL, name: 'web_search', max_uses: opts.maxUses || NW.device.get().maxSearches || 3 }];
    let out = '', searches = 0, stop = '';
    const sources = [];
    for (let round = 0; round < (opts.rounds || 4); round++) {
      const msg = await send({ model: modelFor(opts.task), max_tokens: opts.maxTokens || 3000, messages: messages, tools: tools }, opts);
      (msg.content || []).forEach(function (b) {
        if (b.type === 'text') {
          out += b.text;
          (b.citations || []).forEach(function (c) { if (c.url) sources.push({ url: c.url, title: c.title || c.url }); });
        } else if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
          b.content.forEach(function (r) { if (r.url) sources.push({ url: r.url, title: r.title || r.url }); });
        }
      });
      searches += (msg.usage && msg.usage.server_tool_use && msg.usage.server_tool_use.web_search_requests) || 0;
      stop = msg.stop_reason || '';
      if (msg.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: msg.content });   // resume a paused turn by sending it back unchanged
    }
    // cut: the answer hit the length limit, or the search loop ran out of rounds before finishing.
    return { text: out, sources: sources, searches: searches, stop: stop, cut: stop === 'max_tokens' || stop === 'pause_turn' };
  }

  // A web-search turn whose answer must be JSON. If the answer is cut off or wrapped in prose, a cheap
  // repair call (no searches) recovers it; if that fails too, the raw answer is kept for Settings.
  const BAD = 'nw.badjson';
  async function searchJson(prompt, opts) {
    opts = opts || {};
    const r = await search(prompt + '\n\nYour reply is parsed by a program. Output the JSON once, at the very end, with no prose after it.', opts);
    if (!r.cut) { try { return Object.assign(r, { data: parseJson(r.text), repaired: false }); } catch (e) {} }
    if (!r.text.trim()) { keepBad(opts.feature, r, 'empty answer'); throw fail('invalid_json'); }
    try {
      const fixed = await text([
        'The text below should contain one JSON value, but it is broken: wrapped in prose, or cut off before the end.',
        'Return only the JSON value, valid and complete. Copy every complete item exactly as written. If the end is cut off, drop the last incomplete item and close the brackets. Do not add, invent or change anything else.',
        'TEXT:\n' + r.text.slice(-60000)
      ].join('\n\n'), { task: 'fast', feature: opts.feature, maxTokens: opts.repairTokens || 12000 });
      return Object.assign(r, { data: parseJson(fixed.text), repaired: true });
    } catch (e) {
      if (e && e.code && e.code !== 'invalid_json') throw e;
      keepBad(opts.feature, r, 'repair failed');
      throw fail('invalid_json');
    }
  }
  function keepBad(feature, r, why) {
    try { localStorage.setItem(BAD, JSON.stringify({ at: new Date().toISOString(), feature: feature || '', why: why, stop: r.stop, searches: r.searches, text: String(r.text || '').slice(0, 40000) })); } catch (e) {}
  }
  function lastBad() { try { return JSON.parse(localStorage.getItem(BAD) || 'null'); } catch (e) { return null; } }
  async function test() {
    const msg = await send({ model: NW.device.get().model, max_tokens: 20, messages: [{ role: 'user', content: 'Reply with the single word OK.' }] }, { feature: 'test' });
    return { ok: true, model: msg.model || NW.device.get().model, reply: textOf(msg) };
  }
  async function models() {
    const j = await request(MODELS + '?limit=100', { headers: headers() });
    return ((j && j.data) || []).map(function (m) { return { id: m.id, name: m.display_name || m.id }; });
  }

  // ---- context blocks -------------------------------------------------------
  function lines(arr) { return arr.filter(Boolean).join('\n'); }
  function careerLines(list) {
    return (list || []).map(function (r) {
      const span = [r.from, r.to || (r.from ? 'present' : '')].filter(Boolean).join(' to ');
      return '- ' + [r.role, r.org].filter(Boolean).join(', ') + (span ? ' (' + span + ')' : '');
    }).join('\n');
  }
  function meBlock() {
    const me = NW.store.settings().me;
    return lines([
      'ME',
      'Name: ' + (me.name || 'not given'),
      me.title || me.company ? 'Role: ' + [me.title, me.company].filter(Boolean).join(', ') : '',
      me.location ? 'Based in: ' + me.location : '',
      me.headline ? 'Summary: ' + me.headline : '',
      me.goal ? 'Goal: ' + me.goal : '',
      (me.career || []).length ? 'Career:\n' + careerLines(me.career) : '',
      (me.education || []).length ? 'Education: ' + me.education.map(function (e) { return [e.degree, e.school, e.year].filter(Boolean).join(', '); }).join('; ') : '',
      (me.places || []).length ? 'Places lived: ' + me.places.join('; ') : '',
      (me.proofPoints || []).length ? 'My proof points (use at most one, and only as written):\n' + me.proofPoints.map(function (p) { return '- ' + p; }).join('\n') : ''
    ]);
  }
  function voiceBlock() {
    const v = NW.store.settings().voice;
    return lines([
      'VOICE RULES (follow all of them)',
      (v.rules || []).map(function (r) { return '- ' + r; }).join('\n'),
      v.signoff ? '- Sign off as: ' + v.signoff : ''
    ]);
  }
  function contactBlock(c, opts) {
    opts = opts || {};
    const sen = NW.seniority.assess(c);
    const acts = NW.store.activitiesFor(c.id);
    const news = acts.filter(function (a) { return a.type === 'news'; }).slice(0, 5);
    const history = acts.filter(function (a) { return a.type !== 'news' && a.type !== 'draft'; }).slice(0, opts.history || 8);
    const ground = NW.graph ? NW.graph.sharedGround(c.id) : [];
    const health = NW.health.forContact(c);
    return lines([
      'CONTACT',
      'Name: ' + c.name,
      'Role: ' + [c.title, c.company].filter(Boolean).join(', '),
      'Segment: ' + ((C.SEGMENTS[c.segment] || {}).label || 'Other'),
      c.location ? 'Based in: ' + c.location : '',
      'Industry seniority: ' + sen.score + '/100 (' + sen.band + ')',
      'Relationship stage: ' + C.stage(c.stage).label + (health.lastTouch ? '; last contact ' + health.lastTouch.date : '; no contact logged yet'),
      c.background ? 'Background: ' + c.background : '',
      (c.career || []).length ? 'Career:\n' + careerLines(c.career) : '',
      (c.education || []).length ? 'Education: ' + c.education.map(function (e) { return [e.degree, e.school, e.year].filter(Boolean).join(', '); }).join('; ') : '',
      c.personal ? 'Personal notes: ' + c.personal : '',
      (c.custom || []).length ? 'Other: ' + c.custom.map(function (f) { return f.label + ': ' + f.value; }).join('; ') : '',
      c.nextStep && c.nextStep.text ? 'Planned next step: ' + c.nextStep.text + (c.nextStep.date ? ' (' + c.nextStep.date + ')' : '') : '',
      ground.length ? 'Shared ground with me: ' + ground.join('; ') : '',
      health.favor !== 0 ? 'Give and take: ' + (health.favor > 0 ? 'I have helped them more than they have helped me.' : 'They have helped me more than I have helped them.') : '',
      news.length ? 'Recent news about them:\n' + news.map(function (a) { return '- ' + a.date + ': ' + a.text; }).join('\n') : '',
      history.length ? 'My history with them (newest first):\n' + history.map(function (a) {
        return '- ' + a.date + ' [' + ((C.ACTIVITY[a.type] || {}).label || a.type) + '] ' + String(a.text || '').slice(0, 600);
      }).join('\n') : ''
    ]);
  }

  NW.ai = {
    init: function () { NW.emit('ai'); },
    ready: function () { return !!key(); },
    text: text, json: json, search: search, searchJson: searchJson, lastBad: lastBad, clearBad: function () { try { localStorage.removeItem(BAD); } catch (e) {} }, test: test, models: models, parseJson: parseJson, copyFor: copyFor, modelFor: modelFor,
    context: { me: meBlock, voice: voiceBlock, contact: contactBlock },
    today: function () { return 'Today is ' + U.today() + '.'; }
  };
})(window.NW);
