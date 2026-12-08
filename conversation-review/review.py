#!/usr/bin/env python3
"""検証用: 二人の日本語の話し合い録音 → Transcribe → Bedrock(Claude) → トピック別の振り返り(Markdown)。

入力は次のどちらか:
  (a) 二人が混ざった1ファイル   : python review.py talk.m4a --bucket B        (話者分離で A/B を判定)
  (b) 二人別々の2ファイル(A, B) : python review.py a.m4a b.m4a --bucket B     (ファイルごとに話者が確定)

AWS認証情報は環境のプロファイル/環境変数から取得する(--profile または AWS_PROFILE)。コードには書かない。
"""
import argparse
import json
import os
import sys
import time
import uuid
from pathlib import Path

import boto3

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-northeast-1"
# 環境に合わせて --model-id / BEDROCK_MODEL_ID で上書きする(リージョンにより推論プロファイルIDが必要)
MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "jp.anthropic.claude-sonnet-4-5-20250929-v1:0")

PROMPT = """以下は、AさんとBさんの二人の話し合いを自動文字起こししたものです(日本語)。
誤認識や言い淀みが含まれる可能性があります。話し合いを、ラジオ番組のような流れで振り返ってください。

# スタンス
- 討論ではなく話し合いの振り返り。勝ち負けや優劣はつけない。
- 発言の意味を変えない。文字起こしにない内容を補わない。聞き取りが怪しい箇所は「(推測)」と明記する。
- AさんとBさんは文字起こしの話者ラベルに従う。

# 出力形式(Markdown。この見出し構成を守る)
# {番組タイトル(話し合いの内容を表す短い題)}
## オープニング
話し合い全体の導入を2〜3文で。

## コーナー1: {トピック名}
- 話題: 何について話したか(2〜3行)
- Aさんの考え / Bさんの考え: それぞれの立場や意見
- 考えが分かれた点: なければ「特になし」
- 合意できた点: なければ「特になし」
- 未決着の論点: なければ「特になし」
(つなぎ: 次のコーナーへの一言)

## コーナー2: ...
(トピックの数だけ、会話に登場した順に繰り返す)

## エンディング
全体のまとめ。合意できたこと、未決着のこと、次に話すとよさそうなことを簡潔に。

# 文字起こし
{transcript}
"""


def timer():
    t = time.time()
    return lambda: time.time() - t


def run_transcribe(tr, s3, bucket, path: Path, prefix: str, speakers: bool):
    """1ファイルを文字起こしして (JSON, 所要秒) を返す。"""
    run = uuid.uuid4().hex[:12]
    in_key = f"{prefix}/{run}/input/{path.name}"
    out_key = f"{prefix}/{run}/output/result.json"
    s3.upload_file(str(path), bucket, in_key)
    job = f"talk-review-{run}"
    settings = {"ShowSpeakerLabels": True, "MaxSpeakerLabels": 2} if speakers else {}
    elapsed = timer()
    tr.start_transcription_job(
        TranscriptionJobName=job, LanguageCode="ja-JP",
        Media={"MediaFileUri": f"s3://{bucket}/{in_key}"},
        OutputBucketName=bucket, OutputKey=out_key, Settings=settings,
    )
    while True:
        j = tr.get_transcription_job(TranscriptionJobName=job)["TranscriptionJob"]
        if j["TranscriptionJobStatus"] == "COMPLETED":
            break
        if j["TranscriptionJobStatus"] == "FAILED":
            sys.exit(f"Transcribe失敗({path.name}): {j.get('FailureReason')}")
        time.sleep(5)
    sec = elapsed()
    result = json.loads(s3.get_object(Bucket=bucket, Key=out_key)["Body"].read())
    return result, sec, in_key


def utterances(result: dict, fixed_speaker: str | None, gap: float = 1.5):
    """Transcribe結果を [(開始秒, 話者, テキスト)] の発話に分ける。"""
    spk_at = {}
    for seg in result["results"].get("speaker_labels", {}).get("segments", []):
        for it in seg["items"]:
            spk_at[it["start_time"]] = it["speaker_label"]
    out, cur, last_end, last_spk = [], None, 0.0, None
    for it in result["results"]["items"]:
        text = it["alternatives"][0]["content"]
        if it["type"] == "punctuation":
            if cur:
                cur[2].append(text)
            continue
        start, end = float(it["start_time"]), float(it["end_time"])
        spk = fixed_speaker or spk_at.get(it["start_time"], last_spk) or "?"
        if cur is None or spk != cur[1] or start - last_end > gap:
            cur = [start, spk, []]
            out.append(cur)
        cur[2].append(text)
        last_end, last_spk = end, spk
    return [(s, p, "".join(t)) for s, p, t in out]


def audio_seconds(result: dict) -> float:
    ends = [float(i["end_time"]) for i in result["results"]["items"] if "end_time" in i]
    return max(ends, default=0.0)


