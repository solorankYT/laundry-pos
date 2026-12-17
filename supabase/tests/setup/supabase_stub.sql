-- For CI and local checks only, on a plain Postgres (not Supabase): the few pieces of Supabase
-- that the migrations use (roles, auth.users, auth.uid(), auth.jwt(), the realtime publication).
-- Never run this on a real Supabase project.
-- Roles belong to the whole server, so they may already exist from an earlier run.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth; create schema extensions;
create extension pg_trgm schema extensions;
create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz, encrypted_password text, raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), updated_at timestamptz default now(), email_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema auth, extensions to anon, authenticated, service_role;
grant select on auth.users to service_role;
create publication supabase_realtime;
grant usage on schema public to anon, authenticated, service_role;
