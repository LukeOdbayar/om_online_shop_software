-- Home screen: what a person ticked as done in "Needs you today".
-- A tick counts for one day only. Tomorrow the item is back if it is still true.
CREATE TABLE home_done (
  user_id  uuid NOT NULL REFERENCES users(id),
  todo_key text NOT NULL, -- "return:<id>", "bill:<id>:2026-12"
  day      date NOT NULL, -- the day in Mongolia
  PRIMARY KEY (user_id, todo_key, day)
);
