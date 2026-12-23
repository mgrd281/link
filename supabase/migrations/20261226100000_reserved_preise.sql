-- The price page's German word (/preise, programme D3.4) is nobody's page address. Mirrors RESERVED_USERNAMES in
-- @linkyo/blocks (apps/web/src/features/account/reserved.test.ts compares the two). Only adds a name.
insert into public.reserved_usernames (username) values ('preise') on conflict do nothing;
