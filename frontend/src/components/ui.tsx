import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router";

type Variant = "primary" | "secondary" | "danger" | "ghost";

const variants: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-[#262b55] disabled:bg-graphite",
  secondary: "border border-ink/25 bg-panel text-ink hover:border-ink",
  danger: "border border-danger/40 bg-panel text-danger hover:border-danger hover:bg-danger-soft",
  ghost: "text-ink hover:bg-ink/5",
};

const base =
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export function Button({ variant = "primary", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button className={`${base} ${variants[variant]} ${className}`} {...rest} />;
}

export function ButtonLink({ variant = "primary", className = "", ...rest }: LinkProps & { variant?: Variant }) {
  return <Link className={`${base} ${variants[variant]} ${className}`} {...rest} />;
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, error, hint, id, ...rest }, ref) {
  const inputId = id ?? rest.name;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-semibold">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`mt-1.5 block w-full rounded-[var(--radius-control)] border bg-panel px-3 py-2.5 text-base outline-none transition-colors focus:border-ink focus-visible:outline-none focus:ring-2 focus:ring-ink/15 ${
          error ? "border-danger" : "border-rule"
        }`}
        {...rest}
      />
      {error ? (
        <p id={`${inputId}-error`} className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="mt-1.5 text-sm text-graphite">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export function Alert({ tone = "danger", children }: { tone?: "danger" | "info"; children: ReactNode }) {
  const styles = tone === "danger" ? "border-danger bg-danger-soft" : "border-ink bg-panel";
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`flex gap-3 border-l-4 px-4 py-3 text-sm ${styles}`}>
      {tone === "danger" && (
        <svg viewBox="0 0 20 20" className="mt-0.5 size-4 shrink-0 fill-danger" aria-hidden>
          <path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm-.9 4.2h1.8v5.6H9.1V5.7Zm.9 9.1a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" />
        </svg>
      )}
      <div>{children}</div>
    </div>
  );
}

export function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-[var(--radius-panel)] bg-panel p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <h1 className="type-heading text-3xl sm:text-4xl">{title}</h1>
      {children}
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-graphite">
      <span className="size-4 animate-spin rounded-full border-2 border-rule border-t-ink" aria-hidden />
      {label}
    </span>
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmDialog({ open, title, body, confirmLabel, busy, onConfirm, onCancel }: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-[var(--radius-panel)] bg-panel p-6 text-ink shadow-2xl backdrop:bg-ink/40"
    >
      <h2 className="type-heading text-xl">{title}</h2>
      <div className="mt-3 text-graphite">{body}</div>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" onClick={onCancel} disabled={busy} autoFocus>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? "Deleting" : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
