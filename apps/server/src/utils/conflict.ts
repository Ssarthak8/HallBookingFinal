import { prisma } from '../config/db.js';
import type { ConflictDetail } from '@room-scheduler/shared-types';

/**
 * Checks for scheduling conflicts in a given room for a specific date and time range.
 * 
 * Overlap logic: Two events overlap if:
 *   existingStart < newEnd AND existingEnd > newStart
 *
 * @param roomId - The room to check
 * @param date - The date (YYYY-MM-DD)
 * @param startTime - New event start time (HH:MM)
 * @param endTime - New event end time (HH:MM)
 * @param excludeScheduleId - Optional schedule ID to exclude (for updates)
 * @returns ConflictDetail if conflict found, null otherwise
 */
export async function checkConflict(
  roomId: string,
  date: string,
  startTime: string,
  endTime: string,
  excludeScheduleId?: string
): Promise<ConflictDetail | null> {
  const conflicting = await prisma.schedule.findFirst({
    where: {
      roomId,
      date,
      startTime: { lt: endTime },
      endTime: { gt: startTime },
      NOT: excludeScheduleId ? { id: excludeScheduleId } : undefined
    },
    include: {
      room: true
    }
  });

  if (!conflicting) return null;

  return {
    scheduleId: conflicting.id,
    title: conflicting.title,
    date: conflicting.date,
    startTime: conflicting.startTime,
    endTime: conflicting.endTime,
    roomNumber: conflicting.room.roomNumber,
    building: conflicting.room.building,
    faculty: conflicting.faculty,
    roomCoordinator: conflicting.roomCoordinator,
    coordinatorMobileNumber: conflicting.coordinatorMobileNumber,
  };
}
