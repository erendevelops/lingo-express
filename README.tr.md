# Lingo Express

[English](README.md) | **Türkçe**

Dil çalışmaya zaman ayırmanı sağlayan ücretsiz bir Windows uygulaması. Bilgisayarını her gün ilk kullandığında ekranı kaplar ve kısa bir ders bitene kadar açılmaz. Derslere yolculuk denir, 5 ile 10 dakika arası sürer.

[![Windows için indir](docs/download.tr.svg)](../../releases/latest/download/Lingo-Express-Setup.exe)

![Bugün sayfası: tren penceresinde sıradaki durağı gösteren istasyon tabelası](docs/today.tr.png)

- **Japonca ve İspanyolca,** Türkçe ya da İngilizce anlatımla. Türkçe konuşanlar için **İngilizce.**
- **Haftada iki atlama hakkı** ve her zaman çalışan bir acil çıkış.
- **İnternetsiz çalışır.** Hesap yok, ağa istek göndermez, ilerlemen bilgisayarında kalır.

## Önce bunu oku

**Bu erken bir sürüm.** Kilit şimdiye kadar yalnızca bir gerçek bilgisayarda kullanıldı.

**Çıkış yolun Ctrl+Alt+Del.** Her zaman çalışır ve oradan Görev Yöneticisi’ni açabilirsin. Lingo Express kendine verdiğin sözü tutman içindir. Güvenlik kilidi değildir, istersen her zaman geçebilirsin.

Başlamadan önce Ctrl+Alt+Del ile Görev Yöneticisi’ni açabildiğini kontrol et. Açılmıyorsa (bazı iş bilgisayarları engeller) bu uygulamayı kullanma.

## Kurulum

64 bit Windows 10 ya da 11 gerekir.

1. **[Lingo Express’i indir](../../releases/latest/download/Lingo-Express-Setup.exe)** ve `Lingo-Express-Setup.exe` dosyasını aç. Yönetici izni istemez.
2. Kurulum dosyası imzalı değil, bu yüzden Windows bilgisayarını koruduğunu söyleyen bir uyarı gösterebilir. Dosyayı aldığın yere güveniyorsan **Ek bilgi**, sonra **Yine de çalıştır** de.
3. Uygulama kendiliğinden açılır, ne öğrenmek istediğini ve günde kaç dakika çalışacağını sorar.

Kurduğun gün hiçbir şey kilitlenmez. **Kilidin kendiliğinden gelmesini istiyorsan “Windows ile başlat” ayarını aç.** Kapalıysa kilit yalnızca uygulama zaten çalışıyorken gelir.

