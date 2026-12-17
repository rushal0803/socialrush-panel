import "server-only";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function requireAdminApi() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || user.is_anonymous !== false) {
    return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) } as const;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role,is_blocked")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.role !== "admin" || profile.is_blocked !== false) {
    return { response: NextResponse.json({ error: "Admin access required" }, { status: 403 }) } as const;
  }

  return { supabase, user } as const;
}

