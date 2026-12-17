# 記憶ブログ AWS版(段階1)

ログインして、書く・読む・復習する。記事はクラウドに保存される。毎朝のメールと ServiceNow 連携は次の段階。

```
ブラウザ ─┬─ Amplify Hosting(画面)
          ├─ Cognito(ログイン)
          └─ API Gateway ── Lambda ─┬─ Aurora DSQL(記事・復習履歴)
                                    └─ S3(画像、非公開)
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

質問には基本的に Enter でよい。`... has no authentication. Is this okay?` が出た場合は内容を確認し、心当たりがなければ中止する。

テーブルと権限を作る(最初の1回。結果に `"ok": true` が出れば成功)。

```sh
sam remote invoke SetupFunction --stack-name memory-blog --region ap-northeast-1
```

画面を公開する。

```sh
node scripts/deploy-web.mjs memory-blog
```

AWS CLI の既定リージョンが東京でない場合は、先に環境変数 `AWS_REGION=ap-northeast-1` を設定する。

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

- APIや構成を変えた: `sam build && sam deploy`(テーブルを変えた時は SetupFunction も)
- 画面だけ変えた: `node scripts/deploy-web.mjs memory-blog`

## 知っておくこと

- ブログ名とひとこと説明は、ブラウザごとの保存。
- バックアップは画面下の「JSON保存」(画像も入る)。定期的に取る。
- `sam delete` しても、記事・画像・ユーザーは残る設定。完全に消すには AWS の画面で削除保護を外して削除する。
- 同じユーザープールに作ったユーザーは、全員が同じ記事を読み書きできる。自分以外は作らない。
- 記事は一覧でまとめて読み込む。数千件になったら分割読み込みが必要。
