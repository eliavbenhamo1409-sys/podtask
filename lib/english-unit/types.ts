/**
 * The types of the English Unit engine, for screens.
 *
 * Types only: importing from here never pulls engine code (rubrics, scoring,
 * the evaluation pipeline) into a browser bundle. Client components import
 * their types from this module and nothing from `@/lib/english-unit`.
 */
export type * from "@/supabase/functions/_shared/english-unit/index.ts";
