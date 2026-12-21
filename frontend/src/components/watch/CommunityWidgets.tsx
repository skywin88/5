"use client";

import { useCallback, useEffect, useState } from "react";

import { PROVIDER_PARAM } from "@/lib/provider-alias";

export { ReportErrorModalButton } from "@/components/watch/ReportErrorModal";

interface RatingState {
  avgRating: number;
  totalVotes: number;
  myScore: number | null;
}

interface PollOptionView {
  id: string;
  label: string;
  votes: number;
}

interface ActivePollView {
  id: string;
  question: string;
  placement: string;
  active: boolean;
  options: PollOptionView[];
  totalVotes: number;
  voted: boolean;
}

async function readCommunityJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const json = (await res.json().catch(() => null)) as {
    success?: boolean;
    message?: string;
    data?: T;
  } | null;
  if (!res.ok || json?.success === false) {
    throw new Error(json?.message ?? "Yêu cầu cộng đồng thất bại.");
  }
  return json?.data as T;
}

function readSavedPollChoice(pollId: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(`rapphim.poll.${pollId}`) : null;
  } catch {
    return null;
  }
}

function writeSavedPollChoice(pollId: string, optionId: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(`rapphim.poll.${pollId}`, optionId);
  } catch {
    // Bo qua neu trinh duyet chan storage.
  }
}

function normalizePollList(raw: unknown, placement: "watch" | "home"): ActivePollView[] {
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: ActivePollView[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    if (typeof p.id !== "string" || typeof p.question !== "string" || p.active === false) continue;
    const place = typeof p.placement === "string" ? p.placement.toLowerCase() : "all";
    if (place !== "all" && place !== placement) continue;
    const rawOpts = Array.isArray(p.options) ? p.options : [];
    const options: PollOptionView[] = [];
    for (const o of rawOpts) {
      if (!o || typeof o !== "object") continue;
      const opt = o as Record<string, unknown>;
      if (typeof opt.id !== "string") continue;
      const label = (typeof opt.label === "string" && opt.label) || (typeof opt.text === "string" && opt.text) || "";
      const votes = typeof opt.votes === "number" ? opt.votes : typeof opt.count === "number" ? opt.count : 0;
      if (label) options.push({ id: opt.id, label, votes: Math.max(0, votes) });
    }
    if (options.length === 0) continue;
    const sum = options.reduce((acc, itemOpt) => acc + itemOpt.votes, 0);
    out.push({
      id: p.id,
      question: p.question,
      placement: place,
      active: true,
      options,
      totalVotes: typeof p.totalVotes === "number" ? Math.max(p.totalVotes, sum) : sum,
      voted: Boolean(p.voted),
    });
  }
  return out;
}

