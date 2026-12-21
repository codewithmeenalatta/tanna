/**
 * Gives an existing account admin access:
 *   npm run admin:promote -- someone@example.com
 */
import { connectDatabase, disconnectDatabase } from '../config/db';
import { User } from '../models/User';

async function main(): Promise<void> {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!email.includes('@')) {
    console.error('Usage: npm run admin:promote -- someone@example.com');
    process.exitCode = 1;
    return;
  }
  await connectDatabase();
  const result = await User.updateOne({ email }, { $set: { role: 'admin', isActive: true } });
  if (result.matchedCount === 0) {
    console.error(`No account uses ${email}. Register it in the app first.`);
    process.exitCode = 1;
  } else {
    console.log(`${email} is now an admin. Sign out and back in to see the admin panel.`);
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => {
    void disconnectDatabase();
  });
