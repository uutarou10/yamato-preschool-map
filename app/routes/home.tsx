import type { Feature, Polygon } from "geojson";
import { Baby, Info } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Map, { Layer, Marker, Source } from "react-map-gl/maplibre";
import { useSearchParams } from "react-router";
import type { Route } from "./+types/home";

// TODO: 公開URLが決まったらここを更新してください
const SITE_URL = "https://YOUR_DOMAIN";

const TITLE = "大和市 保育園マップ | 認可保育所の空き・待ち状況を地図で確認";
const DESCRIPTION =
  "神奈川県大和市の認可保育所・幼稚園の空き状況・待ち状況を地図上でひと目で確認。年齢別フィルターで絞り込みも可能です。";

export function meta(_: Route.MetaArgs) {
  return [
    { title: TITLE },
    { name: "description", content: DESCRIPTION },
    { name: "robots", content: "index, follow" },
    // OGP
    { property: "og:type", content: "website" },
    { property: "og:url", content: SITE_URL },
    { property: "og:site_name", content: "大和市 保育園マップ" },
    { property: "og:title", content: TITLE },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:image", content: `${SITE_URL}/og-image.png` },
    { property: "og:locale", content: "ja_JP" },
    // Twitter Card
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: TITLE },
    { name: "twitter:description", content: DESCRIPTION },
    { name: "twitter:image", content: `${SITE_URL}/og-image.png` },
    // Canonical（クエリパラメータによる重複ページ対策）
    { tagName: "link", rel: "canonical", href: SITE_URL },
  ];
}

// ─── Types ───────────────────────────────────────────────────────────────────

type ClassEntry =
  | { type: "available"; count: number }
  | { type: "waiting"; count: number }
  | { type: "na" };

type AgeKey = "0" | "1" | "2" | "3" | "4" | "5";

type Classes = Record<AgeKey, ClassEntry>;

// 園マスター（滅多に変わらない静的情報）。public/preschools.json に対応。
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

// 月次で差し替える空き状況。public/availability.json に対応。
type AvailabilityData = {
  lastUpdated: string;
  availability: Record<string, Classes>; // key = 園 id
};

// マスターと空き状況を結合してアプリ内で扱う形
type Preschool = PreschoolInfo & { classes: Classes };

// ─── Constants & helpers ─────────────────────────────────────────────────────

// 大和市の境界バウンディングボックス（境界 GeoJSON から算出）。
// 初期表示で市の中心を画面中央に置き、市全体が収まるよう fitBounds に使う。
const YAMATO_BOUNDS: [[number, number], [number, number]] = [
  [139.4293338, 35.4229118], // 南西 [経度, 緯度]
  [139.4806274, 35.520467], // 北東 [経度, 緯度]
];
const AGE_KEYS: readonly AgeKey[] = ["0", "1", "2", "3", "4", "5"];

// 空き状況データに該当 id が無い場合のフォールバック（全クラス対象外）
const ALL_NA: Classes = {
  "0": { type: "na" },
  "1": { type: "na" },
  "2": { type: "na" },
  "3": { type: "na" },
  "4": { type: "na" },
  "5": { type: "na" },
};

const COLOR_AVAILABLE = "#3b82f6"; // 青系
const COLOR_WAITING = "#f97316"; // オレンジ系
const COLOR_PARTIAL = "#eab308"; // 黄色系
const COLOR_NONE = "#9ca3af"; // グレー系

// 市の外側を覆うマスクの色（薄いグレー）
const COLOR_MASK = "#6b7280";

// 大和市の外周リングを「穴」として、世界全体を覆うポリゴンを生成する。
// 外側リング（世界矩形）− 内側リング（大和市）= 市の外側だけが塗られる。
function buildMask(boundary: Feature<Polygon>): Feature<Polygon> {
  const outer: [number, number][] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  // 大和市の外周リング（GeoJSON Polygon の最初のリング）を穴として使う
  const hole = boundary.geometry.coordinates[0];
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [outer, hole] },
  };
}

