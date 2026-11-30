# مستند سفرهای کاربری (User Journeys) و نگاشت تست‌های End-to-End — سامانه سرا (SARA)

> **نسخه:** 1.0.0 · **وضعیت:** تاییدشده · **پوشش:** تمام نقش‌ها و جریان‌های کلیدی سامانه  
> **اجرای تست‌های E2E:** `npm run test:e2e`

این سند تمامی سفرهای کاربری (User Journeys) را برای هر چهار پرسونای سامانه **سرا (سامانه مدیریت خوابگاه خودگردان)** تعریف می‌کند و هر سفر مستقیماً به یک سناریوی تست End-to-End واقعی (متصل به Express API، لایه احراز هویت/RBAC و پایگاه‌داده Cloud SQL PostgreSQL + رابط کاربری Vue 3) نگاشت شده است.

---

## ۱. ماتریس پرسونای کاربران و پوشش E2E

| کد سفر | پرسونا / نقش | عنوان سفر کاربری | لایه‌های درگیر در E2E | فایل تست متناظر |
|---|---|---|---|---|
| **UJ-01** | کاربر مهمان (`Guest`) | هدایت مسیر محافظت‌شده، ثبت‌نام عمومی، فعال‌سازی فوری نشست و ورود | Vue Router + `RegisterView` + `LoginView` + `/api/v1/auth/register` + PostgreSQL | `tests/e2e/uj01-uj02-guest-auth.e2e.spec.ts` |
| **UJ-02** | کاربر مهمان / دارای حساب | فراموشی رمز عبور، صدور توکن یک‌بارمصرف، بازنشانی رمز و ابطال نشست‌های قبلی | `ForgotPasswordView` + `/api/v1/auth/forgot-password` + `/reset-password` + DB | `tests/e2e/uj01-uj02-guest-auth.e2e.spec.ts` |
| **UJ-03** | متقاضی اسکان (`user`) | مرور کاتالوگ، فیلتر اتاق‌ها، ذخیره پیش‌نویس، جلوگیری از درخواست تکراری (`409`)، ارسال، تکمیل مدارک (`resubmit`) و انصراف (`withdraw`) | `ResidentCatalogTab` + `ResidentRequestsTab` + `/api/v1/catalog/rooms` + `/api/v1/resident/requests*` | `tests/e2e/uj03-uj04-resident-portal.e2e.spec.ts` |
| **UJ-04** | ساکن خوابگاه (`user`) | مشاهده اسکان فعال، برگه چاپی اسکان، صورت‌حساب‌های شهریه، ثبت گزارش خرابی، اعلان‌ها و تنظیمات پروفایل/امنیت | `ResidentRequestsTab` + `AdmissionSlipModal` + `MaintenanceTicketsTab` + `NotificationsTab` + `ProfileSettingsTab` | `tests/e2e/uj03-uj04-resident-portal.e2e.spec.ts` |
| **UJ-05** | مدیر خوابگاه (`manager`) | نمای کلی و هشدارهای SLA، کنترل دسترسی بلوک (`403` خارج از حیطه)، چرخه کامل اسکان (`claim` تا `check_out`)، پیشنهاد هوشمند تخت، جلوگیری از رزرو همزمان (`409`)، لیست انتظار، لغو و انقضای SLA | `AdminOverviewTab` + `AdminRequestsTab` + `rankAvailableBeds` + `/api/v1/admin/requests*` | `tests/e2e/uj05-uj06-manager-operations.e2e.spec.ts` |
| **UJ-06** | مدیر خوابگاه (`manager`) | مدیریت اتاق و تخت (ایجاد اتاق، وضعیت تعمیر تخت)، صدور و تسویه صورت‌حساب مالی، پیگیری و بستن تیکت تعمیرات و بازگشایی خودکار تخت | `AdminRoomsTab` + `AdminPaymentsTab` + `MaintenanceTicketsTab` + `/api/v1/admin/{rooms,beds,payments,maintenance}` | `tests/e2e/uj05-uj06-manager-operations.e2e.spec.ts` |
| **UJ-07** | مدیر سامانه (`admin`) | حکمرانی بلوک‌ها (ساخت، محافظت بایگانی `409`، بایگانی)، مدیریت نقش و محدوده بلوک کاربران، تعلیق/فعال‌سازی، محافظت تنزل خود (`409`)، ممیزی صفحه‌بندی‌شده و گزارش‌ها + CSV امن | `AdminResidentsTab` + `AdminAuditTab` + `AdminReportsTab` + `/api/v1/admin/{blocks,users,audit,reports}` | `tests/e2e/uj07-admin-governance.e2e.spec.ts` |
| **UJ-08** | همه کاربران (`All`) | چرخش توکن تازه‌سازی (`Refresh Token Rotation`) و کشف سوءاستفاده (`Token Reuse`)، محدودیت نرخ (`429`)، تغییر زبان هدر (`FA/EN`) و جهت `RTL/LTR`، و خروج امن | `DashboardView` + `i18n` + `/api/v1/auth/{refresh,logout,login}` | `tests/e2e/uj08-session-security-i18n.e2e.spec.ts` |

