import "server-only";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { SLOTS, type PhotoFiles, type SlotName } from "./slots";

const ROOT = "images/home";

async function scan(folder: string, found: PhotoFiles) {
  const names = await readdir(path.join(process.cwd(), "public", folder)).catch(() => [] as string[]);
  for (const file of names) {
    const { name, ext } = path.parse(file);
    if (/^\.(jpe?g|png|webp|avif)$/i.test(ext) && name in SLOTS) found[name as SlotName] = `/${folder}/${file}`;
  }
  return found;
}

export async function readPhotoFiles(): Promise<{ files: PhotoFiles; real: PhotoFiles }> {
  const real = await scan(ROOT, {});
  const files = { ...(await scan("images/scenes", {})), ...real };
  return { files, real };
}
