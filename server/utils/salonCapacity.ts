import type { DbWorkingHour } from '../repositories/salonRepository.ts';

export interface StaffCapacity {
  totalOperatingMinutes: number;
  maxCapacitySlots: number;
  isClosedToday: boolean;
}

/**
 * Calculates theoretical capacity from each active specialist's effective
 * schedule. A staff-specific row narrows (never extends) salon-wide hours,
 * matching bookingRules.effectiveWorkingHours.
 * Capacity is expressed as average 60-minute slots, not guaranteed bookable slots.
 */
export function calculateStaffCapacity(
  staffIds: string[],
  workingHours: DbWorkingHour[],
  dayOfWeek: number
): StaffCapacity {
  let totalOperatingMinutes = 0;
  let maxCapacitySlots = 0;

  for (const staffId of staffIds) {
    const specific = workingHours.find(
      (row) => row.staff_id === staffId && row.day_of_week === dayOfWeek
    );
    const salonWide = workingHours.find(
      (row) => row.staff_id === null && row.day_of_week === dayOfWeek
    );
    if (!salonWide || salonWide.is_closed || specific?.is_closed) continue;

    const startTime = specific && specific.start_time > salonWide.start_time
      ? specific.start_time
      : salonWide.start_time;
    const endTime = specific && specific.end_time < salonWide.end_time
      ? specific.end_time
      : salonWide.end_time;
    const [startHour, startMinute] = startTime.split(':').map(Number);
    const [endHour, endMinute] = endTime.split(':').map(Number);
    const start = startHour * 60 + startMinute;
    const end = endHour * 60 + endMinute;
    const duration = end - start;

    if (Number.isFinite(duration) && duration > 0) {
      totalOperatingMinutes += duration;
      maxCapacitySlots += Math.floor(duration / 60);
    }
  }

  return {
    totalOperatingMinutes,
    maxCapacitySlots,
    isClosedToday: totalOperatingMinutes === 0,
  };
}