/** Danh gia 5 sao cho bo phim (GET/POST /api/community/ratings). */
export function MovieRatingWidget({
  provider,
  slug,
  movieName,
}: {
  provider: string;
  slug: string;
  movieName: string;
}) {
  const [rating, setRating] = useState<RatingState>({ avgRating: 0, totalVotes: 0, myScore: null });
  const [hoverScore, setHoverScore] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ [PROVIDER_PARAM]: provider, slug });
    void readCommunityJson<Partial<RatingState>>(`/api/community/ratings?${qs.toString()}`)
      .then((data) => {
        if (cancelled || !data) return;
        setRating({
          avgRating: typeof data.avgRating === "number" ? data.avgRating : 0,
          totalVotes: typeof data.totalVotes === "number" ? data.totalVotes : 0,
          myScore: typeof data.myScore === "number" ? data.myScore : null,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [provider, slug]);

  const handleVote = useCallback(
    async (score: number) => {
      if (saving) return;
      setSaving(true);
      setError(null);
      try {
        const data = await readCommunityJson<Partial<RatingState>>("/api/community/ratings", {
          method: "POST",
          headers: { "content-type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ provider, slug, movieName, score }),
        });
        setRating({
          avgRating: typeof data?.avgRating === "number" ? data.avgRating : score,
          totalVotes: typeof data?.totalVotes === "number" ? data.totalVotes : 1,
          myScore: typeof data?.myScore === "number" ? data.myScore : score,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không gửi được đánh giá.");
      } finally {
        setSaving(false);
      }
    },
    [provider, slug, movieName, saving],
  );

  const activeStars = hoverScore || rating.myScore || Math.round(rating.avgRating);

  return (
    <section className="seasonal-frost-panel rounded-2xl border border-border bg-surface/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-fg">Đánh giá phim</h2>
          <p className="mt-0.5 text-xs text-muted">
            {rating.totalVotes > 0
              ? `Trung bình ${rating.avgRating.toFixed(1)}/5 từ ${rating.totalVotes} lượt`
              : "Chưa có đánh giá — hãy chấm điểm đầu tiên!"}
          </p>
        </div>
        <div className="flex items-center gap-1" onMouseLeave={() => setHoverScore(0)}>
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              disabled={saving}
              onMouseEnter={() => setHoverScore(star)}
              onClick={() => void handleVote(star)}
              aria-label={`Đánh giá ${star} sao`}
              className={`px-0.5 text-xl leading-none transition hover:scale-110 disabled:opacity-50 ${
                star <= activeStars ? "text-amber-400" : "text-muted/45"
              }`}
            >
              ★
            </button>
          ))}
          {rating.myScore && (
            <span className="ml-2 rounded-full border border-brand/40 bg-brand/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand">
              Bạn chấm {rating.myScore}★
            </span>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

/** Khoi binh chon cong dong; tu an neu khong co khao sat nao dang bat cho placement. */
export function CommunityPollWidget({ placement }: { placement: "watch" | "home" }) {
  const [polls, setPolls] = useState<ActivePollView[]>([]);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [pickedByPoll, setPickedByPoll] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readCommunityJson<unknown>(`/api/community/polls/active?placement=${placement}`)
      .then((data) => {
        if (cancelled) return;
        const list = normalizePollList(data, placement);
        setPolls(list);
        const restored: Record<string, string> = {};
        for (const p of list) {
          const saved = readSavedPollChoice(p.id);
          if (saved) restored[p.id] = saved;
        }
        if (Object.keys(restored).length > 0) setPickedByPoll(restored);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [placement]);

  const handleVote = useCallback(
    async (pollId: string, optionId: string) => {
      if (votingId) return;
      setVotingId(pollId);
      setError(null);
      try {
        const updated = await readCommunityJson<unknown>(
          `/api/community/polls/${encodeURIComponent(pollId)}/vote`,
          {
            method: "POST",
            headers: { "content-type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ optionId }),
          },
        );
        writeSavedPollChoice(pollId, optionId);
        setPickedByPoll((prev) => ({ ...prev, [pollId]: optionId }));
        const normalized = normalizePollList(updated, placement)[0];
        if (normalized) {
          setPolls((prev) => prev.map((p) => (p.id === pollId ? { ...normalized, voted: true } : p)));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không thể bình chọn lúc này.");
      } finally {
        setVotingId(null);
      }
    },
    [votingId, placement],
  );

  if (polls.length === 0) return null;

  return (
    <div className="space-y-4">
      {polls.map((poll) => {
        const hasVoted = poll.voted || Boolean(pickedByPoll[poll.id]);
        return (
          <section key={poll.id} className="seasonal-frost-panel rounded-2xl border border-border bg-surface/80 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full border border-brand/40 bg-brand/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
                Khảo sát cộng đồng
              </span>
              <span className="text-xs text-muted">{poll.totalVotes} lượt bình chọn</span>
            </div>
            <h3 className="mt-2 text-sm font-semibold text-fg">{poll.question}</h3>
            <div className="mt-3 space-y-2">
              {poll.options.map((opt) => {
                const pct = poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0;
                const chosen = pickedByPoll[poll.id] === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={hasVoted || votingId === poll.id}
                    onClick={() => void handleVote(poll.id, opt.id)}
                    className={`relative w-full overflow-hidden rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                      chosen
                        ? "border-brand bg-brand/10 font-semibold text-fg"
                        : "border-border bg-canvas/45 text-fg hover:border-brand/45 disabled:hover:border-border"
                    }`}
                  >
                    {hasVoted && (
                      <span
                        aria-hidden="true"
                        style={{ width: `${pct}%` }}
                        className="pointer-events-none absolute inset-y-0 left-0 bg-brand/15 transition-all"
                      />
                    )}
                    <span className="relative z-10 flex items-center justify-between gap-3">
                      <span className="truncate">{opt.label}</span>
                      {hasVoted && (
                        <span className="shrink-0 font-semibold text-brand">
                          {pct}% ({opt.votes})
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {error && (
              <p role="alert" className="mt-2 text-xs text-red-400">
                {error}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
