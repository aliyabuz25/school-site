"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { FAQS, GALLERY, LEADERS, METHODS, ROLES, ROOMS, SERVICES } from "@/lib/content";
import { Box, Field, Picture, Remove, SaveBar, Tabs, Title, Tri } from "./fields";
import { textOf, useStore, withText, type Content, type Lang3, type Row } from "./store";

type Kind = "text" | "tri" | "long" | "image";
interface List { name: string; add: string; text: string; fields: Record<string, [label: string, kind: Kind]>; start: Row[] }

const LISTS: Record<string, List> = {
  team: { name: "Komanda", add: "Əməkdaş əlavə et", text: "Ana səhifədə ilk 8 nəfər görünür.", fields: { image: ["Foto", "image"], name: ["Ad, soyad", "text"], role: ["Vəzifə", "tri"] }, start: ROLES.map((role) => ({ role })) },
  leadership: { name: "Rəhbərlik", add: "Rəhbər əlavə et", text: "Ad yazılmayıbsa, saytda yalnız vəzifə görünür.", fields: { image: ["Foto", "image"], name: ["Ad, soyad", "text"], role: ["Vəzifə", "tri"], quote: ["Qısa sözü", "long"] }, start: LEADERS.map((role) => ({ role })) },
  reviews: { name: "Rəylər", add: "Rəy əlavə et", text: "Yalnız valideynin razılığı ilə yazılmış real rəyləri əlavə edin.", fields: { author: ["Valideynin adı", "text"], text: ["Rəy", "long"] }, start: [] },
  faqs: { name: "Suallar", add: "Sual əlavə et", text: "Tez-tez verilən suallar.", fields: { q: ["Sual", "tri"], a: ["Cavab", "long"] }, start: FAQS.map(([q, a]) => ({ q, a })) },
  rooms: { name: "Otaqlar", add: "Otaq əlavə et", text: "“Məkanımız” səhifəsi.", fields: { image: ["Foto", "image"], title: ["Otaq", "tri"], description: ["Təsvir", "long"] }, start: ROOMS.map(([title, description]) => ({ title, description })) },
  gallery: { name: "Qalereya", add: "Şəkil əlavə et", text: "İlk 4 şəkil ana səhifədə də görünür.", fields: { image: ["Foto", "image"], caption: ["Şəklin adı", "tri"] }, start: GALLERY.map((caption) => ({ caption })) },
};
type Cell = string | { key: string; shown: Lang3; value: Lang3 };
type Item = { id: number; cells: Record<string, Cell> };
let nextId = 1;

function open(c: Content, id: string): Item[] {
  const saved = c[id] as Row[] | undefined;
  return (saved?.length ? saved : LISTS[id].start).map((row) => item(c, id, row));
}
function item(c: Content, id: string, row: Row): Item {
  const cells = Object.fromEntries(Object.entries(LISTS[id].fields).map(([f, [, kind]]) => {
    const v = String(row[f] ?? "");
    if (kind === "text" || kind === "image") return [f, v];
    const shown = v ? textOf(c, v) : { az: "", ru: "", en: "" };
    return [f, { key: v, shown, value: shown }];
  }));
  return { id: nextId++, cells };
}

function close(c: Content, id: string, items: Item[]): Content {
  let next = c;
  const rows = items.map(({ cells }) => Object.fromEntries(Object.entries(cells).map(([f, cell]) => {
    if (typeof cell === "string") return [f, cell.trim()];
    const az = cell.value.az.trim();
    const key = az === cell.shown.az ? cell.key : az;
    if (key && cell.value !== cell.shown) next = withText(next, key, { ...cell.value, az });
    return [f, key];
  }))).filter((r) => Object.values(r).some(Boolean));
  return { ...next, [id]: rows };
}

export function Lists() {
  const [tab, setTab] = useState("team");
  return (
    <>
      <Title text="Sıranı oxlarla dəyişin, lazım olmayanı silin.">Siyahılar</Title>
      <Tabs items={[...Object.entries(LISTS).map(([id, l]) => [id, l.name] as const), ["services", "Xidmətlər"] as const]} value={tab} onChange={setTab} />
      {tab === "services" ? <ServiceTexts /> : <ListEditor key={tab} id={tab} />}
    </>
  );
}

function ListEditor({ id }: { id: string }) {
  const { content, save } = useStore();
  const list = LISTS[id];
  const [items, setItems] = useState(() => open(content, id));
  const [dirty, setDirty] = useState(false);
  const change = (next: Item[]) => { setItems(next); setDirty(true); };
  const set = (n: number, f: string, v: Cell) => change(items.map((it, i) => (i === n ? { ...it, cells: { ...it.cells, [f]: v } } : it)));
  const move = (n: number, by: number) => { const next = [...items]; [next[n], next[n + by]] = [next[n + by], next[n]]; change(next); };
  return (
    <>
      <p className="pn-note">{list.text}</p>
      <ol className="pn-items">
        {items.map((it, n) => (
          <li key={it.id} className="pn-box">
            <div className="pn-item-top"><b>{n + 1}</b>
              <button type="button" className="pn-ico" aria-label="Yuxarı" disabled={!n} onClick={() => move(n, -1)}><Icon name="arrow-up" /></button>
              <button type="button" className="pn-ico" aria-label="Aşağı" disabled={n === items.length - 1} onClick={() => move(n, 1)}><Icon name="arrow-down" /></button>
              <Remove onYes={() => change(items.filter((x) => x !== it))} />
            </div>
            {Object.entries(list.fields).map(([f, [label, kind]]) => {
              const cell = it.cells[f];
              if (typeof cell !== "string") return <Tri key={f} label={label} long={kind === "long"} value={cell.value} onChange={(value) => set(n, f, { ...cell, value })} />;
              return kind === "image" ? <Picture key={f} label={label} value={cell} onChange={(v) => set(n, f, v)} /> : <Field key={f} label={label} value={cell} onChange={(v) => set(n, f, v)} />;
            })}
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-line" onClick={() => change([...items, item(content, id, {})])}><Icon name="plus" />{list.add}</button>
      <SaveBar dirty={dirty} onCancel={() => { setItems(open(content, id)); setDirty(false); }} onSave={async () => { if (await save(close(content, id, items))) setDirty(false); }} />
    </>
  );
}

function ServiceTexts() {
  const { content, save } = useStore();
  const [id, setId] = useState<string>(SERVICES[0].id);
  const start = useMemo(() => content.svcInfo ?? {}, [content]);
  const [info, setInfo] = useState(start);
  const own = info[id] ?? {};
  return (
    <Box title="Xidmət səhifəsinə əlavə məlumat" text="Yazdığınız mətn həmin səhifədə “Ətraflı məlumat” bölməsi kimi çıxır. Başlıq, qısa mətn və şəkilləri “Saytı redaktə et” bölməsində dəyişin.">
      <label className="pn-field"><b>Səhifə</b><select value={id} onChange={(e) => setId(e.target.value)}>{[...SERVICES, ...METHODS].map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
      <Tri key={id} label="Ətraflı məlumat" long value={{ az: own.body ?? "", ru: own.body_ru ?? "", en: own.body_en ?? "" }} onChange={(v) => setInfo({ ...info, [id]: { ...own, body: v.az, body_ru: v.ru, body_en: v.en } })} />
      <SaveBar dirty={info !== start} onCancel={() => setInfo(start)} onSave={() => save({ ...content, svcInfo: info })} />
    </Box>
  );
}
