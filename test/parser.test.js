import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAsin,
  parseTurkishPrice,
  isAmazonDepoSeller,
  isBlockedPage,
  parseAodOffers,
  filterByConditions,
} from '../src/parser.js';
import { shouldNotify } from '../src/state.js';

test('extractAsin farklı URL ve ASIN biçimlerini ayıklar', () => {
  assert.equal(extractAsin('B09V3KXJPB'), 'B09V3KXJPB');
  assert.equal(
    extractAsin('https://www.amazon.com.tr/dp/B09V3KXJPB/ref=sr_1_1?keywords=test'),
    'B09V3KXJPB'
  );
  assert.equal(
    extractAsin('https://www.amazon.com.tr/gp/product/b08n5wrwnw?th=1'),
    'B08N5WRWNW'
  );
  assert.equal(
    extractAsin('https://www.amazon.com.tr/gp/aw/d/B0GR1F572S?th=1'),
    'B0GR1F572S'
  );
  assert.equal(extractAsin('https://example.com/urun'), null);
});

test('parseTurkishPrice Türkçe TL fiyatlarını doğru ayrıştırır', () => {
  assert.equal(parseTurkishPrice('12.345,90 TL'), 12345.9);
  assert.equal(parseTurkishPrice('899,50TL'), 899.5);
  assert.equal(parseTurkishPrice('4.500 TL'), 4500);
  assert.equal(parseTurkishPrice('199,99'), 199.99);
  assert.equal(parseTurkishPrice('Stokta yok'), null);
});

test('isAmazonDepoSeller sadece Amazon Depo / Warehouse satıcılarını eşler', () => {
  assert.equal(isAmazonDepoSeller('Amazon Depo'), true);
  assert.equal(isAmazonDepoSeller('Satıcı: Amazon Warehouse'), true);
  assert.equal(isAmazonDepoSeller('Amazon.com.tr'), false);
  assert.equal(isAmazonDepoSeller('ABC Elektronik'), false);
});

test('isBlockedPage CAPTCHA / bot ekranını tespit eder', () => {
  assert.equal(
    isBlockedPage('<form action="/errors/validateCaptcha">Robot Check</form>'),
    true
  );
  assert.equal(isBlockedPage('<div id="aod-offer-list">Normal içerik</div>'), false);
});

test('parseAodOffers Amazon Depo tekliflerini süzüp en ucuzdan sıralar', () => {
  const sampleHtml = `
    <div id="aod-offer-list">
      <div id="aod-offer">
        <div id="aod-offer-heading"><h5>Yeni</h5></div>
        <div id="aod-offer-soldBy"><a>Amazon.com.tr</a></div>
        <span class="a-price"><span class="a-offscreen">18.500,00 TL</span></span>
      </div>
      <div id="aod-offer">
        <div id="aod-offer-heading"><h5>Kullanılmış - Çok İyi</h5></div>
        <div id="aod-offer-soldBy"><a>Amazon Depo</a></div>
        <span class="a-price"><span class="a-offscreen">14.250,50 TL</span></span>
      </div>
      <div id="aod-offer">
        <div id="aod-offer-heading"><h5>Kullanılmış - İyi</h5></div>
        <div id="aod-offer-soldBy"><a>Amazon Depo</a></div>
        <span class="a-price"><span class="a-offscreen">13.100,00 TL</span></span>
      </div>
    </div>
  `;

  const { allOffers, depoOffers } = parseAodOffers(sampleHtml);
  assert.equal(allOffers.length, 3);
  assert.equal(depoOffers.length, 2);
  assert.equal(depoOffers[0].price, 13100);
  assert.equal(depoOffers[0].condition, 'Kullanılmış - İyi');
  assert.equal(depoOffers[1].price, 14250.5);
});

test('filterByConditions kondisyon filtresini uygular', () => {
  const offers = [
    { price: 1000, condition: 'Kullanılmış - İyi' },
    { price: 1200, condition: 'Kullanılmış - Yeni gibi' },
  ];

  assert.equal(filterByConditions(offers, []).length, 2);
  const onlyLikeNew = filterByConditions(offers, ['Yeni gibi']);
  assert.equal(onlyLikeNew.length, 1);
  assert.equal(onlyLikeNew[0].price, 1200);
});

test('shouldNotify spam önleme ve ek düşüş mantığını doğru çalıştırır', () => {
  const now = Date.parse('2026-12-02T12:00:00.000Z');

  // İlk kez hedef altına düştü
  assert.equal(shouldNotify(undefined, 10000, 12, now).notify, true);

  // 1 saat önce aynı fiyattan bildirilmiş -> tekrar bildirme
  const recentState = {
    wasBelowTarget: true,
    lastNotifiedPrice: 10000,
    lastNotifiedAt: '2026-12-02T11:00:00.000Z',
  };
  assert.equal(shouldNotify(recentState, 10000, 12, now).notify, false);

  // Fiyat daha da düştü -> hemen bildir
  assert.equal(shouldNotify(recentState, 9500, 12, now).notify, true);

  // 13 saat geçti (cooldown 12 saat) -> hatırlat
  const oldState = {
    wasBelowTarget: true,
    lastNotifiedPrice: 10000,
    lastNotifiedAt: '2026-12-01T23:00:00.000Z',
  };
  assert.equal(shouldNotify(oldState, 10000, 12, now).notify, true);

  // Önce hedefin üstüne çıkmış, şimdi yeniden düşmüş -> hemen bildir
  const recoveredState = {
    wasBelowTarget: false,
    lastNotifiedPrice: 10000,
    lastNotifiedAt: '2026-12-02T11:30:00.000Z',
  };
  assert.equal(shouldNotify(recoveredState, 10000, 12, now).notify, true);
});
