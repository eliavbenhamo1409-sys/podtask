"use client";

/**
 * The English Unit's primitives: buttons, text helpers, surfaces, messages,
 * loading shapes, form controls and the dialog. Hand-written, like the rest
 * of the product's UI, and used only inside the unit.
 *
 * Accessibility is part of each primitive, not of the screens that use them:
 * targets are at least 44px, a pending button says so to assistive tech and
 * cannot be pressed twice, choices are real radio inputs, the dialog is the
 * platform's own `<dialog>` (focus is trapped and returned by the browser).
 */
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ComponentProps, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { Link } from "@/lib/i18n/navigation";
import { CheckIcon, XIcon } from "@/components/podtask/icons";
import styles from "./ui.module.css";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/** For an arrow icon that means "forward" or "back": mirrored in a right-to-left page. */
export const flipInRtl: string = styles.flip;

/**
 * Moves focus to an element and brings it into view below the sticky bar.
 * A plain focus() leaves an element that is partly on screen where it is,
 * even under the bar (WCAG 2.4.11); scrollIntoView keeps the shell's scroll
 * margin, which leaves room for a field's label too.
 */
export function focusInView(element: HTMLElement | null | undefined): void {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest" });
}

/* ------------------------------ buttons ------------------------------ */

/** `danger` is the last step of something that cannot be undone (a deletion, inside the dialog that asks first), never the first button a page shows. */
export type ButtonTone = "primary" | "secondary" | "quiet" | "onNavy" | "ghostOnNavy" | "text" | "danger";
export type ButtonSize = "small" | "medium" | "large";

function buttonClass(tone: ButtonTone, size: ButtonSize, block: boolean | undefined, className: string | undefined): string {
  return cx(styles.button, styles[tone], size === "large" && styles.large, size === "small" && styles.small, block && styles.block, className);
}

export function Spinner({ label }: { label?: string }) {
  return <span className={styles.spinner} role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ButtonTone;
  size?: ButtonSize;
  block?: boolean;
  /** The action is on its way: the button shows it and ignores further presses. */
  pending?: boolean;
  icon?: ReactNode;
}

export function Button({ tone = "primary", size = "medium", block, pending = false, icon, className, children, disabled, onClick, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClass(tone, size, block, className)}
      // A pending button stays focusable (focus is not thrown to the page) and announces that it is busy.
      aria-disabled={pending || disabled ? true : undefined}
      aria-busy={pending ? true : undefined}
      disabled={disabled && !pending}
      onClick={pending || disabled ? (event) => event.preventDefault() : onClick}
    >
      {pending ? <Spinner /> : icon}
      {children}
    </button>
  );
}

function LinkPending({ icon }: { icon?: ReactNode }) {
  const { pending } = useLinkStatus();
  return pending ? <Spinner /> : <>{icon}</>;
}

interface ButtonLinkProps extends Omit<ComponentProps<typeof Link>, "className"> {
  tone?: ButtonTone;
  size?: ButtonSize;
  block?: boolean;
  icon?: ReactNode;
  className?: string;
}

/** A link that looks like a button. It shows that the next page is loading from the moment it is pressed. */
export function ButtonLink({ tone = "primary", size = "medium", block, icon, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link {...rest} className={buttonClass(tone, size, block, className)}>
      <LinkPending icon={icon} />
      {children}
    </Link>
  );
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" {...rest} className={cx(styles.iconButton, className)} aria-label={label} title={label}>
      {children}
    </button>
  );
}

/* ------------------------------ text ------------------------------ */

/** English inside a Hebrew screen: its own direction, language and typeface, so it reads and is spoken correctly. */
export function En({ children, className, as: Tag = "span" }: { children: ReactNode; className?: string; as?: "span" | "p" | "div" | "li" | "strong" }) {
  return (
    <Tag lang="en" dir="ltr" className={cx(styles.en, className)}>
      {children}
    </Tag>
  );
}

export function SrOnly({ children }: { children: ReactNode }) {
  return <span className={styles.srOnly}>{children}</span>;
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx(styles.eyebrow, className)}>{children}</p>;
}

/* ------------------------------ surfaces ------------------------------ */

export function Card({ children, className, as: Tag = "div", ...rest }: { children: ReactNode; className?: string; as?: "div" | "section" | "article" | "li" } & Record<string, unknown>) {
  return (
    <Tag {...rest} className={cx(styles.card, className)}>
      {children}
    </Tag>
  );
}

export function Pill({ children, tone = "plain", className }: { children: ReactNode; tone?: "plain" | "teal" | "sand" | "navy"; className?: string }) {
  return <span className={cx(styles.pill, tone === "teal" && styles.pillTeal, tone === "sand" && styles.pillSand, tone === "navy" && styles.pillNavy, className)}>{children}</span>;
}

