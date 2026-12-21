/** Khung xuong trang xem phim: hien trong khi cho API tra ve chi tiet phim va tap. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-14 pt-0 sm:px-6 md:pt-5 lg:px-10">
      <div className="skeleton -mx-4 aspect-video sm:mx-0 sm:rounded-2xl" />

      <div className="mt-4 flex flex-wrap gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="skeleton h-10 w-24 rounded-full" />
        ))}
      </div>

      <div className="skeleton mt-3 h-16 w-full rounded-2xl" />

      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <div className="skeleton h-48 w-full rounded-2xl" />
          <div className="skeleton h-32 w-full rounded-2xl" />
          <div className="skeleton h-56 w-full rounded-2xl" />
        </div>
        <div className="space-y-5 lg:col-span-4">
          <div className="skeleton h-96 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
