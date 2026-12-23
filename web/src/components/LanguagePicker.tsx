"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { useLang, type Lang } from "@/i18n/LangProvider";
import { Cutout, type CutoutName } from "./Cutout";
import { Icon } from "./Icon";

const NAMES: Record<Lang, string> = { az: "Azərbaycan dili", ru: "Русский", en: "English" };

export function LanguagePicker() {
  const { lang, setLang, tr } = useLang();
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="lang-btn" aria-label={`${tr("Dil")}: ${NAMES[lang]}`}>
        <Cutout name={`flag-${lang}` as CutoutName} sizes="36px" preload /><span>{lang.toUpperCase()}</span><Icon name="caret-down" className="lang-caret" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="lang-menu" align="end" sideOffset={8} collisionPadding={12}>
          <Menu.RadioGroup value={lang} onValueChange={(l) => setLang(l as Lang)}>
            {(Object.keys(NAMES) as Lang[]).map((l) => (
              <Menu.RadioItem key={l} value={l} lang={l} className="lang-item">
                <Cutout name={`flag-${l}` as CutoutName} sizes="52px" />
                {NAMES[l]}
                <Menu.ItemIndicator className="lang-check"><Icon name="check" /></Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
