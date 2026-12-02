import * as cheerio from 'cheerio';

const DEPO_SELLER_PATTERNS = [
  'amazon depo',
  'amazon warehouse',
  'amazon resale',
];

const BLOCKED_SIGNATURES = [
  'validatecaptcha',
  'opfcaptcha',
  'robot check',
  'api-services-support@amazon.com',
  'sorry, we just need to make sure you\'re not a robot',
  'robot olmadığınızdan emin olmamız gerekiyor',
];

/**
 * Amazon.com.tr ürün URL'sinden veya doğrudan metinden 10 karakterli ASIN kodunu çıkarır.
 * @param {string} input
 * @returns {string | null}
 */
export function extractAsin(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  if (/^[A-Z0-9]{10}$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  const patterns = [
    /\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /\/gp\/product\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /\/gp\/offer-listing\/([A-Z0-9]{10})(?:[/?#]|$)/i,
    /[?&]asin=([A-Z0-9]{10})(?:&|$)/i,
  ];

  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match) return match[1].toUpperCase();
  }

  return null;
}

/**
 * Türkçe fiyat metnini (örn. "12.345,90 TL", "899,50TL", "4.500 TL") sayıya çevirir.
 * @param {string} rawText
 * @returns {number | null}
 */
export function parseTurkishPrice(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;

  // İlk fiyat eşleşmesini bul
  const match = rawText.replace(/\u00a0/g, ' ').match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/);
  if (!match) return null;

  const integerPart = match[1].replace(/\./g, '');
  const decimalPart = match[2] ? match[2].padEnd(2, '0') : '00';
  const value = Number.parseFloat(`${integerPart}.${decimalPart}`);

  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Satıcı adının Amazon Depo olup olmadığını kontrol eder.
 * @param {string} sellerText
 * @returns {boolean}
 */
export function isAmazonDepoSeller(sellerText) {
  if (!sellerText || typeof sellerText !== 'string') return false;
  const normalized = sellerText.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
  return DEPO_SELLER_PATTERNS.some((pattern) => normalized.includes(pattern));
}

/**
 * Sayfanın Amazon bot/CAPTCHA doğrulama ekranı olup olmadığını kontrol eder.
 * @param {string} html
 * @returns {boolean}
 */
export function isBlockedPage(html) {
  if (!html || typeof html !== 'string') return false;
  const lower = html.toLowerCase();
  return BLOCKED_SIGNATURES.some((sig) => lower.includes(sig));
}

function cleanText(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function extractOfferPrice($, $container) {
  const offscreen = cleanText($container.find('.a-price .a-offscreen').first().text());
  if (offscreen) {
    const parsed = parseTurkishPrice(offscreen);
    if (parsed !== null) return { price: parsed, rawPrice: offscreen };
  }

  const whole = cleanText($container.find('.a-price-whole').first().text()).replace(/[,.\s]+$/, '');
  const fraction = cleanText($container.find('.a-price-fraction').first().text());
  if (whole) {
    const combined = fraction ? `${whole},${fraction} TL` : `${whole} TL`;
    const parsed = parseTurkishPrice(combined);
    if (parsed !== null) return { price: parsed, rawPrice: combined };
  }

  return { price: null, rawPrice: '' };
}

/**
 * Amazon AOD (All Offers Display) HTML'inden tüm teklifleri ve Amazon Depo tekliflerini ayrıştırır.
 * @param {string} html
 * @returns {{ allOffers: Array, depoOffers: Array }}
 */
export function parseAodOffers(html) {
  const $ = cheerio.load(html);
  const allOffers = [];

  // Hem sabit teklif (#aod-pinned-offer) hem teklif listesi (#aod-offer)
  const offerNodes = $('#aod-pinned-offer, #aod-offer');

  offerNodes.each((_, el) => {
    const $offer = $(el);

    const seller =
      cleanText($offer.find('#aod-offer-soldBy a').first().text()) ||
      cleanText($offer.find('#aod-offer-soldBy .a-col-right').first().text()) ||
      cleanText($offer.find('#aod-offer-soldBy').first().text());

    const condition =
      cleanText($offer.find('#aod-offer-heading h5').first().text()) ||
      cleanText($offer.find('#aod-offer-heading').first().text()) ||
      'Belirtilmemiş';

    const { price, rawPrice } = extractOfferPrice($, $offer);

    if (price !== null) {
      allOffers.push({
        seller: seller || 'Bilinmeyen Satıcı',
        condition,
        price,
        rawPrice,
        isDepo: isAmazonDepoSeller(seller),
        source: 'aod',
      });
    }
  });

  const depoOffers = allOffers
    .filter((o) => o.isDepo)
    .sort((a, b) => a.price - b.price);

  return { allOffers, depoOffers };
}

/**
 * Ana ürün sayfasında (dp/{ASIN}) doğrudan görünen Amazon Depo teklifi varsa ayrıştırır.
 * @param {string} html
 * @returns {{ title: string, depoOffers: Array }}
 */
export function parseProductPageDepoOffer(html) {
  const $ = cheerio.load(html);
  const title = cleanText($('#productTitle').text());
  const depoOffers = [];

  // 1) Ana Buybox'ta doğrudan Amazon Depo satıcısı varsa
  const merchantInfo =
    cleanText($('#merchantInfoFeature_feature_div').text()) ||
    cleanText($('#merchant-info').text()) ||
    cleanText($('#tabular-buybox').text());

  if (isAmazonDepoSeller(merchantInfo)) {
    const buybox = $('#corePrice_feature_div, #corePriceDisplay_desktop_feature_div, #buybox').first();
    const { price, rawPrice } = extractOfferPrice($, buybox.length ? buybox : $.root());
    if (price !== null) {
      const condition = cleanText($('#usedBuySection .a-text-bold').first().text()) || 'Kullanılmış (Amazon Depo)';
      depoOffers.push({
        seller: 'Amazon Depo',
        condition,
        price,
        rawPrice,
        isDepo: true,
        source: 'product-page-buybox',
      });
    }
  }

  // 2) Sağ sütundaki "Kullanılmış" (usedBuySection) akordeonu
  const $usedSection = $('#usedBuySection, #usedAccordionRow');
  if ($usedSection.length) {
    const sectionText = cleanText($usedSection.text());
    if (isAmazonDepoSeller(sectionText)) {
      const { price, rawPrice } = extractOfferPrice($, $usedSection);
      if (price !== null && !depoOffers.some((o) => o.price === price)) {
        depoOffers.push({
          seller: 'Amazon Depo',
          condition: 'Kullanılmış (Amazon Depo)',
          price,
          rawPrice,
          isDepo: true,
          source: 'product-page-used',
        });
      }
    }
  }

  depoOffers.sort((a, b) => a.price - b.price);
  return { title, depoOffers };
}

/**
 * Kullanıcının istediği kondisyon filtresine göre teklifleri süzer.
 * allowedConditions boşsa tüm teklifleri döndürür.
 * @param {Array} offers
 * @param {string[]} allowedConditions
 * @returns {Array}
 */
export function filterByConditions(offers, allowedConditions = []) {
  if (!Array.isArray(allowedConditions) || allowedConditions.length === 0) {
    return offers;
  }

  const normalizedFilters = allowedConditions
    .map((c) => c.toLocaleLowerCase('tr-TR').trim())
    .filter(Boolean);

  if (normalizedFilters.length === 0) return offers;

  return offers.filter((offer) => {
    const cond = (offer.condition || '').toLocaleLowerCase('tr-TR');
    return normalizedFilters.some((f) => cond.includes(f));
  });
}

/**
 * Sayıyı Türkçe para birimi olarak biçimlendirir (örn. "12.499,90 TL").
 * @param {number} amount
 * @returns {string}
 */
export function formatTry(amount) {
  return `${amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} TL`;
}
