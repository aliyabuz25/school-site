"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Box, Remove, Tabs, Title, when } from "./fields";
import { api, useStore, type Content } from "./store";

type Form = { id: string; status: string; created_at: string; phone: string; message: string; lang: string } & Record<string, string | number>;
const STATUS = { applications: ["Yeni", "Əlaqə saxlanıldı", "Qəbul edildi", "Bağlandı"], donations: ["Yeni", "Ödənildi", "Hesabat göndərildi", "Ləğv edildi"] };

function missing(c: Content, mail: boolean): [string, string][] {
  const has = (v?: string) => Boolean(v) && !/X{2,}|yazılacaq|AZ00/i.test(v!);
  return ([
    [has(c.contact?.phone), "Telefon nömrəsi", "contact"], [has(c.contact?.whatsapp), "WhatsApp", "contact"], [has(c.contact?.address), "Ünvan", "contact"],
    [has(c.contact?.email), "E-poçt ünvanı", "contact"], [/IBAN/i.test(c.bank?.details ?? "") && has(c.bank?.details), "İanə üçün bank rekvizitləri (IBAN)", "contact"],
    [((c.team as { name?: string }[]) ?? []).some((m) => m.name), "Komandanın adları", "lists"], [Boolean((c.reviews as unknown[])?.length), "Valideyn rəyləri", "lists"],
    [mail, "Müraciətlər e-poçtunuza gəlsin", "mail"],
  ] as [boolean, string, string][]).filter(([ok]) => !ok).map(([, t, to]) => [t, to]);
}

export function Inbox({ onCount }: { onCount: (n: number) => void }) {
  const { content, notify, go } = useStore();
  const [tab, setTab] = useState<keyof typeof STATUS>("applications");
  const [forms, setForms] = useState<Record<keyof typeof STATUS, Form[]> | null>(null);
  const [mail, setMail] = useState(true);
  const [find, setFind] = useState("");

  useEffect(() => {
    Promise.all([api<{ applications: Form[] }>("inclo/applications"), api<{ donations: Form[] }>("inclo/donations"), api<{ smtp: { enabled: boolean } }>("panel/smtp")])
      .then(([a, d, m]) => { setForms({ applications: a.applications, donations: d.donations }); setMail(m.smtp.enabled); })
      .catch((e) => notify(e.message, true));
  }, [notify]);
  useEffect(() => { if (forms) onCount([...forms.applications, ...forms.donations].filter((f) => f.status === "Yeni").length); }, [forms, onCount]);

  const list = (forms?.[tab] ?? []).filter((f) => !find || Object.values(f).join(" ").toLocaleLowerCase("az").includes(find.toLocaleLowerCase("az")));
  const act = async (f: Form, status?: string) => {
    try {
      await api(`inclo/${tab}/${f.id}`, status ? "PATCH" : "DELETE", status ? { status } : undefined);
      setForms({ ...forms!, [tab]: status ? forms![tab].map((x) => (x === f ? { ...f, status } : x)) : forms![tab].filter((x) => x !== f) });
    } catch (e) { notify((e as Error).message, true); }
  };

  function download() {
    const cols = Object.keys(list[0]);
    const cell = (v: unknown) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
    const url = URL.createObjectURL(new Blob([`\uFEFF${[cols, ...list.map((f) => cols.map((c) => f[c]))].map((r) => r.map(cell).join(";")).join("\r\n")}`], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `${tab === "applications" ? "muracietler" : "ianeler"}.csv` }).click();
    URL.revokeObjectURL(url);
  }

  const todo = missing(content, mail);
  const fresh = (k: keyof typeof STATUS) => forms?.[k].filter((f) => f.status === "Yeni").length || "";
  return (
    <>
      <Title>Müraciətlər</Title>
      {forms && todo.length > 0 && (
        <details className="pn-todo"><summary><Icon name="warning" />Saytda {todo.length} məlumat çatışmır<Icon name="caret-down" /></summary>
          <ul>{todo.map(([t, to]) => <li key={t}><button type="button" onClick={() => go(to)}>{t}<Icon name="arrow-right" /></button></li>)}</ul>
        </details>
      )}
      <div className="pn-tools">
        <Tabs items={[["applications", `Müraciətlər ${fresh("applications")}`], ["donations", `İanələr ${fresh("donations")}`]]} value={tab} onChange={setTab} />
        <label className="pn-search"><Icon name="magnifying-glass" /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Ad və ya telefon axtar" /></label>
        {list.length > 0 && <button type="button" className="btn btn-line btn-sm" onClick={download}><Icon name="download-simple" />Excel üçün</button>}
      </div>
      {!forms ? <p className="pn-note">Yüklənir…</p> : !list.length ? <Box><p className="pn-note">{find ? "Heç nə tapılmadı." : tab === "applications" ? "Hələ müraciət yoxdur. Saytdakı form doldurulanda burada görünəcək." : "Hələ ianə yoxdur."}</p></Box> : (
        <ul className="pn-items">
          {list.map((f) => (
            <li key={f.id} className={f.status === "Yeni" ? "pn-box pn-form new" : "pn-box pn-form"}>
              <div className="pn-form-top">
                <h2>{f.parent_name || f.name || "Adsız"}{tab === "donations" && <em>{f.amount} AZN</em>}</h2>
                <time dateTime={f.created_at}>{when(f.created_at)}</time>
              </div>
              <p className="pn-ways">{f.phone && <a href={`tel:${f.phone.replace(/[^+\d]/g, "")}`}><Icon name="phone" />{f.phone}</a>}{f.email && <a href={`mailto:${f.email}`}><Icon name="envelope-simple" />{f.email}</a>}</p>
              <dl>
                {([["Uşağın yaşı", f.child_age], ["Maraq", f.interest], [tab === "donations" ? "Məlumat" : "Mesaj", f.message], ["Dil", f.lang?.toUpperCase()]] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <div className="pn-form-end">
                <select aria-label="Vəziyyət" value={f.status} onChange={(e) => act(f, e.target.value)}>{[...new Set([...STATUS[tab], f.status])].map((s) => <option key={s}>{s}</option>)}</select>
                <Remove onYes={() => act(f)} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
