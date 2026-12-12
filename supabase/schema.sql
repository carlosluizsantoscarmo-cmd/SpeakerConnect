-- =====================================================================
-- SpeakerConnect — banco de dados (Supabase)
-- Cole este arquivo inteiro no Supabase: SQL Editor > New query > Run.
-- Pode rodar de novo sem perder dados (cria só o que falta e atualiza as regras).
--
-- Regra de ouro: o navegador usa só a chave pública (anon). Quem protege os dados
-- são as regras abaixo (RLS). Pagamentos e o selo de verificado só mudam pelo
-- servidor (Cloudflare Worker, com a chave service_role).
-- =====================================================================

-- ---------- utilidades ----------
create schema if not exists private;
revoke all on schema private from public;
-- as regras de alteração (gatilhos) rodam com o usuário logado e precisam enxergar as funções daqui
grant usage on schema private to anon, authenticated, service_role;

-- Configurações internas (endereço e senha dos avisos por e-mail). Ninguém do app enxerga.
create table if not exists private.settings (
  key   text primary key,
  value text not null
);

-- Quem está chamando é o servidor (service_role) ou o próprio banco?
create or replace function private.is_backend() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') = 'service_role'
      or current_user in ('postgres', 'supabase_admin', 'service_role');
$$;

-- ---------- tabelas ----------
create table if not exists public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  role              text not null default 'company' check (role in ('speaker', 'company', 'admin')),
  name              text not null check (char_length(name) between 2 and 100),
  email             text,
  phone             text check (phone is null or char_length(phone) <= 30),
  terms_version     text,
  terms_accepted_at timestamptz,
  created_at        timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Temas/categorias de palestra. A equipe pode incluir novas pelo painel.
create table if not exists public.categories (
  name   text primary key check (char_length(name) between 2 and 40),
  sort   int not null default 100,
  active boolean not null default true
);
insert into public.categories (name, sort) values
  ('Liderança', 10), ('Motivacional', 20), ('Vendas', 30), ('Gestão de Pessoas e RH', 40),
  ('Saúde e Bem-Estar', 50), ('Saúde Mental', 55), ('Segurança do Trabalho e SIPAT', 60),
  ('Direito', 70), ('Tecnologia e Inovação', 80), ('Empreendedorismo', 90), ('Marketing', 100),
  ('Finanças', 110), ('Meio Ambiente e ESG', 120), ('Diversidade e Inclusão', 130),
  ('Comunicação e Oratória', 140), ('Educação', 150)
on conflict (name) do nothing;

