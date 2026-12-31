import { AdminPanel } from "@/components/admin/panel";
import { requireAdmin } from "@/lib/supabase/authz";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireAdmin("/admin");
  return <AdminPanel />;
}
