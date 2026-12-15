"use client";

/**
 * The editable sections of a question set: what the student hears (the
 * lead-in, the two questions, the words that stay on screen), the answer key
 * (what a full answer includes, where in the clip it is established, the
 * evaluator's notes and guidance), the help, and the set's settings.
 *
 * An answer-key element keeps its id across edits (results refer to it); a
 * new element gets one the form makes up, never typed. Elements of a Part A
 * or Part B set are always open: a personal answer has no right content.
 */
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { AnswerKey, ContentBank, ContentSetView, EuQuestionSetRow, ExpectedElement, QuestionSkill, QuestionSupport, SetFields, UnitLevel } from "@/lib/english-unit/types";
import { Choices, En, Field, TextArea } from "@/components/english-unit/ui/ui";
import { CheckField, ClockField, EditSection, EnArea, EnText, formatClock, LevelsField, linesOf, LinesField, listOf, newUid, parseClock, RowList, same, type Changes, type Problems } from "./edit-kit";
import { FormGroup } from "./video-edit";
import styles from "./content.module.css";

const LEVELS: readonly UnitLevel[] = [4, 5];
/** The skills a question can ask for: the first eight for Parts A and B, all ten for Part C (`content/taxonomy.ts`). */
const SKILLS = ["description", "explanation", "opinion", "justification", "comparison", "reflection", "examples", "future_planning", "comprehension", "interpretation"] as const satisfies readonly QuestionSkill[];
const BANK_SKILL_COUNT = 8;
const MAX_KEYWORDS = 12;

/** What a set section needs from its panel. */
export interface SetSectionProps {
  view: ContentSetView;
  editable: boolean;
  fetching: boolean;
  refresh(): Promise<void>;
  onNewVersion(id: string): void;
  /** The heading level of the sections in the panel. */
  level: 3 | 4;
}

function newest(view: ContentSetView): number {
  return view.versions[0]?.content_version ?? view.set.content_version;
}

function common(props: SetSectionProps) {
  const { view, editable, fetching, refresh, onNewVersion, level } = props;
  return { kind: "set" as const, row: view.set, newest: newest(view), editable, fetching, refresh, onNewVersion, level };
}

/* ------------------------------ what she hears ------------------------------ */

interface QuestionsForm {
  intro: string;
  q1: string;
  q2: string;
  kw1: string;
  kw2: string;
}

const wordsOf = (text: string): string[] =>
  text
    .split(/[,\n]/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);

export function SetQuestions(props: SetSectionProps & { children: ReactNode }) {
  const t = useTranslations("euContent.edit.questions");
  const words = useTranslations("euContent.edit");
  const set = props.view.set;
  const id = `q-${set.id}`;

  function changes(form: QuestionsForm, seed: QuestionsForm): Changes<SetFields> {
    const fields: SetFields = {};
    const problems: Problems = {};
    if (!same(form.intro, seed.intro)) fields.intro = form.intro.trim();
    if (!same([form.q1, form.q2], [seed.q1, seed.q2])) fields.questions = [form.q1.trim(), form.q2.trim()];
    if (!same([form.kw1, form.kw2], [seed.kw1, seed.kw2])) {
      const lists: [string[], string[]] = [wordsOf(form.kw1), wordsOf(form.kw2)];
      lists.forEach((list, index) => {
        if (list.length > MAX_KEYWORDS) problems[`kw${index + 1}`] = t("tooManyWords", { max: MAX_KEYWORDS });
        else if (list.some((word) => word.length > 80)) problems[`kw${index + 1}`] = words("tooLong");
      });
      fields.keywords = lists[0].length + lists[1].length === 0 ? null : lists;
    }
    return Object.keys(problems).length > 0 ? { problems } : { fields };
  }

  return (
    <EditSection<QuestionsForm>
      {...common(props)}
      section={`set-${set.id}-questions`}
      title={t("title")}
      seed={() => ({ intro: set.intro, q1: set.questions[0], q2: set.questions[1], kw1: (set.keywords?.[0] ?? []).join(", "), kw2: (set.keywords?.[1] ?? []).join(", ") })}
      changes={changes}
      form={(form, update, problems) => (
        <>
          <EnArea id={`${id}-intro`} label={t("intro")} hint={t("introHint")} value={form.intro} onChange={(intro) => update({ ...form, intro })} max={400} rows={2} />
          <EnArea id={`${id}-q1`} label={t("question", { n: 1 })} value={form.q1} onChange={(q1) => update({ ...form, q1 })} max={600} rows={3} />
          <EnText id={`${id}-kw1`} name="kw1" label={t("keywords", { n: 1 })} hint={t("keywordsHint")} value={form.kw1} onChange={(kw1) => update({ ...form, kw1 })} problems={problems} max={1200} />
          <EnArea id={`${id}-q2`} label={t("question", { n: 2 })} value={form.q2} onChange={(q2) => update({ ...form, q2 })} max={600} rows={3} />
          <EnText id={`${id}-kw2`} name="kw2" label={t("keywords", { n: 2 })} hint={t("keywordsHint")} value={form.kw2} onChange={(kw2) => update({ ...form, kw2 })} problems={problems} max={1200} />
        </>
      )}
    >
      {props.children}
    </EditSection>
  );
}

