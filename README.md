# inclo School

- `web/`: sayt və `/sys-admin` paneli (Next.js)
- `admin/`: panelin serveri (Express, SQLite)
- `docker-compose.yml`, `Dockerfile`, `start.mjs`: ikisi bir konteynerdə, ünvan `school.octotech.az`, port `4340`

## Portainer ilə yayım

1. Bu qovluğu (içindəkiləri) özəl bir Git repozitoriyasına göndərin.
2. Portainer: **Stacks → Add stack → Repository**. Repozitoriyanın ünvanını yazın, Compose path: `docker-compose.yml`, sonra **Deploy**. Faylı “Web editor”ə yapışdırmaq işləmir, çünki Portainer kodun özünü də görməlidir.
3. `school.octotech.az` DNS qeydi serverə baxmalıdır. `edge` və `octobot-net` şəbəkələri serverdə artıq olmalıdır (tasker da onlardan istifadə edir).
4. `https://school.octotech.az` ünvanını **dərhal** açın və admin hesabını yaradın. Hesabı bu səhifəni ilk açan yaradır.

Yeniləmək üçün: dəyişikliyi Git-ə göndərin, Portainer-də **Pull and redeploy** basın. Paketlər dəyişməyibsə, yenidən endirilmir.

Serverdə terminaldan: `docker compose up -d --build`

## Məlumatlar

Hamısı serverdə `/datastore/school/data` qovluğundadır və yeniləmədə silinmir. Paneldə **Hesab və ehtiyat → Nüsxəni endir** hamısını bir ZIP faylında verir, **Nüsxədən bərpa et** onu geri yükləyir. Admin hesabları və SMTP şifrəsi fayla daxil deyil.

## Əsas adminin şifrəsi unudulubsa

```bash
docker exec school node start.mjs reset-password
```

Sonra `admin` / `admin` ilə daxil olun və dərhal yeni şifrə təyin edin.

## Kompüterdə işə salmaq

```bash
cd admin && npm ci && PORT=4320 npm start
```

```bash
cd web && npm ci && npm run build && npm start
```

Sayt: http://localhost:3100. Panelin bölmələri `web/README.md` faylında izah olunub.