// "2026-07" → "2026/07"、"2025-05-01" や "2025-05-01T..." → "2025/05/01"
function formatLastUpdated(dateStr: string): string {
  const [datePart] = dateStr.split("T");
  return datePart.replaceAll("-", "/");
}

// URLクエリの `?age=0&age=1` を AGE_KEYS 順に正規化して取得する
function parseAges(searchParams: URLSearchParams): AgeKey[] {
  const selected = new Set(searchParams.getAll("age"));
  return AGE_KEYS.filter((age) => selected.has(age));
}

function getPinColor(preschool: Preschool, selectedAges: AgeKey[]): string {
  if (selectedAges.length === 0) return COLOR_AVAILABLE;

  // 単一選択時は従来通り 空きあり / 待ちあり / 対象クラスなし を区別する
  if (selectedAges.length === 1) {
    const entry = preschool.classes[selectedAges[0]];
    if (entry.type === "available") return COLOR_AVAILABLE;
    if (entry.type === "waiting") return COLOR_WAITING;
    return COLOR_NONE;
  }

  // 複数選択時は「空きあり」の数で判定（待ち・対象クラスなしは空きなし扱い）
  const availableCount = selectedAges.filter(
    (age) => preschool.classes[age].type === "available",
  ).length;
  if (availableCount === selectedAges.length) return COLOR_AVAILABLE;
  if (availableCount > 0) return COLOR_PARTIAL;
  return COLOR_NONE;
}

function getPinLabel(preschool: Preschool, selectedAges: AgeKey[]): string | null {
  // 数字は単一選択時のみ表示（複数選択時は色のみ）
  if (selectedAges.length !== 1) return null;
  const entry = preschool.classes[selectedAges[0]];
  if (entry.type === "available" || entry.type === "waiting") {
    return String(entry.count);
  }
  return null;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function InfoDialog({ dialogRef }: { dialogRef: React.RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog
      ref={dialogRef}
      className="m-auto rounded-xl shadow-2xl p-6 w-full max-w-md backdrop:bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="flex justify-between items-start mb-4">
        <h2 className="text-base font-bold">このサイトについて</h2>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="閉じる"
          className="ml-2 flex-shrink-0 text-gray-400 hover:text-gray-600"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
            <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
          </svg>
        </button>
      </div>
      <div className="text-sm text-gray-700 space-y-3">
        <p>神奈川県大和市の保育園の空き状況を地図上で確認することができます。</p>
        <p>
          本サイトは一般の有志によるものです。大和市や各保育園とは関係ありません。本サイトに関する問い合わせを市や保育園に行わないようにお願いいたします。
        </p>
        <p>
          本サイトは以下の情報を収集し利用しております。情報に誤りがある場合がございますので、正確な情報は下記ページ等の一次情報をご確認ください。
        </p>
        <div>
          <p className="font-medium mb-1">情報取得元</p>
          <ul className="space-y-1 list-disc list-inside">
            <li>
              <a
                href="https://www.city.yamato.lg.jp/section/ehon_no_machi/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-500 underline hover:text-blue-700"
              >
                子育て大国大和市（大和市公式サイト）
              </a>
              <ul className="list-disc list-inside ml-4 mt-1 space-y-1">
                <li>
                  <a
                    href="https://www.city.yamato.lg.jp/section/ehon_no_machi/public/download/ukeirekanou.pdf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-500 underline hover:text-blue-700"
                  >
                    保育所等受入可能児童数
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.city.yamato.lg.jp/section/ehon_no_machi/public/download/202605horyujidousaisinn.xlsx"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-500 underline hover:text-blue-700"
                  >
                    保育所等保留児童数
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.city.yamato.lg.jp/section/ehon_no_machi/purpose/O/O00004.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-500 underline hover:text-blue-700"
                  >
                    認可保育園の一覧
                  </a>
                </li>
              </ul>
            </li>
          </ul>
        </div>
      </div>
    </dialog>
  );
}

function PinIcon({ color, label }: { color: string; label: string | null }) {
  const fontSize = label && label.length > 1 ? 10 : 13;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 42"
      width={32}
      height={42}
      aria-hidden="true"
      style={{
        filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.3))",
        cursor: "pointer",
        display: "block",
      }}
    >
      <path
        d="M16 0C7.163 0 0 7.163 0 16c0 9.941 14.066 23.896 15.417 25.207a.833.833 0 001.166 0C17.934 39.896 32 25.941 32 16 32 7.163 24.837 0 16 0z"
        fill={color}
      />
      {label && (
        <text
          x="16"
          y="15"
          textAnchor="middle"
          dominantBaseline="central"
          fill="white"
          fontSize={fontSize}
          fontWeight="bold"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        >
          {label}
        </text>
      )}
    </svg>
  );
}