/**
 * The yellow check of a step that is done: the Podtask mark's sun yellow,
 * with a navy check. It decorates; the words beside it say what is done.
 */
export function DoneMark({ small = false, className }: { small?: boolean; className?: string }) {
  return (
    <span className={cx(styles.doneMark, small && styles.doneMarkSmall, className)} aria-hidden>
      <CheckIcon size={small ? 14 : 24} />
    </span>
  );
}

/* ------------------------------ messages ------------------------------ */

/**
 * A message inside the page. `live` makes it announce itself when it appears
 * (an error after an action); a message that is part of the page from the
 * start is not announced.
 */
export function Notice({ tone = "info", title, children, action, live = false, className }: { tone?: "info" | "warn" | "error"; title?: ReactNode; children?: ReactNode; action?: ReactNode; live?: boolean; className?: string }) {
  return (
    <div className={cx(styles.notice, tone === "warn" && styles.noticeWarn, tone === "error" && styles.noticeError, className)} role={live ? (tone === "error" ? "alert" : "status") : undefined}>
      <div className={styles.noticeBody}>
        {title ? <p className={styles.noticeTitle}>{title}</p> : null}
        {children}
      </div>
      {action ? <div className={styles.noticeAction}>{action}</div> : null}
    </div>
  );
}

/* ------------------------------ loading ------------------------------ */

export function Skeleton({ width, height = 16, radius, onNavy, className, style }: { width?: number | string; height?: number | string; radius?: number; onNavy?: boolean; className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={cx(styles.skeleton, onNavy && styles.skeletonNavy, className)} style={{ inlineSize: width ?? "100%", blockSize: height, borderRadius: radius, ...style }} />;
}

/* ------------------------------ forms ------------------------------ */

/**
 * A labelled field, its hint and its error (`${htmlFor}-hint`, `${htmlFor}-error`, for the control's
 * `aria-describedby`). The error announces itself; a form that checks many fields at once and moves
 * focus to the first wrong one passes `alert={false}`, so that several errors are not read together.
 */
export function Field({ label, hint, error, children, htmlFor, alert = true }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; htmlFor: string; alert?: boolean }) {
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? (
        <p className={styles.fieldHint} id={`${htmlFor}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className={styles.fieldError} id={`${htmlFor}-error`} role={alert ? "alert" : undefined}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(styles.input, className)} />;
}

export function TextArea({ className, ...rest }: ComponentProps<"textarea">) {
  return <textarea {...rest} className={cx(styles.input, className)} />;
}

export interface ChoiceOption<T extends string | number> {
  value: T;
  label: ReactNode;
}

/**
 * One choice out of a few, as large buttons. Real radio inputs: arrow keys move, one tab stop.
 * `describedBy` names a line that explains the group, such as its error, read when the group is entered.
 */
export function Choices<T extends string | number>({ legend, options, value, onChange, name, hideLegend, describedBy }: { legend: ReactNode; options: ReadonlyArray<ChoiceOption<T>>; value: T | null; onChange(value: T): void; name?: string; hideLegend?: boolean; describedBy?: string }) {
  const auto = useId();
  const group = name ?? auto;
  return (
    <fieldset className={styles.choices} aria-describedby={describedBy}>
      <legend className={cx(styles.choicesLegend, hideLegend && styles.srOnly)}>{legend}</legend>
      {options.map((option) => (
        <label key={String(option.value)} className={styles.choice}>
          <input type="radio" name={group} value={String(option.value)} checked={value === option.value} onChange={() => onChange(option.value)} />
          <span className={styles.choiceFace}>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/* ------------------------------ dialog ------------------------------ */

/**
 * A modal dialog on the platform's `<dialog>`: the browser traps focus, closes
 * on Escape and returns focus to what opened it. `onClose` runs however it
 * was closed.
 *
 * Its description is its body, which suits a short question. A dialog that
 * holds a form names its opening line instead (`describedBy`), so that a
 * screen reader does not read every field as the dialog opens.
 */
export function Dialog({ open, onClose, title, children, footer, closeLabel, describedBy }: { open: boolean; onClose(): void; title: ReactNode; children: ReactNode; footer?: ReactNode; closeLabel: string; describedBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={describedBy ?? bodyId}
      onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop (the dialog element itself, outside its content) closes it.
        if (event.target === ref.current) ref.current?.close();
      }}
    >
      {open ? (
        <div className={styles.dialogInner}>
          <div className={styles.dialogHead}>
            <h2 className={styles.dialogTitle} id={titleId}>
              {title}
            </h2>
            <IconButton label={closeLabel} onClick={() => ref.current?.close()}>
              <XIcon />
            </IconButton>
          </div>
          <div className={styles.dialogBody} id={bodyId}>
            {children}
          </div>
          {footer ? <div className={styles.dialogFoot}>{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