/* ------------------------------ the answer key ------------------------------ */

interface ElementRow {
  uid: string;
  /** The element's id; empty for one added in this form. */
  id: string;
  element: string;
  alternatives: string;
  open: boolean;
  from: string;
  to: string;
}

interface KeyForm {
  questions: Array<{ elements: ElementRow[]; notes: string }>;
  guidance: string;
}

function elementRow(element: ExpectedElement): ElementRow {
  return {
    uid: newUid(),
    id: element.id,
    element: element.element,
    alternatives: linesOf(element.alternatives),
    open: element.open,
    from: formatClock(element.video_time?.from ?? null),
    to: formatClock(element.video_time?.to ?? null),
  };
}

function keySeed(set: EuQuestionSetRow): KeyForm {
  const key = set.answer_key;
  const question = (index: number) => ({ elements: (key?.questions[index]?.expected ?? []).map(elementRow), notes: key?.questions[index]?.notes ?? "" });
  return { questions: [question(0), question(1)], guidance: linesOf(key?.guidance ?? []) };
}

export function SetAnswerKey(props: SetSectionProps & { children: ReactNode }) {
  const t = useTranslations("euContent.edit.key");
  const words = useTranslations("euContent.edit");
  const set = props.view.set;
  const clipPart = set.part === "C";
  const id = `key-${set.id}`;

  function changes(form: KeyForm, seed: KeyForm): Changes<SetFields> {
    if (same(form, seed)) return { fields: {} };
    const problems: Problems = {};
    const taken = new Set(form.questions.flatMap((question) => question.elements.map((row) => row.id).filter((elementId) => elementId !== "")));
    const freshId = (question: number): string => {
      let n = 1;
      while (taken.has(`q${question}-${n}`)) n += 1;
      const made = `q${question}-${n}`;
      taken.add(made);
      return made;
    };
    const key: AnswerKey = {
      questions: form.questions.map((question, q) => ({
        notes: question.notes.trim(),
        expected: question.elements.map((row, index): ExpectedElement => {
          const name = `key.${q}.${index}`;
          if (!row.element.trim()) problems[`${name}.element`] = words("required");
          const element: ExpectedElement = { id: row.id || freshId(q + 1), element: row.element.trim(), alternatives: listOf(row.alternatives), open: clipPart ? row.open : true };
          if (clipPart) {
            const from = parseClock(row.from);
            const to = parseClock(row.to);
            if (from === "bad") problems[`${name}.from`] = words("badClock");
            if (to === "bad") problems[`${name}.to`] = words("badClock");
            if (from !== "bad" && to !== "bad") {
              if ((from === null) !== (to === null)) problems[from === null ? `${name}.from` : `${name}.to`] = t("bothTimes");
              element.video_time = from !== null && to !== null ? { from, to } : null;
            }
          }
          return element;
        }),
      })),
      guidance: listOf(form.guidance),
    };
    return Object.keys(problems).length > 0 ? { problems } : { fields: { answer_key: key } };
  }

  return (
    <EditSection<KeyForm>
      {...common(props)}
      section={`set-${set.id}-key`}
      title={t("title")}
      seed={() => keySeed(set)}
      changes={changes}
      form={(form, update, problems) => (
        <>
          <p className={styles.hint}>{clipPart ? t("leadClip") : t("leadPersonal")}</p>
          {form.questions.map((question, q) => (
            <FormGroup key={q} title={t("forQuestion", { n: q + 1 })} level={props.level === 3 ? 4 : 5}>
              <En as="p" className={styles.questionEcho}>
                {set.questions[q]}
              </En>
              <RowList<ElementRow>
                rows={question.elements}
                onChange={(elements) => update({ ...form, questions: form.questions.map((item, index) => (index === q ? { ...item, elements } : item)) })}
                legend={(index) => t("element", { q: q + 1, n: index + 1 })}
                addLabel={t("addElement", { n: q + 1 })}
                removeLabel={(index) => t("removeElement", { q: q + 1, n: index + 1 })}
                blank={() => ({ uid: newUid(), id: "", element: "", alternatives: "", open: !clipPart, from: "", to: "" })}
                max={20}
                render={(row, change, index) => {
                  const name = `key.${q}.${index}`;
                  return (
                    <>
                      <EnArea id={`${id}-${row.uid}-element`} name={`${name}.element`} label={t("includes")} hint={t("includesHint")} value={row.element} onChange={(element) => change({ ...row, element })} max={400} rows={2} problems={problems} />
                      <LinesField id={`${id}-${row.uid}-alternatives`} label={t("alternatives")} value={row.alternatives} onChange={(alternatives) => change({ ...row, alternatives })} max={10 * 401} rows={2} />
                      {clipPart ? (
                        <>
                          <CheckField label={t("open")} hint={t("openHint")} checked={row.open} onChange={(open) => change({ ...row, open })} />
                          <div className={styles.fieldRow}>
                            <ClockField id={`${id}-${row.uid}-from`} name={`${name}.from`} label={t("from")} hint={t("timeHint")} value={row.from} onChange={(from) => change({ ...row, from })} problems={problems} />
                            <ClockField id={`${id}-${row.uid}-to`} name={`${name}.to`} label={t("to")} value={row.to} onChange={(to) => change({ ...row, to })} problems={problems} />
                          </div>
                        </>
                      ) : null}
                    </>
                  );
                }}
              />
              <Field label={t("notes")} hint={t("notesHint")} htmlFor={`${id}-notes-${q}`}>
                <TextArea
                  id={`${id}-notes-${q}`}
                  lang="en"
                  dir="ltr"
                  rows={2}
                  maxLength={2000}
                  value={question.notes}
                  onChange={(event) => update({ ...form, questions: form.questions.map((item, index) => (index === q ? { ...item, notes: event.target.value } : item)) })}
                  aria-describedby={`${id}-notes-${q}-hint`}
                />
              </Field>
            </FormGroup>
          ))}
          <LinesField id={`${id}-guidance`} label={t("guidance")} hint={t("guidanceHint")} value={form.guidance} onChange={(guidance) => update({ ...form, guidance })} max={20 * 501} rows={3} />
        </>
      )}
    >
      {props.children}
    </EditSection>
  );
}

