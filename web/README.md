# inclo School — veb-sayt (Next.js + TypeScript)

## İşə salmaq

Node.js 20.9+ lazımdır.

```bash
npm install
npm run dev        # http://localhost:3100
```

Yayım üçün: `npm run build`, sonra `npm start`. Yazılar, əlaqə məlumatları, ianə paketləri və logo admin paneldən gəlir, ona görə `admin/` da işləməlidir.

| Dəyişən | Nə üçündür | Susmaya görə |
| --- | --- | --- |
| `INCLO_ADMIN_URL` | Admin panelin daxili ünvanı. Yığma zamanı da verilməlidir | `http://localhost:4320` |
| `SITE_URL` | Saytın açıq ünvanı (paylaşma şəkilləri, sitemap) | `http://localhost:3100` |

## İdarəetmə paneli: `/sys-admin`

Əvvəlcə admin serveri, sonra saytı işə salın:

```bash
cd ../admin && PORT=4320 npm start
```

**İlk açılış:** hələ hesab yoxdursa, sayt sizi `/sys-admin` ünvanına aparır və admin hesabı yaratmağı istəyir. Hesab yaranandan sonra bu ekran bir daha açılmır. Sayt internetə çıxan kimi hesabı özünüz yaradın, çünki onu ilk açan şəxs yaradır.

**Başqa adminlər:** “Adminlər” bölməsində əlavə olunur. Panel müvəqqəti şifrə verir, yeni admin ilk girişdə öz şifrəsini təyin edir. İlk yaradılan (əsas) adminin hesabına başqaları toxuna bilmir.

**Şifrə unudulubsa:** başqa admin “Yeni şifrə ver” düyməsini basa bilər. Əsas admin üçün serverin işlədiyi kompüterdə `http://localhost:4320/octo-emergency-reset-xK9mP2qL` ünvanını açın, `admin` / `admin` ilə daxil olun və dərhal yeni şifrə təyin edin.

| Bölmə | Nə edir |
| --- | --- |
| Müraciətlər | Formdan gələn müraciətlər və ianələr, vəziyyət, Excel faylı |
| Saytı redaktə et | Mətnə və ya şəklə klikləyib üç dildə dəyişmək |
| Yazılar, Siyahılar | Bloq və elanlar; komanda, rəylər, suallar, otaqlar, qalereya |
| Mətnlər və tərcümə | Bütün mətnlərdə axtarış, çatışmayan tərcümələr |
| Əlaqə və logo | Əlaqə, sosial şəbəkə, IBAN, ianə məbləğləri, formun sualları |
| E-poçt (SMTP) | Bildirişlər və sınaq məktubu |
| Adminlər | Admin əlavə etmək, silmək, yeni şifrə vermək |
| Hesab və ehtiyat | Şifrə, ehtiyat nüsxəni endirmək və geri yükləmək, əvvəlki versiyalar |

Məzmun `admin/data/inclo.db` (SQLite), şəkillər `admin/uploads/inclo` qovluğundadır. İkisinin də nüsxəsini saxlayın.

**Yayımda:** 4320 portunu internetə açmayın. Brauzer yalnız saytla danışır, sayt lazım olan sorğuları özü ötürür.

## Real fotolar

Çəkilmiş illüstrasiyalar müvəqqətidir. Fotonu `public/images/home/` qovluğuna yerin adı ilə qoyun, məsələn `hero-1.jpg`, `about.jpg`, `gallery-2.webp`, və saytı yenidən yığın. Bütün yerlərin adları: `src/lib/slots.ts`.

## İllüstrasiyalar, bayraqlar və ikonlar

```bash
npm run art                    # hamısı
npm run art -- flag-az team    # yalnız adı çəkilənlər
npm run icons                  # ikon şrifti (Phosphor)
```

Personajlar `scripts/art/cast.mjs`, səhnələr və bayraqlar `scripts/art/scenes.mjs` faylındadır. Səhifəyə SVG yox, WebP düşür.

## Kod

| Qovluq | Nə var |
| --- | --- |
| `src/app` | Səhifələr və CSS |
| `src/components`, `src/views` | Bloklar və səhifə görünüşləri |
| `src/i18n` | RU və EN tərcümələr |
| `src/lib` | Admin panellə əlaqə, foto yerləri |

Köhnə ünvanlar (`/x-nitq`, `/yazi?id=...`, `*.html`) yenilərinə yönləndirilir.
