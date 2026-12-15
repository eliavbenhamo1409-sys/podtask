"use client";

/**
 * The editable sections of a clip's page: its details (where it plays from,
 * its length and range, its levels and bank), its rights, and its analysis.
 * And the two sets a clip needs, added here when it has none yet.
 *
 * Every section is an `EditSection` (`edit-kit.tsx`): seeded once, the
 * changed fields only, the save's effect said before it is made. The clip's
 * address is a YouTube watch address: the server reads the player's id from
 * it and refuses anything else, so the form never asks for that id and has no
 * upload (VIDEO-LIBRARY.md, section 8).
 */
import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useEuAction } from "@/lib/english-unit/client/provider";
import type { ContentBank, ContentVideoView, EuVideoRow, UnitLevel, VideoEvent, VideoFields, VideoVocabularyItem } from "@/lib/english-unit/types";
import { PlayIcon } from "@/components/podtask/icons";
import { Button, Choices, En, Field, Notice, SrOnly, TextArea } from "@/components/english-unit/ui/ui";
import { clock, CONTENT_VIEWS, ContentError, useWhen } from "./content-parts";
import {
  ClockField,
  EditSection,
  EnArea,
  EnText,
  formatClock,
  LevelsField,
  linesOf,
  LinesField,
  listOf,
  newUid,
  parseClock,
  putFlash,
  RowList,
  same,
  type Changes,
  type Problems,
} from "./edit-kit";
import styles from "./content.module.css";

const LEVELS: readonly UnitLevel[] = [4, 5];
type Cefr = "" | NonNullable<EuVideoRow["cefr_level"]>;
type Rights = EuVideoRow["rights_status"];
type TranscriptStatus = EuVideoRow["transcript_status"];

/** What a clip section needs from its page. */
export interface ClipSectionProps {
  view: ContentVideoView;
  editable: boolean;
  fetching: boolean;
  refresh(): Promise<void>;
  onNewVersion(id: string): void;
}

function newest(view: ContentVideoView): number {
  return view.versions[0]?.content_version ?? view.video.content_version;
}

/** A time typed in a form, read for the server; a problem when it is not a time. */
function readClock(text: string, name: string, problems: Problems, words: { bad: string }): number | null {
  const value = parseClock(text);
  if (value === "bad") {
    problems[name] = words.bad;
    return null;
  }
  return value;
}

/* ------------------------------ details ------------------------------ */

interface DetailsForm {
  title: string;
  creator: string;
  address: string;
  duration: string;
  start: string;
  end: string;
  cefr: Cefr;
  levels: UnitLevel[];
  bank: ContentBank;
  reference: string;
}

