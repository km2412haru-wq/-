// 画面(web/index.html)を Amplify Hosting に公開する。使い方: node scripts/deploy-web.mjs [スタック名]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";

const stack = process.argv[2] ?? "memory-blog";
const aws = (...args) => JSON.parse(execFileSync("aws", [...args, "--output", "json"], { encoding: "utf8" }));

const out = Object.fromEntries(
  aws("cloudformation", "describe-stacks", "--stack-name", stack).Stacks[0].Outputs
    .map((o) => [o.OutputKey, o.OutputValue]));

// config.js は公開してよい値だけ。リポジトリには保存しない
const config = `window.CONFIG=${JSON.stringify({ apiUrl: out.ApiUrl, loginDomain: out.LoginDomain, clientId: out.ClientId })};`;

// 無圧縮のZIPを作る (追加の道具を入れなくて済むように)
function zip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = crc32(data);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    local.push(h, n, data); central.push(c, n);
    offset += h.length + n.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}

const body = zip([
  ["index.html", readFileSync(new URL("../web/index.html", import.meta.url))],
  ["config.js", Buffer.from(config)],
]);

const { jobId, zipUploadUrl } = aws("amplify", "create-deployment", "--app-id", out.AmplifyAppId, "--branch-name", "main");
const res = await fetch(zipUploadUrl, { method: "PUT", body, headers: { "content-type": "application/zip" } });
if (!res.ok) throw new Error(`アップロードに失敗しました (${res.status})`);
aws("amplify", "start-deployment", "--app-id", out.AmplifyAppId, "--branch-name", "main", "--job-id", jobId);
console.log(`公開を始めました。1分ほどで開けます: ${out.SiteUrl}`);
