export const INTERVALS = [1, 3, 7, 14, 30, 90, 180, 365];
const DAY = 864e5;
const POST_ID = /^[a-z0-9-]{1,40}$/;
const IMAGE_ID = /^[a-z0-9]{1,40}$/;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

class BadRequest extends Error {}
const need = (ok, message) => { if (!ok) throw new BadRequest(message); };
const reply = (statusCode, data) => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(data),
});

const text = (v, max, name) => {
  need(typeof v === "string" && v.length <= max, `${name} が不正です`);
  return v;
};
const list = (v, maxItems, check, name) => {
  need(Array.isArray(v) && v.length <= maxItems && v.every(check), `${name} が不正です`);
  return v;
};
const time = (v, fallback) => (Number.isSafeInteger(v) && v >= 0 ? v : fallback);

/**
 * db: { query(sql, params), transaction(async client => ...) }
 * files: { uploadUrl(key, type), downloadUrl(key), remove(key) }
 */
export function createApp({ db, files, now = Date.now }) {
  const key = (postId, imageId) => `images/${postId}/${imageId}`;

  async function toPost(row) {
    const images = {};
    for (const id of JSON.parse(row.images)) images[id] = await files.downloadUrl(key(row.id, id));
    return {
      id: row.id, title: row.title, body: row.body, source: row.source,
      tags: JSON.parse(row.tags), images,
      created: Number(row.created), step: row.step, next: Number(row.next_at),
    };
  }
  const find = async (client, id) =>
    (await client.query("SELECT * FROM posts WHERE id = $1", [id])).rows[0];

  const routes = {
    "GET /posts": async () => {
      const { rows } = await db.query("SELECT * FROM posts ORDER BY created DESC");
      return reply(200, await Promise.all(rows.map(toPost)));
    },

    // ifNew=1 はデータ移行用。同じidがあれば上書きせずに飛ばす
    "PUT /posts/{id}": async ({ id, input, query }) => {
      const title = text(input.title, 500, "title");
      const body = text(input.body, 300000, "body");
      const source = text(input.source ?? "", 2000, "source");
      const tags = list(input.tags ?? [], 50, (t) => typeof t === "string" && t.length <= 100, "tags");
      const images = list(input.images ?? [], 100, (i) => IMAGE_ID.test(i), "images");

      const { status, removed } = await db.transaction(async (client) => {
        const old = await find(client, id);
        const t = now();
        if (old && query.ifNew === "1") return { status: "skipped", removed: [] };
        if (old) {
          await client.query(
            "UPDATE posts SET title=$2, body=$3, source=$4, tags=$5, images=$6, updated=$7 WHERE id=$1",
            [id, title, body, source, JSON.stringify(tags), JSON.stringify(images), t]);
          return { status: "updated", removed: JSON.parse(old.images).filter((i) => !images.includes(i)) };
        }
        await client.query(
          `INSERT INTO posts (id, title, body, source, tags, images, created, updated, step, next_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [id, title, body, source, JSON.stringify(tags), JSON.stringify(images),
            time(input.created, t), t, Math.min(time(input.step, 0), 1000), time(input.next, t + DAY)]);
        return { status: "created", removed: [] };
      });
      for (const i of removed) await files.remove(key(id, i));
      return reply(200, { status, post: await toPost(await find(db, id)) });
    },

    "DELETE /posts/{id}": async ({ id }) => {
      const old = await db.transaction(async (client) => {
        const row = await find(client, id);
        await client.query("DELETE FROM reviews WHERE post_id = $1", [id]);
        await client.query("DELETE FROM posts WHERE id = $1", [id]);
        return row;
      });
      if (old) for (const i of JSON.parse(old.images)) await files.remove(key(id, i));
      return reply(200, { status: "deleted" });
    },

    "POST /posts/{id}/review": async ({ id, input }) => {
      need(input.result === "ok" || input.result === "ng", "result が不正です");
      const found = await db.transaction(async (client) => {
        const row = await find(client, id);
        if (!row) return false;
        const step = input.result === "ok" ? row.step + 1 : Math.max(0, row.step - 2);
        const t = now();
        const next = t + INTERVALS[Math.min(step, INTERVALS.length - 1)] * DAY;
        await client.query("UPDATE posts SET step=$2, next_at=$3 WHERE id=$1", [id, step, next]);
        await client.query(
          "INSERT INTO reviews (post_id, reviewed_at, result, step_after) VALUES ($1,$2,$3,$4)",
          [id, t, input.result, step]);
        return true;
      });
      if (!found) return reply(404, { message: "記事がありません" });
      return reply(200, { post: await toPost(await find(db, id)) });
    },

    "POST /posts/{id}/images/{imageId}": async ({ id, imageId, input }) => {
      need(IMAGE_ID.test(imageId), "imageId が不正です");
      need(IMAGE_TYPES.includes(input.type), "画像の形式が不正です");
      return reply(200, { url: await files.uploadUrl(key(id, imageId), input.type) });
    },
  };

  return async function handler(event) {
    try {
      const route = routes[event.routeKey];
      if (!route) return reply(404, { message: "not found" });
      const { id, imageId } = event.pathParameters ?? {};
      if (id !== undefined) need(POST_ID.test(id), "id が不正です");
      let input = {};
      if (event.body) {
        const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body;
        try { input = JSON.parse(raw); } catch { need(false, "JSON が不正です"); }
        need(input !== null && typeof input === "object", "JSON が不正です");
      }
      return await route({ id, imageId, input, query: event.queryStringParameters ?? {} });
    } catch (e) {
      if (e instanceof BadRequest) return reply(400, { message: e.message });
      console.error(e);
      return reply(500, { message: "サーバーでエラーが起きました" });
    }
  };
}