export function ClipDetails({ view, editable, fetching, refresh, onNewVersion }: ClipSectionProps) {
  const t = useTranslations("euContent.edit.details");
  const words = useTranslations("euContent.edit");
  const video = useTranslations("euContent.video");
  const status = useTranslations("euContent.status");
  const row = view.video;
  const id = `clip-${row.id}`;

  function changes(form: DetailsForm, seed: DetailsForm): Changes<VideoFields> {
    const fields: VideoFields = {};
    const problems: Problems = {};
    const bad = { bad: words("badClock") };
    if (!same(form.title, seed.title)) fields.title = form.title.trim();
    if (!same(form.creator, seed.creator)) fields.creator = form.creator.trim();
    if (!same(form.address, seed.address)) {
      if (!form.address.trim()) problems.address = words("required");
      else fields.source_url = form.address.trim();
    }
    if (!same(form.duration, seed.duration)) fields.duration_seconds = readClock(form.duration, "duration", problems, bad);
    if (!same(form.start, seed.start)) fields.playback_start = readClock(form.start, "start", problems, bad) ?? 0;
    if (!same(form.end, seed.end)) fields.playback_end = readClock(form.end, "end", problems, bad);
    if (!same(form.cefr, seed.cefr)) fields.cefr_level = form.cefr === "" ? null : form.cefr;
    if (!same(form.levels, seed.levels)) fields.levels = form.levels;
    if (!same(form.bank, seed.bank)) fields.bank = form.bank;
    if (!same(form.reference, seed.reference)) fields.official_reference = form.reference.trim() === "" ? null : form.reference.trim();
    return Object.keys(problems).length > 0 ? { problems } : { fields };
  }

  const range = `${clock(row.playback_start)}–${row.playback_end !== null ? clock(row.playback_end) : video("toTheEnd")}`;
  return (
    <EditSection<DetailsForm>
      section="clip-details"
      title={t("title")}
      level={2}
      kind="video"
      row={row}
      newest={newest(view)}
      editable={editable}
      fetching={fetching}
      refresh={refresh}
      onNewVersion={onNewVersion}
      className={styles.panelSection}
      seed={() => ({
        title: row.title,
        creator: row.creator,
        address: row.source_url,
        duration: formatClock(row.duration_seconds),
        start: formatClock(row.playback_start),
        end: formatClock(row.playback_end),
        cefr: row.cefr_level ?? "",
        levels: [...row.levels],
        bank: row.bank,
        reference: row.official_reference ?? "",
      })}
      changes={changes}
      form={(form, update, problems) => (
        <>
          <EnText id={`${id}-title`} label={t("titleField")} value={form.title} onChange={(title) => update({ ...form, title })} max={200} />
          <EnText id={`${id}-creator`} label={t("creator")} value={form.creator} onChange={(creator) => update({ ...form, creator })} max={200} />
          <EnText
            id={`${id}-address`}
            name="address"
            label={t("address")}
            hint={t("addressHint")}
            value={form.address}
            onChange={(address) => update({ ...form, address })}
            problems={problems}
            max={500}
          />
          <div className={styles.fieldRow}>
            <ClockField id={`${id}-duration`} name="duration" label={t("duration")} hint={t("durationHint")} value={form.duration} onChange={(duration) => update({ ...form, duration })} problems={problems} />
            <ClockField id={`${id}-start`} name="start" label={t("start")} value={form.start} onChange={(start) => update({ ...form, start })} problems={problems} />
            <ClockField id={`${id}-end`} name="end" label={t("end")} hint={t("endHint")} value={form.end} onChange={(end) => update({ ...form, end })} problems={problems} />
          </div>
          <Choices<Cefr>
            legend={t("cefr")}
            value={form.cefr}
            onChange={(cefr) => update({ ...form, cefr })}
            options={[
              { value: "A2", label: <En>A2</En> },
              { value: "B1", label: <En>B1</En> },
              { value: "B2", label: <En>B2</En> },
              { value: "", label: t("cefrNone") },
            ]}
          />
          <LevelsField legend={t("levels")} value={form.levels} onChange={(levels) => update({ ...form, levels })} levels={LEVELS} />
          <Choices<ContentBank>
            legend={t("bank")}
            value={form.bank}
            onChange={(bank) => update({ ...form, bank })}
            options={[
              { value: "practice", label: status("bank.practice") },
              { value: "confidential", label: status("bank.confidential") },
            ]}
          />
          <EnText id={`${id}-reference`} label={t("reference")} hint={t("referenceHint")} value={form.reference} onChange={(reference) => update({ ...form, reference })} max={500} />
        </>
      )}
    >
      <dl className={styles.facts}>
        <div>
          <dt>{t("address")}</dt>
          <dd>
            <a href={row.source_url} target="_blank" rel="noopener noreferrer" className={styles.link}>
              <En>{row.source_url || "—"}</En>
              <SrOnly> {video("newTab")}</SrOnly>
            </a>
          </dd>
        </div>
        <div>
          <dt>{t("duration")}</dt>
          <dd>
            <span dir="ltr">{row.duration_seconds !== null ? clock(row.duration_seconds) : "—"}</span>
          </dd>
        </div>
        <div>
          <dt>{t("range")}</dt>
          <dd>
            <span dir="ltr">{range}</span>
          </dd>
        </div>
        <div>
          <dt>{t("cefr")}</dt>
          <dd>{row.cefr_level ? <En>{row.cefr_level}</En> : "—"}</dd>
        </div>
        <div>
          <dt>{t("levels")}</dt>
          <dd>{row.levels.length > 0 ? status("levels", { levels: row.levels.join(" · ") }) : "—"}</dd>
        </div>
        <div>
          <dt>{t("bank")}</dt>
          <dd>{status(`bank.${row.bank}`)}</dd>
        </div>
        <div>
          <dt>{t("reference")}</dt>
          <dd>{row.official_reference ? <En>{row.official_reference}</En> : "—"}</dd>
        </div>
      </dl>
    </EditSection>
  );
}

/* ------------------------------ rights ------------------------------ */

interface RightsForm {
  rights: Rights;
  notes: string;
  transcriptStatus: TranscriptStatus;
  transcript: string;
}

