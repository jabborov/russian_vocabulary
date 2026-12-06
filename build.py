#!/usr/bin/env python3
"""Build the site's data files from the topic sources in src/part<P>/NNNN.json.

Run from the project folder:
  python3 build.py                     check every source and write the data files
  python3 build.py --check FILE ...    only check: report the problems of the given source files, write nothing

(src/FORMAT.md describes the source format.)

Writes, for every part:
  data_part1.js / data.js            words: Russian word, stress, part of speech, gender, Uzbek translation
  examples_part1.js / examples.js    example sentences (Russian), one per level in VOCAB_LEVELS (A1 … C2; '' where missing)
  translations/part<P>/NNNN.js       Uzbek translations of the example sentences (loaded per topic)
and for all parts together:
  synonyms.js (data block)           synonyms and opposites
  verbs.js (data block)              present, past and future forms of the verbs with Uzbek translations
  extra/index.js, extra/<letter>.js  synonym dictionary: word list + entries by first letter (loaded when needed)

Words may also be added to a topic in src/add/part<P>/NNNN.json ({"words": [...], "extra": {...}});
they are appended to the topic's words.

The build stops with a list of problems if a source file is incomplete or inconsistent.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
STRESS = '́'
VOWELS = 'аеёиоуыэюяАЕЁИОУЫЭЮЯ'
POS = {'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'numeral', 'preposition',
       'conjunction', 'particle', 'interjection', 'phrase'}
GENDERS = {'m', 'f', 'n', 'pl'}
LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']   # example sentence levels (buttons A = A1 + A2, B = B1 + B2, C = C1 + C2)
REQUIRED_LEVELS = LEVELS                        # every word must have a sentence for each level
FUT_AUX = ['буду', 'будешь', 'будет', 'будем', 'будете', 'будут']
UZ_PRON = ['men', 'sen', 'u', 'biz', 'siz', 'ular']
PART_FILES = {
    '1': ('data_part1.js', 'VOCAB_DATA_PART1', 'examples_part1.js', 'VOCAB_EXAMPLES_PART1'),
    '2': ('data.js', 'VOCAB_DATA', 'examples.js', 'VOCAB_EXAMPLES'),
}

errors, warnings = [], []


def err(where, msg):
    errors.append((where, msg))


def norm(s):
    return s.replace(STRESS, '').replace('ё', 'е').replace('Ё', 'Е').lower().strip()


def syllables(s):
    return sum(1 for c in s if c in VOWELS)


# ----- Uzbek verb forms -----
# Russian present   -> Uzbek present continuous (hozirgi zamon):  men o'qiyapman
# Russian past      -> Uzbek past (o'tgan zamon):                 men o'qidim
# Russian future    -> Uzbek present-future (kelasi zamon):       men o'qiyman
UZ_VOWELS = set("aeiou")


def uz_conjugate(inf):
    """Uzbek infinitive ("o'qimoq", "yordam bermoq") -> {pres, past, fut}: six forms each, with the pronoun."""
    words = inf.strip().split(' ')
    last = words[-1]
    if not last.endswith('moq') or len(last) < 5:
        return None
    head = ' '.join(words[:-1])
    stem = last[:-3]
    vowel = stem[-1] in UZ_VOWELS
    pres = [stem + 'yap' + e for e in ('man', 'san', 'ti', 'miz', 'siz', 'tilar')]
    fut = [stem + ('y' if vowel else 'a') + e for e in ('man', 'san', 'di', 'miz', 'siz', 'dilar')]
    past = [stem + 'di' + e for e in ('m', 'ng', '', 'k', 'ngiz', 'lar')]
    full = lambda forms: [f'{p} {head + " " if head else ""}{f}' for p, f in zip(UZ_PRON, forms)]
    return {'pres': full(pres), 'past': full(past), 'fut': full(fut)}


# unstressed parts of hyphenated words: кто-нибудь, что-либо, кое-что
UNSTRESSED = {'нибудь', 'либо', 'кое'}


def check_stress(where, w, st):
    if not isinstance(st, str) or not st:
        return err(where, 'missing "st"')
    if st.replace(STRESS, '') != w:
        err(where, f'"st" {st!r} is not the word {w!r} with stress marks')
    for part in re.split(r'[\s\-]+', st):
        bare = part.replace(STRESS, '')
        if bare.lower() in UNSTRESSED:
            continue
        if syllables(bare) > 1 and STRESS not in part and 'ё' not in part.lower():
            err(where, f'no stress mark in {part!r}')
        if part.count(STRESS) > 1:
            err(where, f'more than one stress mark in {part!r}')
    for i, c in enumerate(st):
        if c == STRESS and (i == 0 or st[i - 1] not in VOWELS):
            err(where, f'stress mark not after a vowel in {st!r}')


def forms(where, v, key, n):
    f = v.get(key)
    if not (isinstance(f, list) and len(f) == n and all(isinstance(x, str) and x.strip() for x in f)):
        err(where, f'verb "{key}" must be {n} forms')
        return None
    if any(STRESS in x for x in f):
        err(where, f'verb "{key}" must not have stress marks')
    if any(re.search('[a-z]', x, re.I) for x in f):
        err(where, f'verb "{key}" must be Russian')
    return [x.strip() for x in f]


def check_verb(where, item):
    v = item.get('verb')
    if not isinstance(v, dict):
        err(where, 'verb without "verb" forms')
        return None
    asp = v.get('asp')
    if asp not in ('impf', 'pf'):
        err(where, 'verb "asp" must be "impf" or "pf"')
    out = {'asp': asp, 'pair': (v.get('pair') or '').strip()}
    out['past'] = forms(where, v, 'past', 4)
    if asp == 'impf':
        out['pres'] = forms(where, v, 'pres', 6)
        out['fut'] = forms(where, v, 'fut', 6) if 'fut' in v else [f'{a} {item["w"]}' for a in FUT_AUX]
    else:
        if v.get('pres'):
            err(where, 'perfective verb has no present tense')
        out['pres'] = None
        out['fut'] = forms(where, v, 'fut', 6)
    if re.search(r'(ся|сь)$', item['w']):
        for k in ('pres', 'past'):
            for x in out.get(k) or []:
                if not re.search(r'(ся|сь)$', x):
                    err(where, f'reflexive verb form without -ся/-сь: {x!r}')
    # Uzbek translations of the forms: from the Uzbek infinitive "uz", or given in "uz_forms"
    uz = (v.get('uz') or '').strip()
    gen = uz_conjugate(uz) if uz else None
    if not uz:
        err(where, 'verb needs "uz": the Uzbek infinitive (e.g. "o\'qimoq")')
    elif not gen and not v.get('uz_forms'):
        err(where, f'"uz" {uz!r} must be an Uzbek infinitive ending in -moq (or give "uz_forms")')
    if re.search('[а-яё]', uz, re.I):
        err(where, '"uz" must be Uzbek (Latin)')
    given = v.get('uz_forms') or {}
    if not isinstance(given, dict):
        err(where, '"uz_forms" must be {"pres": [...], "past": [...], "fut": [...]}')
        given = {}
    uzf = {}
    for k in ('pres', 'past', 'fut'):
        g = given.get(k)
        if g is not None:
            if not (isinstance(g, list) and len(g) == 6 and all(isinstance(x, str) and x.strip() for x in g)):
                err(where, f'"uz_forms.{k}" must be 6 forms (men … ular)')
                g = None
        uzf[k] = [x.strip() for x in g] if g else (gen or {}).get(k)
    if asp == 'pf':
        uzf['pres'] = None
    out['uz'] = uzf
    out['uz_inf'] = uz
    return out


LOWER_VOWELS = 'аеёиоуыэюя'


def fleeting_stems(x):
    """Stems with a fleeting vowel, so that other forms of the word are found too:
    лев -> льв (льва), орёл -> орл (орла), заяц -> зайц (зайца), овца -> овец (овец), ложка -> ложек,
    пень -> пн (пни), уголь -> угл (угля)."""
    out = []
    if len(x) >= 3 and x[-1] not in LOWER_VOWELS and x[-2] in 'оеёя' and x[-3] not in LOWER_VOWELS:
        out += [x[:-2] + x[-1], x[:-2] + 'ь' + x[-1]]                       # лев -> льв, орёл -> орл
    if len(x) >= 4 and x[-1] not in LOWER_VOWELS and x[-2] in 'ея' and x[-3] in LOWER_VOWELS:
        out.append(x[:-2] + 'й' + x[-1])                                    # заяц -> зайц
    if len(x) >= 4 and x[-1] in 'ао' and x[-2] not in LOWER_VOWELS and x[-3] not in LOWER_VOWELS:
        out += [x[:-2] + v + x[-2] for v in 'еео']                          # овца -> овец, окно -> окон
    if len(x) >= 4 and x[-1] == 'ь' and x[-2] not in LOWER_VOWELS and x[-3] in 'ое' and x[-4] not in LOWER_VOWELS:
        out.append(x[:-3] + x[-2])                                          # пень -> пн (пни), уголь -> угл (угля)
    return sorted({o for o in out if len(o) >= 2})


def check_en(where, en, required=False):
    """The English translation "en": Latin script, no Cyrillic, short (a word or a few glosses)."""
    if en is None and not required:
        return ''
    en = ' '.join(en.split()) if isinstance(en, str) else ''
    if not en:
        err(where, 'missing English translation "en"')
    elif re.search('[А-Яа-яЁё]', en) or not re.search('[A-Za-z]', en):
        err(where, f'English translation "en" must be in Latin script: {en!r}')
    elif len(en) > 80:
        err(where, f'English translation "en" is too long ({len(en)} characters, at most 80)')
    return en


def check_sentence(where, label, pair, w, verb=None):
    if not (isinstance(pair, list) and len(pair) == 2 and all(isinstance(x, str) and x.strip() for x in pair)):
        return err(where, f'"{label}" must be ["Russian sentence", "Uzbek translation"]')
    ru = pair[0]
    if not re.search('[а-яё]', ru, re.I):
        err(where, f'"{label}" Russian sentence is not in Cyrillic')
    if re.search('[a-z]', ru, re.I):
        err(where, f'"{label}" Russian sentence contains Latin letters')
    if re.search('[а-яё]', pair[1], re.I):
        err(where, f'"{label}" Uzbek translation contains Cyrillic')
    # The sentence should contain the word in some form: a short stem of each word, or a conjugated verb form.
    text = norm(ru)
    stems = []
    for x in re.split(r'[\s\-]+', w):
        x = norm(x)
        if len(x) <= 2:
            continue
        stems.append(x[:max(2, min(3, len(x) - 1))])
        stems.extend(fleeting_stems(x))
    for k in ('pres', 'past', 'fut'):
        for f in (verb or {}).get(k) or []:
            stems.append(norm(f.split()[-1])[:max(2, len(norm(f.split()[-1])) - 2)])
    if stems and not any(re.search(r'(?<![а-я])' + re.escape(s), text) for s in stems):
        warnings.append(f'{where}: "{label}" may not contain the word {w!r}: {ru}')


def read_json(path, where):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:  # noqa: BLE001
        err(where, f'invalid JSON: {e}')
        return None


def load_part(part):
    topics, origin = {}, {}
    folder = os.path.join(ROOT, 'src', f'part{part}')
    if os.path.isdir(folder):
        for name in sorted(os.listdir(folder)):
            if re.fullmatch(r'\d{4}\.json', name):
                where = f'src/part{part}/{name}'
                d = read_json(os.path.join(folder, name), where)
                if isinstance(d, dict):
                    topics[name[:4]] = d
                    for i, x in enumerate(d.get('words') or []):
                        origin[(name[:4], i)] = where
    add = os.path.join(ROOT, 'src', 'add', f'part{part}')
    if os.path.isdir(add):
        for name in sorted(os.listdir(add)):
            if re.fullmatch(r'\d{4}\.json', name):
                where = f'src/add/part{part}/{name}'
                d = read_json(os.path.join(add, name), where)
                key = name[:4]
                if not isinstance(d, dict):
                    continue
                if key not in topics:
                    err(where, f'topic src/part{part}/{name} does not exist')
                    continue
                t = topics[key]
                n = len(t.get('words') or [])
                t['words'] = (t.get('words') or []) + (d.get('words') or [])
                for i in range(len(d.get('words') or [])):
                    origin[(key, n + i)] = where
                t['extra'] = dict(d.get('extra') or {}, **(t.get('extra') or {}))
                t.setdefault('_extra_from', {}).update({k: where for k in (d.get('extra') or {})})
    return topics, origin


def build():
    parts = {p: load_part(p) for p in PART_FILES}
    related = {}       # pos -> word -> {syn, ant}
    verbs = {}         # word -> forms
    extra = {}         # word -> {p, g, st, tr}
    topic_words = {}   # normalised word -> where
    for part, (topics, origin) in parts.items():
        for key, t in topics.items():
            for i, item in enumerate(t.get('words', [])):
                if isinstance(item, dict) and item.get('w'):
                    src = origin.get((key, i), key)
                    first = topic_words.setdefault(norm(item['w']), (part, key, src))
                    # a word is in one topic only (repeating it would show the same word twice in search and Random)
                    if first[:2] != (part, key):
                        err(f'{src} {item["w"]}', f'already a word of another topic ({first[2]})')

    out = {}
    rel_where = {}
    for part, (topics, origin) in parts.items():
        data, examples, trs = {}, {}, {}
        for key, t in topics.items():
            where = f'src/part{part}/{key}.json'
            for f in ('slug', 'title', 'title_uz', 'desc'):
                if not isinstance(t.get(f), str) or not t[f].strip():
                    err(where, f'missing "{f}"')
            words = t.get('words') or []
            if len(words) < 20:
                err(where, f'{len(words)} words (at least 20)')
            seen = set()
            dw, ex, tr_lv = [], {}, {lv: {} for lv in LEVELS}
            for i, item in enumerate(words):
                src = origin.get((key, i), where)
                w = (item.get('w') or '').strip() if isinstance(item, dict) else ''
                wh = f'{src} {w or "#" + str(i + 1)}'
                if not w or not re.fullmatch(r"[А-Яа-яЁё][А-Яа-яЁё \-]*", w):
                    err(wh, 'word "w" must be Russian (Cyrillic) without stress marks')
                    continue
                if norm(w) in seen:
                    err(wh, 'duplicate word in this topic')
                    continue
                seen.add(norm(w))
                p = item.get('p')
                if p not in POS:
                    err(wh, f'unknown part of speech {p!r}')
                g = item.get('g')
                if p == 'noun' and g not in GENDERS:
                    err(wh, 'noun needs gender "g": m, f, n or pl')
                check_stress(wh, w, item.get('st'))
                tr = (item.get('tr') or '').strip()
                if not tr:
                    err(wh, 'missing Uzbek translation "tr"')
                en = check_en(wh, item.get('en'), required=True)
                vf = None
                if p == 'verb':
                    vf = check_verb(wh, item)
                elif item.get('verb'):
                    err(wh, '"verb" forms on a word that is not a verb')
                # The levels in REQUIRED_LEVELS are required; any other level is checked when present.
                for lv in LEVELS:
                    lkey = lv.lower()
                    if lv in REQUIRED_LEVELS or lkey in item:
                        check_sentence(wh, lkey, item.get(lkey), w, vf)
                entry = {'w': w, 'p': p}
                if g:
                    entry['g'] = g
                entry['st'] = item.get('st', w)
                entry['en'] = en
                entry['tr'] = tr
                dw.append(entry)
                ex[w] = []   # one sentence per level in LEVELS ('' if missing; trailing '' left out)
                for lv in LEVELS:
                    pair = item.get(lv.lower())
                    if isinstance(pair, list) and len(pair) == 2:
                        ex[w].append(pair[0].strip())
                        tr_lv[lv][w] = pair[1].strip()
                    else:
                        ex[w].append('')
                while ex[w] and not ex[w][-1]:
                    ex[w].pop()
                syn, ant = item.get('syn', []), item.get('ant', [])
                if not isinstance(syn, list) or not isinstance(ant, list):
                    err(wh, '"syn" and "ant" must be lists')
                    syn, ant = [], []
                syn = [s.strip() for s in syn if isinstance(s, str) and s.strip() and norm(s) != norm(w)]
                ant = [s.strip() for s in ant if isinstance(s, str) and s.strip()]
                if syn or ant:
                    related.setdefault(p, {}).setdefault(w, {'syn': syn, 'ant': ant})
                    rel_where.setdefault((p, w), wh)
                if vf:
                    verbs.setdefault(w, vf)
            for xw, xe in (t.get('extra') or {}).items():
                xw = xw.strip()
                wh = f'{(t.get("_extra_from") or {}).get(xw, where)} extra {xw}'
                if not isinstance(xe, dict) or xe.get('p') not in POS or not (xe.get('tr') or '').strip():
                    err(wh, 'extra entry needs "p" and "tr"')
                    continue
                if not re.fullmatch(r"[А-Яа-яЁё][А-Яа-яЁё \-]*", xw):
                    err(wh, 'extra word must be Russian without stress marks')
                    continue
                check_stress(wh, xw, xe.get('st', xw))
                if norm(xw) in topic_words:
                    continue
                e = {'p': xe['p']}
                if xe.get('g'):
                    e['g'] = xe['g']
                e['st'] = xe.get('st', xw)
                if xe.get('en') is not None:
                    e['en'] = check_en(wh, xe.get('en'))
                e['tr'] = xe['tr'].strip()
                extra.setdefault(xw, e)
            data[key] = {'slug': t.get('slug', ''), 'title': t.get('title', ''),
                         'title_uz': t.get('title_uz', ''), 'desc': t.get('desc', ''), 'words': dw}
            examples[key] = ex
            trs[key] = {lv: m for lv, m in tr_lv.items() if m}
        out[part] = (data, examples, trs)

    # every synonym/opposite must be a topic word or a dictionary entry
    extra_norm = {norm(x) for x in extra}
    for p, m in related.items():
        for w, r in m.items():
            for x in r['syn'] + r['ant']:
                if norm(x) not in topic_words and norm(x) not in extra_norm:
                    err(rel_where[(p, w)], f'synonym/opposite {x!r} is neither a topic word nor in "extra"')
    return out, related, verbs, extra


def compact_verbs(verbs):
    """Store only what verbs.js cannot rebuild: the default future (буду + infinitive) and the Uzbek forms made from "u" are left out."""
    res = {}
    for w, v in verbs.items():
        c = {'a': v['asp']}
        if v['pair']:
            c['p'] = v['pair']
        if v['pres']:
            c['r'] = v['pres']
        c['s'] = v['past']
        if v['asp'] == 'pf' or v['fut'] != [f'{a} {w}' for a in FUT_AUX]:
            c['f'] = v['fut']
        c['u'] = v['uz_inf']
        gen = uz_conjugate(v['uz_inf']) or {}
        x = {k: v['uz'][k] for k in ('pres', 'past', 'fut') if v['uz'][k] and v['uz'][k] != gen.get(k)}
        if x:
            c['x'] = x
        res[w] = c
    return res


def js(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':')).replace('},"', '},\n"')


def write(rel, text):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)


DATA_BEGIN = '  // ----- data (generated by build.py; edit src/, not this block) -----\n'
DATA_END = '  // ----- end of data -----\n'


def fill_data_block(rel, body):
    """Replace the data block of a script (verbs.js, synonyms.js): the lines between DATA_BEGIN and DATA_END,
    keeping the comment lines at the start of the block."""
    path = os.path.join(ROOT, rel)
    with open(path, encoding='utf-8') as f:
        text = f.read()
    a = text.index(DATA_BEGIN) + len(DATA_BEGIN)
    b = text.index(DATA_END, a)
    comments = ''.join(l for l in text[a:b].splitlines(True) if l.lstrip().startswith('//'))
    write(rel, text[:a] + comments + body + text[b:])


def extra_key(w):
    """Synonym dictionary key: lower case, no stress marks, ё -> е (the same as norm() in word-info.js)."""
    return w.strip().lower().replace('\u0301', '').replace('ё', 'е')


def extra_letter(w):
    """Synonym dictionary file of a word: its first letter (а … я), or "_" for anything else."""
    c = extra_key(w)[:1]
    return c if 'а' <= c <= 'я' else '_'


def write_extra(extra):
    """extra/index.js = the word list; extra/<letter>.js = the entries (loaded by word-info.js when needed)."""
    write('extra/index.js', '// Synonym dictionary (generated by build.py): synonyms/opposites that are not words of any topic\n'
                            '// (entries in extra/<first letter>.js).\n'
                            f'window.VOCAB_EXTRA_INDEX = {json.dumps(sorted(extra), ensure_ascii=False)};\n')
    by_letter = {}
    for w in sorted(extra):
        by_letter.setdefault(extra_letter(w), {})[w] = extra[w]
    folder = os.path.join(ROOT, 'extra')
    for name in os.listdir(folder):
        if name.endswith('.js') and name != 'index.js' and name[:-3] not in by_letter:
            os.remove(os.path.join(folder, name))
    for letter, entries in by_letter.items():
        write(f'extra/{letter}.js', f"// Synonym dictionary, words starting with '{letter}' (generated by build.py): "
                                    'word -> {p, g (nouns), st (stress), tr (Uzbek)}.\n'
                                    f"VOCAB_EXTRA_STORE('{letter}', {js(entries)});\n")


def main():
    args = sys.argv[1:]
    check_only = bool(args) and args[0] == '--check'
    only = [os.path.relpath(os.path.abspath(a), ROOT) for a in args[1:]] if check_only else []
    out, related, verbs, extra = build()
    shown = lambda where: not only or any(where.startswith(o) for o in only)
    errs = [f'{w}: {m}' for w, m in errors if shown(w)]
    for w in warnings:
        if shown(w):
            print('warning:', w)
    if errs:
        print(f'\n{len(errs)} problem(s):', file=sys.stderr)
        for e in errs:
            print('  -', e, file=sys.stderr)
        sys.exit(1)
    if check_only:
        print('OK: no problems in', ', '.join(only) or 'the sources')
        return

    for part, (data, examples, trs) in out.items():
        dfile, dvar, efile, evar = PART_FILES[part]
        write(dfile, f'// Part {part} topics (generated by build.py from src/part{part}/ — edit the sources, not this file).\n'
                     f'// topic -> {{slug, title, title_uz, desc, words: [{{w, p, g (nouns), st (stress), tr (Uzbek)}}]}}\n'
                     f'window.{dvar} = {js(data)};\n')
        write(efile, f'// Part {part} example sentences (generated by build.py): topic -> word -> [one sentence per level].\n'
                     f'window.VOCAB_LEVELS = {js(LEVELS)};\n'
                     f'window.{evar} = {js(examples)};\n')
        for key, tr in trs.items():
            write(f'translations/part{part}/{key}.js',
                  f'// Part {part} topic {key}: Uzbek translations of the example sentences (level -> word -> Uzbek). Generated by build.py.\n'
                  f"VOCAB_TR_STORE('{part}', '{key}', {js(tr)});\n")
        # remove translation files of topics that no longer exist
        folder = os.path.join(ROOT, 'translations', f'part{part}')
        if os.path.isdir(folder):
            for name in os.listdir(folder):
                if name.endswith('.js') and name[:-3] not in trs:
                    os.remove(os.path.join(folder, name))

    fill_data_block('synonyms.js', f'  const R = {js(related)};\n')
    fill_data_block('verbs.js', f'  const V = {js(compact_verbs(verbs))};\n')
    write_extra(extra)

    for part, (data, examples, _) in out.items():
        if data:
            n = sum(len(t['words']) for t in data.values())
            ns = {lv: sum(1 for t in examples.values() for x in t.values() if len(x) > i and x[i])
                  for i, lv in enumerate(LEVELS)}
            print(f'Part {part}: {len(data)} topics, {n} words, {sum(ns.values())} example sentences '
                  f'({", ".join(f"{lv} {c}" for lv, c in ns.items())})')
    print(f'{len(verbs)} verbs, {sum(len(m) for m in related.values())} words with synonyms/opposites, '
          f'{len(extra)} dictionary words')


if __name__ == '__main__':
    main()
