import { revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { ADMIN_URL } from "@/lib/cms";

const COOKIE = "inclo_panel";
const ALLOWED = [
  /^panel\/(me|logout|password|smtp|smtp\/test|history|history\/\d+|backup|backup\/(restore|undo)|admins|admins\/[\w-]+(\/password)?)$/,
  /^inclo\/(content|upload|admin\/posts|applications|donations)$/,
  /^inclo\/(admin\/posts|applications|donations)\/[\w-]+$/,
];

const fail = (status: number, error: string) => Response.json({ success: false, error }, { status });

function sameOrigin(req: NextRequest) {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = req.headers.get("origin");
  return Boolean(origin && URL.canParse(origin) && new URL(origin).host === req.headers.get("host"));
}

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  const setup = path === "panel/setup";
  const login = (setup || path === "panel/login") && req.method === "POST";
  if (!login && !setup && !ALLOWED.some((r) => r.test(path))) return fail(404, "Tapılmadı");
  const read = req.method === "GET";
  if (!read && !sameOrigin(req)) return fail(403, "İcazə yoxdur");

  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!login && !setup && !token) return fail(401, "Yenidən daxil olun.");
  const visitor = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  const type = req.headers.get("content-type");

  let res: Response;
  try {
    res = await fetch(`${ADMIN_URL}/api/${path}`, {
      method: req.method,
      headers: { ...(token && { Authorization: `Panel ${token}` }), ...(type && { "Content-Type": type }), "X-Forwarded-For": visitor || "unknown" },
      body: read ? undefined : await req.arrayBuffer(),
      cache: "no-store",
      signal: AbortSignal.timeout(path.startsWith("panel/backup") ? 240_000 : 40_000),
    });
  } catch {
    return fail(502, "Admin server cavab vermir. Bir az sonra yenidən yoxlayın.");
  }

  const cookie = { httpOnly: true, sameSite: "strict", path: "/sys-admin", secure: (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https") } as const;
  if (login && res.ok) {
    const { token: fresh, ...rest } = (await res.json()) as { token: string };
    jar.set(COOKIE, fresh, { ...cookie, maxAge: 12 * 3600 });
    if (setup) revalidateTag("cms", { expire: 0 });
    return Response.json(rest);
  }
  if (path === "panel/logout") jar.set(COOKIE, "", { ...cookie, maxAge: 0 });
  if (!read && res.ok) revalidateTag("cms", { expire: 0 });

  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const h of ["content-type", "content-disposition"]) if (res.headers.has(h)) headers.set(h, res.headers.get(h)!);
  return new Response(res.body, { status: res.status, headers });
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