---

## ۲. شرح گام‌به‌گام سفرهای کاربری

### UJ-01: ثبت‌نام کاربر جدید و محافظت مسیر (Guest)
- **پیش‌شرط:** کاربر وارد نشده است (`phase = guest`).
- **گام‌ها:**
  1. تلاش برای باز کردن `/dashboard` باعث هدایت خودکار به `/login?redirect=/dashboard` می‌شود.
  2. کاربر به `/register` می‌رود و نام، ایمیل، شماره تماس، رمز عبور قوی و پذیرش قوانین را تکمیل می‌کند.
  3. فرم با اعتبارسنجی کلاینت (`registerSchema`) و سرور (`POST /api/v1/auth/register`) حساب جدید را با نقش پیش‌فرض `user` در PostgreSQL ثبت می‌کند و کوکی `HttpOnly` تازه‌سازی را ست می‌کند.
  4. ثبت‌نام تکراری با همان ایمیل خطای `409 email_already_registered` برمی‌گرداند.
  5. کاربر به صورت خودکار وارد `/dashboard` (نمای پورتال ساکنان) می‌شود.

### UJ-02: بازیابی و بازنشانی رمز عبور (Account Recovery)
- **پیش‌شرط:** حساب کاربری فعال در سیستم وجود دارد و نشست فعالی دارد.
- **گام‌ها:**
  1. کاربر در مسیر `/forgot-password` ایمیل خود را ارسال می‌کند (`POST /api/v1/auth/forgot-password`).
  2. سرور یک توکن یک‌بارمصرف با انقضای ۳۰ دقیقه صادر کرده و هش SHA-256 آن را ذخیره می‌کند (پاسخ برای ایمیل‌های ناموجود هم یکسان است تا افشای حساب رخ ندهد).
  3. کاربر با ثبت توکن و رمز جدید (`POST /api/v1/auth/reset-password`) رمز را تغییر می‌دهد؛ تمام نشست‌های قبلی کاربر به صورت تراکنشی باطل می‌شوند.
  4. ورود با رمز قدیمی با `401` رد و ورود با رمز جدید موفق می‌شود؛ استفاده مجدد از همان توکن بازیابی `400 invalid_reset_token` می‌دهد.

