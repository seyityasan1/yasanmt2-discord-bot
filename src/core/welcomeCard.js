const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const ASSETS_DIR = path.join(__dirname, '..', '..', 'assets');
const FONT_BOLD_PATH = path.join(ASSETS_DIR, 'fonts', 'Poppins-Bold.ttf');
const FONT_EXTRABOLD_PATH = path.join(ASSETS_DIR, 'fonts', 'Poppins-ExtraBold.ttf');
const BG_PATH = path.join(ASSETS_DIR, 'welcome-bg.jpg');
const FALLBACK_AVATAR_PATH = path.join(ASSETS_DIR, 'bot-avatar.jpg');

let fontsRegistered = false;
let cachedBg = null;
let cachedFallbackAvatar = null;

function ensureFonts() {
  if (fontsRegistered) return;
  try {
    if (fs.existsSync(FONT_BOLD_PATH)) {
      GlobalFonts.registerFromPath(FONT_BOLD_PATH, 'YasanBold');
    }
    if (fs.existsSync(FONT_EXTRABOLD_PATH)) {
      GlobalFonts.registerFromPath(FONT_EXTRABOLD_PATH, 'YasanBlack');
    }
  } catch (err) {
    console.log(`⚠️ Hoş geldin kartı font kayıt uyarısı: ${err.message}`);
  }
  fontsRegistered = true;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawDiamond(ctx, cx, cy, r, fill) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

async function fetchAvatarImage(avatarUrl) {
  if (avatarUrl) {
    try {
      const res = await fetch(avatarUrl, {
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'YASANBOT/2.2' },
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 100) return await loadImage(buf);
      } else {
        await res.body?.cancel().catch(() => {});
      }
    } catch {}
  }
  if (!cachedFallbackAvatar && fs.existsSync(FALLBACK_AVATAR_PATH)) {
    cachedFallbackAvatar = await loadImage(FALLBACK_AVATAR_PATH);
  }
  return cachedFallbackAvatar;
}

/**
 * YASAN MT2 altın-obsidyen temalı 900x300 PNG hoş geldin görsel kartı üretir.
 */
