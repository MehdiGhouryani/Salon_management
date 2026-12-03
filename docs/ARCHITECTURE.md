# NobatAra — معماری پیاده‌سازی‌شده

**وضعیت سند:** As-built · بازبینی 2026-12-03  
**پشته:** React 19 · Vite 8 · TypeScript · Express · PostgreSQL 16

این سند معماری موجود در شاخه main را توصیف می‌کند، نه طرح پیشنهادی یا قابلیت‌های آینده. گزارش‌های تاریخی در اسناد فازها و آرشیو UI/UX باقی مانده‌اند.

## ۱. نمای کلی

    Browser (React SPA, Persian RTL)
      ├─ Customer storefront + booking wizard
      ├─ Salon operations panel
      └─ Super-admin console
              │ JSON / same-origin API
              ▼
    Express application (server.ts → server/app.ts)
      ├─ Correlation ID, security headers, CORS, request logging
      ├─ JSON/body limits, cookie parser, session authentication
      ├─ CSRF protection
      └─ /api: health · auth · public · salon/:salonId · admin · payments
          └─ /dev (non-production, explicit test flag)
              │
              ▼
    PostgreSQL 16: salons, services, staff, appointments, customers,
    users, memberships, OTP challenges, sessions, booking grants,
    schedules, exceptions, subscriptions, payment ledger, support,
    audit logs, integration settings and shared rate-limit buckets.

## ۲. فرانت‌اند

- src/App.tsx ترکیب پوسته و مسیرهای نقش‌ها را مدیریت می‌کند.
- AuthContext وضعیت احراز هویت سمت سرور را نگه می‌دارد؛ UIContext و DataContext مسئول state رابط و داده‌های نمایشی‌اند. AdminContext یک facade سازگاری برای این contextها است، نه مخزن اصلی همه stateها.
- src/api/client.ts کلاینت مشترک API با ارسال credential، هدر CSRF، timeout، لغو درخواست و خطای ساختاریافته است.
- useBookingFlow جریان رزرو مشتری را مدیریت می‌کند؛ availability واقعی هنگام ورود کاربر به مرحله انتخاب زمان دریافت می‌شود.
- useSalonOps، useAdminOps و useSupportOps دسترسی به عملیات واقعی API را در صفحات مربوطه تجمیع می‌کنند.
- src/mock شامل داده‌های پیش‌نمایش و fixtures حالت Demo است؛ نباید منبع موفقیت یا داده واقعی در Production باشد.
- `src/utils/salonUrl.ts` سازندهٔ یگانه مسیر عمومی `/salon/:slug` است؛ لینک اشتراک، SEO و QR از همین قرارداد استفاده می‌کنند.
- تنظیمات `onlineBookingEnabled` و `smsNotificationsEnabled` از پروفایل سالن دریافت و در PostgreSQL ذخیره می‌شوند؛ اولی در API عمومی و وب‌سایت اعمال می‌شود، دومی فعلاً فقط ترجیح ذخیره‌شده است و worker یادآوری پیامک ایجاد نمی‌کند.

## ۳. بک‌اند و مرزهای API

ورودی اجرا server.ts است و server/app.ts برنامه Express را می‌سازد. تجمیع routeها در server/routes/index.ts انجام می‌شود. Routeهای عملیات سالن در salon.ts هستند؛ پشتیبانی و اشتراک به salonSupport.ts و salonSubscription.ts تفکیک شده‌اند و زیر همان مسیر tenant-scoped mount می‌شوند. در بخش ادمین، admin.ts مسئول آمار پلتفرم، ممیزی و نمای اشتراک است؛ endpointهای سالن، کاربران، پشتیبانی و تنظیمات اتصال به‌ترتیب در adminSalons.ts، adminUsers.ts، adminSupport.ts و adminIntegrations.ts به‌صورت child router و زیر همان احراز نشست و نقش super_admin mount می‌شوند:

