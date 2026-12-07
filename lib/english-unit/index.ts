/**
 * The English Unit engine for the app: rubric registry, exam structure,
 * deterministic scoring, mode policy, content contracts. The single source
 * lives in supabase/functions/_shared/english-unit (runtime-neutral, shared
 * with the edge functions and tested in tests/english-unit); this module
 * only re-exports it.
 */
export * from "@/supabase/functions/_shared/english-unit/index.ts";