### UJ-03: ثبت درخواست اسکان، تکمیل مدارک و انصراف (Applicant / Resident)
- **پیش‌شرط:** متقاضی با نقش `user` وارد داشبورد شده است.
- **گام‌ها:**
  1. مرور کاتالوگ خوابگاه‌ها (`GET /api/v1/catalog/rooms`) با فیلتر بلوک، سیاست جنسیت، سقف شهریه و فقط اتاق‌های دارای تخت آزاد.
  2. ثبت درخواست اسکان به صورت پیش‌نویس (`mode: 'draft'`).
  3. تلاش برای ثبت درخواست دوم فعال در همان بلوک با `409 duplicate_active_request` متوقف می‌شود.
  4. متقاضی پیش‌نویس را ارسال نهایی می‌کند (`POST /api/v1/resident/requests/:id/submit`)؛ وضعیت به `submitted` تغییر کرده و اعلان و لاگ ممیزی ثبت می‌شود.
  5. پس از درخواست تکمیل مدارک توسط سرپرست (`info_requested`)، متقاضی توضیحات تکمیلی را ارسال مجدد می‌کند (`resubmit`) تا پرونده دوباره به `submitted` بازگردد.
  6. در یک درخواست پیش‌نویس یا در جریان دیگر، متقاضی امکان انصراف (`withdraw`) دارد که وضعیت را به `withdrawn` منتقل می‌کند.

### UJ-04: اقامت فعال، چاپ برگه پذیرش، شهریه، تعمیرات، اعلان و امنیت حساب (Resident)
- **پیش‌شرط:** ساکن دارای تخت رزرو یا اشغال‌شده فعال است.
- **گام‌ها:**
  1. در `ResidentRequestsTab` کارت اسکان فعال نمایش داده می‌شود و کاربر مودال «چاپ برگه اسکان» (`AdmissionSlipModal`) را باز می‌کند.
  2. در بخش صورت‌حساب‌ها (`GET /api/v1/resident/payments`) مجموع مبالغ پرداخت‌شده و معوق خود را مشاهده می‌کند.
  3. ساکن بدون تخت فعال اجازه ثبت تیکت تعمیرات ندارد (`403 no_active_residency`)، اما ساکن دارای اقامت فعال می‌تواند خرابی را گزارش دهد (`POST /api/v1/resident/maintenance`) و فهرست تیکت‌های خود را ببیند.
  4. در `NotificationsTab` اعلان‌های خوانده‌نشده را بررسی کرده و با `markRead` یا `markAllRead` شمارنده را به‌روزرسانی می‌کند.
  5. در `ProfileSettingsTab` نام و تلفن را ویرایش کرده (`PATCH /api/v1/auth/profile`)، رمز عبور را تغییر می‌دهد (`POST /api/v1/auth/change-password`) و نشست‌های فعال دیگر را لغو می‌کند.

### UJ-05: عملیات مدیر خوابگاه، محدودیت بلوک و چرخه کامل تخت (Dormitory Manager)
- **پیش‌شرط:** مدیر با نقش `manager` و `managed_block_ids = ['block-sarv', 'block-bahar']` وارد شده است.
- **گام‌ها:**
  1. مشاهده KPIها و `sla_alerts` در `AdminOverviewTab` (`GET /api/v1/admin/overview`).
  2. **تست منفی RBAC و محدوده بلوک:** مدیر نمی‌تواند درخواست، اتاق، تخت، پرداخت یا تیکت تعمیرات مربوط به `block-sepidar` را تغییر دهد (`403 forbidden`) و به بخش‌های ویژه ادمین (`/admin/audit`، `POST /admin/blocks`، `PATCH /admin/users/:id`) دسترسی ندارد (`403`).
  3. **چرخه کامل پرونده در بلوک مجاز:** `claim` -> `request_info` -> (ارسال مجدد متقاضی) -> `approve` -> انتخاب اولین تخت پیشنهادی با `rankAvailableBeds` -> `allocate` (تخت `reserved` می‌شود) -> تلاش موازی برای تخصیص همان تخت به درخواست دیگر با `409 bed_unavailable` مسدود می‌شود.
  4. ادامه چرخه: `check_in` (تخت `occupied`) -> `extend` (+۲ ماه) -> `transfer` به تخت آزاد دیگر (تخت قبلی `available` و تخت جدید `occupied`) -> `check_out` (`completed` و آزادسازی تخت).
  5. مدیریت استثناها: انتقال به `waitlist`، لغو رزرو (`cancel`) و پاک‌سازی خودکار رزروهای منقضی‌شده (`POST /api/v1/admin/requests/expire-stale`).

