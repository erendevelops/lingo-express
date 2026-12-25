# Yeni bir dil ekle

[English](adding-a-language.md) | **Türkçe**

İstediğin dil için bir ders hazırlayıp pull request olarak gönderebilirsin. Ders, metin dosyalarından oluşan bir klasördür, bu yüzden kod yazman gerekmez. Elle ya da Claude Code, Codex, Cursor gibi bir yapay zekâ kodlama aracıyla hazırlayabilirsin.

Küçük bir ders de olur. İlk pull request için dört beş iyi duraklı tek bir ünite yeter.

## Başlamadan önce

- **Bir issue aç** ve dilin adını yaz. Böylece iki kişi aynı dersi hazırlamaz.
- **Dili bil ya da bilen birini bul.** Yapay zekâ, kulağa doğru gelen hatalar yapar. Her cümleyi birinin okuması gerekir.
- **Yalnızca paylaşma hakkın olan içeriği kullan.** Kendin yaz ya da [Tatoeba](https://tatoeba.org)’dan cümle alıp numarasını belirt. Ders kitaplarından, başka uygulamalardan ya da sitelerden kopyalama.
- **Arapça ve İbranice gibi sağdan sola yazılan diller** uygulamada denenmedi. Programda değişiklik gerekebilir, önce issue’da sor.

64 bit Windows ve [Node.js](https://nodejs.org) 22.18 ya da daha yenisi gerekir. Repoyu fork’la, kendi kopyanı bilgisayarına indir ve içinde `npm install` komutunu çalıştır.

> **Bu iş için `npm start` ve `npm run lock-test` komutlarını çalıştırma.** Ekranını kilitlerler. `npm run dev` hiçbir zaman kilitlemez.

## Yapay zekâ aracıyla

Proje klasörünü aracında aç ve bunu yapıştır. Büyük harfli yerleri değiştir.

```text
Bu uygulamaya DİL dersi ekle. Dersin metinleri İngilizce, Türkçeleri text/tr.json
dosyasında olsun.

Önce docs/adding-a-language.tr.md ve docs/course-packs.md dosyalarını oku, sonra
örnek olarak packs/spanish klasörüne bak. Rehberin başka dosyalarda istediği birkaç
satır dışında yalnızca packs/YENİ-ID klasöründe çalış. Programı değiştirme.

5 duraklı tek bir ünite hazırla: SESLER, SELAMLAŞMA, KENDİNİ TANITMAK, YEMEK, SAYILAR.
Dosya yazmadan önce durakların listesini kelimeleri ve cümleleriyle bana göster
ve cevabımı bekle.

Kurallar:
- "npm start" ve "npm run lock-test" komutlarını asla çalıştırma: ekranımı kilitlerler.
- Yalnızca günlük kelimeler ve doğal cümleler kullan. Birinden emin değilsen
  onu çıkar ve bana söyle.
- Asla kaynak uydurma. Tatoeba numarasını ancak o cümleyi açıp aynı olduğunu
  gördüysen yaz. Geri kalan her şeye "Written for Lingo Express" yaz.
- Her öğede "reviewed": false kalsın.
- "npm run validate" komutunu çalıştır ve paket ok olana kadar bildirdiklerini düzelt.

Sonunda, dili akıcı konuşan birinin önce neleri kontrol etmesi gerektiğini listele.
```

Sonra hepsini kendin oku ve aşağıda anlatıldığı gibi uygulamada dene. `npm run validate` dosyaların biçimini denetler. Bir cümlenin doğru olup olmadığını bilemez.

## Elle

### 1. Klasörü oluştur

`packs/spanish` klasörünü yeni bir adla kopyala, örneğin `packs/italian`. `pack.json` içindeki lisansı değiştirmiyorsan `LICENSE` dosyası kalsın. Geri kalanını ilerledikçe değiştir, içinde İspanyolca bir şey kalmasın.

### 2. `pack.json` dosyasını doldur

| Alan | Ne yazılır |
| --- | --- |
| `id` | Klasörün adı, örneğin `italian` |
| `lineName`, `language` | `Italian Line`, `Italian` |
| `lang` | Dilin kodu, örneğin `it`. Windows sesini de bu seçer |
| `glyph` | Dili temsil eden tek bir harf |
| `version` | `0.1.0` |
| `plannedRides` | Dersin yaklaşık kaç gün süreceği. Her durak için bir iki gün say |
| `units` | `units` klasöründeki dosyaların adları, sırasıyla |
| `comingLater` | Devamını planlamıyorsan `[]` |
| `features` | `{"tracing": false}`. Harf çizmek için çizgi şekilleri gerekir, şimdilik yalnızca Japoncada var |
| `theme` | Hattın renkleri. `colour` için başka hatta olmayan açık bir renk seç, çünkü üstünde koyu yazı durur |

### 3. Kelimeleri `items.json` dosyasına yaz

```json
{
  "id": "grazie",
  "kind": "word",
  "text": "grazie",
  "reading": "GRA-tsyeh",
  "meaning": "thank you",
  "source": "Written for Lingo Express",
  "reviewed": false
}
```

- `id` ile `text` aynıdır.
- `reading`, kelimenin nasıl okunduğunu İngilizce bilen birine gösterir. Türkçe okunuşu `text/tr.json` dosyasına yazılır.
- İki öğenin `meaning` alanı aynı olamaz. Yoksa bir sorunun iki doğru cevabı olur.
- Tatoeba’dan alınan cümlede `source`, cümlenin numarası ve ekleyenin adıdır: `Tatoeba 574254 by Shishir`.
- `reviewed` hep `false` kalır. Dili akıcı konuşuyorsan bunu pull request’te yaz.

### 4. Durakları yaz

Bir durakta 5-12 öğe ve yaklaşık 15-30 adım olur. Kısa bir örnek:

```json
{
  "id": "ciao",
  "name": "Ciao",
  "title": "Greetings",
  "summary": "Hello, please and thank you.",
  "items": ["ciao", "grazie", "la casa è rossa"],
  "steps": [
    {"type": "meaning", "item": "ciao"},
    {"type": "meaning", "item": "grazie"},
    {"type": "meaning", "item": "la casa è rossa"},
    {"type": "recall", "item": "grazie"},
    {"type": "recall", "item": "ciao"},
    {"type": "listen", "item": "ciao"},
    {"type": "read", "item": "grazie", "ask": "text"},
    {
      "type": "order",
      "item": "la casa è rossa",
      "tiles": ["è", "rosso", "casa", "la", "rossa"],
      "answer": ["la", "casa", "è", "rossa"],
      "hint": "Casa takes la.",
      "why": [{"tile": "rosso", "slot": 3, "text": "Casa takes la, so the colour ends in a."}],
      "otherwise": "The order is the same as in English."
    }
  ]
}
```

| Adım | Öğrenen ne yapar |
| --- | --- |
| `recognise` | Harfi görür, sesini seçer |
| `meaning` | Kelimeyi görür, anlamını seçer |
| `recall` | Anlamı görür, kelimeyi seçer |
| `build` | Kelimenin harflerini yerine koyar |
| `listen` | Kelimeyi duyar ve seçer. Windows’ta o dilin sesi yoksa yerine anlamı sorulur |
| `read` | Kelimeyi (`"ask": "text"`) ya da okunuşunu (`"ask": "reading"`) yazar |
| `order` | Cümlenin kelimelerini sıraya dizer |

İyi bir durak için:

- Adımları türüne göre, şu sırayla grupla: `recognise`, `meaning`, `recall` ya da `build`, `listen`, `read`, `order`.
- Her kelimeyi ve cümleyi en az iki farklı şekilde sor, ilki `meaning` olsun.
- Kelimeleri gösterdiğin sırayla sorma.
- `order` adımına, insanların gerçekten karıştırdığı yanlış bir parça ekle ve neden yanlış olduğunu `why` içinde anlat. `slot`, o parçanın konacağı yerdir ve 0’dan sayılır.
- Her durağa ne öğrettiğini söyleyen bir `title` ver. Hat Haritası bunu gösterir.
- **Alfabe farklıysa** önce harfleri `character` olarak öğret ve öğretilmemiş bir harfi kelimede kullanma. Öğrenenlerin çoğunda o dilin klavyesi olmadığı için `"ask": "reading"` kullan.

Bütün alanlar ve kurallar [Course packs](course-packs.md) sayfasında (İngilizce).

### 5. Nereden geldiğini yaz

Dersin için `SOURCES.md` yaz: neler Tatoeba’dan geldi, neleri sen yazdın, yapay zekâ yardım etti mi. Uygulama bu dosyayı Ayarlar’da gösterir.

### 6. Türkçesini ekle

Uygulama İngilizce ve Türkçedir. Dersin Türkçe metinleri `text/tr.json` dosyasında durur. Dosya eksiksiz olmalıdır, yoksa ders İngilizce gösterilir. Neyin eksik olduğunu `npm run validate` söyler.

Yalnızca Türkçe konuşanlar için bir ders hazırlıyorsan `packs/english` klasörüne bak.

## Dene

```
npm run validate
npm run dev
```

`npm run validate` ya `italian: ok (40 items, 5 stops)` gibi bir satır ya da düzeltilecekleri yazar. `npm run dev` uygulamayı sıradan bir pencerede, ayrı bir ilerlemeyle açar. Sol üstten kendi hattını seç. Birkaç yolculuk yap, bilerek yanlış cevaplar ver, Hat Haritası ve Kelimeler sayfalarına bak.

## Pull request gönder

`packs` içindeki klasörünün yanında şunları değiştir:

- [README.md](../README.md) ve [README.tr.md](../README.tr.md): yeni dersi hem ders listesine hem kaynaklar tablosuna ekle.
- [CHANGELOG.md](../CHANGELOG.md): bir satır (İngilizce).
- `test/content.test.ts`: dersinin `id` değerini ders adlarının ilk listesine ekle. Liste, `passes checkPack with no problems` adlı testin hemen üstündedir.

Sonra hepsini denetle:

```
npm run check
npm run validate
node tools/test.ts content pack
```

Pull request’te şunları yaz:

- hangi dil olduğu, kaç durak ve kaç öğe içerdiği
- kimin kontrol ettiği ve dili ne kadar iyi bildiği
- cümlelerin nereden geldiği
- yapay zekânın yazdığı bir şey olup olmadığı, varsa hangi bölümler

Dili akıcı konuşan biri henüz kontrol etmediyse sorun değil. Bunu yaz, uygulama da öğrenenlere söyler.
