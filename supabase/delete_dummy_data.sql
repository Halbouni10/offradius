-- Removes ALL dummy data made by seed_dummy_data.sql (every startup named 'Demo · ...' and everything attached to it).
delete from public.startups where name like 'Demo · %';
