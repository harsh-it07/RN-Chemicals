import { createBrowserClient } from "@supabase/ssr";
import { url, key } from "./env";
export const createClient = () => createBrowserClient(url, key);
