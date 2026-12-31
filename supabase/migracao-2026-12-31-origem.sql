-- Origem da visita (anúncio, busca orgânica, rede social) gravada no cadastro e no pedido.
-- Texto curto vindo do navegador (public/origem.js). Só a equipe/backend pode alterar depois de gravado.
alter table public.profiles add column if not exists origin text check (char_length(origin) <= 200);
alter table public.quotes   add column if not exists origin text check (char_length(origin) <= 200);

create or replace function private.handle_new_user()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  m     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  r     text  := case when m->>'role' = 'speaker' then 'speaker' else 'company' end; -- nunca 'admin'
  nm    text  := left(coalesce(nullif(trim(m->>'name'), ''), split_part(new.email, '@', 1)), 100);
begin
  if private.phone_taken(m->>'phone', new.id) then
    raise exception 'Esse WhatsApp já está cadastrado em outra conta.' using errcode = '23505';
  end if;
  if char_length(nm) < 2 then nm := nm || ' ' || nm; end if;
  insert into public.profiles (id, role, name, email, phone, terms_version, terms_accepted_at, origin)
  values (new.id, r, nm, new.email, left(nullif(trim(m->>'phone'), ''), 30),
          left(m->>'terms_version', 30), case when m ? 'terms_version' then now() end,
          left(nullif(trim(m->>'origin'), ''), 200))
  on conflict (id) do nothing;
  if r = 'speaker' then
    insert into public.speakers (id, public_name) values (new.id, nm) on conflict (id) do nothing;
  else
    insert into public.companies (id, company_name)
    values (new.id, left(coalesce(nullif(trim(m->>'company_name'), ''), nm), 120))
    on conflict (id) do nothing;
  end if;
  return new;
end $function$;

create or replace function private.guard_profiles()
 returns trigger language plpgsql set search_path to 'public', 'private'
as $function$
begin
  if private.is_backend() or public.is_admin() then return new; end if;
  if new.id <> old.id or new.role <> old.role or new.email is distinct from old.email
     or new.created_at <> old.created_at or new.origin is distinct from old.origin then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  if new.phone is distinct from old.phone and private.phone_taken(new.phone, new.id) then
    raise exception 'Esse WhatsApp já está cadastrado em outra conta. Se precisar de ajuda, fale com a gente no WhatsApp (27) 99613-3207.' using errcode = '23505';
  end if;
  return new;
end $function$;

-- pedido: a origem é gravada só na criação
create or replace function private.guard_quote_origin()
 returns trigger language plpgsql set search_path to 'public', 'private'
as $function$
begin
  if private.is_backend() or public.is_admin() then return new; end if;
  if new.origin is distinct from old.origin then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  return new;
end $function$;
drop trigger if exists guard_quote_origin on public.quotes;
create trigger guard_quote_origin before update on public.quotes for each row execute function private.guard_quote_origin();
