export interface BookingAvailabilitySlot {
  time: string;
  endTime: string;
  available: boolean;
  staffId?: string;
  staffName?: string;
  durationMinutes?: number;
  price?: number;
  conflictReason?: string;
}

export interface BookingAvailability {
  success?: boolean;
  isOpen: boolean;
  reason?: string;
  date: string;
  dayOfWeek: number;
  dayName: string;
  serviceDurationMinutes: number;
  serviceName: string;
  servicePrice: number;
  slots: BookingAvailabilitySlot[];
}

export interface BookingAvailabilityRequest {
  serviceId: string;
  date: string;
  staffId: string;
  excludeAppointmentId: string;
}

export interface BookingAvailabilityResult {
  ok: boolean;
  availability?: BookingAvailability;
  message?: string;
}
