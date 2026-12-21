import { AdultCatalogBrowser } from "@/components/adult/AdultCatalogBrowser";

export default function AdultLongVideosPage() {
  return (
    <AdultCatalogBrowser
      title="Video dài 18+"
      subtitle="Kho video độ phân giải cao đã qua kiểm duyệt."
      fixedType="MOVIE_18"
    />
  );
}
