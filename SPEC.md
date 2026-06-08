# 大和市保育園マップ プロダクト仕様書

## 概要

神奈川県大和市の保育園の空き・待ち状況を地図上でインタラクティブに確認できるWebアプリケーション。

---

## 対象施設

- **保育園のみ**（幼稚園は対象外）

---

## 機能仕様

### 1. 地図表示

- 全画面表示
- 初期表示: 大和市中心部（経度: 139.4628、緯度: 35.4589）、ズームレベル 13

### 2. 年齢フィルター

- 0〜5歳の6択（複数選択可。各ボタンはトグル）
- URLクエリパラメータ `?age=X` に反映する（複数選択時は `?age=0&age=1` のように繰り返す。リロード・共有時に状態を保持）
- 配置はレスポンシブで切り替える

| 環境 | 配置 |
|------|------|
| デスクトップ | 左上固定 |
| モバイル | 下部固定 |

### 3. 地図ピン

#### フィルター未選択時

- 全保育園をグレーのピンで表示（位置情報のみ）
- 凡例は非表示

#### フィルター選択時（単一選択）

選択した年齢クラスの状態に応じてピンの色と表示内容を変える。空きと待ちは排他（同一クラスに同時に存在しない）。

| 状態 | ピン色 | ピン上の表示 |
|------|--------|------------|
| 空きあり | 青 | 空き人数（数字） |
| 待ちあり | オレンジ | 待ち人数（数字） |
| 対象クラスなし | グレー | なし |

#### フィルター選択時（複数選択）

選択した複数年齢の「空きあり」状況を集約して色を決める。待ち・対象クラスなしはいずれも「空きなし」として扱う。ピン上に数字は表示しない（色のみ）。

| 状態 | ピン色 |
|------|--------|
| 選択したすべての年齢に空きあり | 青系 |
| 選択したいずれかの年齢に空きあり | 黄色系 |
| 選択した全ての年齢に空きなし | グレー系 |

- 凡例をフィルター選択時のみ表示する（選択数に応じて単一／複数の内容を切り替える）

### 4. 詳細UI（ピンクリック時）

ピンをクリックすると施設の詳細を表示する。年齢フィルターの選択状態に関わらず、常に全クラス（0〜5歳）の空き/待ち情報を表示する。

#### 表示形式

| 環境 | 形式 |
|------|------|
| モバイル | ボトムシート（画面下から出るドロワー） |
| デスクトップ | 右上固定のフローティングカード |

#### 表示内容

- 園の名前
- 住所
- クラスごとの空き/待ち人数（0〜5歳）

---

## データ仕様

### 更新頻度

データは更新頻度の異なる2つに分割して管理する。

| ファイル | 内容 | 更新頻度 |
|----------|------|----------|
| `public/preschools.json` | 園マスター（施設の静的情報） | 開園・閉園・属性変更時のみ（稀） |
| `public/availability.json` | 空き状況（クラス別の空き・待ち） | 月次（市の提供ファイルからまるごと再生成して差し替え） |

両ファイルは `id` を結合キーとして紐付ける。月次の更新作業では `availability.json` を全置換するだけでよく、マスターには触れない。新規開園・閉園・属性変更があったときのみマスターを更新する（緯度経度の取得が必要になるのもこのときだけ）。

### ファイル1: 園マスター `public/preschools.json`

施設の静的情報。空き状況は含まない。

#### JSONスキーマ

```json
{
  "preschools": [
    {
      "id": 1,
      "name": "大和保育園",
      "address": "神奈川県大和市深見3-1-1",
      "latitude": 35.4612,
      "longitude": 139.4601,
      "classification": "公立",
      "capacity": 120,
      "phone": "046-000-0000",
      "acceptedAge": "0〜5歳",
      "hasOutdoorPlayground": true,
      "parkingSpaces": 5,
      "nearestStation": "大和駅",
      "url": "https://example.com"
    }
  ]
}
```

