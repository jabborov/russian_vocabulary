// Run from the project folder: npm install jsdom && node test.js
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');
class Local extends ResourceLoader { fetch(url,o){ return url.startsWith('file:') ? super.fetch(url,o) : null; } }
const vc = new VirtualConsole(); vc.on('jsdomError', e => { if(!/Could not load link|Not implemented: window\.scrollTo/.test(e.message)) console.error(e.message); });
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const store = {};               // shared localStorage across page loads
const tick = () => new Promise(r => setTimeout(r, 0));

async function load(url, setup){
  const dom = await JSDOM.fromFile(path.join(__dirname, url.split('?')[0]), {
    url: 'file://' + path.join(__dirname, url),
    runScripts: 'dangerously', resources: new Local(), virtualConsole: vc,
    beforeParse(w){
      const ls = { getItem:k=>k in store?store[k]:null, setItem:(k,v)=>{store[k]=String(v)}, removeItem:k=>{delete store[k]} };
      Object.defineProperty(w,'localStorage',{value:ls});
      w.matchMedia = () => ({ matches:false });
      w.scrollTo = () => {};
      w.__errors = []; w.addEventListener('error', e => w.__errors.push(e.message));
      if (setup) setup(w);
    }
  });
  await new Promise(r => dom.window.addEventListener('load', r));
  await tick();
  assert.deepStrictEqual(dom.window.__errors, [], 'JS errors: ' + dom.window.__errors);
  return dom.window;
}
const STRESS = '́';
const PRON = ['я', 'ты', 'он / она', 'мы', 'вы', 'они'];
const UZ_PRON = ['men', 'sen', 'u', 'biz', 'siz', 'ular'];
const plain = a => JSON.parse(JSON.stringify(a));     // page (jsdom) values -> Node values for deepStrictEqual
// Example sentence levels and the A / B / C button groups
const LV = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], GR = { A: ['A1', 'A2'], B: ['B1', 'B2'], C: ['C1', 'C2'] };
const levelsOf = (set, gs) => gs.flatMap(g => GR[g]).filter(lv => set[LV.indexOf(lv)]);      // levels shown for a word
const sentencesOf = (set, gs) => levelsOf(set, gs).map(lv => set[LV.indexOf(lv)]);
const savedGroups = () => JSON.parse(store['ru-vocab-level']);

