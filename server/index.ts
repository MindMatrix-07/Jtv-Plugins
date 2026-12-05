import { createBackend, SupabaseStore, supabaseAuth, createJioCipher } from "./backend.js";
const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
Deno.serve(createBackend({store:new SupabaseStore(url,key),auth:supabaseAuth(url,key),jioCipher:createJioCipher(key),
  adminEnvProofHash:"5724861a187437b8e248e1c5185b64041250c21c99e21abcd92b21c6a41b0a02",
  adminAuthUserId:"e3f42af0-031a-45b3-ad72-2e1afd5487f5"}));
