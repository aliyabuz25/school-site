"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { EXTRA } from "@/i18n/extra";
import used from "@/i18n/used.json";
import { SaveBar, Tabs, Title, Tri } from "./fields";
import { textOf, useStore, withText, type Lang3 } from "./store";

const PAGE = 30;
const KEYS = [...new Set([...used, ...Object.keys(EXTRA)])];

export function Texts() {
  const { content, save } = useStore();
  const [find, setFind] = useState("");
  const [only, setOnly] = useState<"all" | "missing" | "changed">("all");
  const [shown, setShown] = useState(PAGE);
  const [edits, setEdits] = useState<Record<string, Lang3>>({});
  const rows = useMemo(() => {
    const own = Object.values(content.strings ?? {}).flatMap((m) => Object.keys(m ?? {}));
    const q = find.trim().toLocaleLowerCase("az");
    return [...new Set([...own, ...KEYS])].map((key) => ({ key, value: textOf(content, key) }))
      .filter(({ key, value }) => (only === "all" || (only === "missing" ? !value.ru || !value.en : own.includes(key))) && (!q || `${value.az}\n${value.ru}\n${value.en}`.toLocaleLowerCase("az").includes(q)));
  }, [content, find, only]);
  return (
    <>
      <Title text="Saytdakı bütün mətnlər, düymələr və xəbərdarlıqlar. Yerini görərək dəyişmək istəyirsinizsə, “Saytı redaktə et” daha rahatdır.">Mətnlər və tərcümə</Title>
      <div className="pn-tools">
        <label className="pn-search"><Icon name="magnifying-glass" /><input value={find} onChange={(e) => { setFind(e.target.value); setShown(PAGE); }} placeholder="Üç dildən birində axtarın" /></label>
        <Tabs items={[["all", "Hamısı"], ["missing", "Tərcüməsi yoxdur"], ["changed", "Dəyişdirilib"]]} value={only} onChange={(v) => { setOnly(v); setShown(PAGE); }} />
      </div>
      <p className="pn-note" role="status">{rows.length} mətn</p>
      <ul className="pn-items tight">{rows.slice(0, shown).map(({ key, value }) => <li key={key} className="pn-box"><Tri value={edits[key] ?? value} onChange={(v) => setEdits({ ...edits, [key]: v })} /></li>)}</ul>
      {rows.length > shown && <button type="button" className="btn btn-line" onClick={() => setShown(shown + PAGE)}>Daha çox göstər</button>}
      <SaveBar dirty={Object.keys(edits).length > 0} onCancel={() => setEdits({})} onSave={async () => { if (await save(Object.entries(edits).reduce((c, [k, v]) => withText(c, k, v), content))) setEdits({}); }} />
    </>
  );
}