create table if not exists public.speakers (
  id             uuid primary key references public.profiles(id) on delete cascade,
  public_name    text not null check (char_length(public_name) between 2 and 100),
  headline       text check (headline is null or char_length(headline) <= 120),
  bio            text check (bio is null or char_length(bio) <= 4000),
  categories     text[] not null default '{}' check (cardinality(categories) <= 5),
  topics         text check (topics is null or char_length(topics) <= 1500),
  city           text check (city is null or char_length(city) <= 60),
  uf             text check (uf is null or uf ~ '^[A-Z]{2}$'),
  formats        text[] not null default '{presencial,online}' check (formats <@ array['presencial', 'online']::text[]),
  fee_from_cents int check (fee_from_cents is null or fee_from_cents between 0 and 100000000),
  photo_url      text check (photo_url is null or photo_url ~ '^https://'),
  video_url      text check (video_url is null or video_url ~ '^https://'),
  instagram      text check (instagram is null or char_length(instagram) <= 60),
  linkedin       text check (linkedin is null or linkedin ~ '^https://'),
  status         text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected', 'suspended')),
  review_note    text,
  verified_until timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists speakers_status_idx on public.speakers (status);

create table if not exists public.companies (
  id           uuid primary key references public.profiles(id) on delete cascade,
  company_name text not null check (char_length(company_name) between 2 and 120),
  cnpj         text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  city         text check (city is null or char_length(city) <= 60),
  uf           text check (uf is null or uf ~ '^[A-Z]{2}$'),
  website      text check (website is null or char_length(website) <= 200),
  created_at   timestamptz not null default now()
);

-- Pedido de orçamento: a empresa pede, o palestrante manda o valor, a empresa aceita e paga.
create table if not exists public.quotes (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  speaker_id     uuid not null references public.speakers(id) on delete cascade,
  company_name   text,
  speaker_name   text,
  title          text not null check (char_length(title) between 3 and 120),
  event_date     date,
  format         text not null default 'presencial' check (format in ('presencial', 'online')),
  city           text check (city is null or char_length(city) <= 60),
  uf             text check (uf is null or uf ~ '^[A-Z]{2}$'),
  audience       int check (audience is null or audience between 1 and 100000),
  duration_min   int check (duration_min is null or duration_min between 10 and 1440),
  message        text check (message is null or char_length(message) <= 2000),
  status         text not null default 'requested'
                 check (status in ('requested', 'proposed', 'accepted', 'paid', 'done', 'declined', 'cancelled')),
  amount_cents   int check (amount_cents is null or amount_cents between 100 and 100000000),
  speaker_note   text check (speaker_note is null or char_length(speaker_note) <= 1000),
  proposed_at    timestamptz,
  accepted_at    timestamptz,
  paid_at        timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists quotes_company_idx on public.quotes (company_id, created_at desc);
create index if not exists quotes_speaker_idx on public.quotes (speaker_id, created_at desc);
-- Sinal e saldo: com o evento a 8 dias ou mais, a empresa paga um sinal para confirmar a data e o saldo até 7 dias antes.
alter table public.quotes add column if not exists deposit_cents int check (deposit_cents is null or deposit_cents > 0);
alter table public.quotes add column if not exists deposit_paid_at timestamptz;
alter table public.quotes add column if not exists balance_due_on date;
alter table public.quotes add column if not exists balance_paid_at timestamptz;
alter table public.quotes add column if not exists balance_reminders smallint not null default 0;

create table if not exists public.quote_messages (
  id         uuid primary key default gen_random_uuid(),
  quote_id   uuid not null references public.quotes(id) on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists quote_messages_idx on public.quote_messages (quote_id, created_at);

-- Pagamentos (selo de verificado e contratações). Só o servidor grava.
create table if not exists public.payments (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('verified', 'quote')),
  user_id          uuid references public.profiles(id) on delete set null,
  quote_id         uuid references public.quotes(id) on delete set null,
  speaker_id       uuid references public.speakers(id) on delete set null,
  description      text,
  amount_cents     int not null check (amount_cents > 0),
  commission_cents int not null default 0,
  payout_cents     int not null default 0,
  status           text not null default 'pending',
  mp_payment_id    text,
  payer_name       text,
  payer_email      text,
  payout_done_at   timestamptz,
  paid_at          timestamptz,
  refunded_at      timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);
-- full = pagamento integral; deposit = sinal; balance = saldo. refunded_cents: devolução parcial (cancelamento com taxa).
alter table public.payments add column if not exists stage text not null default 'full' check (stage in ('full', 'deposit', 'balance'));
alter table public.payments add column if not exists refunded_cents int not null default 0;
create index if not exists payments_quote_idx on public.payments (quote_id, stage);

-- ---------- novo usuário: cria o perfil sozinho ----------
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  r     text  := case when m->>'role' = 'speaker' then 'speaker' else 'company' end; -- nunca 'admin'
  nm    text  := left(coalesce(nullif(trim(m->>'name'), ''), split_part(new.email, '@', 1)), 100);
begin
  if char_length(nm) < 2 then nm := nm || ' ' || nm; end if;
  insert into public.profiles (id, role, name, email, phone, terms_version, terms_accepted_at)
  values (new.id, r, nm, new.email, left(nullif(trim(m->>'phone'), ''), 30),
          left(m->>'terms_version', 30), case when m ? 'terms_version' then now() end)
  on conflict (id) do nothing;
  if r = 'speaker' then
    insert into public.speakers (id, public_name) values (new.id, nm) on conflict (id) do nothing;
  else
    insert into public.companies (id, company_name)
    values (new.id, left(coalesce(nullif(trim(m->>'company_name'), ''), nm), 120))
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Mantém o e-mail do perfil igual ao do login.
create or replace function private.sync_user_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after update of email on auth.users
  for each row execute function private.sync_user_email();

-- ---------- regras de alteração (o que cada um pode mudar) ----------
create or replace function private.guard_profiles() returns trigger
language plpgsql as $$
begin
  if private.is_backend() or public.is_admin() then return new; end if;
  if new.id <> old.id or new.role <> old.role or new.email is distinct from old.email
     or new.created_at <> old.created_at then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_profiles on public.profiles;
create trigger guard_profiles before update on public.profiles
  for each row execute function private.guard_profiles();

create or replace function private.guard_speakers() returns trigger
language plpgsql as $$
declare bad text;
begin
  new.updated_at := now();
  -- categorias precisam existir na lista
  select string_agg(c, ', ') into bad from unnest(new.categories) c
   where not exists (select 1 from public.categories k where k.name = c);
  if bad is not null then raise exception 'Categoria inválida: %', bad using errcode = '23514'; end if;

  if private.is_backend() or public.is_admin() then return new; end if;

  if new.verified_until is distinct from old.verified_until or new.review_note is distinct from old.review_note
     or new.created_at <> old.created_at or new.id <> old.id then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    -- o palestrante só pode enviar o perfil para análise (ou voltar para rascunho enquanto espera)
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
  return new;
end $$;
drop trigger if exists guard_speakers on public.speakers;
create trigger guard_speakers before insert or update on public.speakers
  for each row execute function private.guard_speakers();

create or replace function private.guard_companies() returns trigger
language plpgsql as $$
begin
  if private.is_backend() or public.is_admin() then return new; end if;
  if new.id <> old.id or new.created_at <> old.created_at then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_companies on public.companies;
create trigger guard_companies before update on public.companies
  for each row execute function private.guard_companies();

-- Pedido de orçamento: preenche os nomes e controla quem muda o quê.
create or replace function private.guard_quotes() returns trigger
language plpgsql set search_path = public as $$
declare me uuid := auth.uid();
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.company_name := (select company_name from public.companies where id = new.company_id);
    new.speaker_name := (select public_name from public.speakers where id = new.speaker_id);
    if private.is_backend() or public.is_admin() then return new; end if;
    if new.company_id is distinct from me then
      raise exception 'Só a própria empresa pode pedir orçamento.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.speakers where id = new.speaker_id and status = 'approved') then
      raise exception 'Este palestrante não está disponível.' using errcode = '23514';
    end if;
    if new.status <> 'requested' or new.amount_cents is not null or new.speaker_note is not null
       or new.paid_at is not null or new.proposed_at is not null or new.accepted_at is not null
       or new.deposit_cents is not null or new.deposit_paid_at is not null or new.balance_paid_at is not null
       or new.balance_due_on is not null or coalesce(new.balance_reminders, 0) <> 0 then
      raise exception 'Pedido inválido.' using errcode = '42501';
    end if;
    new.created_at := now();
    return new;
  end if;

  -- UPDATE
  if private.is_backend() or public.is_admin() then return new; end if;
  if new.id <> old.id or new.company_id <> old.company_id or new.speaker_id <> old.speaker_id
     or new.company_name is distinct from old.company_name or new.speaker_name is distinct from old.speaker_name
     or new.created_at <> old.created_at or new.paid_at is distinct from old.paid_at
     -- sinal e saldo: só o servidor grava
     or (new.deposit_cents, new.deposit_paid_at, new.balance_paid_at, new.balance_due_on, new.balance_reminders)
        is distinct from (old.deposit_cents, old.deposit_paid_at, old.balance_paid_at, old.balance_due_on, old.balance_reminders) then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;

  if me = old.speaker_id then
    -- o palestrante não mexe nos dados do evento
    if (new.title, new.event_date, new.format, new.city, new.uf, new.audience, new.duration_min, new.message)
       is distinct from (old.title, old.event_date, old.format, old.city, old.uf, old.audience, old.duration_min, old.message)
       or new.accepted_at is distinct from old.accepted_at then
      raise exception 'Só a empresa pode mudar os dados do evento.' using errcode = '42501';
    end if;
    if new.status = 'proposed' and old.status in ('requested', 'proposed') then
      if new.amount_cents is null then raise exception 'Informe o valor da proposta.' using errcode = '23514'; end if;
      new.proposed_at := now();
      return new;
    end if;
    if new.status = 'declined' and old.status in ('requested', 'proposed') then
      return new;
    end if;
    if new.status = old.status and new.amount_cents is not distinct from old.amount_cents
       and new.speaker_note is not distinct from old.speaker_note then
      return new;
    end if;
    raise exception 'Mudança não permitida neste momento.' using errcode = '42501';
  end if;

  if me = old.company_id then
    if new.amount_cents is distinct from old.amount_cents or new.speaker_note is distinct from old.speaker_note
       or new.proposed_at is distinct from old.proposed_at then
      raise exception 'Só o palestrante define o valor.' using errcode = '42501';
    end if;
    -- dados do evento só podem mudar antes da proposta
    if old.status <> 'requested' and
       (new.title, new.event_date, new.format, new.city, new.uf, new.audience, new.duration_min, new.message)
       is distinct from (old.title, old.event_date, old.format, old.city, old.uf, old.audience, old.duration_min, old.message) then
      raise exception 'Depois da proposta, combine mudanças pelas mensagens.' using errcode = '42501';
    end if;
    if new.status = old.status then
      if new.accepted_at is distinct from old.accepted_at then
        raise exception 'Mudança não permitida.' using errcode = '42501';
      end if;
      return new;
    end if;
    if new.status = 'accepted' and old.status = 'proposed' then new.accepted_at := now(); return new; end if;
    if new.status = 'cancelled' and old.status in ('requested', 'proposed', 'accepted') then return new; end if;
    if new.status = 'done' and old.status = 'paid' then
      if old.deposit_cents is not null and old.balance_paid_at is null then
        raise exception 'Pague o saldo antes de marcar a palestra como realizada.' using errcode = '23514';
      end if;
      return new;
    end if;
    raise exception 'Mudança não permitida neste momento.' using errcode = '42501';
  end if;

  raise exception 'Sem permissão.' using errcode = '42501';
end $$;
drop trigger if exists guard_quotes on public.quotes;
create trigger guard_quotes before insert or update on public.quotes
  for each row execute function private.guard_quotes();

-- ---------- RLS: quem enxerga o quê ----------
alter table public.profiles       enable row level security;
alter table public.categories     enable row level security;
alter table public.speakers       enable row level security;
alter table public.companies      enable row level security;
alter table public.quotes         enable row level security;
alter table public.quote_messages enable row level security;
alter table public.payments       enable row level security;

-- Sem acesso para visitantes, a não ser o que for liberado abaixo.
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on public.categories to anon, authenticated;
grant select on public.speakers to anon, authenticated;
grant update (public_name, headline, bio, categories, topics, city, uf, formats, fee_from_cents,
              photo_url, video_url, instagram, linkedin, status) on public.speakers to authenticated;
grant select, update (name, phone, terms_version, terms_accepted_at) on public.profiles to authenticated;
grant select, update (company_name, cnpj, city, uf, website) on public.companies to authenticated;
grant select, insert, update on public.quotes to authenticated;
grant select, insert on public.quote_messages to authenticated;
grant select on public.payments to authenticated;
-- a equipe (admin) também precisa destes:
grant insert, update, delete on public.categories to authenticated;
grant update, delete on public.speakers to authenticated;
grant update (role) on public.profiles to authenticated;
grant update (payout_done_at, status) on public.payments to authenticated;
grant delete on public.quotes to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- profiles: cada um vê o seu; a equipe vê todos.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- categories: todos leem; só a equipe muda.
drop policy if exists categories_read on public.categories;
create policy categories_read on public.categories for select using (true);
drop policy if exists categories_admin on public.categories;
create policy categories_admin on public.categories for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- speakers: perfis aprovados são públicos; o dono e a equipe veem o resto.
drop policy if exists speakers_read on public.speakers;
create policy speakers_read on public.speakers for select
  using (status = 'approved' or id = auth.uid() or public.is_admin());
drop policy if exists speakers_update on public.speakers;
create policy speakers_update on public.speakers for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
drop policy if exists speakers_delete on public.speakers;
create policy speakers_delete on public.speakers for delete to authenticated using (public.is_admin());

-- companies: só a própria empresa e a equipe. O palestrante vê apenas o nome da empresa no pedido
-- (site e CNPJ levariam ao contato antes do pagamento).
drop policy if exists companies_read on public.companies;
create policy companies_read on public.companies for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists companies_update on public.companies;
create policy companies_update on public.companies for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- quotes: só as duas partes e a equipe.
drop policy if exists quotes_read on public.quotes;
create policy quotes_read on public.quotes for select to authenticated
  using (company_id = auth.uid() or speaker_id = auth.uid() or public.is_admin());
drop policy if exists quotes_insert on public.quotes;
create policy quotes_insert on public.quotes for insert to authenticated
  with check (company_id = auth.uid());
drop policy if exists quotes_update on public.quotes;
create policy quotes_update on public.quotes for update to authenticated
  using (company_id = auth.uid() or speaker_id = auth.uid() or public.is_admin())
  with check (company_id = auth.uid() or speaker_id = auth.uid() or public.is_admin());
drop policy if exists quotes_delete on public.quotes;
create policy quotes_delete on public.quotes for delete to authenticated using (public.is_admin());

-- mensagens: só quem participa do pedido.
drop policy if exists qm_read on public.quote_messages;
create policy qm_read on public.quote_messages for select to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_id
                 and (q.company_id = auth.uid() or q.speaker_id = auth.uid() or public.is_admin())));