async function generateWelcomeCard({ username, avatarUrl, memberCount, subtitle = 'YASAN MT2 topluluğuna katıldın!' }) {
  ensureFonts();

  const W = 900;
  const H = 300;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // 1) Dış yuvarlatılmış kırpma maskesi (şeffaf köşeli temiz kart)
  const px = 10;
  const py = 10;
  const pw = W - 20;
  const ph = H - 20;
  const rad = 28;

  ctx.save();
  drawRoundedRect(ctx, px, py, pw, ph, rad);
  ctx.clip();

  // Arka plan koyu obsidyen gradyan
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#131824');
  bgGrad.addColorStop(1, '#090c13');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Resmi YASAN MT2 tapınak banner dokusu (hafif koyu geçirgen)
  try {
    if (!cachedBg && fs.existsSync(BG_PATH)) {
      cachedBg = await loadImage(BG_PATH);
    }
    if (cachedBg) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(cachedBg, 0, 0, W, H);
      ctx.restore();
    }
  } catch {}

  // Koyu okunabilirlik karartması (sağ tarafa doğru daha derin)
  const overlayGrad = ctx.createLinearGradient(0, 0, W, 0);
  overlayGrad.addColorStop(0, 'rgba(9, 13, 22, 0.72)');
  overlayGrad.addColorStop(0.35, 'rgba(11, 15, 24, 0.84)');
  overlayGrad.addColorStop(1, 'rgba(8, 11, 18, 0.90)');
  ctx.fillStyle = overlayGrad;
  ctx.fillRect(0, 0, W, H);

  // Sol avatar arkasında yumuşak buz-altın aura ışığı
  const glow = ctx.createRadialGradient(148, H / 2, 16, 148, H / 2, 145);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
  glow.addColorStop(0.55, 'rgba(230, 192, 104, 0.14)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 320, H);

  // Sağ üstte hafif altın-mor derinlik ışıltısı
  const glowR = ctx.createRadialGradient(W - 80, 40, 10, W - 80, 40, 220);
  glowR.addColorStop(0, 'rgba(230, 192, 104, 0.16)');
  glowR.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glowR;
  ctx.fillRect(W - 320, 0, 320, 260);

  ctx.restore();

  // 2) Metin2 Çift Metalik Altın Çerçeve & Köşe Elmasları
  drawRoundedRect(ctx, px, py, pw, ph, rad);
  ctx.strokeStyle = '#E6C068';
  ctx.lineWidth = 4;
  ctx.stroke();

  drawRoundedRect(ctx, px + 8, py + 8, pw - 16, ph - 16, rad - 6);
  ctx.strokeStyle = 'rgba(140, 106, 46, 0.70)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Üst ince altın parlaklık çizgisi
  ctx.strokeStyle = 'rgba(255, 228, 148, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px + 55, py + 2);
  ctx.lineTo(px + pw - 55, py + 2);
  ctx.stroke();

  // 4 köşe Metin2 elmas perçini
  drawDiamond(ctx, px + 24, py + 24, 5, '#FAD87D');
  drawDiamond(ctx, px + pw - 24, py + 24, 5, '#FAD87D');
  drawDiamond(ctx, px + 24, py + ph - 24, 5, '#FAD87D');
  drawDiamond(ctx, px + pw - 24, py + ph - 24, 5, '#FAD87D');

  // Avatar ve yazı alanı arası dikey ince altın ayırıcı
  ctx.strokeStyle = 'rgba(230, 192, 104, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(268, py + 42);
  ctx.lineTo(268, py + ph - 42);
  ctx.stroke();
  drawDiamond(ctx, 268, py + 38, 5, '#FAD87D');
  drawDiamond(ctx, 268, py + ph - 38, 5, '#FAD87D');

  // 3) Sol Yuvarlak Üye Avatarı (Altın + Buz Çift Halka)
  const avCx = 144;
  const avCy = H / 2;
  const avR = 80;

  // Dış koyu çerçeve + altın halka + buz halka
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 10, 0, Math.PI * 2);
  ctx.fillStyle = '#121620';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#E6C068';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 4, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#38BDF8';
  ctx.stroke();

  const avImg = await fetchAvatarImage(avatarUrl);
  if (avImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avImg, avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.restore();
  }

  // 4) Sağ Metin Alanı (Keskin Türkçe Tipografi)
  const tx = 304;
  const maxTextW = px + pw - tx - 38;

  // Üst etiket
  ctx.font = 'bold 18px YasanBold, sans-serif';
  ctx.fillStyle = '#38BDF8';
  ctx.fillText('METİN2 TR  •  MARMARA  •  HOŞ GELDİN', tx, 78);

  // Üye adı (otomatik boyutlandırma — taşma sıfır!)
  const cleanName = String(username || 'Yeni Savaşçı').trim().slice(0, 26);
  let nameSize = 46;
  ctx.font = `800 ${nameSize}px YasanBlack, sans-serif`;
  while (ctx.measureText(cleanName).width > maxTextW && nameSize > 26) {
    nameSize -= 2;
    ctx.font = `800 ${nameSize}px YasanBlack, sans-serif`;
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fillText(cleanName, tx + 3, 139);
  ctx.fillStyle = '#FFFDF7';
  ctx.fillText(cleanName, tx, 136);

  // Alt açıklama
  ctx.font = 'bold 21px YasanBold, sans-serif';
  ctx.fillStyle = '#C4D0E2';
  ctx.fillText(subtitle, tx, 178);

  // Alt iki şık bilgi hapı (Üye Sayısı + Kayıt Yönlendirmesi)
  const pillY = 204;
  const pillH = 44;

  // Hap 1: Üye #XX
  const badge1 = `ÜYE  #${Number(memberCount) || 1}`;
  ctx.font = '800 18px YasanBlack, sans-serif';
  const b1w = Math.ceil(ctx.measureText(badge1).width) + 38;
  drawRoundedRect(ctx, tx, pillY, b1w, pillH, 22);
  ctx.fillStyle = 'rgba(230, 192, 104, 0.16)';
  ctx.fill();
  ctx.strokeStyle = '#E6C068';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FAD87D';
  ctx.fillText(badge1, tx + 19, pillY + 29);

  // Hap 2: #kayit-ol'dan Odaları Aç!
  const p2x = tx + b1w + 14;
  const badge2 = "Kayıt Ol • Tüm Odaları Aç!";
  ctx.font = 'bold 17px YasanBold, sans-serif';
  const b2w = Math.ceil(ctx.measureText(badge2).width) + 36;
  drawRoundedRect(ctx, p2x, pillY, b2w, pillH, 22);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#E0F2FE';
  ctx.fillText(badge2, p2x + 18, pillY + 29);

  return canvas.toBuffer('image/png');
}

module.exports = { generateWelcomeCard };
