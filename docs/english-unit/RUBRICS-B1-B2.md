# English Unit: the rubrics for four points (B1) and five points (B2)

| | |
| --- | --- |
| Status | Partly verified. Weights, bands and every descriptor cell were compared with S1 p.7 (four points) and p.8 (five points) on 2026-12-07 and agree. The document is not marked verified as a whole because of the open items below. |
| Verified against | S1, Table of Specifications, Rubrics and Guidelines, Winter - Summer 2027 edition, updated 2026-09-15 |
| Code described | `supabase/functions/_shared/english-unit/rubric-registry.ts` as it stood on 2026-12-07; sections 4 and 5 are printed from the registry itself |
| Open items | 1. The descriptors are this product's paraphrase; the official wording is not embedded (section 10). 2. S1 does not say which grades inside a band may be given; the product accepts any whole number (section 7). 3. S1 gives no amount for the Part C accuracy deduction (section 6). 4. Nothing checks that a level has only one active version (section 8). |

The rubric is data, not prompt text and not configuration. It lives in one
file, each version has an id, and a version is never edited after it has
been used. A model is shown the rubric; it cannot change it. A teacher gives
criterion grades; the weights are not hers to change either.

Related: `SCORING-RULES.md` (what is done with the grades),
`SOURCE-TRACEABILITY.md` (page, code and test for every rule),
`OFFICIAL-SOURCES.md` (the documents).

## 1. The two versions

| | Four points | Five points |
| --- | --- | --- |
| Version id | `cobe-2027-4pt` | `cobe-2027-5pt` |
| Level in the product (`level`) | 4 | 5 |
| CEFR level | B1 (Independent User I) | B2 (Independent User II) |
| Ministry questionnaire (`examCode`) | 016486 | 016586 |
| Edition | Winter - Summer 2027 | Winter - Summer 2027 |
| Source and page | S1 p.7 | S1 p.8 |
| Date printed on the source | 2026-09-15 | 2026-09-15 |
| `status` | `active` | `active` |
| `wording` | `paraphrase` | `paraphrase` |

Both are in `RUBRIC_VERSIONS`. `activeRubric(level)` returns the version a
new session uses; `getRubric(id)` returns any version by id, so that an old
result can always be read with the rubric it was scored on.

## 2. Criteria and weights

Each response (Part A, Part B, Part C set 1, Part C set 2) is graded on the
same four criteria. The weights are the "Value" column of the official
tables.

| Criterion (official name) | Key in code | Four points | Five points | Source |
| --- | --- | --- | --- | --- |
| Topic Development (Extended answers) | `topic_development` | 60% | 50% | S1 p.7, p.8 |
| Delivery (Clarity and Fluency) | `delivery` | 10% | 15% | S1 p.7, p.8 |
| Vocabulary | `vocabulary` | 20% | 20% | S1 p.7, p.8 |
| Language | `language` | 10% | 15% | S1 p.7, p.8 |
| Total | | 100% | 100% | |

The Ministry's own grade calculator (S8) uses the same weights. Tests S-02
and S-08 pin them.

## 3. Bands

The same four ranges apply to every criterion at both levels (S1 p.7, p.8).

| Band in code | Grades | Position |
| --- | --- | --- |
| `band_1` | 100-76 | top |
| `band_2` | 75-55 | |
| `band_3` | 54-26 | |
| `band_4` | 25-0 | bottom |

The official tables give the bands no names, only the ranges; `band_1` to
`band_4` are this product's keys. `bandForScore(rubric, grade)` returns the
band of a whole grade and refuses anything that is not a whole number from 0
to 100. Test S-03 pins the ranges and checks every boundary.

The 2021 edition had different ranges (75-51 and 50-26). They must not be
used; see `OFFICIAL-SOURCES.md`, section 5.

## 4. The descriptors

**These are not the Ministry's words.** Each cell below is an operational
paraphrase written for this product. It keeps the official ladder of
qualifiers (the words that separate one band from the next, and one level
from the other) and follows the official cell point by point, but it must
never be shown to anyone as the official rubric. The official tables are on
S1 p.7 and p.8.

The tables are printed from `RUBRIC_VERSIONS` by a script, not typed.

### Topic Development (Extended answers)

Weight: 60% at four points, 50% at five points. Key in code: `topic_development`.