| مسیر | مسئولیت |
|---|---|
| /api/health | liveness و readiness دیتابیس |
| /api/auth | درخواست/تأیید OTP، نشست‌ها و ابطال نشست حساب فعلی |
| /api/public | کشف سالن، خدمات، availability، رزرو، پیگیری و نوبت‌های مشتری |
| /api/salon/:salonId | پروفایل و داشبورد در `salon.ts`؛ نوبت‌ها، مشتریان، خدمات، پرسنل و زمان‌بندی در child routerهای مجزا؛ پشتیبانی و اشتراک نیز در routerهای مستقل |
| /api/admin | آمار، ممیزی و اشتراک در `admin.ts`؛ سالن‌ها در `adminSalons.ts`؛ کاربران در `adminUsers.ts`؛ پشتیبانی در `adminSupport.ts`؛ تنظیمات اتصال در `adminIntegrations.ts` (همه زیر gate واحد super-admin) |
| /api/payments | callback درگاه که در سمت سرور اعتبارسنجی می‌شود |
| /api/dev | ابزارهای آزمون؛ در Production وجود ندارند و در محیط غیرتولیدی نیز به opt-in صریح نیاز دارند |

زنجیره middleware شامل شناسه همبستگی درخواست، هدرهای امنیتی، CORS، logger پاک‌سازی‌شده، parsing محدودشده، cookie parser، احراز نشست و CSRF است. مسیرهای ناشناخته /api/* پاسخ JSON 404 می‌گیرند.

## ۴. هویت، امنیت و مرز مستأجر

- OTP با مولد رمزنگاری‌شده ساخته می‌شود؛ challenge با HMAC نگهداری می‌شود و purpose، expiry، cooldown، سقف تلاش و مصرف اتمیک دارد.
- نشست از توکن opaque با entropy بالا استفاده می‌کند؛ دیتابیس hash توکن را نگه می‌دارد و cookie در مرورگر HttpOnly است.
- نقش super-admin فقط از نشست تأییدشده سرور به دست می‌آید؛ ایجاد نخستین مدیر کل از CLI اپراتور انجام می‌شود.
- routeهای سالن با requireSalonMembership و مجوزهای عملیاتی محدود می‌شوند؛ شناسه سالن ارسالی مرورگر به‌تنهایی مجوز دسترسی نیست. router والد CSRF و عضویت سالن را اعمال می‌کند؛ مسیرهای پشتیبانی/اشتراک نیز مجوزهای owner/manager مختص خود را نگه می‌دارند.
- تغییر وضعیت‌های حساس و عملیات مدیریتی از مسیرهای کنترل‌شده و ثبت ممیزی عبور می‌کنند.

## ۵. موتور رزرو

server/services/booking/bookingRules.ts قواعد مشترک زمان‌بندی را برای رزرو عمومی، رزرو دستی سالن و جابه‌جایی نوبت فراهم می‌کند. تاریخ به تقویم کاری تهران canonical می‌شود؛ ساعات کاری سالن/پرسنل، استثناها، مدت خدمت، صلاحیت پرسنل و ممنوعیت تاریخ گذشته بررسی می‌شوند. فیلتر صلاحیت متخصصان برای یک خدمت از lookup گروهی `staff_services` استفاده می‌کند؛ در فهرست‌های چندمتخصصی به‌جای query جداگانه برای هر متخصص، شناسه‌های واجدشرایط در یک query خوانده و ترتیب roster اصلی حفظ می‌شود.

ثبت رزرو PostgreSQL در تراکنش انجام می‌شود. قفل advisory تراکنشی بر اساس سالن و تاریخ، بررسی هم‌پوشانی بازه‌ها و قیود دیتابیس، از ثبت هم‌زمان نوبت‌های متداخل جلوگیری می‌کنند. صلاحیت متخصصان برای یک خدمت با یک lookup گروهی خوانده می‌شود و check رزرو تکراری مشتری نیز با `SELECT 1 ... LIMIT 1` و شاخص ترکیبی فعال، به‌جای بارگذاری کل تاریخچه مشتری انجام می‌شود. مجوز رزرو مهمان نیز در همان تراکنش مصرف می‌شود تا در صورت شکست رزرو rollback شود.

داشبورد سالن از `appointmentRepository.findDashboardAppointments` استفاده می‌کند: تمام نوبت‌های روز هدف و فقط ۱۰ نوبت آینده با یک query محدود دریافت می‌شوند. این مسیر به صفحهٔ پیش‌فرض ۱۰۰ ردیفی تاریخچه وابسته نیست؛ بنابراین شمارش‌های روزانه truncate نمی‌شوند. خروجی API در DTO یکنواخت به فرانت‌اند می‌رسد و درآمد وصول‌شده از مبلغ در انتظار تسویه جدا می‌ماند. ظرفیت نظری نیز از برنامهٔ مؤثر هر متخصص محاسبه می‌شود؛ برنامهٔ اختصاصی متخصص بر ساعات عمومی سالن اولویت دارد و اسلات ۶۰ دقیقه‌ای برای هر متخصص جداگانه برآورد می‌شود.

## ۶. دیتابیس و مهاجرت‌ها

مهاجرت‌های versioned در server/db/migrations/ نگهداری می‌شوند و وضعیت اجرا در schema_migrations ثبت می‌شود. زنجیره فعلی:

1. 001_initial_schema
2. 002_auth_and_sessions
3. 003_rbac_and_roles
4. 004_canonical_dates_and_schedule_integrity
5. 005_booking_grants
6. 006_shared_rate_limit_buckets
7. 007_support_tickets
8. 008_saas_subscriptions_and_payments
9. 009_subscription_payment_ledger_link
10. 010_one_in_flight_subscription_payment
11. 011_platform_integrations
12. 012_client_duplicate_booking_lookup
13. 013_sms_delivery_attempts
14. 014_sms_broadcast_queue
15. 015_salon_booking_preferences

هر migration جدید باید فایل rollback متناظر داشته باشد و قبل از Production در Staging آزمایش شود.

## ۷. Rate limiting

server/middleware/rateLimit.ts در صورت پیکربندی PostgreSQL از جدول api_rate_limit_buckets استفاده می‌کند. کلید bucket یک HMAC از شناسه سمت سرور است؛ شمارنده با UPSERT اتمیک به‌روزرسانی و ردیف‌های منقضی‌شده به‌صورت batch پاک می‌شوند. شمارش درخواست‌های OTP نیز در حالت دیتابیس از otp_challenges خوانده می‌شود.

Map حافظه‌ای فقط fallback محیط توسعه/آزمون بدون دیتابیس است. این مسیر جایگزین ذخیره‌سازی پایدار Production نیست. مقیاس‌پذیری چندنمونه‌ای همچنان نیازمند آزمون بار، ظرفیت connection pool، SESSION_SECRET یکسان و تنظیم صحیح proxy trust است.

## ۸. قابلیت‌های موجود و مرزهای تکمیل

| قابلیت | وضعیت واقعی |
|---|---|
| ویترین، availability و رزرو مشتری | API و موتور دیتابیس پیاده‌سازی شده؛ `online_booking_enabled` در availability و ثبت رزرو عمومی enforce می‌شود؛ CI شامل تست مرورگر و دیتابیس واقعی است |
| پنل عملیات سالن | عملیات اصلی به API و PostgreSQL متصل است؛ فهرست متخصصان نگاشت خدمات را گروهی می‌خواند، تخصیص خدمات با کنترل tenant و تراکنش اتمیک انجام می‌شود و ترجیحات سالن پایدارند |
| مدیریت سالن/کاربر، ممیزی و تیکت | مسیرهای اصلی مدیریتی و تست‌های HTTP دارند |
| ترجیحات سالن | migration 015 تنظیم پذیرش آنلاین و ترجیح پیامک را ذخیره می‌کند؛ خاموش بودن پذیرش آنلاین در API ظرفیت و ثبت رزرو عمومی با HTTP 409 اعمال می‌شود |
| تنظیمات Kavenegar و Zarinpal | مدیریت امن تنظیمات رمز‌شده و DTO بدون secret پیاده‌سازی شده |
| منطق پرداخت اشتراک Zarinpal | request، verify، callback و ledger پیاده‌سازی شده؛ تأیید با حساب واقعی اپراتور هنوز لازم است |
| ارسال OTP از Kavenegar | adapter و fail-closed پیاده‌سازی شده؛ ارسال زنده نیازمند API key، template تأییدشده و اعتبار است |
| صف ارسال همگانی، retry و ویرایش template پیامک | کمپین و گیرندگان در PostgreSQL ذخیره می‌شوند؛ API ساخت کمپین، ارسال دستی batchهای ۱۰تایی و retry گیرندگان ناموفق وجود دارد. worker زمان‌بندی‌شده و ویرایش عملیاتی template کامل نیست؛ ارسال زنده نیازمند Kavenegar واقعی است و وضعیت accepted تحویل قطعی به موبایل نیست |
| پایش عملیات | `/api/admin/operations/metrics` وضعیت واقعی uptime و حافظهٔ فرایند، حافظهٔ آزاد سیستم، load average و health دیتابیس را برای super-admin برمی‌گرداند؛ درصد CPU، Redis، WebSocket، صف پیامک و لاگ زنده هنوز پیاده‌سازی نشده‌اند |
| Firewall/IP blacklist و مدیریت سراسری نشست کاربران | API مدیریتی کامل موجود نیست؛ SecurityView نشست‌های حساب فعلی را مدیریت می‌کند |
| استقرار Staging/Production | انجام نشده است |
| صفحه‌خوان و دستگاه فیزیکی | بررسی دستی نهایی انجام نشده است |

### API پایش عملیات

مسیر `GET /api/admin/operations/metrics` پشت RBAC نقش `super_admin` قرار دارد و فقط مقادیر عمومی runtime را برمی‌گرداند: uptime فرایند و سیستم، نسخه Node، RSS/Heap، حافظه کل/آزاد، load average و وضعیت/latency دیتابیس. پاسخ با `Cache-Control: no-store` ارسال می‌شود؛ secret، hostname، خطای داخلی دیتابیس یا داده‌های کاربران برگردانده نمی‌شود. درصد CPU یا آمار Redis/WebSocket/صف و log stream در این endpoint وجود ندارد.

### نمای کلی پنل مدیریت

OverviewView در Production از /api/admin/stats برای شمار سالن‌ها، فعال/منتظر، کل نوبت‌ها، درآمد رزروهای تأیید/تکمیل‌شدهٔ ماه جاری در تقویم تهران و تعداد متخصصان فعال کل شبکه استفاده می‌کند. از /api/admin/salons نیز ردیف‌های واقعی سالن را می‌خواند و تأیید سالن از mutation ممیزی‌شدهٔ سرور انجام می‌شود. آمار تحویل/تلاش مجدد پیامک و شمار تیکت‌ها هنوز endpoint تجمیعی معتبر ندارند؛ در Production به‌جای Demo Context با «گزارش متصل نیست» نمایش داده می‌شوند. نمودارهای سری زمانی فقط در Demo قابل مشاهده‌اند.

## ۹. تفکیک routeهای پنل سالن

فایل salon.ts فقط profile و dashboard را نگه می‌دارد و routerهای دامنه را mount می‌کند. تمام child routerها با `mergeParams: true` در همان namespace اجرا می‌شوند و از CSRF و gate عضویت tenant در router والد ارث می‌برند:

- salonAppointments.ts: فهرست/جزئیات نوبت، نوبت حضوری و تغییر وضعیت.
- salonCustomers.ts: فهرست مشتریان، پروفایل و عملیات مربوط به مشتری.
- salonServices.ts: فهرست و مدیریت خدمات.
- salonStaff.ts: فهرست، ایجاد و مدیریت پرسنل.
- salonSchedule.ts: ساعات کاری و استثناهای زمان‌بندی.
- salonSupport.ts: فهرست تیکت‌های همان سالن، ایجاد تیکت و پاسخ.
- salonSubscription.ts: خلاصه اشتراک و شروع checkout زرین‌پال.

`salonRouter` آن‌ها را پس از middlewareهای مشترک CSRF و tenant membership mount می‌کند؛ URL عمومی تغییر نکرده و کنترل owner/manager و rate limit checkout حفظ شده‌اند.

## ۱۰. اصول تغییر معماری

- ابتدا مصرف‌کننده‌ها و قرارداد API را بررسی کن؛ حذف بر اساس نام یا اندازه فایل ممنوع است.
- قواعد دامنه در routeها تکثیر نشوند؛ از service و repository مشترک استفاده شود.
- خطای زیرساخت نباید به داده mock یا موفقیت ساختگی منجر شود.
- تغییر schema با migration و rollback انجام شود.
- هر تغییر همراه با تست متناسب و مستند به‌روز ثبت شود.
