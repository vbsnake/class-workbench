begin;

create extension if not exists pgcrypto;

create table public.records (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null check (entity_type in ('class','student','todo','schedule','daily','trace','finance','exam','score','questionScore')),
  device_id uuid not null,
  payload jsonb not null default '{}'::jsonb,
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, id)
);

create table public.record_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  record_id uuid not null,
  version bigint not null,
  payload jsonb not null,
  deleted_at timestamptz,
  device_id uuid not null,
  recorded_at timestamptz not null default now(),
  primary key (user_id, record_id, version)
);

create table public.sync_operations (
  operation_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  operation_type text not null check (operation_type in ('upsert','delete','restore')),
  base_version bigint not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

create sequence public.change_sequence as bigint;

create table public.change_log (
  sequence bigint primary key default nextval('public.change_sequence'),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_id uuid not null,
  entity_type text not null,
  version bigint not null,
  changed_at timestamptz not null default now()
);

create table public.attachments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0 and size_bytes <= 26214400),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  remote_path text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, remote_path),
  check (remote_path like user_id::text || '/%')
);

create table public.devices (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  platform text not null,
  first_login_at timestamptz not null default now(),
  last_sync_at timestamptz,
  revoked_at timestamptz
);

create index records_user_type_idx on public.records (user_id, entity_type);
create index records_user_updated_idx on public.records (user_id, updated_at desc);
create index records_user_deleted_idx on public.records (user_id, deleted_at) where deleted_at is not null;
create index history_record_idx on public.record_history (user_id, record_id, version desc);
create index operation_user_created_idx on public.sync_operations (user_id, created_at);
create index change_user_sequence_idx on public.change_log (user_id, sequence);
create index attachments_user_updated_idx on public.attachments (user_id, updated_at desc);
create index attachments_user_deleted_idx on public.attachments (user_id, deleted_at) where deleted_at is not null;
create index devices_user_idx on public.devices (user_id, last_sync_at desc);

alter table public.records enable row level security;
alter table public.record_history enable row level security;
alter table public.sync_operations enable row level security;
alter table public.change_log enable row level security;
alter table public.attachments enable row level security;
alter table public.devices enable row level security;

create policy records_select_own on public.records for select using (auth.uid() = user_id);
create policy records_insert_own on public.records for insert with check (auth.uid() = user_id);
create policy records_update_own on public.records for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy records_delete_own on public.records for delete using (auth.uid() = user_id);

create policy history_select_own on public.record_history for select using (auth.uid() = user_id);
create policy history_insert_own on public.record_history for insert with check (auth.uid() = user_id);
create policy history_update_own on public.record_history for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy history_delete_own on public.record_history for delete using (auth.uid() = user_id);

create policy operations_select_own on public.sync_operations for select using (auth.uid() = user_id);
create policy operations_insert_own on public.sync_operations for insert with check (auth.uid() = user_id);
create policy operations_update_own on public.sync_operations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy operations_delete_own on public.sync_operations for delete using (auth.uid() = user_id);

create policy changes_select_own on public.change_log for select using (auth.uid() = user_id);
create policy changes_insert_own on public.change_log for insert with check (auth.uid() = user_id);
create policy changes_update_own on public.change_log for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy changes_delete_own on public.change_log for delete using (auth.uid() = user_id);

create policy attachments_select_own on public.attachments for select using (auth.uid() = user_id);
create policy attachments_insert_own on public.attachments for insert with check (auth.uid() = user_id);
create policy attachments_update_own on public.attachments for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy attachments_delete_own on public.attachments for delete using (auth.uid() = user_id);

create policy devices_select_own on public.devices for select using (auth.uid() = user_id);
create policy devices_insert_own on public.devices for insert with check (auth.uid() = user_id);
create policy devices_update_own on public.devices for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy devices_delete_own on public.devices for delete using (auth.uid() = user_id);

