"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { toLoginEmail, USERNAME_RE } from "@/lib/usernames";
import type { Profile } from "@/lib/types";

type Result = { ok: true } | { ok: false; error: string };

const ROLE = z.enum(["admin", "senior_manager", "supervisor"]);
const PASSWORD = z.string().min(8, "Password must be at least 8 characters").max(72);

/** Only active administrators may manage users. Checked on every call. */
async function requireAdmin(): Promise<Profile> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");
  const { data: me } = await supabase.from("profiles").select("*").eq("id", user.id).single<Profile>();
  if (!me || !me.is_active || me.role !== "admin") throw new Error("Only administrators can manage users");
  return me;
}

async function targetInOrg(me: Profile, userId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("profiles").select("*").eq("id", userId).single<Profile>();
  if (!data || data.org_id !== me.org_id) throw new Error("User not found");
  return data;
}

function fail(e: unknown): Result {
  return { ok: false, error: e instanceof Error ? e.message : String(e) };
}

export async function createUser(input: { username: string; fullName: string; role: string; password: string }): Promise<Result> {
  try {
    const me = await requireAdmin();
    const v = z.object({
      username: z.string().trim().toLowerCase().regex(USERNAME_RE, "Use 2-31 lowercase letters, numbers, dots, dashes or underscores"),
      fullName: z.string().trim().min(1, "Name is required").max(100),
      role: ROLE,
      password: PASSWORD,
    }).parse(input);
    const admin = createAdminClient();
    const email = toLoginEmail(v.username);
    const { data: created, error } = await admin.auth.admin.createUser({
      email, password: v.password, email_confirm: true, user_metadata: { full_name: v.fullName },
    });
    if (error || !created.user) {
      return { ok: false, error: error?.message.includes("already") ? "That username is already taken" : (error?.message ?? "Could not create user") };
    }
    let teamId = me.team_id;
    if (!teamId) {
      const { data: team } = await admin.from("teams").select("id").eq("org_id", me.org_id).order("created_at").limit(1).maybeSingle();
      teamId = team?.id ?? null;
    }
    const colors = ["#0891b2", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#4f46e5", "#0d9488", "#b45309"];
    const { error: pErr } = await admin.from("profiles").insert({
      id: created.user.id, org_id: me.org_id, team_id: v.role === "admin" ? null : teamId,
      full_name: v.fullName, email, role: v.role, avatar_color: colors[Math.floor(Math.random() * colors.length)],
    });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return { ok: false, error: pErr.message };
    }
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error(e.issues[0].message) : e);
  }
}

export async function resetPassword(userId: string, password: string): Promise<Result> {
  try {
    const me = await requireAdmin();
    await targetInOrg(me, userId);
    const pw = PASSWORD.parse(password);
    const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password: pw });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error(e.issues[0].message) : e);
  }
}

export async function setUserActive(userId: string, active: boolean): Promise<Result> {
  try {
    const me = await requireAdmin();
    if (userId === me.id) return { ok: false, error: "You cannot deactivate your own account" };
    await targetInOrg(me, userId);
    const admin = createAdminClient();
    // ban blocks sign-in (and token refresh); history is kept, no new occurrences are generated
    const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
    if (error) return { ok: false, error: error.message };
    const { error: pErr } = await admin.from("profiles").update({ is_active: active }).eq("id", userId);
    if (pErr) return { ok: false, error: pErr.message };
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function changeRole(userId: string, role: string): Promise<Result> {
  try {
    const me = await requireAdmin();
    if (userId === me.id) return { ok: false, error: "You cannot change your own role" };
    const target = await targetInOrg(me, userId);
    const r = ROLE.parse(role);
    let teamId = target.team_id;
    if (r !== "admin" && !teamId) {
      const { data: team } = await createAdminClient().from("teams").select("id").eq("org_id", me.org_id).order("created_at").limit(1).maybeSingle();
      teamId = team?.id ?? null;
    }
    const { error } = await createAdminClient().from("profiles").update({ role: r, team_id: teamId }).eq("id", userId);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
