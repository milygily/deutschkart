import { handleSchedule } from '@vercel/schedules';
import { dispatchDueReminders } from '@/lib/push';

export const maxDuration = 60;

export const POST = handleSchedule(async (metadata) => {
  const scheduledTime = metadata.scheduledAt ? new Date(metadata.scheduledAt) : new Date();
  const now = new Date();
  // Skip very old backlog executions (> 45 min late) after any platform outage
  if (Math.abs(now.getTime() - scheduledTime.getTime()) > 45 * 60 * 1000) {
    console.log(
      `[push-reminders] Skipping stale execution ${metadata.executionId} scheduledAt=${scheduledTime.toISOString()}`
    );
    return;
  }

  const stats = await dispatchDueReminders(scheduledTime);
  console.log(
    `[push-reminders] run=${metadata.executionId} scheduledAt=${scheduledTime.toISOString()} stats=${JSON.stringify(stats)}`
  );
});
