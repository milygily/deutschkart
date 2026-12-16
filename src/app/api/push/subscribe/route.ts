import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { pushSubscriptions } from '@/db/schema';
import { getCurrentUser } from '@/lib/auth';
import { DEFAULT_REMINDER_HOURS, sanitizeReminderHours } from '@/lib/push';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const endpoint = searchParams.get('endpoint')?.trim();
    if (!endpoint) {
      return NextResponse.json({
        subscribed: false,
        enabled: false,
        reminderHours: DEFAULT_REMINDER_HOURS,
        timezone: 'Europe/Berlin',
        skipIfGoalMet: false,
      });
    }

    const rows = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return NextResponse.json({
        subscribed: false,
        enabled: false,
        reminderHours: DEFAULT_REMINDER_HOURS,
        timezone: 'Europe/Berlin',
        skipIfGoalMet: false,
      });
    }

    // Auto-link logged-in userId so their ⭐ Starred Words appear in scheduled notifications
    const user = await getCurrentUser();
    if (user && row.userId !== user.id) {
      await db
        .update(pushSubscriptions)
        .set({ userId: user.id, updatedAt: new Date() })
        .where(eq(pushSubscriptions.id, row.id));
    }

    return NextResponse.json({
      subscribed: true,
      enabled: row.enabled,
      reminderHours: sanitizeReminderHours(row.reminderHours),
      timezone: row.timezone,
      skipIfGoalMet: row.skipIfGoalMet,
    });
  } catch (err) {
    console.error('GET /api/push/subscribe error:', err);
    return NextResponse.json({ error: 'خطا در بررسی وضعیت نوتیفیکیشن' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      subscription?: {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      endpoint?: string;
      reminderHours?: number[];
      timezone?: string;
      enabled?: boolean;
      skipIfGoalMet?: boolean;
    };

    const user = await getCurrentUser();
    const endpoint = (body.subscription?.endpoint || body.endpoint || '').trim();
    const p256dh = body.subscription?.keys?.p256dh?.trim();
    const auth = body.subscription?.keys?.auth?.trim();

    if (!endpoint) {
      return NextResponse.json({ error: 'اطلاعات اشتراک نوتیفیکیشن ناقص است.' }, { status: 400 });
    }

    const reminderHours = sanitizeReminderHours(body.reminderHours);
    const timezone =
      typeof body.timezone === 'string' && body.timezone.trim().length > 0
        ? body.timezone.trim().slice(0, 64)
        : 'Europe/Berlin';
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;
    const skipIfGoalMet = typeof body.skipIfGoalMet === 'boolean' ? body.skipIfGoalMet : false;

    const existing = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .limit(1);

    if (existing[0]) {
      await db
        .update(pushSubscriptions)
        .set({
          ...(user ? { userId: user.id } : {}),
          ...(p256dh ? { p256dh } : {}),
          ...(auth ? { auth } : {}),
          timezone,
          reminderHours,
          enabled,
          skipIfGoalMet,
          updatedAt: new Date(),
        })
        .where(eq(pushSubscriptions.id, existing[0].id));
    } else {
      if (!p256dh || !auth) {
        return NextResponse.json(
          { error: 'کلیدهای امنیتی نوتیفیکیشن یافت نشد. لطفاً دوباره فعال کن.' },
          { status: 400 }
        );
      }

      await db.insert(pushSubscriptions).values({
        userId: user?.id ?? null,
        endpoint,
        p256dh,
        auth,
        timezone,
        reminderHours,
        enabled,
        skipIfGoalMet,
      });
    }

    return NextResponse.json({
      ok: true,
      subscribed: true,
      enabled,
      reminderHours,
      timezone,
      skipIfGoalMet,
    });
  } catch (err) {
    console.error('POST /api/push/subscribe error:', err);
    return NextResponse.json({ error: 'خطا در ذخیره تنظیمات نوتیفیکیشن' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
    const endpoint = body?.endpoint?.trim();
    if (!endpoint) {
      return NextResponse.json({ ok: true });
    }

    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/push/subscribe error:', err);
    return NextResponse.json({ error: 'خطا در غیرفعال‌سازی نوتیفیکیشن' }, { status: 500 });
  }
}
