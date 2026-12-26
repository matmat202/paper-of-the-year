// node site/poy-logic.test.mjs — the page's pure logic, plus the shipped data checked
// against what the page promises. Exit 1 on any failure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as L from './poy-logic.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

const w = (id, title, authors, extra = {}) => ({ id, title, authors, cites: 10, topic: 'Topic', field: 'Field', ...extra });
const years = [
  { year: 1976, count: 1, top: [w('A', 'New directions in cryptography', [['Whitfield Diffie', 1], ['Martin Hellman', 1]])],
    domains: { 3: [w('A', 'New directions in cryptography', [['Whitfield Diffie', 1], ['Martin Hellman', 1]])], 1: [] } },
  { year: 1979, count: 2346, domain_counts: { 2: 900, 3: 700 }, top: [w('B', 'Bootstrap Methods', [['Bradley Efron', 1]]), w('C', 'Metacognition', [['John Flavell', 1]])],
    domains: { 3: [w('B', 'Bootstrap Methods', [['Bradley Efron', 1]])], 2: [w('C', 'Metacognition', [['John Flavell', 1]])] } },
  { year: 1998, count: 1, top: [w('D', 'The anatomy of a large-scale hypertextual Web search engine', [['Sergey Brin', 1], ['Lawrence Page', 1]])],
    domains: {} },
];

// --- field filter & search ----------------------------------------------------------
eq('overall list', L.worksFor(years[1], '').map((x) => x.id), ['B', 'C']);
eq('domain list', L.worksFor(years[1], '2').map((x) => x.id), ['C']);
eq('missing domain is empty, not overall', L.worksFor(years[2], '4'), []);
eq('no query keeps every year', L.search(years, '', '').map((y) => y.year), [1976, 1979, 1998]);
eq('domain with no works drops the year', L.search(years, '3', '').map((y) => y.year), [1976, 1979]);
eq('title search', L.search(years, '', 'search engine').map((y) => y.year), [1998]);
eq('author search, accent- and case-blind', L.search(years, '', 'EFRÓN').map((y) => y.year), [1979]);
eq('every word must match', L.search(years, '', 'brin cryptography'), []);

// A query word must START a word of the haystack, and that is checked at EVERY occurrence
// -- including the one at index 1. mutwatch 2026-12-26 found `i > 0` -> `i > 1` surviving
// (poy-logic.js:66): with it, a match one character into a word is accepted because the
// guard skips itself at i === 1, so "ootstrap" would find "Bootstrap Methods" and "rypto"
// would find "cryptography". Every other prefix test here matches at index 0 or after a
// space, so none of them reach that guard at i === 1. Length > SHORT on purpose: a short
// word fails the trailing-boundary test anyway and so cannot tell the two apart.
eq('a word starting one character into a haystack word is not a prefix match',
   L.search(years, '', 'ootstrap'), []);
eq('  the same word from its real start still matches  [else the check above is vacuous]',
   L.search(years, '', 'bootstrap').map((y) => y.year), [1979]);
// NOT a kill for that mutant, and labelled so deliberately: "rypto" sits at index 19 of
// "new directions in cryptography", and `i > 0` vs `i > 1` can only differ at i === 1
// exactly. Only a haystack whose FIRST word is the one matched into reaches the guard
// there, which is why the "ootstrap" case above is the one that kills. Kept as a plain
// mid-word regression test, under a name that does not claim more than it does.
eq('mid-word is not a prefix match anywhere else either  [general, kills no mutant here]',
   L.search(years, '', 'rypto'), []);
eq('a year finds that year', L.search(years, '', '1998').map((y) => y.year), [1998]);
eq('a year keeps all its works', L.search(years, '', '1979')[0]?.works.map((x) => x.id), ['B', 'C']);
eq('a decade finds its years', L.search(years, '', '1970s').map((y) => y.year), [1976, 1979]);
eq('year and word both apply', L.search(years, '', '1979 flavell')[0]?.works.map((x) => x.id), ['C']);
eq('year with a word from another year', L.search(years, '', '1998 efron'), []);
eq('a number that is not the year still matches text', L.search(years, '', '1999'), []);
eq('search keeps only matching works', L.search(years, '', 'flavell')[0].works.map((x) => x.id), ['C']);
eq('search within a field', L.search(years, '2', 'bootstrap'), []);
eq('count is the whole year unfiltered', L.search(years, '', 'efron')[0].count, 2346);
eq('count is the field\'s pool when filtered', L.search(years, '3', 'efron')[0].count, 700);

