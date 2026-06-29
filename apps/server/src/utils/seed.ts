import { connectDB, prisma } from '../config/db.js';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import path from 'path';

export async function seedData() {
  console.log('🌱 Seeding database...\n');

  // Seed users only in development mode
  let admin = null;
  let superadmin = null;
  let viewer = null;

  if (process.env.NODE_ENV === 'development' || !process.env.NODE_ENV) {
    // Delete existing default users to ensure static IDs are applied
    await prisma.user.deleteMany({
      where: { email: { in: ['superadmin@scheduler.com', 'admin@scheduler.com', 'viewer@scheduler.com'] } }
    });

    const salt = await bcrypt.genSalt(12);
    const superAdminHash = await bcrypt.hash('SuperAdmin@123', salt);
    const adminHash = await bcrypt.hash('Admin@123', salt);
    const viewerHash = await bcrypt.hash('Viewer@123', salt);

    superadmin = await prisma.user.create({
      data: {
        id: '65d648b2b24345e69e38e6ca',
        name: 'Super Admin',
        email: 'superadmin@scheduler.com',
        phone: '+1-555-000-0000',
        department: 'Administration',
        role: 'superadmin',
        passwordHash: superAdminHash,
        mustChangePassword: false,
      }
    });
    console.log('✅ Super Admin created: superadmin@scheduler.com / SuperAdmin@123');

    admin = await prisma.user.create({
      data: {
        id: '65d648b2b24345e69e38e6cb',
        name: 'Admin User',
        email: 'admin@scheduler.com',
        phone: '+1-555-000-0001',
        department: 'Administration',
        role: 'admin',
        passwordHash: adminHash,
        mustChangePassword: false,
      }
    });
    console.log('✅ Admin user created: admin@scheduler.com / Admin@123');

    viewer = await prisma.user.create({
      data: {
        id: '65d648b2b24345e69e38e6cc',
        name: 'Viewer User',
        email: 'viewer@scheduler.com',
        phone: '+1-555-000-0003',
        department: 'Computer Science',
        role: 'viewer',
        passwordHash: viewerHash,
        mustChangePassword: false,
      }
    });
    console.log('✅ Viewer user created: viewer@scheduler.com / Viewer@123');
  } else {
    // In production, just verify they exist or lookup if needed
    admin = await prisma.user.findFirst({ where: { email: 'admin@scheduler.com' } });
    superadmin = await prisma.user.findFirst({ where: { email: 'superadmin@scheduler.com' } });
    viewer = await prisma.user.findFirst({ where: { email: 'viewer@scheduler.com' } });
    console.log('⏩ Production environment detected. Skipping default user seeding.');
  }

  // Clear existing rooms and schedules to align completely with the new master list
  await prisma.room.deleteMany({});
  await prisma.schedule.deleteMany({});

  // Seed rooms
  const rooms = [
    { roomNumber: 'Aap', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Communication', building: 'Main Building', capacity: 200 },
    { roomNumber: 'CR6', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Disha', building: 'Main Building', capacity: 40 },
    { roomNumber: 'Drishti', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Pragati', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Prathibha', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Prithvi', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Saksham', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Sankalp', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Sanwaad', building: 'Main Building', capacity: 40 },
    { roomNumber: 'Tej', building: 'Main Building', capacity: 80 },
    { roomNumber: 'Udaan', building: 'Main Building', capacity: 50 },
    { roomNumber: 'Vayu', building: 'Main Building', capacity: 80 },
  ];

  const roomMap = new Map<string, string>();

  for (const roomData of rooms) {
    const room = await prisma.room.create({
      data: {
        roomNumber: roomData.roomNumber,
        building: roomData.building,
        capacity: roomData.capacity,
      }
    });
    roomMap.set(roomData.roomNumber, room.id);
    console.log(`✅ Room created: ${roomData.roomNumber} (${roomData.building})`);
  }

  // Seed sample schedules
  const room1Id = roomMap.get('Aap');
  const room2Id = roomMap.get('Communication');
  const room3Id = roomMap.get('CR6');

  if (admin && room1Id && room2Id && room3Id) {
    const today = new Date();
    const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;

    const schedules = [
      {
        title: 'Introduction to Computer Science',
        type: 'Lecture',
        faculty: 'Dr. Sarah Johnson',
        roomId: room1Id,
        date: dateStr,
        startTime: '09:00',
        endTime: '10:30',
        description: 'CS101 introductory lecture covering algorithms and data structures fundamentals.',
        roomCoordinator: 'Rohit',
        coordinatorMobileNumber: '1234567890',
        createdBy: admin.id,
        assignedDepartment: 'Computer Science',
        assignedUsers: viewer ? [viewer.id] : [],
      },
      {
        title: 'Department Meeting',
        type: 'Meeting',
        faculty: 'Prof. Michael Chen',
        roomId: room2Id,
        date: dateStr,
        startTime: '11:00',
        endTime: '12:00',
        description: 'Monthly department meeting to discuss curriculum changes.',
        roomCoordinator: 'Rohit',
        coordinatorMobileNumber: '1234567890',
        createdBy: admin.id,
        assignedDepartment: null, // Public
        assignedUsers: [],
      },
      {
        title: 'Machine Learning Workshop',
        type: 'Training',
        faculty: 'Dr. Emily Williams',
        roomId: room3Id,
        date: dateStr,
        startTime: '14:00',
        endTime: '16:00',
        description: 'Hands-on workshop on neural networks and deep learning.',
        roomCoordinator: 'Rohit',
        coordinatorMobileNumber: '1234567890',
        createdBy: admin.id,
        assignedDepartment: 'Computer Science',
        assignedUsers: [],
      },
      {
        title: 'Research Seminar: Quantum Computing',
        type: 'Seminar',
        faculty: 'Dr. James Wilson',
        roomId: room1Id,
        date: tomorrowStr,
        startTime: '10:00',
        endTime: '11:30',
        description: 'Guest lecture on quantum computing advances.',
        roomCoordinator: 'Rohit',
        coordinatorMobileNumber: '1234567890',
        createdBy: admin.id,
        assignedDepartment: null, // Public
        assignedUsers: [],
      },
      {
        title: 'Data Structures Lab',
        type: 'Lecture',
        faculty: 'Dr. Sarah Johnson',
        roomId: room2Id,
        date: tomorrowStr,
        startTime: '13:00',
        endTime: '15:00',
        description: 'Practical lab session on trees and graphs.',
        roomCoordinator: 'Rohit',
        coordinatorMobileNumber: '1234567890',
        createdBy: admin.id,
        assignedDepartment: 'Information Technology', // Assigned to other department, hidden for viewer
        assignedUsers: [],
      },
    ];

    for (const s of schedules) {
      await prisma.schedule.create({
        data: {
          title: s.title,
          type: s.type,
          faculty: s.faculty,
          roomId: s.roomId,
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          roomCoordinator: s.roomCoordinator,
          coordinatorMobileNumber: s.coordinatorMobileNumber,
          description: s.description || '',
          createdBy: s.createdBy,
          assignedDepartment: s.assignedDepartment || '',
          assignedGroups: '[]',
          assignedUsers: {
            connect: (s.assignedUsers || []).map((uid) => ({ id: uid })),
          },
        },
      });
    }

    console.log(`\n✅ ${schedules.length} sample schedules created`);
  }

  console.log('\n🎉 Seeding complete!');
}

async function run() {
  await connectDB();
  await seedData();
  await prisma.$disconnect();
  process.exit(0);
}

// Only run if executing directly
const isDirectRun = () => {
  try {
    const currentFilePath = fileURLToPath(import.meta.url);
    const executedFilePath = path.resolve(process.argv[1]);
    return currentFilePath === executedFilePath;
  } catch {
    return false;
  }
};

if (isDirectRun()) {
  run().catch((error) => {
    console.error('❌ Seeding failed:', error);
    process.exit(1);
  });
}
