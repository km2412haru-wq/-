import { AuroraDSQLPool } from "@aws/aurora-dsql-node-postgres-connector";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { buildMail, searchRange, selectPosts } from "./digest.mjs";

// 読み取り専用のDBユーザー(notifier)で接続する
const db = new AuroraDSQLPool({ host: process.env.DB_HOST, user: "notifier", database: "postgres", max: 1 });
const sns = new SNSClient({});

export async function handler() {
  const now = Date.now();
  const [from, to] = searchRange(now);
  const { rows } = await db.query(
    "SELECT id, title, body, created FROM posts WHERE created >= $1 AND created < $2", [from, to]);
  const mail = buildMail(selectPosts(rows, now), process.env.SITE_URL);
  if (!mail) return { sent: false, reason: "対象の記事がない" };
  await sns.send(new PublishCommand({
    TopicArn: process.env.TOPIC_ARN, Subject: mail.subject, Message: mail.message,
  }));
  return { sent: true };
}
