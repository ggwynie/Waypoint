-- D-23: listings carry the fee as the source states it; null shows "Fee not stated".
alter table app.opportunities add column if not exists fee text;
alter table app.opportunities drop constraint if exists opportunities_fee_check;
alter table app.opportunities add constraint opportunities_fee_check check (fee is null or char_length(fee) <= 100);

-- Submissions may arrive without a summary; the column stays not null with an empty default.
alter table app.opportunities alter column summary set default '';

-- D-22: same-day reminder emails are always combined, so the daily digest switch is gone.
alter table app.profiles drop column if exists daily_digest;
