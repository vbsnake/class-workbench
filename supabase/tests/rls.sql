begin;
create extension if not exists pgtap;
select plan(7);

insert into auth.users(id,email) values
  ('00000000-0000-0000-0000-00000000000a','user-a@example.test'),
  ('00000000-0000-0000-0000-00000000000b','user-b@example.test')
on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',true);

insert into public.records(id,user_id,entity_type,device_id,payload)
values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','student','20000000-0000-0000-0000-000000000001','{"name":"A"}');

select is((select count(*)::int from public.records where user_id = '00000000-0000-0000-0000-00000000000a'),1,'用户A可读取自己的记录');
select is((select count(*)::int from public.records where user_id = '00000000-0000-0000-0000-00000000000b'),0,'用户A不能读取用户B记录');
select throws_ok($$insert into public.records(id,user_id,entity_type,device_id,payload) values ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000b','student','20000000-0000-0000-0000-000000000001','{}')$$,'42501',null,'用户A不能伪造用户B新增数据');

set local role postgres;
insert into public.records(id,user_id,entity_type,device_id,payload)
values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000b','student','20000000-0000-0000-0000-000000000002','{"name":"B"}');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',true);
update public.records set payload = '{"name":"hacked"}' where id = '10000000-0000-0000-0000-000000000003';
select is((select payload ->> 'name' from public.records where id = '10000000-0000-0000-0000-000000000003'),null,'用户A不能修改且看不到用户B记录');
delete from public.records where id = '10000000-0000-0000-0000-000000000003';

set local role postgres;
select is((select count(*)::int from public.records where id = '10000000-0000-0000-0000-000000000003'),1,'用户A不能删除用户B记录');

insert into storage.objects(bucket_id,name,owner_id) values ('workbench-attachments','00000000-0000-0000-0000-00000000000b/30000000-0000-0000-0000-000000000001/private.jpg','00000000-0000-0000-0000-00000000000b') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',true);
select is((select count(*)::int from storage.objects where name like '00000000-0000-0000-0000-00000000000b/%'),0,'用户A不能读取用户B附件');
select throws_ok($$insert into storage.objects(bucket_id,name,owner_id) values ('workbench-attachments','00000000-0000-0000-0000-00000000000b/fake/file.jpg','00000000-0000-0000-0000-00000000000a')$$,'42501',null,'用户A不能写入用户B附件路径');

select * from finish();
rollback;
