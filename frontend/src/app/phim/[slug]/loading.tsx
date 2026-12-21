/** Khung xuong cua trang thong tin phim, khop voi Hero 2 ben va bo cuc 2 cot. */
export default function Loading() {
  return (
    <div className="min-w-0 pb-14">
      <section className="relative overflow-hidden bg-canvas">
        <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-10 sm:px-6 sm:pt-12 md:pt-16 lg:px-10">
          <div className="flex flex-col items-start gap-6 md:flex-row md:items-end md:gap-8">
            <div className="skeleton aspect-[2/3] w-[160px] shrink-0 rounded-2xl sm:w-[200px] md:w-[230px]" />

            <div className="w-full min-w-0 flex-1 space-y-3.5">
              <div className="skeleton h-8 w-3/4 max-w-md rounded-lg sm:h-10" />
              <div className="skeleton h-4 w-48 rounded" />

              <div className="flex flex-wrap gap-2 pt-1">
                {Array.from({ length: 5 }, (_, index) => (
                  <div key={index} className="skeleton h-6 w-16 rounded-lg" />
                ))}
              </div>

              <div className="max-w-2xl space-y-2 pt-1">
                <div className="skeleton h-4 w-full rounded" />
                <div className="skeleton h-4 w-11/12 rounded" />
                <div className="skeleton h-4 w-2/3 rounded" />
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <div className="skeleton h-10 w-36 rounded-full" />
                <div className="skeleton h-9 w-28 rounded-full" />
                <div className="skeleton h-9 w-28 rounded-full" />
                <div className="skeleton h-9 w-24 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-[1440px] grid-cols-1 items-start gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-10">
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <div className="skeleton h-11 w-full max-w-lg rounded-full" />
          <div className="rounded-2xl border border-border bg-surface/60 p-4 sm:p-5">
            <div className="skeleton mb-4 h-5 w-40 rounded" />
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
              {Array.from({ length: 18 }, (_, index) => (
                <div key={index} className="skeleton h-9 rounded-xl" />
              ))}
            </div>
          </div>
        </div>

        <aside className="min-w-0 space-y-5 lg:col-span-4">
          <div className="skeleton h-64 w-full rounded-2xl" />
          <div className="skeleton h-80 w-full rounded-2xl" />
        </aside>
      </div>
    </div>
  );
}
