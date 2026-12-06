import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "./helpers/prisma.mock.js";
import { OrganizerService } from "../src/modules/organizer/organizer.service.js";
import { organizerAccess, organizerRoleGuard, teamRoleOf } from "../src/utils/organizer-access.js";
import { ForbiddenError, NotFoundError } from "../src/utils/app-error.js";

vi.mock("../src/lib/prisma.js", async () => ({ prisma: (await import("./helpers/prisma.mock.js")).prismaMock }));

const person = (email: string, name: string | null) => ({ email, userProfiles: name ? [{ full_name: name }] : [] });

describe("organizer team service", () => {
  const repo = (member: unknown = { id: 3n, user_id: 8n }) => ({
    findByOwnerId: vi.fn().mockResolvedValue({ id: 9n, user_id: 1n, status: "verified" }),
    listTeam: vi.fn().mockResolvedValue({ owner: person("owner@x.id", "Owner"), members: [{ id: 3n, user_id: 8n, role: "show_director", created_at: new Date(0), user: person("a@x.id", null) }] }),
    createMember: vi.fn().mockImplementation(async (_org, data) => ({ id: 4n, role: data.role, password: data.password })),
    findMember: vi.fn().mockResolvedValue(member),
    updateMemberRole: vi.fn().mockResolvedValue({ id: 3n, role: "documentation" }),
    removeMember: vi.fn(),
    resetMemberPassword: vi.fn(),
  });

  it("lists the team with the caller role, adds members with a hashed temporary password", async () => {
    const repository = repo();
    const service = new OrganizerService(repository as never);
    await expect(service.listTeam(1n)).resolves.toEqual({
      me: "owner",
      owner: { email: "owner@x.id", full_name: "Owner" },
      members: [{ id: 3n, role: "show_director", created_at: new Date(0), email: "a@x.id", full_name: null }],
    });
    await expect(service.listTeam(8n)).resolves.toMatchObject({ me: "show_director" });
    await expect(service.listTeam(5n)).resolves.toMatchObject({ me: null });
    repository.listTeam.mockResolvedValueOnce(null);
    await expect(service.listTeam(1n)).resolves.toMatchObject({ owner: null, members: [] });

    const added = await service.addMember(1n, { email: "New@X.id", full_name: "Baru", role: "documentation" });
    expect(added).toMatchObject({ email: "new@x.id", full_name: "Baru", role: "documentation" });
    expect(added.temporary_password).toHaveLength(12);
    expect(repository.createMember.mock.calls[0][1].password).not.toBe(added.temporary_password);
  }, 20_000);

  it("changes roles and removes members, but never yourself or another organizer's member", async () => {
    const repository = repo();
    const service = new OrganizerService(repository as never);
    await expect(service.setMemberRole(1n, 3n, "documentation")).resolves.toEqual({ id: 3n, role: "documentation" });
    const reset = await service.resetMemberPassword(1n, 3n);
    expect(reset.temporary_password).toHaveLength(12);
    expect(repository.resetMemberPassword).toHaveBeenCalledWith(8n, expect.not.stringMatching(reset.temporary_password));
    await expect(service.resetMemberPassword(8n, 3n)).rejects.toBeInstanceOf(ForbiddenError);
    await service.removeMember(1n, 3n);
    expect(repository.removeMember).toHaveBeenCalledWith(3n, 8n);
    await expect(service.removeMember(8n, 3n)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(new OrganizerService(repo(null) as never).setMemberRole(1n, 3n, "marketing")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("organizer role guard", () => {
  const run = async (method: string, path: string) => {
    const next = vi.fn();
    await organizerRoleGuard({ method, path, userId: 8n } as never, {} as never, next);
    return next.mock.calls[0][0];
  };
  const as = (owner: boolean, role: string | null) => {
    prismaMock.organizers.findFirst.mockResolvedValue((owner ? { id: 9n } : null) as never);
    prismaMock.organizer_members.findUnique.mockResolvedValue((role ? { role } : null) as never);
  };

  it("lets viewers read only and keeps team changes to owners and admins", async () => {
    expect(await run("GET", "/event")).toBeUndefined();
    as(false, "documentation");
    expect(await run("POST", "/event")).toBeInstanceOf(ForbiddenError);
    as(false, "front_of_house");
    expect(await run("POST", "/event")).toBeInstanceOf(ForbiddenError);
    as(false, "marketing");
    expect(await run("POST", "/event")).toBeUndefined();
    expect(await run("POST", "/team")).toBeInstanceOf(ForbiddenError);
    as(false, "project_manager");
    expect(await run("DELETE", "/team/3")).toBeUndefined();
    as(true, null);
    expect(await run("POST", "/team")).toBeUndefined();
    as(true, null);
    await expect(teamRoleOf(8n)).resolves.toBe("owner");
    as(false, null);
    await expect(teamRoleOf(8n)).resolves.toBeNull();
    prismaMock.organizers.findFirst.mockRejectedValue(new Error("db"));
    expect(await run("PATCH", "/event/1")).toBeInstanceOf(Error);
    expect(organizerAccess(8n)).toEqual({ OR: [{ user_id: 8n }, { members: { some: { user_id: 8n } } }] });
  });
});