drop policy if exists qm_insert on public.quote_messages;
create policy qm_insert on public.quote_messages for insert to authenticated
  with check (sender_id = auth.uid() and exists (
    select 1 from public.quotes q where q.id = quote_id
      and (q.company_id = auth.uid() or q.speaker_id = auth.uid())
      and q.status not in ('declined', 'cancelled')));

-- payments: o pagante vê os seus; o palestrante vê os da contratação dele; a equipe vê todos.
drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated
  using (user_id = auth.uid() or public.is_admin()
         or (kind = 'quote' and status = 'paid' and speaker_id = auth.uid()));
drop policy if exists payments_admin on public.payments;
create policy payments_admin on public.payments for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- contato liberado só depois do pagamento ----------
create or replace function public.quote_contacts(qid uuid)
returns table (company_contact text, company_phone text, company_email text,
               speaker_contact text, speaker_phone text, speaker_email text)
language sql stable security definer set search_path = public as $$
  select pc.name, pc.phone, pc.email, ps.name, ps.phone, ps.email
    from public.quotes q
    join public.profiles pc on pc.id = q.company_id
    join public.profiles ps on ps.id = q.speaker_id
   where q.id = qid
     and q.status in ('paid', 'done')
     and (q.company_id = auth.uid() or q.speaker_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.quote_contacts(uuid) from public, anon;
grant execute on function public.quote_contacts(uuid) to authenticated;

-- ---------- avisos por e-mail (o servidor monta e envia o e-mail) ----------
-- Precisa da extensão pg_net (Database > Extensions > pg_net) e destas duas linhas, com os seus valores:
--   insert into private.settings values ('notify_url', 'https://SEU-SITE/api/aviso') on conflict (key) do update set value = excluded.value;
--   insert into private.settings values ('notify_secret', 'A MESMA SENHA DO NOTIFY_SECRET NO CLOUDFLARE') on conflict (key) do update set value = excluded.value;
-- Sem isso, nada é enviado e o resto funciona normalmente.
create or replace function private.notify(kind text, ref uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare u text; s text;
begin
  select value into u from private.settings where key = 'notify_url';
  select value into s from private.settings where key = 'notify_secret';
  if u is null or s is null then return; end if;
  begin
    perform net.http_post(
      url := u,
      body := jsonb_build_object('type', kind, 'id', ref),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sc-secret', s)
    );
  exception when others then
    raise warning 'aviso não enviado: %', sqlerrm; -- nunca trava a ação do usuário
  end;
end $$;

create or replace function private.on_quote_change() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify('pedido_novo', new.id);
  elsif new.status is distinct from old.status then
    if new.status = 'proposed' then perform private.notify('proposta_recebida', new.id);
    elsif new.status = 'accepted' then perform private.notify('proposta_aceita', new.id);
    elsif new.status = 'declined' then perform private.notify('pedido_recusado', new.id);
    elsif new.status = 'cancelled' and public.is_admin() then perform private.notify('pedido_encerrado', new.id);
    elsif new.status = 'cancelled' then perform private.notify('pedido_cancelado', new.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists on_quote_change on public.quotes;
create trigger on_quote_change after insert or update on public.quotes
  for each row execute function private.on_quote_change();

create or replace function private.on_speaker_change() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'pending' then perform private.notify('perfil_para_analise', new.id);
    elsif new.status = 'approved' then perform private.notify('perfil_aprovado', new.id);
    elsif new.status = 'rejected' then perform private.notify('perfil_recusado', new.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists on_speaker_change on public.speakers;
create trigger on_speaker_change after update on public.speakers
  for each row execute function private.on_speaker_change();

create or replace function private.on_message() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  -- no máximo um aviso por conversa a cada 30 minutos, para não lotar a caixa de entrada
  if not exists (select 1 from public.quote_messages m
                  where m.quote_id = new.quote_id and m.sender_id = new.sender_id and m.id <> new.id
                    and m.created_at > now() - interval '30 minutes') then
    perform private.notify('mensagem_nova', new.id);
  end if;
  return null;
end $$;
drop trigger if exists on_message on public.quote_messages;
create trigger on_message after insert on public.quote_messages
  for each row execute function private.on_message();

-- ---------- Mercado Pago dos palestrantes (Split) ----------
-- O palestrante conecta a conta dele; o pagamento da empresa cai direto lá e a plataforma recebe só a comissão.
-- Os tokens ficam cifrados pelo servidor e só o servidor (service_role) lê esta tabela.
create table if not exists public.speaker_mp_accounts (
  speaker_id    uuid primary key references public.speakers(id) on delete cascade,
  mp_user_id    text not null,
  access_token  text not null,
  refresh_token text,
  expires_at    timestamptz,
  connected_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.speaker_mp_accounts enable row level security;
revoke all on public.speaker_mp_accounts from anon, authenticated;

alter table public.payments add column if not exists split boolean not null default false;
alter table public.payments add column if not exists mp_seller_id text;
alter table public.payments add column if not exists method text;
alter table public.payments add column if not exists pix_code text;
alter table public.payments add column if not exists pix_qr text;
alter table public.payments add column if not exists pix_expires_at timestamptz;
alter table public.speaker_mp_accounts add column if not exists public_key text;

-- Diz só se o palestrante já conectou a conta (sem mostrar nada da conta).
create or replace function public.mp_connected(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.speaker_mp_accounts where speaker_id = sid);
$$;
revoke all on function public.mp_connected(uuid) from public, anon;
grant execute on function public.mp_connected(uuid) to authenticated;

-- ---------- documento e termo do palestrante (privado) ----------
-- Só o próprio palestrante e a equipe veem. Exigido para enviar o perfil para análise.
create table if not exists public.speaker_documents (
  speaker_id    uuid primary key references public.speakers(id) on delete cascade,
  doc_type      text check (doc_type is null or doc_type in ('RG', 'CNH', 'RNE', 'Passaporte')),
  front_path    text check (front_path is null or front_path ~ '^[0-9a-f-]{36}/'),
  back_path     text check (back_path is null or back_path ~ '^[0-9a-f-]{36}/'),
  sent_at       timestamptz,
  terms_version text check (terms_version is null or char_length(terms_version) <= 30),
  terms_at      timestamptz,
  updated_at    timestamptz not null default now()
);
alter table public.speaker_documents enable row level security;
revoke all on public.speaker_documents from anon, authenticated;
grant select, insert, update (doc_type, front_path, back_path, terms_version) on public.speaker_documents to authenticated;

create or replace function private.guard_speaker_documents() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.speaker_id <> old.speaker_id then
    raise exception 'Você não pode alterar esse campo.' using errcode = '42501';
  end if;
  -- os arquivos precisam estar na pasta do próprio palestrante
  if (new.front_path is not null and split_part(new.front_path, '/', 1) <> new.speaker_id::text)
     or (new.back_path is not null and split_part(new.back_path, '/', 1) <> new.speaker_id::text) then
    raise exception 'Arquivo inválido.' using errcode = '42501';
  end if;
  if new.front_path is distinct from (case when tg_op = 'UPDATE' then old.front_path end)
     or new.back_path is distinct from (case when tg_op = 'UPDATE' then old.back_path end) then
    new.sent_at := now();
  elsif tg_op = 'UPDATE' then
    new.sent_at := old.sent_at;
  end if;
  if new.terms_version is distinct from (case when tg_op = 'UPDATE' then old.terms_version end) then
    new.terms_at := case when new.terms_version is null then null else now() end;
  elsif tg_op = 'UPDATE' then
    new.terms_at := old.terms_at;
  end if;
  return new;
end $$;
drop trigger if exists guard_speaker_documents on public.speaker_documents;
create trigger guard_speaker_documents before insert or update on public.speaker_documents
  for each row execute function private.guard_speaker_documents();

drop policy if exists sdoc_read on public.speaker_documents;
create policy sdoc_read on public.speaker_documents for select to authenticated
  using (speaker_id = auth.uid() or public.is_admin());
drop policy if exists sdoc_insert on public.speaker_documents;
create policy sdoc_insert on public.speaker_documents for insert to authenticated
  with check (speaker_id = auth.uid() and exists (select 1 from public.speakers where id = auth.uid()));
drop policy if exists sdoc_update on public.speaker_documents;
create policy sdoc_update on public.speaker_documents for update to authenticated
  using (speaker_id = auth.uid()) with check (speaker_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists docs_insert on storage.objects;
create policy docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists docs_select on storage.objects;
create policy docs_select on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists docs_update on storage.objects;
create policy docs_update on storage.objects for update to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists docs_delete on storage.objects;
create policy docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- fotos dos palestrantes (Storage) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- o envio da foto também precisa enxergar os próprios arquivos (o Supabase confere isso ao gravar)
drop policy if exists fotos_select on storage.objects;
create policy fotos_select on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists fotos_insert on storage.objects;
create policy fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists fotos_update on storage.objects;
create policy fotos_update on storage.objects for update to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists fotos_delete on storage.objects;
create policy fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- sem troca de contato antes do pagamento ----------
-- Telefone, e-mail, redes sociais, links e combinados "por fora" são recusados em tudo o que a
-- outra parte lê antes do pagamento: chat, pedido, proposta e perfil público do palestrante.
create or replace function private.has_contact(t text, strict boolean default true) returns boolean
language plpgsql immutable set search_path = '' as $$
declare s text; d text;
begin
  if t is null or t = '' then return false; end if;
  s := translate(lower(t), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn');
  s := replace(s, 'speakerconnect.com.br', ' ');
  -- e-mail (inclusive "fulano arroba gmail ponto com")
  if s ~ '[a-z0-9._%+-]+\s*(@|\(at\)|\[at\]|\marroba\M)\s*[a-z0-9-]+\s*(\.|\(dot\)|\mponto\M)\s*[a-z]{2,}' then return true; end if;
  -- links e domínios
  if s ~ '(https?:|www\.|wa\.me|api\.whatsapp|bit\.ly|linktr\.ee|t\.me/|instagram\.com|linkedin\.com|facebook\.com|tiktok\.com|youtube\.com/@)' then return true; end if;
  -- domínio colado ("site.com") ou com espaços na mesma linha ("site . com"); "vida.\n\nCom uma" é fim de frase, não domínio
  if s ~ '\m[a-z0-9-]{2,}\.(com|net|org|br|me|io|app|site|online|link|bio)\M' then return true; end if;
  if s ~ '\m[a-z0-9-]{2,}[ \t]*\.[ \t]*(com|net|org|br|me|io|app|site|online|link|bio)\M(?![ \t\n]*[a-z0-9])' then return true; end if;
  -- @ de rede social
  if s ~ '(^|[^a-z0-9._])@[a-z0-9._]{3,}' then return true; end if;
  -- palavras de contato ou de pagamento por fora
  if s ~ '\m(whats\s*app|whatsapp|whats|wpp|zap|zapzap|telegram|e-?mail|gmail|hotmail|outlook|telefone|celular|ligacao|me liga|me ligue|liga pra mim|ligo pra voce|(meu|seu|teu) (contato|numero|zap|whats|fone|celular|email)|passa (o|seu|teu) (contato|numero)|numero de contato|contato direto|chave pix|meu pix|por fora|fora da plataforma|fora do app|fora do site|deposito em conta|conta bancaria|direto comigo|sem a plataforma)\M' then return true; end if;
  -- no chat e no pedido, citar a rede social também conta ("me chama no insta"); no perfil público, não
  -- (o palestrante pode ter uma palestra sobre Instagram ou LinkedIn)
  if strict and s ~ '\m(instagram|insta|ig|linkedin|facebook|fb|tiktok|youtube|direct|dm|inbox|skype|signal)\M' then return true; end if;
  -- números por extenso viram dígitos ("nove nove seis...")
  d := s;
  d := regexp_replace(d, '\mzero\M', '0', 'g');  d := regexp_replace(d, '\m(um|uma)\M', '1', 'g');
  d := regexp_replace(d, '\m(dois|duas)\M', '2', 'g'); d := regexp_replace(d, '\mtres\M', '3', 'g');
  d := regexp_replace(d, '\mquatro\M', '4', 'g'); d := regexp_replace(d, '\mcinco\M', '5', 'g');
  d := regexp_replace(d, '\m(seis|meia)\M', '6', 'g'); d := regexp_replace(d, '\msete\M', '7', 'g');
  d := regexp_replace(d, '\moito\M', '8', 'g');  d := regexp_replace(d, '\mnove\M', '9', 'g');
  -- telefone: 9 ou mais dígitos seguidos (aceitando espaços, pontos, traços e parênteses) ou 0000-0000
  d := regexp_replace(d, '\m\d{1,2}/\d{1,2}(/\d{2,4})?\M', ' data ', 'g');               -- datas não contam
  d := regexp_replace(d, '\m\d{1,2}[.-]\d{1,2}[.-](19|20)\d{2}\M', ' data ', 'g');
  if d ~ '(\d[\s.()_*/-]*){9,}' then return true; end if;
  if d ~ '\m\d{4}[\s.-]?\d{4}\M' and not d ~ '\m(19|20)\d{2}[\s.-]+(19|20)\d{2}\M' then return true; end if;
  return false;
end $$;

-- registro das tentativas (só a equipe lê)
create table if not exists public.contact_attempts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles(id) on delete cascade,
  quote_id   uuid references public.quotes(id) on delete set null,
  field      text not null check (char_length(field) <= 40),
  body       text not null check (char_length(body) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists contact_attempts_idx on public.contact_attempts (created_at desc);
alter table public.contact_attempts enable row level security;
revoke all on public.contact_attempts from anon, authenticated;
grant select, delete on public.contact_attempts to authenticated;
drop policy if exists ca_admin on public.contact_attempts;
create policy ca_admin on public.contact_attempts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- o app chama esta função quando um texto é recusado; ela confere de novo antes de registrar
create or replace function public.log_contact_attempt(p_field text, p_body text, p_quote uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (private.has_contact(p_body) or private.has_contact(p_body, false)) then return; end if;
  if (select count(*) from public.contact_attempts where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then return; end if;
  if p_quote is not null and not exists (select 1 from public.quotes q where q.id = p_quote
      and (q.company_id = auth.uid() or q.speaker_id = auth.uid())) then p_quote := null; end if;
  insert into public.contact_attempts (user_id, quote_id, field, body)
  values (auth.uid(), p_quote, left(coalesce(p_field, 'texto'), 40), left(p_body, 4000));
end $$;
revoke execute on function public.log_contact_attempt(text, text, uuid) from public, anon;
grant execute on function public.log_contact_attempt(text, text, uuid) to authenticated;

create or replace function private.no_contact(t text, strict boolean default true) returns void
language plpgsql set search_path = '' as $$
begin
  if private.has_contact(t, strict) then
    raise exception 'Por segurança, telefone, e-mail, redes sociais e links só podem ser trocados depois do pagamento pela plataforma.'
      using errcode = 'P0001';
  end if;
end $$;

create or replace function private.guard_contact_msg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.quotes q where q.id = new.quote_id and q.status in ('paid', 'done')) then
    perform private.no_contact(new.body);
  end if;
  return new;
end $$;
drop trigger if exists guard_contact_msg on public.quote_messages;
create trigger guard_contact_msg before insert on public.quote_messages
  for each row execute function private.guard_contact_msg();

create or replace function private.guard_contact_quote() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('paid', 'done') then return new; end if;
  if tg_op = 'INSERT' or new.title is distinct from old.title then perform private.no_contact(new.title); end if;
  if tg_op = 'INSERT' or new.message is distinct from old.message then perform private.no_contact(new.message); end if;
  if tg_op = 'INSERT' or new.speaker_note is distinct from old.speaker_note then perform private.no_contact(new.speaker_note); end if;
  return new;
end $$;
drop trigger if exists guard_contact_quote on public.quotes;
create trigger guard_contact_quote before insert or update on public.quotes
  for each row execute function private.guard_contact_quote();

-- perfil público: sem contato no nome, frase, biografia e palestras; redes sociais não são mais publicadas
create or replace function private.guard_contact_speaker() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.instagram := null;
  new.linkedin := null;
  if new.video_url is not null and (tg_op = 'INSERT' or new.video_url is distinct from old.video_url) and new.video_url !~ '^https://(www\.|m\.)?(youtube\.com/(watch\?v=|shorts/|embed/)|youtu\.be/|vimeo\.com/|player\.vimeo\.com/video/)[A-Za-z0-9_-]' then
    raise exception 'Use um link do YouTube ou do Vimeo para o vídeo.' using errcode = 'P0001';
  end if;
  if new.photo_url is not null and (tg_op = 'INSERT' or new.photo_url is distinct from old.photo_url) and new.photo_url !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/fotos/' then
    raise exception 'Envie a foto pelo próprio app.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' or new.public_name is distinct from old.public_name then perform private.no_contact(new.public_name, false); end if;
  if tg_op = 'INSERT' or new.headline is distinct from old.headline then perform private.no_contact(new.headline, false); end if;
  if tg_op = 'INSERT' or new.bio is distinct from old.bio then perform private.no_contact(new.bio, false); end if;
  if tg_op = 'INSERT' or new.topics is distinct from old.topics then perform private.no_contact(new.topics, false); end if;
  return new;
end $$;
drop trigger if exists guard_contact_speaker on public.speakers;
create trigger guard_contact_speaker before insert or update on public.speakers
  for each row execute function private.guard_contact_speaker();

create or replace function private.guard_contact_company() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.company_name is distinct from old.company_name then perform private.no_contact(new.company_name, false); end if;
  return new;
end $$;
drop trigger if exists guard_contact_company on public.companies;
create trigger guard_contact_company before insert or update on public.companies
  for each row execute function private.guard_contact_company();

-- apaga redes sociais que já estavam publicadas
update public.speakers set instagram = null, linkedin = null where instagram is not null or linkedin is not null;

revoke execute on function private.has_contact(text, boolean) from public, anon, authenticated;
revoke execute on function private.no_contact(text, boolean) from public, anon, authenticated;
revoke execute on function private.guard_contact_msg() from public, anon, authenticated;
revoke execute on function private.guard_contact_quote() from public, anon, authenticated;
revoke execute on function private.guard_contact_speaker() from public, anon, authenticated;
revoke execute on function private.guard_contact_company() from public, anon, authenticated;

-- Ninguém chama estas funções diretamente; só os gatilhos.
revoke execute on function private.notify(text, uuid) from public, anon, authenticated;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
revoke execute on function private.sync_user_email() from public, anon, authenticated;

-- ---------- Empresas Parceiras (logo no site) ----------
-- A empresa envia a logo e autoriza a exibição; a equipe aprova; só então aparece no site.
alter table public.companies add column if not exists logo_url text;
alter table public.companies add column if not exists logo_consent boolean not null default false;
alter table public.companies add column if not exists logo_status text not null default 'none';
alter table public.companies add column if not exists logo_reviewed_at timestamptz;
alter table public.companies drop constraint if exists companies_logo_url_check;
alter table public.companies add constraint companies_logo_url_check
  check (logo_url is null or logo_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/fotos/');
alter table public.companies drop constraint if exists companies_logo_status_check;
alter table public.companies add constraint companies_logo_status_check
  check (logo_status in ('none', 'pending', 'approved', 'rejected'));

grant update (logo_url, logo_consent, logo_status) on public.companies to authenticated;

create or replace function private.guard_company_logo() returns trigger
language plpgsql as $$
begin
  if private.is_backend() or public.is_admin() then
    if tg_op = 'UPDATE' and new.logo_status is distinct from old.logo_status and new.logo_status in ('approved', 'rejected') then
      new.logo_reviewed_at := now();
    end if;
    if new.logo_url is null or not new.logo_consent then new.logo_status := 'none'; end if;
    return new;
  end if;
  -- a empresa só pode usar imagens da própria pasta
  if new.logo_url is not null and (tg_op = 'INSERT' or new.logo_url is distinct from old.logo_url)
     and position('/fotos/' || new.id::text || '/' in new.logo_url) = 0 then
    raise exception 'Envie a logo pelo próprio app.' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    new.logo_status := case when new.logo_url is not null and new.logo_consent then 'pending' else 'none' end;
    new.logo_reviewed_at := null;
    return new;
  end if;
  -- quem decide a aprovação é a equipe
  new.logo_status := old.logo_status;
  new.logo_reviewed_at := old.logo_reviewed_at;
  if new.logo_url is null or not new.logo_consent then
    new.logo_status := 'none';
  elsif new.logo_url is distinct from old.logo_url or not old.logo_consent or old.logo_status = 'none' then
    new.logo_status := 'pending';
  end if;
  return new;
end $$;
drop trigger if exists guard_company_logo on public.companies;
create trigger guard_company_logo before insert or update on public.companies
  for each row execute function private.guard_company_logo();

create or replace function private.on_company_logo() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.logo_status = 'pending' and old.logo_status is distinct from 'pending' then
    perform private.notify('logo_para_analise', new.id);
  end if;
  return null;
end $$;
drop trigger if exists on_company_logo on public.companies;
create trigger on_company_logo after update on public.companies
  for each row execute function private.on_company_logo();

-- O que o site mostra: só nome e logo das empresas que autorizaram e foram aprovadas.
create or replace function public.partner_logos()
returns table (company_name text, logo_url text)
language sql stable security definer set search_path = public as $$
  select c.company_name, c.logo_url from public.companies c
  where c.logo_consent and c.logo_status = 'approved' and c.logo_url is not null
  order by c.logo_reviewed_at nulls last, c.created_at
  limit 60;
$$;
revoke execute on function public.partner_logos() from public;
grant execute on function public.partner_logos() to anon, authenticated;
revoke execute on function private.on_company_logo() from public, anon, authenticated;

-- ---------- lembrete de perfil incompleto ----------
-- O servidor envia até 2 e-mails para quem ficou em rascunho (1 dia e 4 dias depois do cadastro).
alter table public.speakers add column if not exists profile_reminders smallint not null default 0;
alter table public.speakers add column if not exists profile_reminded_at timestamptz;

-- ---------- primeiro acesso da equipe ----------
-- Depois de criar sua conta pelo app, rode (trocando o e-mail):
--   update public.profiles set role = 'admin' where email = 'seu-email@exemplo.com';

-- ---------- pedidos de indicação ("Nós indicamos", no site) ----------
-- O site manda para /api/indicacao; o servidor grava aqui com a service_role. Só a equipe lê e atualiza.
create table if not exists public.leads (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        text not null check (char_length(name) between 2 and 120),
  company     text not null check (char_length(company) between 2 and 160),
  email       text not null check (char_length(email) between 5 and 200),
  phone       text check (char_length(phone) <= 30),
  theme       text not null check (char_length(theme) <= 80),
  event_date  date,
  place       text check (char_length(place) <= 120),
  format      text check (format in ('presencial', 'online', 'indefinido')),
  audience    int check (audience is null or audience between 1 and 100000),
  budget      text check (char_length(budget) <= 40),
  message     text check (char_length(message) <= 2000),
  source      text check (char_length(source) <= 200),
  ip_hash     text check (char_length(ip_hash) <= 64),
  status      text not null default 'new' check (status in ('new', 'contacted', 'won', 'lost')),
  notes       text check (char_length(notes) <= 2000),
  updated_at  timestamptz not null default now()
);
-- pedidos vindos das páginas de entidades parceiras (ex.: /cindes)
alter table public.leads add column if not exists partner text;
alter table public.leads drop constraint if exists leads_partner_chk;
alter table public.leads add constraint leads_partner_chk check (partner is null or partner in ('cindes','cdl'));
create index if not exists leads_created_idx on public.leads (created_at desc);
create index if not exists leads_ip_idx on public.leads (ip_hash, created_at desc);
alter table public.leads enable row level security;
revoke all on public.leads from anon, authenticated;
grant select, update (status, notes, updated_at) on public.leads to authenticated;
drop policy if exists leads_admin_read on public.leads;
create policy leads_admin_read on public.leads for select to authenticated using (public.is_admin());
drop policy if exists leads_admin_update on public.leads;
create policy leads_admin_update on public.leads for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- Contatos de entidades (página /entidades) usam a mesma tabela: kind = 'entidade', role = cargo, audience = nº de associados.
alter table public.leads add column if not exists kind text not null default 'indicacao' check (kind in ('indicacao', 'entidade'));
alter table public.leads add column if not exists role text check (char_length(role) <= 120);
create index if not exists leads_kind_idx on public.leads (kind, created_at desc);

-- Nota fiscal: como o palestrante emite (empresa com CNPJ, MEI ou RPA de autônomo). Vazio = não informou.
alter table public.speakers add column if not exists invoice text check (invoice is null or invoice in ('cnpj', 'mei', 'rpa'));
grant update (invoice) on public.speakers to authenticated;
-- Endereço com nome: /palestrante/nome-do-palestrante-<id_short>
alter table public.speakers add column if not exists id_short text generated always as (left(id::text, 8)) stored;
create index if not exists speakers_id_short_idx on public.speakers (id_short);

-- ---------- Certificados de participação (QR Code) ----------
-- A equipe cria um "evento de certificado" para cada palestra e mostra o QR Code no local.
-- O participante abre o link, informa nome e e-mail e recebe o certificado na hora.
-- Qualquer pessoa confere um certificado pelo código em /certificado.
-- Ninguém de fora lê as tabelas: tudo passa pelas funções abaixo, que só devolvem o necessário.

create table if not exists public.cert_events (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  quote_id      uuid references public.quotes(id) on delete set null,
  company_name  text not null check (char_length(company_name) between 2 and 120),
  event_name    text check (event_name is null or char_length(event_name) <= 120),
  talk_title    text not null check (char_length(talk_title) between 3 and 160),
  speaker_name  text not null check (char_length(speaker_name) between 2 and 80),
  event_date    date not null,
  duration_min  int check (duration_min is null or duration_min between 10 and 1440),
  open          boolean not null default true,
  closes_on     date,                       -- último dia para emitir (vazio = 7 dias após o evento)
  created_at    timestamptz not null default now()
);

create table if not exists public.certificates (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.cert_events(id) on delete cascade,
  code        text not null unique,
  name        text not null check (char_length(name) between 3 and 80),
  email       text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160),
  created_at  timestamptz not null default now()
);
create unique index if not exists certificates_event_email on public.certificates (event_id, lower(email));
create index if not exists certificates_event on public.certificates (event_id);

alter table public.cert_events enable row level security;
alter table public.certificates enable row level security;
drop policy if exists cert_events_admin on public.cert_events;
create policy cert_events_admin on public.cert_events for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists certificates_admin on public.certificates;
create policy certificates_admin on public.certificates for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.cert_events, public.certificates from anon;
grant select, insert, update, delete on public.cert_events, public.certificates to authenticated;

-- Assinatura do palestrante para os certificados: fica numa tabela própria (não sai na lista pública de palestrantes).
-- O palestrante envia uma vez no app; entra sozinha em todo certificado dos eventos dele (cert_events.speaker_id).
create table if not exists public.speaker_signatures (
  speaker_id  uuid primary key references public.speakers(id) on delete cascade,
  url         text not null,
  updated_at  timestamptz not null default now(),
  constraint speaker_signatures_url_check check (
    url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/fotos/'
    and position('/fotos/' || speaker_id::text || '/' in url) > 0)
);
alter table public.speaker_signatures enable row level security;
drop policy if exists speaker_signatures_own on public.speaker_signatures;
create policy speaker_signatures_own on public.speaker_signatures for all to authenticated
  using (speaker_id = auth.uid() or public.is_admin()) with check (speaker_id = auth.uid() or public.is_admin());
revoke all on public.speaker_signatures from anon;
grant select, insert, update, delete on public.speaker_signatures to authenticated;
alter table public.cert_events add column if not exists speaker_id uuid references public.speakers(id) on delete set null;

-- dados públicos de um evento (para a tela de emissão)
create or replace function public.cert_event_info(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('company_name', company_name, 'event_name', event_name, 'talk_title', talk_title,
           'speaker_name', speaker_name, 'event_date', event_date, 'duration_min', duration_min,
           'open', open and current_date <= coalesce(closes_on, event_date + 7) and current_date >= event_date - 1)
    from public.cert_events where code = lower(trim(p_code));
$$;

-- emite (ou devolve o já emitido para o mesmo e-mail, corrigindo o nome)
create or replace function public.issue_certificate(p_code text, p_name text, p_email text) returns jsonb
language plpgsql volatile security definer set search_path = public, private as $$
declare ev public.cert_events; c public.certificates; nm text; em text; fresh boolean := false;
begin
  select * into ev from public.cert_events where code = lower(trim(p_code));
  if ev.id is null then raise exception 'Evento não encontrado. Confira o QR Code.' using errcode = 'P0002'; end if;
  if not (ev.open and current_date <= coalesce(ev.closes_on, ev.event_date + 7) and current_date >= ev.event_date - 1) then
    raise exception 'A emissão de certificados deste evento está encerrada.' using errcode = '23514';
  end if;
  nm := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  em := lower(trim(coalesce(p_email, '')));
  if char_length(nm) < 3 or nm !~ '\s' then raise exception 'Informe seu nome completo.' using errcode = '23514'; end if;
  if char_length(nm) > 80 then raise exception 'Nome muito longo.' using errcode = '23514'; end if;
  if em !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Informe um e-mail válido.' using errcode = '23514'; end if;

  select * into c from public.certificates where event_id = ev.id and lower(email) = em;
  if c.id is null then
    if (select count(*) from public.certificates where event_id = ev.id) >= 3000 then
      raise exception 'Limite de certificados deste evento atingido. Fale com a organização.' using errcode = '23514';
    end if;
    insert into public.certificates (event_id, code, name, email)
    values (ev.id, 'SC-' || to_char(ev.event_date, 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)), nm, em)
    returning * into c;
    fresh := true;
  elsif c.name <> nm then
    update public.certificates set name = nm where id = c.id returning * into c;
  end if;
  if fresh then perform private.notify('certificado_emitido', c.id); end if;
  return jsonb_build_object('code', c.code, 'name', c.name, 'issued_at', c.created_at,
    'company_name', ev.company_name, 'event_name', ev.event_name, 'talk_title', ev.talk_title,
    'speaker_name', ev.speaker_name, 'event_date', ev.event_date, 'duration_min', ev.duration_min,
    'speaker_signature', (select url from public.speaker_signatures where speaker_id = ev.speaker_id),
    'can_review', ev.speaker_id is not null and current_date <= ev.event_date + 30);
end $$;

-- confere um certificado pelo código (não mostra o e-mail)
create or replace function public.verify_certificate(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', c.code, 'name', c.name, 'issued_at', c.created_at,
           'company_name', ev.company_name, 'event_name', ev.event_name, 'talk_title', ev.talk_title,
           'speaker_name', ev.speaker_name, 'event_date', ev.event_date, 'duration_min', ev.duration_min,
           'speaker_signature', (select url from public.speaker_signatures where speaker_id = ev.speaker_id))
    from public.certificates c join public.cert_events ev on ev.id = c.event_id
   where c.code = upper(trim(p_code));
$$;

revoke execute on function public.cert_event_info(text), public.issue_certificate(text, text, text), public.verify_certificate(text) from public;
grant execute on function public.cert_event_info(text), public.issue_certificate(text, text, text), public.verify_certificate(text) to anon, authenticated;

-- ---------- Avaliações verificadas dos palestrantes ----------
-- Só avalia quem participou de verdade:
--   participante: quem emitiu o certificado do evento (código + e-mail usado na emissão);
--   empresa: a contratante, depois de marcar a palestra como realizada.
-- Cada certificado e cada pedido avaliam uma vez (pode corrigir a própria avaliação).
-- A equipe pode ocultar uma avaliação; ninguém de fora lê a tabela direto, só pelas funções.

create table if not exists public.speaker_reviews (
  id             uuid primary key default gen_random_uuid(),
  speaker_id     uuid not null references public.speakers(id) on delete cascade,
  source         text not null check (source in ('participant', 'company')),
  certificate_id uuid unique references public.certificates(id) on delete cascade,
  quote_id       uuid unique references public.quotes(id) on delete cascade,
  rating         int  not null check (rating between 1 and 5),
  comment        text check (comment is null or char_length(comment) <= 400),
  author         text not null check (char_length(author) between 2 and 120),
  talk_title     text,
  event_date     date,
  hidden         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((source = 'participant') = (certificate_id is not null) and (source = 'company') = (quote_id is not null))
);
create index if not exists speaker_reviews_speaker on public.speaker_reviews (speaker_id, created_at desc);
alter table public.speaker_reviews enable row level security;
drop policy if exists speaker_reviews_admin on public.speaker_reviews;
create policy speaker_reviews_admin on public.speaker_reviews for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.speaker_reviews from anon;
grant select, update on public.speaker_reviews to authenticated;

-- "Maria Aparecida Souza" -> "Maria S."
create or replace function private.short_name(n text) returns text
language sql immutable set search_path = '' as $$
  select case when array_length(p, 1) > 1 then p[1] || ' ' || left(p[array_length(p, 1)], 1) || '.' else p[1] end
    from (select regexp_split_to_array(trim(n), '\s+') p) x;
$$;

-- participante avalia pela página do certificado
create or replace function public.review_from_certificate(p_code text, p_email text, p_rating int, p_comment text) returns jsonb
language plpgsql volatile security definer set search_path = public, private as $$
declare c public.certificates; ev public.cert_events; cm text;
begin
  select * into c from public.certificates where code = upper(trim(p_code)) and lower(email) = lower(trim(coalesce(p_email, '')));
  if c.id is null then raise exception 'Certificado não encontrado.' using errcode = 'P0002'; end if;
  select * into ev from public.cert_events where id = c.event_id;
  if ev.speaker_id is null then raise exception 'Este evento não recebe avaliações.' using errcode = '23514'; end if;
  if current_date > ev.event_date + 30 then raise exception 'O prazo para avaliar este evento terminou.' using errcode = '23514'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Escolha de 1 a 5 estrelas.' using errcode = '23514'; end if;
  cm := nullif(left(regexp_replace(trim(coalesce(p_comment, '')), '\s+', ' ', 'g'), 400), '');
  if cm is not null and private.has_contact(cm, false) then raise exception 'Não inclua telefone, e-mail, redes sociais ou links na avaliação.' using errcode = 'P0001'; end if;
  insert into public.speaker_reviews (speaker_id, source, certificate_id, rating, comment, author, talk_title, event_date)
  values (ev.speaker_id, 'participant', c.id, p_rating, cm, private.short_name(c.name), ev.talk_title, ev.event_date)
  on conflict (certificate_id) do update set rating = excluded.rating, comment = excluded.comment, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- empresa avalia o pedido depois de marcar a palestra como realizada
create or replace function public.review_quote(p_quote uuid, p_rating int, p_comment text) returns jsonb
language plpgsql volatile security definer set search_path = public, private as $$
declare q public.quotes; cm text; cn text;
begin
  select * into q from public.quotes where id = p_quote and company_id = auth.uid();
  if q.id is null then raise exception 'Pedido não encontrado.' using errcode = 'P0002'; end if;
  if q.status <> 'done' then raise exception 'Avalie depois de marcar a palestra como realizada.' using errcode = '23514'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Escolha de 1 a 5 estrelas.' using errcode = '23514'; end if;
  cm := nullif(left(regexp_replace(trim(coalesce(p_comment, '')), '\s+', ' ', 'g'), 400), '');
  if cm is not null and private.has_contact(cm, false) then raise exception 'Não inclua telefone, e-mail, redes sociais ou links na avaliação.' using errcode = 'P0001'; end if;
  select coalesce(nullif(trim(c.company_name), ''), q.company_name) into cn from public.companies c where c.id = q.company_id;
  insert into public.speaker_reviews (speaker_id, source, quote_id, rating, comment, author, talk_title, event_date)
  values (q.speaker_id, 'company', q.id, p_rating, cm, coalesce(cn, q.company_name, 'Empresa'), q.title, q.event_date)
  on conflict (quote_id) do update set rating = excluded.rating, comment = excluded.comment, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- a própria avaliação do pedido (para o app mostrar o que a empresa já mandou)
create or replace function public.my_quote_review(p_quote uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('rating', r.rating, 'comment', r.comment)
    from public.speaker_reviews r join public.quotes q on q.id = r.quote_id
   where r.quote_id = p_quote and q.company_id = auth.uid();
$$;

-- o que o perfil público mostra: média, total e as mais recentes (sem e-mail, sem ids)
create or replace function public.speaker_reviews_public(p_speaker uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'count', count(*),
    'avg', round(avg(rating)::numeric, 1),
    'items', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select r.rating, r.comment, r.author, r.source, r.talk_title, r.event_date, r.created_at
          from public.speaker_reviews r
         where r.speaker_id = p_speaker and not r.hidden
         order by (r.comment is null), r.created_at desc limit 12) x), '[]'::jsonb))
    from public.speaker_reviews r join public.speakers s on s.id = r.speaker_id
   where r.speaker_id = p_speaker and not r.hidden and s.status = 'approved';
$$;

revoke execute on function public.review_from_certificate(text, text, int, text), public.review_quote(uuid, int, text),
  public.my_quote_review(uuid), public.speaker_reviews_public(uuid) from public;
grant execute on function public.review_from_certificate(text, text, int, text), public.speaker_reviews_public(uuid) to anon, authenticated;
grant execute on function public.review_quote(uuid, int, text), public.my_quote_review(uuid) to authenticated;
revoke execute on function private.short_name(text) from public, anon, authenticated;

-- ---------- registro de contas apagadas ----------
-- Quando uma conta que teve pedidos de orçamento é apagada, o servidor guarda aqui uma cópia dos dados
-- de identificação, dos pedidos e das mensagens, e o documento continua no armazenamento privado.
-- Serve de prova em caso de contratação por fora da plataforma, contestação ou cobrança (LGPD, art. 16, II e III
-- e art. 7º, VI). Só a equipe lê; ninguém escreve pelo app (o servidor usa a chave de serviço).
create table if not exists public.deleted_accounts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null,
  role         text,
  deleted_at   timestamptz not null default now(),
  keep_until   date not null,
  doc_paths    text[] not null default '{}',
  data         jsonb not null
);
alter table public.deleted_accounts enable row level security;
drop policy if exists deleted_accounts_admin on public.deleted_accounts;
create policy deleted_accounts_admin on public.deleted_accounts for select using (public.is_admin());
revoke all on public.deleted_accounts from anon, authenticated;
grant select on public.deleted_accounts to authenticated;

-- Assistente de indicação (IA): registro de uso para limitar abusos e ver o que as empresas pedem.
create table if not exists public.ai_requests (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  query text,
  suggested text[],
  tokens_in int,
  tokens_out int,
  created_at timestamptz not null default now()
);
create index if not exists ai_requests_ip_time on public.ai_requests (ip_hash, created_at desc);
alter table public.ai_requests enable row level security;
revoke all on public.ai_requests from anon, authenticated;

-- Gastos da SpeakerConnect (painel da equipe › Gastos). Só a equipe lê e escreve.
-- recurring_expenses: contas que se repetem todo mês (vencimento no dia `due_day`).
-- expenses: cada gasto feito. Valor e data podem ficar em branco até a equipe conferir o comprovante.
create table if not exists public.recurring_expenses (
  id           uuid primary key default gen_random_uuid(),
  description  text not null check (char_length(description) between 2 and 120),
  category     text not null default 'Outros' check (char_length(category) <= 40),
  amount_cents int check (amount_cents is null or amount_cents >= 0),
  due_day      int not null check (due_day between 1 and 31),
  method       text check (method is null or char_length(method) <= 30),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create table if not exists public.expenses (
  id           uuid primary key default gen_random_uuid(),
  spent_on     date,
  category     text not null default 'Outros' check (char_length(category) <= 40),
  description  text not null check (char_length(description) between 2 and 160),
  amount_cents int check (amount_cents is null or amount_cents >= 0),
  method       text check (method is null or char_length(method) <= 30),
  notes        text check (notes is null or char_length(notes) <= 500),
  recurring_id uuid references public.recurring_expenses(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists expenses_spent_on on public.expenses (spent_on desc);
alter table public.recurring_expenses enable row level security;
alter table public.expenses enable row level security;
drop policy if exists recurring_expenses_admin on public.recurring_expenses;
create policy recurring_expenses_admin on public.recurring_expenses for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists expenses_admin on public.expenses;
create policy expenses_admin on public.expenses for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.recurring_expenses, public.expenses from anon;
grant select, insert, update, delete on public.recurring_expenses, public.expenses to authenticated;
