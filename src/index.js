import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filterByConditions, formatTry } from './parser.js';
import { fetchAmazonDepoOffers, sleep } from './scraper.js';
import { notifyPriceDrop, sendNtfyNotification } from './notifier.js';
import { loadState, saveState, shouldNotify } from './state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PRODUCTS_PATH = path.join(ROOT_DIR, 'products.json');
const STATE_PATH = path.join(ROOT_DIR, 'state.json');
const ENV_PATH = path.join(ROOT_DIR, '.env');

/**
 * Yerel çalışma için .env dosyası varsa ortam değişkenlerine yükler.
 * Mevcut process.env değerlerinin (örn. GitHub Actions Secrets) üzerine yazmaz.
 */
function loadDotEnv(envFile) {
  if (!fs.existsSync(envFile)) return;
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

async function main() {
  loadDotEnv(ENV_PATH);

  const ntfyTopic = (process.env.NTFY_TOPIC || '').trim();
  const ntfyServer = (process.env.NTFY_SERVER || 'https://ntfy.sh').trim();
  const cooldownHours = Number.parseFloat(process.env.COOLDOWN_HOURS || '12');

  if (process.argv.includes('--test-notify')) {
    console.log('Test bildirimi gönderiliyor...');
    await sendNtfyNotification({
      topic: ntfyTopic,
      server: ntfyServer,
      title: 'Amazon Depo Takip - Test Bildirimi',
      message: 'Harika! ntfy.sh bağlantınız çalışıyor. Fiyat düşünce buradan haber alacaksınız.',
      clickUrl: 'https://www.amazon.com.tr',
      priority: 3,
      tags: ['white_check_mark'],
    });
    console.log('Test bildirimi başarıyla gönderildi!');
    return;
  }

  if (!fs.existsSync(PRODUCTS_PATH)) {
    throw new Error(`products.json bulunamadı: ${PRODUCTS_PATH}`);
  }

  const products = JSON.parse(fs.readFileSync(PRODUCTS_PATH, 'utf8'));
  if (!Array.isArray(products)) {
    throw new Error('products.json bir dizi (array) olmalıdır.');
  }

  const activeProducts = products.filter((p) => p && p.enabled !== false);
  if (activeProducts.length === 0) {
    console.log('Takip edilecek aktif ürün yok. products.json içinden en az bir ürünü "enabled": true yapın.');
    return;
  }

  const state = loadState(STATE_PATH);
  let notifiedCount = 0;

  console.log(`[${new Date().toISOString()}] ${activeProducts.length} ürün kontrol ediliyor...`);

  for (let i = 0; i < activeProducts.length; i++) {
    const product = activeProducts[i];
    const targetInput = product.url || product.asin;
    const targetPrice = Number(product.targetPrice);

    if (!targetInput || !Number.isFinite(targetPrice) || targetPrice <= 0) {
      console.warn(`- Atlandı (eksik url/asin veya geçersiz targetPrice): ${product.name || 'İsimsiz'}`);
      continue;
    }

    console.log(`\n→ Kontrol ediliyor: ${product.name} (Hedef: ${formatTry(targetPrice)})`);
    const result = await fetchAmazonDepoOffers(targetInput);

    if (result.status !== 'ok') {
      console.warn(`  [!] ${result.status}: ${result.message}`);
    } else {
      const filteredOffers = filterByConditions(result.depoOffers, product.conditions);
      const stateKey = result.asin;
      const nowIso = new Date().toISOString();

      if (filteredOffers.length === 0) {
        console.log(
          `  Amazon Depo teklifi bulunamadı (toplam taranan teklif: ${result.allOfferCount}).`
        );
        state[stateKey] = {
          ...(state[stateKey] || {}),
          name: product.name,
          wasBelowTarget: false,
          lastSeenPrice: null,
          lastCheckedAt: nowIso,
        };
      } else {
        const bestOffer = filteredOffers[0];
        console.log(
          `  En uygun Amazon Depo: ${formatTry(bestOffer.price)} | ${bestOffer.condition} | ${bestOffer.seller}`
        );

        if (bestOffer.price <= targetPrice) {
          const decision = shouldNotify(state[stateKey], bestOffer.price, cooldownHours);
          if (decision.notify) {
            if (!ntfyTopic) {
              console.warn('  [!] Hedef fiyat yakalandı ancak NTFY_TOPIC tanımlı değil, bildirim gönderilemedi.');
            } else {
              await notifyPriceDrop({
                topic: ntfyTopic,
                server: ntfyServer,
                product,
                bestOffer,
                productUrl: result.productUrl,
              });
              notifiedCount++;
              console.log(`  [✓] Bildirim gönderildi! (Sebep: ${decision.reason})`);
              state[stateKey] = {
                name: product.name,
                wasBelowTarget: true,
                lastSeenPrice: bestOffer.price,
                lastNotifiedPrice: bestOffer.price,
                lastNotifiedAt: nowIso,
                lastCheckedAt: nowIso,
              };
            }
          } else {
            console.log(`  [i] Hedef fiyatın altında ama yakın zamanda bildirildi, tekrar gönderilmedi.`);
            state[stateKey] = {
              ...(state[stateKey] || {}),
              name: product.name,
              wasBelowTarget: true,
              lastSeenPrice: bestOffer.price,
              lastCheckedAt: nowIso,
            };
          }
        } else {
          console.log(
            `  Hedefin üstünde (+${formatTry(bestOffer.price - targetPrice)}). Bekleniyor...`
          );
          state[stateKey] = {
            ...(state[stateKey] || {}),
            name: product.name,
            wasBelowTarget: false,
            lastSeenPrice: bestOffer.price,
            lastCheckedAt: nowIso,
          };
        }
      }
    }

    // Ürünler arasında 2-4 saniye nazik bekleme
    if (i < activeProducts.length - 1) {
      const delayMs = 2000 + Math.floor(Math.random() * 2000);
      await sleep(delayMs);
    }
  }

  saveState(STATE_PATH, state);
  console.log(`\nTamamlandı. Gönderilen bildirim sayısı: ${notifiedCount}`);
}

main().catch((err) => {
  console.error('Hata:', err?.message || err);
  process.exitCode = 1;
});