const RIGHTS: readonly Rights[] = ["embed_only", "licensed", "unverified", "not_permitted"];
const TRANSCRIPT_STATUSES: readonly TranscriptStatus[] = ["not_stored", "stored_with_permission", "own_recording"];

export function ClipRights({ view, editable, fetching, refresh, onNewVersion }: ClipSectionProps) {
  const t = useTranslations("euContent.edit.rights");
  const video = useTranslations("euContent.video");
  const row = view.video;
  const id = `rights-${row.id}`;
  const stored = row.transcript !== null;

  function changes(form: RightsForm, seed: RightsForm): Changes<VideoFields> {
    const fields: VideoFields = {};
    if (!same(form.rights, seed.rights)) fields.rights_status = form.rights;
    if (!same(form.notes, seed.notes)) fields.rights_notes = form.notes.trim();
    // A transcript is a copy of the clip: kept only under a licence and a status that allows it, removed with them in the same save.
    const keeps = form.rights === "licensed" && form.transcriptStatus !== "not_stored";
    if (keeps) {
      if (!same(form.transcriptStatus, seed.transcriptStatus)) fields.transcript_status = form.transcriptStatus;
      if (!same(form.transcript, seed.transcript)) fields.transcript = form.transcript.trim() === "" ? null : form.transcript;
    } else if (stored || !same(form.rights, seed.rights) || !same(form.transcriptStatus, seed.transcriptStatus)) {
      if (stored) fields.transcript = null;
      if (row.transcript_status !== "not_stored") fields.transcript_status = "not_stored";
    }
    return { fields };
  }

  return (
    <EditSection<RightsForm>
      section="clip-rights"
      title={video("rights")}
      level={2}
      kind="video"
      row={row}
      newest={newest(view)}
      editable={editable}
      fetching={fetching}
      refresh={refresh}
      onNewVersion={onNewVersion}
      className={styles.panelSection}
      seed={() => ({ rights: row.rights_status, notes: row.rights_notes, transcriptStatus: row.transcript_status, transcript: row.transcript ?? "" })}
      changes={changes}
      form={(form, update) => {
        const losing = stored && !(form.rights === "licensed" && form.transcriptStatus !== "not_stored");
        return (
          <>
            <Choices<Rights> legend={video("rightsStatus")} value={form.rights} onChange={(rights) => update({ ...form, rights })} options={RIGHTS.map((value) => ({ value, label: video(`rightsValue.${value}`) }))} />
            <p className={styles.hint}>{t(`explain.${form.rights}`)}</p>
            <Field label={video("rightsNotes")} hint={t("notesHint")} htmlFor={`${id}-notes`}>
              <TextArea id={`${id}-notes`} rows={3} maxLength={2000} value={form.notes} onChange={(event) => update({ ...form, notes: event.target.value })} aria-describedby={`${id}-notes-hint`} />
            </Field>
            {form.rights === "licensed" ? (
              <>
                <Choices<TranscriptStatus>
                  legend={video("transcript")}
                  value={form.transcriptStatus}
                  onChange={(transcriptStatus) => update({ ...form, transcriptStatus })}
                  options={TRANSCRIPT_STATUSES.map((value) => ({ value, label: video(`transcriptValue.${value}`) }))}
                />
                {form.transcriptStatus !== "not_stored" ? (
                  <EnArea id={`${id}-transcript`} label={t("transcriptText")} hint={t("transcriptHint")} value={form.transcript} onChange={(transcript) => update({ ...form, transcript })} max={200_000} rows={6} />
                ) : null}
              </>
            ) : (
              <p className={styles.hint}>{t("noTranscript")}</p>
            )}
            {losing ? (
              <Notice tone="warn" live>
                {t("transcriptGoes")}
              </Notice>
            ) : null}
          </>
        );
      }}
    >
      <dl className={styles.facts}>
        <div>
          <dt>{video("rightsStatus")}</dt>
          <dd>{video(`rightsValue.${row.rights_status}`)}</dd>
        </div>
        <div>
          <dt>{video("rightsNotes")}</dt>
          <dd className={styles.preLine}>{row.rights_notes || "—"}</dd>
        </div>
        <div>
          <dt>{video("transcript")}</dt>
          <dd>{video(`transcriptValue.${row.transcript_status}`)}</dd>
        </div>
      </dl>
    </EditSection>
  );
}

/* ------------------------------ analysis ------------------------------ */

