"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Cutout } from "@/components/Cutout";
import { Icon } from "@/components/Icon";
import type { IconName } from "@/icons/names";
import { Editor } from "./Editor";
import { Field } from "./fields";
import { Inbox } from "./Inbox";
import { Lists } from "./Lists";
import { Posts } from "./Posts";
import { Account, Admins, Contact, FirstAdmin, Mail, PasswordForm, Seo } from "./Settings";
import { api, StoreCtx, type Content, type Store } from "./store";
import { Texts } from "./Texts";

const SECTIONS: [string, string, IconName][] = [
  ["inbox", "Müraciətlər", "bell-ringing"], ["editor", "Saytı redaktə et", "pencil-simple"], ["posts", "Yazılar", "newspaper"], ["lists", "Siyahılar", "list-bullets"],
  ["texts", "Mətnlər və tərcümə", "translate"], ["contact", "Əlaqə və logo", "map-pin"], ["seo", "Google-da görünüş", "globe-hemisphere-east"], ["mail", "E-poçt (SMTP)", "envelope-simple"], ["admins", "Adminlər", "users-three"], ["account", "Hesab və ehtiyat", "gear"],
];
type State = "wait" | "setup" | "login" | "password" | "in";

export function Panel() {
  const [state, setState] = useState<State>("wait");
  const [data, setData] = useState<{ content: Content; base: string | null } | null>(null);
  const [section, setSection] = useState("inbox");
  const [menu, setMenu] = useState(false);
  const [fresh, setFresh] = useState(0);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);

  const notify = useCallback((text: string, bad?: boolean) => setToast({ text, bad }), []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.bad ? 8000 : 3500); return () => clearTimeout(t); }, [toast]);

  const enter = useCallback(async () => {
    try {
      if ((await api<{ needed: boolean }>("panel/setup")).needed) return setState("setup");
      const me = await api<{ mustChange: boolean }>("panel/me");
      if (me.mustChange) return setState("password");
      const r = await api<{ content: Content; updatedAt: string | null }>("inclo/content");
      setData({ content: r.content, base: r.updatedAt });
      setState("in");
    } catch { setState("login"); }
  }, []);
  useEffect(() => {
    enter();
    const out = () => setState("login");
    window.addEventListener("panel-login", out);
    return () => window.removeEventListener("panel-login", out);
  }, [enter]);

  const go = useCallback((id: string) => { setSection(id); setMenu(false); window.scrollTo(0, 0); }, []);
  const save = useCallback<Store["save"]>(async (content, note = "Yadda saxlandı, saytda görünür") => {
    try {
      const r = await api<{ content: Content; updatedAt: string }>("inclo/content", "PUT", { content, base: data!.base });
      setData({ content: r.content, base: r.updatedAt });
      notify(note);
      return true;
    } catch (e) { notify((e as Error).message, true); return false; }
  }, [data, notify]);
  const store = useMemo<Store | null>(() => data && { content: data.content, save, notify, go }, [data, save, notify, go]);

  if (state === "wait") return <main className="pn-gate" aria-busy="true" />;
  if (state !== "in" || !store) return (
    <main className="pn-gate">
      <div className="pn-card">
        <Cutout name="hello" sizes="260px" preload />
        {state === "setup" ? <FirstAdmin onDone={enter} /> : state === "password" ? <><h1>Yeni şifrə təyin edin</h1><p>Hazırkı şifrə asan tapılır. Panel yeni şifrədən sonra açılacaq.</p><PasswordForm first onDone={enter} /></> : <Login onDone={enter} />}
      </div>
    </main>
  );
  return (
    <StoreCtx value={store}>
      <div className={menu ? "pn menu-open" : "pn"}>
        <header className="pn-bar"><b>{SECTIONS.find(([id]) => id === section)![1]}</b><button type="button" aria-expanded={menu} aria-controls="pn-nav" onClick={() => setMenu(!menu)}><Icon name={menu ? "x" : "list"} /><span className="vh">Menyu</span></button></header>
        <nav id="pn-nav" className="pn-nav" aria-label="Panel">
          <p className="pn-logo"><i className="brand-i" aria-hidden="true" />nclo School</p>
          {SECTIONS.map(([id, name, icon]) => <button key={id} type="button" aria-current={id === section ? "page" : undefined} onClick={() => go(id)}><Icon name={icon} />{name}{id === "inbox" && fresh > 0 && <em>{fresh}</em>}</button>)}
          <div><a href="/" target="_blank" rel="noopener"><Icon name="eye" />Saytı aç</a><button type="button" onClick={() => { api("panel/logout", "POST").catch(() => {}); setState("login"); }}><Icon name="sign-out" />Çıxış</button></div>
        </nav>
        <main className={section === "editor" ? "pn-main wide" : "pn-main"}>
          {section === "inbox" && <Inbox onCount={setFresh} />}
          {section === "editor" && <Editor />}
          {section === "posts" && <Posts />}
          {section === "lists" && <Lists />}
          {section === "texts" && <Texts />}
          {section === "contact" && <Contact key={data!.base} />}
          {section === "seo" && <Seo />}
          {section === "mail" && <Mail />}
          {section === "admins" && <Admins />}
          {section === "account" && <Account onRestore={(content, base) => setData({ content, base })} />}
        </main>
        {toast && <p className={toast.bad ? "pn-toast bad" : "pn-toast"} role={toast.bad ? "alert" : "status"}><Icon name={toast.bad ? "warning" : "check"} />{toast.text}</p>}
      </div>
    </StoreCtx>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h1>İdarəetmə paneli</h1>
      <form className="pn-stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await api("panel/login", "POST", { username, password }); onDone(); } catch (x) { setError((x as Error).message); }
        setBusy(false);
      }}>
        <Field label="İstifadəçi adı və ya e-poçt" auto="username" value={username} onChange={setUsername} />
        <Field label="Şifrə" type="password" auto="current-password" value={password} onChange={setPassword} />
        <p className="form-msg err" role="alert">{error}</p>
        <button className="btn btn-main" type="submit" disabled={busy}>{busy ? "Yoxlanır…" : "Daxil ol"}</button>
      </form>
    </>
  );
}
