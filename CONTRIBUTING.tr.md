# Lingo Express’e katkıda bulunmak

[English](CONTRIBUTING.md) | **Türkçe**

Yardımın için teşekkürler. Issue ve pull request’leri Türkçe ya da İngilizce yazabilirsin.

## Sorun bildir

Bir issue aç; ne yaptığını, ne beklediğini ve ne olduğunu yaz. Sorun kilitle ilgiliyse Windows sürümünü ve `%APPDATA%\lingo-express\main.log` dosyasının son satırlarını ekle. Göndermeden önce bu satırları oku, herkesin görmesini istemediğin bir şey varsa çıkar.

## Bir dersi düzelt ya da yeni dil ekle

Dersleri henüz dili akıcı konuşan biri kontrol etmedi, bu yüzden en çok işe yarayan yardım budur. Hangi ders ve hangi cümle olduğunu, neyin yanlış olduğunu ve doğrusunu yaz. Koda dokunman gerekmez.

**Yeni bir dil eklemek için** [Yeni bir dil ekle](docs/adding-a-language.tr.md) rehberini izle. Elle ya da bir yapay zekâ kodlama aracıyla yapabilirsin. Bir dersi kendin düzeltmek istersen [Course packs](docs/course-packs.md) sayfasını oku (İngilizce). Yalnızca paylaşma hakkın olan içeriği ekle ve kaynağını yaz.

## Hazırlık

64 bit Windows ve [Node.js](https://nodejs.org) 22.18 ya da daha yenisi gerekir.

```
npm install
npm run dev
```

`npm run dev` uygulamayı sıradan bir pencerede açar. Bilgisayarını hiçbir zaman kilitlemez ve Windows ile başlayanları değiştirmez. İlerlemesini ayrı bir yerde, `%APPDATA%\lingo-express-dev` klasöründe tutar. Bitirmek için terminalde Ctrl+C’ye bas.

| Komut | Ne yapar |
| --- | --- |
| `npm run dev` | Uygulamayı kilitsiz açar |
| `npm run check` | Tipleri denetler |
| `npm run validate` | Bütün ders paketlerini denetler |
| `npm test` | Uygulamayı derler ve bütün testleri çalıştırır. Birkaç dakika sürer |
| `node tools/test.ts service store` | Yalnızca adında bu sözcükler geçen test dosyalarını çalıştırır |
| `npm run lock-test` | **Ekranını** 30 saniye **kilitler** |
| `npm start` | Uygulamayı kilidiyle birlikte **gerçekten çalıştırır** |
| `npm run installer` | Kurulum dosyasını üretir |

Testlerin çoğu uygulamayı ekranların dışında duran bir pencereyle, geliştirme modunda ve geçici bir veri klasörüyle başlatır. Bilgisayarını kilitlemez, ilerlemene dokunmaz.

## Ne nerede

| Klasör | İçinde ne var |
| --- | --- |
| `src/engine` | Dersler, tekrarlar, cevaplar ve takvim. Electron’dan haberi yoktur |
| `src/main` | Pencere, kilit, kayıtlı ilerleme ve donan uygulamayı sonlandıran bekçi |
| `src/renderer` | Ekranda gördüklerin. Metinleri `text/en.ts` ve `text/tr.ts` içinde |
| `packs` | Dersler: yalnızca veri, hiç kod yok |
| `test`, `tools` | Testler ve yukarıdaki komutların betikleri |
| `docs` | [Yeni dil ekleme rehberi](docs/adding-a-language.tr.md), [ders paketleri](docs/course-packs.md) ve [görsel kimlik](docs/visual-identity.md) (son ikisi İngilizce) |

## Önemli kurallar

- **Ne ters giderse gitsin, bilgisayar sonunda açık kalır.** Kilitte yapılan bir değişiklikten sonra Ctrl+Alt+Del, Görev Yöneticisi ve bekçi çalışmaya devam etmelidir. `npm run lock-test` ile dene.
- **Uygulama ağa hiçbir istek göndermez.**
- **Her metnin hem İngilizcesi hem Türkçesi vardır.**
- **Ekranda aynı anda tek bir şey öne çıkar.** Uygulamanın görünüşünü ve nedenini [görsel kimlik](docs/visual-identity.md) sayfası anlatır.

## Pull request gönder

1. `main` dalından bir dal aç.
2. Her commit tek bir değişiklik içersin. Mesajı `feat:`, `fix:`, `docs:`, `test:`, `refactor:` ya da `chore:` ile başlasın.
3. Davranış değişiyorsa test ekle. İnsanların fark edeceği bir değişiklikse [CHANGELOG.md](CHANGELOG.md) dosyasına bir satır yaz.
4. `npm run check`, `npm run validate` ve `npm test` komutlarını çalıştır.

Programa eklediklerin [MIT lisansıyla](LICENSE), bir derse eklediklerin o paketin klasöründeki lisansla yayımlanır.

## Gerçek kilitle çalışmak

`npm run lock-test` ve `npm start` ekranını gerçekten kilitler. İkisinden önce işini kaydet ve [İngilizce rehberdeki](CONTRIBUTING.md#work-with-the-real-lock) adımları oku. Kilit denemesi beklendiği gibi bitmediyse `npm start` komutunu çalıştırma.

Kurulu kopya ile proje klasöründeki kopya aynı ilerlemeyi kullanır ve aynı anda yalnızca biri çalışır.

## Kurulum dosyasını üret

```
npm install
npm run installer
```

Dosya `release` klasörüne yazılır. İlk seferinde gereken araçlar indirilir.

Yeni sürüm yayımlamanın adımları [İngilizce rehberde](CONTRIBUTING.md#make-a-release).