interface EventRow {
  uid: string;
  from: string;
  to: string;
  visual: string;
  spoken: string;
}

interface WordRow {
  uid: string;
  term: string;
  meaning: string;
  at: string;
}

interface AnalysisForm {
  mainIdea: string;
  facts: string;
  events: EventRow[];
  vocabulary: WordRow[];
  visualSummary: string;
  spokenSummary: string;
}

const eventRow = (event: VideoEvent): EventRow => ({ uid: newUid(), from: formatClock(event.from), to: formatClock(event.to), visual: event.visual, spoken: event.spoken });
const wordRow = (item: VideoVocabularyItem): WordRow => ({ uid: newUid(), term: item.term, meaning: item.meaning, at: formatClock(item.at) });

/** The analysis as read: the main idea, the facts, each event with a button that plays it, the words, the summaries. */
function AnalysisRead({ view, seek }: { view: ContentVideoView; seek(at: number): void }) {
  const t = useTranslations("euContent.video");
  const when = useWhen();
  const { video } = view;
  const meta = video.analysis_meta;
  return (
    <>
      <div className={styles.panelHead}>
        <p className={styles.meta}>
          {meta ? t(`basis.${meta.basis}`) : t("basis.none")}
          {meta?.model ? (
            <>
              {" · "}
              <En className={styles.code}>{meta.model}</En>
            </>
          ) : null}
          {meta ? ` · ${when(meta.analyzed_at)}` : ""}
        </p>
        {video.review_status === "approved" ? null : <p className={styles.hint}>{t("analysisUnchecked")}</p>}
      </div>
      {meta && meta.limitations.length > 0 ? (
        <Notice tone="warn" title={t("limitations")}>
          <ul className={styles.bullets}>
            {meta.limitations.map((line) => (
              <En as="li" key={line}>
                {line}
              </En>
            ))}
          </ul>
        </Notice>
      ) : null}

      <div className={styles.block}>
        <h3 className={styles.blockTitle}>{t("mainIdea")}</h3>
        <En as="p">{video.main_idea || "—"}</En>
      </div>
      <div className={styles.block}>
        <h3 className={styles.blockTitle}>{t("keyFacts")}</h3>
        {video.key_facts.length > 0 ? (
          <ul className={styles.bullets}>
            {video.key_facts.map((fact) => (
              <En as="li" key={fact}>
                {fact}
              </En>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>—</p>
        )}
      </div>

      <div className={styles.block}>
        <h3 className={styles.blockTitle}>{t("events")}</h3>
        {video.events.length === 0 ? <p className={styles.muted}>—</p> : null}
        <ol className={styles.events}>
          {video.events.map((event) => (
            <li key={`${event.from}-${event.to}`} className={styles.event}>
              <Button tone="quiet" size="small" icon={<PlayIcon size={14} />} onClick={() => seek(event.from)}>
                <SrOnly>{t("playFrom")} </SrOnly>
                <span dir="ltr">
                  {clock(event.from)}–{clock(event.to)}
                </span>
              </Button>
              <div className={styles.eventText}>
                <p>
                  <span className={styles.muted}>{t("seen")} </span>
                  <En>{event.visual}</En>
                </p>
                <p>
                  <span className={styles.muted}>{t("said")} </span>
                  <En>{event.spoken}</En>
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {video.vocabulary.length > 0 ? (
        <div className={styles.block}>
          <h3 className={styles.blockTitle}>{t("vocabulary")}</h3>
          <ul className={styles.vocab}>
            {video.vocabulary.map((item) => (
              <li key={item.term}>
                <En as="strong">{item.term}</En>
                <span aria-hidden> · </span>
                <En>{item.meaning}</En>
                {item.at !== null ? (
                  <Button tone="text" size="small" onClick={() => seek(item.at as number)}>
                    <SrOnly>{t("playFrom")} </SrOnly>
                    <span dir="ltr">{clock(item.at)}</span>
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <details className={styles.more}>
        <summary>{t("summaries")}</summary>
        <div className={styles.block}>
          <h3 className={styles.blockTitle}>{t("visualSummary")}</h3>
          <En as="p">{video.visual_summary || "—"}</En>
          <h3 className={styles.blockTitle}>{t("spokenSummary")}</h3>
          <En as="p">{video.spoken_summary || "—"}</En>
        </div>
      </details>
    </>
  );
}

export function ClipAnalysis({ view, editable, fetching, refresh, onNewVersion, seek }: ClipSectionProps & { seek(at: number): void }) {
  const t = useTranslations("euContent.edit.analysis");
  const words = useTranslations("euContent.edit");
  const video = useTranslations("euContent.video");
  const row = view.video;
  const id = `analysis-${row.id}`;

  function changes(form: AnalysisForm, seed: AnalysisForm): Changes<VideoFields> {
    const fields: VideoFields = {};
    const problems: Problems = {};
    const bad = { bad: words("badClock") };
    if (!same(form.mainIdea, seed.mainIdea)) fields.main_idea = form.mainIdea.trim();
    if (!same(form.facts, seed.facts)) fields.key_facts = listOf(form.facts);
    if (!same(form.visualSummary, seed.visualSummary)) fields.visual_summary = form.visualSummary.trim();
    if (!same(form.spokenSummary, seed.spokenSummary)) fields.spoken_summary = form.spokenSummary.trim();
    if (!same(form.events, seed.events)) {
      const events: VideoEvent[] = [];
      form.events.forEach((event, index) => {
        const from = readClock(event.from, `events.${index}.from`, problems, bad);
        const to = readClock(event.to, `events.${index}.to`, problems, bad);
        if (from === null && !problems[`events.${index}.from`]) problems[`events.${index}.from`] = words("required");
        if (to === null && !problems[`events.${index}.to`]) problems[`events.${index}.to`] = words("required");
        if (from !== null && to !== null) events.push({ from, to, visual: event.visual.trim(), spoken: event.spoken.trim() });
      });
      // The timeline reads in the order it plays.
      fields.events = events.sort((a, b) => a.from - b.from || a.to - b.to);
    }
    if (!same(form.vocabulary, seed.vocabulary)) {
      const vocabulary: VideoVocabularyItem[] = [];
      form.vocabulary.forEach((item, index) => {
        const at = readClock(item.at, `vocabulary.${index}.at`, problems, bad);
        if (!item.term.trim()) problems[`vocabulary.${index}.term`] = words("required");
        else vocabulary.push({ term: item.term.trim(), meaning: item.meaning.trim(), at });
      });
      fields.vocabulary = vocabulary;
    }
    return Object.keys(problems).length > 0 ? { problems } : { fields };
  }

  return (
    <EditSection<AnalysisForm>
      section="clip-analysis"
      title={video("analysis")}
      level={2}
      kind="video"
      row={row}
      newest={newest(view)}
      editable={editable}
      fetching={fetching}
      refresh={refresh}
      onNewVersion={onNewVersion}
      className={styles.panelSection}
      seed={() => ({
        mainIdea: row.main_idea,
        facts: linesOf(row.key_facts),
        events: row.events.map(eventRow),
        vocabulary: row.vocabulary.map(wordRow),
        visualSummary: row.visual_summary,
        spokenSummary: row.spoken_summary,
      })}
      changes={changes}
      form={(form, update, problems) => (
        <>
          <p className={styles.hint}>{t("lead")}</p>
          <EnArea id={`${id}-main`} label={video("mainIdea")} value={form.mainIdea} onChange={(mainIdea) => update({ ...form, mainIdea })} max={1000} rows={2} />
          <LinesField id={`${id}-facts`} label={video("keyFacts")} value={form.facts} onChange={(facts) => update({ ...form, facts })} max={40 * 501} rows={5} />
          <FormGroup title={video("events")} hint={t("eventsHint")}>
            <RowList<EventRow>
              rows={form.events}
              onChange={(events) => update({ ...form, events })}
              legend={(index) => t("event", { n: index + 1 })}
              addLabel={t("addEvent")}
              removeLabel={(index) => t("removeEvent", { n: index + 1 })}
              blank={() => ({ uid: newUid(), from: "", to: "", visual: "", spoken: "" })}
              max={300}
              render={(event, change, index) => (
                <>
                  <div className={styles.fieldRow}>
                    <ClockField id={`${id}-e${event.uid}-from`} name={`events.${index}.from`} label={t("from")} value={event.from} onChange={(from) => change({ ...event, from })} problems={problems} />
                    <ClockField id={`${id}-e${event.uid}-to`} name={`events.${index}.to`} label={t("to")} value={event.to} onChange={(to) => change({ ...event, to })} problems={problems} />
                  </div>
                  <EnArea id={`${id}-e${event.uid}-seen`} label={t("seen")} value={event.visual} onChange={(visual) => change({ ...event, visual })} max={1000} rows={2} />
                  <EnArea id={`${id}-e${event.uid}-said`} label={t("said")} hint={t("saidHint")} value={event.spoken} onChange={(spoken) => change({ ...event, spoken })} max={1000} rows={2} />
                </>
              )}
            />
          </FormGroup>
          <FormGroup title={video("vocabulary")}>
            <RowList<WordRow>
              rows={form.vocabulary}
              onChange={(vocabulary) => update({ ...form, vocabulary })}
              legend={(index) => t("word", { n: index + 1 })}
              addLabel={t("addWord")}
              removeLabel={(index) => t("removeWord", { n: index + 1 })}
              blank={() => ({ uid: newUid(), term: "", meaning: "", at: "" })}
              max={100}
              render={(item, change, index) => (
                <>
                  <EnText id={`${id}-w${item.uid}-term`} name={`vocabulary.${index}.term`} label={t("term")} value={item.term} onChange={(term) => change({ ...item, term })} problems={problems} max={80} />
                  <EnText id={`${id}-w${item.uid}-meaning`} label={t("meaning")} value={item.meaning} onChange={(meaning) => change({ ...item, meaning })} max={300} />
                  <ClockField id={`${id}-w${item.uid}-at`} name={`vocabulary.${index}.at`} label={t("at")} hint={t("atHint")} value={item.at} onChange={(at) => change({ ...item, at })} problems={problems} />
                </>
              )}
            />
          </FormGroup>
          <EnArea id={`${id}-visual`} label={video("visualSummary")} value={form.visualSummary} onChange={(visualSummary) => update({ ...form, visualSummary })} max={4000} rows={3} />
          <EnArea id={`${id}-spoken`} label={video("spokenSummary")} value={form.spokenSummary} onChange={(spokenSummary) => update({ ...form, spokenSummary })} max={4000} rows={3} />
        </>
      )}
    >
      <AnalysisRead view={view} seek={seek} />
    </EditSection>
  );
}

/** A titled part of a form that holds rows of its own. */
/**
 * A titled part of a form, one heading level below its section. Its fields
 * are a group named by the title, so that two fields with the same label in
 * two groups (the notes for question 1 and for question 2) are told apart.
 */
export function FormGroup({ title, hint, level = 3, children }: { title: ReactNode; hint?: ReactNode; level?: 3 | 4 | 5; children: ReactNode }) {
  const id = useId();
  const Heading = `h${level}` as "h3" | "h4" | "h5";
  return (
    <div className={styles.formGroup} role="group" aria-labelledby={`${id}-title`} aria-describedby={hint ? `${id}-hint` : undefined}>
      <Heading className={styles.blockTitle} id={`${id}-title`}>
        {title}
      </Heading>
      {hint ? (
        <p className={styles.hint} id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {children}
    </div>
  );
}

/* ------------------------------ the two sets ------------------------------ */

/**
 * A clip reaches students only with a first set and a second set. Each one it
 * has no set for yet is added here as a draft, named after the clip, at the
 * clip's levels and bank, to be written in its panel below.
 */
export function AddSets({ view, editable }: { view: ContentVideoView; editable: boolean }) {
  const t = useTranslations("euContent.edit.addSet");
  const create = useEuAction("content.set_save", { invalidates: CONTENT_VIEWS });
  const [adding, setAdding] = useState<1 | 2 | null>(null);
  const { video, sets, offered } = view;
  const covered = new Set(sets.filter((set) => offered.includes(set.id)).map((set) => set.set_no));
  const missing = ([1, 2] as const).filter((no) => !covered.has(no));
  if (!editable || missing.length === 0) return null;

  async function add(no: 1 | 2) {
    if (create.pending) return;
    setAdding(no);
    const out = await create.run({
      fields: { key: `c.${video.key}.set-${no}`, part: "C", set_no: no, video_id: video.id, levels: [...video.levels], topic: video.key, bank: video.bank },
    });
    setAdding(null);
    if (out) putFlash(out.set_id, t("added", { no }));
  }

  return (
    <div className={styles.addSets}>
      <p className={styles.hint}>{t("lead")}</p>
      <div className={styles.controlsRow}>
        {missing.map((no) => (
          <Button key={no} tone="secondary" onClick={() => void add(no)} pending={create.pending && adding === no} disabled={create.pending && adding !== no}>
            {t("add", { no })}
          </Button>
        ))}
      </div>
      <ContentError error={create.error} />
    </div>
  );
}
