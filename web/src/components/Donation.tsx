"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { useLang } from "@/i18n/LangProvider";
import { donationOptions, type DonationOption, donationSchema, donationTotal, type Donation } from "@/lib/forms";
import { money } from "@/lib/format";
import { sendDonation } from "@/server/actions";
import { Icon } from "./Icon";
import { useSite } from "./SiteProvider";

const AMOUNTS = [20, 50, 100, 200];
const STEPS = ["Seçim", "Məlumatlarınız", "Ödəniş"];
type Draft = Omit<Donation, "lang" | "amount"> & { amount: string };

const draftFor = (id: string, options: DonationOption[]): Draft => {
  const o = options.find((x) => x.id === id)!;
  return { optionId: id, qty: o.qtys?.[0] ?? 1, amount: String(o.amount), name: "", email: "", phone: "", note: "", anonymous: false, report: true, website: "" };
};

export function DonationOptions() {
  const { tr } = useLang();
  const [draft, setDraft] = useState<Draft | null>(null);
  const options = donationOptions(useSite().cms.donations);
  return (
    <>
      <div className="don-grid">
        {options.map((o) => (
          <article key={o.id} className={o.featured ? "tile featured" : "tile"}>
            {o.featured && <p className="ribbon"><Icon name="star" />{tr("Ən böyük təsir")}</p>}
            <h3>{tr(o.title)}</h3>
            <p>{tr(o.desc)}</p>
            <p className="price">{o.kind === "free" ? <small>{tr("istənilən məbləğ")}</small> : <>{money(o.amount)}{o.kind === "qty" && <small> / {tr("1 seans")}</small>}</>}</p>
            <button type="button" className={o.featured ? "btn btn-white" : "btn btn-main"} onClick={() => setDraft(draftFor(o.id, options))}>{tr("Dəstək ol")}</button>
          </article>
        ))}
      </div>
      <Dialog.Root open={draft !== null} onOpenChange={(open) => { if (!open) setDraft(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          {draft && <DonationDialog draft={draft} change={(part) => setDraft({ ...draft, ...part })} />}
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function DonationDialog({ draft: d, change }: { draft: Draft; change: (part: Partial<Draft>) => void }) {
  const { lang, tr } = useLang();
  const { bank, donations } = useSite().cms;
  const options = donationOptions(donations);
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);

  const option = options.find((o) => o.id === d.optionId)!;
  const input = { ...d, amount: Number(d.amount) || 0, lang };
  const total = money(donationTotal(input, options));

  function go(next: number) { setError(""); setStep(next); }

  async function forward() {
    const bad = donationSchema.safeParse({ ...input, email: step === 1 ? "a@a.az" : d.email }).error?.issues.map((i) => i.path[0]) ?? [];
    if (option.kind === "free" && bad.includes("amount")) return setError("Məbləği yazın.");
    if (step === 1) return go(2);
    if (bad.includes("email")) return setError("E-poçt ünvanınızı düzgün yazın.");
    if (bad.includes("phone")) return setError("Telefon nömrəsini düzgün yazın.");
    if (step === 2) return go(3);
    setError("");
    setSending(true);
    const result = await sendDonation(input).catch(() => ({ ok: false as const }));
    setSending(false);
    if (!result.ok) return setError("Xəta baş verdi. Yenidən cəhd edin.");
    setCode(result.code);
    setStep(4);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText([...(bank?.lines ?? []), code].join("\n"));
      setCopied(true);
    } catch {  }
  }

  return (
    <Dialog.Content className="dialog" aria-describedby={undefined}>
      <Dialog.Close className="dialog-x" aria-label={tr("Bağla")}><Icon name="x" /></Dialog.Close>
      {step < 4 && (
        <ol className="stepper">
          {STEPS.map((s, i) => <li key={s} className={i + 1 < step ? "done" : ""} aria-current={i + 1 === step ? "step" : undefined}><span>{i + 1 < step ? <Icon name="check" /> : i + 1}</span>{tr(s)}</li>)}
        </ol>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void forward(); }} noValidate>
        <div className="dialog-body" key={step}>
          {step === 1 && (
            <>
              <Dialog.Title>{tr("Nəyə dəstək olmaq istəyirsiniz?")}</Dialog.Title>
              <div className="opts" role="radiogroup" aria-label={tr("İanənin təyinatını seçin")}>
                {options.map((o) => (
                  <label key={o.id} className="opt">
                    <input type="radio" name="option" checked={o.id === d.optionId} onChange={() => { const n = draftFor(o.id, options); change({ optionId: n.optionId, qty: n.qty, amount: n.amount }); setError(""); }} />
                    <span><b>{tr(o.title)}</b><small>{tr(o.desc)}</small></span>
                    <em>{o.kind === "free" ? tr("istənilən") : money(o.amount)}{o.kind === "qty" && ` / ${tr("1 seans")}`}</em>
                  </label>
                ))}
              </div>
              {option.kind === "qty" && (
                <div className="chips" role="group" aria-label={tr("Neçə seans?")}><span>{tr("Neçə seans?")}</span>
                  {option.qtys!.map((q) => <button key={q} type="button" className="choice" aria-pressed={q === d.qty} onClick={() => change({ qty: q })}>{q}</button>)}
                </div>
              )}
              {option.kind === "free" && (
                <div className="chips"><label htmlFor="don-amount">{tr("Məbləğ (AZN)")}</label>
                  {AMOUNTS.map((a) => <button key={a} type="button" className="choice" aria-pressed={String(a) === d.amount} onClick={() => change({ amount: String(a) })}>{a}</button>)}
                  <input id="don-amount" type="number" min={1} inputMode="numeric" value={d.amount} onChange={(e) => change({ amount: e.target.value })} />
                </div>
              )}
            </>
          )}
          {step === 2 && (
            <div className="form plain">
              <Dialog.Title>{tr("Məlumatlarınız")}</Dialog.Title>
              <div className="frow">
                <label>{tr("Ad və soyad")}<input autoComplete="name" value={d.name} onChange={(e) => change({ name: e.target.value })} /></label>
                <label>{tr("Telefon (istəyə görə)")}<input type="tel" autoComplete="tel" value={d.phone} onChange={(e) => change({ phone: e.target.value })} /></label>
              </div>
              <label>{tr("E-poçt *")}<input type="email" autoComplete="email" aria-required value={d.email} onChange={(e) => change({ email: e.target.value })} /></label>
              <p className="sub">{tr("Qəbz və ianənizin nəyə xərcləndiyi barədə hesabat bu ünvana göndəriləcək.")}</p>
              <label>{tr("Qeyd (istəyə görə)")}<textarea rows={2} maxLength={700} value={d.note} onChange={(e) => change({ note: e.target.value })} /></label>
              <div className="trap" aria-hidden="true"><input tabIndex={-1} autoComplete="off" value={d.website} onChange={(e) => change({ website: e.target.value })} /></div>
              <label className="tick"><input type="checkbox" checked={d.anonymous} onChange={(e) => change({ anonymous: e.target.checked })} /><span>{tr("Adım ianəçilər siyahısında göstərilməsin")}</span></label>
              <label className="tick"><input type="checkbox" checked={d.report} onChange={(e) => change({ report: e.target.checked })} /><span>{tr("Qəbz və hesabatların e-poçtuma göndərilməsinə razıyam")}</span></label>
            </div>
          )}
          {step === 3 && (
            <>
              <Dialog.Title>{tr("Ödəniş")}</Dialog.Title>
              <dl className="summary">
                <div><dt>{tr("Təyinat")}</dt><dd>{tr(option.title)}{option.kind === "qty" && ` × ${d.qty}`}</dd></div>
                <div><dt>{tr("E-poçt")}</dt><dd>{d.email}</dd></div>
                <div><dt>{tr("Cəmi")}</dt><dd><strong>{total}</strong></dd></div>
              </dl>
              <div className="pay"><Icon name="receipt" /><p><b>{tr("Bank köçürməsi")}</b>{tr("Təsdiqlədikdən sonra rekvizitlər və şəxsi ödəniş kodunuz göstəriləcək.")}</p></div>
            </>
          )}
          {step === 4 && (
            <div className="thanks">
              <Icon name="heart" />
              <Dialog.Title>{tr("Təşəkkür edirik!")}</Dialog.Title>
              <p>{tr("Köçürmə edərkən təyinat hissəsinə bu kodu yazın, ianənizi tanıyaq:")}</p>
              <output className="code">{code}</output>
              {bank ? <div className="bank"><b>{tr(bank.title)}</b>{bank.lines.map((l) => <span key={l}>{l}</span>)}</div>
                : <p>{tr("Bank rekvizitlərini e-poçtunuza göndərəcəyik.")}</p>}
              <p><b>{tr("Məbləğ")}: {total}</b></p>
              <button type="button" className="btn btn-line btn-sm" onClick={copy}><Icon name={copied ? "check" : "copy"} />{tr(copied ? "Kopyalandı" : bank ? "IBAN və kodu kopyala" : "Kodu kopyala")}</button>
              <p className="sub">{tr("Ödəniş daxil olanda qəbz, pul xərcləndikdən sonra isə hesabat bu ünvana göndəriləcək:")} <b>{d.email}</b></p>
            </div>
          )}
        </div>
        <p className="form-msg err" role="alert">{error && tr(error)}</p>
        <div className="dialog-foot">
          {step === 1 && <p>{tr("Cəmi")} <strong>{total}</strong></p>}
          {(step === 2 || step === 3) && <button type="button" className="btn btn-line" onClick={() => go(step - 1)}>{tr("Geri")}</button>}
          {step < 4
            ? <button type="submit" className="btn btn-main" disabled={sending}>{tr(sending ? "Göndərilir…" : ["Davam et", "Ödənişə keç", "Təsdiqlə"][step - 1])}</button>
            : <Dialog.Close className="btn btn-main">{tr("Bağla")}</Dialog.Close>}
        </div>
      </form>
    </Dialog.Content>
  );
}
