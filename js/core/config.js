/* Everything tunable lives here: categories, pipeline stages, activity types,
   link types, the seniority model, and import column synonyms.
   Change a list here and every screen picks it up. */
(function (NW) {
  'use strict';
  const C = NW.config = {};

  C.SEGMENTS = {
    carrier:    { label: 'Carrier' },
    broker:     { label: 'Broker' },
    mga:        { label: 'MGA / Wholesale' },
    insurtech:  { label: 'Insurtech / Software' },
    consulting: { label: 'Consulting' },
    investor:   { label: 'Investor' },
    recruiter:  { label: 'Recruiter' },
    other:      { label: 'Other' }
  };

  // rel = how real the relationship is (0 none .. 4 established). Used for paths and the map.
  C.STAGES = [
    { id: 'radar',           label: 'On radar',        hint: 'Spotted, no decision yet', rel: 0 },
    { id: 'target',          label: 'Target',          hint: 'Want to reach',            rel: 0 },
    { id: 'reached_out',     label: 'Reached out',     hint: 'Sent, no reply yet',       rel: 1 },
    { id: 'in_conversation', label: 'In conversation', hint: 'Two-way contact',          rel: 3 },
    { id: 'established',     label: 'Established',     hint: 'A real relationship',      rel: 4 },
    { id: 'dormant',         label: 'Dormant',         hint: 'Spoke before, gone quiet', rel: 2 }
  ];
  C.stage = function (id) { return C.STAGES.find(function (s) { return s.id === id; }) || C.STAGES[0]; };

  C.TIERS = {
    A: { label: 'A', name: 'Priority',  cadence: 21 },
    B: { label: 'B', name: 'Important', cadence: 45 },
    C: { label: 'C', name: 'Keep warm', cadence: 90 }
  };

  // touch = counts as contact. dir = who initiated. depth = extra weight for live conversation.
  C.ACTIVITY = {
    note:           { label: 'Note' },
    email_out:      { label: 'Email sent',      touch: true, dir: 'out' },
    email_in:       { label: 'Email received',  touch: true, dir: 'in' },
    meeting:        { label: 'Meeting',         touch: true, dir: 'both' },
    call:           { label: 'Call',            touch: true, dir: 'both' },
    message:        { label: 'LinkedIn / text', touch: true, dir: 'out' },
    favor_given:    { label: 'Favor you did',   favor: 1 },
    favor_received: { label: 'Favor they did',  favor: -1 },
    news:           { label: 'News' },
    draft:          { label: 'Draft' }
  };

  // Known = they would recognize you (you have worked together or been in touch). Prospect = not yet.
  // Stored as c.relationship once set; until then it follows the stage.
  C.RELATIONSHIPS = { known: { label: 'Known' }, prospect: { label: 'Prospect' } };
  C.rel = function (c) {
    if (!c) return 'prospect';
    if (c.relationship === 'known' || c.relationship === 'prospect') return c.relationship;
    return ['in_conversation', 'established', 'dormant'].indexOf(c.stage) >= 0 ? 'known' : 'prospect';
  };

  // Which Claude model each kind of job uses. Change in Settings; these are the defaults.
  C.MODEL_TASKS = {
    fast:     { label: 'Quick reading', hint: 'Email summaries, reading pasted text and LinkedIn copies', def: 'claude-haiku-5-5' },
    standard: { label: 'Writing and web checks', hint: 'Drafts, briefs, contact and firm scans', def: '' },          // '' = the main model above
    deep:     { label: 'Weekly radar', hint: 'Exec Moves Radar: many searches and judgment calls', def: 'claude-opus-5-5' }
  };
  C.KNOWN_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2'];

  // List prices, US dollars per million tokens, for the spend estimate. The Claude Console has the actual bill.
  // Matched by the start of the model id. Edit here if Anthropic changes prices.
  C.PRICES = [
    { match: 'claude-haiku-5',  in: 0.10, out: 0.50, longIn: 0.50, longOut: 2.50, longAbove: 100000 },   // Haiku 5.5 costs 5x on prompts over 100K tokens
    { match: 'claude-sonnet-5', in: 2,    out: 10 },
    { match: 'claude-opus-5',   in: 4,    out: 20 },
    { match: 'claude-fable-5',  in: 10,   out: 50 },
    { match: 'claude-mythos',   in: 10,   out: 50 },
    { match: '',                in: 2,    out: 10, guess: true }                                          // anything else: priced like Sonnet
  ];
  C.SEARCH_PRICE = 0.01;   // per web search ($10 per 1,000)
  C.FEATURES = {
    radar: 'Exec Moves Radar', scan: 'Contact scans', firmscan: 'Firm scans', firmid: 'Firm identity checks', firmprofile: 'Firm profiles', firmlinks: 'Firm relationships', market: 'Market shares', draft: 'Drafts', brief: 'Briefs',
    gmail: 'Gmail summaries', linkedin: 'LinkedIn reading', logging: 'Reading pasted email', intel: 'Reading pasted intel', test: 'Connection tests', other: 'Other'
  };
  C.priceFor = function (model) { const id = String(model || ''); return C.PRICES.find(function (p) { return id.indexOf(p.match) === 0; }); };
  // Cost of one call. Cache writes cost 1.25x input, cache reads 0.1x (the app does not cache today; counted in case).
  C.costOf = function (model, u) {
    const p = C.priceFor(model);
    const inTok = (u.input_tokens || 0), cw = (u.cache_creation_input_tokens || 0), cr = (u.cache_read_input_tokens || 0);
    const long = p.longAbove && (inTok + cw + cr) > p.longAbove;
    const pin = long ? p.longIn : p.in, pout = long ? p.longOut : p.out;
    const searches = (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
    return (inTok * pin + cw * pin * 1.25 + cr * pin * 0.1 + (u.output_tokens || 0) * pout) / 1e6 + searches * C.SEARCH_PRICE;
  };

  C.EDGE_TYPES = {
    worked_together: { label: 'Worked together',      strength: 4 },
    reports_to:      { label: 'Reports to',           strength: 4, directed: true },
    colleague:       { label: 'Same company now',     strength: 3 },
    shared_employer: { label: 'Shared past employer', strength: 2 },
    alumni:          { label: 'Same school',          strength: 1 },
    board:           { label: 'Board or investor tie', strength: 3 },
    friend:          { label: 'Personal tie',         strength: 5 },
    introduced:      { label: 'Introduced',           strength: 3 },
    knows:           { label: 'Knows',                strength: 3 },
    you:             { label: 'Your relationship',    strength: 3, internal: true }
  };

  // ---- seniority model ----------------------------------------------------
  C.ORG_SCALES = {
    5: 'Global leader',
    4: 'Large national',
    3: 'Mid-market or PE platform',
    2: 'Growth-stage or boutique',
    1: 'Early-stage'
  };
  // First match wins. Titles are lowercased and "vice president" is rewritten to "vp" before matching.
  C.ROLE_RULES = [
    [/\b(ceo|chief executive)\b/,                              10,  'Chief executive'],
    [/\bpresident\b/,                                          9.5, 'President'],
    [/\b(executive )?chair(man|woman|person)?\b/,              9.5, 'Chair'],
    [/\bchief\b|\b(coo|cfo|cio|cto|cdo|cmo|cro|cco|ciso|caio|cito|cso|cpo|cuo)\b/, 9, 'C-suite'],
    [/\b(co-?)?founder\b/,                                     9,   'Founder'],
    [/\b(managing partner|senior partner|global (head|leader))\b/, 9, 'Firm leadership'],
    [/\b(evp|executive vp)\b/,                                 8.5, 'EVP'],
    [/\bmanaging director\b/,                                  8,   'Managing director'],
    [/\b(associate|junior) partner\b/,                         6.5, 'Associate partner'],
    [/\boperating partner\b/,                                  7.5, 'Operating partner'],
    [/\bpartner\b/,                                            8,   'Partner'],
    [/\b(svp|senior vp)\b/,                                    7.5, 'SVP'],
    [/\b(general manager|head of|head|market leader|practice lead(er)?)\b/, 7, 'Head of function'],
    [/\b(senior advisor|advisor|adviser)\b/,                   6.5, 'Advisor'],
    [/\b(avp|assistant vp|associate vp)\b/,                    5.5, 'AVP'],
    [/\bvp\b/,                                                 6.5, 'VP'],
    [/\b(senior )?principal\b/,                                6,   'Principal'],
    [/\b(senior|executive) director\b/,                        5.5, 'Senior director'],
    [/\bdirector\b/,                                           5,   'Director'],
    [/\bsenior manager\b/,                                     4.5, 'Senior manager'],
    [/\b(manager|lead)\b/,                                     3.5, 'Manager'],
    [/\b(consultant|associate|analyst|specialist|engineer|underwriter|recruiter)\b/, 2.5, 'Individual contributor']
  ];
  C.ROLE_MODIFIERS = [
    [/\b(interim|acting)\b/,                               -0.5,  'interim'],
    [/\b(designate|elect|incoming)\b/,                    -0.5,  'not yet in seat'],
    [/\b(divisional|division|regional|region|unit)\b/,     -0.75, 'divisional scope'],
    [/\b(deputy|assistant)\b/,                             -1,    'deputy'],
    [/\b(global|group|enterprise)\b/,                       0.25, 'enterprise scope']
  ];
  C.SENIORITY = {
    roleExp: 0.6, scaleExp: 0.45, defaultRole: 4, defaultScale: 3,
    bands: [[88, 'Top of industry'], [75, 'Senior executive'], [60, 'Executive'], [45, 'Senior leader'], [0, 'Rising']]
  };

  // Known organizations: scale and segment. Keys are U.norm() of the name.
  const D = C.ORG_DIRECTORY = {};
  function org(names, scale, segment) { names.forEach(function (n) { D[n] = { scale: scale, segment: segment }; }); }
  org(['state farm', 'allstate', 'progressive', 'chubb', 'aig', 'travelers', 'liberty mutual', 'hartford', 'nationwide', 'usaa',
       'berkshire hathaway', 'zurich', 'axa', 'allianz', 'metlife', 'prudential', 'new york life', 'northwestern mutual',
       'munich re', 'swiss re', 'lloyds', 'geico', 'farmers insurance', 'tokio marine'], 5, 'carrier');
  org(['erie insurance', 'mutual of omaha', 'cna', 'markel', 'w r berkley', 'american family insurance', 'cincinnati financial',
       'guardian life', 'lincoln financial', 'principal financial', 'carefirst', 'sompo', 'qbe', 'axa xl', 'arch insurance'], 4, 'carrier');
  org(['marsh', 'aon', 'wtw', 'gallagher', 'brown and brown', 'hub international', 'acrisure', 'alliant', 'lockton', 'usi'], 5, 'broker');
  org(['marsh mclennan agency', 'assuredpartners', 'nfp', 'world insurance associates', 'risk strategies', 'truist insurance holdings',
       'broadstreet partners', 'epic insurance brokers', 'higginbotham', 'onedigital'], 4, 'broker');
  org(['patriot growth insurance services', 'alera', 'newfront', 'inszone insurance services', 'third wave insurance', 'foundation risk partners'], 3, 'broker');
  org(['amwins', 'ryan specialty', 'crc'], 4, 'mga');
  org(['alliant underwriting solutions'], 4, 'mga');
  org(['guidewire', 'applied systems', 'vertafore'], 4, 'insurtech');
  org(['duck creek', 'majesco', 'sapiens', 'tinubu', 'insurity', 'earnix'], 3, 'insurtech');
  org(['oneshield', 'kizen', 'secondsight', 'kalepa', 'federato', 'ode'], 2, 'insurtech');
  org(['mckinsey', 'bcg', 'bain', 'accenture', 'deloitte', 'ey', 'pwc', 'kpmg'], 5, 'consulting');
  org(['oliver wyman', 'capgemini', 'cognizant', 'west monroe'], 4, 'consulting');
  org(['slalom'], 3, 'consulting');
  org(['oxbow partners'], 2, 'consulting');
  org(['a16z', 'tpg', 'kkr', 'blackstone', 'goldman sachs asset management'], 5, 'investor');
  org(['charlesbank', 'gi partners', 'summit partners'], 4, 'investor');
  org(['true search', 'korn ferry', 'spencer stuart', 'heidrick and struggles', 'russell reynolds'], 3, 'recruiter');

  C.ORG_ALIASES = {
    'marsh mclennan': 'marsh', 'marsh and mclennan': 'marsh', 'mercer': 'marsh', 'guy carpenter': 'marsh',
    'arthur j gallagher': 'gallagher', 'aj gallagher': 'gallagher', 'a j gallagher': 'gallagher',
    'andreessen horowitz': 'a16z', 'hub': 'hub international', 'world': 'world insurance associates',
    'patriot growth': 'patriot growth insurance services', 'carefirst bluecross blueshield': 'carefirst',
    'ernst and young': 'ey', 'boston consulting': 'bcg', 'mckinsey and': 'mckinsey', 'wyman': 'oliver wyman',
    'erie': 'erie insurance', 'third wave': 'third wave insurance', 'accenture strategy': 'accenture',
    'university of georgia': 'uga', 'penn state': 'pennsylvania state university', 'wharton': 'university of pennsylvania',
    'wharton school': 'university of pennsylvania'
  };
  // One canonical key per organization or school, so "The Hartford" and "Hartford" match.
  // Firms you merge in the app add their own aliases on top of the built-in list.
  let merged = {};
  C.setAliases = function (map) { merged = map || {}; };
  C.orgKey = function (name) {
    const n = NW.util.norm(name);
    const k = C.ORG_ALIASES[n] || n;
    return merged[k] || merged[n] || k;
  };
  C.orgInfo = function (name) { return D[C.orgKey(name)] || null; };

  // ---- spreadsheet import: column header synonyms ---------------------------
  C.IMPORT_FIELDS = {
    name:       ['name', 'full name', 'contact', 'contact name', 'person'],
    first:      ['first name', 'first', 'given name'],
    last:       ['last name', 'last', 'surname', 'family name'],
    title:      ['title', 'role', 'position', 'job title', 'current title', 'current role'],
    company:    ['company', 'organization', 'organisation', 'org', 'firm', 'employer', 'account', 'current company'],
    email:      ['email', 'e-mail', 'email address'],
    linkedin:   ['linkedin', 'linkedin url', 'linkedin profile', 'profile url', 'url', 'linkedin link'],
    location:   ['location', 'city', 'based in', 'geo', 'geography', 'region'],
    segment:    ['segment', 'type', 'category', 'sector', 'company type'],
    tier:       ['tier', 'priority'],
    stage:      ['stage', 'status', 'relationship'],
    background: ['background', 'professional background', 'bio', 'career', 'experience', 'professional notes'],
    education:  ['education', 'university', 'school', 'college', 'alma mater', 'university background'],
    personal:   ['personal', 'personal notes', 'personal info', 'interests'],
    notes:      ['notes', 'note', 'comments', 'misc', 'misc notes', 'other notes'],
    tags:       ['tags', 'labels']
  };


  // ---- opportunities ---------------------------------------------------------------
  C.OPP_STAGES = [
    { id: 'exploring',    label: 'Exploring' },
    { id: 'applied',      label: 'Applied' },
    { id: 'recruiter',    label: 'Recruiter screen' },
    { id: 'interviewing', label: 'Interviewing' },
    { id: 'final',        label: 'Final round' },
    { id: 'offer',        label: 'Offer' },
    { id: 'negotiating',  label: 'Negotiating' },
    { id: 'closed',       label: 'Closed', closed: true }
  ];
  C.oppStage = function (id) { return C.OPP_STAGES.find(function (s) { return s.id === id; }) || C.OPP_STAGES[0]; };
  C.OPP_PATHS = {
    partnership: { label: 'Partnership track' },
    broker_exec: { label: 'Broker executive' },
    insurtech:   { label: 'Insurtech' },
    investor:    { label: 'Investor' },
    other:       { label: 'Other' }
  };
  C.OPP_ROLES = { hiring_manager: 'Hiring manager', sponsor: 'Sponsor', interviewer: 'Interviewer', referrer: 'Referrer',
                  recruiter: 'Recruiter', peer: 'Future peer', other: 'Other' };
  C.OPP_CLOSED = { won: 'Accepted', declined: 'I declined', lost: 'They passed', stalled: 'Went quiet' };
  C.COMP_FIELDS = [['base', 'Base'], ['bonus', 'Bonus'], ['signOn', 'Sign-on'], ['equity', 'Equity'], ['severance', 'Severance'], ['other', 'Other terms']];

  // ---- firms -----------------------------------------------------------------------
  // First match wins. Titles are lowercased and "vice president" is rewritten to "vp" first.
  C.FIRM_FUNCTIONS = [
    [/\b(ceo|chief executive|president|chair(man|woman|person)?|founder|managing partner|general manager)\b|head of (the )?(americas|north america|us|emea|europe|asia)/, 'Executive'],
    [/\b(cio|cto|cito|cdo|caio)\b|chief (information|technology|digital|data|ai)|technology|engineering|\bdata\b|\bai\b/, 'Technology'],
    [/\bcoo\b|operat/, 'Operations'],
    [/\bcfo\b|financ/, 'Finance'],
    [/strategy|corporate development|transformation|advisor|partner|principal/, 'Strategy and advisory'],
    [/\b(cco|cro|cmo)\b|customer|commercial|sales|revenue|growth|marketing|distribution|client/, 'Commercial'],
    [/people|talent|human resources|\bhr\b|recruit|search/, 'Talent'],
    [/underwrit|actuar|claims|\brisk\b/, 'Underwriting and risk']
  ];
  // The seats worth knowing at any target firm. A gap is a seat where you have no contact.
  C.FIRM_KEY_ROLES = [
    { id: 'ceo',      label: 'CEO or president',                  re: /\b(ceo|chief executive|president|managing partner)\b/ },
    { id: 'coo',      label: 'COO or operations lead',            re: /\bcoo\b|chief operating|head of operations/ },
    { id: 'cio',      label: 'CIO, CTO or technology lead',       re: /\b(cio|cto|cito|cdo|caio)\b|chief (information|technology|digital|data|ai)|head of technology/ },
    { id: 'strategy', label: 'Strategy or corporate development', re: /strategy|corporate development|transformation/ },
    { id: 'talent',   label: 'Talent or HR lead',                 re: /\bchro\b|chief people|chief human|talent|human resources/ }
  ];

  // A firm profile's key facts, in the order the page shows them. Each fact carries a status.
  C.FIRM_FACTS = [
    ['founded', 'Founded'], ['hq', 'Headquarters'], ['ownership', 'Ownership'], ['employees', 'Employees'],
    ['revenue', 'Revenue'], ['growth', 'Growth'], ['valuation', 'Valuation or market cap'], ['funding', 'Capital raised'],
    ['scale', 'Clients or scale'], ['footprint', 'Footprint']
  ];
  C.FACT_STATUS = {
    verified:  { label: 'Verified',  hint: 'From an official source: a registry, a regulatory or exchange filing, or the company\'s own published figure' },
    reported:  { label: 'Reported',  hint: 'From credible press or a data provider, not confirmed by the company' },
    estimated: { label: 'Estimated', hint: 'A third-party estimate or range' },
    private:   { label: 'Private',   hint: 'The company does not disclose this' },
    unknown:   { label: 'Unknown',   hint: 'Not found yet' }
  };

  // ---- landscape: firms, their relationships and their markets ------------------------
  // Lines of business a carrier writes. A firm's lines come from you, its profile research, or this built-in list.
  C.LINES = { pc: 'P&C', life: 'Life & Annuities', health: 'Health', re: 'Reinsurance', specialty: 'Specialty' };
  C.ORG_LINES = {
    'state farm': ['pc', 'life'], 'allstate': ['pc'], 'progressive': ['pc'], 'chubb': ['pc', 'specialty'], 'aig': ['pc', 'specialty'],
    'travelers': ['pc'], 'liberty mutual': ['pc'], 'hartford': ['pc'], 'nationwide': ['pc', 'life'], 'usaa': ['pc', 'life'],
    'berkshire hathaway': ['pc', 're'], 'zurich': ['pc', 'life'], 'axa': ['pc', 'life'], 'allianz': ['pc', 'life'], 'metlife': ['life'],
    'prudential': ['life'], 'new york life': ['life'], 'northwestern mutual': ['life'], 'munich re': ['re'], 'swiss re': ['re'],
    'lloyds': ['specialty'], 'geico': ['pc'], 'farmers insurance': ['pc'], 'tokio marine': ['pc'], 'erie insurance': ['pc'],
    'mutual of omaha': ['life', 'health'], 'cna': ['pc', 'specialty'], 'markel': ['specialty'], 'w r berkley': ['pc', 'specialty'],
    'american family insurance': ['pc'], 'cincinnati financial': ['pc'], 'guardian life': ['life'], 'lincoln financial': ['life'],
    'principal financial': ['life'], 'carefirst': ['health'], 'sompo': ['pc'], 'qbe': ['pc', 'specialty'], 'axa xl': ['specialty', 're'], 'arch insurance': ['specialty', 're']
  };
  // How two firms relate. from -> to reads as a sentence: "Lockton places business with Chubb".
  C.FIRM_LINKS = {
    places_with:   { label: 'Places business with', inverse: 'Gets business from', group: 'distribution' },
    capacity_for:  { label: 'Provides capacity to', inverse: 'Writes on capacity from', group: 'distribution' },
    reinsures:     { label: 'Reinsures', inverse: 'Reinsured by', group: 'reinsurance' },
    serves:        { label: 'Serves (vendor or adviser)', inverse: 'Client of', group: 'clients' },
    owns:          { label: 'Owns', inverse: 'Owned by', group: 'capital' },
    invested_in:   { label: 'Invested in', inverse: 'Backed by', group: 'capital' },
    acquired:      { label: 'Acquired', inverse: 'Acquired by', group: 'capital' },
    partners_with: { label: 'Partners with', inverse: 'Partners with', group: 'partners', undirected: true },
    competes_with: { label: 'Competes with', inverse: 'Competes with', group: 'competitors', undirected: true },
    talent:        { label: 'People moved to', inverse: 'People came from', group: 'talent' }
  };
  C.LINK_GROUPS = [
    ['distribution', 'Distribution'], ['reinsurance', 'Reinsurance'], ['clients', 'Clients and vendors'], ['capital', 'Ownership and deals'],
    ['partners', 'Partnerships'], ['talent', 'People moves'], ['competitors', 'Competitors']
  ];
  // How sure a relationship or a market figure is. Same scale as firm facts, plus the two that come from you.
  C.LINK_EVIDENCE = {
    verified:  { label: 'Verified',  rank: 3, hint: 'An official source: a regulatory or exchange filing, a registry, or an announcement by one of the two firms' },
    reported:  { label: 'Reported',  rank: 2, hint: 'Credible press or an industry data provider' },
    estimated: { label: 'Estimated', rank: 1, hint: 'Inferred or estimated, not stated outright by a source' },
    yours:     { label: 'Added by you', rank: 3, hint: 'You recorded it' },
    yourdata:  { label: 'From your data', rank: 2, hint: 'Derived from your contacts, for example people who moved between the two firms' }
  };
  // Rings around the core of a lens.
  C.LAYERS = {
    core:         { label: 'Core' },
    carriers:     { label: 'Carriers' },
    distribution: { label: 'Distribution' },
    capital:      { label: 'Capital' },
    technology:   { label: 'Technology' },
    advisors:     { label: 'Advisors' },
    other:        { label: 'Other' }
  };
  // A lens picks the market at the centre; the layers around it are the ecosystem that serves it.
  // market: what the market-share boxes measure, and the most official source to use for it.
  C.LENSES = [
    { id: 'all', label: 'Whole market', core: ['carrier'], layers: ['distribution', 'capital', 'technology', 'advisors', 'other'], on: ['distribution', 'capital', 'technology', 'advisors', 'other'] },
    { id: 'pc', label: 'P&C', core: ['carrier'], lines: ['pc', 'specialty'], layers: ['carriers', 'distribution', 'capital', 'technology', 'advisors'], on: ['distribution', 'capital', 'technology'],
      market: { label: 'US property and casualty insurance', metric: 'Direct premiums written', guide: 'Use NAIC statutory annual statement data for the latest full year at group level, as published by the NAIC, S&P Global Market Intelligence, AM Best or the Insurance Information Institute.' } },
    { id: 'life', label: 'Life & Annuities', core: ['carrier'], lines: ['life'], layers: ['carriers', 'distribution', 'capital', 'technology', 'advisors'], on: ['distribution', 'capital', 'technology'],
      market: { label: 'US life and annuity insurance', metric: 'Direct premiums and annuity considerations', guide: 'Use NAIC statutory annual statement data for the latest full year at group level, as published by the NAIC, S&P Global Market Intelligence, AM Best or LIMRA.' } },
    { id: 're', label: 'Reinsurance', core: ['carrier'], lines: ['re'], layers: ['carriers', 'distribution', 'capital', 'technology', 'advisors'], on: ['carriers', 'distribution', 'capital'],
      market: { label: 'Global reinsurance', metric: 'Gross reinsurance premiums written', guide: 'Use the latest S&P Global Ratings or AM Best ranking of global reinsurers, which compile company filings.' } },
    { id: 'dist', label: 'Brokers & MGAs', core: ['broker', 'mga'], layers: ['carriers', 'capital', 'technology', 'advisors'], on: ['carriers', 'capital', 'technology'],
      market: { label: 'Global insurance brokerage', metric: 'Brokerage revenue', guide: 'Use company filings for public brokers and the latest Business Insurance ranking of the largest brokers for private ones.' } },
    { id: 'tech', label: 'Insurance tech', core: ['insurtech'], layers: ['carriers', 'distribution', 'capital', 'advisors'], on: ['carriers', 'distribution', 'capital'] },
    { id: 'advisory', label: 'Advisors', core: ['consulting', 'recruiter'], layers: ['carriers', 'distribution', 'capital', 'technology'], on: ['carriers', 'distribution', 'capital', 'technology'] }
  ];
  C.lens = function (id) { return C.LENSES.find(function (l) { return l.id === id; }) || C.LENSES[0]; };

  // Generic defaults. Your own profile and voice rules are saved with your data, not here.
  C.DEFAULT_SETTINGS = {
    me: { name: '', title: '', company: '', location: '', headline: '', goal: '', career: [], education: [], places: [], proofPoints: [] },
    voice: {
      rules: ['No em dashes.', 'Slightly informal, specific, never salesy.', 'Never invent facts.'],
      introWords: '60 to 90', checkinWords: '50 to 80', signoff: ''
    },
    cadence: { A: 21, B: 45, C: 90 },
    // What you weigh an opportunity on. Weights are 0 to 5; edit both in Settings.
    oppCriteria: [
      { id: 'partner',   label: 'Path to partner or equivalent', weight: 5 },
      { id: 'title',     label: 'True C-level or partner title', weight: 4 },
      { id: 'reporting', label: 'Reporting line',                weight: 3 },
      { id: 'comp',      label: 'Comp against your floor',       weight: 4 },
      { id: 'scope',     label: 'Scope fit',                     weight: 4 }
    ]
  };
})(window.NW);