| Band | Grades | Four points (B1), `cobe-2027-4pt` | Five points (B2), `cobe-2027-5pt` |
| --- | --- | --- | --- |
| `band_1` | 100-76 | Mostly relevant to the topic that was asked. Shows understanding of the key information, the questions and the prompts. Logical and well organized. Well developed: detailed explanations or examples support the answer. | Relevant to the topic that was asked. Shows complete understanding of the key information, the questions and the prompts. Logical and well organized. Well developed and in depth: detailed explanations or examples support the answer. |
| `band_2` | 75-55 | Partially relevant to the topic that was asked. Shows partial understanding of the key information, the questions and the prompts. Mostly logical and well organized. Mostly developed: some details, some explanations or examples support the answer. | Mostly relevant to the topic that was asked. Shows understanding of the key information, the questions and the prompts for the most part. Mostly logical and well organized. Mostly developed, but lacking some detail, explanations or examples to support the answer. |
| `band_3` | 54-26 | Minimally relevant to the topic that was asked. Shows minimal understanding of the key information, the questions and the prompts. Partially organized. Lacks details: too few or only limited explanations and examples to support the answer. | Partially relevant to the topic that was asked. Shows partial understanding of the key information, the questions and the prompts. Partially organized. Lacks development: little detail, or superficial explanations and examples. |
| `band_4` | 25-0 | Irrelevant to the topic. Shows a lack of understanding of the key information, the questions and the prompts. Lacks organization. Lacks details: no explanations and no examples. | Irrelevant to the topic. Shows a lack of understanding of the key information, the questions and the prompts. Lacks organization. Lacks development: no depth, no explanations and no examples. |

### Delivery (Clarity and Fluency)

Weight: 10% at four points, 15% at five points. Key in code: `delivery`.

| Band | Grades | Four points (B1), `cobe-2027-4pt` | Five points (B2), `cobe-2027-5pt` |
| --- | --- | --- | --- |
| `band_1` | 100-76 | Mostly comprehensible: pace, intonation and word stress allow clear and easy comprehension. Some hesitations. | Comprehensible: pace, intonation and word stress allow clear and easy comprehension. Almost no hesitations. |
| `band_2` | 75-55 | Partially comprehensible: pace, intonation and word stress allow only partial comprehension. Many hesitations. | Mostly comprehensible: pace, intonation and word stress allow clear and easy comprehension for the most part. Some hesitations. |
| `band_3` | 54-26 | Minimally comprehensible: pace, intonation and word stress make the speech difficult to comprehend. Mostly hesitant. | Partially comprehensible: pace, intonation and word stress make the speech difficult to comprehend. Many hesitations. |
| `band_4` | 25-0 | Incomprehensible: pace, intonation and word stress are unintelligible. Extremely hesitant. | Incomprehensible: pace, intonation and word stress are unintelligible. Mostly hesitant. |

### Vocabulary

Weight: 20% at four points, 20% at five points. Key in code: `vocabulary`.

| Band | Grades | Four points (B1), `cobe-2027-4pt` | Five points (B2), `cobe-2027-5pt` |
| --- | --- | --- | --- |
| `band_1` | 100-76 | Mostly correct and varied use of appropriate words, chunks and expressions. | Correct and varied use of appropriate words, chunks and expressions. |
| `band_2` | 75-55 | Partially correct and mostly varied use of appropriate words, chunks and expressions. | Mostly correct and mostly varied use of appropriate words, chunks and expressions. |
| `band_3` | 54-26 | Minimally correct use, with some inappropriate use or repetition of words, chunks and expressions. | Partially correct use, with some inappropriate use or repetition of words, chunks and expressions. |
| `band_4` | 25-0 | Mostly incorrect and repetitive use of words, chunks and expressions. | Mostly incorrect and repetitive use of words, chunks and expressions. |

### Language

Weight: 10% at four points, 15% at five points. Key in code: `language`.

| Band | Grades | Four points (B1), `cobe-2027-4pt` | Five points (B2), `cobe-2027-5pt` |
| --- | --- | --- | --- |
| `band_1` | 100-76 | Mostly correct use of appropriate language structures. English only, apart from religious holidays, national celebrations and culturally bound phrases. | Correct use of appropriate language structures. English only, apart from religious holidays and national celebrations. |
| `band_2` | 75-55 | Partially correct use of appropriate language structures. English only, apart from religious holidays, national celebrations and culturally bound phrases. | Mostly correct use of appropriate language structures. English only, apart from religious holidays and national celebrations. |
| `band_3` | 54-26 | Minimal use of appropriate language structures, with many errors. Uses languages other than English beyond religious holidays, national celebrations and culturally bound phrases. | Partial use of appropriate language structures, with many errors. English only, apart from religious holidays and national celebrations. |
| `band_4` | 25-0 | Mostly incorrect use of language structures. Very limited use of English in answering the questions. | Mostly incorrect use of language structures. Uses languages other than English beyond religious holidays and national celebrations. |

