import type { NextConfig } from "next";

const ADMIN = process.env.INCLO_ADMIN_URL ?? "http://localhost:4320";
const dev = process.env.NODE_ENV === "development";

const RENAMED = {
  "x-aba": "aba-terapiya", "x-nitq": "nitq-terapiyasi", "x-erqo": "erqoterapiya", "x-sensor": "sensor-inteqrasiya",
  "x-psixo": "psixoloji-destek", "x-qrup": "qrup-terapiyasi", "x-mekteb": "mektebe-hazirliq", "x-diaq": "diaqnostika",
  "m-vbmapp": "vb-mapp", "m-floortime": "dir-floortime", "index.html": "",
};

const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "frame-src 'self' https://www.google.com https://maps.google.com https://www.openstreetmap.org",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  output: process.env.STANDALONE ? "standalone" : undefined,
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: CSP },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
      ],
    }];
  },
  async redirects() {
    return [
      ...Object.entries(RENAMED).map(([from, to]) => ({ source: `/${from}`, destination: `/${to}`, permanent: true })),
      { source: "/:page.html", destination: "/:page", permanent: true },
    ];
  },
  async rewrites() {
    return [{ source: "/uploads/:path*", destination: `${ADMIN}/uploads/:path*` }];
  },
};

export default config;
