import { AuroraDSQLClient } from "@aws/aurora-dsql-node-postgres-connector";
import { TABLES } from "./schema.mjs";

// テーブルと、APIが使う権限の小さいDBユーザー(app)を作る。何度実行してもよい
export async function handler() {
  const arn = process.env.API_ROLE_ARN;
  if (!/^arn:aws:iam::\d{12}:role\/[\w+=,.@\/-]+$/.test(arn)) throw new Error("API_ROLE_ARN が不正です");

  const client = new AuroraDSQLClient({ host: process.env.DB_HOST, user: "admin", database: "postgres" });
  await client.connect();
  try {
    for (const sql of TABLES) await client.query(sql);
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'app'");
    if (role.rowCount === 0) await client.query("CREATE ROLE app WITH LOGIN");
    try {
      await client.query(`AWS IAM GRANT app TO '${arn}'`);
    } catch (e) {
      if (!/already/i.test(e.message)) throw e;
    }
    await client.query("GRANT USAGE ON SCHEMA public TO app");
    await client.query("GRANT SELECT, INSERT, UPDATE, DELETE ON posts, reviews TO app");
    return { ok: true };
  } finally {
    await client.end();
  }
}
