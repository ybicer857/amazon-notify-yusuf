import fs from 'node:fs';

/**
 * state.json dosyasını okur. Yoksa veya bozuksa boş nesne döner.
 * @param {string} statePath
 * @returns {Record<string, any>}
 */
export function loadState(statePath) {
  try {
    if (!fs.existsSync(statePath)) return {};
    const raw = fs.readFileSync(statePath, 'utf8').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/**
 * Güncel durumu state.json dosyasına yazar.
 * @param {string} statePath
 * @param {Record<string, any>} state
 */
export function saveState(statePath, state) {
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

/**
 * Tekrarlı bildirim spamlamasını önleyerek bildirim gerekip gerekmediğine karar verir.
 *
 * Bildirim gönderilir eğer:
 * 1) Ürün daha önce hedefin altında değilse (ilk düşüş veya tekrar düşüş)
 * 2) Fiyat, son bildirilen fiyattan daha da düştüyse
 * 3) Son bildirimin üzerinden cooldownHours kadar süre geçtiyse
 *
 * @param {object | undefined} prevEntry
 * @param {number} currentPrice
 * @param {number} [cooldownHours=12]
 * @param {number} [nowMs=Date.now()]
 * @returns {{ notify: boolean, reason: string }}
 */
export function shouldNotify(prevEntry, currentPrice, cooldownHours = 12, nowMs = Date.now()) {
  if (!prevEntry || !prevEntry.wasBelowTarget) {
    return { notify: true, reason: 'hedef_altina_dustu' };
  }

  if (typeof prevEntry.lastNotifiedPrice === 'number' && currentPrice < prevEntry.lastNotifiedPrice) {
    return { notify: true, reason: 'daha_da_dustu' };
  }

  const lastNotifiedAt = prevEntry.lastNotifiedAt ? Date.parse(prevEntry.lastNotifiedAt) : 0;
  const cooldownMs = Math.max(0, cooldownHours) * 60 * 60 * 1000;

  if (!lastNotifiedAt || nowMs - lastNotifiedAt >= cooldownMs) {
    return { notify: true, reason: 'bekleme_suresi_doldu' };
  }

  return { notify: false, reason: 'yakin_zamanda_bildirildi' };
}
