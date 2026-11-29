/* LinkedIn intake, with no network calls and no Claude.

   LinkedIn cannot be read from a link by any outside tool (it needs your login, blocks other sites from
   fetching its pages, and its terms forbid scraping tools). So this module does the two things that are possible:
     1. fromUrl(link)   tidy a profile link and guess the person's name from it
     2. parse(text)     read profile text that you copied from the profile page (select all, copy)
                        or from the file LinkedIn makes with More > Save to PDF
   Everything returned is a best guess for you to review in the form. Nothing is saved from here.

   The parser keys on things LinkedIn has kept stable for years: section headings (About, Experience,
   Education) and the date line under each role ("Jan 2023 - Present · 2 yrs 11 mos"). */
(function (NW) {
  'use strict';

  // ---- patterns ---------------------------------------------------------------------------------
  const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const YEAR = '((?:19|20)\\d{2})';
  const SEP = '\\s*(?:-|\\u2013|\\u2014|to)\\s*';
  // "Jan 2023 - Present · 2 yrs 11 mos" (page) or "January 2023 - Present (2 years 11 months)" (PDF)
  const DATE_RE = new RegExp('^(?:' + MON + '\\s+)?' + YEAR + SEP + '(present|current|now|(?:' + MON + '\\s+)?(?:19|20)\\d{2})\\s*(?:[\\u00b7\\u2022|]\\s*[^.]{0,40}|\\([^)]{0,40}\\))?$', 'i');
  const YEARS_RE = new RegExp('^(?:' + MON + '\\s+)?' + YEAR + '(?:' + SEP + '(?:' + MON + '\\s+)?' + YEAR + ')?$', 'i');
  const TYPES = '(?:permanent\\s+|contract\\s+)?(?:full-time|part-time|self-employed|freelance|contract|internship|apprenticeship|seasonal|permanent|temporary)';
  const TYPE_RE = new RegExp('^' + TYPES + '$', 'i');
  const TYPE_TAIL_RE = new RegExp('\\s+[\\u00b7\\u2022]\\s+' + TYPES + '$', 'i');
  const DUR_RE = new RegExp('^(?:' + TYPES + '\\s*[\\u00b7\\u2022]\\s*)?(?:\\d+\\s*(?:yrs?|years?)(?:\\s+\\d+\\s*(?:mos?|months?))?|\\d+\\s*(?:mos?|months?))$', 'i');
  const LOGO_RE = /^(.{2,90}?)\s+logo$/i;
  const ROLE_RE = /\b(chief|officer|president|vp|svp|evp|avp|ceo|cfo|coo|cio|cto|cmo|cro|cdo|cuo|director|manager|head|lead|leader|partner|principal|consultant|analyst|engineer|founder|co-founder|cofounder|owner|advisor|adviser|associate|senior|junior|executive|board|member|specialist|underwriter|broker|actuary|intern|chair|chairman|chairwoman|trustee|counsel|attorney|architect|developer|strategist|supervisor|administrator|coordinator|assistant|representative|agent|producer|adjuster|examiner|investor|fellow|professor|lecturer|researcher|scientist|designer|controller|treasurer|secretary|recruiter|vice)\b/i;
  const GEO_RE = /\b(area|metropolitan|region|united states|united kingdom|usa|u\.s\.|england|scotland|canada|india|germany|france|australia|bermuda|switzerland|singapore|ireland|netherlands|spain|italy|brazil|mexico|japan|china|hong kong|united arab emirates|uae|luxembourg|belgium|sweden|denmark|norway|israel|south africa|new zealand)\b/i;
  const SCHOOL_RE = /\b(university|universit[a-zà-ÿ]+|college|school|institute|institut|academy|polytechnic|conservatory|seminary|insead|wharton|kellogg)\b/i;
  const DEGREE_RE = /\b(bachelor[a-z']*|master[a-z']*|mba|m\.b\.a|bsc?|b\.s\.?c?|ba|b\.a|msc?|m\.s\.?c?|ma|m\.a|ph\.?d|doctor|doctorate|jd|j\.d|juris|llb|llm|md|associate[a-z']*|diploma|certificate|certification|degree|executive education|executive program|bba|b\.b\.a|beng|meng|b\.?tech|m\.?tech|honou?rs)\b/i;

  // Section headings as they appear on the page and in the PDF. Only the first four are read; the rest mark where they end.
  const HEADS = {
    about: ['about', 'summary'],
    experience: ['experience', 'work experience'],
    education: ['education'],
    certs: ['licenses & certifications', 'licenses and certifications', 'certifications'],
    contact: ['contact'],
    other: ['activity', 'featured', 'highlights', 'skills', 'top skills', 'languages', 'recommendations', 'interests', 'volunteering',
      'volunteer experience', 'projects', 'publications', 'honors & awards', 'honors and awards', 'honors-awards', 'courses', 'organizations',
      'patents', 'test scores', 'causes', 'services', 'posts', 'events', 'newsletters', 'groups', 'companies', 'schools', 'top voices',
      'people also viewed', 'people you may know', 'more profiles for you', 'you might like', 'pages for you', 'suggested for you',
      'analytics', 'resources', 'sales insights', 'about this profile', 'profile language', 'public profile & url',
      'explore premium profiles', 'who your viewers also viewed', 'people similar to', 'more activity for you']
  };
  const HEAD_OF = {};
  Object.keys(HEADS).forEach(function (k) { HEADS[k].forEach(function (name) { HEAD_OF[name] = k; }); });

  // Page furniture that gets copied along with the profile.
  const NOISE_EXACT = ['home', 'my network', 'jobs', 'messaging', 'notifications', 'me', 'for business', 'work', 'learning', 'search',
    'skip to search', 'skip to main content', 'keyboard shortcuts', 'close jump menu', 'message', 'follow', 'following', 'connect',
    'more', 'pending', 'contact info', 'open to', 'add profile section', 'enhance profile', 'verified', 'premium', 'influencer',
    'see more', 'show more', 'show less', 'see less', 'view in sales navigator', 'save in sales navigator', 'visit my website',
    'background image', 'cover photo', 'profile photo', 'status is online', 'status is offline', 'status is reachable', 'linkedin'];
  const NOISE_RES = [/^\d+ notifications?( total)?$/i, /new (feed updates )?notifications?/i, /^(try|retry|reactivate) premium/i,
    /^\d[\d,.]*[km]?\+? (connections?|followers?)$/i, /mutual connections?$/i, /^[·\s]*(1st|2nd|3rd\+?)( degree connection)?$/i,
    /^\(?(he\/him|she\/her|they\/them|he\/they|she\/they)[^)]*\)?$/i, /^…\s*(see )?more$/i, /^\.\.\.\s*(see )?more$/i,
    /^show all \d+/i, /^show (all|credential|project|publication)/i, /^see all /i, /^page \d+ of \d+$/i, /^skills:/i, /^\+\d+ skills?$/i,
    /^(grade|activities and societies|activities):/i, /^credential id/i, /^helped me get this job$/i, /profile picture$/i];

  function squash(s) { return String(s || '').replace(/[​-‏﻿]/g, '').replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function key(s) { return s.toLowerCase().replace(/\s+(?:to|-|–|—)\s+/g, ' - '); }
  function isNoise(s) { return NOISE_EXACT.indexOf(s.toLowerCase()) >= 0 || NOISE_RES.some(function (r) { return r.test(s); }); }
  function words(s) { return s.split(/\s+/).filter(Boolean); }
  function sentenceLike(s) { return /[.;:!?]$/.test(s) || /^[•\-*▪●]/.test(s) || /^\d+[.)]\s/.test(s) || s.length > 90 || words(s).length > 12; }
  function hasRole(s) { return ROLE_RE.test(s); }

  function isLocation(s) {
    if (!s || s.length > 80 || /[.;:!?]$/.test(s)) return false;
    if (/[·•]\s*(on-site|hybrid|remote)$/i.test(s) || /^(remote|hybrid|on-site)$/i.test(s)) return true;
    if (GEO_RE.test(s) && words(s).length <= 9) return true;
    if (hasRole(s) || /\d/.test(s) || s.indexOf(',') < 0 || words(s).length > 7) return false;
    return s.split(',').every(function (part) { const n = words(part).length; return n >= 1 && n <= 4; });
  }

  function isNamey(s) {
    const base = s.replace(/\s*\(.*?\)\s*$/, '').replace(/,\s*[A-Z][A-Za-z.\s,-]{0,30}$/, '');
    if (base.length < 3 || base.length > 50 || /[\d@|/·:;!?]/.test(base) || hasRole(base)) return false;
    const w = words(base);
    if (w.length < 2 || w.length > 5) return false;
    return w.every(function (t) { return /^[A-ZÀ-Þ]/.test(t) || /^(de|del|della|der|den|van|von|la|le|di|da|dos|das|bin|al|el|y|e)$/i.test(t); });
  }
  // "Jane Doe, CPCU, ARM (She/Her)" -> "Jane Doe"
  function cleanName(s) {
    return squash(String(s || '').replace(/\s*\(.*?\)\s*$/, '').replace(/,\s*(?:[A-Z][A-Za-z.]{0,7})(?:\s*,\s*[A-Z][A-Za-z.]{0,7})*$/, '').replace(/[^\p{L}\p{M}\s.'’-]/gu, ' '));
  }

  // ---- links --------------------------------------------------------------------------------------
  function nameFromSlug(slug) {
    let t = String(slug || '').split(/[-_]+/).filter(Boolean);
    while (t.length && /\d/.test(t[t.length - 1])) t.pop();          // trailing id, e.g. "jane-doe-1a2b3c4d"
    if (t.length < 2 || t.length > 4 || t.some(function (x) { return /\d/.test(x) || x.length < 2; })) return '';
    return t.map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); }).join(' ');
  }
  function fromUrl(input) {
    const m = /linkedin\.com\/(?:[\w-]+\/)?(?:in|pub)\/([^\/?#\s"'<>)]+)/i.exec(String(input || ''));
    if (!m) return null;
    let slug = m[1];
    try { slug = decodeURIComponent(slug); } catch (e) { /* keep the raw slug */ }
    return { url: 'https://www.linkedin.com/in/' + encodeURIComponent(slug) + '/', slug: slug, name: nameFromSlug(slug) };
  }
  function looksLikeLink(s) { s = String(s || '').trim(); return s.length < 300 && !/\n/.test(s) && /linkedin\.com\//i.test(s); }

  // ---- shared line handling -----------------------------------------------------------------------
  function toLines(text) {
    const raw = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(squash).filter(Boolean);
    const out = [];
    raw.forEach(function (l) { if (!out.length || key(out[out.length - 1]) !== key(l)) out.push(l); });   // the page repeats most lines for screen readers
    return out;
  }
  function headOf(line) { return HEAD_OF[line.toLowerCase().replace(/\s+/g, ' ')] || null; }
  function yearsOf(line) {
    const m = DATE_RE.exec(line);
    if (!m) return null;
    const end = /present|current|now/i.test(m[2]) ? '' : (/((?:19|20)\d{2})/.exec(m[2]) || [])[1] || '';
    return { from: m[1], to: end };
  }

  // ---- experience ---------------------------------------------------------------------------------
  function parseExperience(src, pdf) {
    const L = src.filter(function (l) { return !isNoise(l); });
    const T = L.map(function (l) {
      if (DATE_RE.test(l)) return 'date';
      if (DUR_RE.test(l)) return 'dur';
      if (TYPE_RE.test(l)) return 'type';
      if (LOGO_RE.test(l)) return 'logo';
      return 'text';
    });
    function lastOf(kind, lo, hi) { for (let j = hi - 1; j > lo; j--) if (T[j] === kind) return j; return -1; }
    function texts(lo, hi) { const a = []; for (let j = lo + 1; j < hi; j++) if (T[j] === 'text') a.push(j); return a; }
    function company(s) { return squash(String(s || '').replace(TYPE_TAIL_RE, '')); }
    function companyLike(s) { return !!s && s.length <= 60 && words(s).length <= 8 && !sentenceLike(s) && !hasRole(s) && !isLocation(s); }

    const out = [];
    let group = '', prevEnd = -1;
    for (let i = 0; i < L.length; i++) {
      if (T[i] !== 'date') continue;
      const dur = lastOf('dur', prevEnd, i), logo = lastOf('logo', prevEnd, i);
      let role = '', org = '';
      if (dur >= 0) {
        // Several roles at one company: "Company" / "8 yrs 3 mos" / then each title with its own dates.
        const before = texts(Math.max(prevEnd, logo), dur);
        group = before.length ? company(L[before[before.length - 1]]) : (logo >= 0 ? LOGO_RE.exec(L[logo])[1] : '');
        const after = texts(dur, i);
        role = after.length ? L[after[after.length - 1]] : '';
        org = group;
      } else {
        const av = texts(Math.max(prevEnd, logo), i);
        const last = av.length ? L[av[av.length - 1]] : '', prev = av.length > 1 ? L[av[av.length - 2]] : '';
        if (pdf) {
          // PDF order is Company, Title, dates.
          if (prev && companyLike(prev)) { group = ''; role = last; org = prev; }
          else if (group) { role = last; org = group; }
          else { role = last; org = prev && !sentenceLike(prev) ? prev : ''; }
        } else if (TYPE_TAIL_RE.test(last)) {
          group = ''; org = company(last); role = prev;                         // "Title" / "Company · Full-time" / dates
        } else if (logo >= 0) {
          group = '';
          if (av.length >= 2) { role = L[av[0]]; org = company(L[av[1]]); }
          else { role = last; org = LOGO_RE.exec(L[logo])[1]; }
        } else if (group && !(prev && hasRole(prev) && !hasRole(last) && !sentenceLike(prev) && !sentenceLike(last))) {
          role = last; org = group;                                             // next title in the same company
        } else {
          group = '';
          if (prev && !sentenceLike(prev)) { role = prev; org = company(last); }
          else { role = last; }
        }
      }
      const y = yearsOf(L[i]);
      prevEnd = (T[i + 1] === 'text' && isLocation(L[i + 1]) && T[i + 2] !== 'date') ? i + 1 : i;
      role = squash(role).slice(0, 140); org = squash(org).slice(0, 140);
      if (!role && !org) continue;
      out.push({ role: role, org: org, from: y.from, to: y.to });
    }
    return out;
  }

  // ---- education ----------------------------------------------------------------------------------
  function parseEducation(src) {
    // The PDF writes "Degree, Field · (1995 - 1999)" on one line, sometimes wrapped. Split it into the page's shape.
    const joined = [];
    src.forEach(function (l) {
      const p = joined.length ? joined[joined.length - 1] : '';
      if (p && (p.match(/\(/g) || []).length > (p.match(/\)/g) || []).length) joined[joined.length - 1] = p + ' ' + l;
      else joined.push(l);
    });
    const L = [];
    joined.forEach(function (l) {
      if (isNoise(l) || LOGO_RE.test(l)) return;
      const m = /^(.*?)\s*[·•]?\s*\(([^()]*(?:19|20)\d{2}[^()]*)\)$/.exec(l);
      if (m && YEARS_RE.test(squash(m[2]))) { if (squash(m[1])) L.push(squash(m[1])); L.push(squash(m[2])); }
      else L.push(l);
    });
    const used = L.map(function () { return false; });
    const out = [];
    L.forEach(function (l, i) {
      const m = YEARS_RE.exec(l);
      if (!m || i === 0) return;
      used[i] = true;
      const free = function (j) { return j >= 0 && !used[j] && !YEARS_RE.test(L[j]); };
      if (!free(i - 1)) return;
      let s = i - 1, d = -1;
      const schoolOnly = SCHOOL_RE.test(L[i - 1]) && !DEGREE_RE.test(L[i - 1]);
      if (!schoolOnly && free(i - 2) && !sentenceLike(L[i - 2])) { s = i - 2; d = i - 1; }
      used[s] = true; if (d >= 0) used[d] = true;
      out.push({ at: s, school: L[s], degree: d >= 0 ? L[d] : '', year: m[2] || m[1] });
    });
    // Schools listed without dates.
    L.forEach(function (l, i) {
      if (used[i] || !SCHOOL_RE.test(l) || sentenceLike(l)) return;
      if (DEGREE_RE.test(l) && !/\b(university|college|institute|academy)\b/i.test(l)) return;
      used[i] = true;
      let degree = '';
      if (i + 1 < L.length && !used[i + 1] && DEGREE_RE.test(L[i + 1]) && !sentenceLike(L[i + 1])) { degree = L[i + 1]; used[i + 1] = true; }
      out.push({ at: i, school: l, degree: degree, year: '' });
    });
    return out.sort(function (a, b) { return a.at - b.at; }).map(function (e) {
      return { school: e.school.slice(0, 140), degree: e.degree.slice(0, 140), year: e.year };
    });
  }

  // ---- top of the profile -------------------------------------------------------------------------
  function matchesSlug(line, slugName) {
    if (!slugName) return false;
    const a = words(slugName.toLowerCase()), b = cleanName(line).toLowerCase();
    return a.length >= 2 && b.indexOf(a[0]) >= 0 && b.indexOf(a[a.length - 1]) >= 0 && words(b).length <= 6;
  }
  function topFromPage(top, slugName) {
    const res = { name: '', headline: '', location: '' };
    const anchor = top.findIndex(function (l) { return /contact info$/i.test(l) || /^\d[\d,.]*[km]?\+? (connections?|followers?)$/i.test(l); });
    const card = anchor >= 0 ? top.slice(0, anchor + 1) : top;
    let ni = card.findIndex(function (l) { return matchesSlug(l, slugName) && !isNoise(l); });
    if (ni < 0) {
      const deg = card.findIndex(function (l) { return /^[·\s]*(1st|2nd|3rd\+?)( degree connection)?$/i.test(l); });
      for (let j = deg - 1; j >= 0 && ni < 0; j--) if (!isNoise(card[j])) ni = j;
    }
    if (ni < 0) ni = card.findIndex(function (l) { return !isNoise(l) && isNamey(l); });
    if (ni < 0) return res;
    res.name = cleanName(card[ni]);
    const rest = card.slice(ni + 1).filter(function (l) { return !isNoise(l) && cleanName(l) !== res.name; });
    if (rest.length && !/contact info$/i.test(rest[0])) res.headline = rest[0];
    const ci = card.findIndex(function (l) { return /contact info$/i.test(l); });
    if (ci >= 0) {
      const same = squash(card[ci].replace(/[·\s]*contact info$/i, ''));
      if (same) res.location = same;
      else for (let j = ci - 1; j > ni; j--) { if (!isNoise(card[j])) { if (card[j] !== res.headline) res.location = card[j]; break; } }
    }
    if (!res.location) res.location = rest.slice(1).find(isLocation) || '';
    return res;
  }
  function topFromPdf(tail, slugName) {
    // In the PDF the name, headline and location sit just above "Summary" or "Experience", after the side column.
    const res = { name: '', headline: '', location: '', at: -1 };
    if (!tail.length) return res;
    let end = tail.length - 1;
    if (isLocation(tail[end])) { res.location = tail[end]; end--; }
    let ni = -1;
    for (let j = end; j >= 0 && ni < 0; j--) if (matchesSlug(tail[j], slugName)) ni = j;
    for (let j = end - 1; j >= Math.max(0, end - 4) && ni < 0; j--) if (isNamey(tail[j])) ni = j;
    if (ni < 0 && end >= 0 && isNamey(tail[end])) ni = end;
    if (ni < 0) return res;
    res.name = cleanName(tail[ni]);
    res.headline = tail.slice(ni + 1, end + 1).join(' ');
    res.at = ni;
    return res;
  }

  // ---- the whole profile --------------------------------------------------------------------------
  function parse(text, hintUrl) {
    const src = String(text || '');
    const L = toLines(src);
    const pdf = /\(LinkedIn\)/.test(src) || /\bPage \d+ of \d+\b/.test(src) || /\(\d+ (?:years?|months?)[^)]*\)/.test(src);
    // The PDF wraps long links: "linkedin.com/in/jane-" on one line, "doe-1a2b (LinkedIn)" on the next.
    const wrapped = /(linkedin\.com\/in\/[^\s]+)\s*\n\s*([^\s()]+)\s+\(LinkedIn\)/i.exec(src);
    const link = fromUrl(hintUrl) || (wrapped ? fromUrl(wrapped[1] + wrapped[2]) : null) || fromUrl(src);
    const slugName = link ? link.name : '';

    // Cut the text into sections at the headings. Only the first of each kind counts.
    const marks = [];
    L.forEach(function (l, i) { const k = headOf(l); if (k) marks.push({ k: k, i: i }); });
    function section(k) {
      const n = marks.findIndex(function (m) { return m.k === k; });
      if (n < 0) return null;
      return { from: marks[n].i + 1, to: n + 1 < marks.length ? marks[n + 1].i : L.length };
    }
    function linesOf(k) { const s = section(k); return s ? L.slice(s.from, s.to) : []; }
    const firstMain = marks.find(function (m) { return m.k === 'about' || m.k === 'experience' || m.k === 'education'; });

    let top;
    if (pdf) {
      const stop = firstMain ? firstMain.i : L.length;
      let start = 0;
      marks.forEach(function (m) { if (m.i < stop) start = m.i + 1; });
      const tail = L.slice(start, stop).filter(function (l) { return !isNoise(l) && !/linkedin\.com|\((linkedin|mobile|work|home|personal|company|other|blog|portfolio)\)$/i.test(l) && !/@/.test(l); });
      top = topFromPdf(tail, slugName);
    } else {
      top = topFromPage(L.slice(0, marks.length ? marks[0].i : L.length), slugName);
    }

    const career = parseExperience(linesOf('experience'), pdf);
    const education = parseEducation(linesOf('education'));

    // About: keep it to a readable length, ending on a sentence where possible.
    let about = linesOf('about').filter(function (l) { return !isNoise(l); }).join(pdf ? ' ' : '\n').trim();   // PDF line breaks are just wrapping
    if (about.length > 900) {
      const cut = about.slice(0, 900), stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
      about = (stop > 400 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, '') + ' ...');
    }

    // Current role: the open-ended role the headline points at, else the first open-ended one, else the newest.
    const open = career.filter(function (r) { return !r.to; });
    const hl = (top.headline || '').toLowerCase();
    const current = open.find(function (r) { return r.org && hl.indexOf(r.org.toLowerCase()) >= 0; }) || open[0] || career[0] || null;
    let title = current ? current.role : '', companyName = current ? current.org : '';
    const at = /^(.+?)\s+(?:at|@)\s+(.+)$/i.exec((top.headline || '').split(/\s*[|•·]\s*/)[0]);
    if (at) { if (!title) title = at[1]; if (!companyName) companyName = at[2]; }
    if (!title && top.headline && top.headline.length <= 80) title = top.headline;

    const custom = [];
    const plain = [title, companyName].filter(Boolean).join(' at ').toLowerCase();
    if (top.headline && top.headline.toLowerCase() !== plain && top.headline !== title) custom.push({ label: 'LinkedIn headline', value: top.headline.slice(0, 220) });

    // Certifications: names only, from the page. The PDF wraps them mid-name, so they are skipped there.
    let certs = [];
    const cs = section('certs');
    if (cs) {
      const cl = L.slice(cs.from, cs.to).filter(function (l) { return !isNoise(l) && !LOGO_RE.test(l); });
      if (!pdf) cl.forEach(function (l, i) { if (/^issued\b/i.test(l) && i >= 2) certs.push(cl[i - 2]); });
    }
    if (certs.length) custom.push({ label: 'Certifications', value: certs.slice(0, 8).join('; ') });

    // Contact details exist only in the PDF's side column.
    let email = '', phone = '';
    if (pdf) {
      linesOf('contact').forEach(function (l) {
        const e = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(l);
        if (e && !email) email = e[0];
        const p = /^([+\d][\d\s().-]{6,})\s*\((mobile|work|home)\)$/i.exec(l);
        if (p && !phone) phone = squash(p[1]);
      });
      if (phone) custom.push({ label: 'Phone', value: phone });
    }

    const res = {
      format: pdf ? 'pdf' : 'page',
      name: top.name || '', headline: top.headline || '', title: squash(title), company: squash(companyName),
      location: squash(String(top.location || '').replace(/\s*[·•]\s*(on-site|hybrid|remote)$/i, '')),
      linkedin: link ? link.url : '', email: email, background: about,
      career: career, education: education, custom: custom
    };
    res.ok = !!(career.length || education.length || (res.name && (res.headline || res.location)));
    return res;
  }

  NW.linkedin = { fromUrl: fromUrl, looksLikeLink: looksLikeLink, parse: parse, nameFromSlug: nameFromSlug };
})(window.NW);
