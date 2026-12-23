"use server";

import { randomInt } from "node:crypto";
import { headers } from "next/headers";
import { ADMIN_URL, getCms } from "@/lib/cms";
import { applicationSchema, donationOptions, donationSchema, donationTotal } from "@/lib/forms";

async function send(route: string, body: object): Promise<boolean> {
  const visitor = (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim();
  try {
    const res = await fetch(`${ADMIN_URL}/api/inclo/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(visitor && { "X-Forwarded-For": visitor }) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    return res.ok && ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

export async function sendApplication(input: unknown): Promise<{ ok: boolean }> {
  const parsed = applicationSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { website, consent: _consent, ...application } = parsed.data;
  if (website) return { ok: true };
  return { ok: await send("applications", application) };
}

const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const paymentCode = () => `INC-${Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("")}`;

export async function sendDonation(input: unknown): Promise<{ ok: true; code: string } | { ok: false }> {
  const parsed = donationSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const d = parsed.data;
  const code = paymentCode();
  if (d.website) return { ok: true, code };
  const options = donationOptions((await getCms()).donations);
  const option = options.find((o) => o.id === d.optionId);
  if (!option) return { ok: false };
  const message = [
    `Kod: ${code}`,
    `Təyinat: ${option.title}${option.kind === "qty" ? ` × ${d.qty}` : ""}`,
    d.anonymous && "Adı göstərilməsin",
    !d.report && "E-poçt göndərilməsinə razılıq yoxdur",
    d.note && `Qeyd: ${d.note}`,
  ].filter(Boolean).join("\n");
  const ok = await send("donations", { tierId: d.optionId, amount: donationTotal(d, options), name: d.name, email: d.email, phone: d.phone, message, lang: d.lang });
  return ok ? { ok, code } : { ok: false };
}
