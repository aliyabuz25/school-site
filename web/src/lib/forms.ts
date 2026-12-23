import { z } from "zod";
import options from "@/content/donations.json";

const phone = z.string().trim().max(40).refine((v) => v.replace(/\D/g, "").length >= 7);
const lang = z.enum(["az", "ru", "en"]);
const website = z.string().max(200).optional();

export const applicationSchema = z.object({
  parentName: z.string().trim().min(1).max(120),
  phone,
  childAge: z.string().trim().max(20),
  interest: z.string().max(120),
  message: z.string().trim().max(2000),
  consent: z.literal(true),
  source: z.string().max(60),
  lang,
  website,
});
export type Application = z.input<typeof applicationSchema>;

export interface DonationOption { id: string; kind: string; amount: number; title: string; desc: string; featured?: boolean; qtys?: number[]; unit?: string }
export const DONATION_OPTIONS: DonationOption[] = options;

export const donationSchema = z.object({
  optionId: z.enum(DONATION_OPTIONS.map((o) => o.id)),
  qty: z.number().int().min(1).max(100),
  amount: z.number().min(1).max(100_000),
  name: z.string().trim().max(120),
  email: z.email().max(120),
  phone: z.union([z.literal(""), phone]),
  note: z.string().trim().max(700),
  anonymous: z.boolean(),
  report: z.boolean(),
  lang,
  website,
});
export type Donation = z.input<typeof donationSchema>;

type OwnOptions = Record<string, { amount?: number; hidden?: boolean }>;
export const donationOptions = (own: OwnOptions = {}) =>
  DONATION_OPTIONS.filter((o) => !own[o.id]?.hidden).map((o) => ({ ...o, amount: own[o.id]?.amount || o.amount }));

export function donationTotal({ optionId, qty, amount }: Pick<Donation, "optionId" | "qty" | "amount">, options: DonationOption[]): number {
  const o = options.find((x) => x.id === optionId)!;
  return o.kind === "qty" ? o.amount * qty : o.kind === "fixed" ? o.amount : amount;
}
