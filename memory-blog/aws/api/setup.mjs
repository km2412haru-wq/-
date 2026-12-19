import { AuroraDSQLClient } from "@aws/aurora-dsql-node-postgres-connector";
import { TABLES } from "./schema.mjs";

// テーブルと、APIが使う権限の小さいDBユーザー(app)を作る。何度実行してもよい
const ARN = /^arn:aws:iam::\d{12}:role\/[\w+=,.@\/-]+$/;

// DBユーザー(role)を作り、IAMロールと結びつける。何度実行してもよい
async function ensureUser(client, role, arn) {
  if (!ARN.test(arn)) throw new Error(`${role} 用のロールARNが不正です`);
  const found = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
  if (found.rowCount === 0) await client.query(`CREATE ROLE ${role} WITH LOGIN`);
  try {
    await client.query(`AWS IAM GRANT ${role} TO '${arn}'`);
  } catch (e) {
    if (!/already/i.test(e.message)) throw e;
  }
  // DSQL では public スキーマの権限を変えられない(system entity)。その場合は飛ばす
  try {
    await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
  } catch (e) {
    if (!/system entity/i.test(e.message)) throw e;
  }
}

export async function handler() {
  const client = new AuroraDSQLClient({ host: process.env.DB_HOST, user: "admin", database: "postgres" });
  await client.connect();
  try {
    for (const sql of TABLES) await client.query(sql);
    // API: 記事と復習履歴を読み書きする
    await ensureUser(client, "app", process.env.API_ROLE_ARN);
    await client.query("GRANT SELECT, INSERT, UPDATE, DELETE ON posts, reviews TO app");
    // 毎朝のメール: 記事を読むだけ
    await ensureUser(client, "notifier", process.env.NOTIFY_ROLE_ARN);
    await client.query("GRANT SELECT ON posts TO notifier");
    return { ok: true };
  } finally {
    await client.end();
  }
}
