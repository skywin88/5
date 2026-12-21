import { createElement, type ReactNode } from "react";

import { relativeTime } from "@/lib/format";
import type { MovieDetail } from "@/lib/types";

const ALLOWED_TAGS = new Set(["p", "br", "b", "strong", "i", "em"]);
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return full;
  });
}

function renderSafeDescription(raw: string): ReactNode[] {
  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  const stack: Array<{ tag: string | null; children: ReactNode[] }> = [{ tag: null, children: [] }];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;
  let lastIndex = 0;
  let keySeq = 0;
  let match: RegExpExecArray | null;

  const pushText = (chunk: string) => {
    if (!chunk) return;
    stack[stack.length - 1].children.push(decodeHtmlEntities(chunk));
  };

  while ((match = tokenRe.exec(stripped)) !== null) {
    pushText(stripped.slice(lastIndex, match.index));
    lastIndex = tokenRe.lastIndex;

    const isClose = match[1] === "/";
    const tag = match[2].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;

    if (tag === "br") {
      if (!isClose) {
        stack[stack.length - 1].children.push(<br key={`br-${keySeq++}`} />);
      }
      continue;
    }

    if (!isClose) {
      stack.push({ tag, children: [] });
      continue;
    }

    let foundIdx = -1;
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i].tag === tag) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx === -1) continue;
    while (stack.length - 1 >= foundIdx) {
      const node = stack.pop()!;
      if (!node.tag) break;
      stack[stack.length - 1].children.push(
        createElement(node.tag, { key: `${node.tag}-${keySeq++}` }, ...node.children),
      );
    }
  }

  pushText(stripped.slice(lastIndex));
  while (stack.length > 1) {
    const node = stack.pop()!;
    if (!node.tag) break;
    stack[stack.length - 1].children.push(
      createElement(node.tag, { key: `${node.tag}-${keySeq++}` }, ...node.children),
    );
  }
  return stack[0].children;
}

/**
 * Khoi mo ta dat duoi khung phat, dung nen xam bo goc giong
 * hop mo ta video cua YouTube.
 */
export function MovieDescription({ movie }: { movie: MovieDetail }) {
  const updated = relativeTime(movie.modifiedAt);

  return (
    <section className="mt-4 rounded-xl bg-surface p-4">
      <p className="mb-3 text-sm font-medium text-fg">
        Nội dung phim
        {updated && <span className="ml-2 font-normal text-muted">Cập nhật {updated}</span>}
      </p>

      {movie.content ? (
        <div className="movie-content text-sm leading-6 text-fg">
          {renderSafeDescription(movie.content)}
        </div>
      ) : (
        <p className="text-sm text-muted">Hiện chưa có mô tả nội dung cho phim này.</p>
      )}

      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <Row label="Đạo diễn" value={movie.directors.join(", ")} />
        <Row label="Diễn viên" value={movie.actors.join(", ")} />
        <Row label="Thời lượng" value={movie.time} />
        <Row label="Số tập" value={movie.episodeTotal} />
        <Row label="Tập mới nhất" value={movie.episodeCurrent} />
      </dl>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="flex gap-2">
      <dt className="shrink-0 text-muted">{label}:</dt>
      <dd className="min-w-0 text-fg">{value}</dd>
    </div>
  );
}
