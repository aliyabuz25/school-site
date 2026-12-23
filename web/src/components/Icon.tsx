import { ICONS, type IconName } from "@/icons/names";

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  const [fill, char] = ICONS[name];
  return <i aria-hidden="true" className={`ic ${fill ? "ic-fill" : "ic-bold"} ${className}`}>{char}</i>;
}
