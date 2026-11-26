import { memo } from "react";
import type { SortKey } from "@/types";

type Props = {
  sort: SortKey;
  onSortChange: (s: SortKey) => void;
  sortDisabled?: boolean;
  showRelevance?: boolean;
};

const sortOptions: { key: SortKey; label: string }[] = [
  { key: "hot", label: "最热" },
  { key: "latest", label: "最新" },
  { key: "recent", label: "最近观看" },
];

const relevanceOption: { key: SortKey; label: string } = {
  key: "relevance",
  label: "相关",
};

export const SortToolbar = memo(function SortToolbar({
  sort,
  onSortChange,
  sortDisabled = false,
  showRelevance = false,
}: Props) {
  const options = showRelevance ? [relevanceOption, ...sortOptions] : sortOptions;
  return (
    <div className="content-tabs sort-toolbar" role="tablist" aria-label="视频排序">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          role="tab"
          className="content-tabs__tab"
          onClick={() => onSortChange(option.key)}
          disabled={sortDisabled}
          aria-selected={sort === option.key}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
});
