import crypto from 'node:crypto'

import { count } from 'drizzle-orm'

import { db } from './index.ts'
import {
  auditLogs,
  beds,
  blocks,
  maintenanceTickets,
  notifications,
  payments,
  requests,
  rooms,
  users,
} from './schema.ts'

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${derived}`
}

function hoursAgo(h: number): Date {
  return new Date(Date.now() - h * 60 * 60 * 1000)
}

function daysAgo(d: number): Date {
  return new Date(Date.now() - d * 24 * 60 * 60 * 1000)
}

let seedPromise: Promise<void> | null = null

export function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null
      throw err
    })
  }
  return seedPromise
}

async function runSeed(): Promise<void> {
  const existing = await db.select({ total: count() }).from(users)
  if ((existing[0]?.total ?? 0) > 0) {
    await ensureOperationalSeeded()
    return
  }

  const demoUsers = [
    {
      id: '0190f1b0-0000-7000-8000-000000000001',
      email: 'resident@sara.ir',
      passwordHash: hashPassword('Resident12345!'),
      fullName: 'سارا محمدی',
      phone: '09123456789',
      role: 'user' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(45),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000002',
      email: 'manager@sara.ir',
      passwordHash: hashPassword('Manager12345!'),
      fullName: 'رضا کریمی',
      phone: '09121112233',
      role: 'manager' as const,
      status: 'active' as const,
      managedBlockIds: ['block-sarv', 'block-bahar'],
      createdAt: daysAgo(90),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000003',
      email: 'admin@sara.ir',
      passwordHash: hashPassword('Admin12345!'),
      fullName: 'مریم کاظمی (مدیر سامانه)',
      phone: '09120001122',
      role: 'admin' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(120),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000004',
      email: 'narges.ahmadi@sara.ir',
      passwordHash: hashPassword('Resident12345!'),
      fullName: 'نرگس احمدی',
      phone: '09124445566',
      role: 'user' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(32),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000005',
      email: 'amir.hosseini@sara.ir',
      passwordHash: hashPassword('Resident12345!'),
      fullName: 'امیرحسین حسینی',
      phone: '09125556677',
      role: 'user' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(28),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000006',
      email: 'parisa.moradi@sara.ir',
      passwordHash: hashPassword('Resident12345!'),
      fullName: 'پریسا مرادی',
      phone: '09126667788',
      role: 'user' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(21),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000007',
      email: 'mahdi.jafari@sara.ir',
      passwordHash: hashPassword('Resident12345!'),
      fullName: 'مهدی جعفری',
      phone: '09127778899',
      role: 'user' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(15),
    },
    {
      id: '0190f1b0-0000-7000-8000-000000000008',
      email: 'zahra.nazari@sara.ir',
      passwordHash: hashPassword('Resident12345!'),
      fullName: 'زهرا نظری',
      phone: '09128889900',
      role: 'user' as const,
      status: 'active' as const,
      managedBlockIds: [] as string[],
      createdAt: daysAgo(10),
    },
  ]

  await db.insert(users).values(demoUsers).onConflictDoNothing()

  const demoBlocks = [
    {
      id: 'block-bahar',
      name: 'بلوک بهار (ساختمان الف)',
      code: 'A',
      genderPolicy: 'female' as const,
      supervisorName: 'خانم شریفی',
      floors: 3,
      rules: 'ورود و خروج تا ساعت ۲۲:۳۰؛ رعایت سکوت در سالن مطالعه طبقه اول.',
      archived: false,
    },
    {
      id: 'block-sarv',
      name: 'بلوک سرو (ساختمان ب)',
      code: 'B',
      genderPolicy: 'male' as const,
      supervisorName: 'آقای کریمی',
      floors: 3,
      rules: 'همراه داشتن کارت تردد خوابگاه الزامی است؛ ساعت سکوت از ۲۳:۰۰.',
      archived: false,
    },
    {
      id: 'block-sepidar',
      name: 'بلوک سپیدار (ویژه تحصیلات تکمیلی)',
      code: 'C',
      genderPolicy: 'female' as const,
      supervisorName: 'خانم رضایی',
      floors: 2,
      rules: 'ویژه دانشجویان ارشد و دکتری؛ حفظ آرامش ۲۴ ساعته در راهروها.',
      archived: false,
    },
  ]

  await db.insert(blocks).values(demoBlocks).onConflictDoNothing()

  const demoRooms = [
    {
      id: 'room-a101',
      blockId: 'block-bahar',
      roomNumber: '۱۰۱',
      floor: 1,
      monthlyFeeToman: 3200000,
      notes: 'چهار تخته · نورگیر جنوبی · یخچال اختصاصی',
      outOfService: false,
    },
    {
      id: 'room-a102',
      blockId: 'block-bahar',
      roomNumber: '۱۰۲',
      floor: 1,
      monthlyFeeToman: 3500000,
      notes: 'سه تخته · نزدیک سالن مطالعه',
      outOfService: false,
    },
    {
      id: 'room-a201',
      blockId: 'block-bahar',
      roomNumber: '۲۰۱',
      floor: 2,
      monthlyFeeToman: 4100000,
      notes: 'دو تخته آرام · مناسب کارشناسی ارشد',
      outOfService: false,
    },
    {
      id: 'room-b101',
      blockId: 'block-sarv',
      roomNumber: '۱۰۱',
      floor: 1,
      monthlyFeeToman: 3100000,
      notes: 'چهار تخته · طبقه همکف',
      outOfService: false,
    },
    {
      id: 'room-b202',
      blockId: 'block-sarv',
      roomNumber: '۲۰۲',
      floor: 2,
      monthlyFeeToman: 3600000,
      notes: 'سه تخته · بالکن‌دار',
      outOfService: false,
    },
    {
      id: 'room-c101',
      blockId: 'block-sepidar',
      roomNumber: '۳۰۱',
      floor: 1,
      monthlyFeeToman: 4800000,
      notes: 'دو تخته مستر · میز مطالعه مستقل',
      outOfService: false,
    },
    {
      id: 'room-c102',
      blockId: 'block-sepidar',
      roomNumber: '۳۰۲',
      floor: 2,
      monthlyFeeToman: 4800000,
      notes: 'دو تخته مستر · طبقه دوم',
      outOfService: false,
    },
  ]

  await db.insert(rooms).values(demoRooms).onConflictDoNothing()

  const demoBeds = [
    {
      id: 'bed-a101-1',
      roomId: 'room-a101',
      label: 'تخت ۱',
      status: 'occupied' as const,
      occupantUserId: '0190f1b0-0000-7000-8000-000000000001',
      occupantName: 'سارا محمدی',
      requestId: 'req-1035',
    },
    {
      id: 'bed-a101-2',
      roomId: 'room-a101',
      label: 'تخت ۲',
      status: 'occupied' as const,
      occupantUserId: '0190f1b0-0000-7000-8000-000000000004',
      occupantName: 'نرگس احمدی',
      requestId: 'req-1036',
    },
    { id: 'bed-a101-3', roomId: 'room-a101', label: 'تخت ۳', status: 'available' as const },
    { id: 'bed-a101-4', roomId: 'room-a101', label: 'تخت ۴', status: 'available' as const },
    {
      id: 'bed-a102-1',
      roomId: 'room-a102',
      label: 'تخت ۱',
      status: 'occupied' as const,
      occupantUserId: '0190f1b0-0000-7000-8000-000000000006',
      occupantName: 'پریسا مرادی',
      requestId: 'req-1037',
    },
    {
      id: 'bed-a102-2',
      roomId: 'room-a102',
      label: 'تخت ۲',
      status: 'reserved' as const,
      occupantUserId: '0190f1b0-0000-7000-8000-000000000008',
      occupantName: 'زهرا نظری',
      requestId: 'req-1038',
    },
    { id: 'bed-a102-3', roomId: 'room-a102', label: 'تخت ۳', status: 'maintenance' as const },
    {
      id: 'bed-a201-1',
      roomId: 'room-a201',
      label: 'تخت ۱',
      status: 'occupied' as const,
      occupantName: 'مهسا شجاعی',
      requestId: 'req-1031',
    },
    { id: 'bed-a201-2', roomId: 'room-a201', label: 'تخت ۲', status: 'available' as const },
    {
      id: 'bed-b101-1',
      roomId: 'room-b101',
      label: 'تخت ۱',
      status: 'occupied' as const,
      occupantUserId: '0190f1b0-0000-7000-8000-000000000005',
      occupantName: 'امیرحسین حسینی',
      requestId: 'req-1032',
    },
    {
      id: 'bed-b101-2',
      roomId: 'room-b101',
      label: 'تخت ۲',
      status: 'occupied' as const,
      occupantUserId: '0190f1b0-0000-7000-8000-000000000007',
      occupantName: 'مهدی جعفری',
      requestId: 'req-1033',
    },
    { id: 'bed-b101-3', roomId: 'room-b101', label: 'تخت ۳', status: 'available' as const },
    { id: 'bed-b101-4', roomId: 'room-b101', label: 'تخت ۴', status: 'available' as const },
    {
      id: 'bed-b202-1',
      roomId: 'room-b202',
      label: 'تخت ۱',
      status: 'occupied' as const,
      occupantName: 'کیانوش طاهری',
      requestId: 'req-1030',
    },
    {
      id: 'bed-b202-2',
      roomId: 'room-b202',
      label: 'تخت ۲',
      status: 'reserved' as const,
      occupantName: 'سینا فرهادی',
      requestId: 'req-1039',
    },
    { id: 'bed-b202-3', roomId: 'room-b202', label: 'تخت ۳', status: 'available' as const },
    {
      id: 'bed-c101-1',
      roomId: 'room-c101',
      label: 'تخت ۱',
      status: 'occupied' as const,
      occupantName: 'هستی بهرامی',
      requestId: 'req-1029',
    },
    { id: 'bed-c101-2', roomId: 'room-c101', label: 'تخت ۲', status: 'available' as const },
    { id: 'bed-c102-1', roomId: 'room-c102', label: 'تخت ۱', status: 'available' as const },
    { id: 'bed-c102-2', roomId: 'room-c102', label: 'تخت ۲', status: 'maintenance' as const },
  ]

  await db.insert(beds).values(demoBeds).onConflictDoNothing()

  const demoRequests = [
    {
      id: 'req-1042',
      trackingCode: 'SR-1042',
      applicantUserId: null,
      applicantName: 'الهام سلیمانی',
      applicantEmail: 'elham.soleimani@example.com',
      applicantPhone: '09123987412',
      nationalCode: '0021458796',
      universityOrOrg: 'دانشگاه تهران — کارشناسی ارشد معماری',
      preferredBlockId: 'block-bahar',
      status: 'submitted' as const,
      assignedBedId: null,
      managerNote: 'درخواست اسکان برای نیم‌سال اول؛ متقاضی اتاق آرام دو یا سه تخته.',
      desiredMonths: 9,
      isWaitlisted: false,
      createdAt: hoursAgo(2),
      updatedAt: hoursAgo(2),
    },
    {
      id: 'req-1041',
      trackingCode: 'SR-1041',
      applicantUserId: null,
      applicantName: 'حسین رضوان‌فر',
      applicantEmail: 'hossein.rezvan@example.com',
      applicantPhone: '09134561234',
      nationalCode: '1284569321',
      universityOrOrg: 'دانشگاه صنعتی شریف — مهندسی برق',
      preferredBlockId: 'block-sarv',
      status: 'submitted' as const,
      assignedBedId: null,
      managerNote: 'نیاز به تحویل فوری تخت تا پایان هفته.',
      desiredMonths: 4,
      isWaitlisted: false,
      createdAt: hoursAgo(5),
      updatedAt: hoursAgo(5),
    },
    {
      id: 'req-1040',
      trackingCode: 'SR-1040',
      applicantUserId: null,
      applicantName: 'فاطمه خسروی',
      applicantEmail: 'fatemeh.khosravi@example.com',
      applicantPhone: '09192233445',
      nationalCode: '0019874563',
      universityOrOrg: 'دانشگاه شهید بهشتی — حقوق',
      preferredBlockId: 'block-sepidar',
      status: 'under_review' as const,
      assignedBedId: null,
      managerNote: 'مدارک اشتغال به تحصیل در حال بررسی است.',
      desiredMonths: 6,
      isWaitlisted: false,
      createdAt: hoursAgo(14),
      updatedAt: hoursAgo(4),
    },
    {
      id: 'req-1039',
      trackingCode: 'SR-1039',
      applicantUserId: null,
      applicantName: 'سینا فرهادی',
      applicantEmail: 'sina.farhadi@example.com',
      applicantPhone: '09153344556',
      nationalCode: '0923451234',
      universityOrOrg: 'دانشگاه علم و صنعت — مهندسی کامپیوتر',
      preferredBlockId: 'block-sarv',
      status: 'allocated' as const,
      assignedBedId: 'bed-b202-2',
      managerNote: 'تخت رزرو شد؛ منتظر مراجعه جهت تحویل کلید.',
      desiredMonths: 4,
      isWaitlisted: false,
      reservationExpiresAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      createdAt: daysAgo(2),
      updatedAt: hoursAgo(9),
    },
    {
      id: 'req-1038',
      trackingCode: 'SR-1038',
      applicantUserId: '0190f1b0-0000-7000-8000-000000000008',
      applicantName: 'زهرا نظری',
      applicantEmail: 'zahra.nazari@sara.ir',
      applicantPhone: '09128889900',
      nationalCode: '0023459871',
      universityOrOrg: 'دانشگاه علامه طباطبایی — مدیریت',
      preferredBlockId: 'block-bahar',
      status: 'allocated' as const,
      assignedBedId: 'bed-a102-2',
      managerNote: 'رزرو قطعی انجام شد.',
      desiredMonths: 9,
      isWaitlisted: false,
      reservationExpiresAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      createdAt: daysAgo(3),
      updatedAt: hoursAgo(18),
    },
    {
      id: 'req-1034',
      trackingCode: 'SR-1034',
      applicantUserId: null,
      applicantName: 'نیلوفر قاسمی',
      applicantEmail: 'niloufar.ghasemi@example.com',
      applicantPhone: '09351122334',
      nationalCode: '0018765432',
      universityOrOrg: 'دانشگاه هنر — طراحی صنعتی',
      preferredBlockId: 'block-bahar',
      status: 'approved' as const,
      assignedBedId: null,
      managerNote: 'تأیید نهایی شده — آماده تخصیص تخت خالی.',
      desiredMonths: 4,
      isWaitlisted: false,
      createdAt: daysAgo(4),
      updatedAt: daysAgo(1),
    },
    {
      id: 'req-1033b',
      trackingCode: 'SR-1033B',
      applicantUserId: null,
      applicantName: 'محمدامین زارعی',
      applicantEmail: 'amin.zarei@example.com',
      applicantPhone: '09178899001',
      nationalCode: '2298745612',
      universityOrOrg: 'دانشگاه امیرکبیر — مکانیک',
      preferredBlockId: 'block-sarv',
      status: 'info_requested' as const,
      assignedBedId: null,
      managerNote: 'لطفاً معرفی‌نامه یا کارت دانشجویی جدید را ارسال کنید.',
      desiredMonths: 4,
      isWaitlisted: false,
      createdAt: daysAgo(5),
      updatedAt: daysAgo(2),
    },
    {
      id: 'req-1035',
      trackingCode: 'SR-1035',
      applicantUserId: '0190f1b0-0000-7000-8000-000000000001',
      applicantName: 'سارا محمدی',
      applicantEmail: 'resident@sara.ir',
      applicantPhone: '09123456789',
      nationalCode: '0016543210',
      universityOrOrg: 'دانشگاه تهران — علوم پایه',
      preferredBlockId: 'block-bahar',
      status: 'checked_in' as const,
      assignedBedId: 'bed-a101-1',
      managerNote: 'تحویل اتاق و کلید انجام شد.',
      desiredMonths: 9,
      isWaitlisted: false,
      createdAt: daysAgo(15),
      updatedAt: daysAgo(12),
      checkedInAt: daysAgo(12),
    },
    {
      id: 'req-1032',
      trackingCode: 'SR-1032',
      applicantUserId: '0190f1b0-0000-7000-8000-000000000005',
      applicantName: 'امیرحسین حسینی',
      applicantEmail: 'amir.hosseini@sara.ir',
      applicantPhone: '09125556677',
      nationalCode: '0014567890',
      universityOrOrg: 'دانشگاه صنعتی شریف — فیزیک',
      preferredBlockId: 'block-sarv',
      status: 'checked_in' as const,
      assignedBedId: 'bed-b101-1',
      managerNote: 'ساکن فعال بلوک سرو.',
      desiredMonths: 9,
      isWaitlisted: false,
      createdAt: daysAgo(22),
      updatedAt: daysAgo(20),
      checkedInAt: daysAgo(20),
    },
  ]

  await db.insert(requests).values(demoRequests).onConflictDoNothing()

  await db
    .insert(notifications)
    .values([
      {
        id: 'notif-1',
        userId: '0190f1b0-0000-7000-8000-000000000001',
        title: 'اقامت فعال در بلوک بهار',
        body: 'تخت ۱ اتاق ۱۰۱ در بلوک بهار به نام شما ثبت و تحویل شده است.',
        type: 'success',
        isRead: false,
        createdAt: daysAgo(12),
      },
      {
        id: 'notif-2',
        userId: '0190f1b0-0000-7000-8000-000000000003',
        title: '۲ درخواست جدید در صف بررسی',
        body: 'درخواست‌های SR-1042 و SR-1041 منتظر بررسی و تصمیم‌گیری هستند.',
        type: 'info',
        isRead: false,
        createdAt: hoursAgo(2),
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(auditLogs)
    .values([
      {
        id: crypto.randomUUID(),
        timestamp: hoursAgo(9),
        actorId: '0190f1b0-0000-7000-8000-000000000002',
        actorName: 'رضا کریمی',
        actorRole: 'manager',
        action: 'request.allocated',
        targetType: 'request',
        targetId: 'req-1039',
        summary: 'تخصیص تخت ۲ اتاق ۲۰۲ بلوک سرو به سینا فرهادی (SR-1039)',
      },
      {
        id: crypto.randomUUID(),
        timestamp: hoursAgo(18),
        actorId: '0190f1b0-0000-7000-8000-000000000003',
        actorName: 'مریم کاظمی (مدیر سامانه)',
        actorRole: 'admin',
        action: 'request.allocated',
        targetType: 'request',
        targetId: 'req-1038',
        summary: 'تخصیص تخت ۲ اتاق ۱۰۲ بلوک بهار به زهرا نظری (SR-1038)',
      },
      {
        id: crypto.randomUUID(),
        timestamp: daysAgo(1),
        actorId: '0190f1b0-0000-7000-8000-000000000003',
        actorName: 'مریم کاظمی (مدیر سامانه)',
        actorRole: 'admin',
        action: 'request.approved',
        targetType: 'request',
        targetId: 'req-1034',
        summary: 'تأیید نهایی درخواست اسکان نیلوفر قاسمی (SR-1034)',
      },
      {
        id: crypto.randomUUID(),
        timestamp: daysAgo(2),
        actorId: '0190f1b0-0000-7000-8000-000000000002',
        actorName: 'رضا کریمی',
        actorRole: 'manager',
        action: 'bed.maintenance',
        targetType: 'bed',
        targetId: 'bed-a102-3',
        summary: 'تغییر وضعیت تخت ۳ اتاق ۱۰۲ بلوک بهار به در حال تعمیر',
      },
      {
        id: crypto.randomUUID(),
        timestamp: daysAgo(12),
        actorId: '0190f1b0-0000-7000-8000-000000000003',
        actorName: 'مریم کاظمی (مدیر سامانه)',
        actorRole: 'admin',
        action: 'request.checked_in',
        targetType: 'request',
        targetId: 'req-1035',
        summary: 'ثبت ورود و تحویل تخت ۱ اتاق ۱۰۱ بلوک بهار به سارا محمدی',
      },
    ])
    .onConflictDoNothing()

  await ensureOperationalSeeded()
}

async function ensureOperationalSeeded(): Promise<void> {
  const [payCount, maintCount] = await Promise.all([
    db.select({ total: count() }).from(payments),
    db.select({ total: count() }).from(maintenanceTickets),
  ])

  if ((payCount[0]?.total ?? 0) === 0) {
    await db
      .insert(payments)
      .values([
        {
          id: 'pay-1001',
          requestId: 'req-1035',
          userId: '0190f1b0-0000-7000-8000-000000000001',
          residentName: 'سارا محمدی',
          blockId: 'block-bahar',
          amountToman: 3200000,
          periodLabel: 'آذر ۱۴۰۵',
          paymentMethod: 'card',
          status: 'paid',
          referenceCode: 'TRX-849201',
          notes: 'پرداخت کامل شهریه ماه اول',
          recordedBy: 'مریم کاظمی (مدیر سامانه)',
          paidAt: daysAgo(10),
          dueDate: daysAgo(5),
        },
        {
          id: 'pay-1002',
          requestId: 'req-1032',
          userId: '0190f1b0-0000-7000-8000-000000000005',
          residentName: 'امیرحسین حسینی',
          blockId: 'block-sarv',
          amountToman: 3100000,
          periodLabel: 'آذر ۱۴۰۵',
          paymentMethod: 'transfer',
          status: 'overdue',
          referenceCode: '',
          notes: 'در انتظار واریز قسط ماه جاری',
          recordedBy: 'رضا کریمی',
          paidAt: null,
          dueDate: daysAgo(2),
        },
        {
          id: 'pay-1003',
          requestId: 'req-1038',
          userId: '0190f1b0-0000-7000-8000-000000000008',
          residentName: 'زهرا نظری',
          blockId: 'block-bahar',
          amountToman: 3500000,
          periodLabel: 'ودیعه و ماه اول',
          paymentMethod: 'transfer',
          status: 'pending',
          referenceCode: '',
          notes: 'سررسید همزمان با تحویل کلید',
          recordedBy: 'مریم کاظمی (مدیر سامانه)',
          paidAt: null,
          dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        },
      ])
      .onConflictDoNothing()
  }

  if ((maintCount[0]?.total ?? 0) === 0) {
    await db
      .insert(maintenanceTickets)
      .values([
        {
          id: 'mnt-1001',
          blockId: 'block-bahar',
          roomId: 'room-a102',
          bedId: 'bed-a102-3',
          reportedByUserId: '0190f1b0-0000-7000-8000-000000000002',
          reportedByName: 'رضا کریمی',
          title: 'تعمیر قفل کمد و لولای تخت ۳',
          description: 'تخت ۳ اتاق ۱۰۲ به دلیل خرابی لولا موقتاً در وضعیت تعمیرات قرار دارد.',
          priority: 'high',
          status: 'in_progress',
          createdAt: daysAgo(2),
          updatedAt: hoursAgo(6),
        },
        {
          id: 'mnt-1002',
          blockId: 'block-sepidar',
          roomId: 'room-c102',
          bedId: 'bed-c102-2',
          reportedByUserId: '0190f1b0-0000-7000-8000-000000000003',
          reportedByName: 'مریم کاظمی (مدیر سامانه)',
          title: 'سرویس فن کویل و روشنایی میز مطالعه',
          description: 'نیاز به تعویض لامپ LED و هواگیری رادیاتور پیش از تخصیص تخت.',
          priority: 'medium',
          status: 'open',
          createdAt: daysAgo(1),
          updatedAt: daysAgo(1),
        },
      ])
      .onConflictDoNothing()
  }
}
