import { createBackend, SupabaseStore, supabaseAuth } from "./backend.js";
const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
Deno.serve(createBackend({store:new SupabaseStore(url,key),auth:supabaseAuth(url,key)}));