(async () => {
  // ----- Data: Part 1, about 10,000 words; every word complete -----
  // project layout (the same as english_vocabulary): data inside verbs.js / synonyms.js, synonym dictionary by letter
  ['verbs-data.js', 'synonyms-data.js'].forEach(f => assert.ok(!fs.existsSync(path.join(__dirname, f)), f + ' should not exist'));
  let w = await load('index.html');
  const D = w.VOCAB_DATA_PART1, EX = w.VOCAB_EXAMPLES_PART1, P1 = Object.keys(D);
  assert.deepStrictEqual(plain(w.VOCAB_LEVELS), LV);              // A1 … C2; the A / B / C buttons show two levels each
  assert.ok(P1.length >= 100, 'topics: ' + P1.length);
  assert.deepStrictEqual(P1, P1.map((_, i) => String(i + 1).padStart(4, '0')));
  assert.deepStrictEqual(Object.keys(w.VOCAB_DATA), []);            // Part 2: no topics yet
  let verbs = 0, total = 0;
  const all = new Set();
  P1.forEach(k => {
    const t = D[k];
    assert.ok(t.words.length >= 20, k + ': ' + t.words.length + ' words');
    if (Number(k) <= 40) assert.ok(t.words.length > 50, k + ': expanded beyond the first words');
    assert.ok(t.title && t.title_uz && t.desc, k);
    t.words.forEach(x => {
      total++;
      const id = k + ' ' + x.w;
      assert.ok(!all.has(x.w), 'word in two topics: ' + id); all.add(x.w);
      assert.ok(/^[а-яё][а-яё \-]*$/i.test(x.w), id);
      assert.strictEqual(x.st.replace(/́/g, ''), x.w, id);
      assert.ok(x.tr && /[a-z]/i.test(x.tr.replace(/\([^)]*\)/g, '')), id + ': Uzbek translation');
      assert.ok(x.en && /[a-z]/i.test(x.en) && !/[а-яё]/i.test(x.en) && x.en.length <= 80, id + ': English translation');
      const set = EX[k][x.w];
      assert.ok(set.length === 6 && set.every(Boolean), id + ': A1–C2 sentences');
      assert.strictEqual(new Set(set.filter(Boolean)).size, set.filter(Boolean).length, id + ': the sentences differ');
      if(x.p === 'noun') assert.ok(['m','f','n','pl'].includes(x.g), id + ': gender');
      if(x.p === 'verb'){
        verbs++;
        const f = w.verbForms(x);
        assert.ok(f, id + ': verb forms');
        assert.strictEqual(f.past.length, 4, id);
        assert.strictEqual(f.fut.length, 6, id);
        if(f.asp === 'impf') assert.strictEqual(f.pres.length, 6, id); else assert.strictEqual(f.pres, null, id);
        // Uzbek translation of every form, starting with the pronoun
        ['pres', 'past', 'fut'].forEach(k2 => {
          if(k2 === 'pres' && f.asp === 'pf') return assert.strictEqual(f.uz.pres, null, id);
          assert.strictEqual(f.uz[k2].length, 6, id + ' uz ' + k2);
          f.uz[k2].forEach((u, i) => assert.ok(u.startsWith(UZ_PRON[i] + ' ') && !/[а-яё]/i.test(u), id + ' uz ' + k2 + ': ' + u));
        });
      }
      const rel = w.adjRelated(x);
      if(rel) rel.syn.concat(rel.ant).forEach(s => assert.ok(w.VocabInfo.has(s) || w.VocabInfo.hasExtra(s), id + ': ' + s));
    });
  });
  assert.ok(total >= 9500 && total <= 10800, 'words: ' + total);
  assert.ok(verbs >= 1000, 'verbs: ' + verbs);
  console.log(`data: ${P1.length} topics, ${total} words, ${verbs} verbs`);

  // ----- Main page: Part 1 by default, Part 2 empty, switch remembered -----
  const cardHrefs = () => [...w.document.querySelectorAll('.topic-card')].map(a => a.getAttribute('href'));
  assert.deepStrictEqual(cardHrefs(), P1.map(k => `topic.html?topic=${k}&part=1`));
  assert.ok(w.document.querySelector('.part-btn[data-part="1"]').classList.contains('active'));
  assert.strictEqual(w.document.querySelector('.topic-card h2').textContent, D['0001'].title);
  assert.ok(w.document.querySelector('.topic-card p').textContent.startsWith(D['0001'].title_uz));
  assert.deepStrictEqual([...w.document.querySelectorAll('.topic-count')].map(e => e.textContent), P1.map(k => `${D[k].words.length} words`));
  assert.strictEqual(w.document.getElementById('tg-link'), null);
  w.document.querySelector('.part-btn[data-part="2"]').click();
  assert.strictEqual(w.document.querySelector('.empty-part').textContent, 'No topics in Part 2 yet.');
  assert.strictEqual(store['ru-vocab-part'], '2');
  w = await load('index.html');
  assert.strictEqual(w.document.querySelectorAll('.topic-card').length, 0);   // remembered
  w.document.querySelector('.part-btn[data-part="1"]').click();
  assert.strictEqual(w.document.querySelectorAll('.topic-card').length, P1.length);
  // the English site's saved settings (same origin on GitHub Pages) are not used
  assert.ok(!Object.keys(store).some(k => k.startsWith('vocab-')));

  // completed-topic star
  const star = w.document.querySelector('.topic-star');
  star.click();
  assert.ok(w.document.querySelector('.topic-card').classList.contains('done'));
  assert.deepStrictEqual(JSON.parse(store['ru-vocab-done']), ['1:0001']);
  star.click();
  assert.deepStrictEqual(JSON.parse(store['ru-vocab-done']), []);

  // ----- Search: Russian words (ё = е, stress ignored), English and Uzbek translations -----
  const hitWords = q => {
    const i = w.document.getElementById('global-search');
    i.value = q; i.dispatchEvent(new w.Event('input'));
    return [...w.document.querySelectorAll('.search-hit')].map(a => new URLSearchParams(a.getAttribute('href').split('?')[1]).get('q'));
  };
  assert.strictEqual(hitWords('мама')[0], 'мама');
  assert.ok(hitWords('дешевый').includes('дешёвый'), 'ё = е');
  assert.ok(hitWords('ДЕШЁВЫЙ').includes('дешёвый'), 'case');
  assert.ok(hitWords('ма' + STRESS + 'ма').includes('мама'), 'stress mark ignored');
  assert.ok(hitWords('ona').includes('мама'), 'Uzbek translation');
  { const mama = D['0002'].words.find(x => x.w === 'мама');
    assert.ok(hitWords(mama.en.split(/[,(]/)[0].trim()).includes('мама'), 'English translation'); }
  { const a = w.document.querySelector('.search-hit');
    assert.ok(/^topic\.html\?topic=\d{4}&part=1&q=/.test(a.getAttribute('href')));
    assert.ok(/^Part 1 · \d{4} · /.test(a.querySelector('.hit-topic').textContent)); }
  // words of a new topic are found too
  { const k = P1[P1.length - 1], x = D[k].words[0];
    assert.ok(hitWords(x.w).includes(x.w), 'last topic word: ' + x.w); }
  hitWords('zzzz');
  assert.strictEqual(w.document.querySelector('.search-empty').textContent, 'No words match your search.');
  hitWords('');
  assert.ok(w.document.getElementById('search-results').hidden);

  // ----- Every topic page -----
  for (const k of P1) {
    const t = await load(`topic.html?topic=${k}&part=1`), topic = D[k], n = topic.words.length;
    assert.strictEqual(t.document.querySelectorAll('.entry').length, n, k);
    assert.strictEqual(t.document.getElementById('topic-title').textContent, topic.title);
    assert.strictEqual(t.document.getElementById('topic-number').textContent, `Part 1 · ${k}`);
    assert.ok(t.document.getElementById('topic-desc').textContent.startsWith(topic.title_uz + ' · '));
    assert.strictEqual(t.document.title, `${topic.title} — Russian Vocabulary`);
    assert.deepStrictEqual([...t.document.querySelectorAll('.level-btn')].map(b => [b.textContent, b.classList.contains('active')]), [['A', true], ['B', false], ['C', false]]);   // A on by default
    const tr = await t.loadTopicTranslations('1', k);
    await tick();
    assert.ok(['A1', 'A2'].every(lv => tr[lv]) && Object.keys(tr).every(lv => LV.includes(lv)), k + ': translations by level');
    [...t.document.querySelectorAll('.entry')].forEach((c, i) => {
      const x = topic.words[i], id = k + ' ' + x.w;
      assert.strictEqual(c.querySelector('.entry-no').textContent, String(i + 1));
      assert.strictEqual(c.querySelector('.entry-word').textContent, x.st, id);
      assert.strictEqual(c.querySelector('.entry-pos').textContent, x.p, id);
      assert.strictEqual(c.querySelector('.entry-tr').textContent, x.tr, id);
      // the English translation, with the Uzbek translation directly below it
      assert.strictEqual(c.querySelector('.entry-en').textContent, x.en, id);
      assert.strictEqual(c.querySelector('.entry-en').nextElementSibling, c.querySelector('.entry-tr'), id);
      assert.strictEqual(c.querySelectorAll('.status-btn').length, 3);
      assert.strictEqual(c.querySelector('.dict-link').getAttribute('href'), 'https://ru.wiktionary.org/wiki/' + encodeURIComponent(x.w));
      // group A (default): the A1 and A2 sentences, each followed by its Uzbek translation
      const exs = [...c.querySelectorAll('.entry-ex')];
      assert.deepStrictEqual(exs.map(e => e.querySelector('.ex-lv').textContent), ['A1', 'A2'], id);
      exs.forEach((e, j) => {
        assert.strictEqual(e.querySelector('.ex-t').textContent, EX[k][x.w][j], id);
        assert.ok(e.nextElementSibling.classList.contains('entry-uzex'), id);
        assert.strictEqual(e.nextElementSibling.textContent, 'UZ' + tr[LV[j]][x.w], id);
      });
      // every sentence of every level has an Uzbek translation
      EX[k][x.w].forEach((ru, j) => { if(ru) assert.ok(tr[LV[j]][x.w] && !/[а-яё]/i.test(tr[LV[j]][x.w]), id + ': Uzbek ' + LV[j] + ' sentence'); });
      // gender / aspect
      const gram = c.querySelector('.gram');
      if(x.p === 'noun') assert.strictEqual(gram.textContent, { m: 'masculine', f: 'feminine', n: 'neuter', pl: 'plural only' }[x.g], id);
      // verbs: present, past and future, each form with its Uzbek translation
      const vf = c.querySelector('.vf');
      if(x.p === 'verb'){
        const f = t.verbForms(x);
        assert.ok(vf, id + ': verb table');
        assert.ok(gram.textContent.startsWith(f.asp === 'pf' ? 'perfective' : 'imperfective'), id);
        if(f.pair) assert.ok(gram.textContent.includes(f.pair), id);
        const tenses = [...vf.querySelectorAll('.vf-tense')];
        assert.deepStrictEqual(tenses.map(e => e.querySelector('.vf-h').textContent), ['Present', 'Past', 'Future'], id);
        const cells = tense => [...tense.querySelectorAll('.vf-row')].map(r => [r.querySelector('.vf-p').textContent, r.querySelector('.vf-ru').textContent, r.querySelector('.vf-uz').textContent]);
        if(f.pres) assert.deepStrictEqual(cells(tenses[0]), PRON.map((p, j) => [p, f.pres[j], f.uz.pres[j]]), id);
        else assert.strictEqual(tenses[0].querySelector('.vf-none').textContent, 'Perfective verbs have no present tense.', id);
        assert.deepStrictEqual(cells(tenses[1]), PRON.map((p, j) => [p, j < 3 ? `${f.past[0]} / ${f.past[1]}` : f.past[3], f.uz.past[j]]), id);
        assert.deepStrictEqual(cells(tenses[2]), PRON.map((p, j) => [p, f.fut[j], f.uz.fut[j]]), id);
        if(f.asp === 'impf') assert.strictEqual(f.fut[0], 'буду ' + x.w, id);
        assert.ok(vf.querySelector('.vf-note').textContent.includes(f.past[2]), id);
      } else assert.strictEqual(vf, null, id);
      // synonyms / opposites
      const rel = t.adjRelated(x), line = c.querySelector('.entry-related');
      if(rel){
        assert.ok(line, id);
        if(rel.syn.length) assert.ok(line.textContent.includes('Synonyms: ' + rel.syn.join(', ')), id);
        if(rel.ant.length) assert.ok(line.textContent.includes('Opposites: ' + rel.ant.join(', ')), id);
        assert.strictEqual(line.querySelectorAll('.wi-link').length, rel.syn.length + rel.ant.length, id + ': every synonym is clickable');
      } else assert.strictEqual(line, null, id);
    });
    assert.strictEqual(t.document.getElementById('count').textContent, `${n} of ${n} words · A1 + A2 examples`);
  }

  // ----- A / B / C buttons: each shows / hides its two levels, any combination (saved, shared) -----
  const n3 = D['0003'].words.length, w3 = D['0003'].words[0].w, set3 = EX['0003'][w3];
  w = await load('topic.html?topic=0003&part=1');
  const lvl = g => w.document.querySelector(`.level-btn[data-level="${g}"]`);
  const shown = () => [...w.document.querySelector('.entry').querySelectorAll('.ex-lv')].map(e => e.textContent);
  const shownText = () => [...w.document.querySelector('.entry').querySelectorAll('.ex-t')].map(e => e.textContent);
  const active = () => [...w.document.querySelectorAll('.level-btn.active')].map(b => b.textContent);
  assert.deepStrictEqual([...w.document.querySelectorAll('.level-btn')].map(b => b.textContent), ['A', 'B', 'C']);
  assert.deepStrictEqual(active(), ['A']);
  assert.deepStrictEqual(shown(), ['A1', 'A2']);
  lvl('A').click();                                                 // A off: examples hidden
  assert.deepStrictEqual(active(), []);
  assert.strictEqual(w.document.querySelectorAll('.entry-ex').length, 0);
  assert.deepStrictEqual(savedGroups(), []);
  assert.strictEqual(w.document.getElementById('count').textContent, `${n3} of ${n3} words · examples hidden`);
  lvl('B').click();                                                 // B: B1 + B2
  assert.deepStrictEqual(savedGroups(), ['B']);
  assert.deepStrictEqual(shown(), levelsOf(set3, ['B']));
  assert.deepStrictEqual(shownText(), sentencesOf(set3, ['B']));
  assert.strictEqual(w.document.getElementById('count').textContent, `${n3} of ${n3} words · B1 + B2 examples`);
  lvl('C').click();                                                 // B + C
  assert.deepStrictEqual(savedGroups(), ['B', 'C']);
  assert.deepStrictEqual(shown(), levelsOf(set3, ['B', 'C']));
  w = await load('topic.html?topic=0003&part=1');                   // remembered
  assert.deepStrictEqual(active(), ['B', 'C']);
  lvl('A').click();                                                 // A + B + C: all levels, in order
  assert.deepStrictEqual(savedGroups(), ['A', 'B', 'C']);
  assert.deepStrictEqual(shown(), levelsOf(set3, ['A', 'B', 'C']));
  assert.deepStrictEqual(shownText(), sentencesOf(set3, ['A', 'B', 'C']));
  { const tr3 = await w.loadTopicTranslations('1', '0003'); await tick();
    const uz = [...w.document.querySelector('.entry').querySelectorAll('.entry-uzex')].map(e => e.textContent);
    assert.deepStrictEqual(uz, levelsOf(set3, ['A', 'B', 'C']).map(lv => 'UZ' + tr3[lv][w3])); }
  lvl('B').click(); lvl('C').click();
  assert.deepStrictEqual(savedGroups(), ['A']);
  assert.deepStrictEqual(shown(), ['A1', 'A2']);
  // older saved settings (single levels from the A1/A2 switch) -> group A; nothing saved -> A
  for (const old of [['A1'], ['A2'], null]) {
    if(old) store['ru-vocab-level'] = JSON.stringify(old); else delete store['ru-vocab-level'];
    w = await load('topic.html?topic=0003&part=1');
    assert.deepStrictEqual(active(), ['A']);
    assert.strictEqual(w.document.querySelectorAll('.entry-ex').length, 2 * n3);
  }
  store['ru-vocab-level'] = JSON.stringify(['A']);

  // ----- Topic search: Russian, English and Uzbek, stress / ё ignored -----
  { const s = w.document.getElementById('search');
    const words = q => { s.value = q; s.dispatchEvent(new w.Event('input')); return [...w.document.querySelectorAll('.entry-word')].map(e => e.title); };
    assert.deepStrictEqual(words('суп'), ['суп']);
    assert.ok(words('sho\'rva').includes('суп'));
    assert.ok(words(D['0003'].words.find(x => x.w === 'суп').en.split(/[,(]/)[0].trim()).includes('суп'), 'English');
    assert.deepStrictEqual(words('СУ' + STRESS + 'П'), ['суп']);
    words('qqqq');
    assert.strictEqual(w.document.getElementById('no-results').style.display, 'block');
    assert.strictEqual(words('').length, n3);
    s.value = 'ужин'; s.dispatchEvent(new w.Event('input'));
    assert.strictEqual(w.document.querySelector('.entry-no').textContent, String(D['0003'].words.findIndex(x => x.w === 'ужин') + 1));
    s.value = ''; s.dispatchEvent(new w.Event('input')); }

  // ----- Synonyms and Translate toggles, theme -----
  w.document.getElementById('related-toggle').click();
  assert.strictEqual(w.document.documentElement.getAttribute('data-related'), 'off');
  assert.strictEqual(store['ru-vocab-related'], 'off');
  w.document.getElementById('related-toggle').click();
  assert.strictEqual(w.document.documentElement.getAttribute('data-related'), null);
  w.document.getElementById('translate-toggle').click();
  assert.strictEqual(w.document.documentElement.getAttribute('data-translate'), 'on');
  assert.strictEqual(store['ru-vocab-translate'], 'on');
  w = await load('topic.html?topic=0003&part=1');
  assert.strictEqual(w.document.documentElement.getAttribute('data-translate'), 'on');   // before first paint
  assert.strictEqual(w.document.getElementById('translate-toggle').getAttribute('aria-pressed'), 'true');
  w.document.getElementById('theme-toggle').click();
  assert.strictEqual(store['ru-vocab-theme'], 'light');

  // ----- Learning status, Today, Last word -----
  const card = w => [...w.document.querySelectorAll('.entry')].find(e => e.dataset.id === 'p1:0003|есть');
  card(w).querySelector('.status-btn[data-status="weak"]').click();
  assert.deepStrictEqual(JSON.parse(store['ru-vocab-status']), { 'p1:0003|есть': 'weak' });
  assert.ok(card(w).classList.contains('is-weak'));
  card(w).querySelector('.today-btn').click();
  assert.deepStrictEqual(JSON.parse(store['ru-vocab-today']), ['p1:0003|есть']);
  assert.strictEqual(card(w).querySelector('.today-btn').textContent, '★ Today');
  card(w).querySelector('.last-btn').click();
  assert.strictEqual(JSON.parse(store['ru-vocab-last']), 'p1:0003|есть');
  assert.ok(card(w).querySelector('.entry-last'));
  w = await load('topic.html?topic=0003&part=1');
  assert.ok(card(w).classList.contains('is-weak'));
  assert.ok(card(w).querySelector('.today-btn').classList.contains('active'));
  assert.ok(card(w).querySelector('.entry-last'));

  w = await load('index.html');
  const lastBtn = w.document.getElementById('last-word');
  assert.strictEqual(lastBtn.disabled, false);
  assert.strictEqual(w.VocabLast.get().url, 'topic.html?topic=0003&part=1&word=' + encodeURIComponent('есть'));
  assert.ok(lastBtn.title.includes('есть'));
  assert.strictEqual(w.document.querySelector('#today-open .today-count').textContent, '(1)');
  w.document.getElementById('today-open').click();
  await w.loadTopicTranslations('1', '0003'); await tick();     // the panel redraws when the topic's translations have loaded
  { const item = w.document.querySelector('.td-item');
    assert.strictEqual(item.dataset.id, 'p1:0003|есть');
    assert.strictEqual(item.querySelector('.td-word').textContent, 'есть');
    assert.strictEqual(item.querySelector('.td-uz').textContent, 'yemoq');
    assert.strictEqual(item.querySelector('.td-en').textContent, D['0003'].words.find(x => x.w === 'есть').en);
    assert.strictEqual(item.querySelector('.td-en').nextElementSibling, item.querySelector('.td-uz'));
    assert.ok(item.querySelector('.vf .vf-uz'), 'verb forms with Uzbek in Today');
    assert.deepStrictEqual([...item.querySelectorAll('.td-ex .lv')].map(e => e.textContent), ['A1', 'A2']);
    assert.strictEqual(item.querySelectorAll('.td-uzex').length, 2);
    assert.ok(item.querySelector('.td-st[data-status="weak"]').classList.contains('active'));
    assert.deepStrictEqual([...w.document.querySelectorAll('.td-lv')].map(b => b.textContent), ['A', 'B', 'C']);
    const tdLv = g => w.document.querySelector(`.td-lv[data-level="${g}"]`);
    const tdShown = () => [...w.document.querySelectorAll('.td-item .td-ex .lv')].map(e => e.textContent);
    const setE = EX['0003']['есть'];
    tdLv('A').click();                                             // A off
    assert.deepStrictEqual(savedGroups(), []);
    assert.deepStrictEqual(tdShown(), []);
    tdLv('B').click();                                             // B on
    assert.deepStrictEqual(savedGroups(), ['B']);
    assert.ok(tdLv('B').classList.contains('active') && !tdLv('A').classList.contains('active'));
    assert.deepStrictEqual(tdShown(), levelsOf(setE, ['B']));
    tdLv('A').click(); tdLv('B').click();                          // back to A
    assert.deepStrictEqual(savedGroups(), ['A']);
    assert.deepStrictEqual(tdShown(), ['A1', 'A2']);
    w.document.getElementById('td-copy').click();
    assert.ok(w.document.getElementById('td-url').value.endsWith('index.html?today=' + encodeURIComponent('p1:0003|есть')));
    w.document.querySelector('.td-remove').click();
    assert.deepStrictEqual(JSON.parse(store['ru-vocab-today']), []);
    assert.ok(w.document.querySelector('.td-empty')); }
  // shared Today link (a word of a new topic too)
  { const last = P1[P1.length - 1], lw = D[last].words[0].w;
    const ids = ['p1:0002|мама', `p1:${last}|${lw}`];
    w = await load('index.html?today=' + ids.map(encodeURIComponent).join('~'));
    assert.deepStrictEqual(JSON.parse(store['ru-vocab-today']), ids);
    assert.ok(w.document.querySelector('.td-backdrop').classList.contains('open'));
    assert.strictEqual(w.document.querySelectorAll('.td-item').length, 2); }

  // ----- Random word -----
  w = await load('index.html');
  assert.strictEqual(w.VocabRandom.poolSize, total);
  for (let i = 0; i < 60; i++) {
    w.VocabRandom.show();
    await tick();
    const d = w.document, m = /^Part 1 · (\d{4}) · (.+)$/.exec(d.getElementById('rw-topic').textContent);
    assert.ok(m);
    const it = D[m[1]].words.find(x => x.st === d.getElementById('rw-word').textContent);
    assert.ok(it, 'random word exists');
    assert.strictEqual(d.getElementById('rw-uz').textContent, it.tr);
    assert.strictEqual(d.getElementById('rw-en').textContent, it.en);
    assert.strictEqual(d.getElementById('rw-verb-row').hidden, it.p !== 'verb');
    if(it.p === 'verb') assert.strictEqual(d.querySelectorAll('#rw-verb .vf-tense').length, 3);
    const gs = savedGroups();
    assert.deepStrictEqual([...d.querySelectorAll('#rw-ex .rw-t')].map(e => e.textContent), sentencesOf(EX[m[1]][it.w], gs));
    assert.deepStrictEqual([...d.querySelectorAll('#rw-ex .rw-lv')].map(e => e.textContent), levelsOf(EX[m[1]][it.w], gs));
    if(i === 30) store['ru-vocab-level'] = JSON.stringify(['A', 'B', 'C']);   // the second half: all groups
    assert.strictEqual(d.getElementById('rw-oxford').getAttribute('href'), 'https://ru.wiktionary.org/wiki/' + encodeURIComponent(it.w));
    assert.strictEqual(d.getElementById('rw-topic').getAttribute('href'), `topic.html?topic=${m[1]}&part=1`);
  }
  w.VocabRandom.close();

  // ----- Synonym / opposite popup -----
  w = await load('topic.html?topic=0010&part=1');
  { const c = [...w.document.querySelectorAll('.entry')].find(e => e.dataset.id === 'p1:0010|дорогой');
    const link = [...c.querySelectorAll('.wi-link')].find(b => b.dataset.w === 'дешёвый');
    assert.ok(!link.classList.contains('wi-extra'), 'topic word: normal colour');
    link.click();
    await tick(); await tick();
    const pop = w.document.querySelector('.wi-backdrop');
    assert.ok(pop.classList.contains('open'));
    assert.strictEqual(w.document.getElementById('wi-title').textContent, 'дорого́й');
    const cur = pop.querySelector('.wi-current');
    assert.strictEqual(cur.dataset.w, 'дешёвый');
    assert.strictEqual(cur.querySelector('.wi-tr').textContent, 'arzon');
    assert.strictEqual(cur.querySelector('.wi-en').textContent, D['0010'].words.find(x => x.w === 'дешёвый').en);
    const setD = EX['0010']['дешёвый'];
    assert.deepStrictEqual([...cur.querySelectorAll('.wi-ex .t')].map(e => e.textContent), sentencesOf(setD, savedGroups()));
    assert.strictEqual(cur.querySelectorAll('.wi-exuz').length, levelsOf(setD, savedGroups()).length);
    w.VocabInfo.close(); }
  // every clickable synonym in the whole Part 1 opens a popup that shows it (topic word or dictionary word)
  { let checked = 0, green = 0;
    for (const k of P1) {
      const t = await load(`topic.html?topic=${k}&part=1`);
      for (const b of [...t.document.querySelectorAll('.wi-link')]) {
        b.click();
        // a dictionary word: its entry file (extra/<letter>.js) loads on first use, "Loading…" until then
        if(b.classList.contains('wi-extra') && !t.VocabInfo.extraEntry(b.dataset.w)){
          assert.ok(t.document.querySelector('.wi-current .wi-loading'), k + ' ' + b.dataset.w + ': loading');
          await t.VocabInfo.open(b.dataset.w, b.dataset.of, b.dataset.ofp);
          await tick();
        }
        const cur = t.document.querySelector('.wi-current');
        assert.ok(cur && cur.dataset.w === b.dataset.w, k + ' ' + b.dataset.w);
        assert.ok(cur.querySelector('.wi-tr').textContent.trim(), k + ' ' + b.dataset.w + ': translation');
        if(b.classList.contains('wi-extra')){
          green++;
          assert.ok(cur.classList.contains('wi-xword'));
          assert.strictEqual(cur.querySelector('.wi-src').textContent, 'Synonym dictionary · not in a topic');
        }
        t.VocabInfo.close();
        checked++;
      }
    }
    assert.ok(checked > 300 && green > 0, `synonym links: ${checked}, dictionary: ${green}`); }

  // ----- ?word= opens a word (Last word) and ?q= filters the topic -----
  w = await load('topic.html?topic=0002&part=1&q=' + encodeURIComponent('мама'));
  assert.deepStrictEqual([...w.document.querySelectorAll('.entry-word')].map(e => e.title), ['мама']);
  w = await load('topic.html?topic=0002&part=1&word=' + encodeURIComponent('брат'));
  assert.strictEqual(w.document.querySelector('.entry.is-target').dataset.id, 'p1:0002|брат');
  // unknown part / topic falls back to Part 1, first topic
  w = await load('topic.html?topic=9999&part=2');
  assert.strictEqual(w.document.getElementById('topic-number').textContent, 'Part 1 · 0001');

  console.log('All tests passed.');
})().catch(e => { console.error('FAIL', e.message, (e.stack || '').split('\n').find(l => l.includes('test.js:')) || ''); process.exit(1); });
