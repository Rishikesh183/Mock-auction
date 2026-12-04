"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { money, type Action, type State } from "@/lib/engine";

export interface AdminApi {
  s: State;
  /** Sends one action. Returns true on success; shows a toast on failure. */
  run: (action: Action, okMsg?: string) => Promise<boolean>;
  confirm: (title: string, message: string, okLabel?: string) => Promise<boolean>;
  /** Opens a form dialog; resolves with its FormData on OK, null on cancel. */
  form: (title: string, body: ReactNode, okLabel?: string) => Promise<FormData | null>;
  toast: (msg: string, ok?: boolean) => void;
}
export const AdminCtx = createContext<AdminApi | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;

// ---------- toast: popover="manual" in a fixed, named region ----------
export function useToast() {
  const [t, setT] = useState<{ msg: string; ok: boolean; id: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!t) {
      if (el.matches(":popover-open")) el.hidePopover();
      return;
    }
    if (!el.matches(":popover-open")) el.showPopover();
    // Screen readers: ariaNotify where supported, otherwise the live region below.
    const doc = document as Document & { ariaNotify?: (m: string) => void };
    if (typeof doc.ariaNotify === "function") doc.ariaNotify(t.msg);
    else if (live.current) live.current.textContent = t.msg;
    // Auto-hide, but never while the user is focused on the toast.
    let timer: ReturnType<typeof setTimeout>;
    const later = () => {
      timer = setTimeout(() => (el.contains(document.activeElement) ? later() : setT(null)), t.ok ? 2500 : 6000);
    };
    later();
    return () => clearTimeout(timer);
  }, [t]);

  const toast = useCallback((msg: string, ok = false) => setT({ msg, ok, id: Date.now() }), []);
  const el = (
    <div role="region" aria-label="Notifications">
      <div ref={ref} popover="manual" className={`toast ${t?.ok ? "ok" : ""}`}>
        <span className="icon" aria-hidden="true">{t?.ok ? "✓" : "!"}</span>
        <span>{t?.msg}</span>
        <button type="button" className="btn ghost sm" aria-label="Dismiss notification" onClick={() => setT(null)}>✕</button>
      </div>
      <p className="sr-only">Notifications</p>
      <div ref={live} className="sr-only" aria-live="assertive" />
    </div>
  );
  return { toast, el };
}

// ---------- modal dialog (native <dialog>, promise based) ----------
interface Pending {
  title: string;
  body: ReactNode;
  okLabel: string;
  danger: boolean;
  n: number;
}
export function useDialog() {
  const [p, setP] = useState<Pending | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const counter = useRef(0);
  const resolver = useRef<((f: FormData | null) => void) | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!p || !d || d.open) return;
    d.showModal();
    // Destructive confirmations start on the safe choice.
    if (p.danger) d.querySelector<HTMLButtonElement>('button[value="cancel"]')?.focus();
  }, [p]);
  const finish = useCallback((f: FormData | null) => {
    resolver.current?.(f);
    resolver.current = null;
    ref.current?.close(); // content stays rendered so the dialog can animate out
  }, []);
  const open = useCallback((title: string, body: ReactNode, okLabel = "Save", danger = false) => {
    resolver.current?.(null); // a dialog replaced by another counts as cancelled
    return new Promise<FormData | null>((resolve) => {
      resolver.current = resolve;
      setP({ title, body, okLabel, danger, n: ++counter.current });
    });
  }, []);
  // The <dialog> stays mounted (closed dialogs are not rendered), so the exit transition can play.
  const el = (
    <dialog
      ref={ref}
      aria-labelledby="dlg-title"
      onCancel={(e) => {
        e.preventDefault();
        finish(null);
      }}
    >
      {p && (
        <>
          <h1 id="dlg-title">{p.title}</h1>
          {/* key: a fresh form for every dialog, so default values never carry over */}
          <form
            key={p.n}
            onSubmit={(e) => {
              e.preventDefault();
              const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
              finish(submitter?.value === "cancel" ? null : new FormData(e.currentTarget));
            }}
          >
            {p.body}
            <div className="row">
              {/* OK first so Enter in a field submits it; Cancel gets focus in destructive confirms. */}
              <button className={`btn ${p.danger ? "red" : "primary"}`} value="ok">{p.okLabel}</button>
              <button className="btn ghost" value="cancel" formNoValidate>Cancel</button>
            </div>
          </form>
        </>
      )}
    </dialog>
  );
  return { open, el };
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label>
      {label}
      {children}
    </label>
  );
}

/** Whole-lakhs number input that shows the amount in ₹ L / Cr underneath. */
export function LakhsInput({ name, value, min = 1 }: { name: string; value?: number; min?: number }) {
  const [v, setV] = useState(value == null ? "" : String(value));
  return (
    <>
      <input type="number" name={name} min={min} step={1} required inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} />
      <span className="small muted num">{v ? `= ${money(Number(v))}` : ""}</span>
    </>
  );
}
