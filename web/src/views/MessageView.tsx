"use client";

import Link from "next/link";
import { Page } from "@/components/Page";
import { Cutout } from "@/components/Cutout";
import { useLang } from "@/i18n/LangProvider";

export function MessageView({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
  const { tr } = useLang();
  return (
    <Page>
      <section className="wrap message">
        <Cutout name="kid4" sizes="320px" />
        <div>
          <h1 className="display">{tr(title)}</h1>
          <p className="lead">{tr(text)}</p>
          <div className="actions">
            {retry && <button type="button" className="btn btn-main" onClick={retry}>{tr("Yenidən cəhd et")}</button>}
            <Link className={retry ? "btn btn-line" : "btn btn-main"} href="/">{tr("Ana səhifə")}</Link>
          </div>
        </div>
      </section>
    </Page>
  );
}