def render(utts, names: dict) -> str:
    lines = []
    for start, spk, text in sorted(utts, key=lambda u: u[0]):
        m, s = divmod(int(start), 60)
        lines.append(f"[{m:02d}:{s:02d}] {names.get(spk, spk)}: {text}")
    return "\n".join(lines)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("audio", type=Path, nargs="+", help="音声ファイル。1つ(二人混在) か 2つ(A, B)")
    p.add_argument("--bucket", required=True)
    p.add_argument("--profile", default=os.environ.get("AWS_PROFILE"), help="AWSプロファイル名")
    p.add_argument("--region", default=REGION)
    p.add_argument("--model-id", default=MODEL_ID)
    p.add_argument("--prefix", default="talk-review")
    p.add_argument("--out", type=Path, default=Path("out"))
    p.add_argument("--keep-s3", action="store_true", help="S3上の音声を削除しない")
    p.add_argument("--transcribe-usd-per-min", type=float, default=0.024,
                   help="Transcribeの単価(USD/分)。要最新料金確認")
    p.add_argument("--bedrock-in-usd-per-mtok", type=float, help="Bedrock入力単価(USD/100万トークン)")
    p.add_argument("--bedrock-out-usd-per-mtok", type=float, help="Bedrock出力単価(USD/100万トークン)")
    p.add_argument("--usd-jpy", type=float, default=150.0)
    args = p.parse_args()

    if len(args.audio) > 2:
        sys.exit("音声ファイルは1つか2つ(二人分)で指定してください")
    for a in args.audio:
        if not a.is_file():
            sys.exit(f"音声ファイルが見つかりません: {a}")

    sess = boto3.Session(profile_name=args.profile, region_name=args.region)
    s3, tr, br = sess.client("s3"), sess.client("transcribe"), sess.client("bedrock-runtime")

    total = timer()
    stats = {}
    utts, keys, minutes = [], [], 0.0
    if len(args.audio) == 2:
        names = {"A": "Aさん", "B": "Bさん"}
        # 2ファイルは並行して走らせたいので、先に両方開始→待機はせず順に処理(検証用の単純実装)
        for label, path in zip("AB", args.audio):
            print(f"[Transcribe] {label}: {path.name}", file=sys.stderr)
            res, sec, key = run_transcribe(tr, s3, args.bucket, path, args.prefix, speakers=False)
            utts += utterances(res, label)
            keys.append(key)
            minutes += audio_seconds(res) / 60
            stats[f"Transcribe {label} 所要"] = sec
    else:
        names = {"spk_0": "Aさん", "spk_1": "Bさん"}
        print(f"[Transcribe] {args.audio[0].name} (話者分離)", file=sys.stderr)
        res, sec, key = run_transcribe(tr, s3, args.bucket, args.audio[0], args.prefix, speakers=True)
        utts = utterances(res, None)
        keys.append(key)
        minutes = audio_seconds(res) / 60
        stats["Transcribe 所要"] = sec

    transcript = render(utts, names)
    args.out.mkdir(parents=True, exist_ok=True)
    stem = args.audio[0].stem
    (args.out / f"{stem}.transcript.txt").write_text(transcript, encoding="utf-8")

    print(f"[Bedrock] {args.model_id}", file=sys.stderr)
    t = timer()
    resp = br.converse(
        modelId=args.model_id,
        messages=[{"role": "user", "content": [{"text": PROMPT.replace("{transcript}", transcript)}]}],
        inferenceConfig={"maxTokens": 6000, "temperature": 0.3},
    )
    stats["Bedrock 所要"] = t()
    md = "".join(b.get("text", "") for b in resp["output"]["message"]["content"])
    (args.out / f"{stem}.review.md").write_text(md, encoding="utf-8")
    print(md)

    if not args.keep_s3:
        for k in keys:
            s3.delete_object(Bucket=args.bucket, Key=k)

    # ---- 計測レポート ----
    usage = resp.get("usage", {})
    cost_tr = minutes * args.transcribe_usd_per_min
    lines = ["", "=== 計測 ==="]
    lines.append(f"音声の長さ(合計): {minutes:.1f}分 / 文字起こし {len(transcript)}文字 / 発話 {len(utts)}件")
    for k, v in stats.items():
        lines.append(f"{k}: {v:.0f}秒")
    lines.append(f"全体の所要: {total():.0f}秒")
    lines.append(f"Bedrockトークン: 入力 {usage.get('inputTokens')} / 出力 {usage.get('outputTokens')}")
    lines.append(f"Transcribe費用(概算): ${cost_tr:.3f}")
    cost = cost_tr
    if args.bedrock_in_usd_per_mtok is not None and args.bedrock_out_usd_per_mtok is not None:
        cb = (usage.get("inputTokens", 0) * args.bedrock_in_usd_per_mtok
              + usage.get("outputTokens", 0) * args.bedrock_out_usd_per_mtok) / 1e6
        cost += cb
        lines.append(f"Bedrock費用(概算): ${cb:.3f}")
        lines.append(f"1回あたり合計(概算): ${cost:.3f} (約{cost * args.usd_jpy:.0f}円)")
    else:
        lines.append("Bedrock費用: 単価未指定(--bedrock-in/out-usd-per-mtok で算出)")
    report = "\n".join(lines)
    (args.out / f"{stem}.metrics.txt").write_text(report, encoding="utf-8")
    print(report, file=sys.stderr)


if __name__ == "__main__":
    main()
