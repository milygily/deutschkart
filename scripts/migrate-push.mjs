import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);

async function main() {
  await sql`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'Europe/Berlin',
      reminder_hours JSONB NOT NULL DEFAULT '[8, 18]'::jsonb,
      enabled BOOLEAN NOT NULL DEFAULT true,
      skip_if_goal_met BOOLEAN NOT NULL DEFAULT false,
      last_sent_slot TEXT,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS push_subscriptions_enabled_idx
    ON push_subscriptions (enabled)
    WHERE enabled = true;
  `;

  console.log('Migration complete: push_subscriptions table ready.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