/* ------------------------------ help ------------------------------ */

interface HelpForm {
  simpler1: string;
  simpler2: string;
  ideas: string;
  language: string;
}

export function SetHelp(props: SetSectionProps & { children: ReactNode }) {
  const t = useTranslations("euContent.edit.help");
  const set = props.view.set;
  const id = `help-${set.id}`;

  function changes(form: HelpForm, seed: HelpForm): Changes<SetFields> {
    if (same(form, seed)) return { fields: {} };
    const support: QuestionSupport = { simpler: [form.simpler1.trim(), form.simpler2.trim()], ideas: listOf(form.ideas), language: listOf(form.language) };
    const empty = !support.simpler[0] && !support.simpler[1] && support.ideas.length === 0 && support.language.length === 0;
    return { fields: { support: empty ? null : support } };
  }

  return (
    <EditSection<HelpForm>
      {...common(props)}
      section={`set-${set.id}-help`}
      title={t("title")}
      seed={() => ({
        simpler1: set.support?.simpler[0] ?? "",
        simpler2: set.support?.simpler[1] ?? "",
        ideas: linesOf(set.support?.ideas ?? []),
        language: linesOf(set.support?.language ?? []),
      })}
      changes={changes}
      form={(form, update) => (
        <>
          <p className={styles.hint}>{set.part === "C" && set.set_no === 1 ? t("leadSet1") : t("lead")}</p>
          <EnArea id={`${id}-s1`} label={t("simpler", { n: 1 })} value={form.simpler1} onChange={(simpler1) => update({ ...form, simpler1 })} max={600} rows={2} />
          <EnArea id={`${id}-s2`} label={t("simpler", { n: 2 })} value={form.simpler2} onChange={(simpler2) => update({ ...form, simpler2 })} max={600} rows={2} />
          <LinesField id={`${id}-ideas`} label={t("ideas")} hint={t("ideasHint")} value={form.ideas} onChange={(ideas) => update({ ...form, ideas })} max={20 * 301} rows={3} />
          <LinesField id={`${id}-language`} label={t("language")} value={form.language} onChange={(language) => update({ ...form, language })} max={30 * 201} rows={3} />
        </>
      )}
    >
      {props.children}
    </EditSection>
  );
}

