-- Preference and event foreign keys prevent removal after use.
DELETE FROM theme_releases WHERE theme_id IN ('moon','sunny','sea') AND version=1;
UPDATE theme_releases SET description=''
WHERE theme_id='default' AND version=1 AND description='熟悉的浅绿与留白，从容记录每一步。';
