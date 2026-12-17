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

// 対象がなければ null (=送らない)。件名は英語のみ、本文は日本語
export function buildMail(items, siteUrl) {
  if (items.length === 0) return null;
  const subject = `Memory Blog: ${items.length} ${items.length === 1 ? "post" : "posts"} to look back on`;
  const blocks = items.map(({ days, post }) =>
    [`【${days}日前】にこんなのやりましたよ`, `タイトル: ${post.title}`, `要点: ${excerpt(post.body) || "(本文なし)"}`].join("\n"));
  const message = [...blocks, `記事を読む: ${siteUrl}`].join("\n\n――――――――\n\n");
  return { subject, message };
}
