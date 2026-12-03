/**
 * The pedagogical rubric engine for the app. The single source lives in
 * supabase/functions/_shared/pedagogy (runtime-neutral, shared with the edge
 * functions and tested in tests/pedagogy); this module only re-exports it.
 */
export * from "@/supabase/functions/_shared/pedagogy/index.ts";