// A reader who knows the subject but not the title or the authors types the subject. topic
// and field are in the haystack for exactly that, and nothing searched for either until now
// (mutwatch: both `|| ''` on L26 survived). Both fields are real and populated in
// data/years.json ('Plant Diversity and Evolution' | 'Agricultural and Biological Sciences').
{
  const ys = [{ year: 2001, count: 1, domains: {},
    top: [w('E', 'Untitled', [['Ada L', 1]], { topic: 'Phylogenetics', field: 'Biology' }),
          w('F', 'Also untitled', [['Bo M', 1]], { topic: 'Cryptanalysis', field: 'Mathematics' })] }];
  eq('a work is found by its topic', L.search(ys, '', 'phylogenetics')[0]?.works.map((x) => x.id), ['E']);
  eq('a work is found by its field', L.search(ys, '', 'mathematics')[0]?.works.map((x) => x.id), ['F']);
  eq('a subject in neither topic nor field matches nothing', L.search(ys, '', 'geology'), []);
  eq('a missing topic or field is empty, not the word "undefined"',
    L.search([{ year: 2002, count: 1, domains: {}, top: [{ id: 'G', title: 'T', authors: [['N', 1]], cites: 1 }] }], '', 'undefined'), []);
}

// --- author line ----------------------------------------------------------------------
const many = w('E', 't', [['A1', 0], ['A2', 0], ['A3', 0], ['A4', 0], ['A5', 0], ['S6', 1], ['A7', 0]], { more: 10 });
const al = L.authorLine(many, 4);
eq('a Stanford author past the cut is pulled in', al.shown.map((a) => a.name), ['A1', 'A2', 'A3', 'A4', 'S6']);
ok('and flagged', al.shown[4].stanford && al.gap);
eq('hidden count includes names never shipped', al.hidden, 2 + 10);
const short = L.authorLine(w('F', 't', [['S1', 1], ['A2', 0]]), 4);
eq('short list shown whole', [short.shown.length, short.hidden, short.gap], [2, 0, false]);
ok('truncated flag passes through', L.authorLine(w('G', 't', [['A', 0]], { truncated: true })).truncated);
eq('truncated is a boolean either way, past the cut too', [L.authorLine(many, 4).truncated, L.authorLine({ ...many, truncated: 1 }, 4).truncated,
  L.authorLine(w('G', 't', [['A', 0]])).truncated], [false, true, false]);
eq('four names by default', L.authorLine(w('H', 't', [['A', 1], ['B', 0], ['C', 0], ['D', 0], ['E', 0]])).shown.length, 4);

// --- bar, urls, state -------------------------------------------------------------------
eq('bar of the max is 1', L.barFrac(46778, 46778), 1);
eq('bar of zero is 0', L.barFrac(0, 46778), 0);
ok('bar is log scale: 177 of 46,778 is visible', L.barFrac(177, 46778) > 0.4);
ok('bar is monotonic', L.barFrac(100, 1000) < L.barFrac(200, 1000));
// log10(cites + 1) / log10(max + 1): 9 of 99 is exactly half, 1 of 99 is log10(2)/2.
eq('a count above the max is a full bar', L.barFrac(500, 100), 1);
eq('bar values on the log scale', [L.barFrac(9, 99), +L.barFrac(1, 99).toFixed(6), L.barFrac(1, 1)], [0.5, +(Math.log10(2) / 2).toFixed(6), 1]);
// Compared with ===: eq() goes through JSON, which writes NaN as null.
eq('no bar for nonsense', [L.barFrac(5, 0), L.barFrac(-5, 100), L.barFrac(null, 100), L.barFrac(NaN, 100), L.barFrac(5, NaN)].map((x) => x === 0), [true, true, true, true, true]);
eq('doi preferred', L.workUrl({ id: 'W1', doi: 'https://doi.org/10.1/x' }), 'https://doi.org/10.1/x');
eq('openalex fallback', L.workUrl({ id: 'W1', doi: null }), 'https://openalex.org/W1');
eq('landing page when the DOI is dead', L.workUrl({ id: 'W1', doi: null, url: 'https://jmlr.org/x' }), 'https://jmlr.org/x');
eq('decade', [L.decadeOf(1979), L.decadeOf(1980), L.decadeOf(2025)], [1970, 1980, 2020]);
eq('state encodes', L.encodeState({ domain: '3', q: ' crypto ' }), '?f=3&q=crypto');
eq('empty state', L.encodeState({ domain: '', q: '' }), '');
eq('a field with no query', L.encodeState({ domain: '2' }), '?f=2');
eq('a query is cut at 80', L.decodeState('?q=' + 'x'.repeat(90)).q.length, 80);
eq('fold keeps a zero', L.fold(0), '0');
eq('state round-trips', L.decodeState(L.encodeState({ domain: '4', q: 'a b', order: 'new' })), { domain: '4', q: 'a b', order: 'new' });
eq('most cited round-trips', L.decodeState(L.encodeState({ domain: '', q: '', order: 'cited' })), { domain: '', q: '', order: 'cited' });
eq('newest first is in the address', L.encodeState({ domain: '', q: '', order: 'new' }), '?o=new');
eq('most cited is in the address', L.encodeState({ domain: '3', q: '', order: 'cited' }), '?f=3&o=cited');
eq('oldest first is the default and leaves no trace', [L.encodeState({ domain: '2', order: '' }), L.decodeState('').order, L.decodeState('?o=old').order], ['?f=2', '', '']);
eq('an unknown order is neither written nor read', [L.encodeState({ order: 'best' }), L.decodeState('?o=CITED').order, L.decodeState('?o=best').order], ['', '', '']);