Güncellemek için yeni kurulum dosyasını açman yeterli, ilerlemen kalır. Kurulum dosyasını kendin üretmek istersen [CONTRIBUTING.tr.md](CONTRIBUTING.tr.md#kurulum-dosyasını-üret) sayfasına bak.

Kapat düğmesi uygulamayı ortadan kaldırır ama uygulama çalışmaya devam eder. Bildirim alanında simgesi yoktur. Yeniden görmek için görev çubuğundan tıkla ya da Başlat menüsünden Lingo Express’i aç.

## Kilit nasıl çalışır

**Ne zaman gelir.** Uygulama çalışıyorsa günde bir kez, şunlardan ilki olduğunda:

- uygulama başladığında (örneğin “Windows ile başlat” açıkken oturum açtığında),
- bilgisayarının kilidini açtığında,
- bilgisayarın uykudan uyandığında,
- bir saat ya da daha uzun süre dokunmadıktan sonra geri döndüğünde.

Yeni gün gece yarısı değil, 04.00’te başlar. Saat 04.00’te zaten çalışıyorsan yukarıdakilerden biri olana kadar seni bölmez. O sırada bir yolculuktaysan yolculuğun silinmez, bitirebilirsin.

**Ne yapar.** Ekranı doldurur, en üstte kalır ve öteki monitörlerini kaplar. Kilitliyken Windows tuşu çalışmaz, yani Win+Tab ve Win+L gibi kısayollar da çalışmaz. Uygulama başka programlarda basılan tuşlara yalnızca bunun için ve yalnızca kilitliyken bakar, hiçbirini kaydetmez. Görev Yöneticisi açıkken kenara çekilir, kapattıktan birkaç saniye sonra geri gelir. Görev Yöneticisi’ni birkaç saniyede bir arar, fark etmesi için biraz bekle. Görev Yöneticisi zaten açıksa kilit sen kapatana kadar bekler. Windows açık olup olmadığını söyleyemezse kilit yaklaşık yarım dakika sonra geri gelir.

**Nasıl biter.** **Yola Çık**’a bas ve yolculuğunu yap. Bitince **Bilgisayarımı Aç**’a bas ya da birkaç saniye bekle, kendi açılır.

**Yolculuk nasıl geçer.** Pencere ekranı doldurur ve üzerinde her seferinde tek bir tabela durur. Soru tabelanın şeridinde yazar, cevabından sonra şerit yeşile ya da kırmızıya döner ve doğrusunu gösterir. Yeni kelimeler sorulmadan önce birkaç birkaç tanıtılır. Bilemediğin soru aynı yolculukta en çok iki kez, sonra da başka bir gün yeniden gelir. Pencerenin altında yalnızca ne kadar ilerlediğin ve kalan süre yazar.

**Sonrasında ne görürsün.** Tek bir satır kaç yeni harf ve kelimeyle karşılaştığını ve kaçını yeniden çalışacağını söyler. **Kelimeleri Gör** hepsini listeler. Bugün sayfasında sıradaki durağın, altında da ünitenin durakları bir hat olarak durur.

Yolculuğun saati yalnızca sen uygulamayı kullanırken işler. 45 saniye boyunca fareye ve klavyeye dokunmazsan seni bekler. Yani bilgisayar başından kalktın diye **açılmaz**.

Yeni bir bölüm için yeterli süre kalmadıysa yolculuk biraz erken bitebilir.

**Yeniden başlatmak işe yaramaz.** Kilitliyken bilgisayarı kapatır, yeniden başlatır ya da oturumu kapatırsan kilit, uygulama o gün yeniden çalıştığında kalan sürenle geri gelir.

**Uygulama bozulursa.** Seni bırakacak şekilde yapıldı. Ekranı çöker ya da yanıt vermezse kilidi açar ve o gün yeniden kilitlemez. Uygulamanın tamamı donarsa ayrı küçük bir işlem onu sonlandırır.

## Atlama hakkı

- **Haftada iki atlama hakkın** var. Hat Haritası haftanı ve kaç hakkının kaldığını gösterir.
- Haklar **pazartesi 04.00’te** yenilenir. Kullanmadıkların sonraki haftaya geçmez.
- Kullanmak için kilit ekranında, Yola Çık’a basmadan **önce** **Bugünü Atla**’ya bas. Başlamış bir yolculuk atlanamaz.
- Atladığında bilgisayarın hemen açılır.

Atladığın ya da kaçırdığın günün telafisi yoktur. Dersler birikmez: bir yolculuk, bekleyen tekrarlardan yalnızca sınırlı bir sayıda alır. Son bitirdiğin yolculuğun üzerinden dört gün ya da daha fazla geçtiyse yolculuk genellikle yalnızca tekrardır, böylece yeniden alışırsın.

## Acil çıkış

1. **Ctrl+Alt+Del**’e bas.
2. **Görev Yöneticisi**’ni seç. Kilit kenara çekilir.
3. **Lingo Express**’i seç ve **Görevi sonlandır** de.

Bilgisayarın artık senin. Uygulama o gün yeniden kilitlemez. Tek istisna: uygulama yeniden başlamadan önce bilgisayarı yeniden başlatırsan, kalan sürenle yeniden kilitler.

Ctrl+Alt+Del ekranından oturumu kapatmak ya da bilgisayarı yeniden başlatmak da seni çıkarır, ama yalnızca o an için. Uygulama o gün yeniden çalıştığında kilit geri gelir.

## Bir şey ters giderse

- **Kilit ekranında kaldın.** Yukarıdaki acil çıkışı kullan.
- **Görev Yöneticisi’ni göremiyorsun.** Ctrl+Alt+Del’e basıp oturumu kapat ya da bilgisayarı yeniden başlat. Uygulama başlayıp yeniden kilitlerse Ctrl+Alt+Del ile Görev Yöneticisi’ni bir daha dene.
- **Artık gelmesini istemiyorsun.** Uygulamayı sonlandır, Görev Yöneticisi’nde **Başlangıç uygulamaları** bölümüne git ve uygulamayı devre dışı bırak.
- **Ne olduğunu öğrenmek için** veri klasöründeki `main.log` dosyasını oku (aşağıya bak).

## Kapat ya da kaldır

Kilidin gelmesini durdurmak için uygulamada **Ayarlar**’ı aç ve **Windows ile başlat**’ı kapat. Bilgisayar kilitliyken Ayarlar açılmaz. Aynı şeyi Görev Yöneticisi’ndeki **Başlangıç uygulamaları** bölümünden de yapabilirsin.

Uygulamayı kaldırmak için Windows Ayarları’nda **Uygulamalar**, **Yüklü uygulamalar** bölümüne git ve Lingo Express’i kaldır. Artık Windows ile başlamaz.

İlerlemen, veri klasörünü silene kadar kalır. Bunu Dosya Gezgini’nin adres çubuğuna yapıştır:

```
%APPDATA%\lingo-express
```

Bu klasörde ilerlemen ve ayarların (`state.json` ve yedeği) ile kayıt dosyası (`main.log`) durur.

## Derslerde bugün neler var

Dersler bir dilin ilk adımlarını öğretir. Japonca ve İspanyolca hatlarının anlamları ve açıklamaları Türkçe ya da İngilizce olabilir.

**Japonca Hattı.** 48 durak, yaklaşık 85 yolculuk: hiragana, katakana, sonra ilk cümleler ve günlük hayat. 188 harf ve birleşim, 220 kelime ve 90 cümle var. İlk 48 kanji kelimelerin içinde öğretilir, bir cümlede ancak bir kelimeyle öğretilmiş kanjiler geçer. Harflerin çoğunu çizerek yazarsın, istersen bunu geçebilirsin.

**İspanyolca Hattı.** 22 durak, yaklaşık 35 yolculuk, 94 kelime ve 106 ifade: sesler, selamlaşma, *ser*, *estar* ve *tener*, yemek, yol sorma, saat, sevdiklerin, hava, sağlık ve geçmiş zamana ilk bakış.

**İngilizce Hattı, Türkçe konuşanlar için.** 24 durak, yaklaşık 35 yolculuk, 79 kelime ve 115 ifade: Türkçede olmayan sesler, *am*, *is* ve *are*, *a*, *an* ve *the*, kelime sırası, sorular, geçmiş zaman, gelecek zaman ve *have you ever*. Uygulama Türkçeyken sunulur.

Her derste dinleme de var: uygulama bir kelime ya da cümle söyler, sen duyduğunu seçersin.

Bilmen gerekenler:

- **Hiçbir dersi henüz dili akıcı konuşan biri kontrol etmedi.** Yanlışlar olabilir.
- **Kelimeleri bir insan değil, Windows okur.** Uygulama bilgisayarında yüklü sesleri kullanır, ağa bir şey göndermez. Windows’ta o dil için ses yoksa ya da **Sesler** kapalıysa ders sessiz kalır ve dinleme soruları onun yerine anlamı gösterir. Windows Ayarları’ndaki **Konuşma** bölümünden ses ekleyebilirsin.
- Konuşma alıştırması yok.

## Kaynaklar ve lisanslar

Bunları uygulamada **Ayarlar** sayfasındaki **Kaynaklar ve Lisanslar** bölümünde de görebilirsin.

| Bölüm | Lisans | Kaynak |
| --- | --- | --- |
| Program | [MIT](LICENSE) | Lingo Express’e katkıda bulunanlar |
| Japonca dersi | [CC BY-SA 4.0](packs/japanese/LICENSE) | Cümlelerin çoğu [Tatoeba](https://tatoeba.org)’dan ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). Kelimeler EDRDG’nin [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) sözlüğüyle karşılaştırıldı. Gerisi Lingo Express için yazıldı. |
| Japonca çizgi şekilleri | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | Ulrich Apel, [KanjiVG](http://kanjivg.tagaini.net) |
| İspanyolca dersi | [CC BY-NC-SA 4.0](packs/spanish/LICENSE) (ticari kullanım yok) | Cümlelerin çoğu [Tatoeba](https://tatoeba.org)’dan ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). Gerisi Lingo Express için yazıldı. |
| İngilizce dersi | [CC BY-NC-SA 4.0](packs/english/LICENSE) (ticari kullanım yok) | Cümlelerin çoğu [Tatoeba](https://tatoeba.org)’dan ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). Gerisi Lingo Express için yazıldı. |

Ayrıntılar her paketin `SOURCES.md` dosyasında: [Japonca](packs/japanese/SOURCES.md), [İspanyolca](packs/spanish/SOURCES.md) ve [İngilizce](packs/english/SOURCES.md).

Uygulama ayrıca [Electron](https://www.electronjs.org), tekrarlarını planlayan [ts-fsrs](https://www.npmjs.com/package/ts-fsrs) ve Windows tuşunu tutan [koffi](https://www.npmjs.com/package/koffi) ile çalışır. Üçü de MIT lisanslıdır.

## Katkıda bulun

En çok işe yarayan yardım, dili akıcı konuşanların düzeltmeleridir. [CONTRIBUTING.tr.md](CONTRIBUTING.tr.md) sorun bildirmeyi, bir dersi düzeltmeyi ve uygulama üzerinde çalışmayı anlatır.

**İstediğin dil burada yok mu?** Kod yazmadan, elle ya da bir yapay zekâ kodlama aracıyla ekleyebilirsin: [Yeni bir dil ekle](docs/adding-a-language.tr.md).

Değişiklikler [CHANGELOG.md](CHANGELOG.md) dosyasında (İngilizce).
