"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { useLang } from "@/i18n/LangProvider";
import { METHODS, SERVICES } from "@/lib/content";
import { applicationSchema, type Application } from "@/lib/forms";
import { sendApplication } from "@/server/actions";
import { Section } from "./blocks";
import { Icon } from "./Icon";
import { useSite } from "./SiteProvider";

const INTERESTS = ["Tam gün proqramı", ...SERVICES.map((s) => s.title), ...METHODS.map((m) => m.title), "Digər"];

export function ApplicationForm({ title, sub, interest = "", source }: { title: string; sub?: string; interest?: string; source: string }) {
  const { lang, tr } = useLang();
  const id = useId();
  const [result, setResult] = useState<"ok" | "failed" | null>(null);
  const hidden = useSite().cms.form?.hide ?? [];
  const empty = { parentName: "", phone: "", childAge: "", interest, message: "", consent: false as unknown as true, source, lang, website: "" };
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Application>({ resolver: zodResolver(applicationSchema), defaultValues: empty });

  const submit = handleSubmit(async (values) => {
    const { ok } = await sendApplication({ ...values, lang }).catch(() => ({ ok: false }));
    setResult(ok ? "ok" : "failed");
    if (ok) reset(empty);
  }, () => setResult(null));

  const missing = errors.parentName || errors.phone;
  const message = missing ? "Adınızı və telefon nömrənizi yazın."
    : errors.consent ? "Göndərmək üçün razılıq qutusunu işarələyin."
    : result === "ok" ? "Müraciətiniz qəbul olundu. Tezliklə sizinlə əlaqə saxlayacağıq."
    : result === "failed" ? "Müraciət göndərilmədi. Bir az sonra yenidən cəhd edin və ya zəng edin." : "";
  const state = message && (result === "ok" && !missing && !errors.consent ? "ok" : "err");

  return (
    <form className="form" onSubmit={submit} noValidate>
      <h2>{tr(title)}</h2>
      {sub && <p className="sub">{tr(sub)}</p>}
      <div className="frow">
        <label>{tr("Adınız *")}<input {...register("parentName")} autoComplete="name" aria-required aria-invalid={!!errors.parentName} aria-describedby={`${id}-msg`} /></label>
        <label>{tr("Telefon *")}<input {...register("phone")} type="tel" placeholder="+994" autoComplete="tel" aria-required aria-invalid={!!errors.phone} aria-describedby={`${id}-msg`} /></label>
      </div>
      <div className="frow">
        {!hidden.includes("childAge") && <label>{tr("Uşağın yaşı")}<input {...register("childAge")} inputMode="numeric" placeholder={tr("məs. 4")} /></label>}
        {!hidden.includes("interest") && <label>{tr("Nə ilə maraqlanırsınız")}
          <span className="select">
            <select {...register("interest")}>
              <option value="">{tr("Seçin")}</option>
              {INTERESTS.map((i) => <option key={i} value={i}>{tr(i)}</option>)}
            </select>
            <Icon name="caret-down" />
          </span>
        </label>}
      </div>
      {!hidden.includes("message") && <label>{tr("Mesaj")}<textarea {...register("message")} rows={4} /></label>}
      <div className="trap" aria-hidden="true"><input {...register("website")} tabIndex={-1} autoComplete="off" /></div>
      <label className="tick"><input type="checkbox" {...register("consent")} aria-invalid={!!errors.consent} /><span>{tr("Məlumatlarımın müraciətə cavab üçün istifadəsinə razıyam.")}</span></label>
      <p id={`${id}-msg`} className={`form-msg ${state}`} role="status">{message && tr(message)}</p>
      <button className="btn btn-main" type="submit" disabled={isSubmitting}>{tr(isSubmitting ? "Göndərilir…" : "Göndər")}</button>
    </form>
  );
}

export function ContactInfo() {
  const { tr } = useLang();
  const { contact } = useSite().cms;
  return (
    <ul className="info">
      {contact.tel && <li><Icon name="phone" /><p><b>{tr("Telefon")}</b><a href={contact.tel}>{contact.phone}</a></p></li>}
      {contact.whatsapp && <li><Icon name="whatsapp-logo" /><p><b>WhatsApp</b><a href={contact.whatsapp}>{tr("Yazın")}</a></p></li>}
      {contact.email && <li><Icon name="envelope-simple" /><p><b>{tr("E-poçt")}</b><a href={`mailto:${contact.email}`}>{contact.email}</a></p></li>}
      {contact.address && <li><Icon name="map-pin" /><p><b>{tr("Ünvan")}</b>{tr(contact.address)}</p></li>}
      <li><Icon name="clock" /><p><b>{tr("İş saatları")}</b>{tr(contact.hours)}</p></li>
    </ul>
  );
}

export function ContactBlock({ interest, source, tone = "white" }: { interest?: string; source: string; tone?: "white" | "lilac" }) {
  return (
    <Section tone={tone}>
      <div className="contact">
        <ApplicationForm title="Uşağınız haqqında danışaq" sub="Formu doldurun, mütəxəssisimiz sizinlə əlaqə saxlasın." interest={interest} source={source} />
        <ContactInfo />
      </div>
    </Section>
  );
}

export function FindUs() {
  const { tr } = useLang();
  const { contact } = useSite().cms;
  if (!contact.map && !contact.address) return null;
  return (
    <Section>
      <div className="findus">
        {contact.map && <iframe src={contact.map} title={tr("Bizi tapın")} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />}
        <div>
          <p className="eyebrow">{tr("Bizi tapın")}</p>
          <h2>inclo School</h2>
          <ContactInfo />
          {contact.address && (
            <div className="actions">
              <a className="btn btn-line" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(contact.address)}`}><Icon name="map-pin" />{tr("Yol tarifi")}</a>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
