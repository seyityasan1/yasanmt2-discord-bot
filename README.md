# 🐍 YASAN MT2 — Resmi Metin2 TR Discord Kurulum & Otomasyon Botu

YASAN MT2 YouTube & Instagram kanalı için geliştirilmiş; **Kayıt Kapısı**, **Otomatik YouTube + Shorts & Instagram Reels paylaşımı**, **Slash Duyuru Sistemi**, **Rol Butonları**, **Ticket** ve **Özel Ses Odaları** barındıran komple Discord sistemi.

---

## Hızlı Kurulum (3 Adım)

1. [Discord Developer Portal](https://discord.com/developers/applications) üzerinden botunu aç:
   - **Bot** sekmesinden token al (**Reset Token**).
   - **Bot → Privileged Gateway Intents → `SERVER MEMBERS INTENT`** seçeneğini **AÇ** *(yeni gelenlere otomatik `🔒 Kayıtsız` rolü ve `#hos-geldiniz` mesajı için — kapalı olsa bile bot çökmeden çalışır ve Kayıt Kapısı yine aktif kalır)*.
2. **`1-sunucuyu-kur.bat`** dosyasına çift tıkla:
   - Tokenını, YouTube kanal linkini ve Instagram adını sorup `.env` dosyasını otomatik oluşturur.
   - Bot sunucunda değilse davet linkini (`bot` + `applications.commands`) açar; sunucuna eklediğin anda tüm yapı kurulur!
3. Kurulum bitince **`2-botu-baslat.bat`** dosyasına çift tıkla — canlı sistem (kayıt, duyuru komutları, otomatik YouTube/Shorts/Reels, rol butonları, ticket, ses odaları) anında çalışır!

---

## Öne Çıkan Özellikler

### 1. 🚪 Kayıt Kapısı Sistemi (`🔒 Kayıtsız` → `🐍 YASAN Topluluğu`)
- Sunucuya yeni giren kişi **sadece `🚪 ┃ KAYIT & GİRİŞ`** kategorisini (`#hos-geldiniz`, `#kurallar`, `#kayit-ol`, `#hakkinda-ve-linkler`) görür; diğer tüm sohbet, Metin2 ve ses odaları kilitlidir.
- Yeni gelenlere otomatik `🔒 Kayıtsız` rolü atanır.
- Üye `#kayit-ol` kanalından:
  - **`⚔️ Metin2 Nicki ile Kayıt Ol`** (Oyun içi nick + sunucu formu açılır, sunucu adı temizce güncellenir) veya
  - **`⚡ Hızlı Kayıt Ol (İzleyici)`**
  butonuna bastığı anda `🔒 Kayıtsız` kalkar, `🐍 YASAN Topluluğu` rolü verilir, `#kayit-ol` gizlenir ve **tüm odalar anında açılır**!

### 2. 📺 Otomatik YouTube Video & Shorts Paylaşımı
- API key gerekmez! `.env` içindeki `YOUTUBE_URL` (`https://youtube.com/@yasanmt2`) üzerinden kanal ID'sini otomatik çözer.
- Her 3 dakikada bir yeni yüklemeleri kontrol eder; **Shorts** ile **normal videoyu** otomatik ayırt edip `#youtube-ve-shorts` kanalına `@📺 Video & Shorts Bildirimi` etiketi ve **İzle** butonuyla paylaşır.
- Test etmek için Discord'da **`/son-videoyu-paylas`** yazabilirsin!

### 3. 📸 Otomatik Instagram Reels & Video Paylaşımı
- **En güvenilir tam otomatik yöntem (Önerilen):** [rss.app](https://rss.app) üzerinden `@yasanmt2` için ücretsiz Instagram RSS XML linki alıp `.env` içindeki `INSTAGRAM_RSS_URL=` satırına yapıştır — her yeni Reels/video otomatik olarak `#instagram-reels` kanalına `@📸 Instagram Reels Bildirimi` etiketiyle düşer!
- Alternatif olarak IFTTT/Make.com webhook (`WEBHOOK_PORT`) veya anlık manuel paylaşım için **`/reels-paylas`** slash komutu hazırdır.

### 4. 🎁 Süreli & Otomatik Çekiliş Sistemi (`#cekilisler`)
- **`/cekilis-olustur`** — Ödül, süre (`30sn`, `15dk`, `2sa`, `1g`, `1sa 30dk`), kazanan sayısı ve opsiyonel katılım şartı belirleyerek `#cekilisler` kanalında canlı geri sayımlı ve **🎉 Çekilişe Katıl** butonlu çekiliş başlatır.
  - Süre dolduğunda bot kriptografik rastgele seçimle kazananları otomatik açıklar, etiketler ve `#log-kayitlari` kanalına kaydeder.
  - Bot yeniden başlasa bile aktif çekilişler `data/giveaways.json` içinde saklanır ve süresi gelince otomatik çekilir!
- **`/cekilis-bitir`** — Aktif çekilişi süresini beklemeden hemen sonlandırıp kazanan seçer.
- **`/cekilis-yeniden-cek`** — Kazanan ödülü almazsa kalan katılımcılardan yeni kazanan (Reroll) seçer.

### 5. 📣 Diğer Yetkili Slash Komutları
- **`/duyuru`** — Şık duyuru formu açar (Başlık, Mesaj, Opsiyonel Görsel, Kanal & Etiket seçimi).
- **`/yayin-ac`** — `#canli-yayinlar` kanalına `@🔴 Yayın Bildirimi` etiketli + link butonlu yayın duyurusu atar.
- **`/video-paylas`** — İstediğin YouTube video/Shorts linkini anında kartla paylaşır.
- **`/reels-paylas`** — İstediğin Instagram Reels/video linkini anında kartla paylaşır.
- **`/son-videoyu-paylas`** — YouTube'daki en son videonu/Shortsu şimdi çekip paylaşır.
- **`/kayit-et`** — Bir üyeyi yetkili olarak manuel kayıt eder.

---

## ☁️ Render ile 7/24 Bulutta Çalıştırma (Ücretsiz)

Bot, Render'a tam uyumludur:
- `PORT` ortam değişkenini otomatik okur ve `GET` / `HEAD /health` yanıtı döner.
- Aktif çekilişler ve YouTube/IG hafızası `#log-kayitlari` kanalında sabitlenen otomatik yedeklemede tutulur; Render yeniden başlasa bile veri kaybolmaz.

### Adımlar
1. Bu klasörü GitHub'da **Private (Gizli)** bir repoya yükle (`.env` dosyası `.gitignore` içinde olduğu için yüklenmez).
2. [Render Dashboard](https://dashboard.render.com) → **`+ New` → `Web Service`** → GitHub reponu seç:
   - **Region:** `Frankfurt`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
3. **Environment Variables** kısmına ekle:
   - `DISCORD_TOKEN` = *(Discord Bot Tokenın)*
   - `YOUTUBE_URL` = `https://youtube.com/@yasanmt2`
   - `INSTAGRAM_HANDLE` = `yasanmt2`
   - `CHECK_INTERVAL_MINUTES` = `3`
   - *(Opsiyonel)* `INSTAGRAM_RSS_URL` = *(RSS.app linkin)*
4. **Deploy Web Service** de. Canlıya geçince Render'ın verdiği adresi kopyala (örn. `https://yasanmt2-discord-bot.onrender.com`).
5. **7/24 uyanık kalması için:** [UptimeRobot](https://uptimerobot.com) (ücretsiz) veya [cron-job.org](https://cron-job.org) üzerinde yeni monitör ekle:
   - **URL:** `https://yasanmt2-discord-bot.onrender.com/health`
   - **Interval:** `5 minutes`
6. Render'da bot açıldıktan sonra kendi PC'ndeki `2-botu-baslat.bat` penceresini kapatabilirsin (aynı botu iki yerden birden çalıştırma).

> **Önemli Render Kotası Notu:** Render ücretsiz çalışma alanı (workspace) başına aylık **750 saat** verir (1 ay = 720–744 saat). Aynı çalışma alanında başka bir ücretsiz Web Service daha 7/24 çalışıyorsa 750 saat kotası iki servis arasında paylaşılır ve ay ortasında dolabilir. Bu yüzden tek 7/24 bot için ya diğer servis uyku/kapalı olmalı ya da ayrı bir çalışma alanı kullanılmalıdır.
