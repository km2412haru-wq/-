# conversation-review (検証用スクリプト)

二人の日本語の話し合いの録音 → Amazon Transcribe → Bedrock上のClaude → トピック別の振り返り(Markdown、ラジオ風構成)。
画面・通話は未実装。要件の「進め方」1〜3(精度確認・振り返り品質確認・時間と費用の計測)用。

```bash
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
# 二人混在の1ファイル(話者分離)
python review.py talk.m4a --bucket <S3バケット> --profile <プロファイル>
# 二人別々の2ファイル(A, B。話者が確定するので精度比較に有用)
python review.py a.m4a b.m4a --bucket <S3バケット> --profile <プロファイル>
```

- 認証: `--profile` / `AWS_PROFILE` / 環境変数。コードには書かない
- 出力(`out/`): `*.transcript.txt`(話者・時刻つき全文)、`*.review.md`(振り返り)、`*.metrics.txt`(時間・トークン・費用概算)
- 費用: Bedrock単価は `--bedrock-in-usd-per-mtok` / `--bedrock-out-usd-per-mtok` で渡すと合計を算出。Transcribe単価の既定は0.024 USD/分(最新料金を要確認)
- モデルID: `--model-id` か `BEDROCK_MODEL_ID`
- 音声は完了後にS3から削除(`--keep-s3`で残す)。Transcribeの出力JSONはS3に残る