// --- order ------------------------------------------------------------------------------
{
  const rows = [{ year: 1931 }, { year: 2019 }, { year: 1957 }, { year: 2026 }, { year: 1900 }];
  eq('newest first sorts by year, descending', L.ordered(rows, 'new').map((r) => r.year), [2026, 2019, 1957, 1931, 1900]);
  eq('oldest first keeps the data order', L.ordered(rows, '').map((r) => r.year), [1931, 2019, 1957, 2026, 1900]);
  eq('ordering never flips the rows it was given', rows.map((r) => r.year), [1931, 2019, 1957, 2026, 1900]);
  // misordered, with a tied pair given newer-first so a stable sort alone would keep it wrong
  const c = (year, cites) => ({ year, works: [{ cites }, { cites: 99999 }] });
  const cr = [c(1931, 500), c(2019, 9000), c(1990, 40), c(1957, 9000), c(2026, 120)];
  eq('most cited sorts by the first work, ties to the older year', L.ordered(cr, 'cited').map((r) => r.year), [1957, 2019, 1931, 2026, 1990]);
  eq('most cited never flips the rows it was given', cr.map((r) => r.year), [1931, 2019, 1990, 1957, 2026]);

  // fetch.py writes cites: w.get("cited_by_count"), so a work OpenAlex has no count for
  // arrives as null. Null must read as 0 (last), not as 1 — which would tie it with the
  // genuinely-once-cited year and lift it above a real zero. Four rows, input misordered,
  // with 0 and null tied so the year tie-break is the only thing separating them.
  const nr = [{ year: 1990, works: [{ cites: null }] }, { year: 2000, works: [{ cites: 1 }] },
              { year: 1970, works: [{ cites: 0 }] }, { year: 1980, works: [{ cites: 5 }] }];
  eq('an uncounted paper (cites: null) sorts as zero, behind a single citation',
     L.ordered(nr, 'cited').map((r) => r.year), [1980, 2000, 1970, 1990]);
  // The same four rows fed in a different order. The comparator defaults BOTH sides, and a
  // default applied to only one of them is asymmetric: it survives the line above and shows
  // up only once the null row reaches the comparator as `a`, which depends on input order.
  const nr2 = [nr[1], nr[0], nr[2], nr[3]];
  eq('the citation order does not depend on the order the rows arrived in',
     L.ordered(nr2, 'cited').map((r) => r.year), [1980, 2000, 1970, 1990]);
}
eq('bad field falls back', L.decodeState('?f=9').domain, '');

// --- the running year -------------------------------------------------------------------
ok('the fetch year is partial', L.isPartial(2026, '2026-11-12'));
ok('a later year is partial', L.isPartial(2027, '2026-11-12'));
ok('the year before is not', !L.isPartial(2025, '2026-11-12'));
ok('an early-January fetch leaves older years final', !L.isPartial(1950, '2026-01-01'));
eq('as-of date', L.asOf('2026-11-02'), '2 Nov 2026');
eq('as-of keeps an unparseable date', L.asOf('soon'), 'soon');
eq('as-of rejects month 13', L.asOf('2026-13-01'), '2026-13-01');
// Both anchors of the ISO pattern carry weight, and neither was tested: without `^` a
// date with anything in front of it renders as that date, and without `$` an ISO
// *timestamp* renders as its date and silently drops the time. Either way the page would
// show a date the extract never claimed, so an unexpected shape must come back verbatim.
eq('as-of rejects a date with a prefix', L.asOf('as of 2026-11-02'), 'as of 2026-11-02');
eq('as-of rejects a timestamp rather than dropping its time', L.asOf('2026-11-02T08:00:00Z'), '2026-11-02T08:00:00Z');