create or replace function public.jsonb_changed_keys(p_base jsonb, p_next jsonb)
returns text[]
language sql
immutable
as $$
  select coalesce(array_agg(key order by key), array[]::text[])
  from (
    select key
    from (select jsonb_object_keys(coalesce(p_base, '{}'::jsonb) || coalesce(p_next, '{}'::jsonb)) as key) keys
    where coalesce(p_base -> key, 'null'::jsonb) is distinct from coalesce(p_next -> key, 'null'::jsonb)
  ) changed;
$$;

create or replace function public.apply_sync_operations(p_operations jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_op jsonb;
  v_existing public.sync_operations%rowtype;
  v_record public.records%rowtype;
  v_base_payload jsonb;
  v_local_changed text[];
  v_remote_changed text[];
  v_overlap text[];
  v_protected text[] := array['name','note','details','studentNo','guardian','guardianPhone','address','rawScore','scaledScore'];
  v_payload jsonb;
  v_version bigint;
  v_updated timestamptz;
  v_result jsonb;
  v_applied jsonb := '[]'::jsonb;
  v_conflicts jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'authentication required'; end if;
  if jsonb_typeof(p_operations) <> 'array' then raise exception 'p_operations must be an array'; end if;

  for v_op in select value from jsonb_array_elements(p_operations)
  loop
    if (v_op ->> 'operation_id') is null or (v_op ->> 'entity_id') is null then
      raise exception 'operation_id and entity_id are required';
    end if;
    select * into v_existing from public.sync_operations
      where operation_id = (v_op ->> 'operation_id')::uuid and user_id = v_user;
    if found then
      if v_existing.result ->> 'kind' = 'applied' then
        v_applied := v_applied || (v_existing.result - 'kind');
      else
        v_conflicts := v_conflicts || (v_existing.result - 'kind');
      end if;
      continue;
    end if;

    select * into v_record from public.records
      where id = (v_op ->> 'entity_id')::uuid and user_id = v_user
      for update;
    v_payload := coalesce(v_op -> 'payload', '{}'::jsonb);

    if found and v_record.version <> (v_op ->> 'base_version')::bigint then
      select payload into v_base_payload from public.record_history
        where user_id = v_user and record_id = v_record.id and version = (v_op ->> 'base_version')::bigint;
      if v_base_payload is not null then
        v_local_changed := public.jsonb_changed_keys(v_base_payload, v_payload);
        v_remote_changed := public.jsonb_changed_keys(v_base_payload, v_record.payload);
        select coalesce(array_agg(value), array[]::text[]) into v_overlap
        from unnest(v_local_changed) value where value = any(v_remote_changed);
      else
        v_overlap := v_protected;
      end if;

      if v_overlap && v_protected or (v_op ->> 'operation_type' = 'delete') <> (v_record.deleted_at is not null) then
        v_result := jsonb_build_object(
          'kind','conflict',
          'operationId',v_op ->> 'operation_id',
          'localRecord',jsonb_build_object('id',v_record.id,'userId',v_user,'deviceId',v_op ->> 'device_id','entityType',v_op ->> 'entity_type','data',v_payload,'createdAt',v_record.created_at,'updatedAt',now(),'deletedAt',case when v_op ->> 'operation_type' = 'delete' then now() else null end,'version',(v_op ->> 'base_version')::bigint,'syncStatus','conflict','lastSyncedAt',null),
          'remoteRecord',jsonb_build_object('id',v_record.id,'userId',v_user,'deviceId',v_record.device_id,'entityType',v_record.entity_type,'data',v_record.payload,'createdAt',v_record.created_at,'updatedAt',v_record.updated_at,'deletedAt',v_record.deleted_at,'version',v_record.version,'syncStatus','synced','lastSyncedAt',now())
        );
        insert into public.sync_operations values ((v_op ->> 'operation_id')::uuid,v_user,v_op ->> 'entity_type',(v_op ->> 'entity_id')::uuid,v_op ->> 'operation_type',(v_op ->> 'base_version')::bigint,v_result,now());
        v_conflicts := v_conflicts || (v_result - 'kind');
        continue;
      end if;
      for v_overlap in select array[value] from unnest(v_local_changed) value
      loop
        if not (v_overlap[1] = any(v_remote_changed)) then
          v_record.payload := jsonb_set(v_record.payload, array[v_overlap[1]], v_payload -> v_overlap[1], true);
        end if;
      end loop;
      v_payload := v_record.payload;
    end if;

    if found then
      insert into public.record_history(user_id,record_id,version,payload,deleted_at,device_id)
      values (v_user,v_record.id,v_record.version,v_record.payload,v_record.deleted_at,v_record.device_id)
      on conflict do nothing;
      v_version := v_record.version + 1;
      v_updated := clock_timestamp();
      update public.records set
        payload = v_payload,
        entity_type = v_op ->> 'entity_type',
        device_id = (v_op ->> 'device_id')::uuid,
        version = v_version,
        updated_at = v_updated,
        deleted_at = case when v_op ->> 'operation_type' = 'delete' then v_updated else null end
      where id = v_record.id and user_id = v_user;
    else
      if (v_op ->> 'base_version')::bigint <> 0 then raise exception 'new record must use base_version 0'; end if;
      v_version := 1;
      v_updated := clock_timestamp();
      insert into public.records(id,user_id,entity_type,device_id,payload,version,created_at,updated_at,deleted_at)
      values ((v_op ->> 'entity_id')::uuid,v_user,v_op ->> 'entity_type',(v_op ->> 'device_id')::uuid,v_payload,v_version,v_updated,v_updated,case when v_op ->> 'operation_type' = 'delete' then v_updated else null end);
    end if;

    insert into public.change_log(user_id,entity_id,entity_type,version)
    values (v_user,(v_op ->> 'entity_id')::uuid,v_op ->> 'entity_type',v_version);
    v_result := jsonb_build_object('kind','applied','operationId',v_op ->> 'operation_id','entityId',v_op ->> 'entity_id','version',v_version,'updatedAt',v_updated);
    insert into public.sync_operations values ((v_op ->> 'operation_id')::uuid,v_user,v_op ->> 'entity_type',(v_op ->> 'entity_id')::uuid,v_op ->> 'operation_type',(v_op ->> 'base_version')::bigint,v_result,now());
    v_applied := v_applied || (v_result - 'kind');
  end loop;
  return jsonb_build_object('applied',v_applied,'conflicts',v_conflicts);
end;
$$;

create or replace function public.pull_changes(p_after_cursor bigint default 0)
returns jsonb
language sql
security invoker
set search_path = public
as $$
  with visible_changes as (
    select c.sequence, r.*
    from public.change_log c
    join public.records r on r.id = c.entity_id and r.user_id = c.user_id
    where c.user_id = auth.uid() and c.sequence > greatest(p_after_cursor, 0)
    order by c.sequence
    limit 5000
  )
  select jsonb_build_object(
    'cursor', coalesce((select max(sequence) from visible_changes), p_after_cursor),
    'changes', coalesce((select jsonb_agg(jsonb_build_object(
      'sequence',sequence,'entity_id',id,'user_id',user_id,'device_id',device_id,'entity_type',entity_type,
      'payload',payload,'version',version,'created_at',created_at,'updated_at',updated_at,'deleted_at',deleted_at
    ) order by sequence) from visible_changes), '[]'::jsonb)
  );
$$;

insert into storage.buckets (id, name, public, file_size_limit)
values ('workbench-attachments','workbench-attachments',false,26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy storage_select_own on storage.objects for select to authenticated
using (bucket_id = 'workbench-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy storage_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'workbench-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy storage_update_own on storage.objects for update to authenticated
using (bucket_id = 'workbench-attachments' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'workbench-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy storage_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'workbench-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

create or replace function public.delete_current_account()
returns void
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'authentication required'; end if;
  delete from storage.objects where bucket_id = 'workbench-attachments' and (storage.foldername(name))[1] = v_user::text;
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.delete_current_account() from public;
grant execute on function public.delete_current_account() to authenticated;
grant execute on function public.apply_sync_operations(jsonb) to authenticated;
grant execute on function public.pull_changes(bigint) to authenticated;

alter publication supabase_realtime add table public.change_log;

commit;
