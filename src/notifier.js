import { formatTry } from './parser.js';

/**
 * ntfy.sh JSON API üzerinden telefona anlık bildirim gönderir.
 * JSON gövdesi kullanıldığı için Türkçe karakterler sorunsuz iletilir.
 *
 * @param {object} options
 * @param {string} options.topic
 * @param {string} [options.server]
 * @param {string} options.title
 * @param {string} options.message
 * @param {string} [options.clickUrl]
 * @param {number} [options.priority]
 * @param {string[]} [options.tags]
 */
export async function sendNtfyNotification({
  topic,
  server = 'https://ntfy.sh',
  title,
  message,
  clickUrl,
  priority = 4,
  tags = ['shopping_cart', 'bell'],
}) {
  if (!topic) {
    throw new Error('NTFY_TOPIC tanımlı değil! .env dosyasına veya GitHub Secrets içine ekleyin.');
  }

  const endpoint = server.replace(/\/+$/, '');
  const payload = {
    topic,
    title,
    message,
    priority,
    tags,
  };

  if (clickUrl) {
    payload.click = clickUrl;
    payload.actions = [
      {
        action: 'view',
        label: "Amazon'da Aç",
        url: clickUrl,
        clear: true,
      },
    ];
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`ntfy bildirimi başarısız (HTTP ${response.status}): ${body}`);
  }

  return true;
}

/**
 * Hedef fiyatın altına düşen Amazon Depo ürünü için biçimlendirilmiş bildirim gönderir.
 */
export async function notifyPriceDrop({ topic, server, product, bestOffer, productUrl }) {
  const diff = product.targetPrice - bestOffer.price;
  const title = `Amazon Depo Fırsatı: ${formatTry(bestOffer.price)}`;
  const lines = [
    product.name,
    `Fiyat: ${formatTry(bestOffer.price)} (Hedef: ${formatTry(product.targetPrice)})`,
    diff > 0 ? `Hedefin ${formatTry(diff)} altında!` : 'Tam hedef fiyatta!',
    `Durum: ${bestOffer.condition}`,
    `Satıcı: ${bestOffer.seller}`,
  ];

  return sendNtfyNotification({
    topic,
    server,
    title,
    message: lines.join('\n'),
    clickUrl: productUrl,
    priority: 4,
    tags: ['money_with_wings', 'package'],
  });
}
