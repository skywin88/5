import { AdultCatalogBrowser } from "@/components/adult/AdultCatalogBrowser";

export default async function AdultCategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <AdultCatalogBrowser
      title="Thể loại"
      subtitle="Lọc nội dung theo danh mục đã chọn."
      fixedType="ALL"
      fixedCategorySlug={decodeURIComponent(slug)}
    />
  );
}
