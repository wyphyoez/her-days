ALTER TABLE users ADD COLUMN gender TEXT CHECK (gender IN ('female','male') OR gender IS NULL);
INSERT INTO d1_migrations (name) VALUES ('0004_add_gender.sql');
