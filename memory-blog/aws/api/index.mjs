import { AuroraDSQLPool } from "@aws/aurora-dsql-node-postgres-connector";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createApp } from "./app.mjs";

const db = new AuroraDSQLPool({ host: process.env.DB_HOST, user: "app", database: "postgres", max: 1 });
// WHEN_REQUIRED にしないと、ブラウザからの署名付きアップロードがチェックサム不一致で失敗する
const s3 = new S3Client({ requestChecksumCalculation: "WHEN_REQUIRED" });
const Bucket = process.env.BUCKET;

export const handler = createApp({
  db,
  files: {
    uploadUrl: (Key, ContentType) =>
      getSignedUrl(s3, new PutObjectCommand({ Bucket, Key, ContentType }), { expiresIn: 300 }),
    downloadUrl: (Key) => getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: 3600 }),
    remove: (Key) => s3.send(new DeleteObjectCommand({ Bucket, Key })),
  },
});
