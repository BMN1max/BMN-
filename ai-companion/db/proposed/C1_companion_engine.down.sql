-- Undo for C1_companion_engine.sql.
-- WARNING: this permanently deletes ALL AI Companion chat history and usage counters. It touches nothing else
-- (public.messages and every other table are not affected). Run it only if you want to remove the Companion storage completely.
DROP FUNCTION IF EXISTS public.companion_usage_add(uuid, date, integer, integer);
DROP TABLE IF EXISTS public.companion_usage;
DROP TABLE IF EXISTS public.companion_messages;
