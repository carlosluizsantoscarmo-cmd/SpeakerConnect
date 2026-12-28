-- 28/12/2026: repasse manual por Pix, liberado só pela equipe em casos de acessibilidade.
alter table public.speaker_private add column if not exists payout_mode text not null default 'mp' check (payout_mode in ('mp','manual'));

create or replace function private.guard_speaker_private() returns trigger
language plpgsql set search_path to 'public','private' as $$
begin
  new.updated_at := now();
  if not (private.is_backend() or public.is_admin()) then
    new.gender_source := 'informado';
    -- só a equipe muda a forma de recebimento
    new.payout_mode := case when tg_op = 'UPDATE' then old.payout_mode else 'mp' end;
  end if;
  return new;
end $$;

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
     and not exists (select 1 from public.speaker_mp_accounts m where m.speaker_id = new.id)
     and not exists (select 1 from public.speaker_private g where g.speaker_id = new.id and g.payout_mode = 'manual') then
    raise exception 'Conecte sua conta do Mercado Pago antes de enviar para análise.' using errcode = '23514';
  end if;
  if new.status = 'pending' and old.status is distinct from 'pending'
     and not exists (select 1 from public.speaker_private g where g.speaker_id = new.id and g.gender is not null and g.gender_source = 'informado') then
    raise exception 'Informe seu gênero no perfil antes de enviar para análise.' using errcode = '23514';
  end if;
  return new;
end $function$;
