-- 27/12/2026: gênero privado do palestrante, lista de quem conectou o Mercado Pago (só equipe)
-- e travas para enviar para análise: gênero informado e Mercado Pago conectado (exceto quem mora fora do Brasil).

create table if not exists public.speaker_private (
  speaker_id uuid primary key references public.speakers(id) on delete cascade,
  gender text check (gender in ('feminino','masculino','outro','nao_informar')),
  gender_source text not null default 'informado' check (gender_source in ('informado','estimado')),
  updated_at timestamptz not null default now()
);
alter table public.speaker_private enable row level security;
revoke all on public.speaker_private from anon, authenticated;
grant select, insert, update on public.speaker_private to authenticated;
drop policy if exists sp_priv_own on public.speaker_private;
create policy sp_priv_own on public.speaker_private for all to authenticated
  using (speaker_id = auth.uid() or public.is_admin())
  with check (speaker_id = auth.uid() or public.is_admin());

create or replace function private.guard_speaker_private() returns trigger
language plpgsql set search_path to 'public','private' as $$
begin
  new.updated_at := now();
  if not (private.is_backend() or public.is_admin()) then new.gender_source := 'informado'; end if;
  return new;
end $$;
drop trigger if exists guard_speaker_private on public.speaker_private;
create trigger guard_speaker_private before insert or update on public.speaker_private
  for each row execute function private.guard_speaker_private();

-- só a equipe vê quem já conectou o Mercado Pago (para os indicadores)
create or replace function public.mp_connected_ids() returns setof uuid
language sql stable security definer set search_path to 'public' as $$
  select speaker_id from public.speaker_mp_accounts where public.is_admin();
$$;
revoke all on function public.mp_connected_ids() from public, anon;
grant execute on function public.mp_connected_ids() to authenticated;

create or replace function private.guard_speakers()
 returns trigger language plpgsql set search_path to 'public', 'private' as $function$
declare bad text;
begin
  new.updated_at := now();
  select string_agg(c, ', ') into bad from unnest(new.categories) c
   where not exists (select 1 from public.categories k where k.name = c);
  if bad is not null then raise exception 'Categoria inválida: %', bad using errcode = '23514'; end if;

  if private.is_backend() or public.is_admin() then return new; end if;

  if new.verified_until is distinct from old.verified_until or new.review_note is distinct from old.review_note
     or new.created_at <> old.created_at or new.id <> old.id then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if not ((old.status in ('draft', 'rejected') and new.status = 'pending')
         or (old.status = 'pending' and new.status = 'draft')) then
      raise exception 'Mudança de situação não permitida.' using errcode = '42501';
    end if;
  end if;
  if new.status = 'pending' and (
       char_length(coalesce(new.headline, '')) < 10 or char_length(coalesce(new.bio, '')) < 80
       or cardinality(new.categories) = 0 or new.city is null or new.uf is null) then
    raise exception 'Complete o perfil antes de enviar: título, apresentação (mín. 80 letras), tema, cidade e UF.' using errcode = '23514';
  end if;
  if new.status = 'pending' and not exists (
       select 1 from public.speaker_documents d
        where d.speaker_id = new.id and d.front_path is not null and d.terms_version is not null
          and (d.back_path is not null or d.front_path ~* '\.pdf$' or d.doc_type in ('Passaporte', 'CNH'))) then
    raise exception 'Envie a foto do seu documento (frente, e verso se for RG ou RNE) e aceite o termo do palestrante antes de enviar para análise.' using errcode = '23514';
  end if;
  if new.status = 'pending' and old.status is distinct from 'pending' and coalesce(new.uf, '') not in ('PT')
     and not exists (select 1 from public.speaker_mp_accounts m where m.speaker_id = new.id) then
    raise exception 'Conecte sua conta do Mercado Pago antes de enviar para análise.' using errcode = '23514';
  end if;
  if new.status = 'pending' and old.status is distinct from 'pending'
     and not exists (select 1 from public.speaker_private g where g.speaker_id = new.id and g.gender is not null and g.gender_source = 'informado') then
    raise exception 'Informe seu gênero no perfil antes de enviar para análise.' using errcode = '23514';
  end if;
  return new;
end $function$;

-- estimativa inicial de gênero pelo primeiro nome (marcada como "estimado"; o palestrante pode informar e substitui)
insert into public.speaker_private (speaker_id, gender, gender_source)
select s.id, case when s.id_short in ('a1c7c7b9','3820e59e','303f81ad','a08e2f67','9d6d573e','1d3ea6b4','1ec8de8a','498b5d83','92cd5d6a','89bb3a02','aa6ce913','bb436d87','70b21071','effb6b69','e6242e30','b833224b','db11e35c','f46fe909','ece8e46d','534e3138','e8545196','ed114e75','e52f600f','227e3c5b','fa838c78','9a9f7591','c31e0e4f','55d8bb13','a9a9cfaf','3b0a267e','1bb66f52','2351688e','ec0b45fb','6d279b26','d478a7ad','b8fc3bbf','cef72f33') then 'masculino' else 'feminino' end, 'estimado'
from public.speakers s
on conflict (speaker_id) do nothing;
