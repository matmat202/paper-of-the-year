/* Pure logic for Paper of the Year: picking the list for a field, search, author lines,
 * the citation bar, URL state. No DOM; tested by site/poy-logic.test.mjs. */

export const DOMAIN_KEYS = ['', '1', '2', '3', '4']; // '' = every field

// The works shown for a year under a field filter: overall top, or that domain's top.
export function worksFor(year, domain) {
  return domain ? (year.domains[domain] || []) : year.top;
}

export const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

// "1998" is that year and "1990s" that decade: the first thing people type into this box
// is a birth year, and no title holds one.
const yearWord = (x, year) => (/^\d{4}$/.test(x) && +x === year) || (/^\d{3}0s$/.test(x) && +x.slice(0, 4) === decadeOf(year));

/* The names a landmark goes by that its title does not hold, keyed by OpenAlex id. The
 * page's own description promised "PageRank" and "Diffie–Hellman", and searching either
 * found no year (2026-12-07). Search reads these and the card shows them; an id that a
 * refetch drops is caught by the test, which checks every key against the shipped data. */
export const KNOWN = {
  W2066636486: ['PageRank', 'Google'],
  W2156186849: ['Diffie–Hellman', 'public-key cryptography'],
  W1880262756: ['LDA'],
  W1678356000: ['GBM'],
  W2259938310: ['ENCODE'],
  W2252795400: ['LIGO', 'GW150914'],
  W2168909179: ['Human Genome Project'],
  W2104549677: ['1000 Genomes Project'],
  W2624431344: ['GraphSAGE'],
  W4387321091: ['vLLM'],
  W3092442149: ['DDIM'],
  W4292363360: ['ADMM'],
  W2122111042: ['k-nearest neighbors', 'kNN'],
  W2117539524: ['ILSVRC'],
  W3150248096: ['AFM'],
  W2132555912: ['glasso'],
  W2001141328: ['Isomap'],
  W1985987855: ['CIBERSORT'],
  W3164692211: ['Seurat v4'],
  W2152264416: ['ERQ', 'Emotion Regulation Questionnaire'],
  W2031596649: ['DPPH assay'],
  W2096773810: ['Syndrome X', 'metabolic syndrome'],
  W2082508182: ['marshmallow test'],
  W2126953888: ['marshmallow test'],
  W1902237438: ['Luong attention'],
  W4327550249: ['ESMFold', 'ESM-2'],
  W4406152279: ['Med-PaLM 2'],
  W4406840771: ["Humanity's Last Exam", 'HLE'],
};
export const knownAs = (w) => KNOWN[w.id] || [];

// Every dash folds to "-": OpenAlex writes "Wei‐Hung" with U+2010, people type U+002D.
const dashes = (s) => s.replace(/[\u2010-\u2015\u2212]/g, '-');
// A dashed word nothing holds whole ("diffie-hellman") matches when each part does
// (a paper by Diffie and Hellman); parts under 2 letters ("k" of "k-means") would match
// almost anything, so such a word must match whole.
// A query word must START a word of the haystack (prefix, so typing "crypt" already finds
// cryptography): matched anywhere, a short surname drowned the list -- "Ng" (Andrew Ng) hit
// 1902's "The Mechanism of Stomata", and "Li"/"Ho"/"Lee" nearly every year (2026-12-14).
const isWordChar = (c) => /[\p{L}\p{N}]/u.test(c);
// A word of two letters or fewer must match WHOLE: as a prefix "Li" still took every "Life".
export const SHORT = 2;
const startsWord = (hay, x) => {
  for (let i = hay.indexOf(x); i !== -1; i = hay.indexOf(x, i + 1)) {
    if (i > 0 && isWordChar(hay[i - 1])) continue;
    if (x.length > SHORT || i + x.length === hay.length || !isWordChar(hay[i + x.length])) return true;
  }
  return false;
};
const hasWord = (hay, x) => startsWord(hay, x)
  || (x.includes('-') && x.split('-').every((p) => p.length >= 2 && startsWord(hay, p)));

/* Years whose shown works match a query (every word, in title, authors, known-as names,
 * topic or field, or the year itself). Each kept year carries only its matching works, in
 * their original order. */
export function search(years, domain, q) {
  // A word with no letter or digit (the spaced dash of "Diffie – Hellman") cannot start a
  // word of anything, so it is dropped rather than failing every work (land-review, 2026-12-15).
  const words = dashes(fold(q)).split(/\s+/).filter((x) => [...x].some(isWordChar));
  const out = [];
  for (const y of years) {
    const ws = worksFor(y, domain).filter((w) => {
      if (!words.length) return true;
      const hay = dashes(fold(`${w.title} ${w.authors.map((a) => a[0]).join(' ')} ${knownAs(w).join(' ')} ${w.topic || ''} ${w.field || ''}`));
      return words.every((x) => yearWord(x, y.year) || hasWord(hay, x));
    });
    // "of N" is the pool the list was drawn from: that field's works when one is chosen.
    const count = domain ? (y.domain_counts || {})[domain] ?? null : y.count;
    if (ws.length) out.push({ year: y.year, count, works: ws });
  }
  return out;
}

/* What to say when a search finds nothing, so the next tap is obvious: a field filter that
 * hid real matches is offered back as every field (with how many years it would show); a
 * multi-word query that one word alone matches says to drop words; otherwise say what the
 * box reads, because a topic missing from five papers a year is not a broken search. */
