import type { TeamRole } from "../../utils/organizer-access.js";
import type { EVENT_DOCUMENT_TYPES } from "../../utils/document-storage.js";

export type EventVenueInput = {
  name: string;
  address?: string;
  city_id: bigint;
};

export type EventInput = {
  category_id: bigint;
  venue_id?: bigint;
  venue?: EventVenueInput;
  title: string;
  slug?: string;
  summary?: string;
  description?: string;
  banner?: string;
  thumbnail?: string;
  poster?: string;
  minimum_age?: number;
  dress_code?: string;
  gate_open_at?: Date;
  start_at: Date;
  end_at: Date;
  sales_start_at?: Date;
  sales_end_at?: Date;
};

export type TicketInput = {
  event_id: bigint;
  name: string;
  description?: string;
  price: number;
  quota: number;
  max_purchase?: number;
  wave?: number;
  sale_start_at?: Date;
  sale_end_at?: Date;
  status?: "active" | "sold_out" | "inactive";
};

export type EventDocumentType = (typeof EVENT_DOCUMENT_TYPES)[number];

export type VoucherInput = {
  event_id: bigint;
  ticket_type_id?: bigint | null;
  code: string;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  max_discount?: number | null;
  quota?: number | null;
  start_at?: Date | null;
  end_at?: Date | null;
};

export type MemberInput = { email: string; full_name: string; role: TeamRole };
