// 毎朝メールの中身を作る部品。DBやAWSには触らない(テストしやすいように分けてある)
export const DAYS_AGO = [1, 3, 7, 14, 30];
const DAY = 864e5;
const JST = 9 * 36e5;

// 日本時間の「その日の0時」(ミリ秒)
export const jstDayStart = (ms) => Math.floor((ms + JST) / DAY) * DAY - JST;

// DBから読む範囲: 30日前の0時から、今日の0時の手前まで
export const searchRange = (now) => {
  const today = jstDayStart(now);
  return [today - Math.max(...DAYS_AGO) * DAY, today];
};

// 画面(web/index.html)の excerpt と同じ考え方で、本文の冒頭を取り出す
export const excerpt = (body, max = 120) => {
  const t = body
    .replace(/```[\s\S]*?```/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*`]/g, "")
    .replace(/^\s*-\s/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...t];
  return chars.length > max ? chars.slice(0, max).join("") + "…" : t;
};

// 1,3,7,14,30日前に書いた記事を選ぶ。古い順(日数が大きい順)
export function selectPosts(posts, now) {
  const today = jstDayStart(now);
  const items = [];
  for (const post of posts) {
    const days = Math.round((today - jstDayStart(Number(post.created))) / DAY);
    if (DAYS_AGO.includes(days)) items.push({ days, post });
  }
  return items.sort((a, b) => b.days - a.days || Number(a.post.created) - Number(b.post.created));
}

// メールに入れる本文: 記事をそのまま。画像の行だけ取り除く(メールには画像を入れない)
export const mailBody = (body) =>
  body
    .replace(/\r\n?/g, "\n")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/^[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// SNS は1通256KBまで。余裕を見て全体で 200,000 バイトに収め、長い記事は途中で切る
export const MAIL_BUDGET_BYTES = 200000;
export const cutToBytes = (text, maxBytes) => {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  let out = "", used = 0;
  for (const ch of text) {
    const n = Buffer.byteLength(ch);
    if (used + n > maxBytes) break;
    out += ch; used += n;
  }
  return out.trimEnd() + "\n\n…(長いので、ここで切りました。続きはサイトで読めます)";
};

// 対象がなければ null (=送らない)。件名は英語のみ、本文は日本語。記事は要約せず、そのまま入れる
export function buildMail(items, siteUrl) {
  if (items.length === 0) return null;
  const subject = `Memory Blog: ${items.length} ${items.length === 1 ? "post" : "posts"} to look back on`;
  const each = Math.floor(MAIL_BUDGET_BYTES / items.length) - 1000; // 見出しなどの分を引く
  const blocks = items.map(({ days, post }) =>
    [`【${days}日前】にこんなのやりましたよ`, `■ ${post.title}`, cutToBytes(mailBody(post.body) || "(本文なし)", each)].join("\n\n"));
  const message = [...blocks, `記事を読む: ${siteUrl}`].join("\n\n――――――――\n\n");
  return { subject, message };
}
