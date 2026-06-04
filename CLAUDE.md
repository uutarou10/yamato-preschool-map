# yamato-preschool-map

大和市の保育園・幼稚園の位置を地図上にマッピングして表示するWebアプリケーション。

## 技術スタック

| カテゴリ       | 技術                                    |
| -------------- | --------------------------------------- |
| フレームワーク | React Router v7（フレームワークモード） |
| UIライブラリ   | React 19                                |
| スタイリング   | TailwindCSS v4                          |
| ビルドツール   | Vite                                    |
| Lint / Format  | Biome                                   |
| 言語           | TypeScript                              |

## アーキテクチャ方針

- **CSR (クライアントサイドレンダリング)**: `react-router.config.ts` に `ssr: false` を設定し、静的ファイルとしてビルドする
- **シングルページ**: 基本的には1画面構成。ページ遷移は発生しない
- React Router はルーティング目的ではなく、フレームワーク機能（バンドル最適化、コード分割、型生成）を活用するために採用

## コードベース構造

```
.
├── app/
│   ├── app.css          # グローバルCSS（TailwindCSSディレクティブ）
│   ├── root.tsx         # ルートレイアウト（html/head/body）
│   ├── routes.ts        # ルート定義
│   └── routes/
│       └── home.tsx     # ホーム画面（メインのマップ画面）
├── public/              # 静的アセット
├── biome.json           # Biome（Lint/Format）設定
├── react-router.config.ts  # React Router設定
├── tsconfig.json        # TypeScript設定
└── vite.config.ts       # Vite設定
```

## 主要コマンド

```bash
# 開発サーバー起動
npm run dev

# 型チェック
npm run typecheck

# Lint
npm run lint

# フォーマット（書き込み）
npm run format

# Lint + Format + Import整理（書き込み）
npm run check

# プロダクションビルド
npm run build

# ビルド結果のプレビュー
npm run preview
```

## 既知の非自明な挙動

- `@react-router/node` は CSR（`ssr: false`）であっても `react-router typegen`（型生成ツール）が `dependencies` に存在することを要求するため、`dependencies` に含めている。実行時には使用されない。
- ビルド出力は `build/client/` 以下の静的ファイルのみ。`build/server/` はビルド後に自動削除される。
