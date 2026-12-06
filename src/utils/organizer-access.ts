import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { ForbiddenError } from "./app-error.js";

/** Filter organizer yang boleh diakses user: miliknya sendiri atau tempat ia jadi anggota tim. */
export const organizerAccess = (userId: bigint) => ({
  OR: [{ user_id: userId }, { members: { some: { user_id: userId } } }],
});

export type TeamAccess = "manage" | "edit" | "checkin" | "view";

/** Jabatan kru -> tingkat akses. Urutan dan isi harus sama dengan frontend (OrganizerTeam). */
export const TEAM_ROLES = {
  project_manager: "manage",
  show_director: "edit",
  finance_admin: "edit",
  creative: "edit",
  marketing: "edit",
  front_of_house: "checkin",
  security: "checkin",
  stage_manager: "view",
  technical_crew: "view",
  production_crew: "view",
  liaison_officer: "view",
  logistics: "view",
  documentation: "view",
} as const satisfies Record<string, TeamAccess>;

export type TeamRole = keyof typeof TEAM_ROLES;
export const TEAM_ROLE_KEYS = Object.keys(TEAM_ROLES) as [TeamRole, ...TeamRole[]];

export const canEdit = (role: TeamRole) => TEAM_ROLES[role] === "manage" || TEAM_ROLES[role] === "edit";
export const canCheckIn = (role: TeamRole) => TEAM_ROLES[role] !== "view";

export async function teamRoleOf(userId: bigint): Promise<"owner" | TeamRole | null> {
  if (await prisma.organizers.findFirst({ where: { user_id: userId }, select: { id: true } })) return "owner";
  const member = await prisma.organizer_members.findUnique({ where: { user_id: userId }, select: { role: true } });
  return member?.role ?? null;
}

/** Perubahan data butuh akses ubah; mengelola tim hanya pemilik dan Project Manager. */
export const organizerRoleGuard = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    if (req.method === "GET") return next();
    const role = await teamRoleOf(req.userId!);
    if (!role || role === "owner") return next();
    if (req.path.startsWith("/team")) {
      return next(TEAM_ROLES[role] === "manage" ? undefined : new ForbiddenError("Hanya pemilik atau Project Manager yang bisa mengelola tim"));
    }
    next(canEdit(role) ? undefined : new ForbiddenError("Peran kamu hanya bisa melihat data"));
  } catch (error) {
    next(error);
  }
};
