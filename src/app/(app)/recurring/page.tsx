import { getContext } from "@/lib/data";
import type { Template } from "@/lib/types";
import { RecurringManager } from "@/components/recurring/recurring-manager";

export default async function RecurringPage() {
  const { supabase } = await getContext();
  const { data } = await supabase
    .from("recurring_task_templates")
    .select("*")
    .neq("state", "archived")
    .order("title");
  return <RecurringManager templates={(data ?? []) as Template[]} />;
}