### UJ-06: مدیریت اتاق‌ها، امور مالی و تیکت‌های تعمیرات (Dormitory Manager)
- **پیش‌شرط:** مدیر به بلوک‌های مجاز خود دسترسی دارد.
- **گام‌ها:**
  1. ایجاد اتاق جدید در `block-bahar` (`POST /api/v1/admin/rooms`)، ویرایش شهریه (`PATCH /api/v1/admin/rooms/:id`) و تغییر وضعیت یکی از تخت‌ها به `maintenance`.
  2. ثبت صورت‌حساب شهریه (`POST /api/v1/admin/payments`) برای یک پرونده اسکان فعال و تسویه آن (`PATCH /api/v1/admin/payments/:id` به `paid`) که مستقیماً در مجموع پرداختی‌ها منعکس می‌شود.
  3. ثبت و به‌روزرسانی تیکت تعمیرات (`POST/PATCH /api/v1/admin/maintenance`) با قفل تخت و سپس بستن تیکت (`resolved` با `reopen_bed: true`) که وضعیت تخت را به صورت خودکار به `available` برمی‌گرداند.

### UJ-07: حکمرانی سامانه، مدیریت کاربران، ممیزی و گزارش‌ها (System Admin)
- **پیش‌شرط:** ادمین (`admin@sara.ir`) وارد شده است.
- **گام‌ها:**
  1. ایجاد یک بلوک جدید (`POST /api/v1/admin/blocks`)، اطمینان از مسدود بودن بایگانی بلوک دارای ساکن فعال (`409 block_has_active_residents`) و بایگانی موفق بلوک جدیدِ خالی (`archived: true`).
  2. تغییر نقش کاربر به `manager` و اختصاص `managed_block_ids`، تعلیق حساب کاربر (ورود کاربر معلق با `401` رد می‌شود)، فعال‌سازی مجدد و بررسی محافظت در برابر تنزل یا تعلیق خود (`409`).
  3. فیلتر نوع، بازه تاریخ، جستجو و صفحه‌بندی گزارش فعالیت‌ها (`GET /api/v1/admin/audit?type=...&page=...&page_size=...`).
  4. بررسی گزارش مدیریتی (`GET /api/v1/admin/reports` شامل `collected_payments_toman` و `pending_payments_toman`) و دریافت خروجی CSV (`GET /api/v1/admin/reports/export.csv`) با کاراکتر BOM و ایمن‌سازی فرمول‌های اکسل (`=`, `+`, `-`, `@`).

### UJ-08: امنیت چرخش توکن، محدودیت نرخ، تغییر زبان UI و خروج (All Users)
- **پیش‌شرط:** کاربر معتبر لاگین کرده است.
- **گام‌ها:**
  1. فراخوانی `POST /api/v1/auth/refresh` توکن تازه‌سازی را می‌چرخاند و کوکی جدید صادر می‌کند؛ ارسال مجدد توکن قبلی باعث شناسایی Reuse و ابطال کل خانواده نشست می‌شود (`401` برای توکن جدید هم برگردانده می‌شود).
  2. ارسال درخواست‌های پیاپی ورود بیش از حد مجاز با `429 rate_limited` و هدر `Retry-After` مسدود می‌شود.
  3. کلیک روی دکمه تغییر زبان در هدر `DashboardView` زبان رابط را بین `fa-IR` (`dir="rtl"`) و `en-US` (`dir="ltr"`) جابه‌جا می‌کند.
  4. خروج از سیستم (`POST /api/v1/auth/logout`) کوکی و خانواده نشست را باطل و کاربر را به `/login` هدایت می‌کند.
