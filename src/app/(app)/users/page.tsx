import { redirect } from "next/navigation";
import { getContext } from "@/lib/data";
import type { Profile } from "@/lib/types";
import { UsersManager } from "@/components/users/users-manager";

export default async function UsersPage() {
  const { supabase, me } = await getContext();
  if (me.role !== "admin") redirect("/dashboard");
  const { data } = await supabase.from("profiles").select("*").order("is_active", { ascending: false }).order("full_name");
  return <UsersManager users={(data ?? []) as Profile[]} serviceKeyConfigured={!!process.env.SUPABASE_SERVICE_ROLE_KEY} />;
}
