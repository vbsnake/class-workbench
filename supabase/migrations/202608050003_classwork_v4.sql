begin;

alter table public.records drop constraint if exists records_entity_type_check;
alter table public.records add constraint records_entity_type_check check (
  entity_type in (
    'class','student','todo','schedule','daily','trace','finance','exam','score','questionScore',
    'groupPlan','interventionPlan','seatPlan','seatRelation','examCountdown','scheduleProfile',
    'scheduleOverride','serviceCheckIn','studentConversation','homeworkTask','homeworkPerformance',
    'classModuleRecord'
  )
);

commit;
