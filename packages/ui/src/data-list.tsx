import type { CSSProperties, ElementType, ReactNode } from "react";

import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";
import { Skeleton } from "./skeleton";

export interface DataListField {
  label: string;
  value: ReactNode;
  /** Numbers sit at the end of their column on wide screens, in tabular figures. */
  numeric?: boolean | undefined;
  /** Words that run onto a second line instead of being cut ("Vereinigte Arabische Emirate"). */
  wrap?: boolean | undefined;
}

export interface DataListItem {
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** An avatar or an icon tile at the start of the row. */
  leading?: ReactNode;
  /** Label and value pairs; give every row the same labels in the same order. */
  fields?: readonly DataListField[] | undefined;
  /** A status badge or a small action at the end of the row. */
  trailing?: ReactNode;
  /** The whole row opens this address (the title is the link; the row is its tap area). */
  href?: string | undefined;
  /** Or the whole row is a button. */
  onSelect?: (() => void) | undefined;
}

export interface DataListProps {
  /** Names the list for screen readers ("Kundinnen und Kunden"). */
  label: string;
  items: readonly DataListItem[];
  /** The column headers on wide screens; defaults to the first item's field labels. */
  columns?: readonly string[] | undefined;
  /** Shown instead of rows when there are none. */
  empty?: ReactNode;
  loading?: boolean | undefined;
  /** Placeholder rows while loading. */
  loadingRows?: number | undefined;
  /** Under the rows: paging ("Mehr laden", "Seite 2 von 5"). */
  footer?: ReactNode;
  /** The link element for `href` rows (next/link); a plain `a` by default. */
  linkAs?: ElementType | undefined;
  /**
   * How the columns share a laptop's width. "share" (default): the title two parts, each field one.
   * "content": from xl every column is as wide as its widest value (the title and the fields stay
   * whole; `wrap` fields wrap instead), and the room left over is shared out evenly, so a short
   * column (a date, an amount) gives its room to the long ones. Below xl the shares apply.
   */
  sizing?: "share" | "content" | undefined;
  /**
   * From which width the rows line up in columns. "md" (default) suits a few short values; "xl" a list of names and
   * addresses beside five or six columns, which a tablet and a small laptop would only cut: until then a row is a card.
   */
  columnsFrom?: "md" | "xl" | undefined;
  className?: string | undefined;
}

/**
 * A list of records that reads on a phone and lines up on a laptop (A-11, A-19). Below md each row is
 * a card: title, subtitle and its fields as label and value pairs, two beside each other where their
 * words fit and otherwise (large text) below each other; no word on a card is cut. From md the fields line up in
 * columns under one header, like a table, without a table's sideways scrolling (`columnsFrom` moves that to xl). Every value keeps its
 * label for screen readers in both layouts. A row that opens something is one big tap target.
 */
export function DataList({ label, items, columns, empty, loading = false, loadingRows = 3, footer, linkAs: Link = "a", sizing = "share", columnsFrom = "md", className }: DataListProps) {
  const headers = columns ?? items[0]?.fields?.map((field) => field.label) ?? [];
  const numeric = items[0]?.fields?.map((field) => Boolean(field.numeric)) ?? [];
  const content = sizing === "content";
  const from = FROM[columnsFrom];
  const grid = {
    // Title, one column per field, the trailing slot: the rows share these columns (subgrid).
    "--data-list-columns": `minmax(0, 2fr) repeat(${String(headers.length)}, minmax(0, 1fr)) auto`,
    // "content": every column sized by its values; what is left is spread over them evenly.
    "--data-list-content": `repeat(${String(headers.length + 2)}, auto)`,
    "--data-list-fields": String(Math.max(headers.length, 1)),
  } as CSSProperties;
  const showHeader = headers.length > 0 && !loading && items.length > 0;
  return (
    <div className={cn("grid gap-3", className)}>
      <div
        className={cn(
          "overflow-hidden rounded-lg border border-line bg-surface",
          from.frame,
          // Values longer than any laptop (a 60-letter address) scroll the list sideways rather than being cut off.
          content && "xl:grid-cols-(--data-list-content) xl:overflow-x-auto",
        )}
        style={grid}
      >
        {showHeader ? (
          // The header repeats what every row says to screen readers already; it is only for the eye.
          <div aria-hidden className={cn("hidden border-b border-line bg-canvas-muted", from.lines)}>
            <span className="px-4 py-2" />
            {headers.map((header, index) => (
              <span
                key={header}
                className={cn(
                  "truncate px-3 py-2 text-caption font-medium text-fg-secondary",
                  numeric[index] ? "text-end" : "text-start",
                  // A long column name takes a second line rather than widening its column ("Aufrufe (30 T.)").
                  content && "xl:overflow-visible xl:whitespace-normal xl:text-balance",
                )}
              >
                {header}
              </span>
            ))}
            <span className="px-4 py-2" />
          </div>
        ) : null}
        <ul aria-label={label} aria-busy={loading || undefined} className={cn("divide-y divide-line", from.lines)}>
          {loading
            ? Array.from({ length: loadingRows }, (_, index) => (
                <li key={index} className={cn("flex items-center gap-3 px-4 py-3", from.whole)}>
                  <Skeleton className="size-avatar-sm rounded-full" />
                  <span className="grid flex-1 gap-2">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </span>
                </li>
              ))
            : items.map((item) => <Row key={item.id} item={item} Link={Link} content={content} from={from} />)}
        </ul>
        {!loading && items.length === 0 && empty ? <div className={cn("px-4 py-8 text-center text-small text-fg-secondary", from.whole)}>{empty}</div> : null}
      </div>
      {footer ? <div className="flex flex-wrap items-center justify-between gap-3">{footer}</div> : null}
    </div>
  );
}

