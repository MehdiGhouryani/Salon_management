# NobatAra — نوبت‌آرا

پلتفرم فارسی و راست‌به‌چپ نوبت‌دهی سالن‌های زیبایی؛ شامل ویترین و رزرو مشتری، پنل عملیاتی سالن و کنسول مدیریت کل پلتفرم.

| مشخصه | وضعیت فعلی |
|---|---|
| فرانت‌اند | React 19 · Vite 8 · TypeScript · RTL |
| بک‌اند | Node.js · Express · TypeScript (اجرا با tsx) |
| دیتابیس | PostgreSQL 16 · زنجیره مهاجرت‌های 001 تا 012 |
| آزمون‌ها | Vitest · PostgreSQL integration · Playwright |
| شاخه توسعه | main؛ تغییرات مسیر فعلی مستقیماً روی همین شاخه ثبت می‌شوند |
| آخرین تأیید CI | [Run 46611633274 — هر ۵ job موفق](https://github.com/MehdiGhouryani/Salon_management/actions/runs/46611633274) |
| انتشار | به محیط Staging یا Production مستقر نشده است |

## شروع سریع

    npm ci
    cp .env.example .env
    npm run dev

اجرای توسعه با Express و Vite در یک فرایند انجام می‌شود. در حالت بدون PostgreSQL، adapterهای حافظه‌ای صرفاً برای توسعه/آزمون در دسترس‌اند؛ Production بدون دیتابیس پایدار راه‌اندازی نمی‌شود.

برای اجرای محلی با PostgreSQL:

    npm run db:migrate       # migrations 001–012
    npm run db:seed          # canonical, idempotent fixtures
    npm run admin:bootstrap  # create the first super-admin (operator CLI)

## وضعیت قابلیت‌ها

- **پیاده‌سازی سرورمحور:** احراز هویت OTP و نشست‌ها، کنترل نقش و عضویت سالن، ویترین و موتور رزرو، جستجو و صفحه‌بندی سمت سرور، داشبورد روزانه و ظرفیت مبتنی بر ساعات واقعی متخصصان، تخصیص امن خدمات به پرسنل، مدیریت سالن‌ها و کاربران، ممیزی، پشتیبانی، تنظیمات اتصال و منطق پرداخت اشتراک.
- **نیازمند تأیید ارائه‌دهنده واقعی:** ارسال SMS با حساب عملیاتی Kavenegar و تراکنش واقعی/Sandbox زرین‌پال.
- **هنوز کامل نیست:** صف و عملیات ارسال همگانی/تلاش مجدد و مدیریت الگوهای SMS؛ مانیتورینگ واقعی CPU/RAM/Redis/WebSocket و لاگ زنده؛ API مدیریت سراسری Firewall/IP و نشست‌های همه کاربران.
- **پیش‌نیاز انتشار:** Docker build و اجرای کانتینر، استقرار Staging، آزمون بازیابی Backup و بررسی دستی صفحه‌خوان/دستگاه واقعی.

## اسناد مرجع

| سند | توضیح |
|---|---|
| [معماری پیاده‌سازی‌شده](docs/ARCHITECTURE.md) | اجزای واقعی، جریان داده، امنیت و محدودیت‌ها |
| [راهنمای راه‌اندازی](docs/SETUP.md) | نصب، تنظیم محیط، دیتابیس، تست و تنظیم SMS |
| [استقرار و عملیات](docs/DEPLOYMENT.md) | پیش‌نیازها، Backup، Release checklist و مقیاس‌پذیری |
| [امنیت](docs/SECURITY.md) | مرزهای اعتماد و کنترل‌های اجراشده |
| [موارد باز](docs/KNOWN_ISSUES.md) | مشکلات و پیش‌نیازهایی که هنوز باقی‌اند |
| [وضعیت پیاده‌سازی](docs/IMPLEMENTATION_STATUS.md) | وضعیت فعلی و تاریخچه فازها |
| [فهرست فایل‌ها](docs/FILE_INVENTORY.md) | راهنمای ساختار کد |
| [آرشیو بهبود UI/UX](docs/UI_UX_IMPLEMENTATION_ARCHIVE.md) | تصمیم‌ها و گزارش‌های قبلی طراحی |

## آزمون و Build

    npm run typecheck
    npm test
    npm run test:db
    npm run test:e2e
    npm run build
    npm run audit

برای آزمون‌های دیتابیس، TEST_DATABASE_URL لازم است؛ برای E2E هم دیتابیس واقعی با migration و seed لازم است. نتیجه آزمون را فقط بعد از اجرای واقعی گزارش کنید.

**اصل پروژه:** موفقیت ساختگی نشان داده نشود، Production به داده mock برنگردد و وضعیت قابلیت‌های تأییدنشده به‌صراحت اعلام شود.
