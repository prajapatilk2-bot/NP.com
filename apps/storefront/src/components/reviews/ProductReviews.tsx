"use client";

import { Star, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { getReviews, markHelpful, submitReview, type Review, type ReviewsResponse, type ReviewSort } from "@/lib/api/marketing";
import { cn } from "@/lib/cn";

const PAGE = 10;

function Stars({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return <span className="inline-flex" role="img" aria-label={`${value} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn(size, n <= Math.round(value) ? "fill-warning text-warning" : "text-zinc-300")} aria-hidden />)}</span>;
}

function WriteReviewModal({ productId, open, onOpenChange, onDone }: { productId: string; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { addToast } = useToast();
  const [rating, setRating] = useState(0), [hover, setHover] = useState(0), [title, setTitle] = useState(""), [body, setBody] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (rating < 1) { setError("Please choose a star rating"); return; }
    setBusy(true); setError(null);
    const r = await submitReview(productId, { rating, ...(title.trim() ? { title: title.trim() } : {}), ...(body.trim() ? { body: body.trim() } : {}) });
    setBusy(false);
    if (r.error) { setError(r.error.status === 409 ? "You've already reviewed this product." : r.error.message); return; }
    addToast(r.data.message, "success");
    setRating(0); setTitle(""); setBody("");
    onDone();
  };
  return (
    <Modal open={open} onOpenChange={(o) => !busy && onOpenChange(o)} title="Write a review" description="Your review will be published after a quick check.">
      <div className="space-y-4">
        <div>
          <p className="mb-1 text-sm font-medium text-zinc-700" id="rate-l">Your rating</p>
          <div className="flex gap-1" role="radiogroup" aria-labelledby="rate-l" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} onMouseEnter={() => setHover(n)} className="rounded p-0.5">
                <Star className={cn("h-8 w-8", n <= (hover || rating) ? "fill-warning text-warning" : "text-zinc-300")} aria-hidden />
              </button>
            ))}
          </div>
        </div>
        <label className="block text-sm font-medium text-zinc-700">Title (optional)
          <input value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-zinc-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30" />
        </label>
        <label className="block text-sm font-medium text-zinc-700">Your review (optional)
          <textarea value={body} maxLength={2000} rows={5} onChange={(e) => setBody(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30" />
          <span className="text-xs text-zinc-400">{body.length}/2000</span>
        </label>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <Button onClick={() => void submit()} loading={busy} disabled={busy} className="w-full">Submit review</Button>
      </div>
    </Modal>
  );
}

function ReviewCard({ r }: { r: Review }) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [helpful, setHelpful] = useState(r.helpfulCount), [voted, setVoted] = useState(false);
  const vote = async () => {
    if (!user) { addToast("Sign in to mark reviews as helpful", "info"); return; }
    if (voted) return;
    setVoted(true);
    const res = await markHelpful(r.id);
    if (res.error) { setVoted(false); addToast(res.error.message, "error"); } else setHelpful(res.data.helpfulCount);
  };
  return (
    <li className="border-b border-zinc-100 py-5 last:border-0">
      <div className="flex flex-wrap items-center gap-2"><Stars value={r.rating} />{r.title && <h3 className="font-semibold text-secondary">{r.title}</h3>}</div>
      <p className="mt-1 text-xs text-zinc-500">
        {r.reviewerName} · {new Date(r.publishedAt ?? r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
        {r.isVerified && <span className="ml-2 rounded-full bg-success/10 px-2 py-0.5 font-semibold text-green-700">Verified Purchase</span>}
      </p>
      {r.body && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-zinc-700">{r.body}</p>}
      {r.adminReply && <div className="mt-3 rounded-lg bg-zinc-50 p-3 text-sm"><p className="font-semibold text-secondary">Response from NutroPact</p><p className="mt-1 text-zinc-700">{r.adminReply}</p></div>}
      <button type="button" onClick={() => void vote()} disabled={voted} className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-zinc-200 px-3 py-1 text-xs text-zinc-600 hover:border-primary hover:text-primary disabled:opacity-70">
        <ThumbsUp className="h-3.5 w-3.5" aria-hidden /> Helpful? {helpful}
      </button>
    </li>
  );
}

export function ProductReviews({ productId }: { productId: string }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [sort, setSort] = useState<ReviewSort>("recent");
  const [data, setData] = useState<ReviewsResponse | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true), [more, setMore] = useState(false), [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);

  const load = useCallback(async (p: number, s: ReviewSort, append: boolean) => {
    append ? setMore(true) : setLoading(true);
    const r = await getReviews(productId, { page: p, limit: PAGE, sort: s });
    append ? setMore(false) : setLoading(false);
    if (r.error) { setError(r.error.message); return; }
    setError(null); setData(r.data); setPage(p);
    setReviews((cur) => (append ? [...cur, ...r.data.reviews] : r.data.reviews));
  }, [productId]);
  useEffect(() => { void load(1, sort, false); }, [load, sort]);

  const agg = data?.aggregate;
  const total = agg?.totalCount ?? 0;
  return (
    <section className="mt-14 max-w-3xl" aria-labelledby="reviews-h" id="reviews" data-testid="reviews-section">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="reviews-h" className="font-display text-xl font-bold text-secondary">Customer Reviews</h2>
        {user ? <Button variant="outline" size="sm" onClick={() => setWriting(true)}>Write a Review</Button>
          : <Button asChild variant="outline" size="sm"><Link href={`/account/login?next=${encodeURIComponent(pathname || "/")}`}>Sign in to write a review</Link></Button>}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
      {loading ? <div className="mt-5 h-32 animate-pulse rounded-xl bg-zinc-100" aria-busy="true" /> : total === 0 ? (
        <p className="mt-4 rounded-xl bg-zinc-50 p-6 text-center text-sm text-zinc-600">No reviews yet — be the first to share your experience.</p>
      ) : agg && (
        <>
          <div className="mt-5 grid gap-6 rounded-xl bg-zinc-50 p-5 sm:grid-cols-[auto_1fr]">
            <div className="text-center"><p className="font-display text-5xl font-extrabold text-secondary">{agg.averageRating.toFixed(1)}</p><Stars value={agg.averageRating} size="h-5 w-5" /><p className="mt-1 text-xs text-zinc-500">{total} Verified {total === 1 ? "Review" : "Reviews"}</p></div>
            <ul className="space-y-1.5" aria-label="Rating breakdown">
              {([5, 4, 3, 2, 1] as const).map((n) => { const c = agg.distribution[String(n) as "1"] ?? 0; return (
                <li key={n} className="flex items-center gap-2 text-xs"><span className="w-8 shrink-0">{n} ★</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200"><span className="block h-full rounded-full bg-warning" style={{ width: `${total ? (c / total) * 100 : 0}%` }} /></span><span className="w-6 shrink-0 text-right text-zinc-500">{c}</span></li>
              ); })}
            </ul>
          </div>
          <div className="mt-5 flex items-center justify-end gap-2 text-sm">
            <label htmlFor="rev-sort" className="text-zinc-500">Sort by</label>
            <select id="rev-sort" value={sort} onChange={(e) => setSort(e.target.value as ReviewSort)} className="h-9 rounded-lg border border-zinc-300 px-2">
              <option value="recent">Most recent</option><option value="helpful">Most helpful</option><option value="rating_high">Highest rating</option><option value="rating_low">Lowest rating</option>
            </select>
          </div>
          <ul>{reviews.map((r) => <ReviewCard key={r.id} r={r} />)}</ul>
          {data && page < data.totalPages && <div className="mt-4 text-center"><Button variant="outline" loading={more} disabled={more} onClick={() => void load(page + 1, sort, true)}>Load more reviews</Button></div>}
        </>
      )}
      <WriteReviewModal productId={productId} open={writing} onOpenChange={setWriting} onDone={() => { setWriting(false); void load(1, sort, false); }} />
    </section>
  );
}