Cells in the registry: 32. Cells that carry verbatim official wording (`officialText`): 0. Problems reported by `validateRubric`: cobe-2027-4pt 0, cobe-2027-5pt 0.

## 5. What separates the bands, and four points from five

The ladder of qualifiers, as the registry records it. For most features the
five-point ladder is the four-point ladder moved up one step: what earns the
top band at four points earns the second band at five.

| Feature | Level | `band_1` | `band_2` | `band_3` | `band_4` |
| --- | --- | --- | --- | --- | --- |
| Relevance to the topic | 4 | mostly relevant | partially relevant | minimally relevant | irrelevant |
| | 5 | relevant | mostly relevant | partially relevant | irrelevant |
| Understanding of the key information and the questions | 4 | understanding | partial | minimal | lack of understanding |
| | 5 | complete | for the most part | partial | lack of understanding |
| Organization | 4 and 5 | logical and well organized | mostly logical and well organized | partially organized | lacks organization |
| Development | 4 | well developed, detailed | mostly developed, some details | lacks details, limited support | lacks details, no support |
| | 5 | well developed and in depth | mostly developed, lacking some detail | lacks development, superficial | lacks development, no depth |
| Comprehensibility of the speech | 4 | mostly comprehensible | partially | minimally | incomprehensible |
| | 5 | comprehensible | mostly | partially | incomprehensible |
| Hesitation | 4 | some | many | mostly hesitant | extremely hesitant |
| | 5 | almost none | some | many | mostly hesitant |
| Words, chunks and expressions | 4 | mostly correct and varied | partially correct, mostly varied | minimally correct, some inappropriate use or repetition | mostly incorrect and repetitive |
| | 5 | correct and varied | mostly correct, mostly varied | partially correct, some inappropriate use or repetition | mostly incorrect and repetitive |
| Language structures | 4 | mostly correct | partially correct | minimal use, many errors | mostly incorrect |
| | 5 | correct | mostly correct | partial use, many errors | mostly incorrect |
| English only | 4 | yes | yes | other languages are used | very limited English |
| | 5 | yes | yes | yes | other languages are used |

Other differences between the levels:

- Topic Development weighs less at five points (50% against 60%); Delivery
  and Language weigh more (15% each against 10%). Vocabulary is 20% at both.
- In the descriptors, depth is named only at five points.
- The exception to "English only" is wider at four points: religious
  holidays, national celebrations and culturally bound phrases. At five
  points it is religious holidays and national celebrations only.

Test S-04 checks that every cell exists at both levels and that the two
levels are not copies of each other. Test S-09 checks that the same four
grades give different results at the two levels, each by its own weights.

## 6. Notes printed with the rubric

Both official tables end with the same two notes. The registry keeps them as
`RubricVersion.notes`, in paraphrase, each with its citation (S1 p.7 for
four points, p.8 for five).

| Id | Note | What it means for assessment |
| --- | --- | --- |
| `compensation_strategies` | A response may use compensation strategies appropriately and effectively: fillers, set expressions, self-correction, substitution, paraphrasing, rephrasing, hesitation. The list is in the general guidelines (S1 p.3). | They are part of natural, spontaneous speech. An evaluator must not treat a self-correction or a rephrasing as an error, or a filler as a fault of Delivery. |
| `part_c_based_on_clip` | In Part C the answer has to be based on what is said in the clip. Topic Development may be reduced for an answer that is inaccurate or not based on it. | No amount is given, so the engine has no fixed deduction for it. The evaluator's Topic Development grade carries it, and the statements that contradict the clip are recorded with quotes (`CoverageFinding.inaccuracies`). Open item 3. |

The rubric note sends the reader to "page 1" for the list of strategies; in
the PDF the list is on p.3.

## 7. What the rubric does not say