/* ------------------------------ settings ------------------------------ */

interface SettingsForm {
  levels: UnitLevel[];
  skills: QuestionSkill[];
  sensitive: boolean;
  bank: ContentBank;
}

export function SetSettings(props: SetSectionProps) {
  const t = useTranslations("euContent.edit.settings");
  const status = useTranslations("euContent.status");
  const set = props.view.set;
  const skills = set.part === "C" ? SKILLS : SKILLS.slice(0, BANK_SKILL_COUNT);

  function changes(form: SettingsForm, seed: SettingsForm): Changes<SetFields> {
    const fields: SetFields = {};
    if (!same(form.levels, seed.levels)) fields.levels = form.levels;
    if (!same(form.skills, seed.skills)) fields.skills = form.skills;
    if (!same(form.sensitive, seed.sensitive)) fields.sensitive = form.sensitive;
    if (!same(form.bank, seed.bank)) fields.bank = form.bank;
    return { fields };
  }

  return (
    <EditSection<SettingsForm>
      {...common(props)}
      section={`set-${set.id}-settings`}
      title={t("title")}
      seed={() => ({ levels: [...set.levels], skills: [...set.skills], sensitive: set.sensitive, bank: set.bank })}
      changes={changes}
      form={(form, update) => (
        <>
          <LevelsField legend={t("levels")} value={form.levels} onChange={(levels) => update({ ...form, levels })} levels={LEVELS} />
          <fieldset className={styles.checkGroup}>
            <legend className={styles.checklistLegend}>{t("skills")}</legend>
            {skills.map((skill) => (
              <label key={skill} className={styles.check}>
                <input
                  type="checkbox"
                  checked={form.skills.includes(skill)}
                  onChange={(event) => update({ ...form, skills: event.target.checked ? SKILLS.filter((item) => item === skill || form.skills.includes(item)) : form.skills.filter((item) => item !== skill) })}
                />
                <span>{t(`skill.${skill}`)}</span>
              </label>
            ))}
          </fieldset>
          <CheckField label={t("sensitive")} hint={t("sensitiveHint")} checked={form.sensitive} onChange={(sensitive) => update({ ...form, sensitive })} />
          <Choices<ContentBank>
            legend={t("bank")}
            value={form.bank}
            onChange={(bank) => update({ ...form, bank })}
            options={[
              { value: "practice", label: status("bank.practice") },
              { value: "confidential", label: status("bank.confidential") },
            ]}
          />
          <p className={styles.hint}>{t("bankHint")}</p>
        </>
      )}
    >
      <dl className={styles.facts}>
        <div>
          <dt>{t("topic")}</dt>
          <dd>
            <En className={styles.code}>{set.topic || "—"}</En>
          </dd>
        </div>
        <div>
          <dt>{t("skills")}</dt>
          <dd>{set.skills.length > 0 ? set.skills.map((skill) => t(`skill.${skill}`)).join(" · ") : "—"}</dd>
        </div>
        <div>
          <dt>{t("levels")}</dt>
          <dd>{set.levels.length > 0 ? status("levels", { levels: set.levels.join(" · ") }) : "—"}</dd>
        </div>
        <div>
          <dt>{t("sensitive")}</dt>
          <dd>{set.sensitive ? t("yes") : t("no")}</dd>
        </div>
        <div>
          <dt>{t("bank")}</dt>
          <dd>{status(`bank.${set.bank}`)}</dd>
        </div>
      </dl>
    </EditSection>
  );
}
