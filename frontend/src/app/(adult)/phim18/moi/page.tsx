import { AdultCatalogBrowser } from "@/components/adult/AdultCatalogBrowser";

export default function AdultLatestPage() {
  return (
    <AdultCatalogBrowser
      title="Mới cập nhật 18+"
      subtitle="Toàn bộ nội dung mới được duyệt và phát hành gần đây."
      fixedType="ALL"
    />
  );
}
