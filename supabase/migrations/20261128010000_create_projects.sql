-- 회로 저장 표 — 내 회로만 보이게(소유자 기준 RLS)
create table if not exists circuits.projects (
  id bigint generated always as identity primary key,
  owner uuid not null default bmr.uid(),
  name text not null default '이름 없는 회로',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table circuits.projects enable row level security;

drop policy if exists "내 회로만 읽기" on circuits.projects;
create policy "내 회로만 읽기" on circuits.projects
  for select to authenticated using (owner = (select bmr.uid()));

drop policy if exists "내 회로 저장" on circuits.projects;
create policy "내 회로 저장" on circuits.projects
  for insert to authenticated with check (owner = (select bmr.uid()));

drop policy if exists "내 회로 고치기" on circuits.projects;
create policy "내 회로 고치기" on circuits.projects
  for update to authenticated using (owner = (select bmr.uid())) with check (owner = (select bmr.uid()));

drop policy if exists "내 회로 지우기" on circuits.projects;
create policy "내 회로 지우기" on circuits.projects
  for delete to authenticated using (owner = (select bmr.uid()));

grant select, insert, update, delete on circuits.projects to authenticated;

create index if not exists projects_owner_updated_idx on circuits.projects (owner, updated_at desc);

create or replace function circuits.projects_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists projects_touch on circuits.projects;
create trigger projects_touch before update on circuits.projects
  for each row execute function circuits.projects_touch();