export function emptyHint(years, domain, q, domains = {}) {
  const wider = domain ? search(years, '', q).length : 0;
  if (wider) {
    return { text: `Nothing in ${domains[domain] || 'this field'} matches “${q}”.`,
      action: { domain: '', label: `Show ${wider} ${wider === 1 ? 'year' : 'years'} in every field` } };
  }
  const words = fold(q).split(/\s+/).filter(Boolean);
  const link = openAlexLink(q, domain);
  if (words.length > 1 && words.some((x) => search(years, domain, x).length)) {
    return { text: `No paper matches every word of “${q}”. Try fewer words.`, action: null, link };
  }
  return { text: `Nothing matches “${q}”. The search reads the title, authors, best-known name, topic and field of the papers listed here — each year's top five — not every Stanford paper.`, action: null, link };
}

/* The way on from a miss: the same query over EVERY Stanford paper, on OpenAlex, most cited
 * first, in the chosen field. "CRISPR", "transformer" and "word2vec" are in no year's top
 * five, and the empty hint saying so left nothing to tap (2026-12-09). Title and abstract,
 * not OpenAlex's default search, which reads full text: there "CRISPR" put a single-cell
 * paper first. "," "|" and ":" are the filter's own syntax, and "!" negates, so they become
 * spaces; a query left with nothing gets no link. */
export const OPENALEX_STANFORD = 'i97018004';
export function openAlexLink(q, domain) {
  const term = String(q ?? '').replace(/[,|:!]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!term) return null;
  const f = [`authorships.institutions.lineage:${OPENALEX_STANFORD}`, `title_and_abstract.search:${encodeURIComponent(term)}`];
  if (domain && DOMAIN_KEYS.includes(domain)) f.push(`primary_topic.domain.id:${domain}`);
  return { href: `https://openalex.org/works?filter=${f.join(',')}&sort=cited_by_count:desc`,
    label: `Every Stanford paper on “${term}”, on OpenAlex` };
}

/* "Ann Lee, Bo Chen + 3 more": up to `max` names, Stanford authors flagged for bolding.
 * Returns [{name, stanford}] plus the hidden count; a truncated OpenAlex list says so. */
export function authorLine(w, max = 4) {
  const shown = w.authors.slice(0, max).map(([name, s]) => ({ name, stanford: !!s }));
  const hidden = w.authors.length - shown.length + (w.more || 0);
  // A Stanford author past the cut is the reason the paper is here; never hide all of them.
  if (!shown.some((a) => a.stanford)) {
    const s = w.authors.slice(max).find((a) => a[1]);
    if (s) return { shown: [...shown, { name: s[0], stanford: true }], hidden: hidden - 1, truncated: !!w.truncated, gap: true };
  }
  return { shown, hidden, truncated: !!w.truncated, gap: false };
}

// Citation bar width in [0, 1], log scale: Bandura's 46,778 next to Hotelling's 177
// would make every pre-war bar invisible on a linear scale.
export function barFrac(cites, max) {
  if (!(cites > 0) || !(max > 0)) return 0;
  return Math.min(1, Math.log10(cites + 1) / Math.log10(max + 1));
}

export const fmt = (n) => (n == null ? '—' : n.toLocaleString('en-US'));

export function workUrl(w) {
  return w.doi || w.url || `https://openalex.org/${w.id}`;
}

// The year the counts were fetched in is still running: its list is a leader, not a result.
export const isPartial = (year, fetched) => year >= Number(String(fetched || '').slice(0, 4));

// "12 Nov 2026" from the extract's ISO date; the date as given if it does not parse.
export function asOf(fetched) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fetched || '');
  if (!m) return String(fetched || '');
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1];
  return mon ? `${+m[3]} ${mon} ${m[1]}` : String(fetched);
}

export const decadeOf = (y) => Math.floor(y / 10) * 10;

// The list orders: '' oldest first (the default), 'new' newest first, 'cited' most cited first.
export const ORDERS = ['', 'new', 'cited'];

// ?f=3&q=cryptography&o=new — unknown values fall back.
export function encodeState({ domain, q, order }) {
  const p = new URLSearchParams();
  if (domain) p.set('f', domain);
  if (q && q.trim()) p.set('q', q.trim());
  if (order && ORDERS.includes(order)) p.set('o', order);
  const s = p.toString();
  return s ? `?${s}` : '';
}
export function decodeState(search) {
  const p = new URLSearchParams(search || '');
  const f = p.get('f') || '';
  const o = p.get('o') || '';
  return { domain: DOMAIN_KEYS.includes(f) ? f : '', q: (p.get('q') || '').slice(0, 80), order: ORDERS.includes(o) ? o : '' };
}

// The list opens at 1900, on 28-citation papers; "newest first" puts the years people know at
// the top instead of ~20,000 px down a phone, and "most cited" the landmarks (Bandura,
// Convex Optimization, ImageNet), by each year's first shown work — under a search, its best
// match — ties to the older year. A copy, so the data's own order is never flipped.
export function ordered(rows, order) {
  if (order === 'new') return [...rows].sort((a, b) => b.year - a.year);
  if (order === 'cited') return [...rows].sort((a, b) => (b.works[0]?.cites ?? 0) - (a.works[0]?.cites ?? 0) || a.year - b.year);
  return rows;
}

/* The link to one year's entry, for sharing: "?f=3#y1998" when that year has works in the
 * chosen field, "#y1998" otherwise. Never the search: a friend opening the link must land
 * on the year, and a query they did not type could hide it. */
export function yearLink(years, year, domain) {
  const y = years.find((r) => r.year === year);
  const f = domain && y && worksFor(y, domain).length ? domain : '';
  return `${encodeState({ domain: f, q: '' })}#y${year}`;
}

// "#y1998" -> 1998; anything else -> null.
export const hashYear = (hash) => { const m = /^#y(\d{4})$/.exec(hash || ''); return m ? +m[1] : null; };
