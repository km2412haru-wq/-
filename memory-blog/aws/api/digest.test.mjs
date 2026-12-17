import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMail, excerpt, jstDayStart, selectPosts, searchRange } from "./digest.mjs";

const DAY = 864e5;
// 2026-12-17 07:00 日本時間 = 2026-12-16 22:00 UTC
const now = Date.UTC(2026, 11, 16, 22, 0);
const today = jstDayStart(now);
// 「N日前の昼12時(日本時間)」に書いた記事
const post = (id, daysAgo, extra = {}) => ({ id, title: `t-${id}`, body: `body ${id}`, created: today - daysAgo * DAY + 12 * 36e5, ...extra });

test("日本時間の0時で日付を区切る", () => {
  assert.equal(today, Date.UTC(2026, 11, 16, 15, 0)); // 12/17 0:00 JST
});

test("1,3,7,14,30日前だけ選ぶ", () => {
  const posts = [0, 1, 2, 3, 7, 8, 14, 29, 30, 31].map((d) => post(`p${d}`, d));
  const days = selectPosts(posts, now).map((x) => x.days);
  assert.deepEqual(days, [30, 14, 7, 3, 1]);
});

test("日付の境目: 前日の23:59は1日前、当日の0:00は対象外", () => {
  const late = { ...post("a", 1), created: today - 1 };
  const early = { ...post("b", 0), created: today };
  assert.deepEqual(selectPosts([late, early], now).map((x) => x.post.id), ["a"]);
});

test("DBから読む範囲は30日前の0時から今日の0時の手前まで", () => {
  assert.deepEqual(searchRange(now), [today - 30 * DAY, today]);
});

test("対象がなければメールを作らない", () => {
  assert.equal(buildMail([], "https://example.invalid/"), null);
});

test("件名は英語(ASCII, 100字未満)、本文は日本語", () => {
  const items = selectPosts([post("a", 3), post("b", 7)], now);
  const mail = buildMail(items, "https://example.invalid/");
  assert.match(mail.subject, /^[\x20-\x7e]+$/);
  assert.ok(mail.subject.length < 100);
  assert.equal(mail.subject, "Memory Blog: 2 posts to look back on");
  assert.match(mail.message, /【7日前】にこんなのやりましたよ/);
  assert.match(mail.message, /【3日前】にこんなのやりましたよ/);
  assert.match(mail.message, /タイトル: t-a/);
  assert.match(mail.message, /https:\/\/example\.invalid\//);
});

test("1件のときは post(単数)", () => {
  const mail = buildMail(selectPosts([post("a", 1)], now), "https://example.invalid/");
  assert.equal(mail.subject, "Memory Blog: 1 post to look back on");
});

test("要点: 画像・コード・記号を除き、120字で切る", () => {
  const body = "# 見出し\n![画像](img:abc)\n```\ncode\n```\n**大事**な[リンク](https://x.invalid)です\n- 項目";
  assert.equal(excerpt(body), "見出し 大事なリンクです 項目");
  const long = excerpt("あ".repeat(200));
  assert.equal([...long].length, 121);
  assert.ok(long.endsWith("…"));
});
