import { useEffect, useState } from "react";
import Map, { Marker } from "react-map-gl/maplibre";
import type { Route } from "./+types/home";

export function meta(_: Route.MetaArgs) {
  return [
    { title: "大和市保育園マップ" },
    { name: "description", content: "大和市の保育園・幼稚園の位置を地図上で確認できます。" },
  ];
}

type PreschoolType = "保育園" | "幼稚園";

type Preschool = {
  id: number;
  name: string;
  type: PreschoolType;
  latitude: number;
  longitude: number;
};

// 施設種別ごとのマーカー色
const MARKER_COLOR: Record<PreschoolType, string> = {
  保育園: "#3b82f6",
  幼稚園: "#f59e0b",
};

const YAMATO_CENTER = { longitude: 139.4628, latitude: 35.4589 };

export default function Home() {
  const [preschools, setPreschools] = useState<Preschool[]>([]);

  useEffect(() => {
    fetch("/preschools.json")
      .then((res) => res.json())
      .then((data: Preschool[]) => setPreschools(data));
  }, []);

  return (
    <div className="w-screen h-screen">
      <Map
        initialViewState={{ ...YAMATO_CENTER, zoom: 13 }}
        style={{ width: "100%", height: "100%" }}
        mapStyle="https://tiles.openfreemap.org/styles/liberty"
      >
        {preschools.map((school) => (
          <Marker
            key={school.id}
            longitude={school.longitude}
            latitude={school.latitude}
            anchor="bottom"
          >
            <div
              title={`${school.name}（${school.type}）`}
              style={{ color: MARKER_COLOR[school.type] }}
              className="flex flex-col items-center cursor-pointer"
            >
              {/* ピンアイコン */}
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="w-8 h-8 drop-shadow"
              >
                <path
                  fillRule="evenodd"
                  d="M11.54 22.351l.07.04.028.016a.76.76 0 00.723 0l.028-.015.071-.041a16.975 16.975 0 001.144-.742 19.58 19.58 0 002.683-2.282c1.944-2.003 3.5-4.697 3.5-8.327a8.25 8.25 0 00-16.5 0c0 3.63 1.556 6.324 3.5 8.327a19.583 19.583 0 002.682 2.282 16.975 16.975 0 001.144.742z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
          </Marker>
        ))}
      </Map>

      {/* 凡例 */}
      <div className="absolute bottom-8 left-4 bg-white rounded-lg shadow-md px-4 py-3 text-sm space-y-1.5">
        {(Object.entries(MARKER_COLOR) as [PreschoolType, string][]).map(([type, color]) => (
          <div key={type} className="flex items-center gap-2">
            <span style={{ color }} className="text-lg leading-none">●</span>
            <span>{type}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
