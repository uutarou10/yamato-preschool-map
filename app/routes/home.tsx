import type { Route } from "./+types/home";

export function meta(_: Route.MetaArgs) {
  return [
    { title: "大和市保育園マップ" },
    { name: "description", content: "大和市の保育園・幼稚園の位置を地図上で確認できます。" },
  ];
}

export default function Home() {
  return (
    <div className="flex items-center justify-center h-screen">
      <p className="text-gray-500">大和市保育園マップ</p>
    </div>
  );
}