const SINGLE_LEGEND_ITEMS = [
  { color: COLOR_AVAILABLE, label: "空きあり" },
  { color: COLOR_WAITING, label: "待ちあり" },
  { color: COLOR_NONE, label: "対象クラスなし" },
] as const;

const MULTI_LEGEND_ITEMS = [
  { color: COLOR_AVAILABLE, label: "選択したすべての年齢に空きあり" },
  { color: COLOR_PARTIAL, label: "選択したいずれかの年齢に空きあり" },
  { color: COLOR_NONE, label: "選択した全ての年齢に空きなし" },
] as const;

function LegendBox({
  items,
}: {
  items: readonly { color: string; label: string; count: number }[];
}) {
  return (
    <div className="bg-white rounded-xl shadow-xl px-4 py-3 text-sm space-y-1.5">
      {items.map(({ color, label, count }) => (
        <div key={label} className="flex items-center gap-2">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="6" fill={color} />
          </svg>
          <span>
            {label}（{count}）
          </span>
        </div>
      ))}
    </div>
  );
}

function ClassTable({ classes }: { classes: Record<AgeKey, ClassEntry> }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          <th className="text-left pb-2 text-gray-500 font-medium">年齢</th>
          <th className="text-left pb-2 text-gray-500 font-medium">状態</th>
          <th className="text-right pb-2 text-gray-500 font-medium">人数</th>
        </tr>
      </thead>
      <tbody>
        {AGE_KEYS.map((age) => {
          const entry = classes[age];
          return (
            <tr key={age} className="border-t border-gray-100">
              <td className="py-2">{age}歳</td>
              <td className="py-2">
                {entry.type === "available" && (
                  <span className="text-blue-500 font-medium">空きあり</span>
                )}
                {entry.type === "waiting" && (
                  <span className="text-orange-500 font-medium">待ちあり</span>
                )}
                {entry.type === "na" && <span className="text-gray-400">対象外</span>}
              </td>
              <td className="py-2 text-right">
                {entry.type === "available" || entry.type === "waiting" ? `${entry.count}人` : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DetailContent({ preschool, onClose }: { preschool: Preschool; onClose: () => void }) {
  return (
    <>
      <div className="flex justify-between items-start mb-4">
        <div>
          <h2 className="text-base font-bold leading-tight">{preschool.name}</h2>
          <p className="text-xs text-gray-500 mt-1">{preschool.address}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="ml-2 flex-shrink-0 text-gray-400 hover:text-gray-600"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
          </svg>
        </button>
      </div>
      <InfoTable preschool={preschool} />
      <div className="mt-4">
        <ClassTable classes={preschool.classes} />
      </div>
    </>
  );
}

function InfoTable({ preschool }: { preschool: Preschool }) {
  const rows: { label: string; value: string | null }[] = [
    { label: "区分", value: preschool.classification },
    { label: "定員", value: preschool.capacity != null ? `${preschool.capacity}人` : null },
    { label: "電話番号", value: preschool.phone },
    { label: "受け入れ年齢", value: preschool.acceptedAge },
    {
      label: "屋外園庭",
      value:
        preschool.hasOutdoorPlayground === true
          ? "あり"
          : preschool.hasOutdoorPlayground === false
            ? "なし"
            : null,
    },
    {
      label: "駐車場",
      value: preschool.parkingSpaces != null ? `${preschool.parkingSpaces}台` : null,
    },
    { label: "最寄り駅", value: preschool.nearestStation },
  ];

  const hasAnyValue = rows.some((r) => r.value != null) || preschool.url != null;
  if (!hasAnyValue) return null;

  return (
    <div className="mt-4">
      <table className="w-full text-sm">
        <tbody>
          {rows.map(
            ({ label, value }) =>
              value != null && (
                <tr key={label} className="border-t border-gray-100">
                  <td className="py-2 text-gray-500 w-24">{label}</td>
                  <td className="py-2">{value}</td>
                </tr>
              ),
          )}
          {preschool.url != null && (
            <tr className="border-t border-gray-100">
              <td className="py-2 text-gray-500 w-24">ウェブサイト</td>
              <td className="py-2">
                <a
                  href={preschool.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 underline break-all"
                >
                  公式サイト
                </a>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function BottomSheet({ preschool, onClose }: { preschool: Preschool; onClose: () => void }) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop dismiss
    <div className="md:hidden fixed inset-0 z-30" onClick={onClose}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: stop propagation */}
      <div
        className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl px-6 pt-4 pb-10 max-h-[70vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mb-4" />
        <DetailContent preschool={preschool} onClose={onClose} />
      </div>
    </div>
  );
}

function FloatingCard({ preschool, onClose }: { preschool: Preschool; onClose: () => void }) {
  return (
    <div className="hidden md:block fixed top-[72px] right-4 z-20 bg-white rounded-xl shadow-xl p-5 w-72">
      <DetailContent preschool={preschool} onClose={onClose} />
    </div>
  );
}

// ─── Main ────────────────────────────────────────────────────────────────────

export default function Home() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [master, setMaster] = useState<PreschoolsMaster | null>(null);
  const [availabilityData, setAvailabilityData] = useState<AvailabilityData | null>(null);
  const [boundary, setBoundary] = useState<Feature<Polygon> | null>(null);
  const [selectedPreschool, setSelectedPreschool] = useState<Preschool | null>(null);
  const infoDialogRef = useRef<HTMLDialogElement>(null);

  const selectedAges = parseAges(searchParams);

  useEffect(() => {
    fetch("/preschools.json")
      .then((res) => res.json())
      .then((data: PreschoolsMaster) => setMaster(data));
    fetch("/availability.json")
      .then((res) => res.json())
      .then((data: AvailabilityData) => setAvailabilityData(data));
    fetch("/yamato-boundary.json")
      .then((res) => res.json())
      .then((data: Feature<Polygon>) => setBoundary(data));
  }, []);

  const mask = useMemo(() => (boundary ? buildMask(boundary) : null), [boundary]);

  const handleAgeToggle = useCallback(
    (age: AgeKey) => {
      const selected = new Set(searchParams.getAll("age"));
      if (selected.has(age)) {
        selected.delete(age);
      } else {
        selected.add(age);
      }
      const next = new URLSearchParams(searchParams);
      next.delete("age");
      for (const a of AGE_KEYS) {
        if (selected.has(a)) next.append("age", a);
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // マスターと空き状況を id で結合する。空き状況が未取得・欠損の園は全クラス対象外扱い。
  const preschools = useMemo<Preschool[]>(() => {
    if (!master) return [];
    const availability = availabilityData?.availability ?? {};
    return master.preschools.map((p) => ({
      ...p,
      classes: availability[String(p.id)] ?? ALL_NA,
    }));
  }, [master, availabilityData]);

  return (
    <div className="flex flex-col w-screen h-screen">
      <nav className="h-14 flex-shrink-0 bg-white border-b border-gray-200 flex items-center px-4 z-30 shadow-sm">
        <div className="flex-1 flex items-baseline gap-2">
          <h1 className="text-base font-bold flex items-center gap-1.5">
            <Baby size={18} className="text-cyan-600" />
            大和市 保育園マップ
          </h1>
          {availabilityData && (
            <span className="text-xs text-gray-400">
              最終更新: {formatLastUpdated(availabilityData.lastUpdated)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => infoDialogRef.current?.showModal()}
          aria-label="このサイトについて"
          className="text-gray-500 hover:text-gray-700 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
        >
          <Info size={20} />
        </button>
      </nav>
      <InfoDialog dialogRef={infoDialogRef} />
      <div className="flex-1">
      <Map
        initialViewState={{ bounds: YAMATO_BOUNDS, fitBoundsOptions: { padding: 48 } }}
        style={{ width: "100%", height: "100%" }}
        mapStyle="https://tiles.openfreemap.org/styles/liberty"
        onClick={() => setSelectedPreschool(null)}
      >
        {/* 市の外側を薄いグレーで覆うマスク */}
        {mask && (
          <Source id="yamato-mask" type="geojson" data={mask}>
            <Layer
              id="yamato-mask-fill"
              type="fill"
              paint={{ "fill-color": COLOR_MASK, "fill-opacity": 0.35 }}
            />
          </Source>
        )}
        {preschools.map((preschool) => (
          <Marker
            key={preschool.id}
            longitude={preschool.longitude}
            latitude={preschool.latitude}
            anchor="bottom"
          >
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: map pin */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPreschool(preschool);
              }}
            >
              <PinIcon
                color={getPinColor(preschool, selectedAges)}
                label={getPinLabel(preschool, selectedAges)}
              />
            </div>
          </Marker>
        ))}
      </Map>
      </div>

      {/* 年齢フィルター: モバイル（下部固定） */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-gray-200 px-4 py-3">
        <div className="flex gap-2">
          {AGE_KEYS.map((age) => (
            <button
              key={age}
              type="button"
              aria-pressed={selectedAges.includes(age)}
              onClick={() => handleAgeToggle(age)}
              className={`flex-1 rounded-lg py-2.5 text-sm font-medium transition-colors ${
                selectedAges.includes(age) ? "bg-blue-500 text-white" : "bg-gray-100 text-gray-700"
              }`}
            >
              {age}歳
            </button>
          ))}
        </div>
      </div>

      {/* 年齢フィルター: デスクトップ（左上固定） */}
      <div className="hidden md:block fixed top-[72px] left-4 z-20 bg-white rounded-xl shadow-xl p-4">
        <p className="text-xs text-gray-500 mb-2">年齢で絞り込む（複数選択可）</p>
        <div className="flex gap-1.5">
          {AGE_KEYS.map((age) => (
            <button
              key={age}
              type="button"
              aria-pressed={selectedAges.includes(age)}
              onClick={() => handleAgeToggle(age)}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                selectedAges.includes(age)
                  ? "bg-blue-500 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              {age}歳
            </button>
          ))}
        </div>
      </div>

      {/* 凡例: フィルター選択時のみ表示。選択数で内容を切り替える */}
      {selectedAges.length > 0 &&
        (() => {
          const baseItems = selectedAges.length === 1 ? SINGLE_LEGEND_ITEMS : MULTI_LEGEND_ITEMS;
          // ピンの色ごとに該当件数を集計し、凡例の各項目に紐付ける
          const colorCounts: Record<string, number> = {};
          for (const preschool of preschools) {
            const color = getPinColor(preschool, selectedAges);
            colorCounts[color] = (colorCounts[color] ?? 0) + 1;
          }
          const legendItems = baseItems.map((item) => ({
            ...item,
            count: colorCounts[item.color] ?? 0,
          }));
          return (
            <>
              {/* モバイル: 左上 */}
              <div className="md:hidden fixed top-[72px] left-4 z-20">
                <LegendBox items={legendItems} />
              </div>
              {/* デスクトップ: フィルターの下 */}
              <div className="hidden md:block fixed top-[184px] left-4 z-20">
                <LegendBox items={legendItems} />
              </div>
            </>
          );
        })()}

      {/* 詳細UI */}
      {selectedPreschool && (
        <>
          <BottomSheet preschool={selectedPreschool} onClose={() => setSelectedPreschool(null)} />
          <FloatingCard preschool={selectedPreschool} onClose={() => setSelectedPreschool(null)} />
        </>
      )}
    </div>
  );
}
