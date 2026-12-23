import site from "@/content/site.json";
import type { IconName } from "@/icons/names";
import type { SlotName } from "./slots";

export type Pair = [title: string, text: string];
const pairs = (list: string[][]) => list as Pair[];

interface Topic {
  id: SlotName;
  slug: string;
  title: string;
  metaTitle?: string;
  color: string;
  intro: string;
  who: string[];
  faq: Pair[];
}
export interface Service extends Topic { tag: string; focus: string; text: string; builds: string[]; buildsTitle: string; methods: SlotName[] }
export interface Method extends Topic { text: string; principles: string[]; principlesTitle: string; steps: Pair[]; used: SlotName[] }

const PAGES: Record<string, { slug: string; metaTitle?: string }> = {
  aba: { slug: "aba-terapiya", metaTitle: "ABA terapiyası" },
  nitq: { slug: "nitq-terapiyasi" },
  erqo: { slug: "erqoterapiya" },
  sensor: { slug: "sensor-inteqrasiya", metaTitle: "Sensor inteqrasiya" },
  psixo: { slug: "psixoloji-destek", metaTitle: "Uşaq psixoloqu" },
  qrup: { slug: "qrup-terapiyasi", metaTitle: "Qrup dərsləri" },
  mekteb: { slug: "mektebe-hazirliq" },
  diaq: { slug: "diaqnostika", metaTitle: "İlkin qiymətləndirmə" },
  vbmapp: { slug: "vb-mapp" },
  floortime: { slug: "dir-floortime" },
};

export const SERVICES: Service[] = site.services.map(({ id, short, ...s }) => ({
  ...s, ...PAGES[id], id: `x-${id}` as SlotName, text: short, faq: pairs(s.faq), methods: s.methods.map((m) => `m-${m}` as SlotName),
}));
export const METHODS: Method[] = site.methods.map(({ id, sub, ...m }) => ({
  ...m, ...PAGES[id], id: `m-${id}` as SlotName, text: sub, faq: pairs(m.faq), steps: pairs(m.steps), used: m.used.map((s) => `x-${s}` as SlotName),
})).sort((a) => (a.id === "m-vbmapp" ? -1 : 1));

const LINKED = new Map<string, Service | Method>([...SERVICES, ...METHODS].map((s) => [s.id, s]));
export const topic = (id: SlotName) => LINKED.get(id)!;
export const serviceBySlug = (slug: string) => SERVICES.find((s) => s.slug === slug);
export const methodBySlug = (slug: string) => METHODS.find((m) => m.slug === slug);

export const STEPS = pairs(site.steps);
export const SESSION = pairs(site.session);
export const TIPS = pairs(site.tips);
export const BENEFITS = pairs(site.benefits);
export const PLATFORM = pairs(site.platform);
export const DAY_NOTES = pairs(site.trust);
export const SAFETY = pairs(site.promises);
export const DAY = site.day as [time: string, title: string, text: string, seen: string][];
export const FEED = pairs(site.feed);
export const FAQS = pairs(site.faq);
export const EXTRA_FAQ = pairs(site.extraFaq);
export const LETTER = site.letter;
export const ROOMS = pairs(site.rooms);
export const GALLERY = site.galleryCaptions;
export const ROLES = site.roles;
export const DONATE = { steps: pairs(site.donate.steps), other: pairs(site.donate.other), faq: pairs(site.donate.faq) };

export const SLIDES = [
  { eyebrow: "Fərdi terapiya", title: "Hər uşağa öz yolu ilə:", accent: "fərdi terapiya planı", lead: "Terapiya uşağın yaşına deyil, indiki bacarıqlarına və ehtiyaclarına görə qurulur.", color: "#7b2ff7", detail: "#f5a623" },
  { eyebrow: "Peşəkar komanda", title: "Bir uşaq ətrafında", accent: "bir komanda", lead: "ABA terapevt, loqoped, erqoterapevt, psixoloq və müəllim eyni plan üzərində işləyir.", color: "#2f9be0", detail: "#f06292" },
  { eyebrow: "Hərtərəfli inkişaf proqramı", title: "Ünsiyyətdən", accent: "müstəqilliyə qədər", lead: "Tam gün proqramında terapiya, təhsil və gündəlik həyat bacarıqları bir yerdədir.", color: "#43a047", detail: "#7b2ff7" },
  { eyebrow: "Ailəyə dəstək", title: "Valideyn hər addımda", accent: "yanımızdadır", lead: "Uşağınızın gününü valideyn platformasından izləyir, nəticələri birlikdə müzakirə edirik.", color: "#f06292", detail: "#2f9be0" },
];