// --- the regex anchors and flags search leans on ----------------------------------------
// These guard mutations that bin/mutate generates but nothing reached (2026-12-11): the
// `g` on a fold/dash replace (one occurrence folded, the rest left alone) and the `^`/`$`
// on the two year patterns (a query that merely CONTAINS a year matching that year).
{
  // Two combining marks in one string, so folding only the FIRST leaves the second behind.
  const acc = [{ year: 1897, count: 1, top: [w('E', 'Le suicide', [['\u00c9mile Durkhe\u00edm', 1]])], domains: {} }];
  eq('every accent folds, not just the first', L.search(acc, '', 'emile durkheim').map((y) => y.year), [1897]);

  // Two U+2010 dashes in one title. "k-means" has a one-letter part, so hasWord's
  // split-on-dash fallback cannot rescue it: the dash itself has to fold.
  const dsh = [{ year: 1982, count: 1, top: [w('F', 'Quasi\u2010Newton k\u2010means clustering', [['Stuart Lloyd', 1]])], domains: {} }];
  eq('every dash folds, not just the first', L.search(dsh, '', 'k-means').map((y) => y.year), [1982]);

  // `+x === year` already rejects most non-digits, so only a token Number() still reads as
  // the year gets through an unanchored \d{4}: "+1998" (no leading anchor) and "1998."
  // (no trailing one). Both are things a person actually types.
  eq('a year must be the whole word, not its tail', L.search(years, '', '+1998'), []);
  eq('a year must be the whole word, not its head', L.search(years, '', '1998.'), []);
  // A decade range: the first four characters are a real decade, so x.slice(0, 4) passes,
  // and the token both starts and ends with \d{3}0s -- it kills either missing anchor.
  eq('a decade range is not the decade at either end', L.search(years, '', '1970s-1980s'), []);
  // ...and the anchored forms still match, so the kills above are not just a dead branch.
  eq('a bare year still matches', L.search(years, '', '1976').map((y) => y.year), [1976]);
  eq('a bare decade still matches', L.search(years, '', '1970s').map((y) => y.year), [1976, 1979]);
}

