import {
  extractAsin,
  isBlockedPage,
  parseAodOffers,
  parseProductPageDepoOffer,
} from './parser.js';

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
};

const REQUEST_TIMEOUT_MS = 20000;

async function fetchHtml(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: DEFAULT_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });

    const html = await response.text();
    return {
      ok: response.ok,
      statusCode: response.status,
      html,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function buildProductUrl(asin) {
  return `https://www.amazon.com.tr/dp/${asin}`;
}

export function buildAodUrl(asin) {
  return `https://www.amazon.com.tr/gp/product/ajax/aodAjaxMain/ref=dp_aod_ALL_mbc?asin=${asin}&pc=dp`;
}

/**
 * Belirtilen Amazon.com.tr ürünü için Amazon Depo tekliflerini kontrol eder.
 * Bot/CAPTCHA sayfası çıkarsa bypass etmeden status: 'blocked' döndürür.
 *
 * @param {string} urlOrAsin
 * @returns {Promise<{
 *   asin: string | null,
 *   productUrl: string | null,
 *   status: 'ok' | 'blocked' | 'invalid_asin' | 'error',
 *   depoOffers: Array,
 *   allOfferCount: number,
 *   message?: string
 * }>}
 */
export async function fetchAmazonDepoOffers(urlOrAsin) {
  const asin = extractAsin(urlOrAsin);
  if (!asin) {
    return {
      asin: null,
      productUrl: null,
      status: 'invalid_asin',
      depoOffers: [],
      allOfferCount: 0,
      message: `Geçerli bir ASIN bulunamadı: ${urlOrAsin}`,
    };
  }

  const productUrl = buildProductUrl(asin);
  const aodUrl = buildAodUrl(asin);

  try {
    // 1) Önce "Diğer Satıcılar" (AOD) AJAX uç noktasını kontrol et
    const aodRes = await fetchHtml(aodUrl);

    if (aodRes.statusCode === 503 || isBlockedPage(aodRes.html)) {
      return {
        asin,
        productUrl,
        status: 'blocked',
        depoOffers: [],
        allOfferCount: 0,
        message: 'Amazon bot/CAPTCHA doğrulaması döndürdü; bu kontrol atlandı.',
      };
    }

    if (aodRes.ok && aodRes.html.length > 500) {
      const { allOffers, depoOffers } = parseAodOffers(aodRes.html);
      if (depoOffers.length > 0 || allOffers.length > 0) {
        return {
          asin,
          productUrl,
          status: 'ok',
          depoOffers,
          allOfferCount: allOffers.length,
        };
      }
    }

    // 2) AOD boş döndüyse ana ürün sayfasına bak
    const dpRes = await fetchHtml(productUrl);

    if (dpRes.statusCode === 503 || isBlockedPage(dpRes.html)) {
      return {
        asin,
        productUrl,
        status: 'blocked',
        depoOffers: [],
        allOfferCount: 0,
        message: 'Amazon ürün sayfasında bot/CAPTCHA doğrulaması döndürdü; bu kontrol atlandı.',
      };
    }

    if (!dpRes.ok) {
      return {
        asin,
        productUrl,
        status: 'error',
        depoOffers: [],
        allOfferCount: 0,
        message: `HTTP ${dpRes.statusCode} hatası alındı.`,
      };
    }

    const { depoOffers } = parseProductPageDepoOffer(dpRes.html);
    return {
      asin,
      productUrl,
      status: 'ok',
      depoOffers,
      allOfferCount: depoOffers.length,
    };
  } catch (err) {
    return {
      asin,
      productUrl,
      status: 'error',
      depoOffers: [],
      allOfferCount: 0,
      message: err?.name === 'AbortError' ? 'İstek zaman aşımına uğradı.' : String(err?.message || err),
    };
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