export const FACTS = [
  { value: "8", label: "terapiya istiqaməti" },
  { value: "1:1", label: "fərdi plan hər uşağa" },
  { value: "5", label: "gün həftədə, tam gün" },
  { value: "Hər gün", label: "valideynə hesabat" },
];

export const TRUST: Pair[] = [
  ["Bir mərkəzdə tam xidmət", "Səkkiz terapiya istiqaməti bir binada, bir komanda ilə."],
  ["Qiymətləndirmə alətləri", "Məqsədlər VB-MAPP kimi alətlərlə qoyulur və ölçülür."],
  ["Tibbi nəzarət", "Tibb işçisi gün boyu yanında, prosedurlar nəzarətdə."],
  ["Şəffaf platforma", "Valideyn uşağının gününü platformadan izləyir."],
];

export const PROMISE: Pair[] = [
  ["Fərdi terapiya", "Hər uşaq üçün qiymətləndirməyə əsaslanan fərdi plan və ölçülə bilən məqsədlər."],
  ["Peşəkar komanda", "Müxtəlif ixtisaslı mütəxəssislər bir uşağın planı üzərində birgə işləyir."],
  ["Hərtərəfli inkişaf proqramı", "Terapiya, təhsil, sosial və gündəlik həyat bacarıqları bir proqramda."],
  ["Ailə ilə əməkdaşlıq", "Valideyn platforması, müntəzəm görüşlər və evdə davam etdirmək üçün tapşırıqlar."],
];

export const NEEDS: { title: string; text: string; links: SlotName[] }[] = [
  { title: "Danışmır və ya gec danışır", text: "Nitqi anlama və ünsiyyət istəyindən başlayırıq.", links: ["x-nitq", "x-aba", "m-vbmapp"] },
  { title: "Davranış çətinlikləri", text: "Davranışın səbəbini öyrənir, yeni bacarıqla əvəz edirik.", links: ["x-aba", "x-psixo"] },
  { title: "Sensor həssaslıq", text: "Səsə, toxunuşa və hərəkətə uyğunlaşmanı oyunla öyrədirik.", links: ["x-sensor", "x-erqo", "m-floortime"] },
  { title: "Ünsiyyət və oyun", text: "Uşağın maraqları üzərindən emosional bağ və oyun qururuq.", links: ["x-qrup", "x-psixo", "m-floortime"] },
  { title: "Diqqət və məktəb", text: "Masa arxasında işləmək və sinif qaydalarına hazırlaşırıq.", links: ["x-mekteb", "x-psixo", "m-vbmapp"] },
];

export const LEADERS = ["Mərkəzin təsisçisi", "Klinik rəhbər"];

export const POST_TYPES: Record<string, string> = { event: "Tədbir", notice: "Elan", blog: "Bloq", parent: "Valideynlər üçün" };
export const PARENT_TOPICS = ["Diaqnozdan sonra", "Evdə", "Davranış", "Ünsiyyət", "Valideyn özü"];

export const ABOUT_LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: "/haqqimizda", label: "Biz kimik", icon: "heart" },
  { href: "/mekan", label: "Məkanımız", icon: "house" },
  { href: "/qalereya", label: "Qalereya", icon: "image" },
  { href: "/reyler", label: "Valideyn rəyləri", icon: "quotes" },
];

export const PAGE_META: Record<string, { title: string; description: string }> = {
  haqqimizda: { title: "Haqqımızda", description: "Biz kimik, komandamız və dəyərlərimiz." },
  mekan: { title: "Məkanımız", description: "Uşaq üçün qurulmuş təhlükəsiz terapiya və oyun otaqları." },
  qalereya: { title: "Qalereya", description: "Mərkəzimizdən fotolar." },
  reyler: { title: "Valideyn rəyləri", description: "Valideynlərin inclo School haqqında rəyləri." },
  proqramlar: { title: "Proqramlarımız", description: "Tam gün proqramı və günün rejimi." },
  xidmetler: { title: "Xidmətlərimiz", description: "ABA, nitq terapiyası, erqoterapiya, sensor inteqrasiya və digər xidmətlər." },
  metodlar: { title: "Metodlarımız", description: "DIR/Floortime, VB-MAPP və sübuta əsaslanan yanaşmalar." },
  valideynler: { title: "Valideynlər üçün", description: "Valideyn platforması, təhlükəsizlik və faydalı materiallar." },
  elanlar: { title: "Elanlar və bloq", description: "Tədbirlər, elanlar və mütəxəssis yazıları." },
  elaqe: { title: "Əlaqə", description: "Bizimlə əlaqə saxlayın və qiymətləndirməyə yazılın." },
  destek: { title: "Dəstək ol", description: "Uşaqların inkişafına dəstək olun." },
};
