import { redirect } from "next/navigation";
import { AdminPanel } from "@/components/admin/panel";
import { createClient } from "@/lib/supabase/server";
import { url, key } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";
export default async function Page() {
  if (!url || !key) redirect("/account");
  const db = await createClient();
  // Confirm the user directly with Auth before granting admin access.
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/account?next=/admin");
  const { data } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (data?.role !== "admin") redirect("/account?error=forbidden");
  return <AdminPanel />;
}
