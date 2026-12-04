/**
 * NobatAra Salon Operational API Tests (CATEGORY: integration/real-HTTP)
 *
 * Phase 10: complete operational surface for salon owner/staff, tested over
 * real HTTP against the REAL Express app with in-memory adapters.
 * Matrix per operation: authorized owner, staff role (PII/permission limits),
 * foreign salon, invalid relationship, missing data, invalid transitions.
 * Database-failure behavior is covered by the fail-closed suites (pool,
 * production posture) and the DB-backed tests.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import { createApp } from '../../server/app.ts';
import { userRepository } from '../../server/repositories/userRepository.ts';
import { sessionService } from '../../server/services/auth/sessionService.ts';
import { bookingService } from '../../server/services/booking/bookingService.ts';
import { nextTehranSaturday, shiftIsoDate } from '../helpers/bookingDates.ts';

const OPS_BOOKING_DATE = nextTehranSaturday();
const STATUS_BOOKING_DATE = shiftIsoDate(OPS_BOOKING_DATE, 7);

let server: http.Server;
let baseUrl: string;

const mockReq: any = { headers: { 'user-agent': 'SalonOpsTest/1.0' }, socket: { remoteAddress: '127.0.0.1' } };
const mockRes: any = { cookie: () => {}, clearCookie: () => {} };

let ownerToken = '';
let staffToken = '';
let foreignOwnerToken = '';
let createdClientId = '';

async function sessionFor(phone: string, role: 'owner' | 'staff', salonId: string): Promise<string> {
  let user = await userRepository.findByPhone(phone);
  if (!user) {
    user = await userRepository.create({
      phone,
      fullName: role === 'owner' ? 'مالک سالن تست' : 'پرسنل سالن تست',
      platformRole: 'user',
      status: 'active',
    });
  }
  await userRepository.addMembership(user.id, salonId, role);
  const s = await sessionService.createSession(user, mockReq, mockRes, 'web');
  return s.rawToken;
}

beforeAll(async () => {
  server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${address.port}`;

  ownerToken = await sessionFor('09361000001', 'owner', 'sal-101');
  staffToken = await sessionFor('09361000002', 'staff', 'sal-101');
  foreignOwnerToken = await sessionFor('09361000003', 'owner', 'sal-102');

  // Seed two customers via real bookings (sal-101, Saturday, stf-101/srv-101)
  await bookingService.createBooking({
    salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
    bookingDate: OPS_BOOKING_DATE, bookingTime: '10:30',
    clientName: 'مشتری نمونه یک', clientPhone: '09362000001',
    ipAddress: '127.0.0.1', userAgent: 'ops-test',
  });
  await bookingService.createBooking({
    salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
    bookingDate: OPS_BOOKING_DATE, bookingTime: '14:00',
    clientName: 'مشتری نمونه دو', clientPhone: '09362000002',
    ipAddress: '127.0.0.1', userAgent: 'ops-test',
  });

  const list = await fetch(`${baseUrl}/api/salon/sal-101/customers?limit=50`, {
    headers: { Authorization: `Bearer ${ownerToken}`, 'X-NobatAra-Client': 'test' },
  });
  const data = await list.json();
  createdClientId = data.customers?.[0]?.id ?? '';
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'X-NobatAra-Client': 'test',
  'Content-Type': 'application/json',
});

describe('Customers domain (Phase 10, integration)', () => {
  it('owner lists salon customers with full PII and stable pagination', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/customers?limit=1&offset=0`, {
      headers: authHeaders(ownerToken),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.customers.length).toBe(1);
    expect(data.total).toBeGreaterThanOrEqual(2);
    expect(data.customers[0].phone).not.toContain('****');
    expect(data.customers[0]).toHaveProperty('totalBookings');
  });

  it('staff role receives masked phone and restricted PII', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/customers`, {
      headers: authHeaders(staffToken),
    });
    const data = await res.json();
    console.log('STAFF_KEYS', JSON.stringify({ status: res.status, keys: Object.keys(data) }));
    expect(data.piiRestricted).toBe(true);
    expect(data.customers[0].phone).toContain('****');
    expect(data.customers[0].email).toBeNull();
    expect(data.customers[0].notes).toBeNull();
  });

  it('search filters by phone fragment', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/customers?search=09362000002`, {
      headers: authHeaders(ownerToken),
    });
    const data = await res.json();
    expect(data.total).toBe(1);
    expect(data.customers[0].fullName).toBe('مشتری نمونه دو');
  });

  it('foreign salon owner is rejected (tenant boundary)', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/customers`, {
      headers: authHeaders(foreignOwnerToken),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('FORBIDDEN_SALON_ACCESS');
  });

  it('customer detail: known id returns record; unknown id returns 404', async () => {
    const ok = await fetch(`${baseUrl}/api/salon/sal-101/customers/${createdClientId}`, {
      headers: authHeaders(ownerToken),
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).customer.id).toBe(createdClientId);

    const missing = await fetch(`${baseUrl}/api/salon/sal-101/customers/unknown-client-id`, {
      headers: authHeaders(ownerToken),
    });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe('CUSTOMER_NOT_FOUND');
  });
});

describe('Staff schedule (Phase 10, integration)', () => {
  it('owner configures staff weekly hours; GET includes staffHours', async () => {
    const put = await fetch(`${baseUrl}/api/salon/sal-101/working-hours/staff/stf-101`, {
      method: 'PUT',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        hours: [
          { dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: false },
          { dayOfWeek: 6, startTime: '00:00', endTime: '00:00', isClosed: true },
        ],
      }),
    });
    expect(put.status).toBe(200);

    const get = await fetch(`${baseUrl}/api/salon/sal-101/working-hours`, {
      headers: authHeaders(ownerToken),
    });
    const data = await get.json();
    const stf = data.staffHours?.find((s: any) => s.staffId === 'stf-101');
    expect(stf).toBeTruthy();
    expect(stf.hours.length).toBe(2);
    expect(stf.hours[0].start_time).toBe('09:30');
  });

  it('validates hours entries: bad day, bad time format, inverted range', async () => {
    for (const body of [
      { hours: [{ dayOfWeek: 9, startTime: '09:30', endTime: '17:00', isClosed: false }] },
      { hours: [{ dayOfWeek: 0, startTime: '9:00', endTime: '17:00', isClosed: false }] },
      { hours: [{ dayOfWeek: 0, startTime: '17:00', endTime: '09:30', isClosed: false }] },
      { hours: [{ dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: 'false' }] },
      { hours: [
        { dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: false },
        { dayOfWeek: 0, startTime: '10:00', endTime: '16:00', isClosed: false },
      ] },
    ]) {
      const res = await fetch(`${baseUrl}/api/salon/sal-101/working-hours/staff/stf-101`, {
        method: 'PUT',
        headers: authHeaders(ownerToken),
        body: JSON.stringify(body),
      });
      expect([400, 400, 400]).toContain(res.status);
      const code = (await res.json()).error;
      expect(['INVALID_HOURS_ENTRY', 'INVALID_HOURS_RANGE', 'DUPLICATE_HOURS_DAY']).toContain(code);
    }
  });

  it('does not allow a specialist schedule to extend beyond salon opening hours', async () => {
    const response = await fetch(`${baseUrl}/api/salon/sal-101/working-hours/staff/stf-101`, {
      method: 'PUT',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        hours: [{ dayOfWeek: 0, startTime: '08:00', endTime: '17:00', isClosed: false }],
      }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('STAFF_HOURS_OUTSIDE_SALON');
  });

  it('hours for a staff member of another salon are not reachable (404)', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/working-hours/staff/t3-stf-1`, {
      method: 'PUT',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ hours: [{ dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: false }] }),
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('STAFF_NOT_FOUND');
  });
});

describe('Schedule exceptions (integration)', () => {
  const exceptionUrl = () => `${baseUrl}/api/salon/sal-101/exceptions`;

  it('creates, lists and deletes a timed break for one specialist', async () => {
    const create = await fetch(exceptionUrl(), {
      method: 'POST',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        staffId: 'stf-101',
        startDate: STATUS_BOOKING_DATE,
        endDate: STATUS_BOOKING_DATE,
        startTime: '12:00',
        endTime: '13:00',
        reason: 'استراحت آزمایشی متخصص',
        exceptionType: 'personal',
        isAvailable: false,
      }),
    });
    expect(create.status).toBe(201);
    const createdData = await create.json();
    expect(createdData.exception).toMatchObject({
      staff_id: 'stf-101',
      start_date: STATUS_BOOKING_DATE,
      end_date: STATUS_BOOKING_DATE,
      start_time: '12:00',
      end_time: '13:00',
      reason: 'استراحت آزمایشی متخصص',
      exception_type: 'personal',
      is_available: false,
    });
    const exceptionId = createdData.exception.id;

    try {
      const list = await fetch(`${baseUrl}/api/salon/sal-101/working-hours`, {
        headers: authHeaders(ownerToken),
      });
      expect(list.status).toBe(200);
      const data = await list.json();
      expect(data.exceptions.some((item: any) => item.id === exceptionId)).toBe(true);
    } finally {
      const removed = await fetch(`${exceptionUrl()}/${exceptionId}`, {
        method: 'DELETE',
        headers: authHeaders(ownerToken),
      });
      expect(removed.status).toBe(200);
    }

    const afterDelete = await fetch(`${baseUrl}/api/salon/sal-101/working-hours`, {
      headers: authHeaders(ownerToken),
    });
    expect((await afterDelete.json()).exceptions.some((item: any) => item.id === exceptionId)).toBe(false);
  });

  it('rejects malformed dates, unmatched or inverted times, invalid types and positive extra-hour exceptions', async () => {
    const validBase = {
      startDate: STATUS_BOOKING_DATE,
      endDate: STATUS_BOOKING_DATE,
      reason: 'استثنای نامعتبر آزمایشی',
      exceptionType: 'personal',
      isAvailable: false,
    };
    const invalidPayloads = [
      { ...validBase, startDate: '2026-02-31' },
      { ...validBase, startTime: '12:00' },
      { ...validBase, startTime: '13:00', endTime: '12:00' },
      { ...validBase, startTime: '09:00', endTime: '24:00' },
      { ...validBase, exceptionType: 'unknown_type' },
      { ...validBase, isAvailable: true },
      { ...validBase, reason: '   ' },
    ];

    for (const payload of invalidPayloads) {
      const response = await fetch(exceptionUrl(), {
        method: 'POST',
        headers: authHeaders(ownerToken),
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(400);
    }
  });

  it('cannot attach an exception to staff outside the current salon', async () => {
    const response = await fetch(exceptionUrl(), {
      method: 'POST',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        staffId: 't3-stf-1',
        startDate: STATUS_BOOKING_DATE,
        endDate: STATUS_BOOKING_DATE,
        reason: 'مرخصی متخصص سالن دیگر',
        exceptionType: 'sick_leave',
        isAvailable: false,
      }),
    });
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('STAFF_NOT_FOUND');
  });
});

describe('Service catalog validation (integration)', () => {
  const serviceUrl = () => `${baseUrl}/api/salon/sal-101/services`;

  it('rejects unsafe prices and invalid durations during service creation', async () => {
    const invalidPayloads = [
      { price: 'not-a-number' },
      { price: '120.5' },
      { price: -1 },
      { price: Number.MAX_SAFE_INTEGER + 1 },
      { durationMinutes: 0 },
      { durationMinutes: -15 },
      { durationMinutes: 30.5 },
      { durationMinutes: '45.5' },
      { durationMinutes: null },
    ];

    for (const invalidFields of invalidPayloads) {
      const res = await fetch(serviceUrl(), {
        method: 'POST',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          name: 'خدمت آزمایشی اعتبارسنجی',
          category: 'hair',
          price: 100000,
          durationMinutes: 60,
          ...invalidFields,
        }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('INVALID_SERVICE_CONSTRAINTS');
    }
  });

  it('accepts a zero price and applies the default duration when omitted', async () => {
    const { serviceRepository } = await import('../../server/repositories/serviceRepository.ts');
    let createdId = '';

    try {
      const res = await fetch(serviceUrl(), {
        method: 'POST',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          name: '  خدمت رایگان آزمایشی  ',
          category: 'other',
          price: '0',
        }),
      });
      expect(res.status).toBe(201);
      const data = await res.json();
      createdId = data.service.id;
      expect(data.service.name).toBe('خدمت رایگان آزمایشی');
      expect(Number(data.service.price)).toBe(0);
      expect(data.service.duration_minutes).toBe(60);
    } finally {
      if (createdId) await serviceRepository.delete(createdId);
    }
  });

  it('rejects invalid service edits before changing the stored record', async () => {
    const { serviceRepository } = await import('../../server/repositories/serviceRepository.ts');
    const before = await serviceRepository.findById('srv-101');
    expect(before).toBeTruthy();

    const invalidPayloads = [
      { price: 'invalid' },
      { price: 1250.5 },
      { price: -1 },
      { price: Number.MAX_SAFE_INTEGER + 1 },
      { durationMinutes: 0 },
      { durationMinutes: '90.5' },
      { durationMinutes: null },
      { name: '   ' },
      { category: 123 },
      { categoryLabel: 'x'.repeat(65) },
      { description: 42 },
      { isActive: 'false' },
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${serviceUrl()}/srv-101`, {
        method: 'PATCH',
        headers: authHeaders(ownerToken),
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
    }

    const after = await serviceRepository.findById('srv-101');
    expect(after).toMatchObject({
      name: before!.name,
      category: before!.category,
      category_label: before!.category_label,
      price: before!.price,
      duration_minutes: before!.duration_minutes,
      description: before!.description,
      is_active: before!.is_active,
    });
  });
});

describe('Service assignments (Phase 10, integration)', () => {
  it('assigns a valid bulk service set and returns assigned IDs in the staff roster', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services`, {
      method: 'POST',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ serviceIds: ['srv-102', 'srv-104'] }),
    });
    expect(res.status).toBe(200);

    try {
      const rosterRes = await fetch(`${baseUrl}/api/salon/sal-101/staff`, {
        headers: authHeaders(ownerToken),
      });
      expect(rosterRes.status).toBe(200);
      const roster = await rosterRes.json();
      const member = roster.staff.find((item: any) => item.id === 'stf-101');
      expect(member.assignedServiceIds).toEqual(expect.arrayContaining(['srv-102', 'srv-104']));
      expect(member.assignedServicesCount).toBe(3);
    } finally {
      const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
      await staffRepository.removeServiceAssignment('stf-101', 'srv-102');
      await staffRepository.removeServiceAssignment('stf-101', 'srv-104');
    }
  });

  it('replaces the full staff service assignment set and supports clearing it', async () => {
    const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
    const before = (await staffRepository.getAssignedServices('stf-101'))
      .map((mapping: any) => mapping.service_id)
      .sort();

    try {
      const replace = await fetch(baseUrl + '/api/salon/sal-101/staff/stf-101/services', {
        method: 'PUT',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ serviceIds: ['srv-104'] }),
      });
      expect(replace.status).toBe(200);
      const replaced = await staffRepository.getAssignedServices('stf-101');
      expect(replaced.map((mapping: any) => mapping.service_id)).toEqual(['srv-104']);

      const clear = await fetch(baseUrl + '/api/salon/sal-101/staff/stf-101/services', {
        method: 'PUT',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ serviceIds: [] }),
      });
      expect(clear.status).toBe(200);
      expect(await staffRepository.getAssignedServices('stf-101')).toHaveLength(0);
    } finally {
      const current = await staffRepository.getAssignedServices('stf-101');
      for (const assignment of current) {
        await staffRepository.removeServiceAssignment('stf-101', assignment.service_id);
      }
      for (const serviceId of before) {
        await staffRepository.assignService('stf-101', serviceId);
      }
    }
  });

  it('updates and returns specialist service terms, and rejects invalid overrides without writing', async () => {
    const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
    const before = await staffRepository.getAssignedServices('stf-101');
    const previous = before.find((mapping) => mapping.service_id === 'srv-101');
    expect(previous).toBeTruthy();

    try {
      const update = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services`, {
        method: 'PUT',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          assignments: [{
            serviceId: 'srv-101',
            customPrice: 2875000,
            customDurationMinutes: 205,
            isPrimary: true,
          }],
        }),
      });
      expect(update.status).toBe(200);
      const result = await update.json();
      expect(result.assignedServices).toContainEqual({
        serviceId: 'srv-101',
        customPrice: 2875000,
        customDurationMinutes: 205,
        isPrimary: true,
      });

      const roster = await fetch(`${baseUrl}/api/salon/sal-101/staff`, {
        headers: authHeaders(ownerToken),
      });
      expect(roster.status).toBe(200);
      const member = (await roster.json()).staff.find((row: any) => row.id === 'stf-101');
      expect(member.assignedServices).toContainEqual({
        serviceId: 'srv-101',
        customPrice: 2875000,
        customDurationMinutes: 205,
        isPrimary: true,
      });

      const invalid = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services`, {
        method: 'PUT',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({
          assignments: [{ serviceId: 'srv-101', customPrice: 100.5, customDurationMinutes: 0 }],
        }),
      });
      expect(invalid.status).toBe(400);
      const afterInvalid = await staffRepository.getAssignedServices('stf-101');
      const persisted = afterInvalid.find((mapping) => mapping.service_id === 'srv-101');
      expect(Number(persisted?.custom_price)).toBe(2875000);
      expect(persisted?.custom_duration_minutes).toBe(205);
    } finally {
      await staffRepository.assignService(
        'stf-101',
        'srv-101',
        previous?.custom_price == null ? null : Number(previous.custom_price),
        previous?.custom_duration_minutes ?? null,
        previous?.is_primary ?? false
      );
    }
  });

  it('preserves existing staff service overrides when bulk assignments are synced', async () => {
    const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
    const before = await staffRepository.getAssignedServices('stf-101');

    try {
      await staffRepository.assignService('stf-101', 'srv-101', 2750000, 195, true);

      const desiredIds = Array.from(new Set([...before.map((mapping) => mapping.service_id), 'srv-102']));
      const replace = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services`, {
        method: 'PUT',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ serviceIds: desiredIds }),
      });
      expect(replace.status).toBe(200);

      let assignments = await staffRepository.getAssignedServices('stf-101');
      let customized = assignments.find((mapping) => mapping.service_id === 'srv-101');
      expect(customized).toBeTruthy();
      expect(Number(customized?.custom_price)).toBe(2750000);
      expect(customized?.custom_duration_minutes).toBe(195);
      expect(customized?.is_primary).toBe(true);

      // The bulk POST endpoint is additive too; adding another service must
      // not clear overrides on a service that is already assigned.
      const add = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services`, {
        method: 'POST',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ serviceIds: ['srv-101', 'srv-104'] }),
      });
      expect(add.status).toBe(200);

      assignments = await staffRepository.getAssignedServices('stf-101');
      customized = assignments.find((mapping) => mapping.service_id === 'srv-101');
      expect(Number(customized?.custom_price)).toBe(2750000);
      expect(customized?.custom_duration_minutes).toBe(195);
      expect(customized?.is_primary).toBe(true);
      expect(assignments.map((mapping) => mapping.service_id)).toEqual(
        expect.arrayContaining(['srv-101', 'srv-102', 'srv-104'])
      );
    } finally {
      const current = await staffRepository.getAssignedServices('stf-101');
      for (const assignment of current) {
        await staffRepository.removeServiceAssignment('stf-101', assignment.service_id);
      }
      for (const assignment of before) {
        await staffRepository.assignService(
          'stf-101',
          assignment.service_id,
          assignment.custom_price == null ? null : Number(assignment.custom_price),
          assignment.custom_duration_minutes,
          assignment.is_primary
        );
      }
    }
  });

  it('rejects a mixed valid/foreign-salon service set without partial assignment', async () => {
    const { serviceRepository } = await import('../../server/repositories/serviceRepository.ts');
    const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
    const foreignServiceId = 'srv-foreign-assignment-test';
    await serviceRepository.create({
      id: foreignServiceId,
      salonId: 'sal-102',
      name: 'خدمت متعلق به سالن دیگر',
      category: 'hair',
      categoryLabel: 'مو',
      price: 100000,
      durationMinutes: 30,
      isActive: true,
    });
    const before = (await staffRepository.getAssignedServices('stf-101'))
      .map((mapping: any) => mapping.service_id).sort();

    try {
      const res = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services`, {
        method: 'POST',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ serviceIds: ['srv-102', foreignServiceId] }),
      });
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe('SERVICE_NOT_FOUND');
      const after = (await staffRepository.getAssignedServices('stf-101'))
        .map((mapping: any) => mapping.service_id).sort();
      expect(after).toEqual(before);
      expect(after).not.toContain('srv-102');
    } finally {
      await serviceRepository.delete(foreignServiceId);
    }
  });

  it('unassigns a service from staff; remaining list reflects it', async () => {
    const del = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-102/services/srv-103`, {
      method: 'DELETE',
      headers: authHeaders(ownerToken),
    });
    expect(del.status).toBe(200);
    const data = await del.json();
    expect(data.assignedServices.some((m: any) => m.service_id === 'srv-103')).toBe(false);

    // restore for other suites
    const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
    await staffRepository.assignService('stf-102', 'srv-103');
  });

  it('unassigning an unrelated service returns 404 (invalid relationship)', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/staff/stf-101/services/srv-105`, {
      method: 'DELETE',
      headers: authHeaders(ownerToken),
    });
    expect(res.status).toBe(404);
  });
});

describe('Appointments pagination & overview (Phase 10, integration)', () => {
  it('appointments list is paginated with a stable envelope', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/appointments?limit=1&offset=0&from=${OPS_BOOKING_DATE}&to=${OPS_BOOKING_DATE}`, {
      headers: authHeaders(ownerToken),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.appointments.length).toBe(1);
    expect(data.total).toBeGreaterThanOrEqual(2);
    expect(data.limit).toBe(1);
    expect(data.offset).toBe(0);
  });
  
  it('applies appointment search before pagination and returns the filtered total', async () => {
    const res = await fetch(
      `${baseUrl}/api/salon/sal-101/appointments?limit=1&offset=0&from=${OPS_BOOKING_DATE}&to=${OPS_BOOKING_DATE}&search=09362000002`,
      { headers: authHeaders(ownerToken) }
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.appointments).toHaveLength(1);
    expect(data.appointments[0].client_phone).toBe('09362000002');
    expect(data.total).toBe(1);
    expect(data.limit).toBe(1);
    expect(data.offset).toBe(0);
  });


  it('capacity respects staff-specific hours instead of multiplying salon hours', async () => {
    const { parseBookingDateInput } = await import('../../server/utils/jalali.ts');
    const { salonRepository } = await import('../../server/repositories/salonRepository.ts');
    const { staffRepository } = await import('../../server/repositories/staffRepository.ts');
    const weekday = parseBookingDateInput(OPS_BOOKING_DATE)!.weekday;
    const previousHours = await salonRepository.getAllWorkingHours('sal-101');
    const previousStaffHours = previousHours
      .filter((row) => row.staff_id === 'stf-101')
      .map((row) => ({
        dayOfWeek: row.day_of_week,
        startTime: row.start_time,
        endTime: row.end_time,
        isClosed: row.is_closed,
      }));
    const salonWide = previousHours.find(
      (row) => row.staff_id === null && row.day_of_week === weekday
    );
    const activeStaff = await staffRepository.findBySalonId('sal-101', true);
    const originalSlots = activeStaff.reduce((sum, member) => {
      const specific = previousHours.find(
        (row) => row.staff_id === member.id && row.day_of_week === weekday
      );
      const effective = specific ?? salonWide;
      if (!effective || effective.is_closed) return sum;
      const [startHour, startMinute] = effective.start_time.split(':').map(Number);
      const [endHour, endMinute] = effective.end_time.split(':').map(Number);
      const duration = endHour * 60 + endMinute - startHour * 60 - startMinute;
      return sum + Math.floor(Math.max(0, duration) / 60);
    }, 0);
    const staffOriginal = previousStaffHours.find((row) => row.dayOfWeek === weekday);
    const originalStaffSchedule = staffOriginal
      ? { startTime: staffOriginal.startTime, endTime: staffOriginal.endTime, isClosed: staffOriginal.isClosed }
      : salonWide
        ? { startTime: salonWide.start_time, endTime: salonWide.end_time, isClosed: salonWide.is_closed }
        : null;
    const originalStaffSlots = !originalStaffSchedule || originalStaffSchedule.isClosed
      ? 0
      : Math.floor((
          Number(originalStaffSchedule.endTime.slice(0, 2)) * 60 +
          Number(originalStaffSchedule.endTime.slice(3, 5)) -
          Number(originalStaffSchedule.startTime.slice(0, 2)) * 60 -
          Number(originalStaffSchedule.startTime.slice(3, 5))
        ) / 60);
    const expectedSlots = originalSlots - originalStaffSlots + 4;

    try {
      await salonRepository.setStaffWorkingHours('sal-101', 'stf-101', [{
        dayOfWeek: weekday,
        startTime: '10:00',
        endTime: '14:00',
        isClosed: false,
      }]);
      const res = await fetch(
        `${baseUrl}/api/salon/sal-101/dashboard/overview?date=${OPS_BOOKING_DATE}`,
        { headers: authHeaders(ownerToken) }
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.metrics.maxCapacitySlots).toBe(expectedSlots);
      expect(data.metrics.isClosedToday).toBe(expectedSlots === 0);
    } finally {
      await salonRepository.setStaffWorkingHours('sal-101', 'stf-101', previousStaffHours);
    }
  });

  it('overview includes upcomingAppointments beyond today', async () => {
    const res = await fetch(`${baseUrl}/api/salon/sal-101/dashboard/overview`, {
      headers: authHeaders(ownerToken),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.upcomingAppointments)).toBe(true);
    expect(data.upcomingAppointments.length).toBeGreaterThan(0);
    expect(data.metrics).toMatchObject({
      todayAppointmentsCount: expect.any(Number),
      activeBookingsCount: expect.any(Number),
      completedCount: expect.any(Number),
      confirmedCount: expect.any(Number),
      pendingCount: expect.any(Number),
      cancelledCount: expect.any(Number),
      totalCollectedRevenue: expect.any(Number),
      pendingCollectionRevenue: expect.any(Number),
      totalEstimatedRevenue: expect.any(Number),
      capacityUsagePercent: expect.any(Number),
    });
    expect(data.upcomingAppointments[0]).toMatchObject({
      id: expect.any(String),
      trackingCode: expect.any(String),
      clientName: expect.any(String),
      clientPhone: expect.any(String),
      serviceId: expect.any(String),
      staffId: expect.any(String),
      serviceName: expect.any(String),
      staffName: expect.any(String),
      date: expect.any(String),
      time: expect.any(String),
    });
  });
});

describe('Status transitions & manual booking (Phase 10, integration)', () => {
  it('returns live manager slots and excludes the appointment being edited even when online booking is disabled', async () => {
    const date = shiftIsoDate(STATUS_BOOKING_DATE, 35);
    const created = await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-101',
      staffId: 'stf-101',
      bookingDate: date,
      bookingTime: '11:00',
      clientName: 'تست ظرفیت ویرایش نوبت',
      clientPhone: '09362000118',
      ipAddress: '127.0.0.1',
      userAgent: 'manager-availability-test',
    });

    const profileBefore = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
      headers: authHeaders(ownerToken),
    });
    const profileBeforeData = await profileBefore.json();
    const previousOnlineBooking = profileBeforeData.salon.online_booking_enabled
      ?? profileBeforeData.salon.onlineBookingEnabled;
    const disabled = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ onlineBookingEnabled: false }),
    });
    expect(disabled.status).toBe(200);

    try {
      const managerAvailabilityUrl = `${baseUrl}/api/salon/sal-101/appointments/availability`;
      const query = new URLSearchParams({
        serviceId: 'srv-101',
        date,
        staffId: 'stf-101',
      });
      const occupiedResponse = await fetch(`${managerAvailabilityUrl}?${query}`, {
        headers: authHeaders(ownerToken),
      });
      expect(occupiedResponse.status).toBe(200);
      const occupied = await occupiedResponse.json();
      expect(occupied.slots.find((slot: any) => slot.time === '11:00')?.available).toBe(false);

      query.set('excludeAppointmentId', created.appointment.id);
      const editingResponse = await fetch(`${managerAvailabilityUrl}?${query}`, {
        headers: authHeaders(ownerToken),
      });
      expect(editingResponse.status).toBe(200);
      const editing = await editingResponse.json();
      expect(editing.slots.find((slot: any) => slot.time === '11:00')).toMatchObject({
        available: true,
        staffId: 'stf-101',
      });
    } finally {
      const restored = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
        method: 'PATCH',
        headers: authHeaders(ownerToken),
        body: JSON.stringify({ onlineBookingEnabled: previousOnlineBooking }),
      });
      expect(restored.status).toBe(200);
    }
  });

  it('saves internal appointment notes without changing the booked date or time', async () => {
    const created = await bookingService.createBooking({
      salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
      bookingDate: STATUS_BOOKING_DATE, bookingTime: '12:00',
      clientName: 'تست ذخیره یادداشت', clientPhone: '09362000119',
      ipAddress: '127.0.0.1', userAgent: 'ops-test',
    });

    const noteOnly = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${created.appointment.id}/notes`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ notes: 'درخواست رنگ خاص مشتری' }),
    });
    expect(noteOnly.status).toBe(200);

    const afterNote = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${created.appointment.id}`, {
      headers: authHeaders(ownerToken),
    });
    const afterNoteData = await afterNote.json();
    expect(afterNoteData.appointment.notes).toBe('درخواست رنگ خاص مشتری');
    expect(afterNoteData.appointment.booking_date_greg || afterNoteData.appointment.booking_date).toContain(STATUS_BOOKING_DATE);
    expect(afterNoteData.appointment.booking_time).toBe('12:00');

    const moved = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${created.appointment.id}/reschedule`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        bookingDate: STATUS_BOOKING_DATE,
        bookingTime: '12:30',
        staffId: 'stf-101',
        notes: 'لطفاً با تناژ سرد انجام شود',
      }),
    });
    expect(moved.status).toBe(200);

    const finalResponse = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${created.appointment.id}`, {
      headers: authHeaders(ownerToken),
    });
    const finalData = await finalResponse.json();
    expect(finalData.appointment.notes).toBe('لطفاً با تناژ سرد انجام شود');
    expect(finalData.appointment.booking_date_greg || finalData.appointment.booking_date).toContain(STATUS_BOOKING_DATE);
    expect(finalData.appointment.booking_time).toBe('12:30');
  });

  it('requires and persists a real cancellation reason, and supports manager no-show registration', async () => {
    const date = shiftIsoDate(STATUS_BOOKING_DATE, 21);
    const cancelled = await bookingService.createBooking({
      salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
      bookingDate: date, bookingTime: '10:00',
      clientName: 'تست دلیل لغو', clientPhone: '09362000131',
      ipAddress: '127.0.0.1', userAgent: 'status-reason-test',
    });

    const missingReason = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${cancelled.appointment.id}/status`, {
      method: 'PATCH', headers: authHeaders(ownerToken),
      body: JSON.stringify({ status: 'cancelled' }),
    });
    expect(missingReason.status).toBe(400);
    expect((await missingReason.json()).error).toBe('CANCELLATION_REASON_REQUIRED');

    const reason = 'مشتری به دلیل تغییر برنامه درخواست لغو داد';
    const cancelResponse = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${cancelled.appointment.id}/status`, {
      method: 'PATCH', headers: authHeaders(ownerToken),
      body: JSON.stringify({ status: 'cancelled', reason }),
    });
    expect(cancelResponse.status).toBe(200);
    expect((await cancelResponse.json()).appointment.cancellation_reason).toBe(reason);

    const noShowDate = shiftIsoDate(STATUS_BOOKING_DATE, 28);
    const noShow = await bookingService.createBooking({
      salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
      bookingDate: noShowDate, bookingTime: '12:00',
      clientName: 'تست عدم مراجعه', clientPhone: '09362000132',
      ipAddress: '127.0.0.1', userAgent: 'status-no-show-test',
    });
    const noShowResponse = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${noShow.appointment.id}/status`, {
      method: 'PATCH', headers: authHeaders(ownerToken),
      body: JSON.stringify({ status: 'no_show', reason: 'مشتری در زمان نوبت مراجعه نکرد.' }),
    });
    expect(noShowResponse.status).toBe(200);
    expect((await noShowResponse.json()).appointment.status).toBe('no_show');

    const [cancelledList, noShowList] = await Promise.all([
      fetch(`${baseUrl}/api/salon/sal-101/appointments?from=${date}&to=${date}`, { headers: authHeaders(ownerToken) }),
      fetch(`${baseUrl}/api/salon/sal-101/appointments?from=${noShowDate}&to=${noShowDate}`, { headers: authHeaders(ownerToken) }),
    ]);
    expect(cancelledList.status).toBe(200);
    expect(noShowList.status).toBe(200);
    const cancelledRows = (await cancelledList.json()).appointments as Array<Record<string, any>>;
    const noShowRows = (await noShowList.json()).appointments as Array<Record<string, any>>;
    expect(cancelledRows.find((row) => row.id === cancelled.appointment.id)?.cancellation_reason).toBe(reason);
    expect(noShowRows.find((row) => row.id === noShow.appointment.id)?.status).toBe('no_show');
  });

  it('returns date-scoped financial totals and specialist performance from the report API', async () => {
    const date = shiftIsoDate(STATUS_BOOKING_DATE, 42);
    const endDate = shiftIsoDate(date, 3);
    const createAt = async (dayOffset: number, name: string) => bookingService.createBooking({
      salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
      bookingDate: shiftIsoDate(date, dayOffset), bookingTime: '10:00',
      clientName: name, clientPhone: '09362000140',
      ipAddress: '127.0.0.1', userAgent: 'operations-report-test',
    });
    const completed = await createAt(0, 'گزارش - تکمیل‌شده');
    const confirmed = await createAt(1, 'گزارش - در انتظار تسویه');
    const cancelled = await createAt(2, 'گزارش - لغوشده');
    const noShow = await createAt(3, 'گزارش - عدم مراجعه');

    const changeStatus = (id: string, status: string, reason: string) => fetch(
      `${baseUrl}/api/salon/sal-101/appointments/${id}/status`,
      { method: 'PATCH', headers: authHeaders(ownerToken), body: JSON.stringify({ status, reason }) }
    );
    expect((await changeStatus(completed.appointment.id, 'completed', 'تسویه آزمایشی')).status).toBe(200);
    expect((await changeStatus(cancelled.appointment.id, 'cancelled', 'درخواست لغو مشتری')).status).toBe(200);
    expect((await changeStatus(noShow.appointment.id, 'no_show', 'مشتری مراجعه نکرد')).status).toBe(200);

    const response = await fetch(
      `${baseUrl}/api/salon/sal-101/reports/operations?from=${date}&to=${endDate}`,
      { headers: authHeaders(ownerToken) }
    );
    expect(response.status).toBe(200);
    const report = await response.json();
    expect(report.range).toEqual({ from: date, to: endDate });
    expect(report.summary).toMatchObject({
      totalAppointments: 4,
      pendingCount: 0,
      confirmedCount: 1,
      completedCount: 1,
      cancelledCount: 1,
      noShowCount: 1,
      collectedRevenue: Number(completed.appointment.price),
      pendingCollectionRevenue: Number(confirmed.appointment.price),
      cancelledBookingValue: Number(cancelled.appointment.price),
      noShowBookingValue: Number(noShow.appointment.price),
    });
    expect(report.staff).toHaveLength(1);
    expect(report.staff[0]).toMatchObject({
      staffId: 'stf-101',
      totalAppointments: 4,
      completedCount: 1,
      cancelledCount: 1,
      noShowCount: 1,
      collectedRevenue: Number(completed.appointment.price),
    });

    const reversedRange = await fetch(
      `${baseUrl}/api/salon/sal-101/reports/operations?from=${endDate}&to=${date}`,
      { headers: authHeaders(ownerToken) }
    );
    expect(reversedRange.status).toBe(400);
    expect((await reversedRange.json()).error).toBe('REPORT_DATE_RANGE_OUT_OF_BOUNDS');

    const foreign = await fetch(
      `${baseUrl}/api/salon/sal-101/reports/operations?from=${date}&to=${endDate}`,
      { headers: authHeaders(foreignOwnerToken) }
    );
    expect(foreign.status).toBe(403);
  });

  it('invalid transition: completed appointment cannot become cancelled (409)', async () => {
    const created = await bookingService.createBooking({
      salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
      bookingDate: shiftIsoDate(STATUS_BOOKING_DATE, 7), bookingTime: '10:00',
      clientName: 'تست گذار وضعیت', clientPhone: '09362000003',
      ipAddress: '127.0.0.1', userAgent: 'ops-test',
    });
    const complete = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${created.appointment.id}/status`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ status: 'completed', reason: 'تسویه' }),
    });
    expect(complete.status).toBe(200);

    const invalid = await fetch(`${baseUrl}/api/salon/sal-101/appointments/${created.appointment.id}/status`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ status: 'cancelled', reason: 'تلاش غیرمجاز' }),
    });
    expect(invalid.status).toBe(409);
    expect((await invalid.json()).error).toBe('INVALID_STATUS_TRANSITION');
  });

  it('manual booking missing fields returns 400; wrong-salon staff returns 404', async () => {
    const missing = await fetch(`${baseUrl}/api/salon/sal-101/appointments`, {
      method: 'POST',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ clientName: 'ناقص' }),
    });
    expect(missing.status).toBe(400);

    const wrongStaff = await fetch(`${baseUrl}/api/salon/sal-101/appointments`, {
      method: 'POST',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        clientName: 'رابطه نادرست', clientPhone: '09362000004',
        serviceId: 'srv-101', staffId: 't3-stf-1',
        bookingDate: OPS_BOOKING_DATE, bookingTime: '10:00',
      }),
    });
    expect([404]).toContain(wrongStaff.status);
    expect((await wrongStaff.json()).error).toBe('STAFF_NOT_FOUND');
  });
});

describe('Salon public-booking and notification preferences', () => {
  it('persists preferences and enforces online booking in public endpoints', async () => {
    const before = await fetch(`${baseUrl}/api/salon/sal-101/profile`, { headers: authHeaders(ownerToken) });
    expect(before.status).toBe(200);
    expect((await before.json()).salon).toMatchObject({
      online_booking_enabled: true,
      sms_notifications_enabled: true,
    });

    const update = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ onlineBookingEnabled: false, smsNotificationsEnabled: false }),
    });
    expect(update.status).toBe(200);
    expect((await update.json()).salon).toMatchObject({
      online_booking_enabled: false,
      sms_notifications_enabled: false,
    });

    const publicProfile = await fetch(`${baseUrl}/api/public/salons/gisara`);
    expect(publicProfile.status).toBe(200);
    expect((await publicProfile.json()).salon.onlineBookingEnabled).toBe(false);

    const availability = await fetch(
      `${baseUrl}/api/public/salons/sal-101/availability?serviceId=srv-101&date=${OPS_BOOKING_DATE}`
    );
    expect(availability.status).toBe(409);
    expect((await availability.json()).error).toBe('ONLINE_BOOKING_DISABLED');

    const publicBooking = await fetch(`${baseUrl}/api/public/bookings`, {
      method: 'POST',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({
        salonId: 'sal-101', serviceId: 'srv-101', staffId: 'stf-101',
        bookingDate: OPS_BOOKING_DATE, bookingTime: '11:00',
        clientName: 'رزرو در حالت غیرفعال', clientPhone: '09361000001',
      }),
    });
    expect(publicBooking.status).toBe(409);
    expect((await publicBooking.json()).error).toBe('ONLINE_BOOKING_DISABLED');

    const restore = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
      method: 'PATCH',
      headers: authHeaders(ownerToken),
      body: JSON.stringify({ onlineBookingEnabled: true, smsNotificationsEnabled: true }),
    });
    expect(restore.status).toBe(200);
  });

  it('rejects malformed settings and restricts preference writes to salon managers', async () => {
    const invalid = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
      method: 'PATCH', headers: authHeaders(ownerToken),
      body: JSON.stringify({ onlineBookingEnabled: 'false' }),
    });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toBe('INVALID_SALON_PREFERENCE');

    const forbidden = await fetch(`${baseUrl}/api/salon/sal-101/profile`, {
      method: 'PATCH', headers: authHeaders(staffToken),
      body: JSON.stringify({ onlineBookingEnabled: false }),
    });
    expect(forbidden.status).toBe(403);
  });
});
