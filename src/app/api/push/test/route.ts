import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { pushSubscriptions } from '@/db/schema';
import { getCurrentUser } from '@/lib/auth';
import {
  buildStarredWordsNotification,
  getLocalDateAndHour,
  pickWordsForUserNotification,
  sendWebPushToSub,
} from '@/lib/push';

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
        userId: pushSubscriptions.userId,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
        timezone: pushSubscriptions.timezone,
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

    const user = await getCurrentUser();
    const effectiveUserId = user?.id ?? sub.userId ?? null;

    if (user && sub.userId !== user.id) {
      await db
        .update(pushSubscriptions)
        .set({ userId: user.id, updatedAt: new Date() })
        .where(eq(pushSubscriptions.id, sub.id));
    }

    const { dateStr, hour } = getLocalDateAndHour(new Date(), sub.timezone || 'Europe/Berlin');
    const { words, fromStarred } = await pickWordsForUserNotification(effectiveUserId);
    const payload = buildStarredWordsNotification({
      words,
      fromStarred,
      hour,
      dateStr,
      isTest: true,
    });

    const outcome = await sendWebPushToSub(sub, payload);

    if (outcome === 'sent') {
      return NextResponse.json({
        ok: true,
        fromStarred,
        wordCount: words.length,
      });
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
