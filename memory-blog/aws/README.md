# 記憶ブログ AWS版(段階1 + 毎朝のメール)

ログインして、書く・読む・復習する。記事はクラウドに保存される。毎朝、1・3・7・14・30日前に書いた記事をメールで知らせる。ServiceNow 連携は次の段階。

```
ブラウザ ─┬─ Amplify Hosting(画面)
          ├─ Cognito(ログイン)
          └─ API Gateway ── Lambda ─┬─ Aurora DSQL(記事・復習履歴)
                                    └─ S3(画像、非公開)

EventBridge Scheduler(毎朝7時) ── Lambda ── Aurora DSQL(読むだけ)
                                    └─ SNS ── Gmail(対象の記事がある日だけ)
```

## 用意するもの

- AWSアカウント(新規なら**有料プラン**。無料プランは期限が来ると停止する)
- [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)(ログイン設定まで)
- [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html)
- Node.js 24

先に AWS の画面で **Billing → Budgets** の予算アラートを作る(例: 月5ドル)。

## 公開する

`memory-blog/aws` フォルダで実行する。

```sh
sam build
sam deploy --guided --stack-name memory-blog --region ap-northeast-1 --capabilities CAPABILITY_IAM
```

質問には基本的に Enter でよい。`NotifyEmail` では、メールを受け取るアドレスを入力する(`samconfig.toml` に保存される。このファイルは `.gitignore` 済みで、リポジトリには入らない)。`... has no authentication. Is this okay?` が出た場合は内容を確認し、心当たりがなければ中止する。

テーブルと権限を作る(最初の1回。メール用の読み取り専用ユーザーもここで作る。結果に `"ok": true` が出れば成功)。

```sh
sam remote invoke SetupFunction --stack-name memory-blog --region ap-northeast-1
```

画面を公開する。

```sh
node scripts/deploy-web.mjs memory-blog
```

AWS CLI の既定リージョンが東京でない場合は、先に環境変数 `AWS_REGION=ap-northeast-1` を設定する。

## 毎朝のメールを受け取る

1. デプロイ後、SNS から確認メールが届く。本文のリンク(Confirm subscription)を押す。押すまで通知は届かない。
2. 迷惑メールに入っていないか確認する。
3. 毎朝7:00(日本時間)に、1・3・7・14・30日前に書いた記事があれば、1通にまとめて届く。なければ送らない。
4. 件名は英語、本文は日本語。「要点」は本文の冒頭約120字。リンクはサイトのトップ。

動作を試すには次を実行する。今日書いた記事は対象外なので、最短で書いた翌日(1日前)から届く。対象の記事がなければ何も送られない。

```sh
sam remote invoke NotifyFunction --stack-name memory-blog --region ap-northeast-1
```

結果が `"sent": false` なら、対象の記事がなかったということ。止めるには、AWS の画面で EventBridge Scheduler のスケジュールを無効にする。

## 自分のユーザーを作る

AWSの画面で **Cognito → ユーザープール → memory-blog → ユーザー → ユーザーを作成**。
メールアドレスと仮パスワードを入れる。初回ログインで新しいパスワードに変える。
アドレスとパスワードは、コードやリポジトリには書かない。

表示された `SiteUrl` を開いてログインする。

## 今の記事を移す

1. 今の `index.html` を開き、画面下の「JSON保存」
2. AWS版の画面下の「読み込み」でそのファイルを選ぶ

同じ記事がすでにある場合は**飛ばす**(上書きしない)ので、何度読み込んでも重複しない。

## 更新する

- APIや構成を変えた: `sam build && sam deploy`(テーブルや DB の権限を変えた時は SetupFunction も)
- メールの選び方を変えた時のテスト: `cd api && node --test`
- 画面だけ変えた: `node scripts/deploy-web.mjs memory-blog`

## 知っておくこと

- ブログ名とひとこと説明は、ブラウザごとの保存。
- バックアップは画面下の「JSON保存」(画像も入る)。定期的に取る。
- `sam delete` しても、記事・画像・ユーザーは残る設定。完全に消すには AWS の画面で削除保護を外して削除する。
- 同じユーザープールに作ったユーザーは、全員が同じ記事を読み書きできる。自分以外は作らない。
- 記事は一覧でまとめて読み込む。数千件になったら分割読み込みが必要。