// --- the shipped data -------------------------------------------------------------------
const here = fileURLToPath(new URL('.', import.meta.url));
const D = JSON.parse(readFileSync(here + 'data/years.json', 'utf8'));
const YS = D.years || D;
// "of N" under a field is that field's pool: never smaller than what it shows, never 0.
eq('shipped: every field\'s pool holds what it shows', YS.flatMap((y) => Object.entries(y.domains).filter(([d, ws]) => ws.length && !(y.domain_counts[d] >= ws.length)).map(([d]) => `${y.year}/${d}`)), []);
const Y = new Map(D.years.map((y) => [y.year, y]));
// Through the fetch year: a pinned last year left 2026 off the page all of November 2026.
const lastYear = Number(D.fetched.slice(0, 4));
eq('every year 1900 through the fetch year', D.years.map((y) => y.year), Array.from({ length: lastYear - 1899 }, (_, i) => 1900 + i));
ok('the fetch date is a real ISO date', /^\d{4}-\d{2}-\d{2}$/.test(D.fetched) && L.asOf(D.fetched) !== D.fetched);
ok('every year has a paper', D.years.every((y) => y.top.length >= 1));
ok('top lists are sorted by citations', D.years.every((y) => y.top.every((x, i) => i === 0 || y.top[i - 1].cites >= x.cites)));
ok('domain lists are sorted by citations', D.years.every((y) => Object.values(y.domains).every((l) => l.every((x, i) => i === 0 || l[i - 1].cites >= x.cites))));
ok('every work has a title, id and link', D.years.every((y) => y.top.every((x) => x.title && /^W\d+$/.test(x.id) && L.workUrl(x))));
// The traps build.py exists to catch, pinned with the years they were found in:
const firstTitles = D.years.map((y) => y.top[0].title.toLowerCase());
ok('1971 is not the 1962 Learning-by-Doing reprint', !/learning by doing/i.test(Y.get(1971).top[0].title));
ok('2017 is not Festinger 1957', !/cognitive dissonance/i.test(Y.get(2017).top[0].title));
ok('1990 is not Hotelling 1929', !/stability in competition/i.test(Y.get(1990).top[0].title));
ok('2001 is not the 1991 Cover & Thomas book', !/elements of information theory/i.test(Y.get(2001).top[0].title));
// Re-dated by their citations (build.py cited_before_its_year), found 2026-11-14 in any list:
const anyList = (y) => [...Y.get(y).top, ...Object.values(Y.get(y).domains).flat()].map((x) => x.title);
ok('2026 does not list Flavell\'s 1987 metacognition chapter', !anyList(2026).some((t) => /development of metacognition/i.test(t)));
ok('2024 does not list Traugott\'s 2002 semantic change book', !anyList(2024).some((t) => /regularity in semantic change/i.test(t)));
ok('2013 does not list Kahneman & Tversky 1984', !anyList(2013).some((t) => /choices, values, and frames/i.test(t)));
ok('the citation rule dropped something', (D.dropped['redated (cited before its year)'] || []).length >= 1);
ok('1960 is not a book review', !/\. By [A-Z]/.test(Y.get(1960).top[0].title));
ok('1906 is not "A Correction"', !/^a correction/i.test(Y.get(1906).top[0].title));
ok('no title is a paper of the year twice', new Set(firstTitles).size === firstTitles.length);
ok('no title appears in two years of any list', (() => {
  const seen = new Map();
  for (const y of D.years) {
    const here2 = new Set([...y.top, ...Object.values(y.domains).flat()].map((x) => x.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()));
    for (const t of here2) { if (seen.has(t)) return false; seen.set(t, y.year); }
  }
  return true;
})());
// Every work names a Stanford author, unless OpenAlex itself cut the list at 100. build.py
// used to keep only the first 8 names, so SciPy 1.0 (Stanford's paper of 2020, its Stanford
// author 66th) and 103 others shipped with nobody from Stanford to bold.
const all = D.years.flatMap((y) => [...y.top, ...Object.values(y.domains).flat()]);
const noStanford = all.filter((x) => !x.authors.some((a) => a[1]));
eq('no Stanford author only where the list is truncated', noStanford.filter((x) => !x.truncated).map((x) => x.id), []);
ok('2020\'s SciPy names its Stanford author', Y.get(2020).top[0].authors.some((a) => a[1]));
ok('the shipped name count adds up', all.every((x) => x.more >= 0 && x.authors.length <= 9));
// --- per-year share links ----------------------------------------------------------
eq('year link, every field', L.yearLink(years, 1998, ''), '#y1998');
ok('a year link never carries the order', !/o=/.test(L.yearLink(years, 1979, '3')));
eq('year link keeps a field the year has', L.yearLink(years, 1979, '3'), '?f=3#y1979');
eq('year link drops a field the year lacks', L.yearLink(years, 1998, '3'), '#y1998');
eq('year link drops an empty field list', L.yearLink(years, 1976, '1'), '#y1976');
eq('year link of an unknown year has no field', L.yearLink(years, 2001, '3'), '#y2001');
eq('hash year', L.hashYear('#y1998'), 1998);
eq('hash that is not a year', [L.hashYear('#foot'), L.hashYear('#y19980'), L.hashYear(''), L.hashYear(undefined)], [null, null, null, null]);
// '#y19980' above pins the trailing anchor; this pins the leading one, which nothing did:
// unanchored, '#yy1998' would end in a valid '#y1998' and scroll to a year nobody asked for.
eq('a hash that merely ends in a year is not one', [L.hashYear('#yy1998'), L.hashYear('#x#y1998')], [null, null]);
// Every link the page would hand out lands on a drawn row in that field.
for (const d of L.DOMAIN_KEYS) {
  const bad = D.years.filter((y) => { const u = L.yearLink(D.years, y.year, d); const s = L.decodeState(u.split('#')[0]);
    return !L.search(D.years, s.domain, s.q).some((r) => r.year === L.hashYear('#' + u.split('#')[1])); }).map((y) => y.year);
  eq(`shipped: every year link lands on its row (field '${d}')`, bad, []);
}
// Positive controls: the famous ones are still there.
ok('1976 has Diffie-Hellman', Y.get(1976).top.some((x) => /new directions in cryptography/i.test(x.title)));
ok('1998 has the Brin-Page search engine paper', Y.get(1998).top.some((x) => /hypertextual web search engine/i.test(x.title)));
ok('1979 is the bootstrap', /bootstrap/i.test(Y.get(1979).top[0].title));
ok('the Physical Sciences list exists for 1957', (Y.get(1957).domains['3'] || []).length >= 1);
// A DOI doi.org does not have is a dead link (check_dois.py lists them; build.py drops them).
// 10.5555 is ACM's unregistered pseudo-prefix: it never resolves, list or no list.
const DEAD = new Set(JSON.parse(readFileSync(here + '../data/dead-dois.json', 'utf8')).dead);
const shippedDois = D.years.flatMap((y) => [...y.top, ...Object.values(y.domains).flat()]).map((x) => x.doi).filter(Boolean);
eq('shipped: no DOI doi.org says it lacks', [...new Set(shippedDois.filter((d) => DEAD.has(d) || /\/10\.5555\//.test(d)))], []);
const lda = D.years.flatMap((y) => y.top).filter((x) => /latent dirichlet/i.test(x.title));
ok('LDA (2003) links to the paper at jmlr.org, not a dead DOI', lda.length >= 1 && lda.every((x) => /^https:\/\/www\.jmlr\.org\//.test(L.workUrl(x))));


// --- the empty state says what to do next ----------------------------------------------
{
  const doms = { 2: 'Social Sciences', 3: 'Physical Sciences', 4: 'Health Sciences' };
  eq('a field that hid a match offers every field back, singular',
    L.emptyHint(years, '3', 'metacognition', doms), { text: 'Nothing in Physical Sciences matches “metacognition”.', action: { domain: '', label: 'Show 1 year in every field' } });
  eq('the offer counts years, plural', L.emptyHint(years, '4', 'field', doms).action, { domain: '', label: 'Show 3 years in every field' });
  const fewer = L.emptyHint(years, '', 'bootstrap zebra', doms);
  ok('one word matching alone says drop words', /Try fewer words/.test(fewer.text) && fewer.action === null, JSON.stringify(fewer));
  const none = L.emptyHint(years, '', 'zebra', doms);
  ok('a miss everywhere says what the box reads, offers nothing', /top five/.test(none.text) && !/fewer words/.test(none.text) && none.action === null, JSON.stringify(none));
  const inField = L.emptyHint(years, '2', 'zebra', doms);
  ok('a miss in every field too is not offered every field', inField.action === null && /top five/.test(inField.text), JSON.stringify(inField));
  // "Try fewer words" is nonsense advice for a ONE-word query: there are no words to drop.
  // The guard is `words.length > 1 && ...`, and both halves were unpinned until 2026-11-24 --
  // `> 1` → `>= 1` and `&&` → `||` each make a single matching word take the drop-words
  // branch, and the sweep could already tell both apart. The 'bootstrap zebra' case above
  // only exercises the branch being TAKEN, so it cannot see either.
  const oneHit = L.emptyHint(years, '', 'bootstrap', doms);
  ok('a single word that does match is never told to use fewer words',
    !/fewer words/.test(oneHit.text) && /top five/.test(oneHit.text) && oneHit.action === null,
    JSON.stringify(oneHit));
  const emptyQ = L.emptyHint(years, '', '   ', doms);
  ok('a blank query has no words to drop either', !/fewer words/.test(emptyQ.text), JSON.stringify(emptyQ));
  // A miss links the same query over every Stanford paper on OpenAlex (2026-12-09).
  const filters = (h) => new URL(h).searchParams.get('filter').split(',');
  eq('a miss everywhere links every Stanford paper on OpenAlex, most cited first', none.link && [filters(none.link.href), new URL(none.link.href).searchParams.get('sort'), new URL(none.link.href).host],
    [[`authorships.institutions.lineage:${L.OPENALEX_STANFORD}`, 'title_and_abstract.search:zebra'], 'cited_by_count:desc', 'openalex.org']);
  eq('the link keeps the chosen field', filters(inField.link.href).at(-1), 'primary_topic.domain.id:2');
  ok('"try fewer words" links the whole query too', filters(fewer.link.href)[1] === 'title_and_abstract.search:bootstrap zebra', fewer.link?.href);
  eq('a field miss that every field would answer offers the field, not OpenAlex', L.emptyHint(years, '3', 'metacognition', doms).link, undefined);
  // "," separates filters, "|" ORs them, ":" splits key from value, "!" negates: any of them
  // left in would hand OpenAlex a different query, so each becomes a space.
  const odd = L.openAlexLink('CRISPR, Cas9|base:editing !off', '');
  eq('filter syntax in a query cannot become filter syntax in the link', filters(odd.href), [`authorships.institutions.lineage:${L.OPENALEX_STANFORD}`, 'title_and_abstract.search:CRISPR Cas9 base editing off']);
  eq('the label quotes the cleaned query', odd.label, 'Every Stanford paper on “CRISPR Cas9 base editing off”, on OpenAlex');
  eq('a query of only syntax gets no link', [L.openAlexLink(' ,|: ', ''), L.openAlexLink('', '')], [null, null]);
  eq('an unknown field is not passed on', filters(L.openAlexLink('x', '9').href).length, 2);
  // the case the link was built for, on the shipped data: no top five holds CRISPR
  const crispr = L.emptyHint(D.years, '', 'CRISPR', D.domains);
  ok('on the shipped data "CRISPR" misses and links OpenAlex', L.search(D.years, '', 'CRISPR').length === 0 && /title_and_abstract\.search:CRISPR&/.test(crispr.link?.href || ''), JSON.stringify(crispr));
  const shipped = L.emptyHint(D.years, '3', 'metacognition', D.domains);
  ok('on the shipped data a Physical Sciences miss offers every field', shipped.action && /^Show \d+ years? in every field$/.test(shipped.action.label), JSON.stringify(shipped));
}

{
  const top = L.ordered(L.search(D.years, '', ''), 'cited');
  const best = Math.max(...D.years.map((y) => y.top[0].cites));
  ok('most cited opens on the shipped data\'s most cited paper and keeps every year', top[0].works[0].cites === best && top.length === D.years.length
    && top.every((r, i) => !i || top[i - 1].works[0].cites >= r.works[0].cites), `${top[0].year} ${top[0].works[0].cites} vs ${best}`);
  const cell = L.ordered(L.search(D.years, '', 'cell'), 'cited');
  ok('under a search, most cited ranks by the best MATCH, not the year\'s top paper', cell.length > 1 && cell.every((r, i) => !i || cell[i - 1].works[0].cites >= r.works[0].cites));
  const all = L.ordered(L.search(D.years, '', ''), 'new');
  eq('newest first opens on the fetch year and ends at 1900', [all[0].year, all.at(-1).year, all.length], [Number(D.fetched.slice(0, 4)), 1900, D.years.length]);
  ok('the shipped data stays oldest first after a newest-first draw', D.years.every((y, i) => !i || D.years[i - 1].year < y.year));
}

// --- known-as names and dashed words (2026-12-07) -----------------------------------------
// The page's own description named PageRank and Diffie–Hellman; both searches found nothing.
{
  const hy = [{ year: 2020, count: 1, domains: {}, top: [
    w('W2066636486', 'The anatomy of a search engine', [['Sergey Brin', 1]]),
    w('Q1', 'k‐means++: careful seeding', [['Wei‐Hung Weng', 1]]), // U+2010, as OpenAlex writes them
    w('Q2', 'Means of knots', [['Ann Lee', 1]]),
    w('Q3', 'Latent dirichlet allocation', [['Andrew Y. Ng', 1], ['Michael I. Jordan', 1]]),
  ] }];
  eq('a known-as name finds a paper whose title lacks it', L.search(hy, '', 'pagerank')[0]?.works.map((x) => x.id), ['W2066636486']);
  eq('a work with no known-as name has none', L.knownAs({ id: 'Q2' }), []);
  eq('a typed hyphen matches U+2010 whole ("k" is too short to match as a part)', L.search(hy, '', 'k-means')[0]?.works.map((x) => x.id), ['Q1']);
  eq('a one-letter part never matches alone ("k" + "means" is not k-means)', L.search(hy, '', 'k-knots'), []);
  eq('an ASCII hyphen finds U+2010 in a name', L.search(hy, '', 'wei-hung')[0]?.works.map((x) => x.id), ['Q1']);
  // the boundary itself: a two-letter part counts, one letter does not
  eq('a two-letter part counts ("ng-jordan" is Ng and Jordan)', L.search(hy, '', 'ng-jordan')[0]?.works.map((x) => x.id), ['Q3']);
  eq('every part of a dashed word must match', L.search(hy, '', 'brin-hellman'), []);
}
// On the shipped data: the names a reader actually types, en dash and hyphen alike.
const find = (q) => L.search(D.years, '', q).map((r) => r.year);
eq('shipped: "PageRank" finds 1998', find('PageRank'), [1998]);
eq('shipped: "Diffie-Hellman" finds 1976', find('Diffie-Hellman'), [1976]);
eq('shipped: "Diffie–Hellman" (en dash) finds 1976', find('Diffie–Hellman'), [1976]);
// 1972's paper is not in that year's overall five, only in Social Sciences' five.
eq('shipped: "marshmallow" finds 1970, and 1972 under Social Sciences', [find('marshmallow'), L.search(D.years, '2', 'marshmallow').map((r) => r.year)], [[1970], [1970, 1972]]);
// A refetch that re-ids or drops a work would leave its name searching for nothing.
{
  const ids = new Set(D.years.flatMap((y) => [...y.top, ...Object.values(y.domains).flat()].map((x) => x.id)));
  eq('shipped: every known-as id is on the page', Object.keys(L.KNOWN).filter((id) => !ids.has(id)), []);
  ok('shipped: known-as covers at least 25 works', Object.keys(L.KNOWN).length >= 25);
}

// --- a query word starts a word; a short one is a whole word (2026-12-14) -----------------
// Matched anywhere, "Ng" (Andrew Ng) found 117 of 127 years on the shipped data, starting
// with 1902's "The Mechanism of Stomata"; "Li" 122, "Ho" 109.
{
  const sw = [{ year: 2001, count: 1, domains: {}, top: [
    w('S1', 'The mechanism of stomata', [['Ann Smith', 1]]),
    w('S2', 'Latent dirichlet allocation', [['Andrew Y. Ng', 1]]),
    w('S3', 'Life conditions of artemia', [['Ho-Ming Chen', 1]]),
    w('S4', 'Applied cryptography at Leeds', [['Bo Li', 1]], { field: 'AI' }),
    w('S5', 'Meta‐analysis of sleep', [['Lee Ross', 1]]),
    w('S6', 'Learning 3dmesh shapes', [['Kai Wu', 1]]),
  ] }];
  const ids = (q) => (L.search(sw, '', q)[0]?.works || []).map((x) => x.id);
  eq('a word inside another word does not match ("ng" in "mechanism")', ids('ng'), ['S2']);
  eq('a word must start a word, not end one ("ism")', ids('ism'), []);
  eq('a prefix of 3+ letters matches as you type ("crypt")', ids('crypt'), ['S4']);
  eq('a 3-letter prefix still counts ("lee" finds Lee and Leeds)', ids('lee'), ['S4', 'S5']);
  eq('a 2-letter word must be whole ("li" is Li, not "Life")', ids('li'), ['S4']);
  eq('a word right after a dash starts a word ("analysis")', ids('analysis'), ['S5']);
  eq('a word right after a dash can be short ("ming" of Ho-Ming, "ho" whole)', [ids('ming'), ids('ho')], [['S3'], ['S3']]);
  eq('the first word of the haystack starts a word', ids('the'), ['S1']);
  eq('a short word at the very end of the haystack is whole ("ai" is the field)', ids('ai'), ['S4']);
  // S4's first "li" is inside "applied": the scan must go on to the author "Li"
  eq('a short word is found past an earlier in-word hit ("appLIed", then "Li")', ids('li'), ['S4']);
  eq('each part of a dashed word must start a word too ("ism"+"mata" are inside S1)', ids('ism-mata'), []);
  eq('a digit is part of a word ("dmesh" is inside "3dmesh")', ids('dmesh'), []);
  ok('SHORT is 2: a 3-letter prefix is useful, a 2-letter one is noise', L.SHORT === 2);
}
// On the shipped data: the surname that flooded the list.
{
  const ng = find('Ng');
  ok('shipped: "Ng" finds Andrew Ng\'s 2003 LDA and not 1902', ng.includes(2003) && !ng.includes(1902), JSON.stringify(ng));
  ok('shipped: "Ng" finds a handful of years, not most of them', ng.length < 10, String(ng.length));
}

{
  const spaced = find('Diffie – Hellman'), joined = find('Diffie-Hellman');
  ok('shipped: a spaced dash "Diffie – Hellman" finds 1976 like "Diffie-Hellman" does', spaced.includes(1976) && JSON.stringify(spaced) === JSON.stringify(joined), JSON.stringify(spaced));
}

console.log(`${fail ? 'FAILED' : 'ok'}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
