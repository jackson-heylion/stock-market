import { useState, type FormEvent } from "react";
import { Button, Dialog } from "./components/ui";
import type { Trade } from "./types";
import type { TradeReview, Workspace } from "./workspace";

export function tradeReviewKey(trade: Trade) {
  return JSON.stringify([trade.id, trade.code, trade.side, trade.date, trade.quantity, trade.price, trade.executedAt || ""]);
}

export default function TradeReviewDialog({ trade, name, note, workspace, close }: {
  trade: Trade;
  name: string;
  note?: TradeReview;
  workspace: Workspace;
  close: () => void;
}) {
  const [text, setText] = useState(note?.text || "");
  const [tagInput, setTagInput] = useState(note?.tags.join("，") || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tags = [...new Set(tagInput.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))];
  const tooManyTags = tags.length > 6 || tags.some(tag => Array.from(tag).length > 16);
  const key = tradeReviewKey(trade);
  async function save(remove: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await workspace.save(profile => ({
        ...profile,
        reviews: [
          ...profile.reviews.filter(item => item.key !== key),
          ...(remove ? [] : [{ key, text: text.trim(), tags }]),
        ],
      }));
      close();
    } catch (error) {
      setError(error instanceof Error ? error.message : "保存复盘失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!tooManyTags && (text.trim() || tags.length)) void save(false);
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}
      title="成交复盘"
      description={`${name} ${trade.code} · ${trade.date} · ${trade.side === "BUY" ? "买入" : "卖出"} ${trade.quantity.toLocaleString("zh-CN")} 股 · ¥${trade.price.toFixed(2)}`}>
      <form className="tool-form" onSubmit={submit}>
        <label>笔记<textarea value={text} rows={5} maxLength={1500}
          onChange={event => setText(event.target.value)} placeholder="记录下单依据、执行偏差或下次要改的事" /></label>
        <label>标签<input value={tagInput} maxLength={110} onChange={event => setTagInput(event.target.value)} placeholder="逗号分隔，例如回踩、止损" /></label>
        {tags.length > 0 && <div className="review-tags">{tags.map(tag => <span key={tag}>{tag}</span>)}</div>}
        {tooManyTags && <p className="inline-error" role="alert">最多 6 个标签，每个最多 16 字。</p>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="tool-actions">
          <Button type="submit" disabled={busy || tooManyTags || !text.trim() && !tags.length}>{busy ? "正在保存…" : "保存复盘"}</Button>
          {note && <Button variant="ghost" type="button" disabled={busy}
            onClick={() => { if (window.confirm("删除这笔成交的复盘笔记？")) void save(true); }}>删除笔记</Button>}
        </div>
      </form>
    </Dialog>
  );
}
