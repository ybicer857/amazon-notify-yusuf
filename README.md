# Amazon.com.tr Depo Fiyat Takip Botu (ntfy.sh + GitHub Actions)

Amazon.com.tr'de takip ettiğiniz ürünlerin **Amazon Depo** (ikinci el / kullanılmış) tekliflerini düzenli aralıklarla kontrol eder. Fiyat belirlediğiniz hedefin altına düştüğünde **ntfy.sh** üzerinden telefonunuza anında bildirim gönderir.

**GitHub Actions** sayesinde bilgisayarınız kapalıyken bile 7/24 ücretsiz çalışır.

---

## 1. Telefonunuza `ntfy` Uygulamasını Kurun

1. Telefonunuza ücretsiz **ntfy** uygulamasını indirin:
   - Android: Google Play Store → **ntfy**
   - iOS: App Store → **ntfy**
2. Uygulamayı açıp **+** (Subscribe to topic) butonuna basın.
3. Kimsenin tahmin edemeyeceği gizli bir kanal adı yazın. Örnek:
   `amazon-depo-adiniz-84920`
4. Bildirim izinlerini onaylayın.

---

## 2. Takip Edeceğiniz Ürünleri Ekleyin (`products.json`)

[products.json](./products.json) dosyasını düzenleyip takip etmek istediğiniz Amazon.com.tr ürünlerini ekleyin:

```json
[
  {
    "name": "Sony WH-1000XM5 Kulaklık",
    "url": "https://www.amazon.com.tr/dp/B09Y2MYL5C",
    "targetPrice": 9500,
    "enabled": true,
    "conditions": []
  }
]
```

Alan açıklamaları:
- `name`: Bildirimde görünecek ürün adı.
- `url`: Amazon.com.tr ürün linki (veya doğrudan 10 karakterlik ASIN kodu, örn. `"B09Y2MYL5C"`).
- `targetPrice`: Bildirim almak istediğiniz en yüksek fiyat (TL). Amazon Depo fiyatı bu değerin altında veya eşit olduğunda bildirim gelir.
- `enabled`: `true` ise takip edilir, `false` ise geçici olarak pasif bırakılır.
- `conditions` *(isteğe bağlı)*: Boş bırakırsanız (`[]`) tüm Amazon Depo kondisyonları kabul edilir. Sadece belirli kondisyonları isterseniz örneğin `["Yeni gibi", "Çok İyi"]` yazabilirsiniz.

---

## 3. GitHub Actions ile 7/24 Ücretsiz Çalıştırma

1. GitHub'da yeni bir repo oluşturun (tercihen **Private** veya Public) ve bu klasördeki dosyaları yükleyin.
2. Repo sayfasında **Settings → Secrets and variables → Actions** bölümüne gidin.
3. **New repository secret** butonuna tıklayın:
   - **Name:** `NTFY_TOPIC`
   - **Secret:** 1. adımda telefonda abone olduğunuz gizli kanal adı (ör. `amazon-depo-adiniz-84920`)
4. **Actions** sekmesine girin → **Amazon Depo Fiyat Takip** iş akışını seçin.
5. **Run workflow** butonuna tıklayıp **"Sadece ntfy.sh test bildirimi gönder"** kutucuğunu işaretleyerek test edin. Birkaç saniye içinde telefonunuza test bildirimi düşecektir!

Bundan sonra sistem **her 30 dakikada bir** otomatik çalışır. Aynı fiyat için sürekli bildirim gelmemesi için son durum otomatik olarak `state.json` dosyasına kaydedilir (fiyat daha da düşerse veya 12 saat geçerse tekrar bildirir).

> **Kontrol sıklığını değiştirme:** `.github/workflows/check-prices.yml` dosyasındaki `cron: '*/30 * * * *'` satırını ihtiyaca göre güncelleyebilirsiniz (ör. saatte bir için `0 * * * *`).

---

## 4. Bilgisayarda Yerel Olarak Test Etme (İsteğe Bağlı)

1. `.env.example` dosyasını `.env` olarak kopyalayıp içine `NTFY_TOPIC` değerinizi yazın.
2. Komutlar:
   ```bash
   npm install
   npm run test-notify   # Telefonunuza test bildirimi gönderir
   npm start             # products.json içindeki ürünleri hemen kontrol eder
   npm test              # Birim testlerini çalıştırır
   ```

---

## Önemli Not

Amazon zaman zaman otomatik isteklere bot/CAPTCHA ekranı gösterebilir. Bu uygulama CAPTCHA aşmaya çalışmaz; böyle bir yanıt geldiğinde durumu loglayıp o kontrolü güvenle atlar ve bir sonraki zamanlanmış çalışmada tekrar dener.