#### フィールド定義

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `preschools[].id` | `number` | 施設の一意識別子。`availability.json` との結合キー |
| `preschools[].name` | `string` | 施設名 |
| `preschools[].address` | `string` | 住所（文字列）。例: `"神奈川県大和市深見3-1-1"` |
| `preschools[].latitude` | `number` | 緯度 |
| `preschools[].longitude` | `number` | 経度 |
| `preschools[].classification` | `"公立" \| "私立" \| null` | 施設の設置区分 |
| `preschools[].capacity` | `number \| null` | 定員（人数） |
| `preschools[].phone` | `string \| null` | 電話番号 |
| `preschools[].acceptedAge` | `string \| null` | 受け入れ年齢（例: `"0〜5歳"`） |
| `preschools[].hasOutdoorPlayground` | `boolean \| null` | 屋外園庭の有無 |
| `preschools[].parkingSpaces` | `number \| null` | 駐車場台数 |
| `preschools[].nearestStation` | `string \| null` | 最寄り駅名 |
| `preschools[].url` | `string \| null` | 施設の公式サイトURL |

### ファイル2: 空き状況 `public/availability.json`

月次で差し替える空き・待ち状況。園 `id` をキーにしたオブジェクトで保持する。

#### JSONスキーマ

```json
{
  "lastUpdated": "2026-06",
  "availability": {
    "1": {
      "0": { "type": "available", "count": 2 },
      "1": { "type": "waiting", "count": 5 },
      "2": { "type": "na" },
      "3": { "type": "available", "count": 1 },
      "4": { "type": "waiting", "count": 3 },
      "5": { "type": "na" }
    }
  }
}
```

#### フィールド定義

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `lastUpdated` | `string` | データの基準年月（`YYYY-MM` 形式） |
| `availability` | `object` | 園 `id`（文字列）をキーとした空き状況のマップ |
| `availability[id]` | `object` | 年齢（0〜5）をキーとしたクラス別データ |
| `availability[id][age].type` | `"available" \| "waiting" \| "na"` | 空き・待ち・クラスなしのいずれか |
| `availability[id][age].count` | `number` | 人数（`type` が `"available"` または `"waiting"` の場合のみ存在） |

マスターに存在するが `availability` に該当 `id` が無い園は、全クラス対象外（`na`）として扱う。

### TypeScript 型定義

```typescript
type ClassEntry =
  | { type: "available"; count: number }
  | { type: "waiting"; count: number }
  | { type: "na" };

type AgeKey = "0" | "1" | "2" | "3" | "4" | "5";
type Classes = Record<AgeKey, ClassEntry>;

// 園マスター（preschools.json）
type PreschoolInfo = {
  id: number;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  classification: "公立" | "私立" | null;
  capacity: number | null;
  phone: string | null;
  acceptedAge: string | null;
  hasOutdoorPlayground: boolean | null;
  parkingSpaces: number | null;
  nearestStation: string | null;
  url: string | null;
};

type PreschoolsMaster = {
  preschools: PreschoolInfo[];
};

// 空き状況（availability.json）
type AvailabilityData = {
  lastUpdated: string; // "YYYY-MM" 形式
  availability: Record<string, Classes>; // key = 園 id
};

// マスターと空き状況を id で結合してアプリ内で扱う形
type Preschool = PreschoolInfo & { classes: Classes };
```

---

## UI/UX 仕様

### 配色

色覚多様性（赤緑色覚異常）への配慮として、赤・緑を使用しない。

| 状態 | 色 |
|------|-----|
| 未選択 / 対象クラスなし / 空きなし | グレー |
| 空きあり（単一選択 / 複数選択ですべて空き） | 青 |
| 待ちあり（単一選択） | オレンジ |
| 複数選択でいずれか空き | 黄色 |

### レスポンシブ対応まとめ

| UI要素 | モバイル | デスクトップ |
|--------|---------|------------|
| 年齢フィルター | 下部固定 | 左上固定 |
| 詳細UI | ボトムシート | 右上固定フローティングカード |
| 凡例 | フィルター選択時のみ表示 | フィルター選択時のみ表示 |
