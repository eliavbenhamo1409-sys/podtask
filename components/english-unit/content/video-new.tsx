"use client";

/**
 * Adding a clip (VIDEO-LIBRARY.md, section 5): its YouTube watch address, its
 * title and channel, and the name it has in the system. Nothing is uploaded
 * and no copy of the video is made: the clip is played from YouTube's own
 * player, and the server reads the player's id (and a `t=` start) from the
 * address, refusing any address that is not a YouTube watch address.
 *
 * The clip is saved as a draft; its page then says, in words, everything it
 * still needs before it can go out (rights, length and range, levels, the
 * analysis, its two sets, a person playing it there).
 */
import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { useEuAction } from "@/lib/english-unit/client/provider";
import { euRoutes } from "@/lib/english-unit/client/routes";
import { BackIcon } from "@/components/podtask/icons";
import { Button, Card, Eyebrow, Notice, flipInRtl } from "@/components/english-unit/ui/ui";
import { CONTENT_VIEWS, ContentError } from "./content-parts";
import { EnText, putFlash, slugOf, SLUG, type Problems } from "./edit-kit";
import styles from "./content.module.css";

interface NewClipForm {
  address: string;
  title: string;
  creator: string;
  key: string;
  /** The person wrote the key herself: it no longer follows the title. */
  keyTouched: boolean;
}

/** Refusals that belong to one field: shown under it. */
const FIELD_OF: Record<string, keyof NewClipForm> = {
  source_url_not_a_youtube_watch_address: "address",
  source_url_names_another_video: "address",
  key_taken: "key",
};

export function NewClipScreen() {
  const t = useTranslations("euContent.edit.newClip");
  const words = useTranslations("euContent.edit");
  const errors = useTranslations("euContent.errors");
  const back = useTranslations("euContent");
  const router = useRouter();
  const create = useEuAction("content.video_save", { invalidates: CONTENT_VIEWS });
  const [form, setForm] = useState<NewClipForm>({ address: "", title: "", creator: "", key: "", keyTouched: false });
  const [problems, setProblems] = useState<Problems>({});

  // A refusal about one field is said under that field; anything else above the button.
  const fieldError = create.error ? FIELD_OF[create.error.code] : undefined;
  const shown: Problems = fieldError && create.error ? { ...problems, [fieldError]: errors(create.error.code) } : problems;

  // ...and it takes her to that field, where it is read with it.
  useEffect(() => {
    if (fieldError) document.getElementById(`eu-new-${fieldError}`)?.focus();
  }, [create.error, fieldError]);

  /** Changing the field a refusal was about takes the refusal away. */
  function change(next: NewClipForm) {
    if (fieldError && next[fieldError] !== form[fieldError]) create.reset();
    setForm(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (create.pending) return;
    const found: Problems = {};
    if (!form.address.trim()) found.address = words("required");
    if (!form.title.trim()) found.title = words("required");
    if (!form.creator.trim()) found.creator = words("required");
    if (!form.key) found.key = words("required");
    else if (!SLUG.test(form.key)) found.key = t("keyPattern");
    setProblems(found);
    if (Object.keys(found).length > 0) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-eu-new-clip] [aria-invalid='true']")?.focus());
      return;
    }
    const out = await create.run({ fields: { key: form.key, title: form.title.trim(), creator: form.creator.trim(), source_url: form.address.trim(), provider: "youtube" } });
    if (!out) return;
    putFlash(out.video_id, t("created"));
    router.push(euRoutes.contentVideo(out.video_id));
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <Link href={euRoutes.content()} className={styles.back}>
          <BackIcon className={flipInRtl} aria-hidden />
          {back("back")}
        </Link>
        <Eyebrow>{t("eyebrow")}</Eyebrow>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
      </div>
      <Card className={styles.panel}>
        <form className={styles.newForm} onSubmit={(event) => void submit(event)} noValidate data-eu-new-clip>
          <EnText
            id="eu-new-address"
            name="address"
            label={t("address")}
            hint={t("addressHint")}
            value={form.address}
            onChange={(address) => change({ ...form, address })}
            problems={shown}
            max={500}
            required
          />
          <EnText
            id="eu-new-title"
            name="title"
            label={t("titleField")}
            value={form.title}
            onChange={(title) => change({ ...form, title, key: form.keyTouched ? form.key : slugOf(title) })}
            problems={shown}
            max={200}
            required
          />
          <EnText id="eu-new-creator" name="creator" label={t("creator")} hint={t("creatorHint")} value={form.creator} onChange={(creator) => change({ ...form, creator })} problems={shown} max={200} required />
          <EnText id="eu-new-key" name="key" label={t("key")} hint={t("keyHint")} value={form.key} onChange={(key) => change({ ...form, key: key.toLowerCase(), keyTouched: true })} problems={shown} max={80} required />
          <Notice>{t("noUpload")}</Notice>
          {create.error && !fieldError ? <ContentError error={create.error} /> : null}
          <div className={styles.controlsRow}>
            <Button type="submit" pending={create.pending}>
              {t("save")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
