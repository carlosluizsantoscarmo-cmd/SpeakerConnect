-- 28/12/2026: data da primeira aprovação e controle do convite ao selo (e-mail 3 dias depois de aprovado).
alter table public.speakers add column if not exists approved_at timestamptz, add column if not exists selo_nudge_at timestamptz;
-- private.guard_speakers: grava approved_at na primeira aprovação e impede o palestrante de alterar approved_at e selo_nudge_at
-- (versão completa aplicada via migração speakers_approved_at_selo_nudge no Supabase).
