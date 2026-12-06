# Topic source format (src/part1/NNNN.json)

One JSON file per topic. `python3 build.py` turns these files into the site's data files.
Check your own files at any time with:  `python3 build.py --check src/part1/0011.json`  (it must print "OK").

```json
{
  "slug": "numbers",
  "title": "Числа и количество",
  "title_uz": "Sonlar va miqdor",
  "desc": "Numbers, counting, quantities and amounts in everyday life.",
  "words": [ ...word objects... ],
  "extra": { ...synonym-dictionary entries... }
}
```

Words can be added to a topic directly in its file. (When several people add words to the same topic at the same time,
each can instead write `src/add/part1/NNNN.json` with only `{"words": [...], "extra": {...}}`; the build appends those
words to the topic. Merge them into the topic file afterwards.)
A word may appear in one topic only; `src/TOPICS.md` says which words belong where.

## Word object

| key | required | meaning |
|---|---|---|
| `w`   | yes | Russian dictionary form, lower case, NO stress mark (Cyrillic letters, space and hyphen only) |
| `p`   | yes | part of speech, one of: `noun`, `verb`, `adjective`, `adverb`, `pronoun`, `numeral`, `preposition`, `conjunction`, `particle`, `interjection`, `phrase` |
| `g`   | nouns | gender: `m`, `f`, `n`, or `pl` (plural-only nouns) |
| `st`  | yes | the same word with the stress mark: combining acute U+0301 written right AFTER the stressed vowel (`молоко́`, `ма́ма`). `ё` is always stressed and gets no mark. One-syllable words get no mark. Every word of 2+ syllables (also in phrases) needs exactly one mark; the unstressed parts -нибудь, -либо, кое- get none (`како́й-нибудь`). |
| `tr`  | yes | Uzbek translation (Latin script, apostrophe `'` as in o'qimoq, g'isht, ma'no) |
| `en`  | yes | English translation in the topic's meaning, dictionary style and short (at most 80 characters): `"book"`, `"to read"`, `"rude, coarse"`, `"hello (formal)"`; lower case except proper nouns; no Cyrillic. Shown in white above the Uzbek translation |
| `a2`  | yes | `["Russian A2 sentence.", "Uzbek translation."]` — ONE natural A2 sentence (about 6–12 words) that uses the word |
| `a1`  | yes | `["Russian A1 sentence.", "Uzbek translation."]` — a very short A1 sentence (3–7 words) that uses the word |
| `b1`, `b2`, `c1`, `c2` | yes | the same shape: one B1 (~8–14 words), B2 (~12–18), C1 (~15–22) and C2 (~18–28 words) sentence, each a different situation; shown by the B and C buttons |
| `syn` | yes | array of Russian synonyms (dictionary form, no stress marks); `[]` if none |
| `ant` | yes | array of Russian antonyms (dictionary form, no stress marks); `[]` if none |
| `verb`| verbs | conjugation, see below |

The site has three level buttons (any combination): **A** shows the A1 and A2 sentences, **B** the B1 and B2,
**C** the C1 and C2 (`LEVELS` / `REQUIRED_LEVELS` in build.py). A1 = present/past, very simple sentences.
A2 = past/future tenses, both aspects, cases, modal words, comparatives and simple clauses (когда, потому что, если,
который). B1 = everyday opinions and plans, conditionals, reported speech. B2 = abstract topics, participles, verbal
adverbs, бы-conditionals. C1 = formal register, complex syntax. C2 = near-native academic/literary style. All
sentences of a word must differ and contain the word.

### `verb`

Imperfective verb:
```json
"verb": { "asp": "impf", "pair": "прочитать", "uz": "o'qimoq",
          "pres": ["читаю","читаешь","читает","читаем","читаете","читают"],
          "past": ["читал","читала","читало","читали"] }
```
Future is built automatically as `буду/будешь/будет/будем/будете/будут + infinitive`.
Only if that is wrong (e.g. `быть`) add `"fut": [six forms]`.

Perfective verb (no present tense):
```json
"verb": { "asp": "pf", "pair": "читать", "uz": "o'qib chiqmoq",
          "fut":  ["прочитаю","прочитаешь","прочитает","прочитаем","прочитаете","прочитают"],
          "past": ["прочитал","прочитала","прочитало","прочитали"] }
```
- `pres`/`fut` order: я, ты, он/она, мы, вы, они. Plain words, no pronouns, no stress marks.
- `past` order: masculine, feminine, neuter, plural.
- `pair` = the aspect partner (`""` if there is none).
- Reflexive verbs keep -ся/-сь in every form (`учусь`, `учился`).
- `uz` = ONE Uzbek infinitive ending in `-moq` (may have words before it: `yordam bermoq`, `sotib olmoq`).
  The build makes the Uzbek translation of every form from it:
  present → `men o'qiyapman … ular o'qiyaptilar`, past → `men o'qidim … ular o'qidilar`, future → `men o'qiyman … ular o'qiydilar`.
  If those generated forms would be wrong or odd, give them yourself:
  `"uz_forms": {"pres": [6 forms], "past": [6], "fut": [6]}` (each with the pronoun: men, sen, u, biz, siz, ular).

## `extra`

Every word that appears in any `syn` or `ant` list but is NOT a topic word anywhere
needs an entry here, so the site can show its translation when it is clicked:
```json
"extra": { "привет": { "p": "interjection", "st": "приве́т", "tr": "salom", "en": "hi, hello" } }
```
(`g` for nouns too; `en` is optional here but recommended.) Adding an extra entry for a word that is a topic word somewhere is harmless.
