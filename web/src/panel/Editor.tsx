"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { METHODS, PAGE_META, SERVICES } from "@/lib/content";
import { SLOTS, type SlotName } from "@/lib/slots";
import { Picture, Tabs, Tri } from "./fields";
import { textOf, useStore, withText, type Lang3 } from "./store";

const PAGES = [["/", "Ana səhifə"], ...Object.entries(PAGE_META).map(([p, m]) => [`/${p}`, m.title]), ...[...SERVICES, ...METHODS].map((s) => [`/${s.slug}`, s.title])];
const GROUP = "h1,h2,h3,p,a,button,li,label,dt,dd,summary,figcaption,small";
const MARK = `@media(hover:hover){[data-slot]:hover,[data-art]:hover{outline:4px solid #ffc043;outline-offset:-4px}:is(${GROUP}):hover{outline:3px dashed #7b2ff7;outline-offset:3px;border-radius:6px}}*{cursor:pointer!important}`;
type Picked = { texts: { key: string; value: Lang3 }[]; picture?: string; note?: string };

export function Editor() {
  const { content, save } = useStore();
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState("/");
  const [mode, setMode] = useState<"edit" | "walk">("edit");
  const [size, setSize] = useState<"wide" | "phone">("wide");
  const [lang, setLang] = useState<keyof Lang3>("az");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef({ content, mode });
  latest.current = { content, mode };
  const scroll = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width, h: e.contentRect.height }));
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, []);
  const scale = size === "wide" && room.w ? Math.min(1, room.w / 1320) : 1;
  const fit = size === "wide" && room.w ? { width: room.w / scale, height: room.h / scale, transform: `scale(${scale})` } : undefined;

  useEffect(() => { localStorage.setItem("inclo_lang", lang); frame.current?.contentWindow?.location.reload(); }, [lang]);
  useEffect(() => () => localStorage.setItem("inclo_lang", "az"), []);

  function ready() {
    const win = frame.current!.contentWindow! as Window & { incloTexts?: Map<string, string> };
    const doc = win.document;
    const style = doc.head.appendChild(Object.assign(doc.createElement("style"), { textContent: MARK }));
    style.media = latest.current.mode === "edit" ? "all" : "not all";
    style.id = "panel-mark";
    if (scroll.current) setTimeout(() => win.scrollTo({ top: scroll.current, behavior: "instant" }), 350);
    const stop = (e: Event) => { if (latest.current.mode === "edit") { e.preventDefault(); e.stopImmediatePropagation(); } };
    win.addEventListener("pointerdown", stop, true);
    win.addEventListener("click", (e) => {
      if (latest.current.mode !== "edit") return;
      stop(e);
      const under = doc.elementsFromPoint(e.clientX, e.clientY) as HTMLElement[];
      const target = e.target as HTMLElement;
      const keys = new Set<string>();
      const walk = doc.createTreeWalker(target.closest(GROUP) ?? target, NodeFilter.SHOW_TEXT);
      while (walk.nextNode() && keys.size < 6) {
        const text = walk.currentNode.textContent!.trim();
        const key = text && (win.incloTexts?.get(text) ?? [...(win.incloTexts ?? [])].filter(([t]) => t.length > 3 && text.includes(t)).map(([, k]) => k));
        for (const k of [key || []].flat()) if (keys.size < 6) keys.add(k);
      }
      const whole = target.closest<HTMLElement>("h1,h2")?.textContent?.replace(/\s+/g, " ") ?? "";
      if (!keys.size && whole) for (const [t, k] of win.incloTexts ?? []) if (t.length > 3 && whole.includes(t)) keys.add(k);
      const hint = win.incloTexts?.get(target.getAttribute("placeholder") ?? "");
      if (hint) keys.add(hint);
      const art = under.find((x) => x.dataset?.slot || x.dataset?.art);
      const listed = art?.dataset.own !== undefined;
      setPicked({
        texts: [...keys].map((key) => ({ key, value: textOf(latest.current.content, key) })),
        picture: art && !listed ? art.dataset.slot || art.dataset.art : undefined,
        note: listed ? "Bu şəkil “Siyahılar” və ya “Yazılar” bölməsində dəyişdirilir." : !keys.size && !art ? "Burada dəyişən mətn yoxdur. Telefon, ünvan və iş saatları “Əlaqə və logo”, xəbərlər “Yazılar” bölməsindədir." : undefined,
      });
    }, true);
  }

  useEffect(() => {
    const style = frame.current?.contentDocument?.getElementById("panel-mark") as HTMLStyleElement | null;
    if (style) style.media = mode === "edit" ? "all" : "not all";
  }, [mode]);

  async function store(next: typeof content) {
    setBusy(true);
    const ok = await save(next, "Saytda yeniləndi");
    setBusy(false);
    if (!ok) return;
    scroll.current = frame.current!.contentWindow!.scrollY;
    frame.current!.contentWindow!.location.reload();
    setPicked(null);
  }

  const name = picked?.picture;
  const images = content.images ?? {};
  return (
    <div className="pn-editor">
      <div className="pn-tools">
        <label className="pn-pick"><span>Səhifə</span><select value={page} onChange={(e) => { scroll.current = 0; setPicked(null); setPage(e.target.value); }}>{PAGES.map(([p, t]) => <option key={p} value={p}>{t}</option>)}</select></label>
        <Tabs items={[["edit", "Dəyiş"], ["walk", "Saytda gəz"]]} value={mode} onChange={setMode} />
        <Tabs items={[["wide", "Kompüter"], ["phone", "Telefon"]]} value={size} onChange={setSize} />
        <Tabs items={[["az", "AZ"], ["ru", "RU"], ["en", "EN"]]} value={lang} onChange={setLang} />
      </div>
      <div className={`pn-stage ${size}`}>
        <div ref={stage} className="pn-view"><iframe ref={frame} name="inclo-edit" src={page} style={fit} title="Saytın önizləməsi" onLoad={ready} /></div>
        <aside className={picked ? "pn-drawer on" : "pn-drawer"} aria-label="Seçilən hissə">
          {picked ? (
            <>
              <button type="button" className="pn-x" aria-label="Bağla" onClick={() => setPicked(null)}><Icon name="x" /></button>
              <h2>{picked.texts.length ? "Mətni dəyişin" : name ? "Şəkli dəyişin" : "Seçilən hissə"}</h2>
              {picked.note && <p className="pn-note">{picked.note}</p>}
              {picked.texts.map((t, i) => <Tri key={t.key} long={t.key.length > 60} value={t.value} onChange={(value) => setPicked({ ...picked, texts: picked.texts.map((x, n) => (n === i ? { ...x, value } : x)) })} />)}
              {picked.texts.length > 0 && <><button type="button" className="btn btn-main" disabled={busy} onClick={() => store(picked.texts.reduce((c, t) => withText(c, t.key, t.value), content))}>{busy ? "Saxlanır…" : "Yadda saxla"}</button><p className="pn-note">Eyni mətn saytın başqa yerində də varsa, orada da dəyişəcək. Boş saxlasanız, əvvəlki mətn qayıdır.</p></>}
              {name && (
                <div className="pn-photo">
                  {picked.texts.length > 0 && <h3>Bu yerdəki şəkil</h3>}
                  {name in SLOTS && <p className="pn-note">{SLOTS[name as SlotName].subject}. Ən yaxşı ölçü: {SLOTS[name as SlotName].size.join(" × ")} px</p>}
                  <Picture value={images[name]} empty="İndi saytın öz şəklidir" onChange={(url) => { const next = { ...images }; if (url) next[name] = url; else delete next[name]; store({ ...content, images: next }); }} />
                  {images[name] && <p className="pn-note">“Sil” desəniz, əvvəlki illüstrasiya qayıdır.</p>}
                </div>
              )}
            </>
          ) : <div className="pn-hint"><Icon name="cursor-click" /><h2>Dəyişmək istədiyiniz yerə klikləyin</h2><p>Mətni və ya şəkli seçin, burada üç dildə düzəldin. Başqa səhifəyə keçmək üçün yuxarıdan seçin.</p></div>}
        </aside>
      </div>
    </div>
  );
}
