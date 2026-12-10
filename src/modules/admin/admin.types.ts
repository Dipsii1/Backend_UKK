import type { AuditAction, DiscountType, EventStatus, OrganizerStatus, OrderStatus } from "../../generated/prisma/client.js";

export type PaginationQuery = {
  page: number;
  limit: number;
};

export type AdminEventQuery = PaginationQuery & {
  search?: string;
  status?: string;
};

export type UserQuery = PaginationQuery & {
  search?: string;
  role?: string;
  is_active?: boolean;
};

export type OrganizerQuery = PaginationQuery & {
  search?: string;
  status?: OrganizerStatus;
};

export type EventQuery = PaginationQuery & {
  status?: EventStatus;
  search?: string;
};

export type TransactionLogQuery = PaginationQuery & {
  status?: OrderStatus;
  start_date?: Date;
  end_date?: Date;
};

export type VoucherQuery = PaginationQuery & {
  search?: string;
  is_active?: boolean;
};

export type PlatformVoucherInput = {
  code: string;
  discount_type: DiscountType;
  discount_value: number;
  max_discount?: number | null;
  quota?: number | null;
  start_at?: Date | null;
  end_at?: Date | null;
};

export type AuditLogQuery = PaginationQuery & {
  action?: AuditAction;
  table_name?: string;
  user_id?: bigint;
  start_date?: Date;
  end_date?: Date;
};

export type ActivityLogQuery = PaginationQuery & {
  user_id?: bigint;
};