/** What turns the cards into columns, written out per width: Tailwind finds classes only as whole words in the source. */
const FROM = {
  md: {
    frame: "md:grid md:grid-cols-(--data-list-columns)",
    lines: "md:col-span-full md:grid md:grid-cols-subgrid",
    whole: "md:col-span-full",
    row: "md:col-span-full md:grid md:grid-cols-subgrid md:gap-x-0 md:px-0",
    title: "md:min-w-0 md:ps-4 md:pe-3",
    text: "md:grid",
    // The words of a title and a label: whole on a card, one line in a column.
    words: "max-md:text-pretty max-md:break-words md:truncate",
    // A value of a card: whole too, also one without a blank to break at.
    value: "max-md:wrap-anywhere md:truncate",
    trailing: "md:order-last md:ms-0 md:pe-4",
    fields: "md:col-span-(--data-list-fields) md:grid md:w-auto md:grid-cols-subgrid md:items-center md:gap-x-0",
    field: "md:grid md:min-w-0 md:px-3",
    label: "md:sr-only",
    numeric: "md:text-end",
  },
  xl: {
    frame: "xl:grid xl:grid-cols-(--data-list-columns)",
    lines: "xl:col-span-full xl:grid xl:grid-cols-subgrid",
    whole: "xl:col-span-full",
    row: "xl:col-span-full xl:grid xl:grid-cols-subgrid xl:gap-x-0 xl:px-0",
    title: "xl:min-w-0 xl:ps-4 xl:pe-3",
    text: "xl:grid",
    words: "max-xl:text-pretty max-xl:break-words xl:truncate",
    value: "max-xl:wrap-anywhere xl:truncate",
    trailing: "xl:order-last xl:ms-0 xl:pe-4",
    fields: "xl:col-span-(--data-list-fields) xl:grid xl:w-auto xl:grid-cols-subgrid xl:items-center xl:gap-x-0",
    // On a tablet's card four or five values stand beside each other.
    field: "md:max-xl:basis-1/6 xl:grid xl:min-w-0 xl:px-3",
    label: "xl:sr-only",
    numeric: "xl:text-end",
  },
} as const;

function Row({ item, Link, content, from }: { item: DataListItem; Link: ElementType; content: boolean; from: (typeof FROM)["md" | "xl"] }) {
  // "content" sizing: from xl a cell's whole value is its column's least width (`min-w-auto`), so a
  // column is cut only where the values cannot fit; below that and with "share", a cell may shrink.
  // A value that truncates clips, and a grid counts a clipping item as 0 wide in its least width:
  // its one column then starts at the item's own width (`minmax(min-content, 1fr)`).
  const whole = content && "xl:min-w-auto";
  const wholeText = content && "xl:grid-cols-[minmax(min-content,1fr)]";
  const interactive = Boolean(item.href ?? item.onSelect);
  // The title carries the link or the button; its ::after covers the row, so the whole row is the target.
  const stretched = "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:focus-field";
  const title = item.href ? (
    <Link href={item.href} className={cn("text-body font-semibold text-fg", stretched)}>
      {item.title}
    </Link>
  ) : item.onSelect ? (
    <button type="button" onClick={item.onSelect} className={cn("text-start text-body font-semibold text-fg", stretched)}>
      {item.title}
    </button>
  ) : (
    <span className="text-body font-semibold text-fg">{item.title}</span>
  );
  return (
    <li
      className={cn(
        "relative flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3",
        from.row,
        interactive && "transition-colors duration-micro hover:bg-hover",
      )}
    >
      {/* On a phone the title keeps its longest word; a badge without room beside it takes the next line. Only a word wider
          than the card itself breaks. */}
      <div className={cn("flex min-w-0 grow basis-[min-content] items-center gap-3", from.title, whole)}>
        {item.leading ? <span className="shrink-0">{item.leading}</span> : null}
        {/* No grid on a card: its column would be as wide as a name of thirty letters, and the card would cut it. */}
        <span className={cn("block min-w-0", from.text, wholeText)}>
          <span className={cn("block", from.words)}>{title}</span>
          {item.subtitle ? <span className={cn("block text-small text-fg-secondary", from.words)}>{item.subtitle}</span> : null}
        </span>
      </div>
      <div className={cn("relative layer-raised ms-auto flex items-center justify-end gap-2", from.trailing)}>
        {item.trailing}
        {interactive ? <Icon icon={icons.next} size="sm" className="text-fg-tertiary" /> : null}
      </div>
      {item.fields?.length ? (
        // From md the pairs take the field columns (a subgrid), so they line up under the header.
        // Centred in the row like the title, also beside a value that takes two lines.
        <dl className={cn("flex w-full flex-wrap gap-x-3 gap-y-1 text-small", from.fields)}>
          {item.fields.map((field) => (
            <div key={field.label} className={cn("max-w-full grow basis-2/5", from.field, field.wrap ? "min-w-min" : "min-w-0", field.numeric && from.numeric, whole, wholeText)}>
              <dt className={cn("text-caption text-fg-tertiary", from.label, field.wrap ? "text-pretty break-words" : from.words)}>{field.label}</dt>
              <dd className={cn("min-w-0 text-fg", field.wrap ? "text-pretty break-words" : from.value, field.numeric && "tabular-nums")}>{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  );
}
