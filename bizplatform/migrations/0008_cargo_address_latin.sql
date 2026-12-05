-- Cargo: the China warehouse address also in Latin letters (pinyin), next to the one in Chinese characters.

ALTER TABLE cargo_companies ADD COLUMN address_cn_latin text NOT NULL DEFAULT '';
