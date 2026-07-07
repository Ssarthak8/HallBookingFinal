import { PrismaClient } from '@prisma/client';
import { env } from './env.js';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

// Initialize Prisma client
export const prisma = new PrismaClient();

export async function connectDB(): Promise<void> {
  // SQLite Database initialization via Prisma
  const dbUrl = env.DATABASE_URL;
  if (dbUrl && dbUrl.startsWith('file:')) {
    const relativePath = dbUrl.substring(5);
    const absolutePath = path.resolve(process.cwd(), relativePath).replace(/\\/g, '/');
    const dbDir = path.dirname(absolutePath);
    if (!fs.existsSync(dbDir)) {
      console.log(`Creating SQLite directory: ${dbDir}`);
      fs.mkdirSync(dbDir, { recursive: true });
    }
    // Update process.env.DATABASE_URL to be the absolute path so Prisma uses it reliably
    process.env.DATABASE_URL = `file:${absolutePath}`;
  }

  try {
    console.log(`📡 Connecting to SQLite database at ${process.env.DATABASE_URL}...`);
    
    // Resolve the schema path relative to this file
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const schemaPath = path.resolve(__dirname, '../../prisma/schema.prisma');
    
    // Automatically push schema / run db push
    console.log(`🔄 Running SQLite DB initialization (prisma db push) using schema: ${schemaPath}...`);
    const rootNodeModules = path.resolve(__dirname, '../../../../node_modules/prisma/build/index.js');
    const localNodeModules = path.resolve(__dirname, '../../node_modules/prisma/build/index.js');
    const prismaPath = fs.existsSync(rootNodeModules) ? rootNodeModules : localNodeModules;
    
    execSync(`node "${prismaPath}" db push --schema="${schemaPath}" --accept-data-loss --skip-generate`, {
      env: { ...process.env }
    });

    await prisma.$connect();
    console.log('✅ SQLite connected successfully via Prisma');

    // Run PRAGMAs for WAL mode and busy timeout
    await prisma.$queryRawUnsafe('PRAGMA journal_mode=WAL;');
    await prisma.$queryRawUnsafe('PRAGMA busy_timeout=5000;');
    console.log('⚙️  SQLite PRAGMAs configured (journal_mode=WAL, busy_timeout=5000)');

    // Automatically seed database if empty
    const userCount = await prisma.user.count();
    if (userCount === 0) {
      console.log('🌱 SQLite database is empty. Running automatic database seeder...');
      const { seedData } = await import('../utils/seed.js');
      await seedData();
    }

  } catch (error) {
    console.error('❌ Error initializing SQLite database via Prisma:', error);
    process.exit(1);
  }
}

export async function disconnectDB(): Promise<void> {
  await prisma.$disconnect();
  console.log('🛑 SQLite database connection closed');
}

