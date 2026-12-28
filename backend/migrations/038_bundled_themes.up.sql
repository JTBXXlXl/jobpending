UPDATE theme_releases SET description='熟悉的浅绿与留白，从容记录每一步。'
WHERE theme_id='default' AND version=1 AND description='';
INSERT INTO theme_releases(theme_id,version,name,description,status,platforms,sort_order) VALUES
('moon',1,'月亮修理铺','和小满、星豆一起，在月光下整理每一步。','active',ARRAY['mp-weixin','app','h5'],10),
('sunny',1,'晴天邮局','跟着小晴和阿咕，寄出今天的第一封信。','active',ARRAY['mp-weixin','app','h5'],20),
('sea',1,'海风候车室','和阿屿、泡泡一起，在海边小站等下一班车。','active',ARRAY['mp-weixin','app','h5'],30);
