import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { SECURITIES } from "../../../seed.js";
import { loadDirectory, localMatches, searchDirectoryStocks } from "../../../stock-directory.js";
import type { ResearchSymbol } from "../workspace";
import { Button } from "./ui";

const directory = loadDirectory as () => Promise<ResearchSymbol[]>;
const matches = localMatches as (term: string, rows: readonly ResearchSymbol[]) => ResearchSymbol[];
const online = searchDirectoryStocks as (term: string) => Promise<{ rows: ResearchSymbol[] }>;
export const pickSymbol = ({ code, name }: ResearchSymbol): ResearchSymbol => ({ code, name });

export async function findSymbols(term: string) {
  const rows = await directory().catch(() => SECURITIES);
  const local = matches(term, rows);
  if (local.length) return local.slice(0, 12).map(pickSymbol);
  const result = await online(term);
  return result.rows.slice(0, 12).map(pickSymbol);
}

export function SymbolSearch({ onSelect, selected = [] }: {
  onSelect: (symbol: ResearchSymbol) => void;
  selected?: readonly string[];
}) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const query = useQuery({
    queryKey: ["research-symbols", term],
    enabled: !!term,
    queryFn: () => findSymbols(term),
    staleTime: 300000,
    retry: false,
  });

  function search(event: FormEvent) {
    event.preventDefault();
    const queryText = text.trim();
    if (!queryText) return;
    if (queryText === term) void query.refetch();
    else setTerm(queryText);
  }
  return (
    <div className="tool-search">
      <form className="tool-inline" onSubmit={search}>
        <input aria-label="搜索证券" placeholder="代码、名称或拼音" value={text} maxLength={40}
          onChange={event => setText(event.target.value)} autoComplete="off" />
        <Button variant="outline" type="submit" disabled={!text.trim()}>
          <Search size={16} />搜索
        </Button>
      </form>
      {term && (
        <div aria-live="polite">
          {query.isFetching ? <p className="tool-status">正在查找证券…</p>
            : query.isError ? <p className="inline-error">证券搜索暂不可用，请重试。</p>
              : query.data?.length ? (
                <ul className="symbol-results">
                  {query.data.map(item => (
                    <li key={item.code}>
                      <button type="button" onClick={() => onSelect(item)} disabled={selected.includes(item.code)}>
                        <span>{item.name}<small>{item.code}</small></span>
                        {selected.includes(item.code) ? <small>已添加</small> : <Plus size={16} aria-hidden="true" />}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="tool-status">未匹配到证券，可试试完整代码。</p>}
        </div>
      )}
    </div>
  );
}
