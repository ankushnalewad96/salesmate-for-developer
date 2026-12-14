import { atLeast } from "@/lib/roles";
import Link from "next/link";
import { redirect } from "next/navigation";
import { addWidgetAction, deleteBoardAction, renameBoardAction, widgetAction } from "@/app/actions/boards";
import { TrendChart } from "@/components/Charts";
import { Delta, hrefWith, ReportHeader, type SP } from "@/components/ReportParts";
import type { BoardWidget } from "@/lib/db/schema";
import { fmtKind } from "@/lib/format";
import { computeKpis, type Kpis } from "@/lib/kpi";
import { loadPage } from "@/lib/page-data";
import { campaignReport, METRICS, searchTermReport } from "@/lib/reports";
import { explorerRows, inventoryPlan, RETAIL_METRICS, retailTrend, sqpReport, STOCK_LABEL, STOCK_TONE } from "@/lib/retail";
import { BOARD_METRICS, getBoard, isBoardMetric, TABLE_SOURCES, type TableSource } from "@/lib/services/boards";
import { sqpView } from "@/lib/services/brand-analytics";

type Page = Awaited<ReturnType<typeof loadPage>>;

function Controls({ boardId, w, qs, first, last }: { boardId: string; w: BoardWidget; qs: string; first: boolean; last: boolean }) {
  return (
    <form action={widgetAction} className="widget-actions">
      <input type="hidden" name="boardId" value={boardId} />
      <input type="hidden" name="widgetId" value={w.id} />
      <input type="hidden" name="qs" value={qs} />
      {!first && <button name="op" value="up" title="Move earlier" aria-label="Move earlier">←</button>}
      {!last && <button name="op" value="down" title="Move later" aria-label="Move later">→</button>}
      <button name="op" value="remove" title="Remove widget" aria-label="Remove widget">✕</button>
    </form>
  );
}

function TableWidget({ source, page, sqp }: { source: TableSource; page: Page; sqp: Awaited<ReturnType<typeof sqpView>> | null }) {
  const { current: cur, previous: prev } = page;
  const empty = <p className="muted">Nothing to show for this period.</p>;
  switch (source) {
    case "campaigns": {
      const rows = campaignReport(cur, prev).filter((r) => r.m.spend || r.m.adSales).slice(0, 8);
      return rows.length ? (
        <table><thead><tr><th className="left">Campaign</th><th>Spend</th><th>Ad sales</th><th>ACoS</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td className="left wrap">{r.c.name}</td><td>{fmtKind(r.m.spend, "money")}</td><td>{fmtKind(r.m.adSales, "money")}</td><td>{fmtKind(r.m.acos, "pct")}</td></tr>)}</tbody></table>
      ) : empty;
    }
    case "search-terms":
    case "wasted-terms": {
      const rows = searchTermReport(cur, prev).filter((r) => source === "search-terms" || r.signal === "Wasted spend").slice(0, 8);
      return rows.length ? (
        <table><thead><tr><th className="left">Search term</th><th>Spend</th><th>Clicks</th><th>ACoS</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td className="left wrap">{r.term}</td><td>{fmtKind(r.m.spend, "money")}</td><td>{fmtKind(r.m.clicks, "count")}</td><td>{fmtKind(r.m.acos, "pct")}</td></tr>)}</tbody></table>
      ) : empty;
    }
    case "products": {
      const rows = explorerRows(cur, prev).slice(0, 8);
      return rows.length ? (
        <table><thead><tr><th className="left">Product</th><th>Sales</th><th>Units</th><th>TACoS</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td className="left wrap"><Link href={`/product-explorer/${encodeURIComponent(r.key)}`}>{r.product.title}</Link></td><td>{fmtKind(r.k.revenue, "money")}</td><td>{fmtKind(r.k.units, "count")}</td><td>{fmtKind(r.k.tacos, "pct")}</td></tr>)}</tbody></table>
      ) : empty;
    }
    case "inventory": {
      const rows = inventoryPlan(cur).filter((r) => ["out", "critical", "reorder"].includes(r.status)).slice(0, 8);
      return rows.length ? (
        <table><thead><tr><th className="left">Product</th><th className="left">Status</th><th>Days left</th><th>Reorder</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td className="left wrap">{r.product.title}</td><td className="left"><span className={`status ${STOCK_TONE[r.status]}`}>{STOCK_LABEL[r.status]}</span></td><td>{r.daysOfCover == null ? "n/a" : Math.round(r.daysOfCover)}</td><td>{fmtKind(r.reorderQty, "count")}</td></tr>)}</tbody></table>
      ) : <p className="muted">No stock risks. Everything has enough cover.</p>;
    }
    case "sqp": {
      if (!sqp?.period) return <p className="muted">Upload a Search Query Performance report on <Link href="/stores">Stores &amp; sync</Link>.</p>;
      const rows = sqpReport(sqp.rows, sqp.prevRows).filter((r) => r.signal && r.signal !== "Winning").slice(0, 8);
      return rows.length ? (
        <table><thead><tr><th className="left">Search query</th><th className="left">Gap</th><th>Volume</th><th>Purchase share</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.query}><td className="left wrap">{r.query}</td><td className="left">{r.signal}</td><td>{fmtKind(r.volume, "count")}</td><td>{fmtKind(r.share.purchases, "pct")}</td></tr>)}</tbody></table>
      ) : <p className="muted">No gaps flagged in the latest week.</p>;
    }
  }
}

