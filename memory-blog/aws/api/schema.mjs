// DSQL は1トランザクションにDDLを1つしか書けないので、1文ずつ実行する
export const TABLES = [
  `CREATE TABLE IF NOT EXISTS posts (
     id text PRIMARY KEY,
     title text NOT NULL,
     body text NOT NULL,
     source text NOT NULL,
     tags text NOT NULL,
     images text NOT NULL,
     created bigint NOT NULL,
     updated bigint NOT NULL,
     step integer NOT NULL,
     next_at bigint NOT NULL
   )`,
  // 復習の履歴。後で分析できるように最初から残す
  `CREATE TABLE IF NOT EXISTS reviews (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     post_id text NOT NULL,
     reviewed_at bigint NOT NULL,
     result text NOT NULL,
     step_after integer NOT NULL
   )`,
];
