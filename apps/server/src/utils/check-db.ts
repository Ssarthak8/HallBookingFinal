import { connectDB, prisma } from '../config/db.js';

async function check() {
  await connectDB();
  console.log('--- USERS ---');
  const users = await prisma.user.findMany();
  for (const u of users) {
    console.log(`ID: ${u.id}, Name: "${u.name}", Email: "${u.email}", Role: "${u.role}"`);
  }

  console.log('\n--- SCHEDULES ---');
  const schedules = await prisma.schedule.findMany({
    include: { creator: true }
  });
  for (const s of schedules) {
    console.log(`Title: "${s.title}", createdBy ID: ${s.createdBy}, name: "${s.creator?.name || '—'}"`);
  }

  console.log('\n--- AUDIT LOGS ---');
  const logs = await prisma.auditLog.findMany({
    include: { user: true }
  });
  for (const l of logs) {
    console.log(`Action: ${l.action}, performedBy ID: ${l.performedBy}, name: "${l.user?.name || '—'}"`);
  }

  await prisma.$disconnect();
  process.exit(0);
}

check().catch(console.error);