export default async function BoardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const board = await getBoard(page.db, page.workspace.id, id);
  // Missing (deleted, or created on another server copy in demo mode): back to the list instead of a 404.
  if (!board) redirect("/boards");
  const path = `/boards/${board.id}`;
  const qs = hrefWith("", sp, {}).replace(/^\?/, "");
  const k: Kpis = computeKpis(page.current);
  const p: Kpis | null = page.previous ? computeKpis(page.previous) : null;
  const g = page.filters.days === 0 || page.filters.days > 60 ? "W" : "D";
  const needsTrend = board.widgets.some((w) => w.type === "trend");
  const trend = needsTrend ? retailTrend(page.current, g) : [];
  const sqp = board.widgets.some((w) => w.source === "sqp") ? await sqpView(page.db, page.workspace.id) : null;
  const canEdit = atLeast(page.workspace.role, "member");

  return (
    <>
      <p className="muted"><Link href="/boards">← Smart Boards</Link></p>
      <ReportHeader page={page} sp={sp} title={board.name} sub="Your board. Widgets follow the filters below." />
      {!board.widgets.length && <div className="banner">This board is empty. Add a widget below.</div>}
      <div className="board-grid">
        {board.widgets.map((w, i) => {
          const metric = isBoardMetric(w.metric) ? w.metric : "revenue";
          const def = BOARD_METRICS[metric];
          const title = w.type === "table" ? TABLE_SOURCES[(w.source ?? "products") as TableSource] : def.label;
          return (
            <div key={w.id} className={`card ${w.type === "tile" ? "" : "wide"}`.trim()}>
              <div className="widget-head">
                <h2>{w.title || title}</h2>
                {canEdit && <Controls boardId={board.id} w={w} qs={qs} first={i === 0} last={i === board.widgets.length - 1} />}
              </div>
              {w.type === "tile" && (
                <>
                  <div className="big-number">{fmtKind(k[metric], def.kind)}</div>
                  <div className="delta"><Delta cur={k[metric]} prev={p?.[metric] ?? null} goodWhen={def.goodWhen} /></div>
                </>
              )}
              {w.type === "trend" && <TrendChart data={trend} metric={metric} label={def.label} kind={def.kind} granularity={g} />}
              {w.type === "table" && <div className="table-wrap"><TableWidget source={(w.source ?? "products") as TableSource} page={page} sqp={sqp} /></div>}
            </div>
          );
        })}
      </div>

      {canEdit && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Add a widget</h2>
          <form action={addWidgetAction} className="form-grid">
            <input type="hidden" name="boardId" value={board.id} />
            <input type="hidden" name="qs" value={qs} />
            <label>
              Widget
              <select name="type" defaultValue="tile">
                <option value="tile">Number (with change vs previous period)</option>
                <option value="trend">Trend chart</option>
                <option value="table">List</option>
              </select>
            </label>
            <label>
              Metric (for numbers and trends)
              <select name="metric" defaultValue="revenue">
                <optgroup label="Retail">{Object.entries(RETAIL_METRICS).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}</optgroup>
                <optgroup label="Ads">{Object.entries(METRICS).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}</optgroup>
              </select>
            </label>
            <label>
              List (for list widgets)
              <select name="source" defaultValue="campaigns">
                {Object.entries(TABLE_SOURCES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <div><button className="btn">Add widget</button></div>
          </form>
          <details style={{ marginTop: 12 }}>
            <summary>Rename or delete this board</summary>
            <div className="report-actions" style={{ marginTop: 8 }}>
              <form action={renameBoardAction} className="report-actions">
                <input type="hidden" name="boardId" value={board.id} />
                <input type="hidden" name="qs" value={qs} />
                <input name="name" defaultValue={board.name} maxLength={60} aria-label="Board name" />
                <button className="btn secondary">Rename</button>
              </form>
              <form action={deleteBoardAction}>
                <input type="hidden" name="boardId" value={board.id} />
                <button className="btn secondary">Delete board</button>
              </form>
            </div>
          </details>
        </div>
      )}
      <p className="muted small"><Link href={hrefWith(path, sp, {})}>Link to this board with these filters</Link></p>
    </>
  );
}
