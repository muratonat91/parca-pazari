# Parça Pazarı

Parça çizimini yükleyip işi yapabilecek talaşlı imalat ve sac atölyelerinden teklif alınan pazar yeri.

![Ana sayfa](ekran.png)

| | |
| --- | --- |
| Canlı adres | https://parca-pazari.87-192-37-55.sslip.io/ |
| Tür | Uygulama (üyelik ve veritabanı var) |
| Kod | PRJ-010 |

## Neler var

- **Dosya okuma:** STEP, IGES, STL, DXF ve PDF; ölçü, delik, diş, büküm ve sac kalınlığı dosyadan çıkarılır
- **Sac açınımı:** bükülü parçanın düz hâli ve kesim boyu hesaplanır, DXF olarak iner
- **Soru sorma:** dosyada belirsiz kalan yer tahmin edilmez, alıcıya sorulur
- **Eşleştirme:** iş, makinesi parçaya uygun atölyelere gider
- **Teklif ve sipariş:** fiyat listesinden otomatik teklif, pazarlık, numune, sorun ve hakem süreci
- **Örnek hesap:** üye olmadan gezilebilir, 24 saat sonra silinir

## Klasörler

- `app/src/sayfa`: ekranlar (React, Tailwind)
- `app/src/cad`: çizim ve model okuma
- `app/server/core`: maliyet, fiyat ve makine uyumu hesapları
- `app/server/routes`: alıcı, atölye ve yönetici uçları
- `app/test`: testler

## Bilgisayarda çalıştırma

```
cd app
npm install
npm run build
npm start
```

PostgreSQL şarttır. Çalıştırmadan önce `DATABASE_URL` değişkenine veritabanı adresini yazın.

## Notlar

- Açınım ve maliyetler hesapla bulunur; kesimden önce kendi büküm payınızla karşılaştırın.
