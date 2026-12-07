**نسخه آزمایشی کارجو برای مک.** این نسخه روی مک‌های GitHub خودکار امتحان شده، ولی هنوز کسی آن را روی یک مک واقعی استفاده نکرده است. اگر امتحانش می‌کنید، لطفاً نتیجه را خبر دهید. نسخه ویندوز در [صفحه اصلی Release](https://github.com/ferdouskazemi/kaarjoo/releases/latest) است.

### نیازها
- مک با پردازنده Apple (M1 تا M4) یا Intel، با macOS 11 (Big Sur) یا جدیدتر
- حدود ۳ گیگابایت جای خالی برای مدل‌های هوش مصنوعی (روی مک ۸ گیگابایتی حدود ۲ گیگابایت)
- برای پر کردن فرم‌ها: Google Chrome یا Microsoft Edge

### نصب
۱. فایل `Kaarjoo_1.0.0_universal.dmg` را از پایین همین صفحه دانلود و باز کنید، و **Kaarjoo** را به پوشه **Applications** بکشید.

۲. Kaarjoo را از Applications باز کنید. چون برنامه هنوز امضای Apple ندارد، مک اول جلویش را می‌گیرد:
- **macOS 15 (Sequoia) و جدیدتر:** پیغام را با **Done** ببندید. به System Settings › Privacy & Security بروید، صفحه را پایین بیاورید، کنار Kaarjoo روی **Open Anyway** بزنید و رمز مک را وارد کنید.
- **macOS 14 و قدیمی‌تر:** در Applications روی Kaarjoo راست‌کلیک کنید، **Open** را بزنید و دوباره **Open**.

۳. اگر مک نوشت «is damaged and can't be opened»، لطفاً خبر دهید. این یک ایراد است و نباید پیش بیاید.

### چه چیزهایی را امتحان کنید
۱. برنامه باز شود و باز بماند.
۲. رزومه‌تان را بارگذاری کنید. رزومه از مک بیرون نمی‌رود.
۳. در Settings، بخش مدل‌های هوش مصنوعی، دو مدل را دانلود کنید: مدلی که برچسب «پیشنهادی برای این کامپیوتر» دارد، و مدل BGE-M3 (برای رتبه‌بندی شغل‌ها). روی مک ۸ گیگابایتی، مدل پیشنهادی همان مدل کوچک (Qwen2.5 1.5B) است. مدل‌های بزرگ‌تر را دانلود نکنید؛ برنامه کنارشان می‌نویسد که حافظه این مک برایشان کم است.
۴. جست‌وجوی شغل، و باز کردن یک شغل.
۵. ساختن رزومه و نامه اختصاصی برای یک شغل.
۶. پر کردن یک فرم درخواست در حالت Review. برنامه قبل از ارسال می‌ایستد و خودش چیزی نمی‌فرستد.
۷. تغییر زبان به فارسی و تغییر بین حالت روشن و تیره، از Settings.
۸. بستن برنامه و باز کردن دوباره. اطلاعات باید سر جایش باشد.

روی مک‌های Intel، بخش‌های هوش مصنوعی کندتر است. این عادی است.

### چه چیزی بفرستید
- نوع مک و نسخه macOS: یک عکس از پنجره Apple › About This Mac کافی است.
- از هر جایی که مشکل داشت، یک عکس صفحه (⇧⌘4) و اینکه درست قبلش چه کار کردید.
- فایل گزارش برنامه: در Finder از منوی Go › Go to Folder… این را بچسبانید: `~/Library/Application Support/com.kaarjoo.desktop/logs` و جدیدترین فایل `kaarjoo.*.log` را بفرستید. متن رزومه در آن نیست.

---

**Kaarjoo for Mac, test version** (Apple Silicon and Intel, macOS 11 or later). It is checked automatically on GitHub's Macs, but nobody has used it on a real Mac yet. Install: open the `.dmg` and drag Kaarjoo into Applications. On first open, macOS stops it because it isn't signed with an Apple Developer ID: on macOS 15 and later, use System Settings › Privacy & Security › **Open Anyway**; on macOS 14 and earlier, right-click › **Open**. What to try and what to send back: [docs/MAC_TESTING.md](https://github.com/ferdouskazemi/kaarjoo/blob/master/docs/MAC_TESTING.md).
