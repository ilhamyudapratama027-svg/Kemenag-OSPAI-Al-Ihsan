import { createClient } from "@supabase/supabase-js";

window.supabase = Object.assign(window.supabase || {}, {
    createClient
});