| Subject | What S1 says | What the product does |
| --- | --- | --- |
| Accent | Nothing. Delivery is described by comprehensibility (pace, intonation, word stress) and by hesitation. The Ministry's teaching guidance says students do not have to sound like native speakers as long as they are clearly understood (S5 p.7; guidance, not a rule source). | Accent is never a measure. It may bear on Delivery only where it stops the speech from being understood, and that is a statement about intelligibility. `CALIBRATION-PROTOCOL.md` has a bias check for it. |
| Which grades inside a band may be given | Nothing. The tables print ranges. The calculator asks for each grade out of 100. Only the superseded 2021 edition (S6 p.9) says that grades between the printed ones may be given. | A criterion grade is any whole number from 0 to 100 and its band follows from it. Product decision, awaiting confirmation (`SOURCE-TRACEABILITY.md`, section 3, row c). |
| Rounding | Nothing. | The engine does not round. `SCORING-RULES.md`, section 6. |
| How a grade inside a band is chosen | Nothing beyond the descriptors. | Left to the evaluator and to calibration against qualified raters. No rule is invented. |

## 8. How a version is locked

- A version's weights, bands, descriptors and deductions are constants in
  the source file. There is no table, setting, screen or prompt through
  which a teacher, an administrator or a model can change them.
- Every session stores the id of the rubric it was created with
  (`EuSessionRow.rubric_id`, set by the server). Every evaluation stores it
  again (`EuEvaluationRow.versions.rubric_id`), and it is part of the
  evaluation's input hash, so the same answer under another version is a
  different evaluation and never overwrites the first.
- `validateRubric` has to return no problems before a version is used. It
  checks that the weights sum to 100, that each weight is a positive whole
  number, that every criterion has a descriptor for every band, that the
  bands cover 0 to 100 exactly once, that the Part B length brackets cover
  every whole second from 0 upwards exactly once with an open top bracket,
  and that a version whose `wording` is `official` has official text in
  every cell.
- Test S-01 runs `validateRubric` on both versions and checks that the
  rubric and each of its deductions cite an authoritative source, on a page
  that exists in it. Test S-26 checks that scoring an answer, including one
  that carries hostile extra fields, leaves the registry unchanged.
- A teacher's review supplies criterion grades and corrected facts
  (`EuReviewRow.criteria`, `EuReviewRow.facts`). The engine scores them with
  the same weights.

Not enforced today: the registry is read-only by type, not frozen at run
time, and `activeRubric` returns the first active version it finds for a
level, with no check that there is only one.

## 9. How a version is replaced

A change in the official documents means a new version, never an edit.

1. Read the new edition and record it in `sources.ts` and
   `OFFICIAL-SOURCES.md` (edition, date, pages, what changed).
2. Add new `RubricVersion` objects with new ids, citing the new pages. Do
   not touch the numbers or descriptors of the existing versions.
3. Set the old versions' `status` to `historical`. They stay in
   `RUBRIC_VERSIONS`, so `getRubric(id)` still resolves them for the
   sessions and evaluations that carry their id.
4. Run `validateRubric` and the tests. The tests that pin official numbers
   (S-02, S-03, S-11, S-13) have to be extended for the new version, not
   rewritten.
5. Run the examples again (`SCORING-EXAMPLES.md` says how) and update
   `SOURCE-TRACEABILITY.md`.
6. A calibration is valid for one rubric version. A new version starts
   uncalibrated (`CALIBRATION-PROTOCOL.md`).

Sessions that already exist keep the rubric id they were created with.
Nothing is re-scored silently.

## 10. Official wording

Each descriptor cell has two fields: `points`, the paraphrase, and
`officialText`, the Ministry's wording. `officialText` is `null` in all 32
cells today. It is meant to be filled only when a party entitled to supply
the official wording does so; the version's `wording` then becomes
`official`, and `validateRubric` refuses such a version if any cell is
empty.

Until then every screen and every prompt that shows descriptors shows the
paraphrase, and has to say that it is one.

## 11. Three points

There is no rubric for three points. The three-point oral exam (BOOST,
questionnaire 016387) is a different exam with its own documents, and S1
covers four and five points only (S1 p.1, p.3).

- `UNIT_LEVELS` is `[4, 5]`. `RESERVED_UNIT_LEVELS` is `[3]`: the data
  model has room for it and nothing more.
- `hasActiveRubric(3)` is `false` and `activeRubric(3)` throws, so a
  three-point session cannot be scored (test S-05).
- The level is not offered to students and must not appear as available
  until an official rubric for it has been read, cited and added as a
  version.
