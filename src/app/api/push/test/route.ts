import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { pushSubscriptions } from '@/db/schema';
import { pickDailyMotivationSnippet, sendWebPushToSub } from '@/lib/push';

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
    const endpoint = body?.endpoint?.trim();
    if (!endpoint) {
      return NextResponse.json(
        { error: 'ابتدا یادآور روزانه را روی این دستگاه فعال کن.' },
        { status: 400 }
      );
    }

    const rows = await db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .limit(1);

    const sub = rows[0];
    if (!sub) {
      return NextResponse.json(
        { error: 'اشتراک نوتیفیکیشن پیدا نشد. لطفاً یک بار خاموش و روشن کن.' },
        { status: 404 }
      );
    }

    const { wordSnippet } = await pickDailyMotivationSnippet();
    const outcome = await sendWebPushToSub(sub, {
      title: '🔔 نوتیفیکیشن DeutschKart فعال شد!',
      body: wordSnippet
        ? `از این به بعد سر ساعت‌های انتخابت یادت می‌اندازم! لغت هدیه الان: ${wordSnippet}`
        : 'عالیه! از این به بعد هر روز ساعت ۸ صبح و ۶ عصر یادت می‌اندازم آلمانی تمرین کنی 🇩🇪',
      url: '/learn',
      tag: `dk-test-${Date.now()}`,
    });

    if (outcome === 'sent') {
      return NextResponse.json({ ok: true });
    }
    if (outcome === 'expired') {
      return NextResponse.json(
        { error: 'اشتراک این دستگاه منقضی شده بود؛ لطفاً دوباره روی دکمه فعال‌سازی بزن.' },
        { status: 410 }
      );
    }
    return NextResponse.json(
      { error: 'ارسال نوتیفیکیشن با خطا مواجه شد. مطمئن شو نوتیفیکیشن گوشی برای برنامه مجاز است.' },
      { status: 500 }
    );
  } catch (err) {
    console.error('POST /api/push/test error:', err);
    return NextResponse.json({ error: 'خطا در ارسال نوتیفیکیشن تستی' }, { status: 500 });
  }
}
