import type { PoolClient } from 'pg';
import { query, isDatabaseConfigured } from '../db/pool.ts';
import { serviceRepository } from './serviceRepository.ts';

export interface DbStaff {
  id: string;
  salon_id: string;
  user_id: string | null;
  name: string;
  phone: string | null;
  role: string;
  specialty: string | null;
  avatar_url: string | null;
  rating: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface CreateStaffDto {
  id: string;
  salonId: string;
  userId?: string | null;
  name: string;
  phone?: string | null;
  role: string;
  specialty?: string | null;
  avatarUrl?: string | null;
  rating?: number;
  isActive?: boolean;
}

export interface UpdateStaffDto {
  name?: string;
  phone?: string | null;
  role?: string;
  specialty?: string | null;
  avatarUrl?: string | null;
  rating?: number;
  isActive?: boolean;
}

export interface DbStaffServiceMapping {
  staff_id: string;
  service_id: string;
  custom_price: string | number | null;
  custom_duration_minutes: number | null;
  is_primary: boolean;
  created_at: Date;
}

// In-memory fallback fixtures for development/tests when database is not configured
const inMemoryStaff: Map<string, DbStaff> = new Map([
  [
    'stf-101',
    {
      id: 'stf-101',
      salon_id: 'sal-101',
      user_id: 'usr-102',
      name: 'سارا رادمنش',
      phone: '09121111111',
      role: 'مدیر هنری و متخصص ارشد رنگ و لایت',
      specialty: 'رنگ و لایت تخصصی',
      avatar_url: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=200&q=80',
      rating: 4.98,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ],
  [
    'stf-102',
    {
      id: 'stf-102',
      salon_id: 'sal-101',
      user_id: null,
      name: 'الناز افشار',
      phone: '09122222222',
      role: 'آرتیست ارشد ناخن و اسپا',
      specialty: 'کاشت روسی و ژلیش',
      avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
      rating: 4.92,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ],
  [
    'stf-103',
    {
      id: 'stf-103',
      salon_id: 'sal-101',
      user_id: null,
      name: 'مریم فلاحی',
      phone: '09123333333',
      role: 'متخصص احیا و تراپی مو',
      specialty: 'کراتین و پروتئین',
      avatar_url: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=200&q=80',
      rating: 4.87,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ],
  [
    'stf-104',
    {
      id: 'stf-104',
      salon_id: 'sal-101',
      user_id: null,
      name: 'رویا کمالی',
      phone: '09124444444',
      role: 'میکاپ آرتیست عروس',
      specialty: 'میکاپ VIP',
      avatar_url: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=200&q=80',
      rating: 4.95,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ],
]);

const inMemoryStaffServices: DbStaffServiceMapping[] = [
  { staff_id: 'stf-101', service_id: 'srv-101', custom_price: null, custom_duration_minutes: null, is_primary: true, created_at: new Date() },
  { staff_id: 'stf-102', service_id: 'srv-103', custom_price: null, custom_duration_minutes: null, is_primary: true, created_at: new Date() },
  { staff_id: 'stf-102', service_id: 'srv-104', custom_price: null, custom_duration_minutes: null, is_primary: false, created_at: new Date() },
  { staff_id: 'stf-103', service_id: 'srv-102', custom_price: null, custom_duration_minutes: null, is_primary: true, created_at: new Date() },
  { staff_id: 'stf-104', service_id: 'srv-105', custom_price: null, custom_duration_minutes: null, is_primary: true, created_at: new Date() },
];

export const staffRepository = {
  async findById(id: string, client?: PoolClient): Promise<DbStaff | null> {
    if (!isDatabaseConfigured()) {
      return inMemoryStaff.get(id) || null;
    }

    const res = await query<DbStaff>(
      `SELECT * FROM staff WHERE id = $1 LIMIT 1`,
      [id],
      client
    );
    return res.rows[0] || null;
  },

  async findBySalonId(
    salonId: string,
    onlyActive: boolean = true,
    client?: PoolClient
  ): Promise<DbStaff[]> {
    if (!isDatabaseConfigured()) {
      let list = Array.from(inMemoryStaff.values()).filter((s) => s.salon_id === salonId);
      if (onlyActive) list = list.filter((s) => s.is_active);
      return list;
    }

    const where = onlyActive
      ? `WHERE salon_id = $1 AND is_active = TRUE`
      : `WHERE salon_id = $1`;
    const res = await query<DbStaff>(
      `SELECT * FROM staff ${where} ORDER BY rating DESC, created_at ASC`,
      [salonId],
      client
    );
    return res.rows;
  },

  /**
   * Count of ACTIVE staff per salon for the Super Admin console (Phase 18).
   * Salons with no staff are absent from the returned map; callers treat a
   * missing entry as zero.
   */
  async getActiveStaffCounts(salonIds: string[], client?: PoolClient): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (salonIds.length === 0) return counts;

    if (!isDatabaseConfigured()) {
      for (const staff of inMemoryStaff.values()) {
        if (!salonIds.includes(staff.salon_id) || !staff.is_active) continue;
        counts.set(staff.salon_id, (counts.get(staff.salon_id) || 0) + 1);
      }
      return counts;
    }

    const res = await query<{ salon_id: string; active_staff: string }>(
      `SELECT salon_id, COUNT(*)::text AS active_staff
       FROM staff
       WHERE is_active = TRUE AND salon_id = ANY($1::text[])
       GROUP BY salon_id`,
      [salonIds],
      client
    );
    for (const row of res.rows) {
      counts.set(row.salon_id, parseInt(row.active_staff, 10) || 0);
    }
    return counts;
  },

  /** Count active specialists across all salons for platform-level KPIs. */
  async countActiveAll(client?: PoolClient): Promise<number> {
    if (!isDatabaseConfigured()) {
      return Array.from(inMemoryStaff.values()).filter((member) => member.is_active).length;
    }

    const result = await query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM staff WHERE is_active = TRUE',
      [],
      client
    );
    return Number.parseInt(result.rows[0]?.count || '0', 10) || 0;
  },

  async create(dto: CreateStaffDto, client?: PoolClient): Promise<DbStaff> {
    if (!isDatabaseConfigured()) {
      const created: DbStaff = {
        id: dto.id,
        salon_id: dto.salonId,
        user_id: dto.userId || null,
        name: dto.name,
        phone: dto.phone || null,
        role: dto.role,
        specialty: dto.specialty || null,
        avatar_url: dto.avatarUrl || null,
        rating: dto.rating || 5.0,
        is_active: dto.isActive !== false,
        created_at: new Date(),
        updated_at: new Date(),
      };
      inMemoryStaff.set(dto.id, created);
      return created;
    }

    const res = await query<DbStaff>(
      `INSERT INTO staff (
        id, salon_id, user_id, name, phone, role, specialty, avatar_url, rating, is_active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [
        dto.id,
        dto.salonId,
        dto.userId || null,
        dto.name,
        dto.phone || null,
        dto.role,
        dto.specialty || null,
        dto.avatarUrl || null,
        dto.rating || 5.0,
        dto.isActive !== false,
      ],
      client
    );
    return res.rows[0];
  },

  async update(id: string, dto: UpdateStaffDto, client?: PoolClient): Promise<DbStaff | null> {
    if (!isDatabaseConfigured()) {
      const existing = inMemoryStaff.get(id);
      if (!existing) return null;
      if (dto.name !== undefined) existing.name = dto.name;
      if (dto.phone !== undefined) existing.phone = dto.phone;
      if (dto.role !== undefined) existing.role = dto.role;
      if (dto.specialty !== undefined) existing.specialty = dto.specialty;
      if (dto.avatarUrl !== undefined) existing.avatar_url = dto.avatarUrl;
      if (dto.rating !== undefined) existing.rating = dto.rating;
      if (dto.isActive !== undefined) existing.is_active = dto.isActive;
      existing.updated_at = new Date();
      return existing;
    }

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name);
    }
    if (dto.phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      values.push(dto.phone);
    }
    if (dto.role !== undefined) {
      fields.push(`role = $${idx++}`);
      values.push(dto.role);
    }
    if (dto.specialty !== undefined) {
      fields.push(`specialty = $${idx++}`);
      values.push(dto.specialty);
    }
    if (dto.avatarUrl !== undefined) {
      fields.push(`avatar_url = $${idx++}`);
      values.push(dto.avatarUrl);
    }
    if (dto.rating !== undefined) {
      fields.push(`rating = $${idx++}`);
      values.push(dto.rating);
    }
    if (dto.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      values.push(dto.isActive);
    }

    if (fields.length === 0) {
      return this.findById(id, client);
    }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const res = await query<DbStaff>(
      `UPDATE staff SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values,
      client
    );
    return res.rows[0] || null;
  },

  async assignService(
    staffId: string,
    serviceId: string,
    customPrice?: number | null,
    customDuration?: number | null,
    isPrimary: boolean = false,
    client?: PoolClient
  ): Promise<void> {
    if (!isDatabaseConfigured()) {
      const staff = inMemoryStaff.get(staffId);
      const service = await serviceRepository.findById(serviceId);
      if (!staff || !service || staff.salon_id !== service.salon_id) {
        throw new Error('A staff member can only be assigned to a service from the same salon.');
      }

      const idx = inMemoryStaffServices.findIndex((m) => m.staff_id === staffId && m.service_id === serviceId);
      const mapping: DbStaffServiceMapping = {
        staff_id: staffId,
        service_id: serviceId,
        custom_price: customPrice ?? null,
        custom_duration_minutes: customDuration ?? null,
        is_primary: isPrimary,
        created_at: new Date(),
      };
      if (idx >= 0) inMemoryStaffServices[idx] = mapping;
      else inMemoryStaffServices.push(mapping);
      return;
    }

    const result = await query<{ staff_id: string }>(
      `INSERT INTO staff_services (
         staff_id, service_id, custom_price, custom_duration_minutes, is_primary
       )
       SELECT s.id, sv.id, $3, $4, $5
       FROM staff s
       INNER JOIN services sv ON sv.salon_id = s.salon_id
       WHERE s.id = $1 AND sv.id = $2
       ON CONFLICT (staff_id, service_id) DO UPDATE
       SET custom_price = EXCLUDED.custom_price,
           custom_duration_minutes = EXCLUDED.custom_duration_minutes,
           is_primary = EXCLUDED.is_primary
       RETURNING staff_id`,
      [staffId, serviceId, customPrice ?? null, customDuration ?? null, isPrimary],
      client
    );
    if (result.rows.length === 0) {
      throw new Error('A staff member can only be assigned to a service from the same salon.');
    }
  },

  /**
   * Returns staff ids assigned to a service in one query.
   * The caller supplies the candidate roster, preserving its existing order.
   */
  async findAssignedStaffIds(
    staffIds: string[],
    serviceId: string,
    client?: PoolClient
  ): Promise<Set<string>> {
    if (staffIds.length === 0) return new Set();

    if (!isDatabaseConfigured()) {
      const candidates = new Set(staffIds);
      return new Set(
        inMemoryStaffServices
          .filter((mapping) => candidates.has(mapping.staff_id) && mapping.service_id === serviceId)
          .map((mapping) => mapping.staff_id)
      );
    }

    const result = await query<{ staff_id: string }>(
      `SELECT staff_id
       FROM staff_services
       WHERE staff_id = ANY($1::varchar[])
         AND service_id = $2`,
      [staffIds, serviceId],
      client
    );
    return new Set(result.rows.map((row) => row.staff_id));
  },

  /**
   * Loads all service mappings for a roster in a single query.
   * Every requested staff ID is present in the map, even when it has no services.
   */
  async getAssignedServicesForStaffIds(
    staffIds: string[],
    client?: PoolClient
  ): Promise<Map<string, DbStaffServiceMapping[]>> {
    const ids = Array.from(new Set(staffIds.filter(Boolean)));
    const byStaff = new Map<string, DbStaffServiceMapping[]>(ids.map((id) => [id, []]));
    if (ids.length === 0) return byStaff;

    if (!isDatabaseConfigured()) {
      const candidates = new Set(ids);
      for (const mapping of inMemoryStaffServices) {
        if (candidates.has(mapping.staff_id)) byStaff.get(mapping.staff_id)?.push(mapping);
      }
      return byStaff;
    }

    const result = await query<DbStaffServiceMapping>(
      `SELECT * FROM staff_services
       WHERE staff_id = ANY($1::varchar[])
       ORDER BY staff_id ASC, service_id ASC`,
      [ids],
      client
    );
    for (const mapping of result.rows) {
      byStaff.get(mapping.staff_id)?.push(mapping);
    }
    return byStaff;
  },

  async getAssignedServices(staffId: string, client?: PoolClient): Promise<DbStaffServiceMapping[]> {
    if (!isDatabaseConfigured()) {
      return inMemoryStaffServices.filter((m) => m.staff_id === staffId);
    }

    const res = await query<DbStaffServiceMapping>(
      `SELECT * FROM staff_services WHERE staff_id = $1`,
      [staffId],
      client
    );
    return res.rows;
  },

  /** Phase 10: removes a staff-service assignment (scoped by ids). */
  async removeServiceAssignment(staffId: string, serviceId: string, client?: PoolClient): Promise<boolean> {
    if (!isDatabaseConfigured()) {
      const idx = inMemoryStaffServices.findIndex(
        (m) => m.staff_id === staffId && m.service_id === serviceId
      );
      if (idx >= 0) {
        inMemoryStaffServices.splice(idx, 1);
        return true;
      }
      return false;
    }
    const res = await query(
      `DELETE FROM staff_services WHERE staff_id = $1 AND service_id = $2`,
      [staffId, serviceId],
      client
    );
    return (res.rowCount ?? 0) > 0;
  },

  async delete(id: string, client?: PoolClient): Promise<boolean> {
    if (!isDatabaseConfigured()) {
      const existing = inMemoryStaff.get(id);
      if (!existing) return false;
      existing.is_active = false;
      return true;
    }

    const res = await query(
      `UPDATE staff SET is_active = FALSE, updated_at = NOW() WHERE id = $1`,
      [id],
      client
    );
    return (res.rowCount ?? 0) > 0;
  },
};
