"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Cutout } from "@/components/Cutout";
import { Icon } from "@/components/Icon";
import { upload, useStore, type Lang3 } from "./store";

const NAMES = { az: "Azərbaycanca", ru: "Rusca", en: "İngiliscə" } as const;

export function Tri({ label, value, onChange, long }: { label?: string; value: Lang3; onChange: (v: Lang3) => void; long?: boolean }) {
  return (
    <fieldset className="pn-tri">
      {label && <legend>{label}</legend>}
      {(["az", "ru", "en"] as const).map((l) => (
        <label key={l}>
          <Cutout name={`flag-${l}`} sizes="34px" />
          <Grow value={value[l]} onChange={(v) => onChange({ ...value, [l]: v })} label={`${label ?? "Mətn"}, ${NAMES[l]}`} min={long ? 3 : 1} placeholder={l === "az" ? "" : "Tərcümə yoxdur"} />
        </label>
      ))}
    </fieldset>
  );
}

export function Grow({ value, onChange, label, min = 1, placeholder }: { value: string; onChange: (v: string) => void; label?: string; min?: number; placeholder?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const e = ref.current!; e.style.height = "auto"; e.style.height = `${e.scrollHeight + 4}px`; }, [value]);
  return <textarea ref={ref} rows={min} value={value} aria-label={label} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function Field({ label, hint, value, onChange, type = "text", placeholder, auto }: { label: string; hint?: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; auto?: string }) {
  return <label className="pn-field"><b>{label}</b><input type={type} value={value} placeholder={placeholder} autoComplete={auto ?? "off"} onChange={(e) => onChange(e.target.value)} />{hint && <small>{hint}</small>}</label>;
}

export function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return <label className="pn-switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /><span><b>{label}</b>{hint && <small>{hint}</small>}</span></label>;
}

export function Picture({ value, onChange, label = "Şəkil", empty = "Hələ şəkil yoxdur" }: { value?: string; onChange: (url: string) => void; label?: string; empty?: string }) {
  const { notify } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <div className="pn-pic">
      {value ? <img src={value} alt="" /> : <span><Icon name="image" />{empty}</span>}
      <div>
        <label className="btn btn-line btn-sm"><Icon name="upload-simple" />{busy ? "Yüklənir…" : value ? "Dəyiş" : `${label} yüklə`}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy} onChange={async (e) => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (!file) return;
            setBusy(true);
            try { onChange(await upload(file)); } catch (x) { notify((x as Error).message, true); }
            setBusy(false);
          }} />
        </label>
        {value && <button type="button" className="pn-link" onClick={() => onChange("")}>Sil</button>}
      </div>
    </div>
  );
}

export function Remove({ onYes, label = "Sil" }: { onYes: () => void; label?: string }) {
  const [ask, setAsk] = useState(false);
  return ask
    ? <span className="pn-ask"><button type="button" className="pn-link bad" onClick={() => { setAsk(false); onYes(); }}>Bəli, sil</button><button type="button" className="pn-link" onClick={() => setAsk(false)}>Saxla</button></span>
    : <button type="button" className="pn-link" onClick={() => setAsk(true)}><Icon name="trash" />{label}</button>;
}

export function SaveBar({ dirty, onSave, onCancel }: { dirty: boolean; onSave: () => Promise<unknown>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);
  if (!dirty) return null;
  return (
    <div className="pn-save" role="region" aria-label="Yadda saxlanmamış dəyişiklik">
      <p>Dəyişiklik hələ saytda deyil</p>
      <button type="button" className="btn btn-line btn-sm" onClick={onCancel}>Ləğv et</button>
      <button type="button" className="btn btn-main btn-sm" disabled={busy} onClick={async () => { setBusy(true); await onSave(); setBusy(false); }}>{busy ? "Saxlanır…" : "Yadda saxla"}</button>
    </div>
  );
}

export const Title = ({ children, text }: { children: ReactNode; text?: string }) => <header className="pn-title"><h1>{children}</h1>{text && <p>{text}</p>}</header>;
export const Box = ({ title, text, children }: { title?: string; text?: string; children: ReactNode }) => <section className="pn-box">{title && <h2>{title}</h2>}{text && <p className="pn-note">{text}</p>}{children}</section>;
export const Tabs = <T extends string>({ items, value, onChange }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) =>
  <div className="pn-tabs">{items.map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</div>;
export const when = (iso: string) => new Date(iso).toLocaleString("az-AZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
